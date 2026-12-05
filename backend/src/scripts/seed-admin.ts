// One-time setup: creates the "admins" table and the first admin. Run with: npm run seed:admin
import "dotenv/config";
import { pool } from "../config/db";
import { CREATE_ADMINS_TABLE, CREATE_ADMIN_RESET_TABLE, hashPassword } from "../services/auth.service";
import { sendAdminWelcomeEmail } from "../services/admin-password.service";

async function main(): Promise<void> {
  const name = process.env.INITIAL_ADMIN_NAME?.trim();
  const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.INITIAL_ADMIN_PASSWORD;

  if (!name || !email || !password) {
    throw new Error("Set INITIAL_ADMIN_NAME, INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD in .env first");
  }
  if (password.length < 8 || password.length > 72) {
    throw new Error("INITIAL_ADMIN_PASSWORD must be 8 to 72 characters");
  }

  await pool.query(CREATE_ADMINS_TABLE);
  await pool.query(CREATE_ADMIN_RESET_TABLE);

  // INSERT IGNORE + the UNIQUE email key: running the script twice never creates a duplicate
  const [result] = await pool.query(
    "INSERT IGNORE INTO admins (name, email, password, role, status) VALUES (?, ?, ?, 'admin', 'active')",
    [name, email, await hashPassword(password)],
  );
  const created = "affectedRows" in result && result.affectedRows === 1;
  if (created && "insertId" in result && typeof result.insertId === "number") {
    try {
      await sendAdminWelcomeEmail(result.insertId, name, email, "System setup");
    } catch (error) {
      console.error("Welcome email notice:", error instanceof Error ? error.message : error);
    }
  }
  console.log(created ? `Admin created: ${email}` : `Admin ${email} already exists, nothing changed`);
}

main()
  .catch((error: unknown) => {
    console.error("Seed failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
.finally(() => pool.end());
