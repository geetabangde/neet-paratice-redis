import type { NextFunction, Request, Response } from "express";
import { bumpContentVersion } from "../services/cache.service";

// After any change made through the admin API that succeeded (anything but a read), the cached lists are made out of date, so
// the student site shows the change at once. Reads and failed or refused requests change nothing, so they leave the cache alone.
export function invalidateCacheOnWrite(req: Request, res: Response, next: NextFunction): void {
  if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") {
    res.on("finish", () => {
      if (res.statusCode < 400) void bumpContentVersion();
    });
  }
  next();
}
