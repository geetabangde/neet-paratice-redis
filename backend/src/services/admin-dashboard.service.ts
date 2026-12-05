import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";

export interface ChartPoint {
  label: string;
  value: number;
}

export interface StackedPoint {
  label: string;
  values: number[];
}

export type RegistrationPeriod = "7d" | "30d" | "12m";

export interface DashboardActivityItem {
  id: string;
  type: "student" | "question" | "test" | "payment" | "system";
  text: string;
  time: string;
}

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
  recentActivities: DashboardActivityItem[];
}

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const dayNumber = (text: string): number => {
  const [year, month, day] = text.split("-").map(Number);
  return Math.floor(Date.UTC(year, month - 1, day) / DAY_MS);
};

const monthIndexOf = (text: string): number => {
  const [year, month] = text.split("-").map(Number);
  return year * 12 + (month - 1);
};

const isoDay = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);

function percentChange(current: number, previous: number): number {
  if (previous === 0) return current > 0 ? 100 : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function relativeTime(tsSeconds: number, nowSeconds: number): string {
  const diff = Math.max(0, nowSeconds - tsSeconds);
  if (diff < 60) return "Just now";
  const mins = Math.floor(diff / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.floor(diff / 3600);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(diff / 86400);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days} days ago`;
  const d = new Date(tsSeconds * 1000);
  return `${String(d.getDate()).padStart(2, "0")} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export async function getAdminDashboard(): Promise<AdminDashboardData> {
  const now = new Date();
  const todayDay = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY_MS);
  const currentMonthIdx = now.getFullYear() * 12 + now.getMonth();
  const first12mIdx = currentMonthIdx - 11;
  const first12mStartDay = Math.floor(Date.UTC(Math.floor(first12mIdx / 12), first12mIdx % 12, 1) / DAY_MS);
  const last60dStartDay = todayDay - 59;
  const current30dStartDay = todayDay - 29;
  const prev30dStartDay = todayDay - 59;
  const weeksStartDay = todayDay - 55; // 8 weeks = 56 days
  const earliestDay = Math.min(first12mStartDay, prev30dStartDay, weeksStartDay);
  const earliestSqlDate = isoDay(earliestDay);

  const [
    [studentRows],
    [questionRows],
    [testRows],
    [orderRevRows],
    [standaloneRevRows],
    [purchaseSubRows],
    [attemptRows],
    [activeSubRows],
    [recentStudentActs],
    [recentOrderActs],
    [recentStandaloneActs],
    [recentAttemptActs],
    [recentTestActs],
    [recentQuestionActs],
  ] = await Promise.all([
    pool.query<(RowDataPacket & { day: string; status: string })[]>(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, status FROM students WHERE created_at >= ?",
      [earliestSqlDate],
    ),
    pool.query<(RowDataPacket & { day: string })[]>(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day FROM questions WHERE created_at >= ?",
      [isoDay(prev30dStartDay)],
    ),
    pool.query<(RowDataPacket & { day: string })[]>(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day FROM tests WHERE created_at >= ?",
      [isoDay(prev30dStartDay)],
    ),
    pool.query<(RowDataPacket & { day: string; amount: number })[]>(
      "SELECT DATE_FORMAT(COALESCE(paid_at, created_at), '%Y-%m-%d') AS day, amount FROM payment_orders WHERE status = 'success' AND COALESCE(paid_at, created_at) >= ?",
      [earliestSqlDate],
    ),
    pool.query<(RowDataPacket & { day: string; amount: number })[]>(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day, amount FROM plan_purchases WHERE payment_order_id IS NULL AND created_at >= ?",
      [earliestSqlDate],
    ),
    pool.query<(RowDataPacket & { day: string })[]>(
      "SELECT DATE_FORMAT(created_at, '%Y-%m-%d') AS day FROM plan_purchases WHERE months > 0 AND created_at >= ?",
      [isoDay(prev30dStartDay)],
    ),
    pool.query<(RowDataPacket & { day: string; completed: number })[]>(
      "SELECT DATE_FORMAT(started_at, '%Y-%m-%d') AS day, (submitted_at IS NOT NULL) AS completed FROM test_attempts WHERE started_at >= ?",
      [isoDay(weeksStartDay)],
    ),
    pool.query<(RowDataPacket & { cnt: number })[]>(
      "SELECT COUNT(*) AS cnt FROM students WHERE status = 'active' AND plan_id IS NOT NULL AND (plan_expires_at IS NULL OR plan_expires_at > NOW())",
    ),
    pool.query<(RowDataPacket & { id: number; name: string; ts: number })[]>(
      "SELECT id, name, UNIX_TIMESTAMP(created_at) AS ts FROM students ORDER BY created_at DESC, id DESC LIMIT 5",
    ),
    pool.query<(RowDataPacket & { id: number; amount: number; studentName: string | null; itemTitle: string | null; ts: number })[]>(
      `SELECT po.id, po.amount, s.name AS studentName, COALESCE(p.name, t.title, 'Purchase') AS itemTitle,
              UNIX_TIMESTAMP(COALESCE(po.paid_at, po.created_at)) AS ts
         FROM payment_orders po
         LEFT JOIN students s ON s.id = po.student_id
         LEFT JOIN plans p ON p.id = po.plan_id
         LEFT JOIN tests t ON t.id = po.test_id
        WHERE po.status = 'success'
        ORDER BY COALESCE(po.paid_at, po.created_at) DESC, po.id DESC
        LIMIT 5`,
    ),
    pool.query<(RowDataPacket & { id: number; amount: number; studentName: string | null; itemTitle: string | null; ts: number })[]>(
      `SELECT pp.id, pp.amount, s.name AS studentName, COALESCE(p.name, t.title, 'Plan') AS itemTitle,
              UNIX_TIMESTAMP(pp.created_at) AS ts
         FROM plan_purchases pp
         LEFT JOIN students s ON s.id = pp.student_id
         LEFT JOIN plans p ON p.id = pp.plan_id
         LEFT JOIN tests t ON t.id = pp.source_test_id
        WHERE pp.payment_order_id IS NULL
        ORDER BY pp.created_at DESC, pp.id DESC
        LIMIT 5`,
    ),
    pool.query<(RowDataPacket & { id: number; studentName: string | null; testTitle: string | null; ts: number })[]>(
      `SELECT a.id, s.name AS studentName, t.title AS testTitle, UNIX_TIMESTAMP(a.submitted_at) AS ts
         FROM test_attempts a
         LEFT JOIN students s ON s.id = a.student_id
         LEFT JOIN tests t ON t.id = a.test_id
        WHERE a.submitted_at IS NOT NULL
        ORDER BY a.submitted_at DESC, a.id DESC
        LIMIT 5`,
    ),
    pool.query<(RowDataPacket & { id: number; title: string; ts: number })[]>(
      `SELECT id, title, UNIX_TIMESTAMP(updated_at) AS ts
         FROM tests
        WHERE status = 'published'
        ORDER BY updated_at DESC, id DESC
        LIMIT 4`,
    ),
    pool.query<(RowDataPacket & { subjectName: string | null; cnt: number; day: string; ts: number })[]>(
      `SELECT s.name AS subjectName, COUNT(*) AS cnt, DATE_FORMAT(q.created_at, '%Y-%m-%d') AS day,
              MAX(UNIX_TIMESTAMP(q.created_at)) AS ts
         FROM questions q
         LEFT JOIN subjects s ON s.id = q.subject_id
        GROUP BY s.id, s.name, DATE_FORMAT(q.created_at, '%Y-%m-%d')
        ORDER BY ts DESC
        LIMIT 4`,
    ),
  ]);

  // Helper to compare current 30d vs previous 30d counts/sums
  const split30d = <T extends { day: string }>(rows: T[], valueOf: (row: T) => number = () => 1) => {
    let curr = 0;
    let prev = 0;
    for (const row of rows) {
      const d = dayNumber(row.day);
      if (d >= current30dStartDay && d <= todayDay) curr += valueOf(row);
      else if (d >= prev30dStartDay && d < current30dStartDay) prev += valueOf(row);
    }
    return percentChange(curr, prev);
  };

  const allRevenueRows = [
    ...orderRevRows.map((r) => ({ day: r.day, amount: Number(r.amount) })),
    ...standaloneRevRows.map((r) => ({ day: r.day, amount: Number(r.amount) })),
  ];

  const trends = {
    students: split30d(studentRows),
    activeStudents: split30d(studentRows.filter((r) => r.status === "active")),
    questions: split30d(questionRows),
    tests: split30d(testRows),
    revenue: split30d(allRevenueRows, (r) => r.amount),
    subscriptions: split30d(purchaseSubRows),
  };

  // Registration Overview: 7d (7 daily bins), 30d (6 x 5-day bins), 12m (12 monthly bins)
  const reg7d = Array.from({ length: 7 }, (_, i) => {
    const d = todayDay - 6 + i;
    return { label: WEEKDAYS[new Date(d * DAY_MS).getUTCDay()], value: 0 };
  });
  const reg30dStart = todayDay - 29;
  const reg30d = Array.from({ length: 6 }, (_, i) => {
    const binStart = new Date((reg30dStart + i * 5) * DAY_MS);
    return { label: `${binStart.getUTCDate()} ${MONTHS[binStart.getUTCMonth()]}`, value: 0 };
  });
  const reg12m = Array.from({ length: 12 }, (_, i) => {
    const idx = first12mIdx + i;
    return { label: MONTHS[((idx % 12) + 12) % 12], value: 0 };
  });

  for (const row of studentRows) {
    const d = dayNumber(row.day);
    if (d >= todayDay - 6 && d <= todayDay) {
      reg7d[d - (todayDay - 6)].value += 1;
    }
    if (d >= reg30dStart && d <= todayDay) {
      const bucket = Math.min(5, Math.floor((d - reg30dStart) / 5));
      reg30d[bucket].value += 1;
    }
    const mIdx = monthIndexOf(row.day);
    if (mIdx >= first12mIdx && mIdx <= currentMonthIdx) {
      reg12m[mIdx - first12mIdx].value += 1;
    }
  }

  // Monthly revenue (last 12 months)
  const monthlyRevenue = Array.from({ length: 12 }, (_, i) => {
    const idx = first12mIdx + i;
    return { label: MONTHS[((idx % 12) + 12) % 12], value: 0 };
  });
  for (const row of allRevenueRows) {
    const mIdx = monthIndexOf(row.day);
    if (mIdx >= first12mIdx && mIdx <= currentMonthIdx) {
      monthlyRevenue[mIdx - first12mIdx].value += row.amount;
    }
  }

  // Weekly attempts (last 8 rolling 7-day windows)
  const weeklyAttempts: StackedPoint[] = Array.from({ length: 8 }, (_, i) => ({
    label: `W${i + 1}`,
    values: [0, 0],
  }));
  for (const row of attemptRows) {
    const d = dayNumber(row.day);
    if (d >= weeksStartDay && d <= todayDay) {
      const weekIdx = Math.min(7, Math.floor((d - weeksStartDay) / 7));
      if (Number(row.completed) === 1) weeklyAttempts[weekIdx].values[0] += 1;
      else weeklyAttempts[weekIdx].values[1] += 1;
    }
  }

  // Recent platform activities merged & sorted newest first
  const nowSec = Math.floor(Date.now() / 1000);
  const rawActivities: { id: string; type: DashboardActivityItem["type"]; text: string; ts: number }[] = [];

  for (const r of recentStudentActs) {
    rawActivities.push({
      id: `student-${r.id}`,
      type: "student",
      text: `${r.name} registered a new account`,
      ts: Number(r.ts),
    });
  }
  for (const r of recentOrderActs) {
    rawActivities.push({
      id: `pay-order-${r.id}`,
      type: "payment",
      text: `Payment of ₹${Number(r.amount).toLocaleString("en-IN")} received from ${r.studentName ?? "Student"} (${r.itemTitle ?? "Purchase"})`,
      ts: Number(r.ts),
    });
  }
  for (const r of recentStandaloneActs) {
    rawActivities.push({
      id: `pay-demo-${r.id}`,
      type: "payment",
      text: `Payment of ₹${Number(r.amount).toLocaleString("en-IN")} recorded for ${r.studentName ?? "Student"} (${r.itemTitle ?? "Plan"})`,
      ts: Number(r.ts),
    });
  }
  for (const r of recentAttemptActs) {
    rawActivities.push({
      id: `attempt-${r.id}`,
      type: "student",
      text: `${r.studentName ?? "Student"} completed ${r.testTitle ?? "a test"}`,
      ts: Number(r.ts),
    });
  }
  for (const r of recentTestActs) {
    rawActivities.push({
      id: `test-${r.id}`,
      type: "test",
      text: `${r.title} is published`,
      ts: Number(r.ts),
    });
  }
  for (const r of recentQuestionActs) {
    const n = Number(r.cnt);
    rawActivities.push({
      id: `q-${r.subjectName ?? "general"}-${r.day}`,
      type: "question",
      text: `${n} new ${n === 1 ? "question was" : "questions were"} added to ${r.subjectName ?? "QBank"}`,
      ts: Number(r.ts),
    });
  }

  const recentActivities: DashboardActivityItem[] = rawActivities
    .sort((a, b) => b.ts - a.ts)
    .slice(0, 8)
    .map(({ id, type, text, ts }) => ({
      id,
      type,
      text,
      time: relativeTime(ts, nowSec),
    }));

  return {
    activeSubscriptionsCount: Number(activeSubRows[0]?.cnt ?? 0),
    trends,
    registrationOverview: {
      "7d": reg7d,
      "30d": reg30d,
      "12m": reg12m,
    },
    monthlyRevenue,
    weeklyAttempts,
    recentActivities,
  };
}
