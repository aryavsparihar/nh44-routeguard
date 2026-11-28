// /api/v1/shipments/[id]: see src/server/shipments/shipments.routes.ts and shipments.controller.ts.
import { shipmentsRoutes } from "@/src/server/shipments/shipments.routes";

export const { GET, POST, PUT, PATCH, DELETE } = shipmentsRoutes["/api/v1/shipments/[id]"];
