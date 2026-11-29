# Architecture

What is on `main` on 29 Nov 2026. Anything not built or not switched on says so.
`docs/RouteGuard_Architecture.pdf` is an older snapshot (25 Nov, before the
service worker, push, the job queue, the fleet board, the single API entry and
the terms of use); this file replaces it.

> RouteGuard is advisory and not an official police service. Follow J&K
> Traffic Police; in an emergency call 112.

**In one paragraph.** RouteGuard is one Next.js app (screens and API together),
installable as a PWA, that talks to one Supabase Postgres database. Clerk
handles sign-in. A Python job on GitHub Actions fetches Open-Meteo weather
every hour, scores the risk for the six NH-44 zones and writes the scores to
the database. The app reads them, gives dispatch advice for apple lots, lets
drivers, agents and police post and confirm road reports, lets agents track
their trucks, and sends road alerts by Web Push. It keeps working offline with
the last data it saved.

## 1. The big picture

```mermaid
flowchart TB
  phone["Phone browser / installed PWA<br/>EN · HI · UR, 360 px<br/>service worker + IndexedDB outbox"]

  subgraph app["Next.js 16 app · one Docker container · Azure Container Apps (not deployed yet)"]
    proxy["proxy.ts<br/>Clerk session, sign-in redirects,<br/>language cookie"]
    pages["Pages app/[locale]/<br/>React 19, next-intl, Tailwind 4,<br/>MapLibre + OpenFreeMap"]
    api["One API entry<br/>app/api/[...path]/route.ts<br/>→ module routers → withApi()"]
  end

  db[("Supabase Postgres (Mumbai)<br/>RLS on every table<br/>PostGIS, pg_cron, pg_net, pgmq, pgTAP")]
  storage["Supabase Storage<br/>private bucket report-photos"]
  realtime["Supabase Realtime<br/>map signal, agent board"]
  clerk["Clerk<br/>email-code sign-in"]
  redis["Redis (optional)<br/>off unless REDIS_URL is set"]
  push["Browser push services<br/>(Web Push, VAPID)"]
  job["GitHub Actions: risk job<br/>Python 3.12, hourly"]
  meteo["Open-Meteo<br/>forecast API"]

  phone -- "HTTPS: pages + /api/v1" --> app
  api -- "Drizzle, as the caller's role" --> db
  api -- "user's own Clerk token" --> storage
  api -- "verify session" --> clerk
  api -. "rate limits, risk copy" .-> redis
  api -- "alerts" --> push
  phone -- "subscribe" --> realtime
  db -- "pg_cron + pg_net: start (:07, :37)" --> job
  db -- "pg_cron + pg_net: wake worker (every minute, when jobs wait)" --> api
  meteo -- "weather" --> job
  job -- "write risk_scores" --> db
```

Arrows show who calls whom. The secret Supabase key is used only by the risk
job (a GitHub Actions secret); the app never holds it.

## 2. Frontend

| Piece | What it does |
|---|---|
| Next.js 16.4.6 (App Router) | Pages under `app/[locale]/`. Builds as `standalone` for Docker. |
| React 19.3 | Every screen. Interactive parts are client components in `src/ui/`. |
| next-intl 4.15 | English, Hindi and Urdu, chosen by the `rg_lang` cookie (never in the URL). Text in `messages/{en,hi,ur}.json`, 925 keys each; CI fails if the files differ. Urdu is right-to-left. |
| Tailwind CSS 4.3 | Styling, with tokens from `docs/ux/data/tokens.json`. |
| MapLibre GL 6.17 + OpenFreeMap | The map: the NH-44 line (`data/nh44_line.json`) in six zones, and H3 hexagons, coloured by risk. Hindi and Urdu town names are drawn by the browser so the script is shaped correctly. |
| PWA | `public/manifest.webmanifest`, icons, and a hand-written service worker `public/sw.js` (see section 8). |

### Screens

| Route | What the user sees |
|---|---|
| `/` | Map: worst-zone card, time and hazard filters, zone list, police/TCU updates, road reports with "I see it too", Flag and photo. |
| `/strip` | The 48-hour view: every zone at 0, 12, 24 and 48 hours. |
| `/advisor` | SEND / HOLD / RAIL / DIVERT advice for a lot of apples, with the reason and the assumptions. Works offline. |
| `/report/new` | Post a road report: hazard, location, optional photo, note. Works offline through the outbox. |
| `/board` | Agents: their trucks, live positions (opt-in, rounded), ETA, last seen and delay, drivers, invites and vouching. Everyone with lots: the order for rail and cold-store slots by priority. |
| `/me` | Account, role request with the terms checkbox, verification (agent vouch or Aadhaar Secure QR), alerts on/off, sign out, delete account. |
| `/admin/*` | TCU: approvals, users and roles, official updates, road reports (moderation), road and rail status, audit log, failed jobs, overview. |
| `/backtest`, `/status` | How well the model did on past closures; system status. |
| `/privacy`, `/terms` | Privacy notice and terms of use, in all three languages. |
| `/sign-in` | Our own email-code sign-in screens (Clerk). |

### Shared code (`src/shared/`)

Runs on both the server and the phone, so offline answers match online ones:
`decide.ts` (advice rules), `priority.ts`, `risk.ts`, `reason.ts`,
`corridor.ts` (road line, zones, nearest zone for a GPS point), `format.ts`,
`freshness.ts`, `consent.ts` (privacy and terms versions).

## 3. Backend (the API inside the same app)

### One entry point

`app/api/[...path]/route.ts` is the only API route file. `dispatch()`
(`src/server/http/router.ts`) finds the request's path in the module routers
listed in `src/server/routes.ts`, using Next's own order (plain segment, then
`[param]`, then `[...rest]`). Start-up fails if two routers claim the same
path. Each module keeps its paths and its handlers together:

```
src/server/<module>/
  <module>.routes.ts       every path the module answers, and its methods
  <module>.controller.ts   the handlers, each made with withApi()
  <module>.schemas.ts      zod schemas (.strict())
  <module>.repository.ts   database queries (Drizzle, bound values)
  <module>.service.ts      rules that aren't HTTP or SQL
```

### Every request takes the same path

```mermaid
flowchart LR
  a["proxy.ts<br/>Clerk + language"] --> b["dispatch()<br/>path → handler"] --> c["withApi()<br/>request id, CSRF, role,<br/>rate limit"] --> d["zod<br/>.strict(), 422"] --> e["repository<br/>Drizzle"] --> f["db.rls()<br/>caller's role + claims"] --> g["Postgres RLS<br/>checks again"]
```

Any error on the way becomes `application/problem+json` with the request id.
Nothing leaks SQL or stack traces. A wrong method gets a JSON 405, an unknown
path a JSON 404.

| Piece | Used for |
|---|---|
| zod 4.6 | Every body and query string; an unknown field is a 422. The same schemas build the OpenAPI document. |
| Drizzle ORM 0.45 + postgres.js 3.4 | All queries. Each `db.rls()` call is one transaction as `anon` or `authenticated` with the caller's Clerk claims and a 5 s statement timeout. |
| pino 10.4 | JSON logs; tokens, cookies and phone numbers redacted. |
| sharp 0.35 | Report photos re-encoded to WebP, which removes EXIF and GPS. |
| web-push 4.0 | Road alerts to subscribed phones (VAPID keys). |
| @redis/client 6.4 | Optional; see section 7. |
| `server-only` | Every module that touches a secret starts with it. |

### Endpoints (`/api/v1`)

| Who | Endpoints |
|---|---|
| Public | GET `zones`, `risk`, `risk/summary`, `risk/hexes`, `risk/replays`, `risk/replays/{id}`, `incidents`, `official-updates`, `road-status`, `reports`, `reports/{id}/photo`, `model`, `health`, `health/ready`, `openapi.json`; POST `advice` |
| Signed in | GET, PATCH, DELETE `me`; POST `me/onboarding`; GET `me/realtime-token`; POST `reports`, `reports/{id}/confirm`, `reports/{id}/flag`; GET, POST, DELETE `push/subscriptions`; POST `verify/aadhaar-qr` |
| Agents and drivers | GET, POST `shipments`; GET, PATCH `shipments/{id}`; POST `shipments/{id}/location`; GET `agents/drivers`; POST `agents/drivers/{driverId}/vouch`; GET, POST `agents/invites`; POST `agents/invites/accept` |
| Police and admin | GET, POST `admin/official-updates`; PATCH, DELETE `admin/official-updates/{id}` |
| Admin (TCU) | `admin/users`, `admin/users/{id}/review`, `admin/users/{id}/role`, `admin/reports`, `admin/reports/{id}`, `admin/road-status`, `admin/audit-log`, `admin/dead-letters` |
| Database only | POST `internal/jobs/run` (the queue worker; needs the `X-Jobs-Secret` header) |

Swagger UI is at `/api/docs`. Which roles may call each path is in its
controller; the OpenAPI document and the Postman collection list them too.

### Limits and switches

| Rule | Setting |
|---|---|
| Advice | 60 a minute per IP (IP kept only as a keyed hash) |
| Reports | 10 an hour per user |
| Confirmations and flags | 30 an hour per user |
| Role attempts | 5 an hour per user |
| Verification attempts | 5 an hour per user |
| Alert on/off changes | 20 an hour per user |
| TCU approvals | 120 an hour per user (our own cap) |
| Over a limit | 429 with `Retry-After`. Counted in Postgres (or Redis when set), so it holds across replicas |
| `FEATURE_REPORTS_WRITE=false` | Pauses reports, confirmations and flags |
| `FEATURE_AADHAAR_QR` | Turns the Aadhaar Secure QR check on |
| `FEATURE_PUSH` | Turns Web Push alerts on |

## 4. Sign-in, roles and trust

- **Clerk 7.9** (development instance): email-code sign-in; no SMS.
- **Roles:** grower, trader, agent, driver (chosen by the user once), police and
  admin (given only by an admin, with a reason, audited). The role sits in the
  Clerk session token; Supabase trusts that token, so the database knows who
  is calling.
- **TCU approval:** every new account starts `pending` until TCU approves it.
- **Terms:** a new account must agree to the terms of use and the privacy
  notice. The database keeps the version (`users.terms_version`) and the time
  by its own clock.
- **Verification:** `email` → `agent_vouched` (the driver's agent vouches) or
  `aadhaar_qr` (optional; UIDAI's signature is checked, only the result and the
  last 4 digits are kept) → `official` (TCU). Reports from vouched drivers and
  TCU show at once; others need two confirmations from verified users within
  2 km and 3 h. Details: [verification.md](verification.md).
- **Truck positions:** a driver shares one only with location sharing on; it
  is stored rounded to about 1 km and goes only to the shipment's own agent
  and the driver. No signed-in token can read `shipments.last_location`
  (so Supabase's REST API refuses it and Realtime leaves it out of every
  event); the app reads positions through `private.my_truck_positions()`,
  which answers only for that agent and driver. TCU sees the trucks, not where
  they are.

Three locks on every protected thing:

| Lock | Where | What it does |
|---|---|---|
| 1 | `proxy.ts` | Sends signed-out visitors of `/board`, `/report/new`, `/me` and `/admin` to sign-in. |
| 2 | `withApi()` / `requirePageRole()` | Checks the role before any handler or page runs: 401 signed out, 403 wrong role. |
| 3 | Postgres RLS | Checks again on every row, even if a route forgot. |

## 5. Database (Supabase Postgres, Mumbai)

| Part | Contents |
|---|---|
| Extensions | PostGIS, pg_cron, pg_net, pgmq (job queue), pgTAP |
| Risk | `zones`, `weather_readings`, `risk_scores`, `hexes`; view `latest_risk` |
| Reports | `reports`, `report_confirmations`, `report_flags`; view `public_reports` (no user ids) |
| Official info | `official_updates` (versioned, soft delete), `road_status` (Mughal Road, parcel train), `incidents` |
| People and trucks | `users` (Clerk ids, approval, terms), `verifications`, `shipments`, agent invites |
| Alerts | `push_subscriptions`, `job_dead_letters`, the pgmq `jobs` queue |
| Audit | `audit_log` (append-only: triggers refuse update, delete and truncate), `idempotency_keys` |
| `private` schema | Rate limits and the functions behind writes (`submit_report`, `confirm_report`, `enqueue_job`, ...). Supabase's REST API can't reach it. |
| Storage | Private bucket `report-photos`: WebP only, one folder per user, 10-minute signed links |

Scheduled with pg_cron:

| Job | When | What |
|---|---|---|
| `risk-job-dispatch` | :07 and :37 every hour | Starts the risk job on GitHub Actions |
| `jobs-worker` | every minute | Wakes the queue worker, only while a job is waiting |
| `rate-limits-cleanup` | :23 every hour | Removes old rate-limit windows |
| `shipment-location-cleanup` | 03:41 daily | Clears truck positions 7 days after delivery |

The app connects with its own login `routeguard_app`, which can read nothing
until it switches to the caller's role. Privileged writes and their audit row
run in one transaction. 31 migrations in `supabase/migrations/`.

## 6. Background work

**Risk engine (`jobs/`).** Python 3.12 on GitHub Actions, started by pg_cron at
:07 (the :37 run only works if :07 failed). It reads the Open-Meteo forecast
for the points in `jobs/points.json` and scores 6 zones × 4 hazards
(landslide, rockfall, flash flood, snow/ice) × 4 horizons (0, 12, 24, 48 h).
Settings are our own starting values in `lib/risk/config.json`
([risk-model.md](risk-model.md)); `jobs/backtest.py` checks them against past
closures ([backtest.md](backtest.md)).

**Job queue (alerts).** When a report is confirmed or TCU posts an update, the
same transaction adds a job to the pgmq queue. pg_cron wakes the worker
(`POST /api/v1/internal/jobs/run`), which sends Web Push alerts to phones
subscribed to that zone. A failed job is tried 5 times, then moved to the dead
letters (`/admin/jobs`). A job queued more than 6 hours ago is removed without
running, so a late alert never goes out. The worker URL is set in Supabase
Vault at deploy; until then jobs wait in the queue.

**Realtime.** A database trigger sends a small "changed" signal after a report
or update; open maps reload from the API. The agent board subscribes with a
short-lived token from `/api/v1/me/realtime-token`.

## 7. Scaling

Risk is computed once an hour for everyone, not per request. Reads use ETag,
`Cache-Control` and a 60 s memory cache per instance. The app is stateless and
set to 0–3 replicas. Rate limits live in Postgres, so they hold across
replicas.

**Optional Redis.** With `REDIS_URL` set, rate-limit counters and the newest
risk run are shared through Redis. Without it (the default, and every
environment today) Postgres does both. Any Redis error or timeout falls back to
Postgres for that request. A CI job tests the adapter against a real Redis.
Details and measured numbers: [scaling.md](scaling.md).

## 8. Offline and PWA

The service worker (`public/sw.js`, rules tested in
`src/ui/offline/sw-policy.test.ts`) runs in production builds only and needs a
secure context (HTTPS, or `localhost`).

- Build files, icons and `/offline.html`: cache first.
- Public pages (`/`, `/advisor`, `/strip`, `/status`, `/privacy`) and public API
  answers: network first, then the last good copy.
- Map tiles inside the corridor: cache first, at most 300.
- Everything signed in is never cached by the worker.
- Reports written with no signal wait in an IndexedDB outbox and are sent with
  an idempotency key when the signal returns, so they never post twice.
- Signing out wipes the IndexedDB stores and every `rg-*` cache.

Details: [offline.md](offline.md).

## 9. Security

- Security headers on every response (`src/server/security-headers.ts`): CSP,
  HSTS, nosniff, frame-ancestors `'none'`, a strict referrer policy, and a
  Permissions-Policy that allows camera and location for our pages only.
- CSRF: writes check the Origin header.
- No `dangerouslySetInnerHTML`; user input never goes into a Supabase filter
  string (CI checks both).
- [security.md](security.md) maps each threat to its protection and the test
  that proves it; [guardrails.md](guardrails.md) covers misuse.

## 10. Testing and CI

| Tool | What it checks (count on 29 Nov 2026) |
|---|---|
| Vitest 5.1 | 756 tests: routes through the real entry point, schemas, advice rules, worker, photo cleaning, rate limits |
| pgTAP | 259 database checks against the real database, rolled back: RLS, functions, storage, queue |
| Playwright | 43 phone-size tests (signed-out, and signed-in with test accounts) |
| pytest | The risk job, scoring and backtest |
| Postman + newman | The API collection. CI runs the keyless folders (public reads and error answers) against the Docker image; the signed-in folders run locally with real keys |

CI (`.github/workflows/ci.yml`): npm audit, env-example check, no
`dangerouslySetInnerHTML`, no raw SQL, translation key parity, lint,
typecheck, tests, build, a secret search in the browser bundle; plus gitleaks,
the Docker build and smoke test, pytest, and the Redis adapter test.

## 11. Hosting

- **Docker:** a 3-stage `node:24-alpine` image that runs as user `node`.
- **Azure Container Apps** on Azure for Students (Central India), 0–3 replicas,
  keys as Container Apps secrets. `deploy.yml` builds, deploys and smoke-tests,
  and stays off until the repo variable `DEPLOY_ENABLED` is true.
- **Not deployed yet.** No Vercel. No hosted Redis. Each new Azure resource
  needs the team's OK because it spends student credit.

## 12. Where things live

| Folder / file | Contents |
|---|---|
| `app/[locale]/` | Pages |
| `app/api/[...path]/route.ts` | The one API entry point |
| `src/server/routes.ts` | Every module's router, in one list |
| `src/server/<module>/` | Routes, controller, schemas, repository, service per module |
| `src/server/http/` | `withApi`, the router and dispatcher, errors, rate limits |
| `src/server/cache/` | Optional Redis adapter |
| `src/shared/` | Code that runs on server and phone |
| `src/ui/` | Client components, including `offline/` |
| `messages/`, `src/i18n/` | Three languages |
| `public/` | Manifest, icons, `sw.js`, `offline.html` |
| `supabase/` | Migrations and pgTAP tests |
| `jobs/` | Python risk job, backtest and tests |
| `e2e/`, `postman/` | Playwright tests, Postman collection |
| `docs/` | This file, [decisions.md](decisions.md), [security.md](security.md), [scaling.md](scaling.md), [offline.md](offline.md), [runbook.md](runbook.md), [stack/](stack/README.md) |

Every decision, with the date and the reason: [decisions.md](decisions.md).
