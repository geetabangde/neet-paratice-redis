import type { NextFunction, Request, Response } from "express";
import { isSessionActive } from "../services/admin-session.service";
import { ADMIN_ROLES, findAdminById, isTokenFromBeforePasswordChange, toSafeAdmin, verifyAdminAccessToken } from "../services/auth.service";
import { findStudentById, isStudentTokenFromBeforePasswordChange, toSafeStudent, verifyStudentAccessToken } from "../services/student.service";

// Guards admin-only routes. On success the safe admin is placed in res.locals.admin.
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const [scheme, token] = header ? header.split(" ") : [];
  if (scheme !== "Bearer" || !token) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }

  const verified = verifyAdminAccessToken(token);
  if (verified === null) {
    res.status(401).json({ success: false, message: "Invalid or expired token" });
    return;
  }

  try {
    // Look the admin up again: a deleted or deactivated admin is locked out even with an unexpired token,
    // and so is a token that was issued before the password was last changed or reset
    const admin = await findAdminById(verified.id);
    if (!admin || admin.status !== "active" || isTokenFromBeforePasswordChange(verified.issuedAt, admin)) {
      res.status(401).json({ success: false, message: "Invalid or expired token" });
      return;
    }
    // ...and a token whose sign-in was ended (signed out, signed out everywhere, password changed) stops working at once
    if (!(await isSessionActive(verified.sessionId, admin.id))) {
      res.status(401).json({ success: false, message: "Invalid or expired token" });
      return;
    }
    res.locals.sessionId = verified.sessionId;
    if (!(ADMIN_ROLES as readonly string[]).includes(admin.role)) {
      res.status(403).json({ success: false, message: "Admin access required" });
      return;
    }
    res.locals.admin = toSafeAdmin(admin);
    next();
  } catch (error) {
    console.error("Auth check failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// Guards student routes the same way. Only a student token passes: an admin token is refused.
// On success the safe student is placed in res.locals.student.
export async function requireStudent(req: Request, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  const [scheme, token] = header ? header.split(" ") : [];
  if (scheme !== "Bearer" || !token) {
    res.status(401).json({ success: false, message: "Authentication required" });
    return;
  }

  const verified = verifyStudentAccessToken(token);
  if (verified === null) {
    res.status(401).json({ success: false, message: "Invalid or expired token" });
    return;
  }

  try {
    // Look the student up again: a deactivated student is locked out even with an unexpired token,
    // and so is a token that was issued before the password was last set or changed
    const student = await findStudentById(verified.id);
    if (!student || student.status !== "active" || isStudentTokenFromBeforePasswordChange(verified.issuedAt, student)) {
      res.status(401).json({ success: false, message: "Invalid or expired token" });
      return;
    }
    res.locals.student = toSafeStudent(student);
    next();
  } catch (error) {
    console.error("Student auth check failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
