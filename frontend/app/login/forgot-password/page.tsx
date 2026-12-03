import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import ForgotPasswordForm from "@/components/auth/ForgotPasswordForm";

export const metadata: Metadata = {
  title: "Forgot password | HN QBank",
  description: "Set a new HN QBank password with an OTP sent to your phone.",
  robots: { index: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Forgot password" subtitle="We will send an OTP to your registered phone number">
      <ForgotPasswordForm />
    </AuthShell>
  );
}
