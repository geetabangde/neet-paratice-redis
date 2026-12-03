"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { clearToken, fetchProfile, getToken, logoutAdmin, refreshSession, type AdminUser } from "@/lib/auth";

interface AuthContextValue {
  admin: AdminUser;
  logout: () => void;
  // The admin's details were saved: show the new ones everywhere (the top bar, the profile form)
  updateAdmin: (admin: AdminUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthGate");
  return value;
}

type GateState = { status: "checking" } | { status: "unreachable" } | { status: "ready"; admin: AdminUser };

// Wraps every admin page. Without a sign-in the backend accepts, nothing inside is shown and the visitor is sent to /login.
// The access token lives only in memory, so after a reload there is none: the HttpOnly cookie is used to ask the backend for one.
export function AuthGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, setState] = useState<GateState>({ status: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function check() {
      // Just signed in on this page: the token is in memory. After a reload it is not, and the cookie gets a new one.
      const token = getToken();
      let result: { status: "ok"; admin: AdminUser } | { status: "unauthorized" } | { status: "unreachable" };
      if (token) {
        result = await fetchProfile(token);
        if (result.status === "unauthorized") result = (await refreshSession()).status === "ok" ? await fetchProfile(getToken() ?? "") : { status: "unauthorized" };
      } else {
        const refreshed = await refreshSession();
        result = refreshed.status === "ok" ? { status: "ok", admin: refreshed.admin } : refreshed.status === "expired" ? { status: "unauthorized" } : { status: "unreachable" };
      }
      if (cancelled) return;
      if (result.status === "ok") {
        setState({ status: "ready", admin: result.admin });
      } else if (result.status === "unauthorized") {
        clearToken();
        router.replace("/login");
      } else {
        setState({ status: "unreachable" });
      }
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, [router, attempt]);

  // Signing out ends the sign-in on the server first (its token stops working at once), then the login page opens
  const logout = useCallback(() => {
    void logoutAdmin().finally(() => router.replace("/login"));
  }, [router]);

  const updateAdmin = useCallback((admin: AdminUser) => {
    setState((current) => (current.status === "ready" ? { status: "ready", admin } : current));
  }, []);

  if (state.status === "ready") {
    return <AuthContext.Provider value={{ admin: state.admin, logout, updateAdmin }}>{children}</AuthContext.Provider>;
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-tint px-4 text-center">
      {state.status === "unreachable" ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-700">Cannot reach the server right now.</p>
          <Button
            onClick={() => {
              setState({ status: "checking" });
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </Button>
        </div>
      ) : (
        <p role="status" className="text-sm text-slate-500">
          Checking your session…
        </p>
      )}
    </div>
  );
}
