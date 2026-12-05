"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type SubmitEvent } from "react";
import { useOtpNotice } from "@/components/auth/useOtpNotice";
import { CheckIcon } from "@/components/ui/Icons";
import { trialPerks } from "@/data/landing";
import { OTP_LENGTH } from "@/lib/schemas/fields";
import { requestSignupOtp, saveToken, verifySignup } from "@/lib/studentAuth";
import { isValidEmail, isValidMobile } from "@/lib/validation";

type FieldName = "name" | "mobile" | "email";
type FormErrors = Partial<Record<FieldName | "otp", string>>;

function validateDetails(values: Record<FieldName, string>): FormErrors {
  const errors: FormErrors = {};
  if (!values.name.trim()) errors.name = "Please enter your full name.";
  if (!isValidMobile(values.mobile)) {
    errors.mobile = "Enter a valid 10-digit mobile number.";
  }
  if (!isValidEmail(values.email)) {
    errors.email = "Enter a valid email address.";
  }
  return errors;
}

const inputClass =
  "mt-2 h-11 w-full rounded-lg border bg-white/15 px-3 text-xs text-white placeholder:text-white/50 focus:outline-2 focus:outline-accent";

export default function FreeTrialSection() {
  const router = useRouter();
  const [values, setValues] = useState<Record<FieldName, string>>({
    name: "",
    mobile: "",
    email: "",
  });
  const [otp, setOtp] = useState("");
  const [otpStep, setOtpStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [activated, setActivated] = useState(false);
  const { notice, seconds, otpSent, failed, clear } = useOtpNotice();

  function handleChange(field: FieldName, value: string) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  function backToDetails() {
    setOtpStep(false);
    setOtp("");
    setErrors({});
    clear();
  }

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    clear();

    const details = {
      name: values.name.trim(),
      mobile: values.mobile.trim(),
      email: values.email.trim(),
    };

    if (!otpStep) {
      const found = validateDetails(values);
      setErrors(found);
      if (Object.keys(found).length > 0) return;

      setSubmitting(true);
      const result = await requestSignupOtp(details);
      setSubmitting(false);
      if (!result.ok) {
        failed(result);
        return;
      }
      setOtpStep(true);
      otpSent(result.message, result.data);
      return;
    }

    const trimmedOtp = otp.trim();
    if (!new RegExp(`^\\d{${OTP_LENGTH}}$`).test(trimmedOtp)) {
      setErrors({ otp: `Enter the ${OTP_LENGTH}-digit OTP.` });
      return;
    }
    setErrors({});

    setSubmitting(true);
    const result = await verifySignup(details, trimmedOtp);
    setSubmitting(false);
    if (!result.ok) {
      failed(result);
      return;
    }
    saveToken(result.data.token);
    setActivated(true);
    router.push("/dashboard");
  }

  async function resendOtp() {
    setResending(true);
    const result = await requestSignupOtp({
      name: values.name.trim(),
      mobile: values.mobile.trim(),
      email: values.email.trim(),
    });
    setResending(false);
    if (result.ok) otpSent(result.message, result.data);
    else failed(result);
  }

  const fields: { name: FieldName; label: string; type: string; placeholder: string; autoComplete: string; prefix?: string }[] = [
    { name: "name", label: "Full name", type: "text", placeholder: "Full name", autoComplete: "name" },
    { name: "mobile", label: "Mobile number", type: "tel", placeholder: "10-digit mobile number", autoComplete: "tel-national", prefix: "+91" },
    { name: "email", label: "Email address", type: "email", placeholder: "Email address", autoComplete: "email" },
  ];

  return (
    <section id="trial" aria-labelledby="trial-heading" className="bg-white px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto grid max-w-6xl items-start gap-10 rounded-[40px] bg-brand-950 bg-[radial-gradient(ellipse_at_35%_50%,#0b4250_0%,#06303a_30%,#031a20_65%,#021214_100%)] p-6 text-white sm:p-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
        <div>
          <h2 id="trial-heading" className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
            Book Your Instant Free Trial.
          </h2>
          <p className="mt-5 max-w-md text-sm text-white/80">
            Tell us where you are in your prep. We&apos;ll set you up with trial
            access, no payment required.
          </p>
          <ul className="mt-6 space-y-3 text-sm text-white/80">
            {trialPerks.map((perk) => (
              <li key={perk} className="flex items-center gap-2">
                <span className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-accent/25 text-accent">
                  <CheckIcon className="h-3 w-3" />
                </span>
                {perk}
              </li>
            ))}
          </ul>
        </div>

        <form
          noValidate
          onSubmit={handleSubmit}
          className="rounded-2xl bg-white/10 p-5"
        >
          {otpStep ? (
            <>
              <p className="text-xs text-white/80">
                Enter the {OTP_LENGTH}-digit OTP for{" "}
                <span className="font-semibold text-white">+91 {values.mobile.trim()}</span>.
              </p>

              <div className="mt-4">
                <label htmlFor="trial-otp" className="text-xs text-white">
                  OTP
                </label>
                <input
                  suppressHydrationWarning
                  id="trial-otp"
                  name="otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={OTP_LENGTH}
                  placeholder={`${OTP_LENGTH}-digit OTP`}
                  value={otp}
                  onChange={(e) => setOtp(e.target.value)}
                  aria-invalid={errors.otp ? true : undefined}
                  aria-describedby={errors.otp ? "trial-otp-error" : undefined}
                  className={`${inputClass} ${errors.otp ? "border-rose-400" : "border-white/10"}`}
                />
                {errors.otp ? (
                  <p id="trial-otp-error" className="mt-1 text-xs text-rose-300">
                    {errors.otp}
                  </p>
                ) : null}
              </div>

              <button
                suppressHydrationWarning
                type="submit"
                disabled={submitting || activated}
                className="mt-6 h-11 w-full rounded-full bg-accent text-sm font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting || activated ? "Please wait..." : "Verify & Start Free Trial"}
              </button>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={() => void resendOtp()}
                  disabled={resending || submitting || seconds > 0}
                  className="h-10 rounded-full border border-white/20 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {seconds > 0 ? `Resend OTP (${seconds}s)` : "Resend OTP"}
                </button>
                <button
                  suppressHydrationWarning
                  type="button"
                  onClick={backToDetails}
                  disabled={submitting}
                  className="h-10 rounded-full border border-white/20 text-xs font-semibold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Change details
                </button>
              </div>
            </>
          ) : (
            <>
              {fields.map((f, index) => {
                const error = errors[f.name];
                return (
                  <div key={f.name} className={index === 0 ? "" : "mt-4"}>
                    <label htmlFor={`trial-${f.name}`} className="text-xs text-white">
                      {f.label}
                    </label>
                    {f.prefix ? (
                      <div
                        className={`mt-2 flex h-11 w-full items-center overflow-hidden rounded-lg border bg-white/15 focus-within:outline-2 focus-within:outline-accent ${
                          error ? "border-rose-400" : "border-white/10"
                        }`}
                      >
                        <span className="border-r border-white/15 px-3 text-xs text-white/70">{f.prefix}</span>
                        <input
                          suppressHydrationWarning
                          id={`trial-${f.name}`}
                          name={f.name}
                          type={f.type}
                          inputMode="numeric"
                          autoComplete={f.autoComplete}
                          placeholder={f.placeholder}
                          value={values[f.name]}
                          onChange={(e) => handleChange(f.name, e.target.value)}
                          aria-invalid={error ? true : undefined}
                          aria-describedby={error ? `trial-${f.name}-error` : undefined}
                          className="h-full w-full bg-transparent px-3 text-xs text-white placeholder:text-white/50 focus:outline-none"
                        />
                      </div>
                    ) : (
                      <input
                        suppressHydrationWarning
                        id={`trial-${f.name}`}
                        name={f.name}
                        type={f.type}
                        autoComplete={f.autoComplete}
                        placeholder={f.placeholder}
                        value={values[f.name]}
                        onChange={(e) => handleChange(f.name, e.target.value)}
                        aria-invalid={error ? true : undefined}
                        aria-describedby={error ? `trial-${f.name}-error` : undefined}
                        className={`${inputClass} ${error ? "border-rose-400" : "border-white/10"}`}
                      />
                    )}
                    {error ? (
                      <p id={`trial-${f.name}-error`} className="mt-1 text-xs text-rose-300">
                        {error}
                      </p>
                    ) : null}
                  </div>
                );
              })}

              <button
                suppressHydrationWarning
                type="submit"
                disabled={submitting}
                className="mt-6 h-11 w-full rounded-full bg-accent text-sm font-semibold text-white transition-colors hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? "Please wait..." : "Start Free Trial"}
              </button>
            </>
          )}

          <div role="status" aria-live="polite">
            {activated ? (
              <p className="mt-3 rounded-lg bg-emerald-500/15 p-3 text-xs text-emerald-200">
                Your Free Trial account is ready! Taking you to your dashboard...
              </p>
            ) : notice ? (
              <p
                className={`mt-3 rounded-lg p-3 text-xs ${
                  notice.tone === "error"
                    ? "bg-rose-500/20 text-rose-200"
                    : "bg-emerald-500/15 text-emerald-200"
                }`}
              >
                {notice.text}
              </p>
            ) : null}
          </div>

          <p className="mt-3 text-[10px] text-white/60">
            By submitting, I agree to be contacted by call, SMS, email or
            WhatsApp and accept the{" "}
            <Link href="/terms" className="underline hover:text-white">
              Terms of Use
            </Link>
            .
          </p>
        </form>
      </div>
    </section>
  );
}
