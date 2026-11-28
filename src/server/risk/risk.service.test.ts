// The newest risk run: memory (60 s), then the shared Redis copy when
// REDIS_URL is set, then the database.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeKv } from "@/src/server/cache/fake-kv";

const repo = vi.hoisted(() => ({ latestRunRows: vi.fn() }));
vi.mock("@/src/server/risk/risk.repository", () => repo);

const { clearRiskCache, getLatestRun, RISK_CACHE_MS } = await import("./risk.service");

const RUN_AT = new Date("2026-11-29T06:37:14Z");
const ROW = {
  run_at: RUN_AT,
  model_version: "rules-v0.1",
  zone_id: 3,
  horizon_hours: 24,
  landslide: 0.8,
  rockfall: 0,
  flash_flood: 0,
  snow_ice: 0,
  overall: 0.8,
  risk_low: 0.7,
  risk_high: 0.9,
  level: "high",
  top_hazard: "landslide",
  confidence: "medium",
  reason: "English",
  reason_code: "landslide_rain",
  reason_params: { zone: 3 },
};
const db = async () => ({}) as never;
const NOW = Date.parse("2026-11-29T07:00:00Z");

beforeEach(() => {
  clearRiskCache();
  repo.latestRunRows.mockReset();
  repo.latestRunRows.mockResolvedValue([ROW]);
});
afterEach(() => clearRiskCache());

describe("getLatestRun", () => {
  it("without Redis: reads the database once a minute per instance, as before", async () => {
    const none = async () => null;
    const first = await getLatestRun(db, NOW, none);
    await getLatestRun(db, NOW + 1_000, none);
    expect(repo.latestRunRows).toHaveBeenCalledTimes(1);
    expect(first.runAt).toEqual(RUN_AT);
    expect(first.rows[0]).toMatchObject({ zone_id: 3, level: "high" });
    await getLatestRun(db, NOW + RISK_CACHE_MS, none);
    expect(repo.latestRunRows).toHaveBeenCalledTimes(2);
  });

  it("with Redis: a second instance takes the first one's copy instead of the database", async () => {
    const { kv, store } = fakeKv(() => NOW);
    const fromDb = await getLatestRun(db, NOW, async () => kv);
    expect(store.get("rg:risk:latest")?.expiresAt).toBe(NOW + RISK_CACHE_MS);

    clearRiskCache(); // another instance: empty memory, same Redis
    const fromRedis = await getLatestRun(db, NOW + 1_000, async () => kv);
    expect(repo.latestRunRows).toHaveBeenCalledTimes(1);
    expect(fromRedis).toEqual(fromDb);
    expect(fromRedis.runAt).toBeInstanceOf(Date);
  });

  it("goes to the database when Redis fails, and still answers", async () => {
    const { kv, state } = fakeKv(() => NOW);
    state.failing = true;
    const run = await getLatestRun(db, NOW, async () => kv);
    expect(run.rows).toHaveLength(1);
    expect(repo.latestRunRows).toHaveBeenCalledTimes(1);
  });

  it("ignores a Redis copy it can't read", async () => {
    const { kv } = fakeKv(() => NOW);
    await kv.set("rg:risk:latest", "not json", 60);
    const run = await getLatestRun(db, NOW, async () => kv);
    expect(run.rows).toHaveLength(1);
    expect(repo.latestRunRows).toHaveBeenCalledTimes(1);
  });
});
