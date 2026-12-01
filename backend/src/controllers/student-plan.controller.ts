import type { Request, Response } from "express";
import { activatePlan, getStudentPlan, isDemoPayment, listPlanOffers, unlockTest } from "../services/student-plan.service";

const studentIdOf = (res: Response) => (res.locals.student as { id: number }).id;

// GET /api/student/plan  ->  the plan the student has now (plan is null when there is none)
export async function getMyPlanHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ success: true, message: "Plan", data: { plan: await getStudentPlan(studentIdOf(res)) } });
  } catch (error) {
    console.error("Get plan failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/student/plan/purchase   body: { "plan": "All Access 3 Months" }
// The price and the months are the ones saved with the plan, not anything the browser sends.
// Demo payment: no money is taken. Without PAYMENT_MODE=demo the server says payment is not set up.
export async function purchasePlanHandler(req: Request, res: Response): Promise<void> {
  if (!isDemoPayment()) {
    res.status(501).json({ success: false, message: "Online payment is not set up yet." });
    return;
  }
  const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as { plan?: unknown };
  const plan = typeof body.plan === "string" ? body.plan.trim() : "";
  if (!plan) {
    res.status(400).json({ success: false, message: "Send the name of the plan." });
    return;
  }
  try {
    const outcome = await activatePlan(studentIdOf(res), plan);
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: "Plan activated", data: { plan: outcome.plan } });
  } catch (error) {
    console.error("Purchase plan failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/student/plans  ->  the plans the student can buy (they cost money and are switched on)
export async function listPlanOffersHandler(_req: Request, res: Response): Promise<void> {
  try {
    res.json({ success: true, message: "Plans", data: { plans: await listPlanOffers() } });
  } catch (error) {
    console.error("List plan offers failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/student/tests/:id/unlock
// Unlocks one test that is not free, for the price of the single-test plan. Demo payment: no money is taken.
export async function unlockTestHandler(req: Request, res: Response): Promise<void> {
  if (!isDemoPayment()) {
    res.status(501).json({ success: false, message: "Online payment is not set up yet." });
    return;
  }
  const raw = req.params.id;
  const testId = typeof raw === "string" && /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(testId) || testId < 1) {
    res.status(404).json({ success: false, message: "Test not found" });
    return;
  }
  try {
    const outcome = await unlockTest(studentIdOf(res), testId);
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: outcome.alreadyUnlocked ? "Already unlocked" : "Test unlocked", data: { price: outcome.price } });
  } catch (error) {
    console.error("Unlock test failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
