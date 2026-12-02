"use client";

import { ArrowLeft, Mail } from "lucide-react";
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { TextField } from "@/components/ui/form-controls";
import { requestPasswordReset } from "@/lib/password-api";

// Asks the backend to email a reset link (POST /api/auth/admin/forgot-password).
// The backend answers the same way for every email, so this screen cannot tell whether the email is an admin's either.
export function ForgotPasswordForm() {
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  // The backend's answer once the request was made
  const [sent, setSent] = useState<string | null>(null);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = email.trim();
    if (!clean) return setError("Enter your email address.");
    if (!/^\S+@\S+\.\S+$/.test(clean)) return setError("Enter a valid email address.");

    setError("");
    setLoading(true);
    const result = await requestPasswordReset(clean);
    setLoading(false);
    if (!result.ok) return setError(result.message);
    setSent(result.message);
  }

  if (sent !== null) {
    return (
      <div className="space-y-5">
        <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {sent}
        </p>
        <p className="text-sm text-slate-500">
          Open the email and use the link in it. Look in the spam folder too. The link works once. If nothing arrives, wait a minute and ask again.
        </p>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Back to sign in
          </Link>
          <Button variant="outline" onClick={() => setSent(null)}>
            Use another email
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <TextField
        label="Email address"
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        leftIcon={<Mail className="h-4 w-4" />}
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        error={error || undefined}
      />

      <Button type="submit" size="lg" loading={loading} className="w-full">
        {loading ? "Sending…" : "Send reset link"}
      </Button>

      <Link href="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to sign in
      </Link>
    </form>
  );
}
