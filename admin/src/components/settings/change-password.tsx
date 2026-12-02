"use client";

import { useState, type FormEvent } from "react";
import { PasswordField } from "@/components/auth/password-field";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { setToken } from "@/lib/auth";
import { changePassword } from "@/lib/password-api";

interface PasswordErrors {
  current?: string;
  next?: string;
  confirm?: string;
}

// Changes the password of the signed-in admin (POST /api/admin/change-password). The current password is asked for again,
// and every other sign-in of this admin ends: the backend sends a fresh token for this one and it is kept here.
export function ChangePassword() {
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [saving, setSaving] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const found: PasswordErrors = {};
    if (!current) found.current = "Enter your current password.";
    if (next.length < 8) found.next = "Use at least 8 characters.";
    else if (next === current) found.next = "Choose a password that is different from the current one.";
    if (confirm !== next) found.confirm = "The two new passwords are not the same.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const result = await changePassword(current, next);
    setSaving(false);
    if (!result.ok) {
      // 403 = the current password is wrong; any other answer (too weak, too many tries, no connection) is about the new one
      setErrors(result.status === 403 ? { current: result.message } : { next: result.message });
      return;
    }
    setToken(result.data.token);
    setCurrent("");
    setNext("");
    setConfirm("");
    toast({ title: "Password changed", description: "Your other sign-ins were ended. Use the new password from now on." });
  }

  return (
    <Card>
      <CardHeader title="Change password" description="Use a password only you know. Changing it signs you out everywhere else." />
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <PasswordField
            label="Current password"
            autoComplete="current-password"
            value={current}
            onChange={(event) => setCurrent(event.target.value)}
            error={errors.current}
            wrapperClassName="max-w-md"
          />
          <PasswordField
            label="New password"
            autoComplete="new-password"
            hint="At least 8 characters, with a letter and a number. Not a common password."
            value={next}
            onChange={(event) => setNext(event.target.value)}
            error={errors.next}
            wrapperClassName="max-w-md"
          />
          <PasswordField
            label="Confirm new password"
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
            error={errors.confirm}
            wrapperClassName="max-w-md"
          />
          <div className="flex justify-end">
            <Button type="submit" loading={saving}>
              {saving ? "Saving…" : "Change password"}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
