import type { Request, Response } from "express";
import { getPaymentForStudent, startPlanPayment, startTestPayment } from "../services/payu.service";
import { activatePlan, getStudentPlan, listPlanOffers, listUnlockedTests, paymentMode, unlockTest } from "../services/student-plan.service";

const studentIdOf = (res: Response) => (res.locals.student as { id: number }).id;

// GET /api/student/plan  ->  the plan the student has now (plan is null when there is none) and any single tests unlocked
export async function getMyPlanHandler(_req: Request, res: Response): Promise<void> {
  try {
    const studentId = studentIdOf(res);
    const [plan, unlockedTests] = await Promise.all([getStudentPlan(studentId), listUnlockedTests(studentId)]);
    res.json({ success: true, message: "Plan", data: { plan, unlockedTests } });
  } catch (error) {
    console.error("Get plan failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/student/plan/purchase   body: { "plan": "All Access 3 Months" }
// The price and the months are the ones saved with the plan, not anything the browser sends.
// PAYMENT_MODE=payu: answers with the signed form that sends the student to PayU (the plan is given only when PayU confirms the payment).
// PAYMENT_MODE=demo: no money is taken and the plan is activated at once. Otherwise the server says payment is not set up.
export async function purchasePlanHandler(req: Request, res: Response): Promise<void> {
  const mode = paymentMode();
  if (mode === "off") {
    res.status(501).json({ success: false, message: "Online payment is not set up yet." });
    return;
  }
  const body = (typeof req.body === "object" && req.body !== null ? req.body : {}) as { plan?: unknown; testId?: unknown };
  const plan = typeof body.plan === "string" ? body.plan.trim() : "";
  if (!plan) {
    res.status(400).json({ success: false, message: "Send the name of the plan." });
    return;
  }
  try {
    if (mode === "payu") {
      const started = await startPlanPayment(studentIdOf(res), plan, body.testId);
      if (!started.ok) res.status(started.status).json({ success: false, message: started.message });
      else res.json({ success: true, message: "Go to the payment page", data: { payment: started.payment } });
      return;
    }
    const outcome = await activatePlan(studentIdOf(res), plan, body.testId);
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
    // paymentMode tells the page how paying works: demo (no money), payu (the PayU page) or off
    res.json({ success: true, message: "Plans", data: { plans: await listPlanOffers(), paymentMode: paymentMode() } });
  } catch (error) {
    console.error("List plan offers failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// POST /api/student/tests/:id/unlock
// Unlocks one test that is not free, for the price of the single-test plan.
// PAYMENT_MODE=payu: answers with the signed form that sends the student to PayU (the test is unlocked when PayU confirms).
// PAYMENT_MODE=demo: no money is taken and the test is unlocked at once.
export async function unlockTestHandler(req: Request, res: Response): Promise<void> {
  const mode = paymentMode();
  if (mode === "off") {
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
    if (mode === "payu") {
      const started = await startTestPayment(studentIdOf(res), testId);
      if (!started.ok) res.status(started.status).json({ success: false, message: started.message });
      else if ("alreadyUnlocked" in started) res.json({ success: true, message: "Already unlocked", data: { price: 0 } });
      else res.json({ success: true, message: "Go to the payment page", data: { payment: started.payment } });
      return;
    }
    const outcome = await unlockTest(studentIdOf(res), testId);
    if (!outcome.ok) res.status(outcome.status).json({ success: false, message: outcome.message });
    else res.json({ success: true, message: outcome.alreadyUnlocked ? "Already unlocked" : "Test unlocked", data: { price: outcome.price } });
  } catch (error) {
    console.error("Unlock test failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}

// GET /api/student/payments/:txnid  ->  what became of one payment of this student.
// While the order is still open PayU is asked, so a paid order is never left waiting (see getPaymentForStudent).
export async function getPaymentHandler(req: Request, res: Response): Promise<void> {
  const txnid = typeof req.params.txnid === "string" ? req.params.txnid : "";
  try {
    const payment = await getPaymentForStudent(studentIdOf(res), txnid);
    if (!payment) res.status(404).json({ success: false, message: "Payment not found" });
    else res.json({ success: true, message: "Payment", data: { payment } });
  } catch (error) {
    console.error("Get payment failed:", error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  }
}
