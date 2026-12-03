import "server-only";
// The incidents module's HTTP handler. Paths are in incidents.routes.ts.
import { cachedFor } from "@/src/server/cache/memory";
import { getDb } from "@/src/server/db";
import { readQuery } from "@/src/server/http/body";
import { list } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { listVerifiedIncidents } from "@/src/server/incidents/incidents.repository";
import { incidentCursor, incidentsQuery } from "@/src/server/incidents/incidents.schemas";

// GET /api/v1/incidents?zone=&limit=&cursor=: verified past closures on
// NH-44, newest first (data/incidents.csv after checking). Public.
// Only verified rows are listed, and every caller may read those, so each
// server instance keeps a page in memory for 5 minutes, as long as browsers
// may keep it (Cache-Control below; src/server/cache/memory.ts).
export const INCIDENTS_CACHE_MS = 5 * 60 * 1000;

const listIncidents = withApi({ access: "public" }, async ({ req }) => {
  const query = readQuery(req, incidentsQuery);
  // The key is built from the checked query values, never the raw URL.
  const key = `incidents:${query.zone ?? "all"}:${query.limit}:${query.cursor ? `${query.cursor.date}_${query.cursor.id}` : ""}`;
  const rows = await cachedFor(key, INCIDENTS_CACHE_MS, async () =>
    listVerifiedIncidents(await getDb(), {
      zone: query.zone,
      limit: query.limit,
      after: query.cursor,
    }),
  );
  const page = rows.slice(0, query.limit);
  const more = rows.length > query.limit;
  return list(
    page,
    { count: page.length, next_cursor: more ? incidentCursor(page[page.length - 1]) : null },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
});

export const incidentsController = { listIncidents };
