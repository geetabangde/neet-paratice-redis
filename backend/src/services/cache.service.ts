import { getRedis } from "../config/redis";

// A small cache in Redis for things every student sees the same. Without Redis, or with a Redis that does not answer,
// every call simply loads from the database as before: the cache can make the site faster, never break it.
//
// How stale data is avoided: there is one "content version" number in Redis. Every cached list is stored together with the
// version it was made under, and is used only while the version is still the same. The admin API raises the version after
// every change that succeeded (middleware/cache.middleware.ts), so a change in the admin panel shows on the student site
// at once. The time limit (ttlSeconds) only covers changes made outside the admin panel, such as directly in the database.
const VERSION_KEY = "cache:version";

// The data from the cache, or from load() when it is not in the cache (or is out of date), which then fills the cache.
// The data goes through JSON, so use it for plain data (no Date objects).
export async function cached<T>(name: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const redis = getRedis();
  if (redis === null) return load();

  const key = `cache:${name}`;
  let version = "0";
  try {
    // One round trip for both the current version and the stored list
    const [current, stored] = await redis.mget(VERSION_KEY, key);
    version = current ?? "0";
    if (stored) {
      const parsed = JSON.parse(stored) as { v: string; data: T };
      if (parsed.v === version) return parsed.data;
    }
  } catch {
    return load();
  }

  const data = await load();
  try {
    // Stored under the version seen BEFORE loading: if an admin change came in meanwhile, this copy is already out of date
    await redis.set(key, JSON.stringify({ v: version, data }), "EX", ttlSeconds);
  } catch {
    // Not cached this time. Nothing else to do.
  }
  return data;
}

// Makes every cached list out of date. Called after a change that succeeded in the admin API.
export async function bumpContentVersion(): Promise<void> {
  try {
    await getRedis()?.incr(VERSION_KEY);
  } catch {
    // The cache then lives out its time limit
  }
}
