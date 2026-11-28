import "server-only";
// Every path the audit-log module answers. Handlers: audit-log.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { auditLogController as c } from "./audit-log.controller";

export const auditLogRoutes = defineRoutes({
  "/api/v1/admin/audit-log": { GET: c.listEntries },
});
