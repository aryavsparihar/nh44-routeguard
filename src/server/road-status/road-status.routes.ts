import "server-only";
// Every path the road-status module answers. Handlers: road-status.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { roadStatusController as c } from "./road-status.controller";

export const roadStatusRoutes = defineRoutes({
  "/api/v1/road-status": { GET: c.getStatus },
  "/api/v1/admin/road-status": { PATCH: c.setStatus },
});
