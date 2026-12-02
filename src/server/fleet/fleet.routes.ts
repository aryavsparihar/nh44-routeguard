import "server-only";
// Every path the fleet module answers. Handlers: fleet.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { fleetController as c } from "./fleet.controller";

export const fleetRoutes = defineRoutes({
  "/api/v1/agents/drivers": { GET: c.drivers },
  "/api/v1/agents/drivers/[driverId]": { DELETE: c.remove },
  "/api/v1/agents/drivers/[driverId]/vouch": { POST: c.vouch },
  "/api/v1/agents/invites": { GET: c.invites, POST: c.invite },
  "/api/v1/agents/invites/accept": { POST: c.accept },
  "/api/v1/agents/invites/[id]": { DELETE: c.revoke },
  "/api/v1/agents/requests": { GET: c.requests, POST: c.request },
  "/api/v1/agents/requests/[id]": { DELETE: c.cancel },
  "/api/v1/me/agent": { DELETE: c.leave },
  "/api/v1/me/fleet-requests": { GET: c.myFleetRequests },
  "/api/v1/me/fleet-requests/[id]": { POST: c.answer },
});
