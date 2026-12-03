// Student signup, login and the saved login (token) in this browser.

import { apiGet, apiPatch, apiPost, type ApiResult } from "@/lib/api";

export interface Student {
  id: number;
  name: string;
  mobile: string;
  email: string;
  exam: string;
  // True when the student has set a password (an OTP always works too)
  hasPassword: boolean;
}

export interface SignupDetails {
  name: string;
  mobile: string;
  email: string;
}

// What the server says after it has made an OTP. demoOtp exists only while the backend is in OTP_MODE=demo.
interface OtpSent {
  resendAfterSeconds: number;
  demoOtp?: string;
}

export interface Session {
  student: Student;
  token: string;
}

const TOKEN_KEY = "hn_student_token";

// Browser storage can throw (private window, blocked site data), so every access is wrapped
export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function saveToken(token: string): void {
  try {
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Without storage the student simply has to log in again next time
  }
}

export function clearToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch {
    // nothing to clear
  }
}

// The sentence shown under the form after an OTP was made
export function otpNotice(message: string, sent: OtpSent): string {
  return sent.demoOtp ? `Demo mode: no SMS is sent. Your OTP is ${sent.demoOtp}.` : message;
}

export function requestSignupOtp(details: SignupDetails): Promise<ApiResult<OtpSent>> {
  // terms is true here: the form only gets this far after the checkbox was ticked
  return apiPost<OtpSent>("/api/auth/student/signup/request-otp", { ...details, terms: true });
}

export function verifySignup(details: SignupDetails, otp: string): Promise<ApiResult<Session>> {
  return apiPost<Session>("/api/auth/student/signup/verify", { ...details, terms: true, otp });
}

export function requestLoginOtp(mobile: string): Promise<ApiResult<OtpSent>> {
  return apiPost<OtpSent>("/api/auth/student/login/request-otp", { mobile });
}

export function verifyLogin(mobile: string, otp: string): Promise<ApiResult<Session>> {
  return apiPost<Session>("/api/auth/student/login/verify", { mobile, otp });
}

// Log in with the mobile number and the password (for a student who has set one)
export function loginWithPassword(mobile: string, password: string): Promise<ApiResult<Session>> {
  return apiPost<Session>("/api/auth/student/login/password", { mobile, password });
}

// Set a password for the first time, or reset a forgotten one: an OTP goes to the mobile number first, then it is sent with the new password.
// The answer logs the student in (and every older login ends).
export function requestPasswordOtp(mobile: string): Promise<ApiResult<OtpSent>> {
  return apiPost<OtpSent>("/api/auth/student/password/request-otp", { mobile });
}

export function resetPassword(mobile: string, otp: string, newPassword: string): Promise<ApiResult<Session>> {
  return apiPost<Session>("/api/auth/student/password/reset", { mobile, otp, newPassword });
}

// For a logged-in student: save the name and email, and change the password (the current one is asked again)
export function updateProfile(token: string, fields: { name: string; email: string }): Promise<ApiResult<{ student: Student }>> {
  return apiPatch<{ student: Student }>("/api/student/me", token, fields);
}

export function changePassword(token: string, currentPassword: string, newPassword: string): Promise<ApiResult<Session>> {
  return apiPost<Session>("/api/student/change-password", { currentPassword, newPassword }, token);
}

// Asks the server who this token belongs to
export function fetchMe(token: string): Promise<ApiResult<{ student: Student }>> {
  return apiGet<{ student: Student }>("/api/student/me", token);
}
