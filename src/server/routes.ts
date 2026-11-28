import "server-only";
// The whole API in one place: each module's router. A module has one
// controller (<module>.controller.ts, all its handlers) and one router
// (<module>.routes.ts, every path it answers). Next.js finds a route by its
// folder, so each path also has a one-line app/api/.../route.ts that hands
// it to the router listed here (src/server/http/router.ts).
//
// app/api/routes.test.ts checks this list against the route files, and the
// OpenAPI test checks it against the API docs.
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
