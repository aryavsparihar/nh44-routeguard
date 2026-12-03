// The advice's road status is read once per 15 s, and a TCU change clears it
// at once, so a closure always counts in the very next advice.
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const db = vi.hoisted(() => ({
  road: [{ item: "mughal_road", state: "open" }] as { item: string; state: string }[],
  updates: [] as { zone_id: number | null; kind: string; issued_at: Date; valid_until: Date }[],
  reads: 0,
}));
vi.mock("./road-status.repository", () => ({
  listRoadStatus: async () => {
    db.reads++;
    return db.road;
  },
}));
vi.mock("@/src/server/official-updates/official-updates.repository", () => ({
  listActiveUpdates: async () => db.updates,
}));

const { getRoadStatus, clearRoadStatusCache, ROAD_STATUS_CACHE_MS } = await import("./road-status.service");
const fakeDb = {} as never;

describe("getRoadStatus cache", () => {
  beforeEach(() => {
    clearRoadStatusCache();
    db.road = [{ item: "mughal_road", state: "open" }];
    db.updates = [];
    db.reads = 0;
  });

  it("reads the database once within 15 s", async () => {
    const t0 = 1_000_000;
    await getRoadStatus(fakeDb, t0);
    await getRoadStatus(fakeDb, t0 + 1_000);
    await getRoadStatus(fakeDb, t0 + ROAD_STATUS_CACHE_MS - 1);
    expect(db.reads).toBe(1);
    await getRoadStatus(fakeDb, t0 + ROAD_STATUS_CACHE_MS);
    expect(db.reads).toBe(2);
  });

  it("a cleared cache shows a new closure on the next read", async () => {
    const t0 = 2_000_000;
    expect((await getRoadStatus(fakeDb, t0)).nh44_closed).toEqual([]);
    db.updates = [{ zone_id: 4, kind: "closure", issued_at: new Date(), valid_until: new Date(Date.now() + 3_600_000) }];
    // Without a clear, the old answer is still served inside the window...
    expect((await getRoadStatus(fakeDb, t0 + 1_000)).nh44_closed).toEqual([]);
    // ...and TCU's write clears it, so the closure counts at once.
    clearRoadStatusCache();
    expect((await getRoadStatus(fakeDb, t0 + 2_000)).nh44_closed).toEqual([4]);
  });

  it("a clock that went backwards reads again instead of trusting the copy", async () => {
    await getRoadStatus(fakeDb, 5_000_000);
    await getRoadStatus(fakeDb, 4_000_000);
    expect(db.reads).toBe(2);
  });
});
