import cors from "cors";
import express, { type ErrorRequestHandler, type Express } from "express";
import { requireAdmin } from "./middleware/auth.middleware";
import { invalidateCacheOnWrite } from "./middleware/cache.middleware";
import { adminRouter } from "./routes/admin.routes";
import { authRouter } from "./routes/auth.routes";
import { paymentRouter } from "./routes/payment.routes";
import { showImageHandler } from "./controllers/image.controller";
import { healthRouter } from "./routes/health.routes";
import { studentRouter } from "./routes/student.routes";

// Builds the Express app. server.ts starts it; keeping the two apart makes the app easy to test later.
export function createApp(): Express {
  const app = express();

  // Do not tell everybody which framework answers
  app.disable("x-powered-by");
  // Behind a proxy or load balancer (most hosts) the real visitor address is in X-Forwarded-For. Set TRUST_PROXY to the number
  // of proxies in front of the server (usually 1), so the login and OTP limits count visitors, not the proxy.
  const trustProxy = process.env.TRUST_PROXY;
  if (trustProxy) app.set("trust proxy", /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy);
  // Plain safety headers on every answer. (A picture overrides Cross-Origin-Resource-Policy so the sites can show it.)
  app.use((_req, res, next) => {
    res.set({
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "Cross-Origin-Resource-Policy": "same-site",
      ...(process.env.NODE_ENV === "production" ? { "Strict-Transport-Security": "max-age=15552000; includeSubDomains" } : {}),
    });
    next();
  });

  // Only the student site and the admin panel may call this API from a browser
  const allowedOrigins = [process.env.FRONTEND_ORIGIN ?? "http://localhost:3000", process.env.ADMIN_ORIGIN ?? "http://localhost:3001"];
  // credentials: the admin panel's refresh cookie travels with its calls. Only the two listed origins are ever answered, never "*".
  app.use(cors({ origin: allowedOrigins, credentials: true }));
  app.use("/api/admin/questions/import", requireAdmin, express.json({ limit: "5mb" }));
  // An image comes as base64 text: 2 MB of picture is about 2.7 MB of text
  app.use("/api/admin/images", requireAdmin, express.json({ limit: "4mb" }));
  app.use(express.json());

  // GET /api/health and GET /api/health/db
  app.use("/api/health", healthRouter);
  // A question image, shown by the student site and the admin panel with a plain <img>
  app.get("/api/images/:token", showImageHandler);

  // POST /api/auth/admin/login and the student signup and login routes
  app.use("/api/auth", authRouter);
  // GET /api/admin/profile (admin token required)
  // After every change that succeeded here, the cached lists of the student site are made out of date
  app.use("/api/admin", invalidateCacheOnWrite, adminRouter);
  // The addresses PayU calls after a payment (no sign-in: see payu.service.ts)
  app.use("/api/payments", paymentRouter);
  // GET /api/student/me (student token required)
  app.use("/api/student", studentRouter);

  // Any other URL
  app.use((_req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
  });

  // Express recognises an error handler by its four parameters
  const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
    // A broken or oversized request body is the sender's mistake (400 / 413), not a server failure
    const type = typeof error === "object" && error !== null && "type" in error ? error.type : undefined;
    if (type === "entity.parse.failed") {
      res.status(400).json({ success: false, message: "The request body is not valid JSON." });
      return;
    }
    if (type === "entity.too.large") {
      res.status(413).json({ success: false, message: "The request is too large." });
      return;
    }
    console.error(error);
    res.status(500).json({ success: false, message: "Something went wrong" });
  };
  app.use(errorHandler);

  return app;
}
