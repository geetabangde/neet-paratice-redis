// Loads backend/.env into process.env. It must come before the app is created.
import "dotenv/config";
import { createApp } from "./app";
import { assertAuthConfig } from "./services/auth.service";
import { getRedis, isRedisConfigured } from "./config/redis";
import { isDemoOtpMode, logOtpMode } from "./services/sms.service";
import { logPaymentMode } from "./services/payu.service";
import { isDemoPayment } from "./services/student-plan.service";
import { ensureDbReady } from "./services/db-init.service";
import { startPlanReminders } from "./services/plan-reminder.service";
import { startAdminWeeklyDigest } from "./services/admin-digest.service";
import { testDurationOverrideSeconds } from "./utils/test-duration";

// Stop at startup, not at the first login, when JWT_SECRET is missing or weak
assertAuthConfig();

// Demo OTP lets anybody log in as any phone number, and demo payment gives plans for free. Never on a live server.
if (process.env.NODE_ENV === "production" && (isDemoOtpMode() || isDemoPayment())) {
  throw new Error(
    "OTP_MODE=demo and PAYMENT_MODE=demo are for testing only. Clear them in .env (or connect an SMS provider and a payment gateway) before running with NODE_ENV=production.",
  );
}
logOtpMode();
logPaymentMode();
if (isRedisConfigured()) {
  getRedis();
  console.log("Redis: connecting (rate limits and caches use it once it is ready).");
} else {
  console.log("Redis: not set up (REDIS_URL is empty). Rate limits stay in this server only and nothing is cached.");
}

const port = Number(process.env.PORT) || 5000;

const testSeconds = testDurationOverrideSeconds();
if (testSeconds !== null) {
  console.warn(`WARNING: TEST_DURATION_SECONDS=${testSeconds}: every test and practice timer lasts ${testSeconds} seconds. Remove it from .env after testing.`);
}

async function start() {
  try {
    await ensureDbReady();
    console.log("Database schema initialized and ready.");
  } catch (error) {
    console.error("Database initialization notice:", error instanceof Error ? error.message : error);
  }

  createApp().listen(port, () => {
    console.log(`NEET PG backend listening on http://localhost:${port}`);
  });
  // The reminders about plans that are about to end (an hourly job; it needs the database and the mail server)
  startPlanReminders();
  // Weekly summary email to active admins (sent once per completed week)
  startAdminWeeklyDigest();
}

void start();
