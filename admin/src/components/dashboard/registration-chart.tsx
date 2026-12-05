"use client";

import { useState } from "react";
import { AreaChart } from "@/components/charts/area-chart";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { registrationPeriods, type RegistrationPeriod } from "@/lib/dashboard-api";
import type { ChartPoint } from "@/types";

interface RegistrationChartProps {
  registrationOverview?: Record<RegistrationPeriod, ChartPoint[]>;
  loading: boolean;
  error: boolean;
}

export function RegistrationChart({ registrationOverview, loading, error }: RegistrationChartProps) {
  const [period, setPeriod] = useState<RegistrationPeriod>("12m");
  const data = registrationOverview?.[period] ?? [];
  const total = data.reduce((sum, point) => sum + point.value, 0);

  return (
    <Card>
      <CardHeader
        title="Student registration overview"
        description={
          loading
            ? "Loading registrations..."
            : error
              ? "Could not load registration data"
              : `${total.toLocaleString("en-IN")} new ${total === 1 ? "student" : "students"} in this period`
        }
        action={
          <Tabs
            ariaLabel="Registration period"
            tabs={registrationPeriods}
            value={period}
            onChange={setPeriod}
          />
        }
      />
      <CardContent>
        {loading ? (
          <p role="status" className="py-12 text-center text-sm text-slate-500">
            Loading registrations...
          </p>
        ) : error ? (
          <p className="py-12 text-center text-sm text-red-600">Could not load this from the server.</p>
        ) : (
          <AreaChart
            data={data}
            title="New student registrations"
            format={(value) => `${value} ${value === 1 ? "student" : "students"}`}
            formatTick={(value) => String(value)}
          />
        )}
      </CardContent>
    </Card>
  );
}
