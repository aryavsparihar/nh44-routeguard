import "server-only";
// The health module's HTTP handlers. Paths are in health.routes.ts.
import { getDb } from "@/src/server/db";
import { latestRunAt } from "@/src/server/health/health.repository";
import { ServiceUnavailableError } from "@/src/server/http/errors";
import { ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { dataAgeMinutes, isStale, STALE_AFTER_MINUTES } from "@/src/shared/freshness";

const UNREACHABLE = "The database is not reachable right now. Try again soon.";

// GET /api/v1/health: liveness. "The server is up." No database call, so it
// stays fast and works even when Supabase is down. Readiness (database
// reachable, data age) is /api/v1/health/ready.
const live = withApi({ access: "public" }, async () => {
  return ok({ status: "ok" }, { headers: { "Cache-Control": "no-store" } });
});

// GET /api/v1/health/ready: readiness. "The server can reach the database,
// and here is how old the risk scores are." 503 problem+json when the
// database can't be reached (or isn't set up). Old data is still a 200 with
// stale: true, because the app keeps working and shows the stale banner.
//
// Used to warm the app up before the demo and by the post-deploy smoke test.
// It is NOT the Container Apps readiness probe: a Supabase hiccup would then
// take every replica out of service (docs/decisions.md, A7).
const ready = withApi({ access: "public" }, async ({ log }) => {
  const db = await getDb().catch(() => {
    throw new ServiceUnavailableError(UNREACHABLE);
  });
  const { runAt, failed } = await latestRunAt(db);
  if (failed) {
    log.warn({ check: "database" }, "readiness check failed");
    throw new ServiceUnavailableError(UNREACHABLE);
  }

  const age = runAt ? dataAgeMinutes(runAt) : null;
  return ok(
    {
      status: "ready",
      database: "ok",
      last_run_at: runAt?.toISOString() ?? null,
      data_age_minutes: age,
      stale: isStale(age),
      stale_after_minutes: STALE_AFTER_MINUTES,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
});

export const healthController = { live, ready };
