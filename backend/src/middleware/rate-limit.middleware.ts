import type { Request, Response } from "express";
import { rateLimit } from "express-rate-limit";
import { redisStoreFor } from "./redis-rate-limit-store";

// Limits how often one address (IP) may call the login and OTP routes, so a password or an OTP cannot be guessed by
// trying again and again, and nobody can run up the SMS bill. With REDIS_URL set the counts live in Redis: they are shared by
// every copy of the server and survive a restart. Without it they live in the memory of this server (they reset when it
// restarts, and each copy counts alone). If Redis is set up but does not answer, the request is let through (passOnStoreError)
// rather than locking everybody out of the login, and the problem goes to the log.
// Behind a proxy or load balancer set TRUST_PROXY in .env, otherwise every visitor looks like the proxy's address.

// The same answer shape as the rest of the API. data.retryAfterSeconds is what the website turns into a countdown.
function tooMany(message: string) {
  return (req: Request, res: Response): void => {
    const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } }).rateLimit?.resetTime;
    const retryAfterSeconds = resetTime ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000)) : 60;
    res.set("Retry-After", String(retryAfterSeconds));
    res.status(429).json({ success: false, message, data: { retryAfterSeconds } });
  };
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

// Admin login: only wrong attempts count, so a real admin who signs in correctly is never held up
export const adminLoginLimiter = rateLimit({
  store: redisStoreFor("admin-login"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many failed sign-in attempts. Please try again in a few minutes."),
});

// Asking for an OTP (it costs an SMS once a provider is connected)
export const otpRequestLimiter = rateLimit({
  store: redisStoreFor("otp-request"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many OTP requests. Please try again in a few minutes."),
});

// Checking an OTP: only wrong ones count (the OTP itself also locks after a few wrong tries)
export const otpVerifyLimiter = rateLimit({
  store: redisStoreFor("otp-verify"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 20,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many attempts. Please try again in a few minutes."),
});

// "Forgot password": every request counts, so one address cannot fill an admin's mailbox or probe for emails
export const adminForgotLimiter = rateLimit({
  store: redisStoreFor("admin-forgot"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many password reset requests. Please try again in a few minutes."),
});

// Using the emailed link: only failed tries count (the link itself is a long random secret and works once)
export const adminResetLimiter = rateLimit({
  store: redisStoreFor("admin-reset"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many attempts. Please try again in a few minutes."),
});

// Student login with a password. Only wrong tries count. Two counters: one per address (IP) and one per mobile number, so a password
// cannot be guessed from many addresses either. The OTP login stays open when a number is locked.
export const studentPasswordLoginLimiter = rateLimit({
  store: redisStoreFor("student-password-login"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many failed attempts. Please try again in a few minutes, or log in with an OTP."),
});

export const studentPasswordLoginMobileLimiter = rateLimit({
  store: redisStoreFor("student-password-login-mobile"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => {
    const mobile = (req.body as { mobile?: unknown } | undefined)?.mobile;
    return "mobile-" + (typeof mobile === "string" ? mobile.replace(/\D/g, "").slice(-10) : "none");
  },
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many failed attempts for this number. Please try again in a few minutes, or log in with an OTP."),
});

// A student changing their password while signed in: counted per student, and only a wrong current password counts (it answers 403)
export const studentChangePasswordLimiter = rateLimit({
  store: redisStoreFor("student-change-password"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 403,
  keyGenerator: (_req, res) => "student-" + String((res.locals.student as { id?: number } | undefined)?.id ?? "none"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many wrong passwords. Please try again in a few minutes."),
});

// Changing the password while signed in: counted per admin, and only a wrong current password counts (it answers 403).
// A password that is too weak (400) can be corrected and sent again without using up the tries.
export const adminChangePasswordLimiter = rateLimit({
  store: redisStoreFor("admin-change-password"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 5,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (_req, res) => res.statusCode !== 403,
  keyGenerator: (_req, res) => "admin-" + String((res.locals.admin as { id?: number } | undefined)?.id ?? "none"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many wrong passwords. Please try again in a few minutes."),
});

// Asking for a new access token with the cookie: only failures count, so the panel keeps working however often it refreshes
export const adminRefreshLimiter = rateLimit({
  store: redisStoreFor("admin-refresh"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many attempts. Please try again in a few minutes."),
});

// Sending a student to the payment page: counted per student, only when PayU is on (the demo needs no limit). It stops one
// account from making thousands of open orders.
export const paymentStartLimiter = rateLimit({
  store: redisStoreFor("payment-start"),
  passOnStoreError: true,
  windowMs: 60 * 60 * 1000,
  limit: 20,
  skip: () => process.env.PAYMENT_MODE?.trim().toLowerCase() !== "payu",
  keyGenerator: (_req, res) => "student-" + String((res.locals.student as { id?: number } | undefined)?.id ?? "none"),
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many payment attempts. Please try again in a while."),
});

// The browser coming back from PayU. Every visit costs a question to PayU, so one address may not make them without end.
export const payuReturnLimiter = rateLimit({
  store: redisStoreFor("payu-return"),
  passOnStoreError: true,
  windowMs: FIFTEEN_MINUTES,
  limit: 60,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: tooMany("Too many requests. Please try again in a few minutes."),
});
