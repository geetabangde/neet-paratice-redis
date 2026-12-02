import type { Request, Response } from "express";
import { handlePayuCallback, resultPageUrl } from "../services/payu.service";

// What PayU sends is form data (or JSON for the webhook). Only the text fields are looked at.
function bodyOf(req: Request): Record<string, unknown> {
  return typeof req.body === "object" && req.body !== null ? (req.body as Record<string, unknown>) : {};
}

// POST /api/payments/payu/return   (PayU sends the student's browser here after the payment page, success or failure)
// Nothing here trusts the browser or the form: payu.service.ts checks the hash and asks PayU itself. Then the student is sent on to
// the result page of the student site, which asks this backend what happened.
export async function payuReturnHandler(req: Request, res: Response): Promise<void> {
  try {
    const outcome = await handlePayuCallback(bodyOf(req));
    // 303: the browser follows with a GET, not a second POST
    res.redirect(303, resultPageUrl(outcome.txnid, outcome.result === "invalid" ? "invalid" : undefined));
  } catch (error) {
    console.error("PayU return failed:", error);
    res.redirect(303, resultPageUrl(null, "server"));
  }
}

// POST /api/payments/payu/webhook   (PayU tells this server about a payment, even when the student closed the browser)
// The same checks as the return address. 200 for everything that is understood (so PayU does not repeat a call that is junk);
// 500 when something broke on this side, so PayU tries again later.
export async function payuWebhookHandler(req: Request, res: Response): Promise<void> {
  try {
    await handlePayuCallback(bodyOf(req));
    res.status(200).type("text/plain").send("OK");
  } catch (error) {
    console.error("PayU webhook failed:", error);
    res.status(500).type("text/plain").send("Error");
  }
}
