import "server-only";
// The audit-log module's HTTP handler. Paths are in audit-log.routes.ts.
import { listAuditLog } from "@/src/server/audit-log/audit-log.repository";
import { auditLogQuery } from "@/src/server/audit-log/audit-log.schemas";
import { getDb } from "@/src/server/db";
import { readQuery } from "@/src/server/http/body";
import { list } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";

// GET /api/v1/admin/audit-log: who did which privileged thing, when and why
// (role changes, official updates, road status). Read-only: rows come only
// from the write_audit() and admin_set_role() database functions and can't
// be changed or deleted by anyone. Admin only.
const listEntries = withApi({ access: ["admin"] }, async ({ req }) => {
  const { limit, cursor, action } = readQuery(req, auditLogQuery);
  const rows = await listAuditLog(await getDb(), { limit, before: cursor, action });
  const page = rows.slice(0, limit);
  const next = rows.length > limit ? String(page[page.length - 1].id) : null;
  return list(page, { count: page.length, next_cursor: next });
});

export const auditLogController = { listEntries };
