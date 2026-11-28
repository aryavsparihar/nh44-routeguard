import "server-only";
// Every path the jobs module answers. Handlers: jobs.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { jobsController as c } from "./jobs.controller";

export const jobsRoutes = defineRoutes({
  "/api/v1/internal/jobs/run": { POST: c.runJobs },
  "/api/v1/admin/dead-letters": { GET: c.deadLetters },
});
