# Scaling

Only what is built and configured is described here. "Not built" says so.

## 1. Compute once, read many

Risk is scored once an hour for everyone by `jobs/run_risk.py` (GitHub Actions, `.github/workflows/risk-job.yml`), not per request. A request for risk reads one stored row per zone and horizon. This is the main reason the app stays cheap under load: 1 user and 10,000 users cost the scoring job the same.

## 2. The read path: HTTP cache, ETag and memory cache

`GET /api/v1/risk` and `/risk/summary` (`/zones` never changes and is sent with `max-age=3600`):

- `ETag` is the latest `run_at`. A client that sends it back in `If-None-Match` gets `304 Not Modified` with no body.
- `Cache-Control: public, max-age=60, s-maxage=300, stale-while-revalidate=3300`, because the data changes once an hour.
- Each server instance keeps the last answer in memory for 60 s, so most requests never reach the database.
- Optional shared Redis cache (`REDIS_URL`, off unless set). With it, the newest run is also kept in Redis for the same 60 s (`rg:risk:latest`), so a burst spread over many replicas, or a replica that just started, still costs about one database read a minute in total instead of one per replica. Order: memory, then Redis, then the database. Built and tested (`src/server/cache/redis.ts`, `src/server/risk/risk.service.test.ts`, and a CI job against a real Redis container); **not switched on in any environment yet**, and not measured.

### Measured

`node scripts/load/risk.mjs http://localhost:3100 10`: production build (`next start`) on an Apple M4 laptop, reading the real Supabase database in Mumbai, 10 connections, 10 s per run. Measured on 25 Nov 2026.

| Run | p50 ms | p90 ms | p97.5 ms | p99 ms | req/s | errors |
| --- | --- | --- | --- | --- | --- | --- |
| Cold first request (one sample, goes to the database) | 1069 | | | | | |
| Warm (200, from the memory cache) | 3 | 4 | 4 | 6 | 2980 | 0 |
| Revalidate (304 with the ETag) | 2 | 3 | 4 | 4 | 3449 | 0 |

autocannon reports p97.5 rather than p95. These numbers are for one process on a laptop, not the deployed app; the cold number is mostly the round trip to Mumbai and the first database connection.

### Every cache time and timer in one place

`Cache-Control` is a header the server puts on each answer. It tells the browser (and any shared cache in between, such as a CDN) whether it may keep a copy and for how long. While the copy is fresh, the phone uses it without asking the server again. `max-age` is how long the browser keeps it. `s-maxage` is how long shared caches keep it. `stale-while-revalidate` lets a cache hand out the old copy for that much longer while it fetches the new one in the background. `public` means anyone may cache it, `private` means only this person's browser, and `no-store` means never keep a copy.

**Cache-Control per endpoint**

| Endpoint | Cache-Control | In words |
| --- | --- | --- |
| `/zones`, replays | `public, max-age=3600` | 1 hour: these never change |
| `/risk`, `/risk/summary` | `public, max-age=60, s-maxage=300, stale-while-revalidate=3300` | browser 60 s, shared caches 5 min, plus up to 55 min of the old copy while refreshing. With no run yet: `max-age=60` |
| `/incidents`, `/model`, OpenAPI | `public, max-age=300` | 5 min |
| `/road-status` | `public, max-age=60` | 60 s |
| `/official-updates`, public `/reports` | `public, max-age=30` | 30 s: TCU news should show quickly |
| Report photo | `private, max-age=300` | 5 min, only in this person's browser |
| Advice, Aadhaar, realtime token, health, jobs, every signed-in route | `no-store` | never kept (`withApi()` adds it to any non-public route that sets nothing) |

**Inside the server**

| What | Time | Where |
| --- | --- | --- |
| Newest risk run, in memory (and in Redis when `REDIS_URL` is set) | 60 s | `RISK_CACHE_MS`, `src/server/risk/risk.service.ts` |
| Road status and closures in force, for the advice, in memory. Cleared at once by any road-status or official-update change on the same replica; other replicas see it within 15 s | 15 s | `ROAD_STATUS_CACHE_MS`, `src/server/road-status/road-status.service.ts` |
| Redis: give up connecting / per command / wait before trying again | 1 s / 300 ms / 30 s | `src/server/cache/redis.ts` |
| Risk `ETag` | the run's `run_at`; an unchanged run answers `304` with no body | `src/server/risk/risk.controller.ts` |

**On the phone**

| What | How often | Where |
| --- | --- | --- |
| Service worker, public pages and public GET endpoints | network first, so every online request refreshes the saved copy; offline it serves the last copy. Signed-in pages and endpoints are never stored | `public/sw.js` |
| Map reports and updates | 1 s after a Realtime "changed" signal; otherwise every 60 s while the page is visible (checked every 5 s); at once when shown again after 60 s hidden | `src/ui/risk/map-signal.ts`, `useMapSignal.ts` |
| Agent board | on a Realtime change (at most once a second); otherwise every 60 s | `src/ui/board/useShipments.ts` |
| TCU approvals | every 20 s | `src/ui/admin/ApprovalsAdmin.tsx` |
| Outbox (reports saved offline) | tries again every 60 s, and as soon as the phone is back online | `src/ui/offline/OfflineStatus.tsx` |
| "12 min old" labels | every 60 s | `src/ui/offline/useNow.ts` |

**Realtime heartbeat.** The Supabase Realtime socket sends a heartbeat every **25 s**. We don't set `heartbeatIntervalMs`, so this is the library's default (`@supabase/realtime-js` 2.119.0, `HEARTBEAT_INTERVAL: 25000`). On the agent board, each heartbeat also fetches a fresh token from `/api/v1/me/realtime-token`, so an expired Clerk token doesn't end live updates. Realtime is extra: without it, every screen above still reloads on its timer.

**How often the data itself changes.** The risk job runs once an hour. pg_cron starts it at :07, and at :37 only as a retry if the :07 run failed (`.github/workflows/risk-job.yml`). Health calls the data stale after 90 min (`STALE_AFTER_MINUTES`, `src/shared/freshness.ts`). So a 60 s cache is at most a minute behind data that changes hourly.

## 3. The write path: a queue

- `POST /api/v1/reports` and official updates save the row and enqueue a job **in the same transaction** (Supabase Queues, `pgmq`), then return. Photos are cleaned synchronously before the save (EXIF stripped, resized), so no unclean photo is ever stored.
- The worker, `POST /api/v1/internal/jobs/run`, protected by `JOBS_SECRET` and running as the `routeguard_worker` database role, does the slow work: Web Push fan-out to the zones each subscriber follows.
- `pg_cron` wakes the worker every minute, but only when a job is due, so an idle app can scale to zero.
- A job that fails 5 times goes to a dead-letter table, shown at `/admin/jobs`.

## 4. Horizontal scaling on Azure Container Apps

- **Stateless app.** Sessions are Clerk tokens. Rate limits are counted in Postgres (`private.rate_limits`), so they hold across replicas; with `REDIS_URL` set they are counted in Redis instead (same fixed windows, `rg:rl:<bucket>:<window start>`), which takes one database write off every limited request. The memory cache is only an optimisation: losing it costs one database read.
- **Redis is never required.** Connecting gives up after 1 s, each command after 300 ms, and after a failed connect the app doesn't try again for 30 s. Any Redis error sends that request to Postgres, so a slow or missing Redis can't take the app down. Nothing personal is stored in Redis beyond what `private.rate_limits` already holds (role name plus user id, or a keyed hash of the IP).
- **Settings** (in `.github/workflows/deploy.yml`): 0.5 vCPU, 1 GiB, `min-replicas 0`, `max-replicas 3`, HTTP scale rule at 80 concurrent requests. The Container Apps ingress balances across replicas. With min 0 nothing is charged while nobody uses the app; before the demo we warm it up by calling `/api/v1/health/ready`.
- **Database connections:** Drizzle over the Supabase transaction pooler (port 6543), at most 5 connections per replica, so 3 replicas use at most 15.
- Not measured yet: the replica count rising under load on Azure. That needs the app deployed; the plan is a one- or two-minute run of `scripts/load/risk.mjs` against the live URL with a screenshot of the portal's Metrics page.

## 5. Not built

- Read replicas for Postgres. A next step if reads ever outgrow one database, which the cache makes unlikely.
- A Redis server. The code is ready (`REDIS_URL`), but no Redis is running for the deployed app: that is a new Azure resource (Azure Cache for Redis) or an outside service (Upstash), and needs the team's yes first.

## Diagram

```mermaid
flowchart LR
  phone[Phone / browser<br/>service worker cache] -->|HTTPS| ingress[Container Apps ingress]
  ingress --> r1[Replica 1]
  ingress --> r2[Replica 2]
  ingress --> r3[Replica 3]
  r1 & r2 & r3 -->|pooler :6543, max 5 each| db[(Supabase Postgres<br/>RLS, rate limits)]
  r1 & r2 & r3 -.->|optional REDIS_URL:<br/>rate limits, risk copy| redis[(Redis)]
  r1 & r2 & r3 -->|enqueue in same transaction| q[[pgmq queue]]
  cron[pg_cron, every minute if due] -->|JOBS_SECRET| worker[/api/v1/internal/jobs/run/]
  worker --> q
  worker -->|Web Push| push[Browser push services]
  job[Hourly risk job<br/>GitHub Actions] -->|writes scores once| db
```
