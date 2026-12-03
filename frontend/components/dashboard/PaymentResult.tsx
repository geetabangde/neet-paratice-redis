"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { clearToken, getToken } from "@/lib/studentAuth";
import { fetchPayment, type PaymentView } from "@/lib/studentContent";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "2027-11-17" -> "17 Nov 2027"
function niceDate(value: string): string {
  const [year, month, day] = value.split("-").map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

type State =
  | { status: "loading" }
  | { status: "ready"; payment: PaymentView }
  // PayU has not confirmed yet, although the page asked several times
  | { status: "waiting"; payment: PaymentView }
  | { status: "error"; message: string };

// How often and how many times the page asks while PayU has not confirmed the payment
const ASK_EVERY_MS = 3000;
const ASK_TIMES = 10;

const card = "mx-auto mt-8 w-full max-w-lg rounded-xl bg-white p-8 text-center shadow-sm";
const primaryLink = "rounded-lg bg-accent px-6 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark";
const secondaryLink = "rounded-lg border border-accent bg-white px-6 py-2.5 text-xs font-semibold hover:bg-accent-soft";

// The page the student lands on after the PayU page (PayU sends the browser to the backend, which sends it here).
// Nothing on this address is believed: the page asks the backend what became of the payment. While the order is still open
// the backend asks PayU, and this page asks again every few seconds for a short while.
export default function PaymentResult({ txn, error }: { txn?: string; error?: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  // Changing this asks again (the "Check again" button)
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!txn) return;
    const token = getToken();
    if (!token) return;
    let cancelled = false;

    async function ask() {
      for (let time = 0; time < ASK_TIMES && !cancelled; time++) {
        const result = await fetchPayment(token as string, txn as string);
        if (cancelled) return;
        if (!result.ok) {
          if (result.status === 401 || result.status === 403) {
            clearToken();
            router.replace("/login");
            return;
          }
          setState({ status: "error", message: result.status === 404 ? "We could not find this payment." : result.message });
          return;
        }
        if (result.data.payment.status !== "created") {
          setState({ status: "ready", payment: result.data.payment });
          return;
        }
        setState({ status: "waiting", payment: result.data.payment });
        await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
      }
    }
    void ask();
    return () => {
      cancelled = true;
    };
  }, [txn, round, router]);

  if (!txn) {
    return (
      <div className={card}>
        <h1 className="text-2xl font-bold">We could not read this payment</h1>
        <p role="alert" className="mt-2 text-sm text-slate-700">
          {error === "server"
            ? "Something went wrong while we were checking your payment. If money was taken, your plan or test will be activated automatically in a few minutes."
            : "This page was opened without a valid payment. If you paid, your plan or test will be activated automatically once PayU confirms it."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard/plans" className={primaryLink}>
            Go to Plans
          </Link>
          <Link href="/dashboard/test-series" className={secondaryLink}>
            Go to Test Series
          </Link>
        </div>
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <div className={card}>
        <h1 className="text-2xl font-bold">We could not check this payment</h1>
        <p role="alert" className="mt-2 text-sm text-slate-700">
          {state.message}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" suppressHydrationWarning onClick={() => setRound((n) => n + 1)} className={primaryLink}>
            Check again
          </button>
          <Link href="/dashboard/plans" className={secondaryLink}>
            Go to Plans
          </Link>
        </div>
      </div>
    );
  }

  if (state.status === "loading") {
    return (
      <p role="status" className={`${card} text-sm text-slate-600`}>
        Checking your payment...
      </p>
    );
  }

  const payment = state.payment;

  if (state.status === "waiting") {
    return (
      <div className={card}>
        <h1 className="text-2xl font-bold">We are confirming your payment</h1>
        <p role="status" className="mt-2 text-sm text-slate-700">
          {payment.title} ({rupees(payment.amount)}) is waiting for PayU to confirm the payment. This usually takes a few seconds. If money was taken, it will be
          activated automatically, even if you close this page.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" suppressHydrationWarning onClick={() => setRound((n) => n + 1)} className={primaryLink}>
            Check again
          </button>
          <Link href="/dashboard" className={secondaryLink}>
            Go to QBank
          </Link>
        </div>
        <p className="mt-3 text-[11px] text-slate-500">This page keeps checking for a short while.</p>
      </div>
    );
  }

  if (payment.status === "success") {
    return (
      <div className={card}>
        <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-100 text-2xl font-bold text-green-700">
          ✓
        </span>
        <h1 className="mt-4 text-2xl font-bold">Payment successful</h1>
        {payment.kind === "plan" ? (
          <>
            <p role="status" className="mt-2 text-sm">
              <strong>{payment.title}</strong> is active
              {payment.plan?.expiresAt ? ` until ${niceDate(payment.plan.expiresAt)}` : ""}.
            </p>
            {payment.plan?.sourceTestTitle ? (
              <p className="mt-2 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
                Activated from test: <strong>{payment.plan.sourceTestTitle}</strong>
              </p>
            ) : null}
            <p className="mt-1 text-xs text-slate-600">The whole QBank and every test (Grand, Mini and Subject tests) are now unlocked.</p>
          </>
        ) : (
          <p role="status" className="mt-2 text-sm">
            <strong>{payment.title}</strong> is unlocked. You can take it now.
          </p>
        )}
        {payment.message ? <p className="mt-2 text-xs text-rose-700">{payment.message}</p> : null}
        <p className="mt-2 text-[11px] text-slate-500">
          Paid {rupees(payment.amount)}. Reference {payment.txnid}.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/dashboard/test-series" className={primaryLink}>
            Go to Test Series
          </Link>
          <Link href="/dashboard" className={secondaryLink}>
            Go to QBank
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className={card}>
      <span aria-hidden="true" className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-2xl font-bold text-rose-700">
        !
      </span>
      <h1 className="mt-4 text-2xl font-bold">Payment not completed</h1>
      <p role="alert" className="mt-2 text-sm text-slate-700">
        {payment.title} was not paid for, so nothing was changed on your account.
      </p>
      {payment.message ? <p className="mt-1 text-xs text-slate-600">Reason: {payment.message}</p> : null}
      <p className="mt-2 text-[11px] text-slate-500">If money was taken from your account, the bank returns it in a few days. Reference {payment.txnid}.</p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Link href={payment.kind === "plan" ? "/dashboard/plans" : "/dashboard/test-series"} className={primaryLink}>
          Try again
        </Link>
        <Link href="/dashboard" className={secondaryLink}>
          Go to QBank
        </Link>
      </div>
    </div>
  );
}
