import type { Redis } from "ioredis";

/** Counts a hit in a fixed window and returns the count so far, including this one. */
export async function countHit(redis: Redis, key: string, windowSeconds: number): Promise<number> {
  const results = await redis.multi().incr(key).expire(key, windowSeconds, "NX").exec();
  const count = results?.[0]?.[1];
  if (typeof count !== "number") throw new Error(`Rate-limit counter failed for ${key}`);
  return count;
}
