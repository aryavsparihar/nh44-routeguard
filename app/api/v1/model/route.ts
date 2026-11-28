// /api/v1/model: see src/server/model/model.routes.ts and model.controller.ts.
import { modelRoutes } from "@/src/server/model/model.routes";

export const { GET, POST, PUT, PATCH, DELETE } = modelRoutes["/api/v1/model"];
