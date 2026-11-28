import "server-only";
// Every path the risk module answers. Handlers: risk.controller.ts.
import { defineRoutes } from "@/src/server/http/router";
import { riskController as c } from "./risk.controller";

export const riskRoutes = defineRoutes({
  "/api/v1/risk": { GET: c.getRisk },
  "/api/v1/risk/hexes": { GET: c.getHexes },
  "/api/v1/risk/summary": { GET: c.getSummary },
  "/api/v1/risk/replays": { GET: c.replays },
  "/api/v1/risk/replays/[id]": { GET: c.replay },
});
