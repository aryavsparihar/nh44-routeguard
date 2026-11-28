import "server-only";
// Every path the push module answers. Handlers: push.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { pushController as c } from "./push.controller";

export const pushRoutes = defineRoutes({
  "/api/v1/push/subscriptions": { GET: c.listMine, POST: c.subscribe, DELETE: c.unsubscribe },
});
