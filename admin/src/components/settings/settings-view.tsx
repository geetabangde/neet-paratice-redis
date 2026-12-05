"use client";

import { PageHeader } from "@/components/common/page-header";
import { ChangePassword } from "./change-password";
import { ManageAdmins } from "./manage-admins";
import { ProfileSettings } from "./profile-settings";
import { SignOutEverywhere } from "./sign-out-everywhere";

export function SettingsView() {
  return (
    <>
      <PageHeader title="Admin settings" description="Your name and contact details." />
      <div className="max-w-3xl space-y-6">
        <ProfileSettings />
        <ChangePassword />
        <ManageAdmins />
        <SignOutEverywhere />
      </div>
    </>
  );
}
