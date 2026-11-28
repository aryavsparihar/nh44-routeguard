// /api/v1/reports/[id]/confirm: see src/server/reports/reports.routes.ts and reports.controller.ts.
import { reportsRoutes } from "@/src/server/reports/reports.routes";

export const { GET, POST, PUT, PATCH, DELETE } = reportsRoutes["/api/v1/reports/[id]/confirm"];
