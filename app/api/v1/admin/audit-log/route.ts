// /api/v1/admin/audit-log: see src/server/audit-log/audit-log.routes.ts and audit-log.controller.ts.
import { auditLogRoutes } from "@/src/server/audit-log/audit-log.routes";

export const { GET, POST, PUT, PATCH, DELETE } = auditLogRoutes["/api/v1/admin/audit-log"];
