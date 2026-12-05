import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { adminBaseUrl, adminEmailShell, adminTableRows, escapeHtml } from "./admin-password.service";
import { isEmailConfigured, sendMail } from "./email.service";

// Weekly summary email sent to active admins once per completed Monday-Sunday week.
// Tracks sent weeks in admin_weekly_digests so restarts or multiple server instances never send the same week twice.

export const CREATE_WEEKLY_DIGEST_TABLE = `
  CREATE TABLE IF NOT EXISTS admin_weekly_digests (
    week_start DATE NOT NULL,
    sent_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (week_start)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
`;

export interface WeeklySummaryMetrics {
  // e.g. "24 Nov 2026 – 30 Nov 2026"
  periodLabel: string;
  signups: number;
  paymentsCount: number;
  revenue: number;
  failedPaymentsCount: number;
  failedPaymentsAmount: number;
  testsTaken: number;
  qbankQuestionsAdded: number;
  testQuestionsAdded: number;
}

export interface AdminWeeklyEmailInput extends WeeklySummaryMetrics {
  name: string;
  analyticsUrl: string;
  paymentsUrl: string;
}

const rupees = (n: number) => n.toLocaleString("en-IN");

export function buildAdminWeeklySummaryEmail(input: AdminWeeklyEmailInput): { subject: string; text: string; html: string } {
  const subject = `Weekly summary: ${input.signups} signups, Rs ${rupees(input.revenue)} revenue, ${input.testsTaken} tests taken`;
  const totalQuestions = input.qbankQuestionsAdded + input.testQuestionsAdded;
  const rows: [string, string][] = [
    ["Period", input.periodLabel],
    ["New signups", String(input.signups)],
    ["Payments", `${input.paymentsCount} (\u20B9${rupees(input.revenue)})`],
    [
      "Failed payments",
      input.failedPaymentsCount > 0 ? `${input.failedPaymentsCount} (\u20B9${rupees(input.failedPaymentsAmount)})` : "0",
    ],
    ["Tests attempted", String(input.testsTaken)],
    [
      "New questions added",
      totalQuestions > 0
        ? `${totalQuestions} (${input.qbankQuestionsAdded} QBank, ${input.testQuestionsAdded} Test Series)`
        : "0",
    ],
  ];

  const text = [
    `Hello ${input.name || "Admin"},`,
    "",
    `Here is your HN QBank weekly summary for ${input.periodLabel}:`,
    "",
    ...rows.map(([label, value]) => `${label}: ${value}`),
    "",
    `Open Analytics: ${input.analyticsUrl}`,
    `View Payments: ${input.paymentsUrl}`,
    "",
    "Team HN QBank",
  ].join("\n");

  const html = adminEmailShell(
    subject,
    "Weekly summary",
    `<p style="margin:0 0 16px 0;font-size:15px;line-height:22px;color:#1f2937;">Hello ${escapeHtml(input.name || "Admin")}, here is your HN QBank summary for <strong>${escapeHtml(input.periodLabel)}</strong>.</p>
${adminTableRows(rows)}
<p style="margin:20px 0 0 0;">
<a href="${escapeHtml(input.analyticsUrl)}" style="display:inline-block;background:#0a7e99;color:#ffffff;text-decoration:none;font-size:14px;font-weight:bold;padding:11px 22px;border-radius:999px;margin-right:10px;">Open Analytics</a>
<a href="${escapeHtml(input.paymentsUrl)}" style="display:inline-block;border:1px solid #0a7e99;color:#0a7e99;text-decoration:none;font-size:14px;font-weight:bold;padding:10px 20px;border-radius:999px;">View Payments</a>
</p>`,
    "Weekly admin summary from HN QBank.",
  );
  return { subject, text, html };
}

interface WeekWindowRow extends RowDataPacket {
  weekStart: string;
  weekEndExclusive: string;
  periodLabel: string;
}

interface CountAmountRow extends RowDataPacket {
  cnt: number;
  amt: number | string;
}

interface CountRow extends RowDataPacket {
  cnt: number;
}

async function queryLastCompletedWeekMetrics(): Promise<{ weekStart: string; metrics: WeeklySummaryMetrics }> {
  // Previous completed Monday-Sunday window in the DB's calendar
  const [winRows] = await pool.query<WeekWindowRow[]>(
    `SELECT DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 7 DAY), '%Y-%m-%d') AS weekStart,
            DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) DAY), '%Y-%m-%d') AS weekEndExclusive,
            CONCAT(
              DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 7 DAY), '%d %b %Y'),
              ' - ',
              DATE_FORMAT(DATE_SUB(CURDATE(), INTERVAL WEEKDAY(CURDATE()) + 1 DAY), '%d %b %Y')
            ) AS periodLabel`,
  );
  const { weekStart, weekEndExclusive, periodLabel } = winRows[0];

  const [signupRows] = await pool.query<CountRow[]>(
    "SELECT COUNT(*) AS cnt FROM students WHERE created_at >= ? AND created_at < ?",
    [weekStart, weekEndExclusive],
  );
  const [paymentRows] = await pool.query<CountAmountRow[]>(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM plan_purchases WHERE created_at >= ? AND created_at < ?",
    [weekStart, weekEndExclusive],
  );
  const [failedRows] = await pool.query<CountAmountRow[]>(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(amount), 0) AS amt FROM payment_orders WHERE status = 'failed' AND updated_at >= ? AND updated_at < ?",
    [weekStart, weekEndExclusive],
  );
  const [attemptRows] = await pool.query<CountRow[]>(
    "SELECT COUNT(*) AS cnt FROM test_attempts WHERE submitted_at IS NOT NULL AND submitted_at >= ? AND submitted_at < ?",
    [weekStart, weekEndExclusive],
  );
  const [qbankRows] = await pool.query<CountRow[]>(
    "SELECT COUNT(*) AS cnt FROM questions WHERE created_at >= ? AND created_at < ?",
    [weekStart, weekEndExclusive],
  );
  const [paperRows] = await pool.query<CountRow[]>(
    "SELECT COUNT(*) AS cnt FROM test_series_questions WHERE created_at >= ? AND created_at < ?",
    [weekStart, weekEndExclusive],
  );

  return {
    weekStart,
    metrics: {
      periodLabel,
      signups: Number(signupRows[0]?.cnt ?? 0),
      paymentsCount: Number(paymentRows[0]?.cnt ?? 0),
      revenue: Number(paymentRows[0]?.amt ?? 0),
      failedPaymentsCount: Number(failedRows[0]?.cnt ?? 0),
      failedPaymentsAmount: Number(failedRows[0]?.amt ?? 0),
      testsTaken: Number(attemptRows[0]?.cnt ?? 0),
      qbankQuestionsAdded: Number(qbankRows[0]?.cnt ?? 0),
      testQuestionsAdded: Number(paperRows[0]?.cnt ?? 0),
    },
  };
}

let running = false;

export async function runAdminWeeklyDigest(): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  if (running || !isEmailConfigured()) return result;
  running = true;
  try {
    const { weekStart, metrics } = await queryLastCompletedWeekMetrics();
    const [claimed] = await pool.query<ResultSetHeader>("INSERT IGNORE INTO admin_weekly_digests (week_start) VALUES (?)", [weekStart]);
    if (claimed.affectedRows !== 1) return result;

    const [admins] = await pool.query<(RowDataPacket & { name: string; email: string })[]>(
      "SELECT name, email FROM admins WHERE status = 'active' ORDER BY id ASC",
    );
    const base = adminBaseUrl();
    const analyticsUrl = `${base}/analytics`;
    const paymentsUrl = `${base}/payments`;

    for (const admin of admins) {
      try {
        const mail = buildAdminWeeklySummaryEmail({ ...metrics, name: admin.name, analyticsUrl, paymentsUrl });
        await sendMail({ to: admin.email, ...mail }, { description: "admin weekly summary email" });
        result.sent += 1;
      } catch (error) {
        result.failed += 1;
        console.error("Admin weekly summary email failed:", (error as { code?: string }).code ?? "error");
      }
    }

    // If every send failed (e.g. temporary SMTP outage), release the claim so the next check retries
    if (admins.length > 0 && result.sent === 0) {
      await pool.query("DELETE FROM admin_weekly_digests WHERE week_start = ?", [weekStart]);
    }
    if (result.sent > 0 || result.failed > 0) {
      console.log(`Admin weekly summary (${weekStart}): ${result.sent} sent, ${result.failed} failed.`);
    }
  } catch (error) {
    console.error("Admin weekly summary failed:", error instanceof Error ? error.message : error);
  } finally {
    running = false;
  }
  return result;
}

// Checks 90 seconds after startup and then once every hour; each completed Monday-Sunday week is emailed once.
// WEEKLY_DIGEST=off switches it off.
export function startAdminWeeklyDigest(): void {
  if (process.env.WEEKLY_DIGEST?.trim().toLowerCase() === "off") {
    console.log("Admin weekly summary emails: switched off (WEEKLY_DIGEST=off).");
    return;
  }
  if (!isEmailConfigured()) {
    console.log("Admin weekly summary emails: not sent, because no mail server is set up (SMTP_HOST is empty).");
    return;
  }
  const every = (Number(process.env.WEEKLY_DIGEST_EVERY_SECONDS) || 3600) * 1000;
  const first = (Number(process.env.WEEKLY_DIGEST_FIRST_DELAY_SECONDS) || 90) * 1000;
  setTimeout(() => {
    void runAdminWeeklyDigest();
    setInterval(() => void runAdminWeeklyDigest(), every).unref();
  }, first).unref();
  console.log("Admin weekly summary emails: on (sent once per completed week).");
}
