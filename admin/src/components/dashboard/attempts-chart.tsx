import { StackedBarChart } from "@/components/charts/bar-chart";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { attemptSeriesNames } from "@/lib/dashboard-api";
import type { StackedPoint } from "@/types";

interface AttemptsChartProps {
  weeklyAttempts?: StackedPoint[];
  loading: boolean;
  error: boolean;
}

export function AttemptsChart({ weeklyAttempts, loading, error }: AttemptsChartProps) {
  const data = weeklyAttempts ?? [];
  const completed = data.reduce((sum, week) => sum + (week.values[0] ?? 0), 0);
  const all = data.reduce((sum, week) => sum + (week.values[0] ?? 0) + (week.values[1] ?? 0), 0);

  const description = loading
    ? "Loading attempts..."
    : error
      ? "Could not load attempts"
      : all === 0
        ? "No test attempts in the last 8 weeks yet"
        : `${Math.round((completed / all) * 100)}% of ${all.toLocaleString("en-IN")} attempts were completed`;

  return (
    <Card>
      <CardHeader title="Test attempt statistics" description={description} />
      <CardContent>
        {loading ? (
          <p role="status" className="py-12 text-center text-sm text-slate-500">
            Loading test attempts...
          </p>
        ) : error ? (
          <p className="py-12 text-center text-sm text-red-600">Could not load this from the server.</p>
        ) : (
          <StackedBarChart data={data} seriesNames={attemptSeriesNames} title="Test attempts per week" />
        )}
      </CardContent>
    </Card>
  );
}
