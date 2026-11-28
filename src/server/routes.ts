import "server-only";
// The whole API in one place: each module's router. A module has one
// controller (<module>.controller.ts, all its handlers) and one router
// (<module>.routes.ts, every path it answers). Every /api/* request comes in
// through app/api/[...path]/route.ts, and `api` below finds its route in
// these routers (src/server/http/router.ts).
//
// app/api/routes.test.ts checks this list against the modules on disk, and
// the OpenAPI test checks it against the API docs.
import { dispatch, type Method } from "./http/router";
import type { ApiHandler, Params } from "./http/with-api";
import { aadhaarRoutes } from "./aadhaar/aadhaar.routes";
import { adviceRoutes } from "./advice/advice.routes";
import { auditLogRoutes } from "./audit-log/audit-log.routes";
import { fallbackRoutes } from "./fallback/fallback.routes";
import { fleetRoutes } from "./fleet/fleet.routes";
import { healthRoutes } from "./health/health.routes";
import { incidentsRoutes } from "./incidents/incidents.routes";
import { jobsRoutes } from "./jobs/jobs.routes";
import { modelRoutes } from "./model/model.routes";
import { officialUpdatesRoutes } from "./official-updates/official-updates.routes";
import { openapiRoutes } from "./openapi/openapi.routes";
import { pushRoutes } from "./push/push.routes";
import { reportsRoutes } from "./reports/reports.routes";
import { riskRoutes } from "./risk/risk.routes";
import { roadStatusRoutes } from "./road-status/road-status.routes";
import { shipmentsRoutes } from "./shipments/shipments.routes";
import { usersRoutes } from "./users/users.routes";
import { zonesRoutes } from "./zones/zones.routes";

export const MODULE_ROUTERS = {
  aadhaar: aadhaarRoutes,
  advice: adviceRoutes,
  "audit-log": auditLogRoutes,
  fallback: fallbackRoutes,
  fleet: fleetRoutes,
  health: healthRoutes,
  incidents: incidentsRoutes,
  jobs: jobsRoutes,
  model: modelRoutes,
  "official-updates": officialUpdatesRoutes,
  openapi: openapiRoutes,
  push: pushRoutes,
  reports: reportsRoutes,
  risk: riskRoutes,
  "road-status": roadStatusRoutes,
  shipments: shipmentsRoutes,
  users: usersRoutes,
  zones: zonesRoutes,
} as const;

// The handlers app/api/[...path]/route.ts exports: GET, POST, PUT, PATCH and
// DELETE for every path above.
export const api = dispatch(Object.values(MODULE_ROUTERS));

// The five method handlers of one router path, e.g. routeAt("/api/v1/me").
// For tests, which call a route's handlers directly with their own params.
export function routeAt(path: string) {
  for (const router of Object.values(MODULE_ROUTERS)) {
    const handlers = (router as Record<string, Record<Method, unknown>>)[path];
    if (handlers) return handlers as Record<Method, ApiHandler<Params>>;
  }
  throw new Error(`No router has ${path}`);
}
