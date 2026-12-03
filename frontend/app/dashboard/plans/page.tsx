import type { Metadata } from "next";
import { Suspense } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import CurrentPlanBanner from "@/components/dashboard/CurrentPlanBanner";
import PlanGrid from "@/components/dashboard/PlanGrid";

export const metadata: Metadata = {
  title: "Plans | HN QBank",
  description: "Choose a plan for NEET PG and FMGE.",
  robots: { index: false },
};

type PlansPageProps = {
  searchParams: Promise<{ testId?: string | string[] }>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

function parseTestId(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw)) return undefined;
  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 ? id : undefined;
}

async function PlansContent({ searchParams }: PlansPageProps) {
  const params = await searchParams;
  const testId = parseTestId(first(params.testId));
  return <PlanGrid testId={testId} />;
}

export default function PlansPage({ searchParams }: PlansPageProps) {
  return (
    <DashboardShell title="QBank Edition 8">
      <h1 className="text-center text-2xl font-bold sm:text-3xl">The Gold Standard for NEET PG &ndash; NExT</h1>

      <CurrentPlanBanner />

      <Suspense fallback={null}>
        <PlansContent searchParams={searchParams} />
      </Suspense>
    </DashboardShell>
  );
}
