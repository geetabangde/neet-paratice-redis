import type { Request, Response } from "express";
import { changeAdminPassword, finishPasswordReset, startPasswordReset } from "../services/admin-password.service";
import { updateAdminProfile } from "../services/admin-profile.service";
import { createAdminAccount, listAdmins } from "../services/admin-team.service";
import {
  clearRefreshCookie,
  createSession,
  isAdminPanelRequest,
  metaOf,
  readRefreshCookie,
  refreshSession,
  revokeAllSessions,
  revokeSession,
  revokeSessionForToken,
  setRefreshCookie,
} from "../services/admin-session.service";
import { checkPassword, findAdminByEmail, findAdminById, signAdminToken, toSafeAdmin } from "../services/auth.service";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// POST /api/auth/admin/login
export async function adminLogin(req: Request, res: Response): Promise<void> {
  const body: unknown = req.body;
  const email = typeof body === "object" && body !== null && "email" in body ? body.email : undefined;
  const password = typeof body === "object" && body !== null && "password" in body ? body.password : undefined;

  if (typeof email !== "string" || typeof password !== "string") {
    res.status(400).json({ success: false, message: "Email and password are required" });
    return;
  }
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail.length > 190 || !EMAIL_PATTERN.test(cleanEmail)) {
    res.status(400).json({ success: false, message: "Enter a valid email address" });
    return;
  }
  // bcrypt only reads the first 72 bytes, and a huge password is a cheap way to slow the server down
  if (password.length === 0 || password.length > 72) {
    res.status(400).json({ success: false, message: "Enter a valid password" });
    return;
  }

  try {
    const admin = await findAdminByEmail(cleanEmail);
    const passwordOk = await checkPassword(password, admin);

    // One message for "no such email", "wrong password" and "inactive": nothing leaks which one it was
    if (!admin || !passwordOk || admin.status !== "active") {
      res.status(401).json({ success: false, message: "Invalid email or password" });
      return;
    }

    // A new sign-in: the access token goes in the answer (the page keeps it in memory); the refresh secret goes in an HttpOnly cookie
    const remember = typeof body === "object" && body !== null && "remember" in body && body.remember === true;
    const session = await createSession(admin.id, remember, metaOf(req));
    setRefreshCookie(req, res, session.refreshToken, remember);
    res.json({
      success: true,
      message: "Admin login successful",
      data: { admin: toSafeAdmin(admin), token: signAdminToken(admin, session.sessionId) },
    });
  } catch (error) {
    console.error("Admin login failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/admin/profile (behind requireAdmin)
export function getAdminProfile(_req: Request, res: Response): void {
  res.json({ success: true, message: "Admin profile", data: { admin: res.locals.admin } });
}

// PATCH /api/admin/profile   body: { name?, email?, phone?, about?, currentPassword? }   (behind requireAdmin)
// Saves the signed-in admin's own details. Only the fields that are sent change. Changing the email also needs the current password.
export async function updateAdminProfileHandler(req: Request, res: Response): Promise<void> {
  const body: Record<string, unknown> = typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
  try {
    const outcome = await updateAdminProfile((res.locals.admin as { id: number }).id, body);
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: "Your profile was updated.", data: { admin: outcome.admin } });
  } catch (error) {
    console.error("Admin profile update failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// What a request body says for one key, when it is text
function textField(body: unknown, key: string): string | undefined {
  const value = typeof body === "object" && body !== null && key in body ? (body as Record<string, unknown>)[key] : undefined;
  return typeof value === "string" ? value : undefined;
}

// The same answer whether or not the email belongs to an admin
const FORGOT_ANSWER = "If that email address belongs to an admin, a password reset link has been sent. The link works for 30 minutes.";

// POST /api/auth/admin/forgot-password   body: { email }
// Sends a reset link to an active admin's email. The answer never says whether the email is an admin's.
export async function adminForgotPassword(req: Request, res: Response): Promise<void> {
  const email = textField(req.body, "email")?.trim().toLowerCase();
  if (email === undefined || email.length > 190 || !EMAIL_PATTERN.test(email)) {
    res.status(400).json({ success: false, message: "Enter a valid email address" });
    return;
  }
  // Answer first. Sending the email takes a moment, and how long the answer took must not show whether the email is an admin's.
  res.json({ success: true, message: FORGOT_ANSWER });
  startPasswordReset(email).catch((error: unknown) => {
    console.error("Password reset link failed:", error instanceof Error ? error.message : error);
  });
}

// POST /api/auth/admin/reset-password   body: { token, password }   (the token is the secret in the emailed link)
export async function adminResetPassword(req: Request, res: Response): Promise<void> {
  const token = textField(req.body, "token");
  const password = textField(req.body, "password");
  if (token === undefined || password === undefined) {
    res.status(400).json({ success: false, message: "The reset link and the new password are required" });
    return;
  }
  try {
    const outcome = await finishPasswordReset(token.trim(), password, metaOf(req));
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: "Your password was changed. Sign in with the new password." });
  } catch (error) {
    console.error("Admin password reset failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/admin/change-password   body: { currentPassword, newPassword }   (behind requireAdmin)
// The answer carries a fresh token: the old one, and every other session of this admin, stop working.
export async function changePasswordHandler(req: Request, res: Response): Promise<void> {
  const currentPassword = textField(req.body, "currentPassword");
  const newPassword = textField(req.body, "newPassword");
  if (currentPassword === undefined || currentPassword === "" || newPassword === undefined) {
    res.status(400).json({ success: false, message: "Your current password and a new password are required" });
    return;
  }
  try {
    const outcome = await changeAdminPassword(
      (res.locals.admin as { id: number }).id,
      (res.locals as { sessionId: number }).sessionId,
      currentPassword,
      newPassword,
      metaOf(req),
    );
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: "Your password was changed.", data: { token: outcome.token } });
  } catch (error) {
    console.error("Admin password change failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

const NOT_FROM_PANEL = { success: false, message: "This request did not come from the admin panel." };

// POST /api/auth/admin/refresh   (the refresh cookie, and the X-Admin-Panel header)
// Gives the page a new access token, and replaces the refresh secret in the cookie with a new one.
export async function adminRefresh(req: Request, res: Response): Promise<void> {
  if (!isAdminPanelRequest(req)) {
    res.status(403).json(NOT_FROM_PANEL);
    return;
  }
  const cookie = readRefreshCookie(req);
  if (cookie === undefined) {
    res.status(401).json({ success: false, message: "Not signed in" });
    return;
  }
  try {
    const outcome = await refreshSession(cookie, metaOf(req));
    const admin = outcome.ok ? await findAdminById(outcome.adminId) : null;
    if (!outcome.ok || !admin || admin.status !== "active") {
      if (outcome.ok) await revokeSession(outcome.sessionId);
      clearRefreshCookie(req, res);
      res.status(401).json({ success: false, message: "Your sign-in has ended. Please sign in again." });
      return;
    }
    if (outcome.newRefreshToken !== null) setRefreshCookie(req, res, outcome.newRefreshToken, outcome.remember);
    res.json({ success: true, message: "Signed in", data: { admin: toSafeAdmin(admin), token: signAdminToken(admin, outcome.sessionId) } });
  } catch (error) {
    console.error("Admin refresh failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/auth/admin/logout   (the refresh cookie, and the X-Admin-Panel header)
// Ends this sign-in on the server: its access token stops working at once, not when it would have run out.
export async function adminLogout(req: Request, res: Response): Promise<void> {
  if (!isAdminPanelRequest(req)) {
    res.status(403).json(NOT_FROM_PANEL);
    return;
  }
  try {
    const cookie = readRefreshCookie(req);
    if (cookie !== undefined) await revokeSessionForToken(cookie);
    // The sign-in of the access token (when one is sent) ends too, even if the cookie is already gone
    const sessionId = (res.locals as { sessionId?: number }).sessionId;
    if (sessionId !== undefined) await revokeSession(sessionId);
  } catch (error) {
    console.error("Admin logout failed:", error);
  }
  clearRefreshCookie(req, res);
  res.json({ success: true, message: "Signed out" });
}

// POST /api/admin/logout-all   (behind requireAdmin)
// Ends every sign-in of this admin, this one too (a lost laptop, a browser left open somewhere).
export async function adminLogoutAll(req: Request, res: Response): Promise<void> {
  try {
    await revokeAllSessions((res.locals.admin as { id: number }).id);
    clearRefreshCookie(req, res);
    res.json({ success: true, message: "Signed out everywhere" });
  } catch (error) {
    console.error("Admin logout everywhere failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/admin/admins   (behind requireAdmin)
export async function listAdminsHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ success: true, message: "Admins", data: { admins: await listAdmins() } });
  } catch (error) {
    console.error("List admins failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/admin/admins   body: { name, email }   (behind requireAdmin)
// Creates a new admin and emails them a 24-hour link to set their password.
export async function createAdminHandler(req: Request, res: Response): Promise<void> {
  const name = textField(req.body, "name");
  const email = textField(req.body, "email");
  if (name === undefined || email === undefined) {
    res.status(400).json({ success: false, message: "Name and email are required." });
    return;
  }
  const currentPassword = textField(req.body, "currentPassword");
  if (!currentPassword) {
    res.status(400).json({ success: false, message: "Enter your current password to add an admin." });
    return;
  }
  try {
    const actor = await findAdminById((res.locals.admin as { id: number }).id);
    // 403 (not 401, which would sign the admin out): a wrong current password is the one failure the rate limiter counts
    if (!(await checkPassword(currentPassword, actor))) {
      res.status(403).json({ success: false, message: "Your current password is not correct." });
      return;
    }
    const outcome = await createAdminAccount({ name, email, addedBy: actor?.name ?? "Admin" });
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.status(201).json({ success: true, message: "Admin added", data: { admin: outcome.admin, emailSent: outcome.emailSent } });
  } catch (error) {
    console.error("Create admin failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
