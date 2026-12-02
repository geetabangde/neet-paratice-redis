import { apiRequest, type ApiResult } from "@/lib/api";
import { API_URL } from "@/lib/auth";

// The password features of the backend: the two "forgot password" steps (nobody is signed in then) and "change password".

export type PlainResult = { ok: true; message: string } | { ok: false; message: string };

// A call that needs no sign-in. The backend always answers in the same shape: { success, message }.
async function publicPost(path: string, body: unknown): Promise<PlainResult> {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const reply = (await response.json().catch(() => null)) as { success?: boolean; message?: string } | null;
    if (response.ok && reply?.success) return { ok: true, message: reply.message ?? "" };
    return { ok: false, message: reply?.message || "Something went wrong. Please try again." };
  } catch {
    return { ok: false, message: "Cannot reach the server. Check your connection and try again." };
  }
}

// Step 1: asks for a reset link. The answer is the same whether or not the email belongs to an admin.
export function requestPasswordReset(email: string): Promise<PlainResult> {
  return publicPost("/api/auth/admin/forgot-password", { email });
}

// Step 2: the page of the emailed link sets the new password. The token is the secret in that link.
export function resetPassword(token: string, password: string): Promise<PlainResult> {
  return publicPost("/api/auth/admin/reset-password", { token, password });
}

// A signed-in admin changes their own password. The backend answers with a fresh token: the old one stops working.
export function changePassword(currentPassword: string, newPassword: string): Promise<ApiResult<{ token: string }>> {
  return apiRequest<{ token: string }>("/api/admin/change-password", { method: "POST", body: { currentPassword, newPassword } });
}
