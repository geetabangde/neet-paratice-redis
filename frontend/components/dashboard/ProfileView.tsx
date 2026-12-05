"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useState } from "react";
import { useForm, type SubmitHandler } from "react-hook-form";
import ControlledField from "@/components/auth/ControlledField";
import NoticeBox from "@/components/auth/NoticeBox";
import { useStudent } from "@/components/auth/StudentGate";
import { primaryButtonClass } from "@/components/auth/styles";
import type { Notice } from "@/components/auth/useOtpNotice";
import { profileSchema, type ProfileValues } from "@/lib/schemas/password";
import { getToken, updateProfile } from "@/lib/studentAuth";

const sectionClass = "rounded-2xl bg-white p-5 shadow-sm sm:p-6";

// The student's own page: name and email. Students log in with an OTP.
export default function ProfileView() {
  return (
    <div className="mt-6 grid max-w-2xl gap-6">
      <DetailsSection />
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
