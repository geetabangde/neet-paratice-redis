import type { Metadata } from "next";
import AuthShell from "@/components/auth/AuthShell";
import LoginSwitcher from "@/components/auth/LoginSwitcher";

export const metadata: Metadata = {
  title: "Log in | HN QBank",
  description: "Log in to HN QBank with your phone number and an OTP or a password.",
};

export default function LoginPage() {
  return (
    <AuthShell title="Log in to HN QBank" subtitle="Enter your registered phone number">
      <LoginSwitcher />
    </AuthShell>
  );
}
