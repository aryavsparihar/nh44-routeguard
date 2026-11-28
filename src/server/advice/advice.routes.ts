import "server-only";
// Every path the advice module answers. Handlers: advice.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { adviceController as c } from "./advice.controller";

export const adviceRoutes = defineRoutes({
  "/api/v1/advice": { POST: c.advise },
});
