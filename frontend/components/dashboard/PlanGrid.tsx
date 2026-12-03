"use client";

import Link from "next/link";
import { useCallback } from "react";
import { fetchMyPlan, fetchPlanOffers, fetchSeriesTests, type SeriesTest } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import PlanOfferCard from "./PlanOfferCard";

const messageClass = "mt-8 rounded-xl bg-white p-6 text-center text-sm text-slate-600";

const emptyTestsResult = Promise.resolve({
  ok: true as const,
  data: { tests: [] as SeriesTest[], singleTestPrice: null, paymentMode: "off" as const },
  message: "",
});

// The plans the student can buy, loaded from the server (the admin panel sets their names, prices and features).
// The plan the student already has is marked "Active plan".
// When opened by clicking Unlock on a test (?testId=), the test's name is shown so the student sees which test they are activating a plan for.
export default function PlanGrid({ testId }: { testId?: number }) {
  const { state, reload } = useStudentFetch(fetchPlanOffers);
  const { state: mine } = useStudentFetch(fetchMyPlan);
  const loadTestsIfNeeded = useCallback(
    (token: string) => (testId ? fetchSeriesTests(token) : emptyTestsResult),
    [testId],
  );
  const { state: testsState } = useStudentFetch(loadTestsIfNeeded);

  const activePlan = mine.status === "ready" && mine.data.plan?.active ? mine.data.plan : null;
  const activeName = activePlan ? activePlan.name : null;
  const unlockedTests = mine.status === "ready" ? (mine.data.unlockedTests ?? []) : [];

  if (state.status === "loading" || (testId !== undefined && testsState.status === "loading")) {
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

  const selectedTest =
    testId && testsState.status === "ready" ? (testsState.data.tests.find((t) => t.id === testId) ?? null) : null;

  // "Best value": the All Access plan that costs the least for a month
  const allAccess = plans.filter((plan) => plan.kind === "all_access" && plan.durationMonths > 0);
  const bestValue = allAccess.length > 1 ? [...allAccess].sort((a, b) => a.price / a.durationMonths - b.price / b.durationMonths)[0].id : null;

  return (
    <>
      {selectedTest ? (
        <div
          role="status"
          className="mx-auto mt-6 flex max-w-3xl flex-wrap items-center justify-between gap-3 rounded-xl border border-accent/40 bg-white px-5 py-3.5 text-sm shadow-sm"
        >
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-accent-dark">
              {selectedTest.locked ? "Selected test" : "Already unlocked"}
            </p>
            <p className="font-semibold text-brand-950">{selectedTest.title}</p>
            <p className="mt-0.5 text-xs text-slate-600">
              {selectedTest.locked
                ? "Choose Single Test to unlock only this test, or pick an All Access plan for every test and the full QBank."
                : "You already have access to this test."}
            </p>
          </div>
          {!selectedTest.locked ? (
            <Link
              href={`/dashboard/test-series/instructions?id=${selectedTest.id}`}
              className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-dark"
            >
              Start Test
            </Link>
          ) : (
            <Link href="/dashboard/test-series" className="text-xs font-semibold text-accent-dark hover:underline">
              Change test
            </Link>
          )}
        </div>
      ) : null}

      <div className="mt-8 grid items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-4">
        {plans.map((plan) => (
          <PlanOfferCard
            key={plan.id}
            plan={plan}
            current={activeName === plan.name}
            sourceTestTitle={activeName === plan.name ? activePlan?.sourceTestTitle ?? null : null}
            unlockedTests={plan.kind === "single_test" ? unlockedTests : undefined}
            selectedTest={selectedTest}
            badge={plan.id === bestValue ? "Best value" : undefined}
          />
        ))}
      </div>
    </>
  );
}
