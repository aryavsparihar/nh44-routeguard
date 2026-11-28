import "server-only";
// Every path the fleet module answers. Handlers: fleet.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { fleetController as c } from "./fleet.controller";

export const fleetRoutes = defineRoutes({
  "/api/v1/agents/drivers": { GET: c.drivers },
  "/api/v1/agents/drivers/[driverId]/vouch": { POST: c.vouch },
  "/api/v1/agents/invites": { GET: c.invites, POST: c.invite },
  "/api/v1/agents/invites/accept": { POST: c.accept },
});
