import { Redis } from "ioredis";

// Redis is optional. With REDIS_URL set (for example redis://localhost:6379) the backend uses it for
//   - the login and OTP rate limits, shared by every copy of the server (see middleware/rate-limit.middleware.ts),
//   - a cache of pictures and of lists that every student sees the same (see services/cache.service.ts).
// With REDIS_URL empty everything works as before: limits are kept in the memory of each server, and nothing is cached.
// A Redis that is down never breaks the site: a cache lookup that fails is just a miss, and a rate limit that cannot be
// counted lets the request through (the problem is written to the log, at most once in 30 seconds).
const url = (process.env.REDIS_URL ?? "").trim();

let client: Redis | null = null;
let lastLoggedAt = 0;

export const isRedisConfigured = (): boolean => url !== "";

// The shared connection, made on first use. null when Redis is not set up.
export function getRedis(): Redis | null {
  if (url === "") return null;
  if (client === null) {
    client = new Redis(url, {
      // A command that Redis does not answer in time fails, so a page never waits for a Redis that is down
      connectTimeout: 3000,
      commandTimeout: 1500,
      maxRetriesPerRequest: 1,
      // Keep trying to reconnect, a little slower each time (at most every 5 seconds)
      retryStrategy: (attempt) => Math.min(attempt * 500, 5000),
    });
    client.on("ready", () => console.log("Redis connected."));
    client.on("error", (error) => {
      if (Date.now() - lastLoggedAt < 30_000) return;
      lastLoggedAt = Date.now();
      console.error("Redis problem (the site keeps working without it):", error.message);
    });
  }
  return client;
}

// True when Redis answers a PING
export async function pingRedis(): Promise<boolean> {
  const redis = getRedis();
  if (redis === null) return false;
  try {
    return (await redis.ping()) === "PONG";
  } catch {
    return false;
  }
}
