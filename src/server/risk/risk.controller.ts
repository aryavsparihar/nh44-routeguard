import "server-only";
// The risk module's HTTP handlers: zone scores, H3 cells, the summary and
// storm replays. Paths are in risk.routes.ts.
import { getDb } from "@/src/server/db";
import { readQuery } from "@/src/server/http/body";
import { NotFoundError, ServiceUnavailableError } from "@/src/server/http/errors";
import { list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { cachedHexes, hexEtag, withBoundaries } from "@/src/server/risk/hexes";
import { getReplay, listReplays, REPLAY_CACHE_CONTROL, REPLAY_META } from "@/src/server/risk/replays";
import { latestHexRows } from "@/src/server/risk/risk.repository";
import { hexQuery, replayId, riskQuery, summaryQuery } from "@/src/server/risk/risk.schemas";
import { etagMatches, getLatestRun, RISK_CACHE_CONTROL, riskEtag } from "@/src/server/risk/risk.service";
import { riskSummary } from "@/src/server/risk/summary";
import type { RiskMeta } from "@/src/shared/risk";

const UNREACHABLE = "The risk scores can't be read right now. Try again soon.";
const NOT_FOUND = "No past storm with this id.";

// GET /api/v1/risk?horizon=0|12|24|48&zone=1..6: the newest risk scores for
// each zone. Public. Without horizon or zone it returns every row of the run
// (6 zones x 4 horizons), which is what the map and the 48 h strip load.
//
// Caching (BUILD_PROMPT section 17): ETag = the run time, 304 when the
// client already has it, Cache-Control for an hourly update, and a 60 s
// in-memory copy per server instance (src/server/risk/risk.service.ts).
const getRisk = withApi({ access: "public" }, async ({ req }) => {
  const query = readQuery(req, riskQuery);
  const run = await getLatestRun(getDb).catch(() => {
    throw new ServiceUnavailableError(UNREACHABLE);
  });

  const headers: Record<string, string> = { "Cache-Control": RISK_CACHE_CONTROL };
  if (run.runAt) {
    const etag = riskEtag(run.runAt);
    headers.ETag = etag;
    if (etagMatches(req.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
  } else {
    // No run yet: don't let caches keep the empty answer for long.
    headers["Cache-Control"] = "public, max-age=60";
  }

  const rows = run.rows.filter(
    (row) =>
      (query.horizon === undefined || row.horizon_hours === query.horizon) &&
      (query.zone === undefined || row.zone_id === query.zone),
  );
  const meta: RiskMeta = {
    count: rows.length,
    next_cursor: null,
    run_at: run.runAt?.toISOString() ?? null,
    model_version: run.modelVersion,
  };
  return list(rows, meta, { headers });
});

// GET /api/v1/risk/hexes?horizon=0|12|24|48: the newest risk score for every
// H3 cell (resolution 8) along NH-44, with each cell's outline. Public.
// Cached like /risk: ETag from the run time, horizon and response format
// (hexEtag), 304 on a match.
const getHexes = withApi({ access: "public" }, async ({ req }) => {
  const { horizon } = readQuery(req, hexQuery);
  const run = await getLatestRun(getDb).catch(() => {
    throw new ServiceUnavailableError(UNREACHABLE);
  });
  if (!run.runAt) {
    return list([], { count: 0, next_cursor: null, run_at: null }, { headers: { "Cache-Control": "public, max-age=60" } });
  }
  const runAt = run.runAt.toISOString();
  const etag = hexEtag(run.runAt, horizon);
  const headers = { "Cache-Control": RISK_CACHE_CONTROL, ETag: etag };
  if (etagMatches(req.headers.get("if-none-match"), etag)) {
    return new Response(null, { status: 304, headers });
  }
  const features = await cachedHexes(runAt, horizon, async () =>
    withBoundaries(await latestHexRows(await getDb(), horizon)),
  ).catch(() => {
    throw new ServiceUnavailableError(UNREACHABLE);
  });
  return list(features, { count: features.length, next_cursor: null, run_at: runAt }, { headers });
});

// GET /api/v1/risk/summary?lang=en|hi|ur: the newest risk scores as a few
// lines of plain text, under 5 KB, for a weak connection (PPT feature 7).
// Public, cached like /api/v1/risk.
const getSummary = withApi({ access: "public" }, async ({ req }) => {
  const { lang } = readQuery(req, summaryQuery);
  const run = await getLatestRun(getDb).catch(() => {
    throw new ServiceUnavailableError(UNREACHABLE);
  });

  const headers: Record<string, string> = {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Language": lang,
    "Cache-Control": run.runAt ? RISK_CACHE_CONTROL : "public, max-age=60",
  };
  if (run.runAt) {
    // One ETag per run and language.
    const etag = riskEtag(run.runAt).replace(/"$/, `-${lang}"`);
    headers.ETag = etag;
    if (etagMatches(req.headers.get("if-none-match"), etag)) {
      return new Response(null, { status: 304, headers });
    }
  }
  return new Response(riskSummary(run, lang), { status: 200, headers });
});

// GET /api/v1/risk/replays: past storms the map can replay (jobs/replay.py),
// for demos on a dry day. Public. Static: the list changes only with a build.
const replays = withApi({ access: "public" }, async () => {
  const events = listReplays();
  return list(
    events,
    { count: events.length, next_cursor: null, ...REPLAY_META },
    { headers: { "Cache-Control": REPLAY_CACHE_CONTROL } },
  );
});

// GET /api/v1/risk/replays/{id}?horizon=0|12|24|48: one past storm, scored
// like the live map: the zone rows (every horizon, like GET /api/v1/risk)
// and every H3 cell at one horizon with its outline (like
// GET /api/v1/risk/hexes). Public. Never mixed with the live scores.
const replay = withApi<{ id: string }>({ access: "public" }, async ({ req, params }) => {
  if (!replayId.safeParse(params.id).success) throw new NotFoundError(NOT_FOUND);
  const { horizon } = readQuery(req, hexQuery);
  const storm = getReplay(params.id, horizon);
  if (!storm) throw new NotFoundError(NOT_FOUND);
  return ok(storm, { headers: { "Cache-Control": REPLAY_CACHE_CONTROL } });
});

export const riskController = { getRisk, getHexes, getSummary, replays, replay };
