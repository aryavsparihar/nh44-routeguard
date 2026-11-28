// The shared rate-limit counter: Redis when REDIS_URL is set, Postgres
// otherwise or when Redis fails.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fakeKv } from "@/src/server/cache/fake-kv";

const pg = vi.hoisted(() => ({ rls: vi.fn() }));
vi.mock("@/src/server/db", () => ({ getDb: async () => pg }));

const { hitBucket, hitRedis } = await import("./rate-limit.store");

// 10:00:30 UTC: 30 s into a one-minute window, 1830 s into an hour window.
const NOW = Date.parse("2026-11-29T10:00:30Z");

beforeEach(() => {
  pg.rls.mockReset();
  pg.rls.mockResolvedValue([{ allowed: true, hits: 1, retry_after_seconds: 0 }]);
});

describe("hitRedis (same rule as private.rate_limit_hit)", () => {
  it("allows up to the limit, then answers with the time left in the window", async () => {
    const { kv } = fakeKv(() => NOW);
    const hits = [];
    for (let i = 0; i < 4; i++) hits.push(await hitRedis(kv, "advice:ip:abc", 3, 60, NOW));
    expect(hits.map((h) => h.allowed)).toEqual([true, true, true, false]);
    expect(hits.map((h) => h.hits)).toEqual([1, 2, 3, 4]);
    expect(hits[2].retryAfterSeconds).toBe(0);
    expect(hits[3].retryAfterSeconds).toBe(30);
  });

  it("starts a new count in the next window, and keeps buckets apart", async () => {
    let now = NOW;
    const { kv } = fakeKv(() => now);
    await hitRedis(kv, "report:user:u1", 1, 3600, now);
    expect((await hitRedis(kv, "report:user:u1", 1, 3600, now)).allowed).toBe(false);
    expect((await hitRedis(kv, "report:user:u2", 1, 3600, now)).allowed).toBe(true);
    now = Date.parse("2026-11-29T11:00:00Z");
    expect(await hitRedis(kv, "report:user:u1", 1, 3600, now)).toEqual({ allowed: true, hits: 1, retryAfterSeconds: 0 });
  });

  it("keys each window under our prefix, expiring a minute after the window ends", async () => {
    const { kv, store } = fakeKv(() => NOW);
    await hitRedis(kv, "role:user:u1", 5, 3600, NOW);
    const windowStart = Date.parse("2026-11-29T10:00:00Z") / 1000;
    const entry = store.get(`rg:rl:role:user:u1:${windowStart}`);
    expect(entry?.value).toBe("1");
    expect(entry?.expiresAt).toBe(NOW + (3600 + 60) * 1000);
  });
});

describe("hitBucket", () => {
  it("uses Postgres when Redis isn't configured", async () => {
    const hit = await hitBucket("advice:ip:abc", 60, 60, async () => null, NOW);
    expect(hit).toEqual({ allowed: true, hits: 1, retryAfterSeconds: 0 });
    expect(pg.rls).toHaveBeenCalledTimes(1);
  });

  it("uses Redis when it is there, without touching Postgres", async () => {
    const { kv } = fakeKv(() => NOW);
    expect(await hitBucket("advice:ip:abc", 60, 60, async () => kv, NOW)).toEqual({ allowed: true, hits: 1, retryAfterSeconds: 0 });
    expect(pg.rls).not.toHaveBeenCalled();
  });

  it("falls back to Postgres when Redis fails, so a broken Redis never stops a request", async () => {
    const { kv, state } = fakeKv(() => NOW);
    state.failing = true;
    expect((await hitBucket("advice:ip:abc", 60, 60, async () => kv, NOW)).allowed).toBe(true);
    expect(pg.rls).toHaveBeenCalledTimes(1);
    const brokenGetter = async () => {
      throw new Error("connect failed");
    };
    await hitBucket("advice:ip:abc", 60, 60, brokenGetter, NOW);
    expect(pg.rls).toHaveBeenCalledTimes(2);
  });
});
