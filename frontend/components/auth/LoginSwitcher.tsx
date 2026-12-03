"use client";

import { useState } from "react";
import LoginForm from "./LoginForm";
import PasswordLoginForm from "./PasswordLoginForm";

type Mode = "otp" | "password";

const tabClass = (active: boolean) =>
  `flex-1 rounded-full px-3 py-2 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
    active ? "bg-white text-brand-950 shadow-sm" : "text-slate-600 hover:text-brand-950"
  }`;

// The login page: with an OTP (always possible) or with a password (for a student who has set one)
export default function LoginSwitcher() {
  const [mode, setMode] = useState<Mode>("otp");

  return (
    <>
      <div role="group" aria-label="How to log in" className="mb-5 flex rounded-full bg-slate-100 p-1">
        <button suppressHydrationWarning type="button" aria-pressed={mode === "otp"} onClick={() => setMode("otp")} className={tabClass(mode === "otp")}>
          Log in with OTP
        </button>
        <button suppressHydrationWarning type="button" aria-pressed={mode === "password"} onClick={() => setMode("password")} className={tabClass(mode === "password")}>
          Log in with password
        </button>
      </div>
      {mode === "otp" ? <LoginForm /> : <PasswordLoginForm />}
    </>
  );
}
