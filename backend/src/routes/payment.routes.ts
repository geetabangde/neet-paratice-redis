import express, { Router } from "express";
import { payuReturnHandler, payuWebhookHandler } from "../controllers/payment.controller";
import { payuReturnLimiter } from "../middleware/rate-limit.middleware";

// Mounted at /api/payments. These are the addresses PayU calls, so they have no sign-in: the hash on the call, and PayU's own
// answer to a question this server asks, are what count (see payu.service.ts).
export const paymentRouter = Router();

// PayU posts a form. (A JSON body, if the webhook is set up that way, is already read by the app.)
paymentRouter.use(express.urlencoded({ extended: false, limit: "50kb" }));

paymentRouter.post("/payu/return", payuReturnLimiter, payuReturnHandler);
paymentRouter.post("/payu/webhook", payuWebhookHandler);
