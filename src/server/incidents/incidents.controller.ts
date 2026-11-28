import "server-only";
// The incidents module's HTTP handler. Paths are in incidents.routes.ts.
import { getDb } from "@/src/server/db";
import { readQuery } from "@/src/server/http/body";
import { list } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { listVerifiedIncidents } from "@/src/server/incidents/incidents.repository";
import { incidentCursor, incidentsQuery } from "@/src/server/incidents/incidents.schemas";

// GET /api/v1/incidents?zone=&limit=&cursor=: verified past closures on
// NH-44, newest first (data/incidents.csv after checking). Public.
const listIncidents = withApi({ access: "public" }, async ({ req }) => {
  const query = readQuery(req, incidentsQuery);
  const rows = await listVerifiedIncidents(await getDb(), {
    zone: query.zone,
    limit: query.limit,
    after: query.cursor,
  });
  const page = rows.slice(0, query.limit);
  const more = rows.length > query.limit;
  return list(
    page,
    { count: page.length, next_cursor: more ? incidentCursor(page[page.length - 1]) : null },
    { headers: { "Cache-Control": "public, max-age=300" } },
  );
});

export const incidentsController = { listIncidents };
