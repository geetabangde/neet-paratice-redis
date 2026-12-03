import type { RowDataPacket } from "mysql2";

export const EXAMS = ["NEET PG", "FMGE"] as const;
export type Exam = (typeof EXAMS)[number];
export type StudentStatus = "active" | "inactive";

// One row of the "students" table
export interface StudentRow extends RowDataPacket {
  id: number;
  name: string;
  mobile: string;
  email: string;
  exam: Exam;
  status: StudentStatus;
  // The optional password: the hash (null until the student sets one; it must never be sent to a client), and when it was last
  // set or changed, in seconds since 1970. A login token issued before that moment no longer works.
  passwordHash: string | null;
  passwordChangedAt: number | null;
}

// The only student fields that may leave the server
export interface SafeStudent {
  id: number;
  name: string;
  mobile: string;
  email: string;
  exam: Exam;
  // True when the student has set a password (the password itself is never sent)
  hasPassword: boolean;
}

// "password": the OTP that lets a student set a password for the first time, or reset a forgotten one
export type OtpPurpose = "signup" | "login" | "password";

// What happened when a student typed an OTP
export type OtpCheck = "ok" | "wrong" | "expired" | "too_many";
