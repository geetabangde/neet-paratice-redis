"use client";

import { CalendarDays, Download } from "lucide-react";
import { useAdminStore } from "@/components/providers/admin-store-provider";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import type { AdminDashboardData } from "@/lib/dashboard-api";

function csvCell(value: unknown): string {
  const text = String(value ?? "");
  return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function DashboardActions({ dashboard }: { dashboard?: AdminDashboardData | null }) {
  const toast = useToast();
  const { students, questionCounts, tests, payments } = useAdminStore();

  const currentMonthLabel = new Intl.DateTimeFormat("en-IN", { month: "short", year: "numeric" }).format(new Date());

  function handleExport() {
    const todayYmd = new Date().toISOString().slice(0, 10);
    const activeStudents = students.items.filter((s) => s.status === "active").length;
    const activeSubscriptions = students.items.filter(
      (s) => s.planId !== null && s.status === "active" && (!s.planExpiresAt || s.planExpiresAt >= todayYmd),
    ).length;
    const revenue = payments.filter((p) => p.status === "success").reduce((sum, p) => sum + p.amount, 0);

    const rows: (string | number)[][] = [
      ["Section", "Metric", "Value"],
      ["KPIs", "Total students", students.items.length],
      ["KPIs", "Active students", activeStudents],
      ["KPIs", "Total questions", questionCounts.total],
      ["KPIs", "Total tests", tests.items.length],
      ["KPIs", "Total revenue (INR)", revenue],
      ["KPIs", "Active subscriptions", dashboard?.activeSubscriptionsCount ?? activeSubscriptions],
    ];

    if (dashboard) {
      for (const p of dashboard.registrationOverview["12m"]) {
        rows.push(["Registrations (12m)", p.label, p.value]);
      }
      for (const r of dashboard.monthlyRevenue) {
        rows.push(["Monthly Revenue (INR)", r.label, r.value]);
      }
      for (const w of dashboard.weeklyAttempts) {
        rows.push(["Weekly Attempts (Completed)", w.label, w.values[0] ?? 0]);
        rows.push(["Weekly Attempts (Not finished)", w.label, w.values[1] ?? 0]);
      }
    }

    const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `hn-qbank-dashboard-report-${todayYmd}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    toast({ title: "Report exported", description: `Downloaded hn-qbank-dashboard-report-${todayYmd}.csv.` });
  }

  return (
    <>
      <span className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-600 shadow-sm">
        <CalendarDays className="h-4 w-4 text-slate-400" aria-hidden="true" />
        {currentMonthLabel}
      </span>
      <Button leftIcon={<Download className="h-4 w-4" />} onClick={handleExport}>
        Export report
      </Button>
    </>
  );
}
