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
