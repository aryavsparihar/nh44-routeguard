import "server-only";
// Every path the fallback module answers. Handlers: fallback.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { fallbackController as c } from "./fallback.controller";

export const fallbackRoutes = defineRoutes({
  "/api/[...path]": { GET: c.notFound, POST: c.notFound, PUT: c.notFound, PATCH: c.notFound, DELETE: c.notFound },
});
