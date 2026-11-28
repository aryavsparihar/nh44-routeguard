// Against a real Redis. Runs only when REDIS_TEST_URL is set: in CI, a Redis
// service container (.github/workflows/ci.yml, job "redis"). Locally it is
// skipped unless you point it at a Redis you don't mind writing test keys to.
import { afterAll, describe, expect, it, vi } from "vitest";

const url = process.env.REDIS_TEST_URL;

describe.skipIf(!url)("Redis adapter against a real Redis", async () => {
  vi.stubEnv("REDIS_URL", url ?? "");
  const { closeRedis, getRedis } = await import("./redis");
  const { hitRedis } = await import("@/src/server/http/rate-limit.store");
  const suffix = `${process.pid}-${Date.now()}`;

  afterAll(async () => {
    await closeRedis();
    vi.unstubAllEnvs();
  });

  it("connects, sets with an expiry and reads back", async () => {
    const kv = await getRedis();
    expect(kv).not.toBeNull();
    await kv!.set(`rg:test:${suffix}`, "hello", 30);
    expect(await kv!.get(`rg:test:${suffix}`)).toBe("hello");
    expect(await kv!.get(`rg:test:missing-${suffix}`)).toBeNull();
  });

  it("counts a rate-limit window the same way as Postgres", async () => {
    const kv = (await getRedis())!;
    const now = Date.now();
    const hits = [];
    for (let i = 0; i < 4; i++) hits.push(await hitRedis(kv, `test:${suffix}`, 3, 60, now));
    expect(hits.map((h) => h.allowed)).toEqual([true, true, true, false]);
    expect(hits[3].retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});
