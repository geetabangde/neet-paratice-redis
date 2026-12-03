"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { saveToken } from "@/lib/studentAuth";
import PasswordOtpForm from "./PasswordOtpForm";

// Forgot password: the OTP goes to the mobile number, then the OTP and a new password are typed. The student is logged in afterwards.
export default function ForgotPasswordForm() {
  const router = useRouter();
  return (
    <>
      <PasswordOtpForm
        idPrefix="forgot"
        submitLabel="Set new password"
        onDone={(session) => {
          saveToken(session.token);
          router.push("/dashboard");
        }}
      />
      <p className="mt-6 text-center text-sm text-slate-600">
        <Link href="/login" className="font-semibold text-accent-dark hover:underline">
          Back to log in
        </Link>
      </p>
    </>
  );
}
