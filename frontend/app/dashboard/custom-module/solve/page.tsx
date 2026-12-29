import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import CustomModuleSolve from "@/components/dashboard/CustomModuleSolve";
import DashboardShell from "@/components/dashboard/DashboardShell";
import HeaderCrumbs from "@/components/dashboard/HeaderCrumbs";

export const metadata: Metadata = {
  title: "Custom Module | HN QBank",
  robots: { index: false },
};

type SolvePageProps = {
  searchParams: Promise<{ id?: string | string[]; mode?: string | string[] }>;
};

// Reads ?id= and ?mode= from the address (set by "Start Module"), so it sits inside Suspense
async function Solve({ searchParams }: SolvePageProps) {
  const { id, mode } = await searchParams;
  const moduleId = Array.isArray(id) ? id[0] : id;
  const modeValue = Array.isArray(mode) ? mode[0] : mode;

  if (!moduleId) {
    return (
      <p className="rounded-xl bg-white p-6 text-sm text-slate-600">
        No custom module was chosen.{" "}
        <Link href="/dashboard/custom-module" className="font-semibold text-accent-dark hover:underline">
          Create one
        </Link>
      </p>
    );
  }
  return <CustomModuleSolve id={moduleId} mode={modeValue === "exam" ? "exam" : "regular"} />;
}

export default function CustomModuleSolvePage({ searchParams }: SolvePageProps) {
  return (
    <DashboardShell title="QBank">
      <HeaderCrumbs trail={[{ label: "Create Module", href: "/dashboard/custom-module" }, { label: "Solve" }]} />

      <div className="mt-4 flex flex-1 flex-col">
        <Suspense fallback={null}>
          <Solve searchParams={searchParams} />
        </Suspense>
      </div>
    </DashboardShell>
  );
}
