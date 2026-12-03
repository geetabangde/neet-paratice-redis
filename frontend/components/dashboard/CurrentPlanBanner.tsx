"use client";

import { fetchMyPlan } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function niceDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

// Tells the student which plan is active on the Plans screen (and which test it was activated from, or unlocked single tests).
export default function CurrentPlanBanner() {
  const { state } = useStudentFetch(fetchMyPlan);
  if (state.status !== "ready") return null;
  const plan = state.data.plan;
  const unlockedTests = state.data.unlockedTests ?? [];
  if (!plan && unlockedTests.length === 0) return null;

  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      {plan ? (
        <p
          role="status"
          className={`w-fit rounded-full px-5 py-2 text-center text-xs font-semibold ${plan.active ? "bg-green-100 text-green-800" : "bg-rose-50 text-rose-700"}`}
        >
          {plan.active ? "Your plan" : "Your plan ended"}: {plan.name}
          {plan.expiresAt ? (plan.active ? ` · active until ${niceDate(plan.expiresAt)}` : ` · ended on ${niceDate(plan.expiresAt)}`) : ""}
          {plan.sourceTestTitle ? ` · Activated from: ${plan.sourceTestTitle}` : ""}
        </p>
      ) : null}
      {unlockedTests.length > 0 ? (
        <p role="status" className="w-fit rounded-full bg-green-100 px-5 py-2 text-center text-xs font-semibold text-green-800">
          Unlocked {unlockedTests.length === 1 ? "test" : "tests"}: {unlockedTests.map((t) => t.title).join(", ")}
        </p>
      ) : null}
    </div>
  );
}
