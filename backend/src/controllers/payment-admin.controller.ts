import type { Request, Response } from "express";
import { getPaymentTotals, listAdminPayments } from "../services/payment-admin.service";

// GET /api/admin/payments -> payment orders and plan purchases (newest first, the latest 2000), and the totals over all of them
export async function listPaymentsHandler(_req: Request, res: Response): Promise<void> {
  try {
    const [payments, totals] = await Promise.all([listAdminPayments(), getPaymentTotals()]);
    res.json({ success: true, message: "Payments", data: { payments, totals } });
  } catch (error) {
    console.error("List payments failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
