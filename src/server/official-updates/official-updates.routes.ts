import "server-only";
// Every path the official-updates module answers. Handlers: official-updates.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { officialUpdatesController as c } from "./official-updates.controller";

export const officialUpdatesRoutes = defineRoutes({
  "/api/v1/official-updates": { GET: c.listInForce },
  "/api/v1/admin/official-updates": { GET: c.listHistory, POST: c.createUpdate },
  "/api/v1/admin/official-updates/[id]": { PATCH: c.editUpdate, DELETE: c.deleteUpdate },
});
