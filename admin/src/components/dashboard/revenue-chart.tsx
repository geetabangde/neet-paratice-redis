import { BarChart } from "@/components/charts/bar-chart";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { formatCompact, formatCurrency } from "@/lib/format";
import type { ChartPoint } from "@/types";

interface RevenueChartProps {
  monthlyRevenue?: ChartPoint[];
  loading: boolean;
  error: boolean;
}

export function RevenueChart({ monthlyRevenue, loading, error }: RevenueChartProps) {
  const data = monthlyRevenue ?? [];
  const total = data.reduce((sum, point) => sum + point.value, 0);

  return (
    <Card>
      <CardHeader
        title="Monthly revenue"
        description={
          loading
            ? "Loading revenue..."
            : error
              ? "Could not load revenue data"
              : `${formatCurrency(total)} in the last 12 months`
        }
      />
      <CardContent>
        {loading ? (
          <p role="status" className="py-12 text-center text-sm text-slate-500">
            Loading monthly revenue...
          </p>
        ) : error ? (
          <p className="py-12 text-center text-sm text-red-600">Could not load this from the server.</p>
        ) : (
          <BarChart
            data={data}
            title="Monthly revenue"
            format={formatCurrency}
            formatTick={(value) => `₹${formatCompact(value)}`}
          />
        )}
      </CardContent>
    </Card>
  );
}
