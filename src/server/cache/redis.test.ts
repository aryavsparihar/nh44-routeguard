// The Redis connection: off without REDIS_URL, and a Redis that can't be
// reached gives up quickly and is left alone for a while.
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("getRedis", () => {
  it("is off without REDIS_URL", async () => {
    vi.stubEnv("REDIS_URL", "");
    const { getRedis, redisConfigured } = await import("./redis");
    expect(redisConfigured()).toBe(false);
    expect(await getRedis()).toBeNull();
  });

  it("gives up within about a second when Redis can't be reached, then doesn't retry for 30 s", async () => {
    // Port 1 on this machine: nothing listens there, so the connect fails.
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:1");
    const { getRedis, redisConfigured } = await import("./redis");
    expect(redisConfigured()).toBe(true);
    const started = Date.now();
    expect(await getRedis()).toBeNull();
    expect(Date.now() - started).toBeLessThan(1_500);
    const again = Date.now();
    expect(await getRedis()).toBeNull();
    expect(Date.now() - again).toBeLessThan(50);
  });
});
