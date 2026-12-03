import "server-only";
// The road-status module's HTTP handlers: Mughal Road and the parcel train.
// Paths are in road-status.routes.ts.
import { getDb } from "@/src/server/db";
import { readJson } from "@/src/server/http/body";
import { requireCaller } from "@/src/server/http/guards";
import { list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { listRoadStatus, setRoadStatus } from "@/src/server/road-status/road-status.repository";
import { roadStatusBody } from "@/src/server/road-status/road-status.schemas";
import { clearRoadStatusCache } from "@/src/server/road-status/road-status.service";

// GET /api/v1/road-status: Mughal Road (open to light trucks?) and the
// Budgam–Delhi parcel train (running?), as an admin last set them, with the
// source and the time. Public. The advisor reads it (L14).
const getStatus = withApi({ access: "public" }, async () => {
  const rows = await listRoadStatus(await getDb());
  return list(rows, { count: rows.length, next_cursor: null }, {
    headers: { "Cache-Control": "public, max-age=60" },
  });
});

// PATCH /api/v1/admin/road-status: an admin sets Mughal Road (open for light
// trucks?) or the parcel train (running?) with the link that says so. The
// advice (POST /api/v1/advice) reads it on the next request. Audited.
// Admin only. The public read is GET /api/v1/road-status.
const setStatus = withApi({ access: ["admin"] }, async ({ req, caller, requestId }) => {
  const input = await readJson(req, roadStatusBody);
  const row = await setRoadStatus(await getDb(), requireCaller(caller).userId, input, requestId);
  clearRoadStatusCache(); // the next advice reads the new status
  return ok(row);
});

export const roadStatusController = { getStatus, setStatus };
