// /api/v1/verify/aadhaar-qr: see src/server/aadhaar/aadhaar.routes.ts and aadhaar.controller.ts.
import { aadhaarRoutes } from "@/src/server/aadhaar/aadhaar.routes";

export const { GET, POST, PUT, PATCH, DELETE } = aadhaarRoutes["/api/v1/verify/aadhaar-qr"];
