import type { Metadata } from "next";
import { ForgotPasswordForm } from "@/components/auth/forgot-password-form";
import { MobileBrand } from "@/components/auth/mobile-brand";

export const metadata: Metadata = {
  title: "Forgot password",
};

export default function ForgotPasswordPage() {
  return (
    <>
      <MobileBrand />

      <h1 className="text-3xl font-semibold tracking-tight text-brand-950">Forgot your password?</h1>
      <p className="mb-8 mt-2 text-sm text-slate-500">Enter your admin email address. We will email you a link to choose a new password.</p>

      <ForgotPasswordForm />
    </>
  );
}
