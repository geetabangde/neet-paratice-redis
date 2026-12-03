"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm, type SubmitHandler } from "react-hook-form";
import { passwordLoginSchema, type PasswordLoginValues } from "@/lib/schemas/password";
import { loginWithPassword, saveToken } from "@/lib/studentAuth";
import ControlledField from "./ControlledField";
import NoticeBox from "./NoticeBox";
import { primaryButtonClass } from "./styles";
import type { Notice } from "./useOtpNotice";

// Log in with the mobile number and a password. A student who has not set a password logs in with an OTP and can set one in the profile.
export default function PasswordLoginForm() {
  const router = useRouter();
  const [notice, setNotice] = useState<Notice | null>(null);
  const {
    control,
    handleSubmit,
    formState: { isSubmitting },
  } = useForm<PasswordLoginValues>({
    resolver: zodResolver(passwordLoginSchema),
    defaultValues: { mobile: "", password: "" },
  });

  // Never log the values: they contain a password.
  const onValid: SubmitHandler<PasswordLoginValues> = async (values) => {
    setNotice(null);
    const result = await loginWithPassword(values.mobile.trim(), values.password);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.message });
      return;
    }
    saveToken(result.data.token);
    router.push("/dashboard");
  };

  return (
    <>
      <form noValidate onSubmit={handleSubmit(onValid, () => setNotice(null))} className="space-y-4">
        <ControlledField
          control={control}
          name="mobile"
          id="password-login-mobile"
          label="Phone number"
          prefix="+91"
          type="tel"
          inputMode="numeric"
          autoComplete="tel-national"
          placeholder="10-digit mobile number"
        />
        <ControlledField
          control={control}
          name="password"
          id="password-login-password"
          label="Password"
          type="password"
          autoComplete="current-password"
          placeholder="Your password"
        />
        <button suppressHydrationWarning type="submit" disabled={isSubmitting} className={primaryButtonClass}>
          {isSubmitting ? "Please wait..." : "Log in"}
        </button>
      </form>

      <NoticeBox notice={notice} />

      <p className="mt-4 text-center text-sm">
        <Link href="/login/forgot-password" className="font-semibold text-accent-dark hover:underline">
          Forgot password?
        </Link>
      </p>
      <p className="mt-2 text-center text-xs text-slate-500">No password yet? Log in with an OTP, then set one under Profile.</p>

      <p className="mt-6 text-center text-sm text-slate-600">
        New user?{" "}
        <Link href="/signup" className="font-semibold text-accent-dark hover:underline">
          Sign up
        </Link>
      </p>
    </>
  );
}
