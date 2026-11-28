import "server-only";
// Every path the openapi module answers. Handlers: openapi.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { openapiController as c } from "./openapi.controller";

export const openapiRoutes = defineRoutes({
  "/api/openapi.json": { GET: c.spec },
  "/api/v1/openapi.json": { GET: c.spec },
  "/api/docs": { GET: c.docsPage },
});
