// /api/v1/me/realtime-token: see src/server/users/users.routes.ts and users.controller.ts.
import { usersRoutes } from "@/src/server/users/users.routes";

export const { GET, POST, PUT, PATCH, DELETE } = usersRoutes["/api/v1/me/realtime-token"];
