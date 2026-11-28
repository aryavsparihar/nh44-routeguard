// /api/v1/incidents: see src/server/incidents/incidents.routes.ts and incidents.controller.ts.
import { incidentsRoutes } from "@/src/server/incidents/incidents.routes";

export const { GET, POST, PUT, PATCH, DELETE } = incidentsRoutes["/api/v1/incidents"];
