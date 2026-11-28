// /api/v1/advice: see src/server/advice/advice.routes.ts and advice.controller.ts.
import { adviceRoutes } from "@/src/server/advice/advice.routes";

export const { GET, POST, PUT, PATCH, DELETE } = adviceRoutes["/api/v1/advice"];
