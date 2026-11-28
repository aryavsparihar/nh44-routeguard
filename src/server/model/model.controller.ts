import "server-only";
// The model module's HTTP handler. Paths are in model.routes.ts.
import { ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { modelCard } from "@/src/server/model/model-card";

// GET /api/v1/model: the model card and the backtest results (BUILD_PROMPT
// section 6, P1). Public. Both come from files in the repo, so they only
// change with a deploy; caching for 5 minutes is safe.
const card = withApi({ access: "public" }, async () =>
  ok(modelCard(), { headers: { "Cache-Control": "public, max-age=300" } }),
);

export const modelController = { card };
