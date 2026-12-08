import crypto from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { sendAdminWelcomeEmail } from "./admin-password.service";
import { hashPassword } from "./auth.service";
import { isEmailConfigured } from "./email.service";

export interface AdminMember {
  id: number;
  name: string;
  email: string;
  role: string;
  status: "active" | "inactive";
  createdAt: string;
}

export async function listAdmins(): Promise<AdminMember[]> {
  const [rows] = await pool.query<(RowDataPacket & AdminMember)[]>(
    "SELECT id, name, email, role, status, DATE_FORMAT(created_at, '%Y-%m-%d') AS createdAt FROM admins ORDER BY id ASC",
  );
  return rows;
}

export type CreateAdminOutcome =
  // emailSent: false when the welcome email could not go out (the account exists all the same)
  | { ok: true; admin: AdminMember; emailSent: boolean }
  | { ok: false; status: number; message: string };

// Creates a new admin account with an unguessable temporary password and emails them a 24-hour link to set their own password.
export async function createAdminAccount(input: { name: string; email: string; addedBy: string }): Promise<CreateAdminOutcome> {
  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  if (!name || name.length > 100) return { ok: false, status: 400, message: "Enter a name (up to 100 characters)." };
  if (!email || email.length > 190 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, status: 400, message: "Enter a valid email address." };
  }

  const placeholderPassword = await hashPassword(crypto.randomBytes(24).toString("hex"));
  let insertId: number;
  try {
    const [result] = await pool.query<ResultSetHeader>(
      "INSERT INTO admins (name, email, password, role, status) VALUES (?, ?, ?, 'admin', 'active')",
      [name, email, placeholderPassword],
    );
    insertId = result.insertId;
  } catch (error) {
    if (typeof error === "object" && error !== null && "errno" in error && error.errno === 1062) {
      return { ok: false, status: 409, message: "An admin with this email already exists." };
    }
    throw error;
  }

  const [rows] = await pool.query<(RowDataPacket & AdminMember)[]>(
    "SELECT id, name, email, role, status, DATE_FORMAT(created_at, '%Y-%m-%d') AS createdAt FROM admins WHERE id = ? LIMIT 1",
    [insertId],
  );
  const created = rows[0];
  if (!created) return { ok: false, status: 500, message: "Something went wrong" };

  // Waited for, so that the panel says "sent" only when it was. Without a mail server nothing is sent (the log says so).
  let emailSent = isEmailConfigured();
  try {
    await sendAdminWelcomeEmail(created.id, created.name, created.email, input.addedBy);
  } catch (error) {
    emailSent = false;
    console.error("New admin welcome email failed:", error instanceof Error ? error.message : error);
  }
  return { ok: true, admin: created, emailSent };
}
