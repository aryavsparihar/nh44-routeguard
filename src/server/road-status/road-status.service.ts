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

// For the advice: the admin-set road and rail status, plus the NH-44 zones a
// police or TCU closure in force says are shut.
export async function getRoadStatus(db: Db): Promise<RoadStatus> {
  const [rows, updates] = await Promise.all([listRoadStatus(db), listActiveUpdates(db, {})]);
  return { ...toRoadStatus(rows), nh44_closed: closedZones(updates) };
}
