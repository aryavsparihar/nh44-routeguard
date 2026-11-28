// /api/v1/zones: see src/server/zones/zones.routes.ts and zones.controller.ts.
import { zonesRoutes } from "@/src/server/zones/zones.routes";

export const { GET, POST, PUT, PATCH, DELETE } = zonesRoutes["/api/v1/zones"];
