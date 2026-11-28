// Every /api/* request comes in here. src/server/routes.ts lists each
// module's router; each module keeps its paths in <module>.routes.ts and its
// handlers in <module>.controller.ts.
import { api } from "@/src/server/routes";

export const { GET, POST, PUT, PATCH, DELETE } = api;
