import type { ClientRateLimitInfo, Options, Store } from "express-rate-limit";
import { getRedis } from "../config/redis";

// A place for express-rate-limit to count in: Redis instead of the memory of one server, so the limit is the same
// whichever copy of the server a visitor reaches, and survives a restart.
//
// The counting is one small Lua script, so it is done in a single step inside Redis: it adds one, and gives the counter its
// life (the window) the first time. A counter that somehow has no life gets one too, so a limit can never stay forever.
const INCREMENT = `
local hits = redis.call('INCR', KEYS[1])
if hits == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return { hits, ttl }
`;

// Takes one off, but only a counter that still exists (a plain DECR would make a new one that never ends)
const DECREMENT = `
if redis.call('EXISTS', KEYS[1]) == 1 then
  return redis.call('DECR', KEYS[1])
end
return 0
`;

export class RedisRateLimitStore implements Store {
  // Counts are in Redis, so they are shared between copies of the server
  localKeys = false;
  private windowMs = 15 * 60 * 1000;

  constructor(private readonly keyPrefix: string) {}

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private key(client: string): string {
    return `ratelimit:${this.keyPrefix}:${client}`;
  }

  async increment(client: string): Promise<ClientRateLimitInfo> {
    const redis = getRedis();
    if (redis === null) throw new Error("Redis is not set up");
    const [hits, ttl] = (await redis.eval(INCREMENT, 1, this.key(client), String(this.windowMs))) as [number, number];
    return { totalHits: Number(hits), resetTime: new Date(Date.now() + Number(ttl)) };
  }

  async decrement(client: string): Promise<void> {
    await getRedis()?.eval(DECREMENT, 1, this.key(client));
  }

  async resetKey(client: string): Promise<void> {
    await getRedis()?.del(this.key(client));
  }
}

// A Redis-backed store for one limiter, or undefined (the default memory store) when Redis is not set up
export function redisStoreFor(name: string): RedisRateLimitStore | undefined {
  return getRedis() === null ? undefined : new RedisRateLimitStore(name);
}
