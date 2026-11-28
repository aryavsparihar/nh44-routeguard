import "server-only";
// Every path the zones module answers. Handlers: zones.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { zonesController as c } from "./zones.controller";

export const zonesRoutes = defineRoutes({
  "/api/v1/zones": { GET: c.zones },
});
