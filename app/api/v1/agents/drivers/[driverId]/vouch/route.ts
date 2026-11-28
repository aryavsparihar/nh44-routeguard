// /api/v1/agents/drivers/[driverId]/vouch: see src/server/fleet/fleet.routes.ts and fleet.controller.ts.
import { fleetRoutes } from "@/src/server/fleet/fleet.routes";

export const { GET, POST, PUT, PATCH, DELETE } = fleetRoutes["/api/v1/agents/drivers/[driverId]/vouch"];
