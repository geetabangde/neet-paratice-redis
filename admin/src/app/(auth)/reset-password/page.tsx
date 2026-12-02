import type { Metadata } from "next";
import { MobileBrand } from "@/components/auth/mobile-brand";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";

export const metadata: Metadata = {
  title: "Choose a new password",
  // The address of this page carries a secret after the "#". Keep search engines and referrers away from it.
  robots: { index: false },
};

export default function ResetPasswordPage() {
  return (
    <>
      <MobileBrand />

      <h1 className="text-3xl font-semibold tracking-tight text-brand-950">Choose a new password</h1>
      <p className="mb-8 mt-2 text-sm text-slate-500">You came here from the reset email. Pick a password only you know.</p>

      <ResetPasswordForm />
    </>
  );
}
