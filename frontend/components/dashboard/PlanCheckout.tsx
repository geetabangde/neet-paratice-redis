"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { goToPayu } from "@/lib/payu";
import { clearToken, getToken } from "@/lib/studentAuth";
import { fetchPlanOffers, purchasePlan, type CurrentPlan } from "@/lib/studentContent";
import { useStudentFetch } from "@/lib/useStudentFetch";
import { monthsLabel } from "./PlanOfferCard";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2027-11-17" -> "17 Nov 2027"
function niceDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

const messageClass = "mt-6 rounded-xl bg-white p-6 text-sm text-slate-600";

// The purchase screen: what the student is buying and the price, then "Proceed to payment". The plan, its price and its months come
// from the server; only the name of the plan is sent back when paying, so the price cannot be changed from this page.
// How the payment goes depends on the server (paymentMode): in demo mode no money is taken and the plan starts at once; with PayU
// the student is sent to PayU's page and the plan starts when PayU confirms the payment (the result page then shows it).
export default function PlanCheckout({ planName }: { planName: string }) {
  const router = useRouter();
  const { state } = useStudentFetch(fetchPlanOffers);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [bought, setBought] = useState<CurrentPlan | null>(null);

  if (state.status === "loading") {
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

  if (!plan) {
    return (
      <p role="alert" className={messageClass}>
        This plan was not found. It may have been switched off.{" "}
        <Link href="/dashboard/plans" className="font-semibold text-accent-dark hover:underline">
          Back to Plans
        </Link>
      </p>
    );
  }
  if (plan.kind === "single_test") {
    return (
      <p role="alert" className={messageClass}>
        This plan unlocks one test. Open the Test Series and tap Unlock on the test you want.{" "}
        <Link href="/dashboard/test-series" className="font-semibold text-accent-dark hover:underline">
          Go to Test Series
        </Link>
      </p>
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
    const result = await purchasePlan(token, planName);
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

  if (bought) {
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
        <p className="mt-1 text-xs text-slate-600">The whole QBank and every test (Grand, Mini and Subject tests) are now unlocked.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard/test-series" className="rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark">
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
          <span className="rounded bg-black px-2 py-0.5 text-[10px] font-semibold text-white">All Access</span>
        </div>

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
            Demo mode: no money is taken. Your plan is activated as soon as you press Proceed to payment.
          </p>
        ) : paymentMode === "payu" ? (
          <p className="mt-6 rounded-lg bg-slate-50 p-3 text-center text-xs text-slate-700">
            You will pay on PayU&apos;s secure page (UPI, cards or net banking). Your plan starts as soon as PayU confirms the payment.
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
            <div className="flex justify-between">
              <dt className="font-semibold">Duration</dt>
              <dd>{monthsLabel(plan.durationMonths)}</dd>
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
        <div>
          <p className="text-lg font-bold">{rupees(plan.price)}</p>
          <p className="text-[11px] text-slate-600">
            {plan.name}, {monthsLabel(plan.durationMonths)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/dashboard/plans" className="text-xs font-semibold text-accent-dark hover:underline">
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
