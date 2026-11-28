import "server-only";
// Every path the model module answers. Handlers: model.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { modelController as c } from "./model.controller";

export const modelRoutes = defineRoutes({
  "/api/v1/model": { GET: c.card },
});
