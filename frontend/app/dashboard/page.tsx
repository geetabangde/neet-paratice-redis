import type { Metadata } from "next";
import DashboardShell from "@/components/dashboard/DashboardShell";
import SubjectGrid from "@/components/dashboard/SubjectGrid";

export const metadata: Metadata = {
  title: "Dashboard | HN QBank",
  description: "Your subject-wise progress in HN QBank.",
  // Personal page: keep it out of search results
  robots: { index: false },
};

export default function DashboardPage() {
  return (
    <DashboardShell title="QBank Edition 8">
      <section aria-labelledby="subjects-heading">
        <h1 id="subjects-heading" className="text-2xl font-bold">
          Subjects
        </h1>
        <SubjectGrid />
      </section>
    </DashboardShell>
  );
}
