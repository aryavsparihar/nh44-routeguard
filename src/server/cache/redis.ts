import "server-only";
import { createClient } from "@redis/client";
import { logger } from "@/src/server/http/logger";

// Optional Redis (docs/scaling.md section 2). With REDIS_URL set, every app
// instance shares two things through it:
//   - rate-limit counters (src/server/http/rate-limit.store.ts), instead of a
//     database write per limited request;
//   - the newest risk run (src/server/risk/risk.service.ts), so a new or
//     scaled-out instance doesn't each go to the database for it.
// Without REDIS_URL nothing changes: Postgres does both, as before.
//
// Redis is never required. Every call here gives up quickly (a short connect
// and command timeout) and the callers then use Postgres, so a slow or
// broken Redis costs at most a few hundred milliseconds, never an error page.
// Nothing personal goes in: risk scores are public, and rate-limit buckets
// hold a role name and a user id or a keyed hash of the IP, like the
// Postgres table does.

// The few commands we use. Tests pass a fake with the same shape.
export type KeyValue = {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  // Adds 1 to the counter and returns the new value. The first hit sets the
  // key to expire after ttlSeconds.
  incrWithTtl(key: string, ttlSeconds: number): Promise<number>;
};

// Our keys, all under one prefix so they never mix with anything else in the
// same Redis.
export const KEY_PREFIX = "rg:";

const CONNECT_TIMEOUT_MS = 1_000;
const COMMAND_TIMEOUT_MS = 300;
// After a failed connect, don't try again for this long; requests use
// Postgres meanwhile.
const RETRY_AFTER_MS = 30_000;

export function redisConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.REDIS_URL);
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Redis ${what} took over ${ms} ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

type State = {
  kv: KeyValue | null;
  close: (() => Promise<void>) | null;
  failedAt: number;
  connecting: Promise<KeyValue | null> | null;
};
const state: State = { kv: null, close: null, failedAt: 0, connecting: null };

async function connect(url: string): Promise<KeyValue | null> {
  const client = createClient({
    url,
    // Commands fail at once while disconnected instead of queueing, so a
    // request never waits for Redis to come back.
    disableOfflineQueue: true,
    socket: {
      connectTimeout: CONNECT_TIMEOUT_MS,
      reconnectStrategy: (retries) => Math.min(200 * 2 ** retries, 5_000),
    },
  });
  // Without a listener, a dropped connection would crash the process. The
  // URL holds a password, so it is never logged.
  client.on("error", (err: Error) => logger.warn({ err: { message: err.message } }, "redis error"));
  try {
    await withTimeout(client.connect(), CONNECT_TIMEOUT_MS, "connect");
  } catch (err) {
    logger.warn({ err: { message: (err as Error).message } }, "redis unavailable; using Postgres");
    client.destroy();
    return null;
  }
  state.close = async () => {
    await client.close();
  };
  return {
    get: (key) => withTimeout(client.get(key), COMMAND_TIMEOUT_MS, "GET"),
    set: async (key, value, ttlSeconds) => {
      await withTimeout(client.set(key, value, { expiration: { type: "EX", value: ttlSeconds } }), COMMAND_TIMEOUT_MS, "SET");
    },
    incrWithTtl: async (key, ttlSeconds) => {
      const [hits] = await withTimeout(
        client.multi().incr(key).expire(key, ttlSeconds, "NX").exec(),
        COMMAND_TIMEOUT_MS,
        "INCR",
      );
      return Number(hits);
    },
  };
}

// The shared Redis, or null when REDIS_URL isn't set or Redis can't be
// reached right now. Callers treat null as "use Postgres".
export async function getRedis(now: number = Date.now()): Promise<KeyValue | null> {
  const url = process.env.REDIS_URL;
  if (!url) return null;
  if (state.kv) return state.kv;
  if (state.failedAt && now - state.failedAt < RETRY_AFTER_MS) return null;
  state.connecting ??= connect(url).then((kv) => {
    state.connecting = null;
    if (kv) state.kv = kv;
    else state.failedAt = Date.now();
    return kv;
  });
  return state.connecting;
}

// Closes the connection (tests, and a clean shutdown).
export async function closeRedis(): Promise<void> {
  const close = state.close;
  Object.assign(state, { kv: null, close: null, failedAt: 0, connecting: null });
  await close?.();
}
