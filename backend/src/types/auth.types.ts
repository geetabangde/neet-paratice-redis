import type { RowDataPacket } from "mysql2";

export type AdminStatus = "active" | "inactive";

// One row of the "admins" table, exactly as MySQL returns it. It includes the password hash,
// so this type must never be sent to a client.
export interface AdminRow extends RowDataPacket {
  id: number;
  name: string;
  email: string;
  password: string;
  role: string;
  status: AdminStatus;
  // When the password was last changed or reset, in seconds since 1970 (null: never). A token issued before that moment no longer works.
  passwordChangedAt: number | null;
  // The admin's own profile details (Admin settings > Admin profile). Empty text until the admin fills them in.
  phone: string;
  about: string;
}

// The only admin fields that may leave the server
export interface SafeAdmin {
  id: number;
  name: string;
  email: string;
  role: string;
  phone: string;
  about: string;
}

// Who a token belongs to. Admin and student tokens look alike, so every token says which kind it is,
// and each kind of route accepts only its own kind.
export type TokenRole = "admin" | "student";

// What we store inside the JWT. Only the id and the kind: status is re-read from MySQL on every request.
export interface TokenPayload {
  sub: string;
  role: TokenRole;
  // Admin access tokens only: the sign-in (admin_sessions row) the token belongs to. Signing out ends that row.
  sid?: number;
}
