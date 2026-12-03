import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import type { RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import type { AdminRow, SafeAdmin, TokenPayload, TokenRole } from "../types/auth.types";

export const CREATE_ADMINS_TABLE = `
  CREATE TABLE IF NOT EXISTS admins (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    name       VARCHAR(100) NOT NULL,
    email      VARCHAR(190) NOT NULL,
    password   VARCHAR(255) NOT NULL,
    role       VARCHAR(30)  NOT NULL DEFAULT 'admin',
    status     ENUM('active','inactive') NOT NULL DEFAULT 'active',
    password_changed_at BIGINT UNSIGNED NULL,
    phone      VARCHAR(20)  NOT NULL DEFAULT '',
    about      VARCHAR(500) NOT NULL DEFAULT '',
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_admins_email (email)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

// One row per "forgot password" link that was sent. Only the SHA-256 of the secret in the link is kept, so a copy of this table
// cannot be used to reset anybody's password. A link works once, for a short time.
export const CREATE_ADMIN_RESET_TABLE = `
  CREATE TABLE IF NOT EXISTS admin_password_resets (
    id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
    admin_id   INT UNSIGNED NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at    DATETIME NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    UNIQUE KEY uq_admin_reset_token (token_hash),
    KEY idx_admin_reset_admin (admin_id),
    CONSTRAINT fk_admin_reset_admin FOREIGN KEY (admin_id) REFERENCES admins (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

// An older database has admins without the password_changed_at column: this adds it. Safe to run again.
export async function migrateAdminPasswordChangedAt(): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'admins' AND COLUMN_NAME = 'password_changed_at'",
  );
  if (rows.length > 0) return false;
  await pool.query("ALTER TABLE admins ADD COLUMN password_changed_at BIGINT UNSIGNED NULL AFTER status");
  return true;
}

// An older database has admins without the phone and about columns (the admin profile): this adds what is missing. Safe to run again.
export async function migrateAdminProfileColumns(): Promise<number> {
  const wanted: [string, string][] = [
    ["phone", "VARCHAR(20) NOT NULL DEFAULT '' AFTER password_changed_at"],
    ["about", "VARCHAR(500) NOT NULL DEFAULT '' AFTER phone"],
  ];
  let added = 0;
  for (const [column, definition] of wanted) {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'admins' AND COLUMN_NAME = ?",
      [column],
    );
    if (rows.length > 0) continue;
    await pool.query(`ALTER TABLE admins ADD COLUMN ${column} ${definition}`);
    added += 1;
  }
  return added;
}

export const ADMIN_ROLES = ["admin"] as const;

function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET is missing or shorter than 32 characters");
  }
  return secret;
}

// Called once at startup so a bad config stops the server immediately
export function assertAuthConfig(): void {
  jwtSecret();
}

const ADMIN_COLUMNS = "id, name, email, password, role, status, password_changed_at AS passwordChangedAt, phone, about";

// MySQL hands a BIGINT column back as a number or a string depending on its size: make it a number (or null)
function withNumbers(row: AdminRow | undefined): AdminRow | null {
  if (!row) return null;
  row.passwordChangedAt = row.passwordChangedAt === null ? null : Number(row.passwordChangedAt);
  return row;
}

export async function findAdminByEmail(email: string): Promise<AdminRow | null> {
  // "?" is a placeholder: mysql2 sends the value separately, so it can never become SQL (no SQL injection)
  const [rows] = await pool.query<AdminRow[]>(`SELECT ${ADMIN_COLUMNS} FROM admins WHERE email = ? LIMIT 1`, [email]);
  return withNumbers(rows[0]);
}

export async function findAdminById(id: number): Promise<AdminRow | null> {
  const [rows] = await pool.query<AdminRow[]>(`SELECT ${ADMIN_COLUMNS} FROM admins WHERE id = ? LIMIT 1`, [id]);
  return withNumbers(rows[0]);
}

// A real bcrypt hash of a throwaway string. When the email does not exist we still compare against it,
// so "unknown email" and "wrong password" take the same time and look the same to an attacker.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 12);

export async function checkPassword(plain: string, admin: AdminRow | null): Promise<boolean> {
  const matches = await bcrypt.compare(plain, admin ? admin.password : DUMMY_HASH);
  return admin !== null && matches;
}

export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export function toSafeAdmin(admin: AdminRow): SafeAdmin {
  return { id: admin.id, name: admin.name, email: admin.email, role: admin.role, phone: admin.phone, about: admin.about };
}

// Signs a token for one person. "role" says whether it is an admin or a student token.
export function signToken(id: number, role: TokenRole, expiresIn: string, sessionId?: number): string {
  const payload: TokenPayload = { sub: String(id), role, ...(sessionId !== undefined ? { sid: sessionId } : {}) };
  return jwt.sign(payload, jwtSecret(), { algorithm: "HS256", expiresIn: expiresIn as jwt.SignOptions["expiresIn"] });
}

// Returns the id when the token is genuine, not expired and of the wanted kind, otherwise null.
// A student token can never pass as an admin token (or the other way round), even if the ids match.
export function verifyToken(token: string, role: TokenRole): number | null {
  try {
    const decoded = jwt.verify(token, jwtSecret(), { algorithms: ["HS256"] });
    if (typeof decoded === "string" || typeof decoded.sub !== "string" || decoded.role !== role) return null;
    const id = Number(decoded.sub);
    return Number.isInteger(id) && id > 0 ? id : null;
  } catch {
    return null;
  }
}

// The access token of an admin sign-in: it lives only a few minutes (15 by default). The page gets a new one with the refresh cookie.
export function signAdminToken(admin: Pick<AdminRow, "id">, sessionId: number): string {
  return signToken(admin.id, "admin", process.env.ADMIN_ACCESS_TOKEN_EXPIRES_IN ?? "15m", sessionId);
}

export function verifyAdminToken(token: string): number | null {
  return verifyToken(token, "admin");
}

// Like verifyAdminToken, and also gives the sign-in the token belongs to and when it was issued (seconds since 1970).
// A token without a sign-in (the long-lived tokens of before sessions existed) is refused: it could never be signed out.
export function verifyAdminAccessToken(token: string): { id: number; issuedAt: number; sessionId: number } | null {
  const id = verifyAdminToken(token);
  if (id === null) return null;
  const decoded = jwt.decode(token);
  if (typeof decoded !== "object" || decoded === null) return null;
  const { iat, sid } = decoded as { iat?: unknown; sid?: unknown };
  return typeof iat === "number" && typeof sid === "number" && Number.isInteger(sid) && sid > 0 ? { id, issuedAt: iat, sessionId: sid } : null;
}

// True when this token was issued before the password was changed (or reset): changing the password signs everybody else out.
export function isTokenFromBeforePasswordChange(issuedAt: number, admin: AdminRow): boolean {
  return admin.passwordChangedAt !== null && issuedAt < admin.passwordChangedAt;
}
