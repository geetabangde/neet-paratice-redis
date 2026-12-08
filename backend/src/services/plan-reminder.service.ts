import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import { isEmailConfigured } from "./email.service";
import { sendPlanExpiredEmail, sendPlanExpiringEmail } from "./student-email.service";

// "Plan expiring soon" and "Plan expired + renew":
//   stage 7: the plan ends in 4 to 7 days     stage 3: it ends in 0 to 3 days ("0" = it ends today)
//   stage 0: the plan has ended (on/after expiry, within 1 day of its end date)
//
// Each student gets each stage once for each end date. That is kept in the plan_reminders table (student, end date, stage), written
// BEFORE the email is sent: two server copies, or a restart, cannot send the same reminder twice. A student the job meets for the
// first time late (a plan that ends in 2 days) gets only the stage that fits (3), not both. A student who renews gets a new end date,
// and so reminders again for it. If the email cannot be sent the record is taken back, so the next round tries again.
//
// Only students whose account is active and who have a PAID PRO (all_access) plan (a free trial has nothing to renew). When no mail
// server is set up (SMTP_HOST) the job does not run at all, so nothing is marked as sent that was never sent.

const MAX_PER_RUN = 500;
let running = false;

interface DueRow extends RowDataPacket {
  id: number;
  name: string;
  email: string;
  planName: string;
  // YYYY-MM-DD, the day the plan ends (it runs to the end of that day)
  endDate: string;
  // For example 04 Mar 2027
  endPretty: string;
  // Whole days from today to the end day: 0 = it ends today
  daysLeft: number;
}

export interface ReminderRun {
  sent: number;
  failed: number;
}

async function deliverReminder(
  studentId: number,
  endDate: string,
  stage: 0 | 3 | 7,
  send: () => Promise<void>,
  result: ReminderRun,
): Promise<void> {
  // The claim: only the one that writes the row sends the email
  const [claimed] = await pool.query<ResultSetHeader>(
    "INSERT IGNORE INTO plan_reminders (student_id, expires_on, stage) VALUES (?, ?, ?)",
    [studentId, endDate, stage],
  );
  if (claimed.affectedRows !== 1) return;
  try {
    await send();
    result.sent += 1;
  } catch (error) {
    // Not sent: take the claim back so that the next round tries again. The log says what kind of failure, not to whom.
    await pool.query("DELETE FROM plan_reminders WHERE student_id = ? AND expires_on = ? AND stage = ?", [studentId, endDate, stage]);
    result.failed += 1;
    console.error("Plan reminder email failed:", (error as { code?: string }).code ?? "error");
  }
}

export async function runPlanReminders(): Promise<ReminderRun> {
  const result: ReminderRun = { sent: 0, failed: 0 };
  if (running || !isEmailConfigured()) return result;
  running = true;
  try {
    // A reminder that has gone out is left out in the query itself: otherwise those students would fill the batch of every round
    // and the ones after them would never be reached
    const [expiring] = await pool.query<DueRow[]>(
      `SELECT s.id, s.name, s.email, p.name AS planName, DATE_FORMAT(s.plan_expires_at, '%Y-%m-%d') AS endDate,
              DATE_FORMAT(s.plan_expires_at, '%d %b %Y') AS endPretty, DATEDIFF(DATE(s.plan_expires_at), CURDATE()) AS daysLeft
         FROM students s JOIN plans p ON p.id = s.plan_id
        WHERE s.status = 'active' AND p.kind = 'all_access' AND p.price > 0 AND s.plan_expires_at IS NOT NULL AND s.plan_expires_at > NOW()
          AND DATEDIFF(DATE(s.plan_expires_at), CURDATE()) BETWEEN 0 AND 7
          AND NOT EXISTS (SELECT 1 FROM plan_reminders r WHERE r.student_id = s.id AND r.expires_on = DATE(s.plan_expires_at)
                           AND r.stage = IF(DATEDIFF(DATE(s.plan_expires_at), CURDATE()) <= 3, 3, 7))
        ORDER BY s.plan_expires_at ASC, s.id ASC LIMIT ?`,
      [MAX_PER_RUN],
    );
    for (const student of expiring) {
      const stage = Number(student.daysLeft) <= 3 ? 3 : 7;
      await deliverReminder(
        student.id,
        student.endDate,
        stage,
        () => sendPlanExpiringEmail({ name: student.name, email: student.email, planName: student.planName, daysLeft: Number(student.daysLeft), endsOn: student.endPretty }),
        result,
      );
    }

    const [expired] = await pool.query<DueRow[]>(
      `SELECT s.id, s.name, s.email, p.name AS planName, DATE_FORMAT(s.plan_expires_at, '%Y-%m-%d') AS endDate,
              DATE_FORMAT(s.plan_expires_at, '%d %b %Y') AS endPretty, 0 AS daysLeft
         FROM students s JOIN plans p ON p.id = s.plan_id
        WHERE s.status = 'active' AND p.kind = 'all_access' AND p.price > 0 AND s.plan_expires_at IS NOT NULL
          AND s.plan_expires_at <= NOW() AND DATEDIFF(CURDATE(), DATE(s.plan_expires_at)) BETWEEN 0 AND 1
          AND NOT EXISTS (SELECT 1 FROM plan_reminders r WHERE r.student_id = s.id AND r.expires_on = DATE(s.plan_expires_at) AND r.stage = 0)
        ORDER BY s.plan_expires_at ASC, s.id ASC LIMIT ?`,
      [MAX_PER_RUN],
    );
    for (const student of expired) {
      await deliverReminder(
        student.id,
        student.endDate,
        0,
        () => sendPlanExpiredEmail({ name: student.name, email: student.email, planName: student.planName, endedOn: student.endPretty }),
        result,
      );
    }

    if (result.sent > 0 || result.failed > 0) console.log(`Plan reminders: ${result.sent} sent, ${result.failed} could not be sent (they are tried again).`);
  } catch (error) {
    console.error("Plan reminders failed:", error instanceof Error ? error.message : error);
  } finally {
    running = false;
  }
  return result;
}

// Starts the job: once a minute after the server has started, then every hour. PLAN_REMINDERS=off switches it off.
// PLAN_REMINDER_EVERY_SECONDS and PLAN_REMINDER_FIRST_DELAY_SECONDS exist only so that the tests do not have to wait an hour.
export function startPlanReminders(): void {
  if (process.env.PLAN_REMINDERS?.trim().toLowerCase() === "off") {
    console.log("Plan reminder emails: switched off (PLAN_REMINDERS=off).");
    return;
  }
  if (!isEmailConfigured()) {
    console.log("Plan reminder emails: not sent, because no mail server is set up (SMTP_HOST is empty).");
    return;
  }
  const every = (Number(process.env.PLAN_REMINDER_EVERY_SECONDS) || 3600) * 1000;
  const first = (Number(process.env.PLAN_REMINDER_FIRST_DELAY_SECONDS) || 60) * 1000;
  // unref: the timers alone must never keep the server from stopping
  setTimeout(() => {
    void runPlanReminders();
    setInterval(() => void runPlanReminders(), every).unref();
  }, first).unref();
  console.log("Plan reminder emails: on (7 days before, 3 days before, and on expiry).");
}
