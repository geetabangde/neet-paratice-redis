import { apiRequest, type ApiResult } from "@/lib/api";
import type { Payment, PaymentMethod, PaymentStatus } from "@/types";

interface ApiPaymentRow {
  id: string;
  studentId: number;
  studentName: string;
  studentEmail: string;
  planId: number | null;
  planName: string;
  testId: number | null;
  testTitle: string | null;
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  status: PaymentStatus;
  gatewayRef: string;
  gatewayMessage: string;
}

function toPayment(row: ApiPaymentRow): Payment {
  return {
    id: row.id,
    studentId: String(row.studentId),
    studentName: row.studentName,
    studentEmail: row.studentEmail,
    planId: row.planId === null ? "" : String(row.planId),
    planName: row.planName,
    testId: row.testId === null ? null : String(row.testId),
    testTitle: row.testTitle,
    amount: row.amount,
    method: row.method,
    paidAt: row.paidAt,
    status: row.status,
    gatewayRef: row.gatewayRef,
    gatewayMessage: row.gatewayMessage,
  };
}

export interface PaymentTotals {
  collected: number;
  pending: number;
  failed: number;
  transactions: number;
}

export const NO_PAYMENTS: PaymentTotals = { collected: 0, pending: 0, failed: 0, transactions: 0 };

// The latest PayU payment orders and recorded plan purchases (newest first), with the totals the server counts over all of them.
export async function fetchPayments(): Promise<ApiResult<{ payments: Payment[]; totals: PaymentTotals }>> {
  const result = await apiRequest<{ payments: ApiPaymentRow[]; totals: PaymentTotals }>("/api/admin/payments");
  return result.ok ? { ok: true, data: { payments: result.data.payments.map(toPayment), totals: result.data.totals } } : result;
}
