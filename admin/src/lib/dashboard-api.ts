import { apiRequest, type ApiResult } from "@/lib/api";
import type { ActivityItem, ChartPoint, StackedPoint } from "@/types";

export type RegistrationPeriod = "7d" | "30d" | "12m";

export const registrationPeriods: { value: RegistrationPeriod; label: string }[] = [
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "12m", label: "12 months" },
];

export const attemptSeriesNames = ["Completed", "Not finished"];

export interface AdminDashboardData {
  activeSubscriptionsCount: number;
  trends: {
    students: number;
    activeStudents: number;
    questions: number;
    tests: number;
    revenue: number;
    subscriptions: number;
  };
  registrationOverview: Record<RegistrationPeriod, ChartPoint[]>;
  monthlyRevenue: ChartPoint[];
  weeklyAttempts: StackedPoint[];
  recentActivities: ActivityItem[];
}

export async function fetchAdminDashboard(): Promise<ApiResult<AdminDashboardData>> {
  const result = await apiRequest<{ dashboard: AdminDashboardData }>("/api/admin/dashboard");
  return result.ok ? { ok: true, data: result.data.dashboard } : result;
}
