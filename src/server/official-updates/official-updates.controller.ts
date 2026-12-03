import "server-only";
// The official-updates module's HTTP handlers: police and TCU updates TCU
// copies in, public reads and TCU's edits. Paths are in official-updates.routes.ts.
import { getDb } from "@/src/server/db";
import { readJson, readQuery } from "@/src/server/http/body";
import { NotFoundError } from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { clearRoadStatusCache } from "@/src/server/road-status/road-status.service";
import { created, list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import {
  insertUpdate,
  listActiveUpdates,
  listAllUpdates,
  replaceUpdate,
  softDeleteUpdate,
} from "@/src/server/official-updates/official-updates.repository";
import {
  adminUpdatesQuery,
  createUpdateBody,
  deleteUpdateBody,
  editUpdateBody,
  publicUpdatesQuery,
  updateCursor,
  updateId,
} from "@/src/server/official-updates/official-updates.schemas";

function checkId(id: string): string {
  // A malformed id can't match any row.
  if (!updateId.safeParse(id).success) throw new NotFoundError("No official update with this id.");
  return id;
}

// GET /api/v1/official-updates?zone=: updates TCU copied from police or TCU
// advisories, still in force, each with its source link. Public. Writing
// them is TCU only (/api/v1/admin/official-updates).
const listInForce = withApi({ access: "public" }, async ({ req }) => {
  const { zone } = readQuery(req, publicUpdatesQuery);
  const rows = await listActiveUpdates(await getDb(), { zone });
  // Short cache: a closure should reach people within a minute.
  return list(rows, { count: rows.length, next_cursor: null }, {
    headers: { "Cache-Control": "public, max-age=30" },
  });
});

// GET  /api/v1/admin/official-updates: every version, deleted ones too, for
//      the history on the admin page. Newest first, 50 a page.
// POST /api/v1/admin/official-updates: a new TCU update, copied from a
//      police or TCU advisory, with the https link to where it was
//      published. Audited.
// TCU (admin) only (BUILD_PROMPT sections 7 and 12; the police role was
// merged into TCU on 26 Nov 2026). The public list is
// GET /api/v1/official-updates.
const listHistory = withApi({ access: ["admin"] }, async ({ req }) => {
  const { limit, cursor } = readQuery(req, adminUpdatesQuery);
  const rows = await listAllUpdates(await getDb(), { limit, after: cursor });
  const page = rows.slice(0, limit);
  const next = rows.length > limit ? updateCursor(page[page.length - 1]) : null;
  return list(page, { count: page.length, next_cursor: next });
});

const createUpdate = withApi({ access: ["admin"] }, async ({ req, caller, requestId }) => {
  const input = await readJson(req, createUpdateBody);
  const row = await insertUpdate(await getDb(), requireCaller(caller).userId, input, { requestId });
  clearRoadStatusCache(); // a closure counts in the next advice at once
  return created(row, `/api/v1/admin/official-updates/${row.id}`);
});

// PATCH  /api/v1/admin/official-updates/{id}: edit. Makes a new version
//        (version + 1, supersedes_id = id) and closes the old one, so the
//        history keeps what was shown before. Returns the new version.
// DELETE /api/v1/admin/official-updates/{id}: soft delete with a reason in
//        the JSON body. The row stays for the history.
// TCU (admin) only. Both are audited in the same transaction.
const editUpdate = withApi<{ id: string }>(
  { access: ["admin"] },
  async ({ req, params, caller, requestId }) => {
    const id = checkId(params.id);
    const { reason, ...patch } = await readJson(req, editUpdateBody);
    const row = await replaceUpdate(await getDb(), id, requireCaller(caller).userId, patch, { reason, requestId });
    clearRoadStatusCache();
    return ok(row);
  },
);

const deleteUpdate = withApi<{ id: string }>(
  { access: ["admin"] },
  async ({ req, params, requestId }) => {
    const id = checkId(params.id);
    const { reason } = await readJson(req, deleteUpdateBody);
    const row = await softDeleteUpdate(await getDb(), id, reason, { requestId });
    clearRoadStatusCache();
    return ok(row);
  },
);

export const officialUpdatesController = { listInForce, listHistory, createUpdate, editUpdate, deleteUpdate };
