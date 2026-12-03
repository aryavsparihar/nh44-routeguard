import "server-only";
import type { Db } from "@/src/server/db";
import type { RoadState, RoadStatus } from "@/src/shared/decide";
import { listActiveUpdates } from "@/src/server/official-updates/official-updates.repository";
import { closedZones } from "@/src/shared/closures";
import { listRoadStatus } from "./road-status.repository";

// A missing row counts as unknown: the advice then says "check with TCU /
// Northern Railway" instead of assuming the road or train is available.
export function toRoadStatus(rows: { item: string; state: RoadState }[]): RoadStatus {
  const state = (item: string): RoadState => rows.find((r) => r.item === item)?.state ?? "unknown";
  return { mughal_road: state("mughal_road"), rail_parcel: state("rail_parcel") };
}

// The answer is kept in memory for 15 s. Each read is a transaction to the
// database in Mumbai (about 0.5 s from the app's region), and every advice
// request needs it. Both tables are public and read the same for every
// caller (RLS: road_status for all; official updates where deleted_at is
// null, which listActiveUpdates asks for anyway), so one copy serves all.
// Any change through this server (road status, or an official update added,
// edited or deleted) clears it at once; another replica sees it within 15 s.
export const ROAD_STATUS_CACHE_MS = 15_000;
let cache: { at: number; value: RoadStatus } | null = null;

export function clearRoadStatusCache(): void {
  cache = null;
}

// For the advice: the admin-set road and rail status, plus the NH-44 zones a
// police or TCU closure in force says are shut.
export async function getRoadStatus(db: Db, now = Date.now()): Promise<RoadStatus> {
  if (cache && now - cache.at >= 0 && now - cache.at < ROAD_STATUS_CACHE_MS) return cache.value;
  const [rows, updates] = await Promise.all([listRoadStatus(db), listActiveUpdates(db, {})]);
  const value = { ...toRoadStatus(rows), nh44_closed: closedZones(updates) };
  cache = { at: now, value };
  return value;
}
