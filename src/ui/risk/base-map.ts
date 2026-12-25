import type { StyleSpecification } from "maplibre-gl";

// What we keep from the base map's place names: towns only. State, region
// and country names and every border line are left out, because the
// OpenStreetMap ones don't match the boundaries India's official maps show,
// and this app doesn't need them. A keep list, so a new kind of place label
// in the base map stays hidden until someone adds it here.
const PLACE_LAYERS = new Set(["label_city", "label_city_capital", "label_town", "label_village"]);

// MapLibre's transformStyle: runs on the downloaded style before anything
// is drawn, so the removed names never flash up.
export function withoutBorders(_previous: StyleSpecification | undefined, next: StyleSpecification): StyleSpecification {
  return {
    ...next,
    layers: next.layers.filter((layer) => {
      const from = "source-layer" in layer ? layer["source-layer"] : undefined;
      if (from === "boundary") return false;
      return from !== "place" || PLACE_LAYERS.has(layer.id);
    }),
  };
}
