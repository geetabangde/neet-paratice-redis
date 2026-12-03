import { pool } from "../config/db";
import type { SafeAdmin } from "../types/auth.types";
import { checkPassword, findAdminById, toSafeAdmin } from "./auth.service";

// The admin's own profile (Admin settings > Admin profile): name, email, mobile number and a short "about" text.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Digits, spaces and the signs people write in a phone number: +91 98765-43210, (022) 1234 5678
const PHONE_PATTERN = /^[0-9+()\-\s]{1,20}$/;

export type ProfileOutcome = { ok: true; admin: SafeAdmin } | { ok: false; status: number; message: string };

const bad = (message: string): ProfileOutcome => ({ ok: false, status: 400, message });

function isDuplicateEntry(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: unknown }).code === "ER_DUP_ENTRY";
}

// Saves the fields that are sent (the others stay as they are). Changing the email needs the current password: the access token
// alone is not enough, because the email is where "Forgot password" links go, so whoever holds it could take the account over.
export async function updateAdminProfile(adminId: number, input: Record<string, unknown>): Promise<ProfileOutcome> {
  const admin = await findAdminById(adminId);
  if (!admin || admin.status !== "active") return { ok: false, status: 401, message: "Invalid or expired token" };

  let name = admin.name;
  let email = admin.email;
  let phone = admin.phone;
  let about = admin.about;
  let sent = 0;

  if (input.name !== undefined) {
    sent += 1;
    if (typeof input.name !== "string" || input.name.trim() === "" || input.name.trim().length > 100) return bad("Enter your name (up to 100 characters).");
    name = input.name.trim();
  }
  if (input.email !== undefined) {
    sent += 1;
    const wanted = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    if (wanted.length > 190 || !EMAIL_PATTERN.test(wanted)) return bad("Enter a valid email address.");
    email = wanted;
  }
  if (input.phone !== undefined) {
    sent += 1;
    const wanted = typeof input.phone === "string" ? input.phone.trim() : "";
    const digits = wanted.replace(/\D/g, "").length;
    if (!PHONE_PATTERN.test(wanted) || digits < 10 || digits > 15) return bad("Enter a mobile number with 10 to 15 digits.");
    phone = wanted;
  }
  if (input.about !== undefined) {
    sent += 1;
    if (typeof input.about !== "string" || input.about.trim().length > 500) return bad("About must be 500 characters or fewer.");
    about = input.about.trim();
  }
  if (sent === 0) return bad("Send at least one thing to change: name, email, phone or about.");

  const emailChanged = email !== admin.email.toLowerCase();
  if (emailChanged) {
    const currentPassword = input.currentPassword;
    if (typeof currentPassword !== "string" || currentPassword === "") return bad("Enter your current password to change your email address.");
    // 403 (not 401, which would sign the admin out): a wrong current password is the one failure the rate limiter counts
    if (!(await checkPassword(currentPassword, admin))) return { ok: false, status: 403, message: "Your current password is not correct." };
  }

  try {
    await pool.query("UPDATE admins SET name = ?, email = ?, phone = ?, about = ? WHERE id = ?", [name, email, phone, about, admin.id]);
  } catch (error) {
    if (isDuplicateEntry(error)) return { ok: false, status: 409, message: "Another admin already uses this email address." };
    throw error;
  }
  // A "Forgot password" link that was sent to the old address must not work any more
  if (emailChanged) await pool.query("UPDATE admin_password_resets SET used_at = NOW() WHERE admin_id = ? AND used_at IS NULL", [admin.id]);

  const saved = await findAdminById(admin.id);
  return { ok: true, admin: toSafeAdmin(saved ?? admin) };
}
