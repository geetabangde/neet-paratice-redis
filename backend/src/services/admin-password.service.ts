import crypto from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { revokeAllSessions } from "./admin-session.service";
import { checkPassword, findAdminByEmail, findAdminById, hashPassword, signAdminToken } from "./auth.service";
import { sendMail } from "./email.service";

// Changing the admin password, and the "forgot password" link sent by email.

// A reset link works for this long, once
const RESET_MINUTES = 30;
// One admin gets at most one link a minute, so the mailbox cannot be flooded
const MIN_SECONDS_BETWEEN_LINKS = 60;

// Passwords that are tried first by anybody guessing. The sample passwords of this project are in it too.
const COMMON_PASSWORDS = new Set([
  "12345678",
  "123456789",
  "1234567890",
  "12341234",
  "11111111",
  "00000000",
  "password",
  "password1",
  "password123",
  "password@123",
  "qwerty123",
  "qwertyuiop",
  "abcd1234",
  "admin123",
  "admin@123",
  "admin12345",
  "admin@123456",
  "iloveyou",
  "welcome1",
  "letmein1",
  "change_this_password",
  "replace_with_a_long_random_secret",
]);

// The rules for a new password. Returns what is wrong with it, or null when it is fine.
// bcrypt reads only the first 72 bytes, so that is the longest password allowed.
export function findPasswordProblem(password: string, email: string): string | null {
  const bytes = Buffer.byteLength(password, "utf8");
  if (bytes < 8 || bytes > 72) return "Use a password of 8 to 72 characters.";
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return "Use at least one letter and one number in the password.";
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "That password is too common. Choose a different one.";
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  if (name.length >= 4 && password.toLowerCase().includes(name)) return "Do not use your email name in the password.";
  return null;
}

export type ChangeOutcome = { ok: true; token: string } | { ok: false; status: number; message: string };

// An admin who is signed in changes their own password. The current password must be given again, so somebody who finds a
// signed-in browser cannot lock the owner out. Every other sign-in of the admin ends; this one goes on and the answer carries
// a fresh access token for it.
export async function changeAdminPassword(adminId: number, sessionId: number, currentPassword: string, newPassword: string): Promise<ChangeOutcome> {
  const admin = await findAdminById(adminId);
  if (!admin || admin.status !== "active") return { ok: false, status: 401, message: "Invalid or expired token" };

  // 403 (not 401, which would sign the admin out): a wrong current password is the one failure the rate limiter counts
  if (!(await checkPassword(currentPassword, admin))) return { ok: false, status: 403, message: "Your current password is not correct." };

  const problem = findPasswordProblem(newPassword, admin.email);
  if (problem) return { ok: false, status: 400, message: problem };
  if (newPassword === currentPassword) return { ok: false, status: 400, message: "Choose a password that is different from the current one." };

  const changedAt = Math.floor(Date.now() / 1000);
  await pool.query("UPDATE admins SET password = ?, password_changed_at = ? WHERE id = ?", [await hashPassword(newPassword), changedAt, admin.id]);
  // A reset link that was sent earlier must not work any more
  await pool.query("UPDATE admin_password_resets SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL", [admin.id]);
  await revokeAllSessions(admin.id, sessionId);
  return { ok: true, token: signAdminToken(admin, sessionId) };
}

const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");

// "Forgot password": sends a reset link to the email of an active admin. It says nothing about whether the email belongs to
// an admin (the caller always gives the same answer), so nobody can use it to find out which emails are admins.
export async function startPasswordReset(email: string): Promise<void> {
  const admin = await findAdminByEmail(email);
  if (!admin || admin.status !== "active") return;

  const [recent] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM admin_password_resets WHERE admin_id = ? AND created_at > (NOW() - INTERVAL ? SECOND) LIMIT 1",
    [admin.id, MIN_SECONDS_BETWEEN_LINKS],
  );
  if (recent.length > 0) return;

  // The secret in the link is random and long; only its hash is stored. An older link stops working when a new one is made.
  const secret = crypto.randomBytes(32).toString("hex");
  await pool.query("UPDATE admin_password_resets SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL", [admin.id]);
  await pool.query("INSERT INTO admin_password_resets (admin_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))", [
    admin.id,
    sha256(secret),
    RESET_MINUTES,
  ]);
  // Finished links are not needed after a week
  await pool.query("DELETE FROM admin_password_resets WHERE expires_at < (NOW() - INTERVAL 7 DAY)");

  // The secret goes after "#": a browser never sends that part to a server, so it stays out of access logs and referrers
  const base = (process.env.ADMIN_ORIGIN ?? "http://localhost:3001").replace(/\/+$/, "");
  const link = `${base}/reset-password#token=${secret}`;
  await sendMail({
    to: admin.email,
    subject: "Reset your HN QBank admin password",
    text:
      `Hello ${admin.name},\n\n` +
      `Someone asked to reset the password of your HN QBank admin account. To choose a new password, open this link within ${RESET_MINUTES} minutes:\n\n` +
      `${link}\n\n` +
      `The link works once. If you did not ask for this, ignore this email: your password stays as it is.\n`,
    html:
      `<p>Hello ${escapeHtml(admin.name)},</p>` +
      `<p>Someone asked to reset the password of your HN QBank admin account. To choose a new password, open this link within ${RESET_MINUTES} minutes:</p>` +
      `<p><a href="${link}">Choose a new password</a></p>` +
      `<p>The link works once. If you did not ask for this, ignore this email: your password stays as it is.</p>`,
  });
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export type ResetOutcome = { ok: true } | { ok: false; status: number; message: string };

const LINK_NOT_VALID: ResetOutcome = { ok: false, status: 400, message: "This reset link is not valid or has expired. Ask for a new one." };

// Uses the link from the email to set a new password. The link is spent only when the new password is accepted, so a password
// that is too weak can be corrected and sent again. Every session of this admin ends: the admin signs in again.
export async function finishPasswordReset(secret: string, newPassword: string): Promise<ResetOutcome> {
  if (!/^[0-9a-f]{64}$/.test(secret)) return LINK_NOT_VALID;
  const hash = sha256(secret);

  const [rows] = await pool.query<(RowDataPacket & { id: number; adminId: number })[]>(
    "SELECT id, admin_id AS adminId FROM admin_password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > NOW() LIMIT 1",
    [hash],
  );
  const link = rows[0];
  if (!link) return LINK_NOT_VALID;
  const admin = await findAdminById(link.adminId);
  if (!admin || admin.status !== "active") return LINK_NOT_VALID;

  const problem = findPasswordProblem(newPassword, admin.email);
  if (problem) return { ok: false, status: 400, message: problem };
  const passwordHash = await hashPassword(newPassword);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Spend the link first. If two requests come with the same link, only one of them gets the row.
    const [spent] = await connection.query<ResultSetHeader>(
      "UPDATE admin_password_resets SET used_at = NOW() WHERE id = ? AND used_at IS NULL AND expires_at > NOW()",
      [link.id],
    );
    if (spent.affectedRows !== 1) {
      await connection.rollback();
      return LINK_NOT_VALID;
    }
    await connection.query("UPDATE admins SET password = ?, password_changed_at = ? WHERE id = ?", [passwordHash, Math.floor(Date.now() / 1000), admin.id]);
    await connection.query("UPDATE admin_password_resets SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL", [admin.id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  // Whoever was signed in with the old password is signed out (a stolen sign-in does not survive a reset)
  await revokeAllSessions(admin.id);
  return { ok: true };
}
