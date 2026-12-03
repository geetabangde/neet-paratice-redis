import bcrypt from "bcryptjs";
import { pool } from "../config/db";
import type { SafeStudent, StudentRow } from "../types/student.types";
import { findPasswordProblem } from "./admin-password.service";
import { hashPassword } from "./auth.service";
import { findStudentById, isDuplicateStudent, signStudentToken, toSafeStudent } from "./student.service";

// A student's own account: the profile (name, email), and the optional password. A student can always log in with an OTP;
// a password is an extra way in. Setting or resetting one needs an OTP sent to the student's own mobile; changing it needs the
// current password. Every password change signs the student out everywhere else (tokens issued before it stop working).

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// A real bcrypt hash of a throwaway string: when no account (or no password) matches we still compare against it, so
// "no such account", "no password yet" and "wrong password" take the same time and look the same.
let dummyHash: Promise<string> | null = null;
const dummy = (): Promise<string> => (dummyHash ??= bcrypt.hash("not-a-real-password", 12));

export async function checkStudentPassword(plain: string, student: StudentRow | null): Promise<boolean> {
  const matches = await bcrypt.compare(plain, student?.passwordHash ?? (await dummy()));
  return student !== null && student.passwordHash !== null && matches;
}

// The password rules (the same as the admin's): 8 to 72 characters, a letter and a number, nothing common, not the email's name
export const studentPasswordProblem = (password: string, email: string): string | null => findPasswordProblem(password, email);

// Saves a new password and notes when, so that every older login token stops working
export async function setStudentPassword(id: number, plain: string): Promise<void> {
  const changedAt = Math.floor(Date.now() / 1000);
  await pool.query("UPDATE students SET password_hash = ?, password_changed_at = ? WHERE id = ?", [await hashPassword(plain), changedAt, id]);
}

export type ProfileOutcome = { ok: true; student: SafeStudent } | { ok: false; status: number; message: string };
const bad = (message: string): ProfileOutcome => ({ ok: false, status: 400, message });

// The student changes their own name or email. The mobile number is the login and cannot be changed here.
export async function updateStudentProfile(studentId: number, input: Record<string, unknown>): Promise<ProfileOutcome> {
  const student = await findStudentById(studentId);
  if (!student || student.status !== "active") return { ok: false, status: 401, message: "Invalid or expired token" };

  let name = student.name;
  let email = student.email;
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
  if (sent === 0) return bad("Send at least one thing to change: name or email.");

  try {
    await pool.query("UPDATE students SET name = ?, email = ? WHERE id = ?", [name, email, student.id]);
  } catch (error) {
    if (isDuplicateStudent(error)) return { ok: false, status: 409, message: "Another account already uses this email address." };
    throw error;
  }
  const saved = await findStudentById(student.id);
  return { ok: true, student: toSafeStudent(saved ?? student) };
}

export type ChangeOutcome = { ok: true; student: SafeStudent; token: string } | { ok: false; status: number; message: string };

// A student who has a password changes it. The current password is asked again, and the old logins (on other devices) end.
export async function changeStudentPassword(studentId: number, currentPassword: string, newPassword: string): Promise<ChangeOutcome> {
  const student = await findStudentById(studentId);
  if (!student || student.status !== "active") return { ok: false, status: 401, message: "Invalid or expired token" };
  if (student.passwordHash === null) {
    return { ok: false, status: 400, message: "You have not set a password yet. Use \"Set a password\": an OTP is sent to your mobile number." };
  }
  // 403 (not 401, which would sign the student out): a wrong current password is the one failure the rate limiter counts
  if (!(await checkStudentPassword(currentPassword, student))) return { ok: false, status: 403, message: "Your current password is not correct." };

  const problem = studentPasswordProblem(newPassword, student.email);
  if (problem) return { ok: false, status: 400, message: problem };
  if (newPassword === currentPassword) return { ok: false, status: 400, message: "Choose a password that is different from the current one." };

  await setStudentPassword(student.id, newPassword);
  const saved = (await findStudentById(student.id)) ?? student;
  return { ok: true, student: toSafeStudent(saved), token: signStudentToken(saved) };
}
