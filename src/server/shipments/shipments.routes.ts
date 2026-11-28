import "server-only";
// Every path the shipments module answers. Handlers: shipments.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { shipmentsController as c } from "./shipments.controller";

export const shipmentsRoutes = defineRoutes({
  "/api/v1/shipments": { GET: c.board, POST: c.create },
  "/api/v1/shipments/[id]": { GET: c.show, PATCH: c.update },
  "/api/v1/shipments/[id]/location": { POST: c.addLocation },
});
