"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/common/page-header";
import { useAuth } from "@/components/providers/auth-provider";
import { fetchAdminDashboard, type AdminDashboardData } from "@/lib/dashboard-api";
import { ActivityFeed } from "./activity-feed";
import { AttemptsChart } from "./attempts-chart";
import { DashboardActions } from "./dashboard-actions";
import { RecentAttempts } from "./recent-attempts";
import { RecentRegistrations } from "./recent-registrations";
import { RegistrationChart } from "./registration-chart";
import { RevenueChart } from "./revenue-chart";
import { StatsGrid } from "./stats-grid";
import { SubjectPerformance } from "./subject-performance";
import { TopStudents } from "./top-students";

export function DashboardView() {
  const { admin } = useAuth();
  const [dashboard, setDashboard] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const result = await fetchAdminDashboard();
      if (cancelled) return;
      if (result.ok) {
        setDashboard(result.data);
        setError(false);
      } else {
        setError(true);
      }
      setLoading(false);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const firstName = admin.name?.trim() || "Admin";

  return (
    <>
      <PageHeader
        title="Dashboard"
        description={`Welcome back, ${firstName}. Here is what is happening on the platform.`}
        actions={<DashboardActions dashboard={dashboard} />}
      />

      <StatsGrid dashboard={dashboard} />

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <RegistrationChart
            registrationOverview={dashboard?.registrationOverview}
            loading={loading}
            error={error}
          />
        </div>
        <SubjectPerformance />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <RevenueChart
            monthlyRevenue={dashboard?.monthlyRevenue}
            loading={loading}
            error={error}
          />
        </div>
        <AttemptsChart
          weeklyAttempts={dashboard?.weeklyAttempts}
          loading={loading}
          error={error}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <RecentRegistrations />
        <RecentAttempts />
        <TopStudents />
      </div>

      <div className="mt-6">
        <ActivityFeed
          activities={dashboard?.recentActivities}
          loading={loading}
          error={error}
        />
      </div>
    </>
  );
}
