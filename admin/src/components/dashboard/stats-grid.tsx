"use client";

import { ClipboardList, Crown, FileQuestion, IndianRupee, UserCheck, Users } from "lucide-react";
import { StatCard } from "@/components/common/stat-card";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import type { AdminDashboardData } from "@/lib/dashboard-api";
import { formatCompact, formatNumber } from "@/lib/format";

const COMPARISON_LABEL = "vs previous 30 days";

// The six numbers at the top of the dashboard: live totals from the shared store + live 30-day trends from the server.
export function StatsGrid({ dashboard }: { dashboard?: AdminDashboardData | null }) {
  const { students, questionCounts, tests, payments } = useAdminStore();

  const todayYmd = new Date().toISOString().slice(0, 10);
  const revenue = payments
    .filter((payment) => payment.status === "success")
    .reduce((sum, payment) => sum + payment.amount, 0);

  const activeStudents = students.items.filter((student) => student.status === "active").length;
  const activeSubscriptionsFromStore = students.items.filter(
    (student) => student.planId !== null && student.status === "active" && (!student.planExpiresAt || student.planExpiresAt >= todayYmd),
  ).length;
  const activeSubscriptions = dashboard?.activeSubscriptionsCount ?? activeSubscriptionsFromStore;

  const trends = dashboard?.trends;

  return (
    <section aria-label="Key numbers" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      <StatCard
        label="Total students"
        value={formatNumber(students.items.length)}
        icon={Users}
        tone="indigo"
        change={trends?.students}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
      <StatCard
        label="Active students"
        value={formatNumber(activeStudents)}
        icon={UserCheck}
        tone="emerald"
        change={trends?.activeStudents}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
      <StatCard
        label="Total questions"
        value={formatNumber(questionCounts.total)}
        icon={FileQuestion}
        tone="blue"
        change={trends?.questions}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
      <StatCard
        label="Total tests"
        value={formatNumber(tests.items.length)}
        icon={ClipboardList}
        tone="violet"
        change={trends?.tests}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
      <StatCard
        label="Total revenue"
        value={`₹${formatCompact(revenue)}`}
        icon={IndianRupee}
        tone="amber"
        change={trends?.revenue}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
      <StatCard
        label="Active subscriptions"
        value={formatNumber(activeSubscriptions)}
        icon={Crown}
        tone="rose"
        change={trends?.subscriptions}
        comparison={trends ? COMPARISON_LABEL : undefined}
      />
    </section>
  );
}
