import "server-only";
// The zones module's HTTP handler. Paths are in zones.routes.ts.
import { cachedFor } from "@/src/server/cache/memory";
import { getDb } from "@/src/server/db";
import { list } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { listZones } from "@/src/server/zones/zones.repository";

// GET /api/v1/zones: the six NH-44 zones, Jammu to Srinagar. Public.
// The names are the English place names; the screens translate the rest.
// Every caller may read every zone (RLS "Public read zones"), so each server
// instance keeps the list in memory for an hour (src/server/cache/memory.ts).
export const ZONES_CACHE_MS = 60 * 60 * 1000;

const zones = withApi({ access: "public" }, async () => {
  const rows = await cachedFor("zones", ZONES_CACHE_MS, async () => listZones(await getDb()));
  return list(rows, { count: rows.length, next_cursor: null }, {
    // Zones change only with a migration.
    headers: { "Cache-Control": "public, max-age=3600" },
  });
});

export const zonesController = { zones };
