"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { goToPayu } from "@/lib/payu";
import { clearToken, getToken } from "@/lib/studentAuth";
import { fetchPlanOffers, fetchSeriesTests, purchasePlan, unlockTest, type CurrentPlan, type SeriesTest } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import { monthsLabel } from "./PlanOfferCard";
import ProBadge from "./ProBadge";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2027-11-17" -> "17 Nov 2027"
function niceDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const messageClass = "mt-6 rounded-xl bg-white p-6 text-sm text-slate-600";

const emptyTestsResult = Promise.resolve({
  ok: true as const,
  data: { tests: [] as SeriesTest[], singleTestPrice: null, paymentMode: "off" as const },
  message: "",
});

// The purchase screen: what the student is buying and the price, then "Proceed to payment".
// Supports both All Access plans and Single Test plans (when ?testId= is present from clicking Unlock on a test).
export default function PlanCheckout({ planName, testId }: { planName: string; testId?: number }) {
  const router = useRouter();
  const { state } = useStudentFetch(fetchPlanOffers);
  const loadTestsIfNeeded = useCallback(
    (token: string) => (testId ? fetchSeriesTests(token) : emptyTestsResult),
    [testId],
  );
  const { state: testsState } = useStudentFetch(loadTestsIfNeeded);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bought, setBought] = useState<CurrentPlan | null>(null);
  const [unlockedSingleTest, setUnlockedSingleTest] = useState<SeriesTest | null>(null);

  if (state.status === "loading" || (testId !== undefined && testsState.status === "loading")) {
    return (
      <p role="status" className={messageClass}>
        Loading the plan...
      </p>
    );
  }
  if (state.status !== "ready") {
    return (
      <p role="alert" className={messageClass}>
        {state.status === "error" ? state.message : "The plan could not be loaded."}{" "}
        <Link href="/dashboard/plans" className="font-semibold text-accent-dark hover:underline">
          Back to Plans
        </Link>
      </p>
    );
  }

  const plan = state.data.plans.find((p) => p.name === planName);
  const paymentMode = state.data.paymentMode;
  const selectedTest =
    testId && testsState.status === "ready" ? (testsState.data.tests.find((t) => t.id === testId) ?? null) : null;
  const plansBackHref = selectedTest ? `/dashboard/plans?testId=${selectedTest.id}` : "/dashboard/plans";

  if (!plan) {
    return (
      <p role="alert" className={messageClass}>
        This plan was not found. It may have been switched off.{" "}
        <Link href={plansBackHref} className="font-semibold text-accent-dark hover:underline">
          Back to Plans
        </Link>
      </p>
    );
  }

  const isSingle = plan.kind === "single_test";

  if (isSingle && !selectedTest) {
    return (
      <p role="alert" className={messageClass}>
        This plan unlocks one test. Open the Test Series and tap Unlock on the test you want.{" "}
        <Link href="/dashboard/test-series" className="font-semibold text-accent-dark hover:underline">
          Go to Test Series
        </Link>
      </p>
    );
  }

  if (isSingle && selectedTest && !selectedTest.locked && !unlockedSingleTest) {
    return (
      <div role="status" className={messageClass}>
        <p className="font-semibold text-brand-950">{selectedTest.title} is already unlocked.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link href={`/dashboard/test-series/instructions?id=${selectedTest.id}`} className="rounded-lg bg-accent px-5 py-2 text-xs font-semibold text-white hover:bg-accent-dark">
            Start Test
          </Link>
          <Link href="/dashboard/test-series" className="rounded-lg border border-accent px-5 py-2 text-xs font-semibold hover:bg-accent-soft">
            Go to Test Series
          </Link>
        </div>
      </div>
    );
  }

  async function pay() {
    const token = getToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    setPaying(true);
    setError(null);

    if (isSingle && selectedTest) {
      const result = await unlockTest(token, selectedTest.id);
      if (result.ok && result.data.payment) {
        goToPayu(result.data.payment);
        return;
      }
      setPaying(false);
      if (result.ok) {
        setUnlockedSingleTest(selectedTest);
      } else if (result.status === 401 || result.status === 403) {
        clearToken();
        router.replace("/login");
      } else {
        setError(result.message);
      }
      return;
    }

    const result = await purchasePlan(token, planName, selectedTest?.id);
    if (result.ok && result.data.payment) {
      // Off to PayU: the page is replaced, so the button stays in its "taking you to PayU" state
      goToPayu(result.data.payment);
      return;
    }
    setPaying(false);
    if (result.ok && result.data.plan) {
      setBought(result.data.plan);
    } else if (result.ok) {
      setError("Something went wrong. Please try again.");
    } else if (result.status === 401 || result.status === 403) {
      clearToken();
      router.replace("/login");
    } else {
      setError(result.message);
    }
  }

  if (unlockedSingleTest) {
    return (
      <div className="mx-auto mt-8 w-full max-w-lg rounded-xl bg-white p-8 text-center shadow-sm">
        <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-2xl font-bold text-green-700">
          ✓
        </span>
        <h1 className="mt-4 text-2xl font-bold">Payment successful</h1>
        <p role="status" className="mt-2 text-sm">
          <strong>{plan.name}</strong> activated for <strong>{unlockedSingleTest.title}</strong>.
        </p>
        <p className="mt-1 text-xs text-slate-600">This test is now unlocked. Its answers and explanations are included.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href={`/dashboard/test-series/instructions?id=${unlockedSingleTest.id}`} className="rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark">
            Start Test
          </Link>
          <Link href="/dashboard/test-series" className="rounded-lg border border-accent bg-white px-6 py-2.5 text-xs font-semibold hover:bg-accent-soft">
            Go to Test Series
          </Link>
        </div>
      </div>
    );
  }

  if (bought) {
    const activatedFrom = bought.sourceTestTitle ?? selectedTest?.title ?? null;
    return (
      <div className="mx-auto mt-8 w-full max-w-lg rounded-xl bg-white p-8 text-center shadow-sm">
        <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-2xl font-bold text-green-700">
          ✓
        </span>
        <h1 className="mt-4 text-2xl font-bold">Payment successful</h1>
        <p role="status" className="mt-2 text-sm">
          <strong>{bought.name}</strong> is active
          {bought.expiresAt ? ` until ${niceDate(bought.expiresAt)}` : ""}.
        </p>
        {activatedFrom ? (
          <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
            Activated from test: <strong>{activatedFrom}</strong>
          </p>
        ) : null}
        <p className="mt-2 text-xs text-slate-600">The whole QBank and every test (Grand, Mini and Subject tests) are now unlocked.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          {selectedTest ? (
            <Link href={`/dashboard/test-series/instructions?id=${selectedTest.id}`} className="rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark">
              Start Test
            </Link>
          ) : null}
          <Link
            href="/dashboard/test-series"
            className={
              selectedTest
                ? "rounded-lg border border-accent bg-white px-6 py-2.5 text-xs font-semibold hover:bg-accent-soft"
                : "rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark"
            }
          >
            Go to Test Series
          </Link>
          <Link href="/dashboard" className="rounded-lg border border-accent bg-white px-6 py-2.5 text-xs font-semibold hover:bg-accent-soft">
            Go to QBank
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-lg">
      <div className="mt-6 rounded-xl bg-white p-6 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold leading-none">{plan.name}</h1>
          {isSingle ? <span className="rounded bg-black px-2 py-0.5 text-[10px] font-semibold text-white">Single Test</span> : <ProBadge />}
        </div>

        {selectedTest ? (
          <div className="mt-4 rounded-lg bg-accent-soft/60 px-3.5 py-2.5 text-xs text-brand-950">
            <span className="font-semibold">{isSingle ? "Test to unlock: " : "Selected test: "}</span>
            {selectedTest.title}
          </div>
        ) : null}

        <ul className="mt-5 space-y-3 text-sm">
          {plan.features.map((feature) => (
            <li key={feature} className="flex items-start gap-3">
              <span aria-hidden="true" className="mt-0.5 text-green-600">
                ✓
              </span>
              {feature}
            </li>
          ))}
        </ul>

        {paymentMode === "demo" ? (
          <p className="mt-6 rounded-lg bg-yellow-50 p-3 text-center text-xs text-slate-700">
            Demo mode: no money is taken. {isSingle ? "This test is unlocked" : "Your plan is activated"} as soon as you press Proceed to payment.
          </p>
        ) : paymentMode === "payu" ? (
          <p className="mt-6 rounded-lg bg-slate-50 p-3 text-center text-xs text-slate-700">
            You will pay on PayU&apos;s secure page (UPI, cards or net banking). {isSingle ? "Your test unlocks" : "Your plan starts"} as soon as PayU confirms the payment.
          </p>
        ) : (
          <p role="alert" className="mt-6 rounded-lg bg-rose-50 p-3 text-center text-xs text-rose-700">
            Online payment is not available yet. Please try again later.
          </p>
        )}

        <section aria-labelledby="summary-title" className="mt-6">
          <h2 id="summary-title" className="text-center text-lg font-bold">
            Purchase Summary
          </h2>
          <dl className="mt-4 space-y-3 text-sm">
            {selectedTest ? (
              <div className="flex justify-between gap-4">
                <dt className="shrink-0 font-semibold">Test</dt>
                <dd className="text-right">{selectedTest.title}</dd>
              </div>
            ) : null}
            <div className="flex justify-between">
              <dt className="font-semibold">{isSingle ? "Access" : "Duration"}</dt>
              <dd>{isSingle ? "1 test" : monthsLabel(plan.durationMonths)}</dd>
            </div>
            <div className="flex justify-between border-t border-slate-200 pt-3 text-base font-bold">
              <dt>Final Price</dt>
              <dd>{rupees(plan.price)}</dd>
            </div>
          </dl>
        </section>

        <div role="status" aria-live="polite">
          {error ? <p className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p> : null}
        </div>
      </div>

      <div className="sticky bottom-0 z-10 mt-4 flex items-center justify-between gap-4 rounded-t-xl bg-white px-5 py-3 shadow-[0_-2px_8px_rgba(0,0,0,0.12)]">
        <div className="min-w-0">
          <p className="text-lg font-bold">{rupees(plan.price)}</p>
          <p className="truncate text-[11px] text-slate-600">
            {plan.name}, {isSingle && selectedTest ? selectedTest.title : monthsLabel(plan.durationMonths)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <Link href={plansBackHref} className="text-xs font-semibold text-accent-dark hover:underline">
            Change plan
          </Link>
          <button
            suppressHydrationWarning
            type="button"
            disabled={paying || paymentMode === "off"}
            onClick={() => void pay()}
            className="rounded-md bg-[#5ec6e0] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#46b5d1] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#5ec6e0] disabled:opacity-60"
          >
            {paying ? (paymentMode === "payu" ? "Taking you to PayU..." : "Processing...") : "Proceed to payment"}
          </button>
        </div>
      </div>
    </div>
  );
}
