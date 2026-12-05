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

// Every PayU payment order and recorded plan purchase, newest first.
export async function fetchPayments(): Promise<ApiResult<Payment[]>> {
  const result = await apiRequest<{ payments: ApiPaymentRow[] }>("/api/admin/payments");
  return result.ok ? { ok: true, data: result.data.payments.map(toPayment) } : result;
}
