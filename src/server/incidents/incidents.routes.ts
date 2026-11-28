import "server-only";
// Every path the incidents module answers. Handlers: incidents.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { incidentsController as c } from "./incidents.controller";

export const incidentsRoutes = defineRoutes({
  "/api/v1/incidents": { GET: c.listIncidents },
});
