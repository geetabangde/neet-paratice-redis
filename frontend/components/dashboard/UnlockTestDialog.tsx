"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { goToPayu } from "@/lib/payu";
import { clearToken, getToken } from "@/lib/studentAuth";
import { unlockTest, type PaymentMode, type SeriesTest } from "@/lib/studentContent";
import { useModalDialog } from "./useModalDialog";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

type UnlockTestDialogProps = {
  // The test the student wants to unlock. null = closed.
  test: SeriesTest | null;
  // What unlocking one test costs. null = it is not offered: the student can only choose an All Access plan.
  price: number | null;
  // How paying works on the server: demo (the test opens at once, no money), payu (the PayU page) or off
  paymentMode: PaymentMode;
  onClose: () => void;
  // Called after the test was unlocked, with its id, so the list can show it as open
  onUnlocked: (testId: number) => void;
};

// A test that is not free: pay for just this test (the price of the single-test plan), or take an All Access plan.
// In demo mode the server takes no money and unlocks the test at once. With PayU the student is sent to PayU's page and the test
// opens when PayU confirms the payment (the result page then shows it).
export default function UnlockTestDialog({ test, price, paymentMode, onClose, onUnlocked }: UnlockTestDialogProps) {
  const router = useRouter();
  const ref = useModalDialog(test !== null);
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    if (!test) return;
    const token = getToken();
    if (!token) {
      router.replace("/login");
      return;
    }
    setPaying(true);
    setError(null);
    const result = await unlockTest(token, test.id);
    if (result.ok && result.data.payment) {
      goToPayu(result.data.payment);
      return;
    }
    setPaying(false);
    if (result.ok) {
      onClose();
      onUnlocked(test.id);
    } else if (result.status === 401 || result.status === 403) {
      clearToken();
      router.replace("/login");
    } else {
      setError(result.message);
    }
  }

  return (
    <dialog
      ref={ref}
      onClose={() => {
        setError(null);
        onClose();
      }}
      aria-labelledby="unlock-title"
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-tint p-0 text-brand-950 shadow-2xl backdrop:bg-black/50"
    >
      {test ? (
        <div className="p-6 sm:p-8">
          <h2 id="unlock-title" className="text-xl font-semibold">
            This test is not free
          </h2>
          <p className="mt-1 text-sm text-slate-700">{test.title}</p>

          {price !== null ? (
            <div className="mt-5 rounded-xl bg-white p-4">
              <p className="text-sm font-semibold">Unlock only this test</p>
              <p className="mt-1 text-xs text-slate-600">Pay once and take this test. Its answers and explanations are included.</p>
              <button
                suppressHydrationWarning
                type="button"
                disabled={paying || paymentMode === "off"}
                onClick={() => void pay()}
                className="mt-3 w-full rounded-lg bg-accent px-4 py-2.5 text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60"
              >
                {paying ? (paymentMode === "payu" ? "Taking you to PayU..." : "Processing...") : `Pay ${rupees(price)} and unlock`}
              </button>
              <p className="mt-2 text-center text-[11px] text-slate-500">
                {paymentMode === "demo" ? "Demo mode: no money is taken." : paymentMode === "payu" ? "You pay on PayU's secure page." : "Online payment is not available yet."}
              </p>
            </div>
          ) : null}

          <div className="mt-3 rounded-xl bg-white p-4">
            <p className="text-sm font-semibold">Or get All Access</p>
            <p className="mt-1 text-xs text-slate-600">Full access to the QBank and to every test, for 1, 3 or 6 months.</p>
            <Link
              href="/dashboard/plans"
              className="mt-3 block w-full rounded-lg border border-accent px-4 py-2.5 text-center text-xs font-semibold hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              See All Access plans
            </Link>
          </div>

          <div role="status" aria-live="polite">
            {error ? <p className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{error}</p> : null}
          </div>

          <button
            suppressHydrationWarning
            type="button"
            onClick={onClose}
            className="mt-4 w-full text-center text-xs font-semibold text-slate-600 hover:underline"
          >
            Not now
          </button>
        </div>
      ) : null}
    </dialog>
  );
}
