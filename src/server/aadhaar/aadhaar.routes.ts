import "server-only";
// Every path the aadhaar module answers. Handlers: aadhaar.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { aadhaarController as c } from "./aadhaar.controller";

export const aadhaarRoutes = defineRoutes({
  "/api/v1/verify/aadhaar-qr": { POST: c.verifyQr },
});
