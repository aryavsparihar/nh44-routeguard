import "server-only";
// Every path the users module answers. Handlers: users.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { usersController as c } from "./users.controller";

export const usersRoutes = defineRoutes({
  "/api/v1/me": { GET: c.showMe, PATCH: c.editMe, DELETE: c.closeAccount },
  "/api/v1/me/onboarding": { POST: c.finishOnboarding },
  "/api/v1/me/realtime-token": { GET: c.realtimeToken },
  "/api/v1/admin/users": { GET: c.listForAdmin },
  "/api/v1/admin/users/[id]/review": { POST: c.review },
  "/api/v1/admin/users/[id]/role": { PATCH: c.setRole },
  "/api/v1/admin/users/[id]/aadhaar-release": { POST: c.releaseAadhaar },
});
