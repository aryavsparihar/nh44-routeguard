import { describe, expect, it } from "vitest";
import { closedZones } from "./closures";

const at = (h: number) => `2026-11-29T0${h}:00:00Z`;

describe("closedZones", () => {
  it("lists the zones a closure in force shuts", () => {
    expect(closedZones([{ zone_id: 2, kind: "closure", issued_at: at(1) }])).toEqual([2]);
  });

  it("opens a zone again when a later update says it reopened", () => {
    expect(
      closedZones([
        { zone_id: 2, kind: "reopened", issued_at: at(3) },
        { zone_id: 2, kind: "closure", issued_at: at(1) },
      ]),
    ).toEqual([]);
    expect(
      closedZones([
        { zone_id: 2, kind: "reopened", issued_at: at(1) },
        { zone_id: 2, kind: "closure", issued_at: at(3) },
      ]),
    ).toEqual([2]);
  });

  it("closes every zone for a closure of the whole road, and ignores one-way and advisories", () => {
    expect(closedZones([{ zone_id: null, kind: "closure", issued_at: at(1) }])).toEqual([1, 2, 3, 4, 5, 6]);
    expect(
      closedZones([
        { zone_id: 4, kind: "one_way", issued_at: at(1) },
        { zone_id: 5, kind: "advisory", issued_at: at(2) },
      ]),
    ).toEqual([]);
  });
});
