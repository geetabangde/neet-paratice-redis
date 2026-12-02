import crypto from "node:crypto";
import type { Request, Response } from "express";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";

// Sign-ins of the admin panel, kept on the server.
//
// A sign-in is a row in admin_sessions. The browser gets two things:
//  - an ACCESS TOKEN (a JWT) that lives 15 minutes and is kept only in the memory of the page. Every API call carries it, and
//    every call also asks the database whether its session is still open, so signing out (or "sign out everywhere", or a
//    password change) works at once, not when the token would have run out.
//  - a REFRESH COOKIE that JavaScript cannot read (HttpOnly). It is sent only to /api/auth/admin/*, and it is how the page gets a
//    new access token after a reload or every 15 minutes. Its secret changes with every use (rotation), and only its hash is stored.

export const REFRESH_COOKIE = "hn_admin_refresh";
const REFRESH_PATH = "/api/auth/admin";

// A sign-in that is not used for this long ends: 12 hours, or 7 days when "Remember me" was ticked
const IDLE_HOURS = 12;
const REMEMBER_IDLE_HOURS = 7 * 24;
// ...and no sign-in lives longer than this, however often it is used
const MAX_DAYS = 30;
// The refresh secret that was just replaced still works for a short moment: two tabs of the same browser can ask at the same time
const GRACE_SECONDS = Number(process.env.ADMIN_REFRESH_GRACE_SECONDS) || 30;

export const CREATE_ADMIN_SESSIONS_TABLE = `
  CREATE TABLE IF NOT EXISTS admin_sessions (
    id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
    admin_id      INT UNSIGNED NOT NULL,
    token_hash    CHAR(64) NOT NULL,
    previous_hash CHAR(64) NULL,
    rotated_at    DATETIME NULL,
    remember      TINYINT(1) NOT NULL DEFAULT 0,
    created_at    DATETIME NOT NULL,
    last_used_at  DATETIME NOT NULL,
    expires_at    DATETIME NOT NULL,
    revoked_at    DATETIME NULL,
    user_agent    VARCHAR(255) NOT NULL DEFAULT '',
    ip_address    VARCHAR(45) NOT NULL DEFAULT '',
    PRIMARY KEY (id),
    KEY idx_admin_sessions_admin (admin_id),
    CONSTRAINT fk_admin_sessions_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

const sha256 = (text: string) => crypto.createHash("sha256").update(text).digest("hex");
const newSecret = () => crypto.randomBytes(32).toString("hex");

function sameHash(a: string, b: string | null): boolean {
  if (b === null || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

// The cookie holds "<session id>.<64 hex secret>"
function parseRefreshToken(raw: string): { id: number; secret: string } | null {
  const match = /^(\d{1,10})\.([0-9a-f]{64})$/.exec(raw);
  const id = match ? Number(match[1]) : NaN;
  return match && Number.isSafeInteger(id) && id > 0 ? { id, secret: match[2] } : null;
}

export interface SessionMeta {
  userAgent: string;
  ip: string;
}

export function metaOf(req: Request): SessionMeta {
  return { userAgent: (req.get("user-agent") ?? "").slice(0, 255), ip: (req.ip ?? "").slice(0, 45) };
}

// A new sign-in (after the password was checked)
export async function createSession(adminId: number, remember: boolean, meta: SessionMeta): Promise<{ sessionId: number; refreshToken: string }> {
  const secret = newSecret();
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO admin_sessions (admin_id, token_hash, remember, created_at, last_used_at, expires_at, user_agent, ip_address)
     VALUES (?, ?, ?, NOW(), NOW(), DATE_ADD(NOW(), INTERVAL ? HOUR), ?, ?)`,
    [adminId, sha256(secret), remember ? 1 : 0, remember ? REMEMBER_IDLE_HOURS : IDLE_HOURS, meta.userAgent, meta.ip],
  );
  // Sign-ins that ended more than a week ago are of no use any more
  await pool.query("DELETE FROM admin_sessions WHERE expires_at < (NOW() - INTERVAL 7 DAY) OR (revoked_at IS NOT NULL AND revoked_at < (NOW() - INTERVAL 7 DAY))");
  return { sessionId: result.insertId, refreshToken: `${result.insertId}.${secret}` };
}

export type RefreshOutcome =
  // newRefreshToken is null when the browser asked with the secret that was just replaced: it already has the new cookie
  | { ok: true; adminId: number; sessionId: number; remember: boolean; newRefreshToken: string | null }
  | { ok: false };

type SessionRow = RowDataPacket & { id: number; adminId: number; tokenHash: string; previousHash: string | null; remember: number; live: number; inGrace: number };

// The page asks for a new access token with its refresh cookie. A good secret is replaced by a new one (rotation).
export async function refreshSession(rawToken: string, meta: SessionMeta): Promise<RefreshOutcome> {
  const parsed = parseRefreshToken(rawToken);
  if (!parsed) return { ok: false };
  const hash = sha256(parsed.secret);

  // Two tabs may rotate at the same moment: the one that loses finds its secret has become the "previous" one, so it tries once more
  for (let attempt = 0; attempt < 2; attempt++) {
    const [rows] = await pool.query<SessionRow[]>(
      `SELECT id, admin_id AS adminId, token_hash AS tokenHash, previous_hash AS previousHash, remember,
              (revoked_at IS NULL AND expires_at > NOW() AND created_at > (NOW() - INTERVAL ? DAY)) AS live,
              (rotated_at IS NOT NULL AND rotated_at > (NOW() - INTERVAL ? SECOND)) AS inGrace
         FROM admin_sessions WHERE id = ? LIMIT 1`,
      [MAX_DAYS, GRACE_SECONDS, parsed.id],
    );
    const session = rows[0];
    if (!session || session.live !== 1) return { ok: false };
    const remember = session.remember === 1;

    if (sameHash(hash, session.tokenHash)) {
      const next = newSecret();
      const [updated] = await pool.query<ResultSetHeader>(
        `UPDATE admin_sessions
            SET previous_hash = token_hash, token_hash = ?, rotated_at = NOW(), last_used_at = NOW(),
                expires_at = LEAST(DATE_ADD(NOW(), INTERVAL ? HOUR), DATE_ADD(created_at, INTERVAL ? DAY)), user_agent = ?, ip_address = ?
          WHERE id = ? AND token_hash = ? AND revoked_at IS NULL`,
        [sha256(next), remember ? REMEMBER_IDLE_HOURS : IDLE_HOURS, MAX_DAYS, meta.userAgent, meta.ip, session.id, session.tokenHash],
      );
      if (updated.affectedRows === 1) return { ok: true, adminId: session.adminId, sessionId: session.id, remember, newRefreshToken: `${session.id}.${next}` };
      continue;
    }

    if (sameHash(hash, session.previousHash)) {
      if (session.inGrace === 1) return { ok: true, adminId: session.adminId, sessionId: session.id, remember, newRefreshToken: null };
      // A secret that was replaced long ago is being used: a copy of the cookie was made. End the sign-in, to be safe.
      await revokeSession(session.id);
    }
    return { ok: false };
  }
  return { ok: false };
}

// Does this sign-in still exist, for this admin? Asked on every call of the admin API.
export async function isSessionActive(sessionId: number, adminId: number): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT id FROM admin_sessions WHERE id = ? AND admin_id = ? AND revoked_at IS NULL AND expires_at > NOW() LIMIT 1",
    [sessionId, adminId],
  );
  return rows.length === 1;
}

export async function revokeSession(sessionId: number): Promise<void> {
  await pool.query("UPDATE admin_sessions SET revoked_at = NOW() WHERE id = ? AND revoked_at IS NULL", [sessionId]);
}

// Signing out with the cookie: it must really be this sign-in's secret, so nobody can end other people's sign-ins by guessing ids
export async function revokeSessionForToken(rawToken: string): Promise<void> {
  const parsed = parseRefreshToken(rawToken);
  if (!parsed) return;
  const hash = sha256(parsed.secret);
  const [rows] = await pool.query<(RowDataPacket & { tokenHash: string; previousHash: string | null })[]>(
    "SELECT token_hash AS tokenHash, previous_hash AS previousHash FROM admin_sessions WHERE id = ? LIMIT 1",
    [parsed.id],
  );
  const session = rows[0];
  if (session && (sameHash(hash, session.tokenHash) || sameHash(hash, session.previousHash))) await revokeSession(parsed.id);
}

// Ends the sign-ins of one admin: all of them, or all except the one that is making the call
export async function revokeAllSessions(adminId: number, exceptSessionId?: number): Promise<void> {
  if (exceptSessionId === undefined) {
    await pool.query("UPDATE admin_sessions SET revoked_at = NOW() WHERE admin_id = ? AND revoked_at IS NULL", [adminId]);
  } else {
    await pool.query("UPDATE admin_sessions SET revoked_at = NOW() WHERE admin_id = ? AND id <> ? AND revoked_at IS NULL", [adminId, exceptSessionId]);
  }
}

// ---- the cookie

function adminOrigin(): string {
  return (process.env.ADMIN_ORIGIN ?? "http://localhost:3001").replace(/\/+$/, "");
}

function cookieOptions(req: Request) {
  const setting = (process.env.ADMIN_COOKIE_SAMESITE ?? "lax").toLowerCase();
  const sameSite = setting === "strict" ? "strict" : setting === "none" ? "none" : "lax";
  // Only sent over HTTPS when the admin panel is on HTTPS (SameSite=None needs it in any case)
  const secure = sameSite === "none" || req.secure || adminOrigin().startsWith("https://");
  return { httpOnly: true, secure, sameSite, path: REFRESH_PATH } as const;
}

// "Remember me": the cookie stays for a week. Without it the cookie is gone when the browser is closed.
export function setRefreshCookie(req: Request, res: Response, refreshToken: string, remember: boolean): void {
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOptions(req), ...(remember ? { maxAge: REMEMBER_IDLE_HOURS * 3600 * 1000 } : {}) });
}

export function clearRefreshCookie(req: Request, res: Response): void {
  res.clearCookie(REFRESH_COOKIE, cookieOptions(req));
}

export function readRefreshCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const index = part.indexOf("=");
    if (index > 0 && part.slice(0, index).trim() === REFRESH_COOKIE) {
      try {
        return decodeURIComponent(part.slice(index + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

// The calls that use the cookie (refresh, sign out) must come from the admin panel itself. The custom header cannot be added by
// another website without the browser first asking this server for permission (CORS), and the Origin, when there is one, must be
// the admin panel's. So a page on some other site cannot make the browser sign the admin out or refresh for it.
export function isAdminPanelRequest(req: Request): boolean {
  if (req.get("x-admin-panel") !== "1") return false;
  const origin = req.get("origin");
  return origin === undefined || origin.replace(/\/+$/, "") === adminOrigin();
}
