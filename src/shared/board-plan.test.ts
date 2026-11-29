import { describe, expect, it } from "vitest";
import type { Shipment } from "./api-types";
import { routeZones, shipmentDelay, slotOrder } from "./board-plan";

const NOW = Date.parse("2026-11-29T06:00:00Z"); // 11:30 in India, 29 Nov

function ship(over: Partial<Shipment>): Shipment {
  return {
    id: "s",
    agent_id: "user_agent",
    created_by: "user_agent",
    driver_id: null,
    driver_name: null,
    truck_number: null,
    truck_type: "heavy",
    variety: "delicious",
    tonnes: 10,
    harvest_date: "2026-11-25",
    cold_stored: false,
    origin: null,
    destination: "azadpur",
    status: "planned",
    advice: null,
    eta: null,
    last_seen_at: null,
    last_lat: null,
    last_lng: null,
    is_demo: false,
    created_at: "2026-11-28T10:00:00Z",
    updated_at: "2026-11-28T10:00:00Z",
    ...over,
  };
}

const holdAdvice = { delay_code: "hold", delay_hours: 6 } as unknown as Shipment["advice"];

describe("shipmentDelay", () => {
  it("counts whole hours past the ETA while the truck isn't delivered", () => {
    expect(shipmentDelay(ship({ status: "stuck", eta: "2026-11-29T01:30:00Z" }), NOW)).toEqual({ kind: "late", hours: 4 });
    expect(shipmentDelay(ship({ status: "moving", eta: "2026-11-29T05:40:00Z" }), NOW)).toEqual({ kind: "late", hours: 0 });
  });

  it("falls back to the advice's delay when the ETA is still ahead or not set", () => {
    expect(shipmentDelay(ship({ eta: "2026-11-30T00:00:00Z", advice: holdAdvice }), NOW)).toEqual({
      kind: "advice",
      code: "hold",
      hours: 6,
    });
    expect(shipmentDelay(ship({ advice: holdAdvice }), NOW)).toMatchObject({ kind: "advice", code: "hold" });
  });

  it("says nothing for a delivered truck or one with no ETA and no advice", () => {
    expect(shipmentDelay(ship({ status: "delivered", eta: "2026-11-28T00:00:00Z", advice: holdAdvice }), NOW)).toBeNull();
    expect(shipmentDelay(ship({}), NOW)).toBeNull();
  });

  it("doesn't repeat the saved advice once the truck is stuck, on the rail or diverted", () => {
    for (const status of ["stuck", "on_rail", "diverted"] as const) {
      expect(shipmentDelay(ship({ status, advice: holdAdvice }), NOW)).toBeNull();
    }
    expect(shipmentDelay(ship({ status: "moving", advice: holdAdvice }), NOW)).toMatchObject({ kind: "advice" });
  });
});

describe("slotOrder", () => {
  it("puts the waiting lot that would spoil first and is worth most at the top", () => {
    const order = slotOrder(
      [
        ship({ id: "fresh", harvest_date: "2026-11-28", tonnes: 10 }),
        ship({ id: "old", harvest_date: "2026-11-10", tonnes: 10, status: "holding" }),
        ship({ id: "old-small", harvest_date: "2026-11-10", tonnes: 2 }),
        ship({ id: "gone", harvest_date: "2026-11-01", status: "moving" }),
        ship({ id: "railed", harvest_date: "2026-11-01", status: "on_rail" }),
      ],
      new Date(NOW),
    );
    expect(order.map((r) => r.shipment.id)).toEqual(["old", "old-small", "fresh"]);
    expect(order[0].days).toBe(19);
    expect(order[0].priority.score).toBeGreaterThan(order[1].priority.score);
  });

  it("leaves out a lot whose variety it doesn't know", () => {
    expect(slotOrder([ship({ variety: "mystery" })], new Date(NOW))).toEqual([]);
  });
});

describe("routeZones", () => {
  it("lists each zone on the routes of trucks still to travel, once", () => {
    expect(
      routeZones([
        ship({ destination: "parimpora", status: "moving" }),
        ship({ destination: "azadpur", status: "delivered" }),
      ]),
    ).toEqual([6]);
    expect(routeZones([ship({ destination: "azadpur" }), ship({ destination: "parimpora", status: "holding" })])).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
  });

  it("is empty with no trucks on or before the road", () => {
    expect(routeZones([ship({ status: "on_rail" }), ship({ status: "diverted" })])).toEqual([]);
    expect(routeZones([])).toEqual([]);
  });
});
