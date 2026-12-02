import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";
import { MobileBrand } from "@/components/auth/mobile-brand";

export const metadata: Metadata = {
  title: "Sign in",
};

export default function LoginPage() {
  return (
    <>
      <MobileBrand />

      <h1 className="text-3xl font-semibold tracking-tight text-brand-950">Welcome back</h1>
      <p className="mb-8 mt-2 text-sm text-slate-500">Sign in to manage students, questions and tests.</p>

      <LoginForm />
    </>
  );
}
