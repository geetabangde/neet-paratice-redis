import crypto from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { revokeAllSessions, type SessionMeta } from "./admin-session.service";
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
export function findPasswordProblem(password: string, email: string, requireLetterAndNumber = true): string | null {
  const bytes = Buffer.byteLength(password, "utf8");
  if (bytes < 8 || bytes > 72) return "Use a password of 8 to 72 characters.";
  if (requireLetterAndNumber && (!/[A-Za-z]/.test(password) || !/\d/.test(password))) {
    return "Use at least one letter and one number in the password.";
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) return "That password is too common. Choose a different one.";
  const name = email.split("@")[0]?.toLowerCase() ?? "";
  if (name.length >= 4 && password.toLowerCase().includes(name)) return "Do not use your email name in the password.";
  return null;
}

export type ChangeOutcome = { ok: true; token: string } | { ok: false; status: number; message: string };

// An admin who is signed in changes their own password. The current password must be given again, so somebody who finds a
// signed-in browser cannot lock the owner out. Every other sign-in of the admin ends; this one goes on and the answer carries
// a fresh access token for it.
export async function changeAdminPassword(
  adminId: number,
  sessionId: number,
  currentPassword: string,
  newPassword: string,
  meta?: SessionMeta,
): Promise<ChangeOutcome> {
  const admin = await findAdminById(adminId);
  if (!admin || admin.status !== "active") return { ok: false, status: 401, message: "Invalid or expired token" };

  // 403 (not 401, which would sign the admin out): a wrong current password is the one failure the rate limiter counts
  if (!(await checkPassword(currentPassword, admin))) return { ok: false, status: 403, message: "Your current password is not correct." };

  const problem = findPasswordProblem(newPassword, admin.email, false);
  if (problem) return { ok: false, status: 400, message: problem };
  if (newPassword === currentPassword) return { ok: false, status: 400, message: "Choose a password that is different from the current one." };

  const changedAt = Math.floor(Date.now() / 1000);
  await pool.query("UPDATE admins SET password = ?, password_changed_at = ? WHERE id = ?", [await hashPassword(newPassword), changedAt, admin.id]);
  // A reset link that was sent earlier must not work any more
  await pool.query("UPDATE admin_password_resets SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL", [admin.id]);
  await revokeAllSessions(admin.id, sessionId);
  notifyPasswordChanged(admin.name, admin.email, "changed", meta);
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

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] ?? char);
}

export const adminBaseUrl = () => (process.env.ADMIN_ORIGIN ?? "http://localhost:3001").replace(/\/+$/, "");

export function adminEmailShell(subject: string, heading: string, innerHtml: string, footer: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#eef6f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef6f8;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border-radius:12px;font-family:Arial,Helvetica,sans-serif;">
<tr><td style="background:#04202a;border-radius:12px 12px 0 0;padding:20px 28px;font-size:20px;font-weight:bold;color:#ffffff;">HN QBank Admin</td></tr>
<tr><td style="padding:28px;">
<h1 style="margin:0 0 12px 0;font-size:22px;line-height:28px;color:#04202a;">${escapeHtml(heading)}</h1>
${innerHtml}
<p style="margin:24px 0 0 0;font-size:15px;line-height:22px;color:#1f2937;">Team HN QBank</p>
</td></tr>
<tr><td style="padding:16px 28px;border-top:1px solid #e5e7eb;font-size:12px;line-height:18px;color:#6b7280;">${escapeHtml(footer)}</td></tr>
</table>
</td></tr></table>
</body>
</html>`;
}

export function adminTableRows(rows: [string, string][]): string {
  const trs = rows
    .map(
      ([label, value], index) =>
        `<tr><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#6b7280;width:35%;vertical-align:top;">${escapeHtml(label)}</td><td style="padding:10px 0;${index > 0 ? "border-top:1px solid #e5e7eb;" : ""}font-size:14px;line-height:20px;color:#111827;font-weight:bold;vertical-align:top;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:2px solid #04202a;border-bottom:1px solid #e5e7eb;">${trs}</table>`;
}

// Turns a User-Agent header + IP into a short, readable device label for the security email
export function describeDevice(meta?: SessionMeta): string {
  const ua = meta?.userAgent ?? "";
  const ip = meta?.ip?.trim() ?? "";
  let browser = "";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  let os = "";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  const label = browser && os ? `${browser} on ${os}` : browser || os || (ua ? ua.slice(0, 60) : "Unknown device");
  return ip ? `${label} (${ip})` : label;
}

export interface AdminPasswordChangedEmailInput {
  name: string;
  mode: "changed" | "reset";
  changedAt: string;
  device: string;
  resetUrl: string;
  settingsUrl: string;
}

export function buildAdminPasswordChangedEmail(input: AdminPasswordChangedEmailInput): { subject: string; text: string; html: string } {
  const subject = "Your admin password was changed";
  const action = input.mode === "reset" ? "Reset via Forgot Password link" : "Changed from Admin Settings";
  const sessionNote =
    input.mode === "reset"
      ? "All active admin sessions were signed out automatically."
      : "All other admin sessions were signed out automatically.";
  const rows: [string, string][] = [
    ["Action", action],
    ["When", input.changedAt],
    ["Device", input.device],
  ];

  const text = [
    `Hello ${input.name || "Admin"},`,
    "",
    "The password for your HN QBank admin account was just changed.",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    sessionNote,
    "",
    "If this wasn't you, reset your password immediately and use \"Sign out of all devices\" in Admin settings:",
    `Reset password: ${input.resetUrl}`,
    `Sign out of all devices: ${input.settingsUrl}`,
    "",
    "Team HN QBank",
  ].join("\n");

  const html = adminEmailShell(
    subject,
    "Your admin password was changed",
    `<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hello ${escapeHtml(input.name || "Admin")}, the password for your HN QBank admin account was just updated.</p>
${adminTableRows(rows)}
<p style="margin:16px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">${escapeHtml(sessionNote)}</p>
<div style="margin:20px 0 0 0;padding:14px 16px;background:#fef2f2;border:1px solid #fecaca;border-radius:8px;font-size:14px;line-height:21px;color:#991b1b;">
<strong>If this wasn't you:</strong> Reset your password immediately and click <strong>Sign out of all devices</strong> in Admin settings.
</div>
<p style="margin:20px 0 0 0;">
<a href="${escapeHtml(input.resetUrl)}" style="display:inline-block;background:#0a7e99;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:11px 22px;border-radius:999px;margin-right:10px;">Reset password</a>
<a href="${escapeHtml(input.settingsUrl)}" style="display:inline-block;border:1px solid #0a7e99;color:#0a7e99;text-decoration:none;font-size:14px;font-weight:bold;padding:10px 20px;border-radius:999px;">Sign out of all devices</a>
</p>`,
    "Security alert for your HN QBank admin account.",
  );
  return { subject, text, html };
}

// The warning email after a password change or reset. The password has been changed by now, so whatever goes wrong here (the text of
// the email, or the mail server) is only written to the log: it must never turn a done change into an error for the admin.
function notifyPasswordChanged(name: string, to: string, mode: "changed" | "reset", meta?: SessionMeta): void {
  try {
    const base = adminBaseUrl();
    // The pieces are named one by one: dateStyle / timeStyle cannot be mixed with timeZoneName (it is an error)
    const changedAt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date());
    const mail = buildAdminPasswordChangedEmail({
      name,
      mode,
      changedAt,
      device: describeDevice(meta),
      resetUrl: `${base}/forgot-password`,
      settingsUrl: `${base}/settings`,
    });
    sendMail({ to, ...mail }, { description: "admin password-changed email" }).catch((error: unknown) => {
      console.error("Admin password changed email failed:", error instanceof Error ? error.message : error);
    });
  } catch (error) {
    console.error("Admin password changed email could not be made:", error instanceof Error ? error.message : error);
  }
}

// ================= New admin account / welcome =================

const WELCOME_LINK_MINUTES = 24 * 60;

export interface AdminWelcomeEmailInput {
  name: string;
  addedBy: string;
  setPasswordUrl: string;
  adminPanelUrl: string;
}

export function buildAdminWelcomeEmail(input: AdminWelcomeEmailInput): { subject: string; text: string; html: string } {
  const subject = "You have been added as an admin";
  const rows: [string, string][] = [
    ["Name", input.name || "Admin"],
    ["Added by", input.addedBy || "Admin"],
    ["Admin panel", input.adminPanelUrl],
  ];

  const text = [
    `Hello ${input.name || "Admin"},`,
    "",
    "You have been added as an admin on HN QBank.",
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    "Set your password using this one-time link (valid for 24 hours):",
    input.setPasswordUrl,
    "",
    `After setting your password, sign in at: ${input.adminPanelUrl}`,
    "",
    "Team HN QBank",
  ].join("\n");

  const html = adminEmailShell(
    subject,
    "Welcome to HN QBank Admin",
    `<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hello ${escapeHtml(input.name || "Admin")}, you have been added as an admin on HN QBank.</p>
${adminTableRows(rows)}
<p style="margin:16px 0 0 0;font-size:14px;line-height:21px;color:#4b5563;">Use the button below to set your password (this one-time link works for 24 hours), then sign in to the admin panel.</p>
<p style="margin:20px 0 0 0;">
<a href="${escapeHtml(input.setPasswordUrl)}" style="display:inline-block;background:#0a7e99;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:11px 22px;border-radius:999px;margin-right:10px;">Set your password</a>
<a href="${escapeHtml(input.adminPanelUrl)}" style="display:inline-block;border:1px solid #0a7e99;color:#0a7e99;text-decoration:none;font-size:14px;font-weight:bold;padding:10px 20px;border-radius:999px;">Open admin panel</a>
</p>`,
    "You are receiving this email because an admin account was created for you on HN QBank.",
  );
  return { subject, text, html };
}

// Issues a one-time 24-hour token in admin_password_resets and emails the new admin their welcome + set-password link
export async function sendAdminWelcomeEmail(adminId: number, name: string, email: string, addedBy: string): Promise<void> {
  const secret = crypto.randomBytes(32).toString("hex");
  await pool.query("INSERT INTO admin_password_resets (admin_id, token_hash, expires_at) VALUES (?, ?, DATE_ADD(NOW(), INTERVAL ? MINUTE))", [
    adminId,
    sha256(secret),
    WELCOME_LINK_MINUTES,
  ]);
  const base = adminBaseUrl();
  const mail = buildAdminWelcomeEmail({
    name,
    addedBy,
    setPasswordUrl: `${base}/reset-password#token=${secret}`,
    adminPanelUrl: `${base}/login`,
  });
  await sendMail({ to: email, ...mail }, { description: "new admin welcome email" });
}

export type ResetOutcome = { ok: true } | { ok: false; status: number; message: string };

const LINK_NOT_VALID: ResetOutcome = { ok: false, status: 400, message: "This reset link is not valid or has expired. Ask for a new one." };

// Uses the link from the email to set a new password. The link is spent only when the new password is accepted, so a password
// that is too weak can be corrected and sent again. Every session of this admin ends: the admin signs in again.
export async function finishPasswordReset(secret: string, newPassword: string, meta?: SessionMeta): Promise<ResetOutcome> {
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

  const problem = findPasswordProblem(newPassword, admin.email, false);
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
  notifyPasswordChanged(admin.name, admin.email, "reset", meta);
  return { ok: true };
}
