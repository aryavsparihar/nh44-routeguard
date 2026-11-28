// /api/v1/risk/replays/[id]: see src/server/risk/risk.routes.ts and risk.controller.ts.
import { riskRoutes } from "@/src/server/risk/risk.routes";

export const { GET, POST, PUT, PATCH, DELETE } = riskRoutes["/api/v1/risk/replays/[id]"];
