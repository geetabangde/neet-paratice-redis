import crypto from "node:crypto";
import type { ResultSetHeader, RowDataPacket } from "mysql2";
import { pool } from "../config/db";
import {
  applyPlanPurchase,
  applyTestUnlock,
  checkUnlockable,
  findBuyablePlan,
  getStudentPlan,
  paymentMode,
  resolveSourceTestId,
  type CurrentPlan,
} from "./student-plan.service";
import { sendPaymentProblemEmail, sendPaymentReceiptEmail, sendPlanActivatedEmail, sendTestUnlockedEmail } from "./student-email.service";
import { findStudentById } from "./student.service";

// Payment through PayU (https://payu.in), "hosted checkout": the student leaves for PayU's own page, pays there, and PayU sends
// the browser back. This site never sees a card or a bank login.
//
// How it is kept honest:
//  1. The price comes from the database (the plan, or the single-test plan), and the order is saved BEFORE the student leaves.
//  2. The request to PayU is signed with the secret salt (hash), so nobody can change what is asked for.
//  3. What PayU sends back is NOT believed. Its hash is checked (that filters out junk), and then this server asks PayU itself
//     ("verify_payment", signed with the salt) what happened to that transaction. Only that answer decides.
//  4. The amount PayU says was paid must be the amount of the order.
//  5. An order is finished once, in one database transaction together with giving the plan (or the test), however many times
//     the return page, the webhook and the status page come back with the same news.
//
// Set in .env: PAYMENT_MODE=payu, PAYU_KEY, PAYU_SALT, PAYU_ENV (test or live), and API_PUBLIC_URL (the address of THIS backend on the internet).

export interface PayuSettings {
  key: string;
  salt: string;
  live: boolean;
  paymentUrl: string;
  verifyUrl: string;
}

export function payuSettings(): PayuSettings | null {
  const key = process.env.PAYU_KEY?.trim();
  const salt = process.env.PAYU_SALT?.trim();
  if (!key || !salt) return null;
  const live = process.env.PAYU_ENV?.trim().toLowerCase() === "live";
  return {
    key,
    salt,
    live,
    // The two overrides exist only so the tests can talk to a pretend PayU
    paymentUrl: process.env.PAYU_PAYMENT_URL?.trim() || (live ? "https://secure.payu.in/_payment" : "https://test.payu.in/_payment"),
    verifyUrl: process.env.PAYU_VERIFY_URL?.trim() || (live ? "https://info.payu.in/merchant/postservice.php?form=2" : "https://test.payu.in/merchant/postservice.php?form=2"),
  };
}

const sha512 = (text: string) => crypto.createHash("sha512").update(text).digest("hex");

// The address of this backend as PayU can reach it
function apiBase(): string {
  return (process.env.API_PUBLIC_URL?.trim() || `http://localhost:${process.env.PORT || 5000}`).replace(/\/+$/, "");
}

function frontendBase(): string {
  return (process.env.FRONTEND_ORIGIN?.trim() || "http://localhost:3000").replace(/\/+$/, "");
}

// The page the student lands on after paying (it asks this backend what happened)
export function resultPageUrl(txnid: string | null, problem?: string): string {
  const query = txnid ? `txn=${encodeURIComponent(txnid)}` : `error=${problem ?? "invalid"}`;
  return `${frontendBase()}/dashboard/payment/result?${query}`;
}

// ---- the signatures (PayU's formulas)

// The hash of the request that sends the student to PayU: key|txnid|amount|productinfo|firstname|email|udf1..udf5||||||SALT
export function requestHash(fields: Record<"key" | "txnid" | "amount" | "productinfo" | "firstname" | "email", string>, salt: string): string {
  return sha512([fields.key, fields.txnid, fields.amount, fields.productinfo, fields.firstname, fields.email, "", "", "", "", "", "", "", "", "", "", salt].join("|"));
}

const field = (data: Record<string, unknown>, name: string): string => (typeof data[name] === "string" ? (data[name] as string) : "");

// The hash PayU puts on its answer, reversed: [additionalCharges|]SALT|status||||||udf5..udf1|email|firstname|productinfo|amount|txnid|key
function responseHashMatches(data: Record<string, unknown>, settings: PayuSettings): boolean {
  const parts = [
    settings.salt,
    field(data, "status"),
    "",
    "",
    "",
    "",
    "",
    field(data, "udf5"),
    field(data, "udf4"),
    field(data, "udf3"),
    field(data, "udf2"),
    field(data, "udf1"),
    field(data, "email"),
    field(data, "firstname"),
    field(data, "productinfo"),
    field(data, "amount"),
    field(data, "txnid"),
    field(data, "key") || settings.key,
  ];
  const extra = field(data, "additionalCharges");
  const expected = sha512((extra ? `${extra}|` : "") + parts.join("|"));
  const given = field(data, "hash").toLowerCase();
  return given.length === expected.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

// ---- orders

interface OrderRow extends RowDataPacket {
  id: number;
  txnid: string;
  studentId: number;
  kind: "plan" | "test";
  planId: number | null;
  testId: number | null;
  amount: number;
  status: "created" | "success" | "failed";
  gatewayMessage: string;
}

const ORDER_COLUMNS = "id, txnid, student_id AS studentId, kind, plan_id AS planId, test_id AS testId, amount, status, gateway_message AS gatewayMessage";

async function findOrder(txnid: string): Promise<OrderRow | null> {
  const [rows] = await pool.query<OrderRow[]>(`SELECT ${ORDER_COLUMNS} FROM payment_orders WHERE txnid = ? LIMIT 1`, [txnid]);
  return rows[0] ?? null;
}

// PayU asks for plain words: letters, digits and spaces
const plainWords = (text: string, max: number, fallback: string): string => text.replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || fallback;

export interface PaymentForm {
  // Where the browser sends the form (PayU's payment page)
  action: string;
  // The fields of that form, signed with the hash
  fields: Record<string, string>;
}

export type StartOutcome = { ok: true; payment: PaymentForm } | { ok: false; status: number; message: string };

async function startPayment(
  settings: PayuSettings,
  studentId: number,
  order: { kind: "plan" | "test"; planId: number | null; testId: number | null; amount: number; title: string },
): Promise<StartOutcome> {
  const student = await findStudentById(studentId);
  if (!student) return { ok: false, status: 401, message: "Invalid or expired token" };

  // 20 characters; PayU allows 25
  const txnid = `HN${Date.now().toString(36)}${crypto.randomBytes(5).toString("hex")}`.toUpperCase();
  await pool.query("INSERT INTO payment_orders (txnid, student_id, kind, plan_id, test_id, amount) VALUES (?, ?, ?, ?, ?, ?)", [
    txnid,
    studentId,
    order.kind,
    order.planId,
    order.testId,
    order.amount,
  ]);

  const fields = {
    key: settings.key,
    txnid,
    // PayU wants the amount with two decimals
    amount: order.amount.toFixed(2),
    productinfo: plainWords(order.title, 100, "HN QBank"),
    firstname: plainWords(student.name, 60, "Student"),
    email: student.email,
    phone: student.mobile,
    // PayU sends the browser back here (it asks for both addresses; one place handles success and failure)
    surl: `${apiBase()}/api/payments/payu/return`,
    furl: `${apiBase()}/api/payments/payu/return`,
  };
  return { ok: true, payment: { action: settings.paymentUrl, fields: { ...fields, hash: requestHash(fields, settings.salt) } } };
}

// The student wants to buy an All Access plan: make the order, with the price saved in the database
export async function startPlanPayment(studentId: number, planName: string, rawTestId?: unknown): Promise<StartOutcome> {
  const settings = payuSettings();
  if (!settings) return { ok: false, status: 503, message: "Online payment is not set up yet." };
  const found = await findBuyablePlan(planName);
  if (!found.ok) return found;
  const sourceTestId = await resolveSourceTestId(rawTestId);
  return startPayment(settings, studentId, { kind: "plan", planId: found.plan.id, testId: sourceTestId, amount: found.plan.price, title: found.plan.name });
}

// The student wants to unlock one test: make the order, with the price of the single-test plan
export async function startTestPayment(studentId: number, testId: number): Promise<StartOutcome | { ok: true; alreadyUnlocked: true }> {
  const settings = payuSettings();
  if (!settings) return { ok: false, status: 503, message: "Online payment is not set up yet." };
  const check = await checkUnlockable(studentId, testId);
  if (!check.ok) return check;
  if (check.alreadyUnlocked) return { ok: true, alreadyUnlocked: true };
  return startPayment(settings, studentId, { kind: "test", planId: check.plan.id, testId, amount: check.plan.price, title: check.testTitle });
}

// ---- asking PayU what happened ("verify_payment")

type PayuVerdict = { state: "success" | "failure" | "pending"; payuId: string; amount: number | null; message: string; method: string };

function normalizePayuMethod(raw: unknown): string {
  const code = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (code === "UPI") return "upi";
  if (code === "CC" || code === "DC" || code === "EMI") return "card";
  if (code === "NB") return "netbanking";
  if (code === "CASH" || code === "WALLET" || code === "LAZYPAY" || code === "BNPL") return "wallet";
  return "payu";
}

// null = PayU could not be asked (no answer, or an answer that makes no sense)
async function askPayu(txnid: string, settings: PayuSettings): Promise<PayuVerdict | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(settings.verifyUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ key: settings.key, command: "verify_payment", var1: txnid, hash: sha512(`${settings.key}|verify_payment|${txnid}|${settings.salt}`) }),
      signal: controller.signal,
    });
    const reply = (await response.json().catch(() => null)) as { transaction_details?: Record<string, Record<string, unknown>> } | null;
    if (!response.ok || !reply || typeof reply !== "object") return null;
    const detail = reply.transaction_details?.[txnid];
    // PayU has no such payment (the student left before paying): nothing is decided yet
    if (!detail || typeof detail.status !== "string" || /not found/i.test(detail.status)) return { state: "pending", payuId: "", amount: null, message: "", method: "payu" };
    const status = detail.status.toLowerCase();
    const amount = Number.parseFloat(String(detail.amt ?? detail.transaction_amount ?? ""));
    return {
      state: status === "success" ? "success" : status === "failure" || status === "failed" ? "failure" : "pending",
      payuId: String(detail.mihpayid ?? "").slice(0, 40),
      amount: Number.isFinite(amount) ? amount : null,
      message: String(detail.error_Message ?? detail.field9 ?? "").slice(0, 200),
      method: normalizePayuMethod(detail.mode ?? detail.payment_source),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export type OrderResult = "success" | "failed" | "pending";

// The emails about a payment that has not worked out. They never make the caller wait, and a failure only goes to the log.
function mailAboutPayment(orderId: number, state: "failed" | "pending"): void {
  sendPaymentProblemEmail(orderId, state).catch((error: unknown) => {
    console.error(`Payment ${state} email failed:`, error instanceof Error ? error.message : error);
  });
}

// Writes the end of a paid order: the order, and the plan (or the test), in one transaction. Only the first caller gets to do it.
// Gives back "applied" to that first caller when the plan (or the test) was given, "not-applied" when the money was taken but there
// was nothing to give (flagged for support), and "already" to every later caller. renewed: the plan the student already had was made longer.
async function completeOrder(order: OrderRow, payuId: string, method: string): Promise<{ status: "applied" | "not-applied" | "already"; renewed: boolean }> {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [claimed] = await connection.query<ResultSetHeader>(
      "UPDATE payment_orders SET status = 'success', payment_method = ?, gateway_id = ?, gateway_message = '', paid_at = NOW() WHERE id = ? AND status <> 'success'",
      [method, payuId, order.id],
    );
    if (claimed.affectedRows !== 1) {
      await connection.rollback();
      return { status: "already", renewed: false };
    }
    let applied = true;
    let renewed = false;
    if (order.kind === "plan") {
      const [plans] = await connection.query<(RowDataPacket & { months: number })[]>("SELECT duration_months AS months FROM plans WHERE id = ? LIMIT 1", [order.planId]);
      if (plans[0] && order.planId !== null) {
        ({ renewed } = await applyPlanPurchase(connection, order.studentId, order.planId, plans[0].months, order.amount, order.testId, order.id));
      } else {
        // The plan was deleted between the order and the payment. The money was taken, so it is recorded and flagged.
        console.error(`PAID BUT NOT APPLIED: order ${order.txnid} (student ${order.studentId}): the plan no longer exists.`);
        await connection.query("UPDATE payment_orders SET gateway_message = ? WHERE id = ?", ["Paid, but the plan no longer exists. Contact support.", order.id]);
        applied = false;
      }
    } else if (order.testId !== null) {
      await applyTestUnlock(connection, order.studentId, order.testId, order.planId, order.amount, order.id);
    } else {
      console.error(`PAID BUT NOT APPLIED: order ${order.txnid} (student ${order.studentId}): the test no longer exists.`);
      await connection.query("UPDATE payment_orders SET gateway_message = ? WHERE id = ?", ["Paid, but the test no longer exists. Contact support.", order.id]);
      applied = false;
    }
    await connection.commit();
    return { status: applied ? "applied" : "not-applied", renewed };
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

// Asks PayU what became of this order and finishes it when PayU says it was paid
async function settleOrder(order: OrderRow, settings: PayuSettings): Promise<OrderResult> {
  if (order.status === "success") return "success";
  const verdict = await askPayu(order.txnid, settings);
  if (verdict === null) {
    console.error(`PayU could not be asked about ${order.txnid}; the order stays open.`);
    return "pending";
  }
  if (verdict.state === "pending") {
    // PayU knows this payment and holds it as pending (a bank or UPI delay): the student is told once. When PayU has no record of it
    // (payuId is empty) the student simply left the PayU page: nothing has failed, so there is nothing to say.
    if (verdict.payuId) {
      const [claimed] = await pool.query<ResultSetHeader>("UPDATE payment_orders SET pending_notified_at = NOW() WHERE id = ? AND status = 'created' AND pending_notified_at IS NULL", [order.id]);
      if (claimed.affectedRows === 1) mailAboutPayment(order.id, "pending");
    }
    return "pending";
  }

  if (verdict.state === "failure") {
    // The first time the order turns to "failed" the student is told (the return page, the webhook and the status page can all report it)
    const [first] = await pool.query<ResultSetHeader>(
      "UPDATE payment_orders SET status = 'failed', payment_method = ?, gateway_id = ?, gateway_message = ? WHERE id = ? AND status = 'created'",
      [verdict.method, verdict.payuId || null, verdict.message || "The payment did not go through.", order.id],
    );
    if (first.affectedRows === 1) {
      mailAboutPayment(order.id, "failed");
    } else {
      await pool.query(
        "UPDATE payment_orders SET status = 'failed', payment_method = ?, gateway_id = ?, gateway_message = ? WHERE id = ? AND status <> 'success'",
        [verdict.method, verdict.payuId || null, verdict.message || "The payment did not go through.", order.id],
      );
    }
    return "failed";
  }

  // PayU says it was paid: the amount must be the amount of the order
  if (verdict.amount === null || Math.abs(verdict.amount - order.amount) > 0.005) {
    console.error(`PAYMENT AMOUNT MISMATCH: order ${order.txnid} asked ${order.amount}, PayU says ${verdict.amount}. The plan was not given.`);
    await pool.query(
      "UPDATE payment_orders SET status = 'failed', payment_method = ?, gateway_id = ?, gateway_message = ? WHERE id = ? AND status <> 'success'",
      [verdict.method, verdict.payuId || null, "The amount paid did not match the order. Contact support.", order.id],
    );
    return "failed";
  }
  // The receipt goes to the student only from the one call that finished the order (the return page, the webhook and the status page
  // can all report the same payment), and never waits for the mail server. A failure only goes to the log.
  const done = await completeOrder(order, verdict.payuId, verdict.method);
  if (done.status === "applied") {
    // The receipt first, then (for a plan) "your plan is active" or (for a single test) "your test is unlocked". Sent off to the side.
    void (async () => {
      try {
        await sendPaymentReceiptEmail(order.id);
      } catch (error) {
        console.error("Payment receipt email failed:", error instanceof Error ? error.message : error);
      }
      if (order.kind === "plan") {
        try {
          await sendPlanActivatedEmail(order.studentId, done.renewed ? "extended" : "started");
        } catch (error) {
          console.error("Plan activated email failed:", error instanceof Error ? error.message : error);
        }
      } else if (order.testId !== null) {
        try {
          await sendTestUnlockedEmail(order.studentId, order.testId);
        } catch (error) {
          console.error("Test unlocked email failed:", error instanceof Error ? error.message : error);
        }
      }
    })();
  }
  return "success";
}

export type CallbackOutcome = { txnid: string | null; result: OrderResult | "invalid" };

// PayU sent something to the return address or the webhook. Its hash must be right (that filters out junk), and then PayU itself is asked.
export async function handlePayuCallback(data: Record<string, unknown>): Promise<CallbackOutcome> {
  const settings = payuSettings();
  const txnid = field(data, "txnid");
  if (!settings || !/^[A-Za-z0-9]{1,40}$/.test(txnid)) return { txnid: null, result: "invalid" };
  if (!responseHashMatches(data, settings)) {
    console.warn(`PayU callback for ${txnid} has a wrong hash and was ignored.`);
    return { txnid: null, result: "invalid" };
  }
  const order = await findOrder(txnid);
  if (!order) return { txnid: null, result: "invalid" };
  return { txnid, result: await settleOrder(order, settings) };
}

// ---- what the student's page asks

export interface PaymentView {
  txnid: string;
  status: "created" | "success" | "failed";
  kind: "plan" | "test";
  amount: number;
  // The name of the plan, or the title of the test
  title: string;
  message: string;
  // The student's plan now (for a plan that was paid for)
  plan: CurrentPlan | null;
}

// PayU is asked again at most this often per order, however often the page asks
const lastAsked = new Map<string, number>();
const ASK_EVERY_MS = 3000;

// One order of this student. While it is still open, PayU is asked what happened (the student may have come back
// before the return address was called, or the call may have been lost), so a paid order is never left waiting.
export async function getPaymentForStudent(studentId: number, txnid: string): Promise<PaymentView | null> {
  if (!/^[A-Za-z0-9]{1,40}$/.test(txnid)) return null;
  let order = await findOrder(txnid);
  if (!order || order.studentId !== studentId) return null;

  const settings = payuSettings();
  if (order.status !== "success" && settings) {
    const now = Date.now();
    if (now - (lastAsked.get(txnid) ?? 0) >= ASK_EVERY_MS) {
      lastAsked.set(txnid, now);
      await settleOrder(order, settings);
      order = (await findOrder(txnid)) ?? order;
    }
  }
  const [titles] = await pool.query<(RowDataPacket & { title: string | null })[]>(
    order.kind === "plan" ? "SELECT name AS title FROM plans WHERE id = ? LIMIT 1" : "SELECT title FROM tests WHERE id = ? LIMIT 1",
    [order.kind === "plan" ? order.planId : order.testId],
  );
  return {
    txnid: order.txnid,
    status: order.status,
    kind: order.kind,
    amount: order.amount,
    title: titles[0]?.title ?? (order.kind === "plan" ? "Your plan" : "Your test"),
    message: order.gatewayMessage,
    plan: order.kind === "plan" && order.status === "success" ? await getStudentPlan(studentId) : null,
  };
}

// Printed once at startup, so a missing setting (or a forgotten test mode) is seen at once
export function logPaymentMode(): void {
  const mode = paymentMode();
  if (mode === "demo") {
    console.warn("PAYMENT_MODE=demo: no money is taken and plans are given at once. Do not use this for real students.");
  } else if (mode === "payu") {
    const settings = payuSettings();
    if (!settings) {
      console.warn("PAYMENT_MODE=payu, but PAYU_KEY or PAYU_SALT is missing: payments will fail until both are set.");
      return;
    }
    console.log(`PAYMENT_MODE=payu: payments go through PayU (${settings.live ? "LIVE: real money" : "TEST mode: no real money"}).`);
    if (!process.env.API_PUBLIC_URL?.trim()) {
      console.warn("API_PUBLIC_URL is empty: PayU is told to send students back to this computer (localhost). Set it to the address of this backend on the internet.");
    }
  } else {
    console.warn("PAYMENT_MODE is empty: payment is switched off. Set PAYMENT_MODE=payu (and the PAYU_ settings).");
  }
}
