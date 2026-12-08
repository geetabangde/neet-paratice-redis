"use client";

import { UserPlus } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ActiveBadge } from "@/components/common/status-badges";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TextField } from "@/components/ui/form-controls";
import { createAdmin, fetchAdmins, type AdminMember } from "@/lib/admins-api";

export function ManageAdmins() {
  const toast = useToast();
  const [admins, setAdmins] = useState<AdminMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [errors, setErrors] = useState<{ name?: string; email?: string; currentPassword?: string }>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchAdmins().then((result) => {
      if (cancelled) return;
      if (result.ok) setAdmins(result.data.admins);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const found: { name?: string; email?: string; currentPassword?: string } = {};
    if (!name.trim()) found.name = "Enter the new admin's name.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) found.email = "Enter a valid email address.";
    if (!currentPassword) found.currentPassword = "Enter your own password to add an admin.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const result = await createAdmin({ name: name.trim(), email: email.trim(), currentPassword });
    setSaving(false);
    if (!result.ok) {
      if (result.status === 409) setErrors({ email: result.message });
      else if (result.status === 403) setErrors({ currentPassword: result.message });
      else setFormError(result.message);
      toast({ title: "Could not add admin", description: result.message, tone: "error" });
      return;
    }

    setAdmins((prev) => [...prev, result.data.admin]);
    setName("");
    setEmail("");
    setCurrentPassword("");
    setErrors({});
    toast(
      result.data.emailSent
        ? { title: "Admin added", description: `A welcome email with a set-password link was sent to ${result.data.admin.email}.` }
        : {
            title: "Admin added, but the email was not sent",
            description: `Check the email settings of the server. Then ${result.data.admin.email} can use "Forgot password" on the admin login page.`,
            tone: "error",
          },
    );
  }

  return (
    <Card>
      <CardHeader
        title="Admin accounts"
        description="Add a new admin. They will receive an email with a link to set their password."
      />
      <CardContent className="space-y-6">
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="grid gap-4 sm:grid-cols-2">
          <TextField
            label="Full name"
            required
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((prev) => ({ ...prev, name: undefined }));
            }}
            error={errors.name}
            placeholder="e.g. Dr. Ananya Sharma"
          />
          <TextField
            label="Email address"
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrors((prev) => ({ ...prev, email: undefined }));
            }}
            error={errors.email}
            placeholder="e.g. ananya@example.com"
          />
          <TextField
            label="Your current password"
            type="password"
            autoComplete="current-password"
            required
            value={currentPassword}
            onChange={(e) => {
              setCurrentPassword(e.target.value);
              setErrors((prev) => ({ ...prev, currentPassword: undefined }));
            }}
            error={errors.currentPassword}
          />
          {formError ? (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700 sm:col-span-2">
              {formError}
            </p>
          ) : null}
          <div className="sm:col-span-2">
            <Button type="submit" loading={saving} leftIcon={<UserPlus className="h-4 w-4" />}>
              Add admin &amp; send email
            </Button>
          </div>
        </form>

        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current admins</h3>
          {loading ? (
            <p className="mt-2 text-sm text-slate-500">Loading admins...</p>
          ) : admins.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No admins found.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200">
              {admins.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900">{member.name}</p>
                    <p className="truncate text-xs text-slate-500">{member.email}</p>
                  </div>
                  <ActiveBadge status={member.status} />
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
