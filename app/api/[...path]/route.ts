// /api/[...path]: see src/server/fallback/fallback.routes.ts and fallback.controller.ts.
import { fallbackRoutes } from "@/src/server/fallback/fallback.routes";

export const { GET, POST, PUT, PATCH, DELETE } = fallbackRoutes["/api/[...path]"];
