// /api/v1/push/subscriptions: see src/server/push/push.routes.ts and push.controller.ts.
import { pushRoutes } from "@/src/server/push/push.routes";

export const { GET, POST, PUT, PATCH, DELETE } = pushRoutes["/api/v1/push/subscriptions"];
