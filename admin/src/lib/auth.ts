// Talking to the backend's admin sign-in, and remembering who is signed in.
//
// The panel holds a short-lived ACCESS TOKEN (15 minutes) only in the memory of the page. It is never written to localStorage or
// sessionStorage, so a script that gets into the page cannot copy a long-lived login out of storage. What keeps the admin signed
// in is an HttpOnly cookie that the backend sets and that JavaScript cannot read: after a reload, or when the access token runs
// out, the panel asks the backend for a new access token with that cookie. Signing out ends the sign-in on the server.

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:5000").replace(/\/+$/, "");

export interface AdminUser {
  id: number;
  name: string;
  email: string;
  role: string;
  // The admin's own details (Admin settings > Admin profile). Empty text until they are filled in.
  phone: string;
  about: string;
}

let accessToken: string | null = null;

export function getToken(): string | null {
  return accessToken;
}

export function setToken(token: string | null): void {
  accessToken = token;
}

// Before sign-ins were kept on the server, the token was saved in the browser. A token left behind by that version is removed.
const LEGACY_TOKEN_KEY = "hn_admin_token";
function removeLegacyToken(): void {
  try {
    localStorage.removeItem(LEGACY_TOKEN_KEY);
    sessionStorage.removeItem(LEGACY_TOKEN_KEY);
  } catch {
    // browser storage can be blocked: there is nothing to remove then
  }
}

export function clearToken(): void {
  accessToken = null;
  removeLegacyToken();
}

interface ApiReply<T> {
  success: boolean;
  message: string;
  data?: T;
}

// The calls that use the cookie carry this header. A page on another website cannot add it without the backend first agreeing (CORS).
const PANEL_HEADER = { "X-Admin-Panel": "1" };

export type LoginResult = { ok: true; token: string; admin: AdminUser } | { ok: false; message: string };

// "Remember me" keeps the cookie for a week; without it the cookie is gone when the browser is closed.
export async function loginAdmin(email: string, password: string, remember: boolean): Promise<LoginResult> {
  try {
    const response = await fetch(`${API_URL}/api/auth/admin/login`, {
      method: "POST",
      // credentials: the backend's cookie is accepted although the backend is on another address
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, remember }),
    });
    const reply = (await response.json()) as ApiReply<{ admin: AdminUser; token: string }>;
    if (response.ok && reply.data) {
      setToken(reply.data.token);
      removeLegacyToken();
      return { ok: true, token: reply.data.token, admin: reply.data.admin };
    }
    return { ok: false, message: reply.message || "Sign in failed." };
  } catch {
    return { ok: false, message: "Cannot reach the server. Check your connection and try again." };
  }
}

export type RefreshResult = { status: "ok"; admin: AdminUser } | { status: "expired" } | { status: "unreachable" };

async function askForNewToken(): Promise<RefreshResult> {
  try {
    const response = await fetch(`${API_URL}/api/auth/admin/refresh`, { method: "POST", credentials: "include", headers: PANEL_HEADER });
    if (response.status === 401 || response.status === 403) {
      setToken(null);
      return { status: "expired" };
    }
    if (!response.ok) return { status: "unreachable" };
    const reply = (await response.json()) as ApiReply<{ admin: AdminUser; token: string }>;
    if (!reply.data) return { status: "unreachable" };
    setToken(reply.data.token);
    return { status: "ok", admin: reply.data.admin };
  } catch {
    return { status: "unreachable" };
  }
}

// Asks the backend for a new access token with the HttpOnly cookie. Calls made at the same moment share one answer: the
// admin panel starts many calls together, and each use of the cookie replaces its secret.
let refreshing: Promise<RefreshResult> | null = null;
export function refreshSession(): Promise<RefreshResult> {
  if (refreshing === null) {
    refreshing = askForNewToken().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

// Ends this sign-in on the server (its token stops working at once) and forgets it here
export async function logoutAdmin(): Promise<void> {
  try {
    await fetch(`${API_URL}/api/auth/admin/logout`, { method: "POST", credentials: "include", headers: PANEL_HEADER });
  } catch {
    // no connection: the sign-in then ends by itself when its time is up
  }
  clearToken();
}

export type ProfileResult =
  | { status: "ok"; admin: AdminUser }
  | { status: "unauthorized" }
  | { status: "unreachable" };

// Asks the backend who this token belongs to. "unauthorized" means the token is bad or expired.
export async function fetchProfile(token: string): Promise<ProfileResult> {
  try {
    const response = await fetch(`${API_URL}/api/admin/profile`, { headers: { Authorization: `Bearer ${token}` } });
    if (response.status === 401 || response.status === 403) return { status: "unauthorized" };
    if (!response.ok) return { status: "unreachable" };
    const reply = (await response.json()) as ApiReply<{ admin: AdminUser }>;
    return reply.data ? { status: "ok", admin: reply.data.admin } : { status: "unreachable" };
  } catch {
    return { status: "unreachable" };
  }
}
