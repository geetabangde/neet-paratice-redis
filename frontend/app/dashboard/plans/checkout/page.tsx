import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import PlanCheckout from "@/components/dashboard/PlanCheckout";

export const metadata: Metadata = {
  title: "Purchase | HN QBank",
  robots: { index: false },
};

type CheckoutPageProps = {
  searchParams: Promise<{ plan?: string | string[]; testId?: string | string[] }>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function parseTestId(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

// Reads ?plan= and optional ?testId= from the address, so it sits inside Suspense
async function Checkout({ searchParams }: CheckoutPageProps) {
  const params = await searchParams;
  const plan = first(params.plan);
  // Opened without a choice: back to the plans
  if (!plan) redirect("/dashboard/plans");
  const testId = parseTestId(first(params.testId));
  return <PlanCheckout planName={plan} testId={testId} />;
}

export default function PlanCheckoutPage({ searchParams }: CheckoutPageProps) {
  return (
    <DashboardShell title="QBank Edition 8">
      <Suspense fallback={null}>
        <Checkout searchParams={searchParams} />
      </Suspense>
    </DashboardShell>
  );
}
