import type { Metadata } from "next";
import { Suspense } from "react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import PaymentResult from "@/components/dashboard/PaymentResult";

export const metadata: Metadata = {
  title: "Payment | HN QBank",
  robots: { index: false },
};

type ResultPageProps = {
  searchParams: Promise<{ txn?: string | string[]; error?: string | string[] }>;
};

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// Reads ?txn= (the payment) or ?error= from the address that the backend sends the student to after PayU, so it sits inside Suspense
async function Result({ searchParams }: ResultPageProps) {
  const params = await searchParams;
  return <PaymentResult txn={first(params.txn)} error={first(params.error)} />;
}

export default function PaymentResultPage({ searchParams }: ResultPageProps) {
  return (
    <DashboardShell title="QBank Edition 8">
      <Suspense fallback={null}>
        <Result searchParams={searchParams} />
      </Suspense>
    </DashboardShell>
  );
}
