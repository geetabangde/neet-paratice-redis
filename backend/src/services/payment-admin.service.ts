import type { RowDataPacket } from "mysql2/promise";
import { pool } from "../config/db";

export type AdminPaymentMethod = "upi" | "card" | "netbanking" | "wallet" | "payu" | "demo";
export type AdminPaymentStatus = "success" | "pending" | "failed";

export interface AdminPayment {
  id: string;
  studentId: number;
  studentName: string;
  studentEmail: string;
  planId: number | null;
  planName: string;
  testId: number | null;
  testTitle: string | null;
  amount: number;
  method: AdminPaymentMethod;
  // YYYY-MM-DD
  paidAt: string;
  status: AdminPaymentStatus;
  gatewayRef: string;
  gatewayMessage: string;
}

interface OrderJoinedRow extends RowDataPacket {
  id: number;
  txnid: string;
  studentId: number;
  studentName: string | null;
  studentEmail: string | null;
  kind: "plan" | "test";
  planId: number | null;
  planName: string | null;
  testId: number | null;
  testTitle: string | null;
  amount: number;
  status: "created" | "success" | "failed";
  paymentMethod: string;
  gatewayId: string | null;
  gatewayMessage: string;
  paidAt: string;
  sortTs: number;
}

interface StandalonePurchaseRow extends RowDataPacket {
  id: number;
  studentId: number;
  studentName: string | null;
  studentEmail: string | null;
  planId: number | null;
  planName: string | null;
  testId: number | null;
  testTitle: string | null;
  months: number;
  amount: number;
  paidAt: string;
  sortTs: number;
}

const VALID_METHODS = new Set<AdminPaymentMethod>(["upi", "card", "netbanking", "wallet", "payu", "demo"]);
const normalizeMethod = (raw: string): AdminPaymentMethod =>
  VALID_METHODS.has(raw as AdminPaymentMethod) ? (raw as AdminPaymentMethod) : "payu";

// Lists real PayU orders (pending/success/failed) plus standalone purchases in plan_purchases (e.g. demo checkouts),
// newest first, capped at 2000 rows for the admin table. The totals are counted separately, over everything (getPaymentTotals).
const MAX_PAYMENTS = 2000;

export interface PaymentTotals {
  // Whole rupees
  collected: number;
  pending: number;
  // How many payments failed, and how many transactions there are in all
  failed: number;
  transactions: number;
}

export async function getPaymentTotals(): Promise<PaymentTotals> {
  const [rows] = await pool.query<(RowDataPacket & Record<keyof PaymentTotals, number | string>)[]>(
    `SELECT o.success + p.amount AS collected, o.pending, o.failed, o.orders + p.purchases AS transactions
       FROM (SELECT COALESCE(SUM(IF(status = 'success', amount, 0)), 0) AS success, COALESCE(SUM(IF(status = 'created', amount, 0)), 0) AS pending,
                    COALESCE(SUM(status = 'failed'), 0) AS failed, COUNT(*) AS orders FROM payment_orders) o,
            (SELECT COALESCE(SUM(amount), 0) AS amount, COUNT(*) AS purchases FROM plan_purchases WHERE payment_order_id IS NULL) p`,
  );
  const row = rows[0];
  return { collected: Number(row.collected), pending: Number(row.pending), failed: Number(row.failed), transactions: Number(row.transactions) };
}

export async function listAdminPayments(): Promise<AdminPayment[]> {
  const [orderRows, standaloneRows] = await Promise.all([
    pool.query<OrderJoinedRow[]>(
      `SELECT po.id, po.txnid, po.student_id AS studentId,
              s.name AS studentName, s.email AS studentEmail,
              po.kind, po.plan_id AS planId, p.name AS planName,
              po.test_id AS testId, t.title AS testTitle,
              po.amount, po.status, po.payment_method AS paymentMethod,
              po.gateway_id AS gatewayId, po.gateway_message AS gatewayMessage,
              DATE_FORMAT(COALESCE(po.paid_at, po.created_at), '%Y-%m-%d') AS paidAt,
              UNIX_TIMESTAMP(COALESCE(po.paid_at, po.created_at)) AS sortTs
         FROM payment_orders po
         LEFT JOIN students s ON s.id = po.student_id
         LEFT JOIN plans p ON p.id = po.plan_id
         LEFT JOIN tests t ON t.id = po.test_id
        ORDER BY COALESCE(po.paid_at, po.created_at) DESC, po.id DESC
        LIMIT ?`,
      [MAX_PAYMENTS],
    ),
    pool.query<StandalonePurchaseRow[]>(
      `SELECT pp.id, pp.student_id AS studentId,
              s.name AS studentName, s.email AS studentEmail,
              pp.plan_id AS planId, p.name AS planName,
              pp.source_test_id AS testId, t.title AS testTitle,
              pp.months, pp.amount,
              DATE_FORMAT(pp.created_at, '%Y-%m-%d') AS paidAt,
              UNIX_TIMESTAMP(pp.created_at) AS sortTs
         FROM plan_purchases pp
         LEFT JOIN students s ON s.id = pp.student_id
         LEFT JOIN plans p ON p.id = pp.plan_id
         LEFT JOIN tests t ON t.id = pp.source_test_id
        WHERE pp.payment_order_id IS NULL
        ORDER BY pp.created_at DESC, pp.id DESC
        LIMIT ?`,
      [MAX_PAYMENTS],
    ),
  ]);

  const combined: (AdminPayment & { _sortTs: number; _sortOrder: number })[] = [];

  for (const row of orderRows[0]) {
    combined.push({
      id: row.txnid,
      studentId: row.studentId,
      studentName: row.studentName ?? "Deleted student",
      studentEmail: row.studentEmail ?? "",
      planId: row.planId,
      planName: row.planName ?? (row.kind === "test" ? "Single Test" : "Deleted plan"),
      testId: row.testId,
      testTitle: row.testTitle ?? null,
      amount: Number(row.amount),
      method: normalizeMethod(row.paymentMethod),
      paidAt: row.paidAt,
      status: row.status === "created" ? "pending" : row.status,
      gatewayRef: row.gatewayId || row.txnid,
      gatewayMessage: row.gatewayMessage || "",
      _sortTs: Number(row.sortTs),
      _sortOrder: row.id,
    });
  }

  for (const row of standaloneRows[0]) {
    combined.push({
      id: `DEMO-${String(row.id).padStart(4, "0")}`,
      studentId: row.studentId,
      studentName: row.studentName ?? "Deleted student",
      studentEmail: row.studentEmail ?? "",
      planId: row.planId,
      planName: row.planName ?? (row.months === 0 ? "Single Test" : "Deleted plan"),
      testId: row.testId,
      testTitle: row.testTitle ?? null,
      amount: Number(row.amount),
      method: "demo",
      paidAt: row.paidAt,
      status: "success",
      gatewayRef: "Demo checkout",
      gatewayMessage: "",
      _sortTs: Number(row.sortTs),
      _sortOrder: row.id,
    });
  }

  combined.sort((a, b) => b._sortTs - a._sortTs || b._sortOrder - a._sortOrder || b.id.localeCompare(a.id));
  return combined.slice(0, MAX_PAYMENTS).map((row) => ({
    id: row.id,
    studentId: row.studentId,
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    planId: row.planId,
    planName: row.planName,
    testId: row.testId,
    testTitle: row.testTitle,
    amount: row.amount,
    method: row.method,
    paidAt: row.paidAt,
    status: row.status,
    gatewayRef: row.gatewayRef,
    gatewayMessage: row.gatewayMessage,
  }));
}
