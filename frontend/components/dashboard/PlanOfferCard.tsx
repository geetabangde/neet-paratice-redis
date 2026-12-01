import Link from "next/link";
import type { PlanOffer } from "@/lib/studentContent";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

// "1 month", "3 months"
export const monthsLabel = (months: number) => `${months} ${months === 1 ? "month" : "months"}`;

type PlanOfferCardProps = {
  plan: PlanOffer;
  // The plan the student already has and that has not run out
  current?: boolean;
  // A short label above the card, like "Best value"
  badge?: string;
};

// One plan the student can buy. An All Access plan is bought here; the single-test plan is used on the Test Series page, on
// the test the student wants to unlock, so its button leads there.
export default function PlanOfferCard({ plan, current = false, badge }: PlanOfferCardProps) {
  const single = plan.kind === "single_test";
  const perMonth = !single && plan.durationMonths > 1 ? Math.round(plan.price / plan.durationMonths) : null;

  return (
    <div className={`flex h-full flex-col rounded-2xl p-1.5 ${badge ? "bg-accent pt-0" : "bg-[#d3f3f9]"}`}>
      {badge ? <span className="mx-auto mb-2 mt-3 rounded bg-white px-4 py-1 text-xs font-semibold uppercase text-accent">{badge}</span> : null}
      <div className="flex flex-1 flex-col rounded-xl bg-white p-5">
        {current ? <span className="mb-2 w-fit rounded bg-green-600 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">✓ Active plan</span> : null}
        <h2 className="text-xl font-bold leading-tight">{plan.name}</h2>

        <p className="mt-4 flex items-baseline gap-2">
          <span className="text-4xl font-bold tracking-tight">{rupees(plan.price)}</span>
          <span className="text-sm text-slate-600">{single ? "for 1 test" : `for ${monthsLabel(plan.durationMonths)}`}</span>
        </p>
        {perMonth !== null ? <p className="mt-1 text-xs text-slate-500">About {rupees(perMonth)} a month</p> : null}

        <ul className="mt-5 flex-1 space-y-2.5 text-sm">
          {plan.features.map((feature) => (
            <li key={feature} className="flex items-start gap-2.5">
              <span aria-hidden="true" className="mt-0.5 text-green-600">
                ✓
              </span>
              {feature}
            </li>
          ))}
        </ul>

        <div className="pt-6">
          {single ? (
            <>
              <Link
                href="/dashboard/test-series"
                className="block w-full rounded-lg border border-accent bg-white px-4 py-2.5 text-center text-xs font-semibold hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                Choose a test
              </Link>
              <p className="mt-2 text-center text-[11px] text-slate-500">Tap Unlock on the test you want in the Test Series.</p>
            </>
          ) : (
            <Link
              href={`/dashboard/plans/checkout?plan=${encodeURIComponent(plan.name)}`}
              className="block w-full rounded-lg bg-accent px-4 py-2.5 text-center text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {current ? "Extend plan" : "Buy Now"}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
