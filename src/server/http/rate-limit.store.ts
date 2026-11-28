import "server-only";
import { sql } from "drizzle-orm";
import { getRedis, KEY_PREFIX, type KeyValue } from "@/src/server/cache/redis";
import { getDb } from "@/src/server/db";
import { logger } from "./logger";

// The shared counter behind rate-limit.ts, in its own module so tests can
// replace it.
export type Hit = { allowed: boolean; hits: number; retryAfterSeconds: number };

// With REDIS_URL set, counts in Redis; otherwise, or if Redis fails, in
// Postgres. Both count fixed windows the same way: the window starts at a
// multiple of windowSeconds since the epoch, so every instance agrees on it.
export async function hitBucket(
  bucket: string,
  limit: number,
  windowSeconds: number,
  redis: () => Promise<KeyValue | null> = getRedis,
  now: number = Date.now(),
): Promise<Hit> {
  const kv = await redis().catch(() => null);
  if (kv) {
    try {
      return await hitRedis(kv, bucket, limit, windowSeconds, now);
    } catch (err) {
      logger.warn({ err: { message: (err as Error).message } }, "redis rate limit failed; using Postgres");
    }
  }
  return hitPostgres(bucket, limit, windowSeconds);
}

// Same rule as private.rate_limit_hit() (20261125140000_rate_limits.sql):
// allowed while hits <= limit; when over, Retry-After is the time left in
// the window (at least 1 s). The key expires a minute after its window ends.
export async function hitRedis(
  kv: KeyValue,
  bucket: string,
  limit: number,
  windowSeconds: number,
  now: number,
): Promise<Hit> {
  const windowStart = Math.floor(now / 1000 / windowSeconds) * windowSeconds;
  const hits = await kv.incrWithTtl(`${KEY_PREFIX}rl:${bucket}:${windowStart}`, windowSeconds + 60);
  const allowed = hits <= limit;
  const left = windowStart + windowSeconds - now / 1000;
  return { allowed, hits, retryAfterSeconds: allowed ? 0 : Math.max(1, Math.ceil(left)) };
}

// Calls private.rate_limit_hit() as the caller's database role.
async function hitPostgres(bucket: string, limit: number, windowSeconds: number): Promise<Hit> {
  const db = await getDb();
  const rows = await db.rls((tx) =>
    tx.execute<{ allowed: boolean; hits: number; retry_after_seconds: number }>(
      sql`select * from private.rate_limit_hit(${bucket}::text, ${limit}::integer, ${windowSeconds}::integer)`,
    ),
  );
  const row = rows[0];
  return { allowed: row.allowed, hits: Number(row.hits), retryAfterSeconds: Number(row.retry_after_seconds) };
}
