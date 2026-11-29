// Which NH-44 zones a police or TCU update says are closed right now, from
// the updates still in force (GET /api/v1/official-updates). The advisor
// uses it so it never says "send now" while an official closure is in force
// on the route. Runs on the server and on the phone (offline advice).
//
// Updates are applied oldest first: a closure closes its zone (or the whole
// road when it has no zone), a later "reopened" opens it again. One-way
// traffic and advisories leave the road open.
export type UpdateLike = { zone_id: number | null; kind: string; issued_at: string | Date };

const ALL_ZONES = [1, 2, 3, 4, 5, 6];

export function closedZones(updates: readonly UpdateLike[]): number[] {
  const closed = new Set<number>();
  const time = (u: UpdateLike) => new Date(u.issued_at).getTime();
  for (const u of [...updates].sort((a, b) => time(a) - time(b))) {
    if (u.kind !== "closure" && u.kind !== "reopened") continue;
    const zones = u.zone_id === null ? ALL_ZONES : [u.zone_id];
    for (const z of zones) {
      if (u.kind === "closure") closed.add(z);
      else closed.delete(z);
    }
  }
  return [...closed].sort((a, b) => a - b);
}
