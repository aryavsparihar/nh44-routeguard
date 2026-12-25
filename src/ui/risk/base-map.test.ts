import { readFileSync } from "node:fs";
import type { StyleSpecification } from "maplibre-gl";
import { describe, expect, it } from "vitest";
import { withoutBorders } from "./base-map";

const line = (id: string, from: string) => ({ id, type: "line" as const, source: "openmaptiles", "source-layer": from });
const text = (id: string, from: string) => ({ id, type: "symbol" as const, source: "openmaptiles", "source-layer": from });

// The layer names OpenFreeMap's "positron" style uses (25 Dec 2026).
const style: StyleSpecification = {
  version: 8,
  sources: { openmaptiles: { type: "vector", url: "https://tiles.openfreemap.org/planet" } },
  layers: [
    { id: "background", type: "background" },
    line("waterway", "waterway"),
    line("highway_minor", "transportation"),
    line("boundary_3", "boundary"),
    line("boundary_2", "boundary"),
    line("boundary_disputed", "boundary"),
    text("highway-name-major", "transportation_name"),
    text("label_other", "place"),
    text("label_village", "place"),
    text("label_town", "place"),
    text("label_state", "place"),
    text("label_city", "place"),
    text("label_city_capital", "place"),
    text("label_country_3", "place"),
    text("label_country_2", "place"),
    text("label_country_1", "place"),
    text("label_something_new", "place"),
  ],
};

describe("base map without borders", () => {
  it("drops every border line and every state, region and country name", () => {
    expect(withoutBorders(undefined, style).layers.map((l) => l.id)).toEqual([
      "background",
      "waterway",
      "highway_minor",
      "highway-name-major",
      "label_village",
      "label_town",
      "label_city",
      "label_city_capital",
    ]);
  });

  it("keeps the rest of the style and leaves the original alone", () => {
    const before = style.layers.length;
    const out = withoutBorders(undefined, style);
    expect(out.sources).toEqual(style.sources);
    expect(style.layers).toHaveLength(before);
  });

  it("is switched on in the map", () => {
    expect(readFileSync("src/ui/risk/RiskMap.tsx", "utf8")).toContain("transformStyle: withoutBorders");
  });
});
