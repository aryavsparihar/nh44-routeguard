// /api/docs: see src/server/openapi/openapi.routes.ts and openapi.controller.ts.
import { openapiRoutes } from "@/src/server/openapi/openapi.routes";

export const { GET, POST, PUT, PATCH, DELETE } = openapiRoutes["/api/docs"];
