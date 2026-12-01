import { Router } from "express";
import { checkDatabase } from "../config/db";
import { isRedisConfigured, pingRedis } from "../config/redis";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json({ success: true, message: "NEET PG backend is running" });
});

healthRouter.get("/db", async (_req, res) => {
  try {
    await checkDatabase();
    res.json({ success: true, message: "MySQL database connected successfully" });
  } catch (error) {
    // The full error stays in the server log; the client only gets a safe message
    console.error("Database health check failed:", error);
    res.status(503).json({ success: false, message: "Database connection failed" });
  }
});

// GET /api/health/redis: Redis is optional, so "not set up" is a normal answer (200), a Redis that is set up but silent is a 503
healthRouter.get("/redis", async (_req, res) => {
  if (!isRedisConfigured()) {
    res.json({ success: true, message: "Redis is not set up (REDIS_URL is empty). The site works without it." });
    return;
  }
  if (await pingRedis()) res.json({ success: true, message: "Redis connected successfully" });
  else res.status(503).json({ success: false, message: "Redis connection failed" });
});
