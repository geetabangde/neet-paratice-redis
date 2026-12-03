import Link from "next/link";
import type { PlanOffer, SeriesTest, UnlockedTest } from "@/lib/studentContent";
import ProBadge from "./ProBadge";

const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

// "1 month", "3 months"
export const monthsLabel = (months: number) => `${months} ${months === 1 ? "month" : "months"}`;

type PlanOfferCardProps = {
  plan: PlanOffer;
  // The plan the student already has and that has not run out
  current?: boolean;
  // The test clicked when this active plan was activated
  sourceTestTitle?: string | null;
  // Single tests already unlocked by this student
  unlockedTests?: UnlockedTest[];
  // The test the student clicked Unlock on before opening Plans
  selectedTest?: SeriesTest | null;
  // A short label above the card, like "Best value"
  badge?: string;
};

// One plan the student can buy. When opened from a locked test (?testId=), both Single Test and All Access plans
// carry that test's id into checkout and show the test's name.
export default function PlanOfferCard({
  plan,
  current = false,
  sourceTestTitle = null,
  unlockedTests,
  selectedTest = null,
  badge,
}: PlanOfferCardProps) {
  const single = plan.kind === "single_test";
  const perMonth = !single && plan.durationMonths > 1 ? Math.round(plan.price / plan.durationMonths) : null;
  const testQuery = selectedTest ? `&testId=${selectedTest.id}` : "";

  return (
    <div className={`relative flex h-full flex-col rounded-2xl p-1.5 ${badge ? "bg-accent" : "bg-[#d3f3f9]"}`}>
      {badge ? (
        <span className="absolute -top-3.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-accent px-3.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white shadow-sm">
          {badge}
        </span>
      ) : null}
      <div className="flex flex-1 flex-col rounded-xl bg-white p-5">
        <div className="mb-2 flex min-h-[1.5rem] flex-wrap items-center gap-2">
          {single ? (
            <span className="inline-flex items-center rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-slate-600">
              Single Test
            </span>
          ) : (
            <ProBadge />
          )}
          {current ? <span className="w-fit rounded bg-green-600 px-2 py-0.5 text-[10px] font-semibold uppercase text-white">✓ Active plan</span> : null}
        </div>
        <h2 className="text-xl font-bold leading-tight">{plan.name}</h2>

        <p className="mt-4 flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <span className="text-4xl font-bold tracking-tight">{rupees(plan.price)}</span>
          <span className="whitespace-nowrap text-sm text-slate-600">{single ? "for 1 test" : `for ${monthsLabel(plan.durationMonths)}`}</span>
        </p>
        <p className="mt-1 min-h-[1rem] text-xs text-slate-500">
          {perMonth !== null ? `About ${rupees(perMonth)} a month` : ""}
        </p>

        {current && sourceTestTitle ? (
          <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
            Activated from: <span className="font-semibold">{sourceTestTitle}</span>
          </p>
        ) : null}

        {selectedTest ? (
          <p className="mt-3 rounded-lg bg-accent-soft/60 px-3 py-2 text-xs text-brand-950">
            {single ? "For test: " : "Unlocks: "}
            <span className="font-semibold">{selectedTest.title}</span>
          </p>
        ) : single && unlockedTests && unlockedTests.length > 0 ? (
          <p className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-xs text-green-800">
            Unlocked: <span className="font-semibold">{unlockedTests.map((t) => t.title).join(", ")}</span>
          </p>
        ) : null}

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
            selectedTest ? (
              selectedTest.locked ? (
                <Link
                  href={`/dashboard/plans/checkout?plan=${encodeURIComponent(plan.name)}&testId=${selectedTest.id}`}
                  className="block w-full rounded-lg bg-accent px-4 py-2.5 text-center text-xs font-semibold text-white hover:bg-accent-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Buy Now
                </Link>
              ) : (
                <Link
                  href={`/dashboard/test-series/instructions?id=${selectedTest.id}`}
                  className="block w-full rounded-lg border border-accent bg-white px-4 py-2.5 text-center text-xs font-semibold hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Start Test
                </Link>
              )
            ) : (
              <>
                <Link
                  href="/dashboard/test-series"
                  className="block w-full rounded-lg border border-accent bg-white px-4 py-2.5 text-center text-xs font-semibold hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Choose a test
                </Link>
                <p className="mt-2 text-center text-[11px] text-slate-500">Tap Unlock on the test you want in the Test Series.</p>
              </>
            )
          ) : (
            <Link
              href={`/dashboard/plans/checkout?plan=${encodeURIComponent(plan.name)}${testQuery}`}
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
