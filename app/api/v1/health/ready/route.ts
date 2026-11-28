// /api/v1/health/ready: see src/server/health/health.routes.ts and health.controller.ts.
import { healthRoutes } from "@/src/server/health/health.routes";

export const { GET, POST, PUT, PATCH, DELETE } = healthRoutes["/api/v1/health/ready"];
