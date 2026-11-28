import "server-only";
// Every path the reports module answers. Handlers: reports.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { reportsController as c } from "./reports.controller";

export const reportsRoutes = defineRoutes({
  "/api/v1/reports": { GET: c.list, POST: c.create },
  "/api/v1/reports/[id]/confirm": { POST: c.confirm },
  "/api/v1/reports/[id]/flag": { POST: c.flag },
  "/api/v1/reports/[id]/photo": { GET: c.photo },
  "/api/v1/admin/reports": { GET: c.adminList },
  "/api/v1/admin/reports/[id]": { PATCH: c.moderate },
});
