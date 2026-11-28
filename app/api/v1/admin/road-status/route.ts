// /api/v1/admin/road-status: see src/server/road-status/road-status.routes.ts and road-status.controller.ts.
import { roadStatusRoutes } from "@/src/server/road-status/road-status.routes";

export const { GET, POST, PUT, PATCH, DELETE } = roadStatusRoutes["/api/v1/admin/road-status"];
