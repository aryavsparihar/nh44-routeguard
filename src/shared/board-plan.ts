// What the shipment board works out on the phone from the shipments it
// already has (Round 1 PPT slides 6, 11 and 13). No API change, nothing
// stored, works offline on the saved copy.
//
//   shipmentDelay  feature 6, "last seen, ETA, delay": how late a truck is
//                  against the ETA its agent set, else the delay the advice
//                  gave when it was saved.
//   slotOrder      "rail and CA slots go to the lots that would spoil
//                  first": waiting lots by today's priority score
//                  (spoilage x value, src/shared/priority.ts).
//   routeZones     "push alerts to drivers whose route crosses a zone": the
//                  zones on the routes of your trucks still to travel.
import type { Shipment } from "./api-types";
import { daysSincePicking } from "./days";
import type { Advice } from "./decide";
import { ASSUMPTIONS, priorityFor, type Destination, type Priority, type Variety } from "./priority";

const HOUR_MS = 3_600_000;

export type Delay =
  // Past the expected arrival and not delivered: whole hours late (0 = less
  // than an hour).
  | { kind: "late"; hours: number }
  // The delay the advice gave when the shipment was saved.
  | { kind: "advice"; code: Advice["delay_code"]; hours: number | null }
  | null;

// The saved advice still describes the trip only while the truck follows
// that plan. Once it is stuck, on the rail or diverted, "no delay expected"
// from before it left would contradict its status, so only the ETA counts.
const ON_PLAN: ReadonlySet<Shipment["status"]> = new Set(["planned", "holding", "moving"]);

// Nothing for a delivered truck, or one with neither an ETA in the past nor
// saved advice that still applies.
export function shipmentDelay(s: Pick<Shipment, "status" | "eta" | "advice">, now: number): Delay {
  if (s.status === "delivered") return null;
  if (s.eta) {
    const late = now - Date.parse(s.eta);
    if (Number.isFinite(late) && late > 0) return { kind: "late", hours: Math.floor(late / HOUR_MS) };
  }
  if (ON_PLAN.has(s.status) && s.advice?.delay_code)
    return { kind: "advice", code: s.advice.delay_code, hours: s.advice.delay_hours ?? null };
  return null;
}

// Lots still at the orchard or in a store (planned or holding) compete for
// the same rail and cold-store slots.
const WAITING: ReadonlySet<Shipment["status"]> = new Set(["planned", "holding"]);

export type Ranked = { shipment: Shipment; priority: Priority; days: number };

// Waiting lots, the most urgent first: highest priority score today, then
// the older harvest, then the truck saved first. Lots with a variety or
// destination we don't know are left out rather than guessed.
export function slotOrder(shipments: Shipment[], now = new Date()): Ranked[] {
  const ranked: Ranked[] = [];
  for (const s of shipments) {
    if (!WAITING.has(s.status) || !(s.variety in ASSUMPTIONS.varieties)) continue;
    const days = Math.min(120, Math.max(0, daysSincePicking(s.harvest_date, now)));
    if (!Number.isFinite(days)) continue;
    ranked.push({ shipment: s, priority: priorityFor({ variety: s.variety as Variety, days_since_picking: days, tonnes: s.tonnes }), days });
  }
  return ranked.sort(
    (a, b) =>
      b.priority.score - a.priority.score ||
      a.shipment.harvest_date.localeCompare(b.shipment.harvest_date) ||
      a.shipment.created_at.localeCompare(b.shipment.created_at),
  );
}

// Trucks that are on NH-44 or still to go on it.
const ON_OR_BEFORE_ROAD: ReadonlySet<Shipment["status"]> = new Set(["planned", "holding", "moving", "stuck"]);

// The zones on the routes of these shipments, sorted, each once.
export function routeZones(shipments: Pick<Shipment, "status" | "destination">[]): number[] {
  const zones = new Set<number>();
  for (const s of shipments) {
    if (!ON_OR_BEFORE_ROAD.has(s.status)) continue;
    const dest = ASSUMPTIONS.destinations[s.destination as Destination];
    if (!dest) continue;
    for (const z of dest.zones) zones.add(z);
  }
  return [...zones].sort((a, b) => a - b);
}
