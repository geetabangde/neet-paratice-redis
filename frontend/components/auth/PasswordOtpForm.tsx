"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, type SubmitHandler } from "react-hook-form";
import { OTP_LENGTH } from "@/lib/schemas/fields";
import { getOtpPasswordSchema, type OtpPasswordValues } from "@/lib/schemas/password";
import { requestPasswordOtp, resetPassword, type Session } from "@/lib/studentAuth";
import ControlledField from "./ControlledField";
import NoticeBox from "./NoticeBox";
import { outlineButtonClass, primaryButtonClass } from "./styles";
import { useOtpNotice } from "./useOtpNotice";

type PasswordOtpFormProps = {
  // Set: the student is signed in and the OTP goes to this number (the profile page). Not set: the mobile number is typed (forgot password).
  fixedMobile?: string;
  // The text of the last button, e.g. "Set password"
  submitLabel: string;
  // The password was set: the answer carries the student and a fresh token (every older login has ended)
  onDone: (session: Session) => void;
  // Keeps the ids of the fields apart when the form is used twice on a page
  idPrefix: string;
};

const maskMobile = (mobile: string) => `+91 ${mobile.slice(0, 2)}******${mobile.slice(-2)}`;

// Set a password (or reset a forgotten one): the OTP goes to the mobile number, then the OTP and the new password are sent together.
export default function PasswordOtpForm({ fixedMobile, submitLabel, onDone, idPrefix }: PasswordOtpFormProps) {
  // false = asking for the OTP, true = the OTP box and the new password boxes are showing
  const [otpStep, setOtpStep] = useState(false);
  const [resending, setResending] = useState(false);
  const { notice, seconds, otpSent, failed, clear } = useOtpNotice();

  const {
    control,
    handleSubmit,
    getValues,
    reset,
    formState: { isSubmitting },
  } = useForm<OtpPasswordValues>({
    resolver: zodResolver(getOtpPasswordSchema(otpStep)),
    defaultValues: { mobile: fixedMobile ?? "", otp: "", newPassword: "", confirmPassword: "" },
  });

  const mobileNow = () => (fixedMobile ?? getValues("mobile")).trim();

  // Never log the values: they contain an OTP and a password.
  const onValid: SubmitHandler<OtpPasswordValues> = async (values) => {
    clear();
    if (!otpStep) {
      const result = await requestPasswordOtp(mobileNow());
      if (!result.ok) return failed(result);
      setOtpStep(true);
      otpSent(result.message, result.data);
      return;
    }
    const result = await resetPassword(mobileNow(), values.otp.trim(), values.newPassword);
    // Only the words: the "wait N seconds" countdown belongs to asking for an OTP
    if (!result.ok) return failed({ message: result.message });
    onDone(result.data);
  };

  async function resendOtp() {
    setResending(true);
    const result = await requestPasswordOtp(mobileNow());
    setResending(false);
    if (result.ok) otpSent(result.message, result.data);
    else failed(result);
  }

  function changeNumber() {
    setOtpStep(false);
    clear();
    reset({ mobile: getValues("mobile"), otp: "", newPassword: "", confirmPassword: "" });
  }

  return (
    <>
      <form noValidate onSubmit={handleSubmit(onValid, clear)} className="space-y-4">
        {fixedMobile ? null : (
          <ControlledField
            control={control}
            name="mobile"
            id={`${idPrefix}-mobile`}
            label="Phone number"
            prefix="+91"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            placeholder="10-digit mobile number"
          />
        )}
        {fixedMobile && !otpStep ? <p className="text-sm text-slate-600">An OTP will be sent to {maskMobile(fixedMobile)}.</p> : null}
        {otpStep ? (
          <>
            <ControlledField
              control={control}
              name="otp"
              id={`${idPrefix}-otp`}
              label="OTP"
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder={`${OTP_LENGTH}-digit OTP`}
              maxLength={OTP_LENGTH}
            />
            <ControlledField
              control={control}
              name="newPassword"
              id={`${idPrefix}-new-password`}
              label="New password"
              type="password"
              autoComplete="new-password"
              placeholder="8 or more characters, with a letter and a number"
            />
            <ControlledField
              control={control}
              name="confirmPassword"
              id={`${idPrefix}-confirm-password`}
              label="Confirm new password"
              type="password"
              autoComplete="new-password"
              placeholder="Type the new password again"
            />
          </>
        ) : null}

        <button suppressHydrationWarning type="submit" disabled={isSubmitting} className={primaryButtonClass}>
          {isSubmitting ? "Please wait..." : otpStep ? submitLabel : "Get OTP"}
        </button>

        {otpStep ? (
          <div className={`grid gap-3 ${fixedMobile ? "grid-cols-1" : "grid-cols-2"}`}>
            <button
              suppressHydrationWarning
              type="button"
              onClick={resendOtp}
              disabled={resending || isSubmitting || seconds > 0}
              className={`${outlineButtonClass} disabled:cursor-not-allowed disabled:opacity-60`}
            >
              {seconds > 0 ? `Resend OTP (${seconds}s)` : "Resend OTP"}
            </button>
            {fixedMobile ? null : (
              <button suppressHydrationWarning type="button" onClick={changeNumber} className={outlineButtonClass}>
                Change number
              </button>
            )}
          </div>
        ) : null}
      </form>

      <NoticeBox notice={notice} />
    </>
  );
}
