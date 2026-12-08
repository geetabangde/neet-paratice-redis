import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";
import { sendPlanActivatedEmail, sendTestUnlockedEmail } from "./student-email.service";

// Grand tests are open to everyone. These kinds of test need a paid plan.
const PAID_KINDS = ["mini", "subject"] as const;

export function needsPaidPlan(kind: string): boolean {
  return (PAID_KINDS as readonly string[]).includes(kind);
}

// True when the student has an All Access plan that is not free (price above 0) and has not run out.
// A plan with no expiry date never runs out. The admin gives a student a plan in the Students screen.
// (A single-test plan is not "a plan the student has": it unlocks one test, see unlockTest.)
export async function hasPaidPlan(studentId: number): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT 1 FROM students s JOIN plans p ON p.id = s.plan_id
      WHERE s.id = ? AND p.price > 0 AND p.kind = 'all_access' AND (s.plan_expires_at IS NULL OR s.plan_expires_at > NOW()) LIMIT 1`,
    [studentId],
  );
  return rows.length > 0;
}

export const PAID_PLAN_MESSAGE = "This test is not free. Unlock this test, or choose a PRO plan.";

// What a student is told when a test they handed in during a plan can no longer be opened (the plan has run out)
export const REVIEW_LOCKED_MESSAGE =
  "This test needs a paid plan, and yours has ended. Renew your plan, or unlock this test, to see your result, the answer review and the leaderboard again.";

// The rule for the Test Series, in one place:
//   a free test (Grand)  -> result, answer review and leaderboard are always there after the attempt
//   Mini / Subject test  -> only while the student has an All Access plan that has not run out, or has unlocked this very test
//   after the plan ends  -> nothing of a Mini / Subject test (a test unlocked on its own stays open: that was bought for itself)
export async function canUseTest(studentId: number, testId: number, kind: string): Promise<boolean> {
  return !needsPaidPlan(kind) || (await hasPaidPlan(studentId)) || (await isTestUnlocked(studentId, testId));
}

// The same rule as an SQL condition, for queries that look at many tests at once. The three arguments are SQL expressions
// (column names written in this code, never text from a request).
export function testAccessSql(studentId: string, kind: string, testId: string): string {
  const paidKinds = PAID_KINDS.map((paidKind) => `'${paidKind}'`).join(", ");
  return `(${kind} NOT IN (${paidKinds})
    OR EXISTS (SELECT 1 FROM students acc_s JOIN plans acc_p ON acc_p.id = acc_s.plan_id
                WHERE acc_s.id = ${studentId} AND acc_p.price > 0 AND acc_p.kind = 'all_access' AND (acc_s.plan_expires_at IS NULL OR acc_s.plan_expires_at > NOW()))
    OR EXISTS (SELECT 1 FROM test_unlocks acc_u WHERE acc_u.student_id = ${studentId} AND acc_u.test_id = ${testId}))`;
}

// One row for each plan a student bought. The Analytics screen counts revenue from here.
export const CREATE_PURCHASE_TABLES = [
  `CREATE TABLE IF NOT EXISTS plan_purchases (
    id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
    student_id       INT UNSIGNED NOT NULL,
    plan_id          INT UNSIGNED NULL,
    payment_order_id INT UNSIGNED NULL,
    source_test_id   INT UNSIGNED NULL,
    months           SMALLINT UNSIGNED NOT NULL,
    -- Whole rupees paid
    amount           INT UNSIGNED NOT NULL DEFAULT 0,
    created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (id),
    KEY idx_plan_purchases_created (created_at),
    KEY idx_plan_purchases_student (student_id),
    CONSTRAINT fk_plan_purchases_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
    CONSTRAINT fk_plan_purchases_plan FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // "Plan expiring soon" and "Plan expired + renew" emails already sent: one row per student, end date and stage (7 = within 7 days, 3 = within 3 days, 0 = expired).
  // The row is written before the email is sent, so a reminder can never go out twice.
  `CREATE TABLE IF NOT EXISTS plan_reminders (
    student_id INT UNSIGNED NOT NULL,
    expires_on DATE NOT NULL,
    stage      TINYINT UNSIGNED NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, expires_on, stage),
    CONSTRAINT fk_plan_reminders_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // The tests a student unlocked one by one with the single-test plan. Each unlock is also a row in plan_purchases (months 0).
  `CREATE TABLE IF NOT EXISTS test_unlocks (
    student_id INT UNSIGNED NOT NULL,
    test_id    INT UNSIGNED NOT NULL,
    -- Whole rupees paid
    amount     INT UNSIGNED NOT NULL DEFAULT 0,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (student_id, test_id),
    KEY idx_test_unlocks_test (test_id),
    CONSTRAINT fk_test_unlocks_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
    CONSTRAINT fk_test_unlocks_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE CASCADE
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
  // One row each time a student is sent to the payment gateway (PayU). The row is made BEFORE the student leaves, with the price
  // from the database; the answer of the gateway can only finish this row, it can never change what was asked for.
  `CREATE TABLE IF NOT EXISTS payment_orders (
    id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
    -- The transaction id given to the gateway
    txnid           VARCHAR(40) NOT NULL,
    student_id      INT UNSIGNED NOT NULL,
    kind            ENUM('plan','test') NOT NULL,
    plan_id         INT UNSIGNED NULL,
    test_id         INT UNSIGNED NULL,
    -- Whole rupees the student is asked to pay
    amount          INT UNSIGNED NOT NULL,
    status          ENUM('created','success','failed') NOT NULL DEFAULT 'created',
    payment_method  VARCHAR(24) NOT NULL DEFAULT '',
    -- The id PayU gives the payment (mihpayid)
    gateway_id      VARCHAR(40) NULL,
    -- What the gateway said when it failed, or a note
    gateway_message VARCHAR(255) NOT NULL DEFAULT '',
    created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    paid_at         DATETIME NULL,
    -- When the student was told that PayU holds the payment as pending (once per order)
    pending_notified_at DATETIME NULL,
    PRIMARY KEY (id),
    UNIQUE KEY uq_payment_orders_txnid (txnid),
    KEY idx_payment_orders_student (student_id),
    KEY idx_payment_orders_status (status),
    CONSTRAINT fk_payment_orders_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
    CONSTRAINT fk_payment_orders_plan FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE SET NULL,
    CONSTRAINT fk_payment_orders_test FOREIGN KEY (test_id) REFERENCES tests (id) ON DELETE SET NULL
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`,
];

export interface CurrentPlan {
  name: string;
  price: number;
  // YYYY-MM-DD, or null when the plan never runs out
  expiresAt: string | null;
  // false once the expiry date has passed
  active: boolean;
  // The test the student clicked to activate this plan (if any)
  sourceTestTitle: string | null;
}

export interface UnlockedTest {
  id: number;
  title: string;
}

// The plan a student has now, or null when there is none
export async function getStudentPlan(studentId: number): Promise<CurrentPlan | null> {
  const [rows] = await pool.query<
    (RowDataPacket & { name: string; price: number; expiresAt: string | null; valid: number; sourceTestTitle: string | null })[]
  >(
    `SELECT p.name, p.price, DATE_FORMAT(s.plan_expires_at, '%Y-%m-%d') AS expiresAt,
            (s.plan_expires_at IS NULL OR s.plan_expires_at > NOW()) AS valid,
            st.title AS sourceTestTitle
       FROM students s
       JOIN plans p ON p.id = s.plan_id
       LEFT JOIN tests st ON st.id = s.plan_source_test_id
      WHERE s.id = ? LIMIT 1`,
    [studentId],
  );
  const row = rows[0];
  return row
    ? { name: row.name, price: row.price, expiresAt: row.expiresAt, active: row.valid === 1, sourceTestTitle: row.sourceTestTitle ?? null }
    : null;
}

// The tests this student unlocked one by one with the single-test plan, newest first
export async function listUnlockedTests(studentId: number): Promise<UnlockedTest[]> {
  const [rows] = await pool.query<(RowDataPacket & UnlockedTest)[]>(
    `SELECT t.id, t.title
       FROM test_unlocks u
       JOIN tests t ON t.id = u.test_id
      WHERE u.student_id = ? AND t.status <> 'draft'
      ORDER BY u.created_at DESC, t.id DESC`,
    [studentId],
  );
  return rows;
}

// Resolves an optional testId sent when starting a plan purchase into a real non-draft test id, or null
export async function resolveSourceTestId(rawTestId: unknown): Promise<number | null> {
  const testId = typeof rawTestId === "number" ? rawTestId : typeof rawTestId === "string" && /^\d+$/.test(rawTestId) ? Number(rawTestId) : NaN;
  if (!Number.isSafeInteger(testId) || testId < 1) return null;
  const [rows] = await pool.query<(RowDataPacket & { id: number })[]>("SELECT id FROM tests WHERE id = ? AND status <> 'draft' LIMIT 1", [testId]);
  return rows[0]?.id ?? null;
}

// Adds plan_source_test_id / source_test_id columns to existing databases so we can record which test led to a plan activation. Safe to run again.
export async function migratePlanSourceTest(): Promise<number> {
  let changed = 0;
  const targets: [string, string, string][] = [
    ["students", "plan_source_test_id", "INT UNSIGNED NULL AFTER plan_expires_at"],
    ["plan_purchases", "source_test_id", "INT UNSIGNED NULL AFTER plan_id"],
  ];
  for (const [table, column, definition] of targets) {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [table, column],
    );
    if (rows.length > 0) continue;
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    changed += 1;
  }
  return changed;
}

// Adds the column that remembers the "payment pending" email to an older database. Safe to run again.
export async function migratePaymentOrderMail(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'payment_orders' AND COLUMN_NAME = 'pending_notified_at'",
  );
  if (rows.length > 0) return 0;
  await pool.query("ALTER TABLE payment_orders ADD COLUMN pending_notified_at DATETIME NULL AFTER paid_at");
  return 1;
}

// Adds payment_order_id to plan_purchases and payment_method to payment_orders so admin payments list stays exact without double counting.
export async function migratePaymentTracking(): Promise<number> {
  let changed = 0;
  const targets: [string, string, string][] = [
    ["plan_purchases", "payment_order_id", "INT UNSIGNED NULL AFTER plan_id"],
    ["payment_orders", "payment_method", "VARCHAR(24) NOT NULL DEFAULT '' AFTER status"],
  ];
  for (const [table, column, definition] of targets) {
    const [rows] = await pool.query<RowDataPacket[]>(
      "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?",
      [table, column],
    );
    if (rows.length > 0) continue;
    await pool.query(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
    changed += 1;
  }
  await linkOldPaymentPurchases();
  return changed;
}

// A purchase that was paid through PayU before payment_order_id existed has it empty, so the admin screens would count the money
// twice: once as the order and once more as a purchase without an order. This joins each such purchase to its order. They were
// written in one transaction, so they have the same student, item and amount and (almost) the same time. Safe to run again.
export async function linkOldPaymentPurchases(): Promise<number> {
  const [pairs] = await pool.query<(RowDataPacket & { purchaseId: number; orderId: number })[]>(
    `SELECT pp.id AS purchaseId, po.id AS orderId
       FROM plan_purchases pp
       JOIN payment_orders po
         ON po.student_id = pp.student_id AND po.status = 'success' AND po.amount = pp.amount AND po.plan_id <=> pp.plan_id
        AND ((po.kind = 'plan' AND pp.months > 0) OR (po.kind = 'test' AND pp.months = 0 AND (pp.source_test_id IS NULL OR pp.source_test_id = po.test_id)))
      WHERE pp.payment_order_id IS NULL
        AND ABS(TIMESTAMPDIFF(SECOND, po.paid_at, pp.created_at)) <= 60
        AND NOT EXISTS (SELECT 1 FROM plan_purchases linked WHERE linked.payment_order_id = po.id)
      ORDER BY ABS(TIMESTAMPDIFF(SECOND, po.paid_at, pp.created_at)), po.id, pp.id`,
  );
  // Closest in time first, and each order and each purchase is used once only
  const purchases = new Set<number>();
  const orders = new Set<number>();
  for (const { purchaseId, orderId } of pairs) {
    if (purchases.has(purchaseId) || orders.has(orderId)) continue;
    await pool.query("UPDATE plan_purchases SET payment_order_id = ? WHERE id = ? AND payment_order_id IS NULL", [orderId, purchaseId]);
    purchases.add(purchaseId);
    orders.add(orderId);
  }
  return purchases.size;
}

// How a student pays, set by PAYMENT_MODE:
//   demo   no money is taken and the plan is activated straight away, so the whole flow can be tried (testing only)
//   payu   the student pays on the PayU page and the plan is activated when PayU confirms the payment (see payu.service.ts)
//   other  payment is switched off: buying is refused
export type PaymentMode = "demo" | "payu" | "off";

export function paymentMode(): PaymentMode {
  const mode = process.env.PAYMENT_MODE?.trim().toLowerCase();
  return mode === "demo" ? "demo" : mode === "payu" ? "payu" : "off";
}

export function isDemoPayment(): boolean {
  return paymentMode() === "demo";
}

export type PurchaseOutcome = { ok: true; plan: CurrentPlan } | { ok: false; status: number; message: string };

// Gives the student an All Access plan for the number of months the plan lasts. Buying the plan the student already has adds
// the months to the end of the current period. Any other plan starts today.
// The price and the duration are the ones saved with the plan in the database. The browser sends only the name of the plan,
// so nobody can pay less by changing what the page sends.
export interface BuyablePlan {
  id: number;
  name: string;
  price: number;
  months: number;
}

export type BuyableOutcome = { ok: true; plan: BuyablePlan } | { ok: false; status: number; message: string };

// The All Access plan with this name that can be bought now: switched on, and with a price. Its price and months are the ones in the database.
export async function findBuyablePlan(planName: string): Promise<BuyableOutcome> {
  const [plans] = await pool.query<(RowDataPacket & { id: number; name: string; price: number; months: number; kind: string })[]>(
    "SELECT id, name, price, duration_months AS months, kind FROM plans WHERE name = ? AND status = 'active' AND price > 0 LIMIT 1",
    [planName],
  );
  const plan = plans[0];
  if (!plan) return { ok: false, status: 404, message: "This plan is not available." };
  if (plan.kind !== "all_access") {
    return { ok: false, status: 400, message: "This plan unlocks one test. Open the Test Series page and unlock the test you want." };
  }
  return { ok: true, plan: { id: plan.id, name: plan.name, price: plan.price, months: plan.months } };
}

// Writes the plan and its purchase record, on the connection of the caller (so they can be in one transaction with something else)
export async function applyPlanPurchase(
  connection: PoolConnection,
  studentId: number,
  planId: number,
  months: number,
  paid: number,
  sourceTestId: number | null = null,
  paymentOrderId: number | null = null,
): Promise<{ renewed: boolean }> {
  // Buying the plan the student has, while it still runs, makes it longer ("renewed"); any other plan starts now
  const [before] = await connection.query<(RowDataPacket & { same: number })[]>(
    "SELECT (plan_id = ? AND plan_expires_at > NOW()) AS same FROM students WHERE id = ? LIMIT 1",
    [planId, studentId],
  );
  const renewed = Number(before[0]?.same) === 1;
  // plan_expires_at is set before plan_id on purpose: MySQL reads plan_id as it was before this update
  await connection.query(
    `UPDATE students
        SET plan_expires_at = DATE_ADD(IF(plan_id = ? AND plan_expires_at > NOW(), plan_expires_at, NOW()), INTERVAL ? MONTH),
            plan_id = ?,
            plan_source_test_id = ?
      WHERE id = ?`,
    [planId, months, planId, sourceTestId, studentId],
  );
  await connection.query(
    "INSERT INTO plan_purchases (student_id, plan_id, payment_order_id, source_test_id, months, amount) VALUES (?, ?, ?, ?, ?, ?)",
    [studentId, planId, paymentOrderId, sourceTestId, months, paid],
  );
  return { renewed };
}

export async function activatePlan(studentId: number, planName: string, rawTestId?: unknown): Promise<PurchaseOutcome> {
  const found = await findBuyablePlan(planName);
  if (!found.ok) return found;
  const sourceTestId = await resolveSourceTestId(rawTestId);
  // The plan change and the purchase record go in together: a failure between them must not give a plan with no record (or the reverse)
  const connection = await pool.getConnection();
  let renewed = false;
  try {
    await connection.beginTransaction();
    ({ renewed } = await applyPlanPurchase(connection, studentId, found.plan.id, found.plan.months, found.plan.price, sourceTestId));
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  const current = await getStudentPlan(studentId);
  if (!current) return { ok: false, status: 500, message: "Something went wrong" };
  // (the demo purchase: no money, so no receipt, but the student is told that the plan has started)
  sendPlanActivatedEmail(studentId, renewed ? "extended" : "started").catch((error: unknown) => {
    console.error("Plan activated email failed:", error instanceof Error ? error.message : error);
  });
  return { ok: true, plan: current };
}

// ---- What the student can buy ---------------------------------------------------------------------

export interface PlanOffer {
  id: number;
  name: string;
  price: number;
  kind: "all_access" | "single_test";
  // 0 for a single-test plan
  durationMonths: number;
  features: string[];
}

// The active plans that cost money: the single-test plan first, then the All Access plans from the shortest to the longest.
export async function listPlanOffers(): Promise<PlanOffer[]> {
  const [rows] = await pool.query<(RowDataPacket & { id: number; name: string; price: number; durationMonths: number; kind: PlanOffer["kind"] })[]>(
    `SELECT id, name, price, duration_months AS durationMonths, kind FROM plans
      WHERE status = 'active' AND price > 0 ORDER BY kind = 'single_test' DESC, duration_months ASC, price ASC, id ASC`,
  );
  if (rows.length === 0) return [];
  const [features] = await pool.query<(RowDataPacket & { planId: number; feature: string })[]>(
    "SELECT plan_id AS planId, feature FROM plan_features WHERE plan_id IN (?) ORDER BY plan_id, position",
    [rows.map((row) => row.id)],
  );
  return rows.map((row) => ({ ...row, features: features.filter((f) => f.planId === row.id).map((f) => f.feature) }));
}

// ---- Unlocking one test ---------------------------------------------------------------------------

// The single-test plan the student pays for to unlock one test: its price is what one test costs. null when there is none.
export async function getSingleTestPlan(): Promise<{ id: number; price: number } | null> {
  const [rows] = await pool.query<(RowDataPacket & { id: number; price: number })[]>(
    "SELECT id, price FROM plans WHERE kind = 'single_test' AND status = 'active' AND price > 0 ORDER BY id ASC LIMIT 1",
  );
  return rows[0] ?? null;
}

export async function listUnlockedTestIds(studentId: number): Promise<number[]> {
  const [rows] = await pool.query<(RowDataPacket & { testId: number })[]>("SELECT test_id AS testId FROM test_unlocks WHERE student_id = ?", [studentId]);
  return rows.map((row) => row.testId);
}

export async function isTestUnlocked(studentId: number, testId: number): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>("SELECT 1 FROM test_unlocks WHERE student_id = ? AND test_id = ? LIMIT 1", [studentId, testId]);
  return rows.length > 0;
}

export type UnlockOutcome = { ok: true; price: number; alreadyUnlocked: boolean } | { ok: false; status: number; message: string };

export type UnlockCheck =
  | { ok: true; alreadyUnlocked: true }
  | { ok: true; alreadyUnlocked: false; plan: { id: number; price: number }; testTitle: string }
  | { ok: false; status: number; message: string };

// Can this student buy this test now? The price is the price of the single-test plan (never what the browser says).
export async function checkUnlockable(studentId: number, testId: number): Promise<UnlockCheck> {
  const [tests] = await pool.query<(RowDataPacket & { status: string; kind: string; title: string })[]>("SELECT status, kind, title FROM tests WHERE id = ? LIMIT 1", [testId]);
  const test = tests[0];
  if (!test || test.status === "draft") return { ok: false, status: 404, message: "Test not found" };
  if (!needsPaidPlan(test.kind)) return { ok: false, status: 409, message: "This test is free. No payment is needed." };
  if (await hasPaidPlan(studentId)) return { ok: false, status: 409, message: "Your PRO plan already includes this test." };
  if (await isTestUnlocked(studentId, testId)) return { ok: true, alreadyUnlocked: true };

  const plan = await getSingleTestPlan();
  if (!plan) return { ok: false, status: 409, message: "Unlocking one test is not available right now. Please choose a PRO plan." };
  return { ok: true, alreadyUnlocked: false, plan, testTitle: test.title };
}

// Writes the unlock and its purchase record on the connection of the caller. If the test was unlocked already (two taps, or
// two payments) the record of the payment is still kept: the money was taken.
export async function applyTestUnlock(
  connection: PoolConnection,
  studentId: number,
  testId: number,
  planId: number | null,
  paid: number,
  paymentOrderId: number | null = null,
): Promise<void> {
  await connection.query("INSERT IGNORE INTO test_unlocks (student_id, test_id, amount) VALUES (?, ?, ?)", [studentId, testId, paid]);
  // months 0 = not a time-based plan. The Analytics screen counts the revenue from this table.
  await connection.query("INSERT INTO plan_purchases (student_id, plan_id, payment_order_id, source_test_id, months, amount) VALUES (?, ?, ?, ?, 0, ?)", [
    studentId,
    planId,
    paymentOrderId,
    testId,
    paid,
  ]);
}

// Unlocks one test for the student. Payment is in demo mode (no money is taken), like the other plans.
// Safe to call twice: the second call does not charge again.
export async function unlockTest(studentId: number, testId: number): Promise<UnlockOutcome> {
  const check = await checkUnlockable(studentId, testId);
  if (!check.ok) return check;
  if (check.alreadyUnlocked) return { ok: true, price: 0, alreadyUnlocked: true };
  const plan = check.plan;

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("INSERT INTO test_unlocks (student_id, test_id, amount) VALUES (?, ?, ?)", [studentId, testId, plan.price]);
    // months 0 = not a time-based plan. The Analytics screen counts the revenue from this table.
    await connection.query("INSERT INTO plan_purchases (student_id, plan_id, source_test_id, months, amount) VALUES (?, ?, ?, 0, ?)", [
      studentId,
      plan.id,
      testId,
      plan.price,
    ]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    // 1062: two taps at once unlocked it already, which is fine
    if (typeof error === "object" && error !== null && "errno" in error && error.errno === 1062) return { ok: true, price: 0, alreadyUnlocked: true };
    throw error;
  } finally {
    connection.release();
  }
  sendTestUnlockedEmail(studentId, testId).catch((error: unknown) => {
    console.error("Test unlocked email failed:", error instanceof Error ? error.message : error);
  });
  return { ok: true, price: plan.price, alreadyUnlocked: false };
}
