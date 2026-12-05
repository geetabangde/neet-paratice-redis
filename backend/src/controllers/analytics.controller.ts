import type { Request, Response } from "express";
import { getAdminDashboard } from "../services/admin-dashboard.service";
import { DATE_RANGES, getAnalytics, type DateRange } from "../services/analytics.service";

// GET /api/admin/analytics?range=30d  (7d, 30d, 90d or 12m)  ->  numbers and chart data for the Analytics screen
export async function getAnalyticsHandler(req: Request, res: Response): Promise<void> {
  const range = typeof req.query.range === "string" ? req.query.range : "30d";
  if (!(DATE_RANGES as readonly string[]).includes(range)) {
    res.status(400).json({ success: false, message: "Range must be 7d, 30d, 90d or 12m." });
    return;
  }
  try {
    res.json({ success: true, message: "Analytics", data: { analytics: await getAnalytics(range as DateRange) } });
  } catch (error) {
    console.error("Analytics failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/admin/dashboard  ->  live KPI trends, charts, and recent activity feed for Admin Dashboard
export async function getDashboardHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ success: true, message: "Dashboard", data: { dashboard: await getAdminDashboard() } });
  } catch (error) {
    console.error("Dashboard failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
