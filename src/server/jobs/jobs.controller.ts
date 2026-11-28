import "server-only";
// The jobs module's HTTP handlers: the queue worker and its dead letters.
// Paths are in jobs.routes.ts.
import { getDb, getWorkerDb } from "@/src/server/db";
import { readQuery } from "@/src/server/http/body";
import { list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { listDeadLetters } from "@/src/server/jobs/dead-letters.repository";
import { handlers } from "@/src/server/jobs/handlers";
import { deadLettersQuery } from "@/src/server/jobs/jobs.schemas";
import { checkJobsSecret, JOBS_SECRET_HEADER } from "@/src/server/jobs/secret";
import { dbQueue, runQueue } from "@/src/server/jobs/worker";

// POST /api/v1/internal/jobs/run: the queue worker (BUILD_PROMPT section 17,
// part 2). pg_cron calls it every minute through pg_net, only while a job is
// waiting, with the X-Jobs-Secret header (the JOBS_SECRET value, kept in
// Supabase Vault). Not for browsers: no Origin check, the secret is the lock.
//   200  { data: { done, retry, dead, stale, runs } }
//   401  wrong or missing secret
//   503  JOBS_SECRET or the database is not set up on this server
const runJobs = withApi({ access: "public", checkOrigin: false }, async ({ req, log }) => {
  checkJobsSecret(req.headers.get(JOBS_SECRET_HEADER));
  const summary = await runQueue(dbQueue(getWorkerDb()), handlers, log);
  return ok(summary, { headers: { "Cache-Control": "no-store" } });
});

// GET /api/v1/admin/dead-letters: queue jobs that failed 5 times, with the
// last error, newest first, 50 a page. Admin only. Read-only: a job that
// should run again is fixed and re-done by hand (docs/runbook.md).
const deadLetters = withApi({ access: ["admin"] }, async ({ req }) => {
  const { limit, cursor } = readQuery(req, deadLettersQuery);
  const rows = await listDeadLetters(await getDb(), { limit, before: cursor });
  const page = rows.slice(0, limit);
  const next = rows.length > limit ? String(page[page.length - 1].id) : null;
  return list(page, { count: page.length, next_cursor: next });
});

export const jobsController = { runJobs, deadLetters };
