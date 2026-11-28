import "server-only";
// Every path the health module answers. Handlers: health.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { healthController as c } from "./health.controller";

export const healthRoutes = defineRoutes({
  "/api/v1/health": { GET: c.live },
  "/api/v1/health/ready": { GET: c.ready },
});
