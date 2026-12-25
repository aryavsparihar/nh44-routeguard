# NH-44 RouteGuard

Apple trucks from Kashmir have one all-weather road out, NH-44, and landslides, rockfall, flash floods and snow close it every season. RouteGuard gives growers, transport agents and drivers a 48-hour closure-risk forecast for six stretches of the highway and a dispatch advice for each lot: send, hold, rail or divert. Verified drivers and transport agents can report hazards from the road.

RouteGuard is a student project. It is not an official government or police service. Follow instructions from J&K Traffic Police. In an emergency call 112.

Project Ananta Hackathon · Team 01

## Live link and "Try it"

**Live:** not deployed yet. We host on Azure Container Apps (section 4.1 of [the plan](docs/round3/BUILD_PROMPT.md)); the link goes here after the first deploy. Until then, run it locally (see [Setup](#setup-from-a-fresh-clone)).

Demo accounts (made by `node scripts/seed-demo.mts`). They are Clerk test emails: sign in with the email, then the code **424242**. No email is sent.

| Role | Email | Try this |
| --- | --- | --- |
| TCU (the only admin, demo account) | `routeguard.admin+clerk_test@example.com` | `/admin`: approve new accounts, official updates, reports, road status, roles, audit log, failed jobs |
| Agent | `routeguard.agent+clerk_test@example.com` | `/board`: six demo trucks in different states, live updates |
| Driver, vouched | `routeguard.driver1+clerk_test@example.com` | `/report/new`: the report goes live at once (solid marker); try it offline |
| Driver, not vouched | `routeguard.driver2+clerk_test@example.com` | `/report/new` asks you to get verified first; `/me`: scan the demo Aadhaar QR (`docs/demo/aadhaar-demo-qr.png`), then you can report |
| Grower | `routeguard.grower+clerk_test@example.com` | `/advisor`: advice for a lot; save it |
| Driver, waiting for TCU | `routeguard.newdriver+clerk_test@example.com` | `/me` says "Waiting for TCU"; sign in as TCU, approve it at `/admin/approvals`, then `/report/new` opens |

No sign-in is needed for the map, the 48 h strip and the advisor.

**Joining:** "Create an account or sign in" (home page) → email code → pick your role on `/me` → TCU approves it at `/admin/approvals` (or turns it down with a reason the person sees). Until then the account has no role anywhere: not in the session token, not in the database checks (`20261126040000_tcu_approval.sql`). TCU (J&K Traffic Police Traffic Control Unit) is the only admin; the police role was merged into it, and the app can't make anyone admin. RouteGuard is still a student project, not an official police service: the TCU account in the demo is our own demo account.

## Screenshots

Pixel 5 size, taken with `node scripts/ui/screenshots.mjs` on 25 Nov 2026 with the demo data. The map screens were retaken on 25 Dec 2026 with that day's scores.

| | Map | 48 h strip | Advisor |
| --- | --- | --- | --- |
| English | <img src="docs/screenshots/en-home.jpg" width="200" alt="Map screen in English"> | <img src="docs/screenshots/en-strip.jpg" width="200" alt="48-hour strip in English"> | <img src="docs/screenshots/en-advisor.jpg" width="200" alt="Advisor in English"> |
| हिन्दी | <img src="docs/screenshots/hi-home.jpg" width="200" alt="Map screen in Hindi"> | <img src="docs/screenshots/hi-strip.jpg" width="200" alt="48-hour strip in Hindi"> | <img src="docs/screenshots/hi-advisor.jpg" width="200" alt="Advisor in Hindi"> |
| اردو | <img src="docs/screenshots/ur-home.jpg" width="200" alt="Map screen in Urdu"> | <img src="docs/screenshots/ur-strip.jpg" width="200" alt="48-hour strip in Urdu"> | <img src="docs/screenshots/ur-advisor.jpg" width="200" alt="Advisor in Urdu"> |

## How it works

How the pieces fit together: [docs/architecture.md](docs/architecture.md). Every tool in the stack, explained in plain words with practice questions: [docs/stack/](docs/stack/README.md).

```mermaid
flowchart LR
  phone[Phone browser<br/>service worker, offline outbox] -->|/api/v1| app[Next.js 16 on Azure Container Apps<br/>withApi: auth, zod, rate limits, problem+json]
  app -->|Drizzle, RLS per request| db[(Supabase Postgres + PostGIS)]
  app -->|enqueue| q[[pgmq queue]] --> worker[Worker: Web Push]
  job[Hourly risk job, Python<br/>GitHub Actions] -->|Open-Meteo weather| db
  clerk[Clerk: email code, roles] -.session token.-> app
  clerk -.same token.-> db
```

**One request, traced:** `POST /api/v1/advice` → `proxy.ts` (language cookie, no auth needed) → `withApi()` in `src/server/http/with-api.ts` gives a request id, checks the Origin, rate-limits by IP (60 a minute, counted in Postgres), parses the body with a strict zod schema (`src/server/advice/advice.schemas.ts`) → the handler reads the newest risk rows, the Mughal Road / rail status and any police or TCU closure in force → `decide()` in `src/shared/decide.ts` → JSON with a `reason_code` the phone translates. Offline, the phone runs the same `decide()` from its saved copy of the scores and updates; a test checks both give the same answer. Low weather risk never means "send now" while an official closure is in force on the route: the advice is then Hold.

**Code layout:** the API is split into modules in `src/server/<module>/`. Each has one controller (`*.controller.ts`, all its HTTP handlers), one router (`*.routes.ts`, every path it answers), `*.schemas.ts` (zod), `*.repository.ts` (Drizzle queries), `*.service.ts` where there is logic, and tests next to them; `src/server/routes.ts` lists every module's router. Every `/api/*` request comes in through one file, `app/api/[...path]/route.ts`, which finds the path in those routers. Shared logic the phone also runs lives in `src/shared/`. Screens are in `src/ui/`, pages in `app/[locale]/`.

## API

- Swagger UI: `/api/docs`. OpenAPI 3.1: `/api/v1/openapi.json`, generated from the routes' zod schemas; a test fails if a route is missing from it.
- Postman: [`postman/RouteGuard.postman_collection.json`](postman/RouteGuard.postman_collection.json), 42 requests with tests, including every error case. CI runs the keyless folders with newman.
- Errors are `application/problem+json` with a request id. Unknown `/api/*` paths answer 404 and wrong methods 405 with `Allow`.

| Endpoint | Who |
| --- | --- |
| `GET /api/v1/health`, `/health/ready` | public |
| `GET /api/v1/zones`, `/risk`, `/risk/hexes`, `/risk/summary`, `/road-status`, `/official-updates`, `/reports`, `/incidents`, `/model` | public |
| `POST /api/v1/advice` | public, 60 a minute per IP |
| `GET/PATCH/DELETE /api/v1/me`, `POST /me/onboarding`, `GET /me/realtime-token` | signed in |
| `POST /api/v1/reports`, `/reports/{id}/confirm`, `/reports/{id}/flag`, `GET /reports/{id}/photo` | signed in (rules per role) |
| `GET/POST /api/v1/shipments`, `PATCH /shipments/{id}` | agent, driver, grower (own rows) |
| `GET /api/v1/agents/drivers`, `POST /agents/invites`, `/invites/accept`, `/drivers/{id}/vouch` | agent, driver |
| `POST/DELETE /api/v1/push/subscriptions` | signed in |
| `/api/v1/admin/*` (users and roles, official updates, reports, road status, audit log, dead letters) | TCU (admin) only |
| `POST /api/v1/internal/jobs/run` | queue worker only (`JOBS_SECRET`) |

## Security and guardrails

- Login with Clerk email codes; roles in Clerk metadata, set only by an admin with a reason. `proxy.ts` guards pages, `withApi()` guards routes, and Row Level Security checks every row again in the database.
- CSP and security headers on every response, strict zod input checks, rate limits, an audit log nobody can edit, EXIF stripped from photos, locations rounded to about 1 km.
- CI: gitleaks, `npm audit`, a secret grep over the browser bundle and the Docker image, and checks for raw SQL and `dangerouslySetInnerHTML`.
- Details: [docs/security.md](docs/security.md) (threat table with tests) and [docs/guardrails.md](docs/guardrails.md) (police and safety rules, with why).

## Verification levels

`email` (Clerk code) → `agent_vouched` (your agent vouches for you) or `aadhaar_qr` (optional: scan the Secure QR on your Aadhaar card; we check UIDAI's signature and the name, and keep only the result and the last 4 digits) → `official` (TCU). Every account is first approved by TCU. Reports from vouched drivers and TCU go live at once; others need two confirmations from verified users within 2 km and 3 h. Details: [docs/verification.md](docs/verification.md).

## Languages

English, Hindi and Urdu on every screen and every API error, chosen with a cookie (no language in the URL). Urdu is right-to-left. In Hindi and Urdu the map's town names are drawn by the browser, not the map library, so the script is shaped correctly. CI fails if the three message files don't have the same keys. Reviews of safety text are tracked in [messages/REVIEW.md](messages/REVIEW.md); as of 25 Nov 2026 the safety strings are machine-drafted and **not yet reviewed** by fluent readers. Design tokens, fonts and RTL: [docs/ui-languages.md](docs/ui-languages.md).

## Offline

A hand-written service worker keeps the app shell, the last risk scores and the advisor working with no signal. Reports written offline wait in an outbox (IndexedDB) and are sent with an idempotency key when the signal returns, so they never post twice. Signed-in responses are never cached, and private data is wiped on sign-out. Details: [docs/offline.md](docs/offline.md).

## Data and sources

### The 6 zones

| # | Stretch | Length (km) | Danger (km) | Risk |
| --- | --- | --- | --- | --- |
| 1 | Jammu → Udhampur (Jakhani) | 65 | 0.5 | low |
| 2 | Udhampur → Chenani–Nashri | 42 | 3.5 | medium |
| 3 | Nashri → Ramban | 28 | 6.5 | high |
| 4 | Ramban → Ramsoo | 22 | 9.5 | extreme |
| 5 | Ramsoo → Banihal → Qazigund | 32 | 6.0 | high |
| 6 | Qazigund → Srinagar | 62 | 0.0 | low |

### Incidents

- `data/incidents.csv` has 27 past closures from 2018 to 2026, each from a news or government source with a quote of 25 words or fewer. Added by Madhusudan, checked by Aryaveer. **It is not a complete list** of closures on NH-44.
- Rows we couldn't support (no date, no place, or a weak source) are in `data/incidents_unverified.csv` and are never loaded.
- `hazard_type` is one of `landslide`, `rockfall`, `flash_flood`, `snow_ice`, `accident`, `other`; `zone_id` is 1 to 6 and must match the km along `data/nh44_line.json`.
- Check: `python3 scripts/validate_incidents.py` (also in CI). Re-check the quotes against the sources: `python3 scripts/check_incident_sources.py`.
- A row is used only after someone other than `added_by` checks it: `python3 scripts/incidents_checklist.py` writes a checklist, then `--apply <file> --by "Name"` fills `verified_by`.
- Load into Supabase: `npm run db:seed-incidents -- --dry-run`, then without `--dry-run`. Only verified rows are loaded; rerunning updates rows instead of adding copies.
- Suggestions from the app itself: `jobs/.venv/bin/python jobs/incident_candidates.py` reads TCU closure and reopening updates (and confirmed reports, for a hazard guess) and writes `data/incident_candidates.csv` (not committed) in the same columns. It only reads the database. A person checks each row against its source, fills the quote and the rest, and moves it to `incidents.csv`; the steps above still apply. `--dry-run` prints only; demo updates are skipped unless `--include-demo`.

## Risk model and backtest

### How the score works

- Every hour we pull rain, snow, snow depth and temperature for 15 points along NH-44 from Open-Meteo.
- For each zone and hazard (landslide, rockfall, flash flood, snow/ice): **score = exposure × trigger**, both 0–1. Exposure is how prone the stretch is; trigger is how strong the weather is.
- A zone takes its worst point. `overall` is the highest of the 4 hazards, with a range that widens for 12/24/48 h ahead.
- Level: **low** below 0.30, **medium** 0.30–0.65, **high** above 0.65. Confidence goes up when a report or past incidents agree.
- All thresholds are our own starting values in [`lib/risk/config.json`](lib/risk/config.json), to be tuned in the backtest. Full details: [docs/risk-model.md](docs/risk-model.md).

**Cells along the road.** Besides the six zones, the job scores 291 H3 cells (resolution 8, about 0.8 km² each at this latitude) that the highway passes through, each with its own slope (steepest centre-to-corner slope from the Copernicus 90 m terrain model, via Open-Meteo) and its nearest weather point. Zone 4 (Ramban–Ramsoo) has a median cell slope of 27.7°, zone 6 (Kashmir valley) 0.6°. `jobs/tools/build_hexes.py` builds `data/corridor_hexes.csv` and `data/hex_slope.csv`; `GET /api/v1/risk/hexes` serves them with outlines; zoom in on the map to see them.

**Backtest** ([docs/backtest.md](docs/backtest.md), `jobs/backtest.py`, run on 25 Nov 2026): of 16 verified incidents recent enough for archived forecasts, the 24 h forecast flagged the zone (medium or high) for 15 and the right hazard for 14; the 48 h forecast flagged the zone for 13. The cost is false alarms: 495 alarm days in 5994 zone-days at 24 h (about 2.5 per zone per 30 days). The sample is small; read the caveats in the doc.

**Storm replays** (`jobs/replay.py`, `lib/risk/replays.json`): on a dry day every score is 0, so the map has a "Weather on the map" picker with four verified past storms (snow at the Navyug Tunnel on 23 Jan 2026, landslides at Digdol on 6 Apr 2026, the Seri–Maroog flash flood on 20 Apr 2025, and the Jakheni–Chenani landslides on 26 Aug 2025 that began the 14-day Aug–Sep 2025 closure). Each is scored with the same rules on the weather that actually happened (ERA5 via the Open-Meteo archive), at 12:00 IST that day. A banner says it is a past storm, not today; nothing is written to the live scores. Served by `GET /api/v1/risk/replays` and `/api/v1/risk/replays/{id}`.

### Hourly job

[`jobs/run_risk.py`](jobs/run_risk.py) fetches the weather (one Open-Meteo call), saves it to `weather_readings`, scores the 6 zones for 0/12/24/48 h and writes 24 rows to `risk_scores`. Supabase pg_cron starts it at :07 and :37 every hour through GitHub's "run workflow" API (the :37 call is a retry and skips if :07 worked); GitHub's own schedule stays as a fallback ([`.github/workflows/risk-job.yml`](.github/workflows/risk-job.yml), `supabase/migrations/20261124210000_risk_job_scheduler.sql`). Each run then checks the new rows arrived.

Run it on your laptop without any key:

```bash
python3 -m venv jobs/.venv
jobs/.venv/bin/pip install -r jobs/requirements.txt
jobs/.venv/bin/python jobs/run_risk.py --dry-run
```

`--dry-run` fetches and scores, prints a table, and writes nothing. Run the tests with `jobs/.venv/bin/python -m pytest jobs/tests`.

- **Logs:** GitHub → **Actions** → **Risk job** → pick a run. A failed run is red and GitHub emails the repo owner.
- **Latest scores:** the `/status` page (locally: http://localhost:3000/status)
- **Run it now:** Actions → Risk job → **Run workflow**, or `gh workflow run risk-job.yml`.
- **Weather points:** [`jobs/points.json`](jobs/points.json), found with OpenStreetMap by [`jobs/tools/locate_points.py`](jobs/tools/locate_points.py).

## Testing

| What | How to run | Count (29 Nov 2026) |
| --- | --- | --- |
| Unit and API tests (Vitest): `decide()`, priority, schemas, problem+json, rate limits, the Aadhaar QR checker, every route's status codes with fake repositories | `npm test` (coverage: `npm test -- --coverage`) | 763 tests in 91 files (2 more skipped without keys), all passing; 46.6% of lines covered (most UI files have no unit tests) |
| Risk job (pytest) | `python3 -m pytest jobs/tests` | 175 passing |
| Database tests (pgTAP): RLS, roles, reports, Aadhaar, audit | `npm run db:test` (runs on the linked Supabase project inside a transaction that is rolled back; no Docker) | 259 passing |
| Playwright on Pixel 5 and a 360 px phone | `npm run build && npm run e2e` (`E2E_DB=1` for the tests that need keys) | 13 tests per phone, plus 8 signed-in flows with the demo accounts (unverified driver asked to get verified, vouched driver's report, offline outbox, the whole offline story, board, official update, TCU approving a new driver, Aadhaar demo QR) and a read-only walk through the demo script's screens as each account (no console errors, no failed `/api/v1` call), including TCU and a grower reaching their screens by tapping; 10 per phone run in CI without keys |
| Postman / newman | `npx newman run postman/RouteGuard.postman_collection.json -e postman/ci.postman_environment.json` | 42 requests |
| Smoke test after each deploy | `node scripts/smoke.mjs <url>` | health, ready, risk + 304, home, 401, 404, 405, headers |

CI runs all of these except the RLS tests and the keyed Playwright and Postman folders, on every pull request.

## Performance and scaling

Measured on 25 Nov 2026, `next start` on an Apple M4 laptop reading the real database, `node scripts/load/risk.mjs`, 10 connections:

| `GET /api/v1/risk` | p50 | p99 | req/s |
| --- | --- | --- | --- |
| Cold first request | 1069 ms | | |
| Warm (memory cache) | 3 ms | 6 ms | 2980 |
| With ETag (304) | 2 ms | 4 ms | 3449 |

Lighthouse 12.8 mobile (simulated slow 4G and 4× slower CPU), `next start` on the same laptop, 25 Nov 2026:

| Page | Performance | Accessibility | Best practices | SEO | LCP | TBT | CLS |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` (map) | 79 | 100 | 100 | 100 | 4.1 s | 130 ms | 0 |
| `/advisor` | 82 | 100 | 100 | 100 | 4.3 s | 30 ms | 0 |
| `/strip` | 84 | 100 | 100 | 100 | 4.0 s | 30 ms | 0 |

The map page first scored 27 (TBT 2,050 ms, CLS 0.6): the footer jumped when the scores arrived, and the 1 MB map library started at once. We now reserve the screen height and start the map when the browser is idle. Lighthouse 12 no longer has a PWA category, so there is no PWA score.

Risk is computed once an hour for everyone; reads are cached (ETag, `Cache-Control`, 60 s memory cache); writes go through a Postgres queue; the app is stateless and scales 0 to 3 replicas. The Azure replica test is not measured yet. Details: [docs/scaling.md](docs/scaling.md).

## Changes since Round 1

| Round 1 said | Now | Why |
| --- | --- | --- |
| Hosting on Vercel | Azure Container Apps (Azure for Students) | Google Cloud billing setup failed; Azure for Students needs no card and its credit covers the round |
| Supabase Auth, phone OTP | Clerk, one-time code by email | SMS is a paid Clerk feature on our free plan |
| Serwist service worker | Hand-written service worker | Full control over what is never cached (signed-in data) |
| Verified drivers | Same: drivers post reports only once verified, as the PPT said. Plus a written verification model, report confirmations and an audit log | Makes reports trustworthy; an addition, not a new feature |
| Drivers verified through their agent | Same, plus an optional Aadhaar Secure QR check (never required) | A second way to get verified; planned as P1 in section 3 of the plan |
| Extra languages on the cut list | English, Hindi and Urdu built | Users in J&K read Urdu and Hindi |
| `users.phone` in the ER diagram | Phone stays with Clerk; we keep only a verification level | Less personal data in our database |

The full table with the 10–15% budget is in [the plan](docs/round3/BUILD_PROMPT.md), section 3, and every decision is in [docs/decisions.md](docs/decisions.md).

### Added before the final demo

Each one makes one of the seven Round 1 features (PPT slide 6) easier to use; none is a new feature.

| Addition | Round 1 feature it improves | Where |
| --- | --- | --- |
| Read aloud: the phone reads the advice, the reason and the advisory line in the screen's language, with a Stop button. Hidden when the phone has no voice for that language | 4. Dispatch advisor | `src/ui/advice/speech.ts` |
| What would change the answer: up to two lines, such as "With 2 fewer days since picking: Divert", found by running the same `decide()` again with nearby values you typed. Only real changes are shown | 4. Dispatch advisor | `src/shared/what-if.ts` |
| Share the text summary: a button on the 48 h strip sends the plain-text summary (data time, raised zones, the "not an official police service" line, a link) through the phone's share sheet, or copies it. Under 5 KB in every language, and works offline from the saved copy | 7. Offline mode (text summary under 5 KB) | `src/ui/risk/share.ts` |
| Heading into risk: on `/board`, a truck whose current zone (from its last position) or next zone on the route is high now or within 12 h gets a mark that says it is advice only. Missing scores give no mark | 6. Shipment board | `src/shared/truck-risk.ts` |
| Play a past storm: in replay mode, Play / Pause steps the storm from now to +12, +24 and +48 h, about 2 s a step. The "past storm, not today" banner stays on screen; with reduced motion there is no Play, only the step buttons; the live map is unchanged | 2. 48-hour strip (and 1. the risk map it is shown on) | `src/ui/risk/replay-play.ts` |
| Backtest in the app: `/backtest`, linked from the map's "How this works", shows the hits table, false-alarm rate, date range, incident count, sources and the small-sample limit, all read from `lib/risk/backtest.json` (a pytest checks it says the same as `docs/backtest.md`) | 1. Live risk map (how far to trust its colours) | `app/[locale]/backtest/page.tsx` |
| Every screen a tap away: "Your screens" on `/me` lists each role's screens (TCU: the desk and every console page), TCU gets a "TCU desk" button in the header on every page, and screens that aren't for your role link onwards instead of ending there | All seven (the installed app has no address bar) | `src/ui/role-links.ts` |
| Past closures in each cell: tapping a hexagon also lists the verified closures nearest to it (date, hazard, place, hours closed when the source says, source link). 24 of the 27 land within 2 km of a road cell; the 3 at the old Jawahar Tunnel are 2.8 km off today's road and aren't shown | 1. Live risk map | `src/shared/cell-closures.ts` |
| When to leave: the road's H3 cells laid out in order from Srinagar to Jammu against the next 48 h, with a line for a truck leaving now, in 6, 12, 24 and 36 h, and how many high and medium cells each meets on the way. Works on storm replays too. Each cell uses the nearest forecast time; the 9 h travel time is our unsourced starting value and the screen says so | 1. Risk map, 2. 48-hour strip, 4. Dispatch advisor ("hold, but until when?") | `src/shared/departure.ts` |
| Where reports and the model disagree: confirmed road reports on cells the weather model scores Low for that same hazard get a dashed blue outline on the map, a list with "Show on map", and a line on the cell card. The score is never changed; the screen says so. Today's "now" cells only, not forecasts or replays | 1. Live risk map, 5. Road reports | `src/shared/model-gaps.ts` |
| Delay on the board: each truck shows how many hours it is past the ETA its agent set, or, before that, the delay its advice gave when it was saved ("6 h or more", "by parcel train from Budgam"), only while the truck still follows that advice (planned, holding or moving). Delivered, stuck, railed and diverted trucks show none unless they are past their ETA | 6. Shipment board (last seen, ETA, **delay**) | `src/shared/board-plan.ts` |
| Who gets a rail or cold-store slot first: `/board` lists the lots still waiting (planned or holding), most urgent first by today's priority score (share of shelf life used × load value), with the days since picking. Advice only; the railway and cold stores decide | 4. Priority score (PPT slides 13 and 17: slots go to the lots that would spoil first; cut-list item 1) | `src/shared/board-plan.ts` |
| Alerts for my route: on `/me`, people with a board can tick the zones on their trucks' routes in one tap, then save. Nothing follows a route by itself | Alerts to drivers whose route crosses a zone (PPT slide 11) | `src/ui/me/AlertsCard.tsx` |
| How much rain tips this cell: the cell card gives the rain in 72 h at which the cell's landslide score turns Medium and High, worked backwards from the job's own rule and its slope, or says rain alone can't get it there and the score it stops at. Labelled as our own starting thresholds; the same table is checked against the Python job in `jobs/tests/test_tipping.py` | 1. Live risk map | `src/shared/tipping.ts` |

## Team

| Member | Owns |
| --- | --- |
| Aryaveer | Backend lead, data, security, reviews (Step 0, WP-A); demo seed, demo script, README, load test |
| Madhusudan | Field data, reports, police updates, alerts (WP-B); OpenAPI, Swagger and Postman |
| Navaya | Map, risk read path, priority score (WP-C); the advice engine |
| Riya | UI/UX, languages, offline, frontend tests (WP-D) |

Pull requests: [github.com/aryavsparihar/nh44-routeguard/pulls?q=is:pr](https://github.com/aryavsparihar/nh44-routeguard/pulls?q=is%3Apr). Each member's notes: `docs/qna/<name>.md`.

## Limitations

- The incident history is small (27 verified rows) and incomplete, so the backtest is weak evidence.
- Thresholds and advice assumptions are starting values, kept in `lib/risk/config.json` and `config/` with notes.
- GPS can be spoofed; a report's location is what the phone says.
- Clerk runs as a development instance.
- No read replicas; one database.
- Translations are checked by team members, not professional translators, and the safety strings are not reviewed yet.
- The Aadhaar check proves a card's QR is genuine, not that the person scanning it is the cardholder (no holder binding). We are not registered with UIDAI as an offline verification agency (OVSE); real use would need that and a legal review. It has UIDAI's current certificates pinned but has only been tried with our demo key (`docs/demo/aadhaar-demo-qr.png`), not a real card ([runbook](docs/runbook.md#aadhaar-qr)). `manual_review` results have no admin screen yet.

## Setup from a fresh clone

You need Node.js 24 and, for the risk job, Python 3.12.

1. Clone and install:
   ```bash
   git clone https://github.com/aryavsparihar/nh44-routeguard.git
   cd nh44-routeguard
   npm install
   ```
2. `cp .env.example .env.local` and fill in the values (comments in the file say where each comes from; [docs/runbook.md](docs/runbook.md) has the dashboard steps). With no keys at all the app still starts: public pages show "not set up" states and everyone is signed out.
3. `npm run dev` and open http://localhost:3000.
4. Optional: `node scripts/seed-demo.mts` (needs the secret keys) for the demo accounts and data.
5. VS Code: `.vscode/settings.json` and `pyrightconfig.json` set the editor up (the project's TypeScript, the `jobs/.venv` Python, no reformat on save), so a fresh checkout shows no red lines: `npx tsc --noEmit`, `npm run lint` and Pylance's basic check all pass. If Python imports are still underlined, pick the interpreter once: Cmd+Shift+P → **Python: Select Interpreter** → `jobs/.venv`.

### Run the demo again (every time)

Do this before every demo or practice run, from the project folder. One-time emulator setup (Android SDK, the `RouteGuard_Pixel` emulator): [docs/demo/emulator.md](docs/demo/emulator.md). The full checklist with who says what: [docs/demo-script.md](docs/demo-script.md).

1. **Get the latest code** (skip if nothing changed):
   ```bash
   git pull && npm install
   ```
2. **Terminal 1: start the app.** First stop any old one: press Ctrl+C in its terminal (if port 3000 is still busy, `lsof -ti tcp:3000 | xargs kill`). Then a production build, because offline mode and installing only work in one (not with `npm run dev`):
   ```bash
   npm run build && npm start
   ```
3. **Terminal 2: start the phone.**
   ```bash
   npm run demo:phone
   ```
   Every line should start with ✓. It starts the emulator with software graphics (`-gpu swiftshader_indirect`; with the Mac's GPU the map is blank), restarts one already running with the wrong graphics, waits for it to boot, points its `localhost:3000` at the laptop (`adb reverse`) and checks the app answers. Safe to run again at any time, for example after the emulator was closed. Don't start it with a bare `emulator -avd …`: its saved Quick Boot state can bring the blank map back.
4. **Fresh demo data, within 2 hours of presenting** (demo reports expire like real ones; needs the secret keys):
   ```bash
   node scripts/seed-demo.mts
   ```
5. **Check everything** (it only reads; every line must say PASS):
   ```bash
   node scripts/demo-check.mjs http://localhost:3000
   ```
6. **On the emulator:** open RouteGuard from the home screen icon. If the icon is gone: Chrome → `http://localhost:3000` → menu (⋮) → **Add to Home screen** → **Install**. Scroll the map once so its tiles are saved for offline. Sign in with a demo account above (code `424242`) if you'll show the board or `/me`.

**Show offline** (airplane mode alone is not enough, because `adb reverse` goes over the emulator's own cable):
```bash
adb shell cmd connectivity airplane-mode enable && adb reverse --remove tcp:3000
```
**Back online:**
```bash
adb shell cmd connectivity airplane-mode disable && adb reverse tcp:3000 tcp:3000
```

**When you're done:** `adb emu kill` closes the emulator; Ctrl+C in terminal 1 stops the app.

### Changing the database

Don't edit tables in the Supabase dashboard. Add a migration instead, so everyone stays in sync:

```bash
npx supabase migration new <short_name>   # write your SQL in the new file
npm run db:push                           # apply it (needs access to the project)
npm run db:types                          # refresh lib/database.types.ts
```

## Environment variables

Every name the app reads is in [`.env.example`](.env.example) with a comment; CI fails if code reads one that isn't listed.

| Name | Secret? | What it is |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | no (browser) | Supabase API URL and publishable key; RLS protects the data |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | no (browser) | Clerk publishable key |
| `CLERK_SECRET_KEY` | **yes** | Clerk server key |
| `DATABASE_URL` | **yes** | Supabase transaction pooler (port 6543), `routeguard_app` login |
| `JOBS_SECRET` | **yes** | Password for the queue worker endpoint |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | private key **yes** | Web Push |
| `FEATURE_REPORTS_WRITE`, `FEATURE_PUSH` | no | Set to `false` to pause reports or alerts |
| `FEATURE_AADHAAR_QR`, `AADHAAR_ALLOW_TEST_CERT` | no | `true` turns on the Aadhaar QR check / also accepts the demo key |
| `AADHAAR_FINGERPRINT_KEY` | **yes** | Key for Aadhaar card fingerprints (one card, one account). Needed when the Aadhaar check is on; set once |
| `LOG_LEVEL`, `CSP_REPORT_ONLY`, `DEPLOYMENT_VERSION`, `NEXT_PUBLIC_CLERK_KEYLESS_DISABLED`, `NEXT_PUBLIC_CLERK_TELEMETRY_DISABLED` | no | Server settings |
| `SUPABASE_URL`, `SUPABASE_SECRET_KEY` | **yes** | Python job only, GitHub Actions secrets. The secret key skips RLS; never in the app |

Secrets live in `.env.local` on our machines and in Container Apps secrets in production. Never commit them.

## Working together

1. Work on a branch and open a PR to `main`.
2. Wait for CI to go green, and try your change locally with `npm run dev`.
3. Another member reviews it, then it is merged with "Create a merge commit" (never squash).
