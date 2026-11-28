// /api/v1/admin/official-updates/[id]: see src/server/official-updates/official-updates.routes.ts and official-updates.controller.ts.
import { officialUpdatesRoutes } from "@/src/server/official-updates/official-updates.routes";

export const { GET, POST, PUT, PATCH, DELETE } = officialUpdatesRoutes["/api/v1/admin/official-updates/[id]"];
