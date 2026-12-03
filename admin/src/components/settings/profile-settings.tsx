"use client";

import { useState, type FormEvent } from "react";
import { roleLabel } from "@/components/layout/header";
import { useAuth } from "@/components/providers/auth-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TextAreaField, TextField } from "@/components/ui/form-controls";
import { updateProfile } from "@/lib/profile-api";

const ABOUT_LIMIT = 500;

interface ProfileErrors {
  name?: string;
  email?: string;
  phone?: string;
  currentPassword?: string;
}

// The admin's own details. They are saved on the server (name, email, mobile number, about), and the top bar shows the new name at once.
// Changing the email address also asks for the current password: the email is where "Forgot password" links go.
export function ProfileSettings() {
  const toast = useToast();
  const { admin, updateAdmin } = useAuth();
  const [name, setName] = useState(admin.name);
  const [email, setEmail] = useState(admin.email);
  const [phone, setPhone] = useState(admin.phone);
  const [about, setAbout] = useState(admin.about);
  const [currentPassword, setCurrentPassword] = useState("");
  const [errors, setErrors] = useState<ProfileErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const emailChanged = email.trim().toLowerCase() !== admin.email.toLowerCase();
  const changed = name.trim() !== admin.name || emailChanged || phone.trim() !== admin.phone || about.trim() !== admin.about;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    const found: ProfileErrors = {};
    if (!name.trim()) found.name = "Enter your name.";
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) found.email = "Enter a valid email address.";
    const digits = phone.replace(/\D/g, "").length;
    if (!/^[0-9+()\-\s]+$/.test(phone.trim()) || digits < 10 || digits > 15) found.phone = "Enter a mobile number with 10 to 15 digits.";
    if (emailChanged && currentPassword === "") found.currentPassword = "Enter your current password to change your email address.";
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const result = await updateProfile({ name, email, phone, about, ...(emailChanged ? { currentPassword } : {}) });
    setSaving(false);
    if (!result.ok) {
      // 403: the current password was wrong. 409: another admin has this email. Anything else is shown above the button.
      if (result.status === 403) setErrors({ currentPassword: result.message });
      else if (result.status === 409) setErrors({ email: result.message });
      else setFormError(result.message);
      toast({ title: "Profile not saved", description: result.message, tone: "error" });
      return;
    }
    const saved = result.data.admin;
    updateAdmin(saved);
    setName(saved.name);
    setEmail(saved.email);
    setPhone(saved.phone);
    setAbout(saved.about);
    setCurrentPassword("");
    setErrors({});
    toast({ title: "Profile updated", description: "Your details were saved." });
  }

  return (
    <Card>
      <CardHeader title="Admin profile" description="Your name and contact details" />
      <CardContent>
        <form onSubmit={(event) => void onSubmit(event)} noValidate className="space-y-5">
          <div className="flex items-center gap-4">
            <Avatar name={name || "A"} size="lg" />
            <div>
              <p className="font-semibold text-slate-900">{name || "Your name"}</p>
              <p className="text-sm text-slate-500">{roleLabel(admin.role)}</p>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField label="Full name" required value={name} maxLength={100} onChange={(e) => setName(e.target.value)} error={errors.name} />
            <TextField label="Role" value={roleLabel(admin.role)} readOnly disabled hint="Only a super admin can change roles." />
            <TextField label="Email address" type="email" required value={email} maxLength={190} onChange={(e) => setEmail(e.target.value)} error={errors.email} />
            <TextField
              label="Mobile number"
              type="tel"
              required
              value={phone}
              maxLength={20}
              placeholder="+91 98765 43210"
              onChange={(e) => setPhone(e.target.value)}
              error={errors.phone}
            />
            {emailChanged ? (
              <TextField
                label="Current password"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                error={errors.currentPassword}
                hint="Asked only when you change your email address."
                wrapperClassName="sm:col-span-2 sm:max-w-sm"
              />
            ) : null}
            <TextAreaField
              label="About"
              rows={3}
              value={about}
              maxLength={ABOUT_LIMIT}
              onChange={(e) => setAbout(e.target.value)}
              hint={`${about.length}/${ABOUT_LIMIT}`}
              wrapperClassName="sm:col-span-2"
            />
          </div>
          {formError ? (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
              {formError}
            </p>
          ) : null}
          <div className="flex items-center justify-end gap-3">
            {changed ? null : <span className="text-xs text-slate-500">No changes to save.</span>}
            <Button type="submit" loading={saving} disabled={!changed}>
              Save profile
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
