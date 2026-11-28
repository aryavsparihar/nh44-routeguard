// /api/v1/internal/jobs/run: see src/server/jobs/jobs.routes.ts and jobs.controller.ts.
import { jobsRoutes } from "@/src/server/jobs/jobs.routes";

export const { GET, POST, PUT, PATCH, DELETE } = jobsRoutes["/api/v1/internal/jobs/run"];
