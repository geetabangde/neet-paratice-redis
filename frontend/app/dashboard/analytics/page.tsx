import type { Metadata } from "next";
import AnalyticsView from "@/components/dashboard/AnalyticsView";
import DashboardShell from "@/components/dashboard/DashboardShell";
import HeaderCrumbs from "@/components/dashboard/HeaderCrumbs";

export const metadata: Metadata = {
  title: "Performance Analytics | HN QBank",
  robots: { index: false },
};

export default function StudentAnalyticsPage() {
  return (
    <DashboardShell title="QBank">
      <HeaderCrumbs trail={[{ label: "Analytics" }]} />

      <AnalyticsView />
    </DashboardShell>
  );
}
