"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, type SubmitHandler } from "react-hook-form";
import ControlledField from "@/components/auth/ControlledField";
import NoticeBox from "@/components/auth/NoticeBox";
import PasswordOtpForm from "@/components/auth/PasswordOtpForm";
import { useStudent } from "@/components/auth/StudentGate";
import { primaryButtonClass } from "@/components/auth/styles";
import type { Notice } from "@/components/auth/useOtpNotice";
import { changePasswordSchema, profileSchema, type ChangePasswordValues, type ProfileValues } from "@/lib/schemas/password";
import { changePassword, getToken, saveToken, updateProfile, type Session } from "@/lib/studentAuth";

const sectionClass = "rounded-2xl bg-white p-5 shadow-sm sm:p-6";

// The student's own page: name and email, and the password. A student can always log in with an OTP; a password is an extra way in.
export default function ProfileView() {
  return (
    <div className="mt-6 grid max-w-2xl gap-6">
      <DetailsSection />
      <PasswordSection />
    </div>
  );
}

function DetailsSection() {
  const { student, updateStudent } = useStudent();
  const [notice, setNotice] = useState<Notice | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    formState: { isDirty, isSubmitting },
  } = useForm<ProfileValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: { name: student.name, email: student.email },
  });

  const onValid: SubmitHandler<ProfileValues> = async (values) => {
    setNotice(null);
    const token = getToken();
    if (!token) return;
    const result = await updateProfile(token, { name: values.name.trim(), email: values.email.trim() });
    if (!result.ok) {
      setNotice({ tone: "error", text: result.message });
      return;
    }
    updateStudent(result.data.student);
    // The saved values are the new starting point: the button goes grey until something changes again
    reset({ name: result.data.student.name, email: result.data.student.email });
    setNotice({ tone: "info", text: "Your details were saved." });
  };

  return (
    <section aria-labelledby="profile-details" className={sectionClass}>
      <h2 id="profile-details" className="text-base font-semibold">
        Your details
      </h2>
      <form noValidate onSubmit={handleSubmit(onValid, () => setNotice(null))} className="mt-4 space-y-4">
        <ControlledField control={control} name="name" id="profile-name" label="Full name" autoComplete="name" maxLength={100} />
        <ControlledField control={control} name="email" id="profile-email" label="Email address" type="email" autoComplete="email" maxLength={190} />
        <div>
          <p className="text-xs font-medium text-slate-600">Phone number</p>
          <p className="mt-1.5 flex h-11 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">+91 {student.mobile}</p>
          <p className="mt-1 text-xs text-slate-500">Your phone number is your login, so it cannot be changed here. Contact support to change it.</p>
        </div>
        <button suppressHydrationWarning type="submit" disabled={!isDirty || isSubmitting} className={`${primaryButtonClass} disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:px-8`}>
          {isSubmitting ? "Saving..." : "Save details"}
        </button>
      </form>
      <NoticeBox notice={notice} />
    </section>
  );
}

function PasswordSection() {
  const { student, updateStudent } = useStudent();
  // A student who has a password and forgot it can set a new one with an OTP instead of typing the current one
  const [resetting, setResetting] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  // The password was set or changed: the answer carries a fresh token (every other login of this student ended)
  function done(session: Session, text: string) {
    saveToken(session.token);
    updateStudent(session.student);
    setResetting(false);
    setNotice({ tone: "info", text });
  }

  return (
    <section aria-labelledby="profile-password" className={sectionClass}>
      <h2 id="profile-password" className="text-base font-semibold">
        Password
      </h2>

      {!student.hasPassword ? (
        <>
          <p className="mt-1 text-sm text-slate-600">
            You log in with an OTP. You can also set a password and use it instead. To set one, we send an OTP to your phone first.
          </p>
          <div className="mt-4">
            <PasswordOtpForm idPrefix="profile-set" fixedMobile={student.mobile} submitLabel="Set password" onDone={(session) => done(session, "Your password is set. You can use it to log in.")} />
          </div>
        </>
      ) : resetting ? (
        <>
          <p className="mt-1 text-sm text-slate-600">Set a new password with an OTP sent to your phone.</p>
          <div className="mt-4">
            <PasswordOtpForm idPrefix="profile-reset" fixedMobile={student.mobile} submitLabel="Set new password" onDone={(session) => done(session, "Your password was changed. You were logged out of your other devices.")} />
          </div>
          <button suppressHydrationWarning type="button" onClick={() => setResetting(false)} className="mt-4 text-sm font-semibold text-accent-dark hover:underline">
            Cancel
          </button>
        </>
      ) : (
        <>
          <p className="mt-1 text-sm text-slate-600">Change your password. You will be logged out of your other devices.</p>
          <ChangePasswordForm onDone={(session) => done(session, "Your password was changed. You were logged out of your other devices.")} />
          <button suppressHydrationWarning type="button" onClick={() => setResetting(true)} className="mt-4 text-sm font-semibold text-accent-dark hover:underline">
            Forgot your current password? Reset it with an OTP
          </button>
        </>
      )}
      <NoticeBox notice={notice} />
    </section>
  );
}

function ChangePasswordForm({ onDone }: { onDone: (session: Session) => void }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const {
    control,
    handleSubmit,
    reset,
    formState: { isSubmitting },
  } = useForm<ChangePasswordValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
  });

  // Never log the values: they are passwords.
  const onValid: SubmitHandler<ChangePasswordValues> = async (values) => {
    setNotice(null);
    const token = getToken();
    if (!token) return;
    const result = await changePassword(token, values.currentPassword, values.newPassword);
    if (!result.ok) {
      setNotice({ tone: "error", text: result.message });
      return;
    }
    reset();
    onDone(result.data);
  };

  return (
    <>
      <form noValidate onSubmit={handleSubmit(onValid, () => setNotice(null))} className="mt-4 space-y-4">
        <ControlledField control={control} name="currentPassword" id="profile-current-password" label="Current password" type="password" autoComplete="current-password" />
        <ControlledField
          control={control}
          name="newPassword"
          id="profile-new-password"
          label="New password"
          type="password"
          autoComplete="new-password"
          placeholder="8 or more characters, with a letter and a number"
        />
        <ControlledField control={control} name="confirmPassword" id="profile-confirm-password" label="Confirm new password" type="password" autoComplete="new-password" />
        <button suppressHydrationWarning type="submit" disabled={isSubmitting} className={`${primaryButtonClass} sm:w-auto sm:px-8`}>
          {isSubmitting ? "Saving..." : "Change password"}
        </button>
      </form>
      <NoticeBox notice={notice} />
    </>
  );
}
