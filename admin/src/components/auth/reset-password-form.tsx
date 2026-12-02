"use client";

import { CheckCircle2 } from "lucide-react";
import Link from "next/link";
import { useState, useSyncExternalStore, type FormEvent } from "react";
import { Button, buttonStyles } from "@/components/ui/button";
import { PasswordField } from "@/components/auth/password-field";
import { resetPassword } from "@/lib/password-api";

// The secret of the emailed link is after the "#": /reset-password#token=...  A browser never sends that part to a server,
// so it stays out of access logs. It is read here in the browser.
function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const readToken = () => window.location.hash.match(/token=([0-9a-fA-F]+)/)?.[1] ?? "";
const noToken = () => "";
const subscribeNothing = () => () => {};

interface ResetErrors {
  password?: string;
  confirm?: string;
}

// Sets the new password with the secret from the email (POST /api/auth/admin/reset-password)
export function ResetPasswordForm() {
  const token = useSyncExternalStore(subscribeToHash, readToken, noToken);
  // Before the page is in the browser the secret cannot be read: show nothing instead of "the link is broken"
  const inBrowser = useSyncExternalStore(subscribeNothing, () => true, () => false);

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<ResetErrors>({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: ResetErrors = {};
    if (password.length < 8) found.password = "Use at least 8 characters.";
    if (confirm !== password) found.confirm = "The two passwords are not the same.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setServerError("");
    setLoading(true);
    const result = await resetPassword(token, password);
    setLoading(false);
    if (!result.ok) return setServerError(result.message);
    // The secret is spent: take it out of the address bar
    window.history.replaceState(null, "", window.location.pathname);
    setDone(true);
  }

  if (done) {
    return (
      <div className="space-y-5">
        <p role="status" className="flex items-start gap-2 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Your password was changed. Sign in with the new password.
        </p>
        <Link href="/login" className={buttonStyles({ size: "lg", className: "w-full" })}>
          Go to sign in
        </Link>
      </div>
    );
  }

  if (!inBrowser) return null;

  if (!token) {
    return (
      <div className="space-y-5">
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          This page needs the link from the reset email. Open the link in the email again, or ask for a new one.
        </p>
        <Link href="/forgot-password" className={buttonStyles({ size: "lg", className: "w-full" })}>
          Ask for a new link
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <PasswordField
        label="New password"
        autoComplete="new-password"
        placeholder="Choose a new password"
        hint="At least 8 characters, with a letter and a number. Not a common password."
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        error={errors.password}
      />
      <PasswordField
        label="Confirm new password"
        autoComplete="new-password"
        placeholder="Type it again"
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        error={errors.confirm}
      />

      {serverError ? (
        <div role="alert" className="space-y-2 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          <p>{serverError}</p>
          {/not valid or has expired/i.test(serverError) ? (
            <Link href="/forgot-password" className="font-medium underline">
              Ask for a new link
            </Link>
          ) : null}
        </div>
      ) : null}

      <Button type="submit" size="lg" loading={loading} className="w-full">
        {loading ? "Saving…" : "Change password"}
      </Button>
    </form>
  );
}
