import type { Request, Response } from "express";
import { listAdminPayments } from "../services/payment-admin.service";

// GET /api/admin/payments -> every payment order and plan purchase, newest first
export async function listPaymentsHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ success: true, message: "Payments", data: { payments: await listAdminPayments() } });
  } catch (error) {
    console.error("List payments failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
