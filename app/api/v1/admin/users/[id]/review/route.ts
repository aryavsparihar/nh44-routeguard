// /api/v1/admin/users/[id]/review: see src/server/users/users.routes.ts and users.controller.ts.
import { usersRoutes } from "@/src/server/users/users.routes";

export const { GET, POST, PUT, PATCH, DELETE } = usersRoutes["/api/v1/admin/users/[id]/review"];
