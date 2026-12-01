"use client";

import { fetchMyPlan, fetchPlanOffers } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import PlanOfferCard from "./PlanOfferCard";

const messageClass = "mt-8 rounded-xl bg-white p-6 text-center text-sm text-slate-600";

// The plans the student can buy, loaded from the server (the admin panel sets their names, prices and features).
// The plan the student already has is marked "Active plan".
export default function PlanGrid() {
  const { state, reload } = useStudentFetch(fetchPlanOffers);
  const { state: mine } = useStudentFetch(fetchMyPlan);
  const activeName = mine.status === "ready" && mine.data.plan?.active ? mine.data.plan.name : null;

  if (state.status === "loading") {
    return (
      <p role="status" className={messageClass}>
        Loading the plans...
      </p>
    );
  }
  if (state.status !== "ready") {
    return (
      <div role="alert" className={`${messageClass} flex flex-wrap items-center justify-center gap-3`}>
        {state.status === "error" ? state.message : "The plans could not be loaded."}
        <button
          suppressHydrationWarning
          type="button"
          onClick={reload}
          className="rounded-full bg-accent px-5 py-2 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Try again
        </button>
      </div>
    );
  }

  const plans = state.data.plans;
  if (plans.length === 0) return <p className={messageClass}>No plans are on sale right now.</p>;

  // "Best value": the All Access plan that costs the least for a month
  const allAccess = plans.filter((plan) => plan.kind === "all_access" && plan.durationMonths > 0);
  const bestValue = allAccess.length > 1 ? [...allAccess].sort((a, b) => a.price / a.durationMonths - b.price / b.durationMonths)[0].id : null;

  return (
    <div className="mt-8 grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4">
      {plans.map((plan) => (
        <PlanOfferCard key={plan.id} plan={plan} current={activeName === plan.name} badge={plan.id === bestValue ? "Best value" : undefined} />
      ))}
    </div>
  );
}
