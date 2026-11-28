# Security

RouteGuard is advisory and not an official police service.

## How do we stop X?

Each row names the protection, where it lives and what tests it. "CI" means it runs on every pull request in `.github/workflows/ci.yml`.

| Threat | How we stop it | Where | Tested by |
| --- | --- | --- | --- |
| Signed-out or wrong-role access to the API | `withApi({ access })` checks the Clerk session and role before any handler runs: 401 signed out, 403 wrong role | `src/server/http/with-api.ts`, `guards.ts` | `with-api.test.ts`, `guards.test.ts`; `defineRoutes()` (`router.ts`) refuses a handler not made by `withApi()`; `app/api/routes.test.ts` fails if any route file other than the one entry point `app/api/[...path]/route.ts` appears |
| Signed-out or wrong-role access to pages | `proxy.ts` sends signed-out visitors of `/board`, `/report/new`, `/admin/...` to sign-in; each page calls `requirePageRole()` (wrong role shows 404) or, for `/report/new`, `requirePageSignIn()` (wrong role sees why) | `proxy.ts`, `src/server/auth/page.ts` | `protected-pages.test.ts`, `proxy.test.ts` |
| A route that forgets a check | Row Level Security on every table: each request's transaction switches to `anon` or `authenticated` with the caller's verified Clerk claims, and the database checks again. The app's login `routeguard_app` can read nothing without switching | `supabase/migrations/*_rls_*.sql`, `*_app_db_role.sql`, `src/server/db/index.ts` | `supabase/tests/rls.test.sql` (`npm run db:test`); a test fails if any table has RLS off; `src/server/db/rls.test.ts`; `npm run db:orm-check` on the real login |
| SQL injection | Queries are Drizzle query builders or `sql` templates, which send every value as a bound parameter, with values that passed zod `.strict()`. `sql.raw()` is allowed only in `src/server/db/`. Database errors keep only the SQLSTATE, never the SQL or its parameters | `src/server/**/*.repository.ts`, `src/server/http/db-errors.ts`, `src/server/http/body.ts` | `scripts/ci/check-no-sql-raw.sh` in CI; `users.repository.test.ts` checks the generated SQL; `db-errors.test.ts`; `body.test.ts` (unknown fields 422) |
| XSS (script in user text) | React escapes all text; `dangerouslySetInnerHTML` is banned; the CSP only runs scripts from our origin, Clerk and Cloudflare's captcha, and blocks `eval` in production | `src/server/security-headers.ts`, `scripts/ci/check-no-inner-html.sh` | `security-headers.test.ts`; CI fails on `dangerouslySetInnerHTML` |
| CSRF (another site posting as you) | Every POST, PUT, PATCH, DELETE must carry an `Origin` that matches our host, or it gets 403 before the handler runs. CSP `form-action 'self'` | `src/server/http/guards.ts` (`checkOrigin`) | `guards.test.ts`, `with-api.test.ts` ("403 for a cross-site POST") |
| Clickjacking (our page in someone's frame) | `frame-ancestors 'none'` and `X-Frame-Options: DENY` | `src/server/security-headers.ts` | `security-headers.test.ts` |
| Downgrade to http, MIME sniffing, leaking URLs | HSTS (2 years), `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `upgrade-insecure-requests`; no `X-Powered-By` | `security-headers.ts`, `next.config.ts` | `security-headers.test.ts` |
| Camera, location or mic used by something else | `Permissions-Policy`: camera and location for our own pages only, microphone, payment and USB off | `security-headers.ts` | `security-headers.test.ts` |
| Secret keys in git | `.env*` is gitignored (only `.env.example`); gitleaks scans every commit of a PR | `.gitignore`, CI job "Secret scan (gitleaks)" | CI |
| Secret keys in the browser | Every module that reads a server secret starts with `import "server-only"` (the build fails if browser code imports one), and CI checks that rule. After the build, CI searches the browser bundle and prerendered pages for key-shaped values (secret key prefix plus key characters, a `service_role` claim, a Postgres URL with a password) and, when the secrets are set (deploy builds), for their exact values | `src/server/*`, `lib/clerk/env.ts`, `scripts/ci/check-bundle-secrets.sh` | CI ("No secret keys in the browser bundle or prerendered pages; secret readers are server-only") |
| A setting nobody knows about | Every env var the app reads must be in `.env.example` | `scripts/ci/check-env-example.sh` | CI |
| Vulnerable dependencies | `npm audit`: high or critical anywhere fails CI; for packages that ship in the app, moderate already fails. Dependabot alerts are on for the repo (since 2026-11-24) | `.github/workflows/ci.yml`, repo settings | CI |
| Huge or malformed request bodies | JSON bodies over 32 KB get 413 (counted while reading, not trusted from `Content-Length`); wrong type 415; bad JSON 400; unknown or invalid fields 422 | `src/server/http/body.ts` | `body.test.ts` |
| Error messages leaking internals | Unknown errors become a generic 500 problem+json with only the request id; logs redact tokens, cookies and phone numbers and never log query strings | `src/server/http/problem.ts`, `logger.ts` | `problem.test.ts`, `with-api.test.ts`, `logger.test.ts` |
| Someone giving themselves TCU (admin) or the old police role | Users can only pick grower, trader, agent or driver; column grants stop a user token writing `users.role`; only `admin_set_role()` changes roles (admin only, not on yourself, reason required) | `supabase/migrations/20261124200000_admin_set_role.sql`, `src/server/users/` | `rls.test.sql`, `users.routes.test.ts` |
| Editing or deleting the audit log | Rows only come from `write_audit()`, which takes the actor from the token; a trigger refuses update, delete and truncate, even by the owner | `20261124160007_rls_policies.sql` | `rls.test.sql` |
| Bad query strings returning everything | Every query string goes through a zod `.strict()` schema (`readQuery`): `?zone=abc`, an unknown horizon or an extra parameter is a 400 problem+json, never an unfiltered 200 (L7). Cursors must match their exact format | `src/server/risk/risk.schemas.ts`, `src/server/schemas/zone-query.ts`, `src/server/incidents/incidents.schemas.ts` | `risk.routes.test.ts`, `lists.routes.test.ts` |
| Personal data in public lists | Public lists select named columns only: reports come from the `public_reports` view (no user id), official updates leave out `created_by`, incidents show verified rows only | `src/server/reports/`, `src/server/official-updates/`, `src/server/incidents/` | `lists.routes.test.ts`; `rls.test.sql` for the view |
| Nonsense advice input | `POST /api/v1/advice` takes a zod `.strict()` body: known varieties and destinations, tonnes 0.1–40, whole days 0–120, light or heavy; anything else is 422. Nothing is stored | `src/server/advice/advice.schemas.ts` | `advice.routes.test.ts` |
| Fake or untraceable official updates | Only TCU (admin) can post (`withApi` role check, then RLS). Every update needs an https source link (no `http:`, `javascript:` or user:password links; the database checks the prefix again) and who published it. Edits keep the old version; deletes are soft with a reason | `src/server/official-updates/`, `src/server/schemas/https-url.ts` | `admin.routes.test.ts`, `official-updates.schemas.test.ts`, `rls.test.sql` |
| A privileged change with no audit entry | Official update writes and road status changes run their `write_audit()` call in the same transaction, so a failed audit undoes the change. Role changes already do this inside `admin_set_role()` | `src/server/audit.ts` (`auditSql`), the repositories | `rls.test.sql` |
| Marking Mughal Road or the parcel train open without a source | `PATCH /api/v1/admin/road-status` is admin only and refuses "open"/"closed" without an https source | `src/server/road-status/` | `admin.routes.test.ts`, `rls.test.sql` |
| Flooding the API (spam reports, role guessing, advice scraping) | Shared limits counted in Postgres, so they hold across replicas: 60 advice requests a minute per IP, 5 role attempts an hour per user (onboarding and admin role changes), 10 reports and 30 confirmations or flags an hour per user. Over the limit is 429 problem+json with `Retry-After`. The IP is the first `X-Forwarded-For` entry (set by the Container Apps ingress) and is stored only as a keyed hash; rows go after a day. The counter lives in the private schema, which Supabase's REST API doesn't expose. If the counter's database is down, requests go through and a warning is logged | `src/server/http/rate-limit.ts`, `20261125140000_rate_limits.sql` | `rate-limit.test.ts`, `rate-limit.routes.test.ts`, `rls.test.sql` |
| Bad or dangerous photo uploads | Photos are checked by their first bytes (JPEG, PNG or WebP only; the file name and type are ignored), at most 5 MB (counted while reading), at most 40 megapixels when decoded, then re-encoded to WebP, which removes EXIF and GPS. They go to a private bucket that only takes WebP under the uploader's own folder; reading needs a visible report, and the server sends the bytes itself so the storage path (which holds the uploader's user id) never leaves the server | `src/server/reports/photo.ts`, `storage.ts`, `src/server/http/body.ts` (`readMultipart`), `20261125160000_reports_write.sql` | `photo.test.ts`, `reports.routes.test.ts` (fake JPEG refused, EXIF gone, 413), `rls.test.sql` (bucket policies) |
| Forged, tampered or oversized Aadhaar QR; keeping Aadhaar data | The QR's RSA-SHA256 signature is checked against certificates pinned in the repo with their SHA-256 fingerprint; the digits are capped at 16,000 and the unzipped data at 64 KB (zip bombs); the demo test key counts only with `AADHAAR_ALLOW_TEST_CERT=true`. Only the verdict, last 4 digits and versions are stored; the request body is never logged and `/verify` is never cached by the service worker. 5 tries an hour | `src/server/aadhaar/`, `src/server/aadhaar/aadhaar.controller.ts`, `20261125220000_aadhaar_qr.sql` | `secure-qr.test.ts` (tampered byte, wrong key, truncated, zip bomb, name mismatch, no QR or name in logs), `rls.test.sql`, `e2e/signed-in.spec.ts` |
| Phone or truck numbers in report notes | Notes are masked before saving (Indian mobile numbers and vehicle plates become "•••"), at most 280 characters; control characters are refused (422). Notes show as text (React escapes them) | `src/server/reports/mask.ts`, `reports.schemas.ts` | `mask.test.ts`, `reports.routes.test.ts`, `xss.test.tsx` |
| Fake reports or fake confirmations | Only verified drivers, agents and TCU can post; the position must be inside the corridor box; a report only goes live straight away from a verified account or TCU. Confirmations need a verified account, one per person, never on your own report, and only count with a position within 2 km. Three flags hide an unconfirmed report; admins can hide, clear or restore with a reason, audited | `src/server/reports/`, `20261125160000_reports_write.sql`, `config/report-rules.json` | `rls.test.sql`, `reports.routes.test.ts` |
| Joining someone's fleet uninvited, or guessing invite codes | A driver joins only by typing a one-time code (32^8 combinations) made by the agent; codes expire; `accept` is limited to 5 tries an hour per user; a used or expired code is refused | `private.accept_agent_invite`, `src/server/fleet/fleet.controller.ts` (`accept`) | `rls.test.sql` (unknown, used, repeat), `shipments.routes.test.ts` |
| An agent assigning or vouching for someone else's driver | A trigger refuses a `driver_id` outside the agent's fleet; `vouch_driver` only finds drivers whose `agent_id` is the caller; vouching is audited | `shipments_check_driver`, `private.vouch_driver` | `rls.test.sql` (outside-fleet driver 23514, other agent's vouch P0002) |
| Misuse by an approved user (false reports, following or looting trucks) | Every account waits for TCU approval; a driver's location is opt-in, rounded to about 1 km and seen only by their own agent; the public map never shows who sent a report; flags take a report off the map; TCU actions are audited. The terms of use forbid this misuse, and every new account must agree to them before asking for a role (the version and the database's time are stored) | `app/[locale]/terms/page.tsx`, `20261129010000_terms_acceptance.sql`, `src/server/users/users.schemas.ts` | `rls.test.sql` (no terms version 42501, time set by the database), `users.routes.test.ts` (422 without the current version) |
| Tracking drivers | Location is sent only by the assigned driver, only with `location_consent` on, only for a shipment that isn't delivered, and stored rounded to about 1 km | `private.shipment_location` | `rls.test.sql` (no consent 55000, other driver P0002, rounding) |
| Live updates leaking other people's shipments | Realtime runs with the user's own token, so RLS filters every change; the change only triggers a reload through our API | `src/ui/board/useShipments.ts`, migration `20261125180000_shipments_fleet.sql` | `rls.test.sql` (publication), RLS rows above |
| A report photo link showing who took it | The photo route reads the bytes and sends them; no redirect, so the storage path (which holds the user id) never reaches the browser | `src/server/reports/reports.controller.ts` (`photo`) | `reports.routes.test.ts` |
| Open redirect after sign-in | `redirect_url` is reduced to a path on our own origin, otherwise `/me` | `src/ui/auth/EmailCodeSignIn.tsx` (`safeRedirect`) | `safe-redirect.test.ts` |
| Deleting an account by accident or by a stray request | `DELETE /api/v1/me` needs the body `{ "confirm": "DELETE" }`, a signed-in session and passes the Origin check; the TCU account can't delete itself; it is audited (`user.deleted`) | `src/server/users/users.controller.ts` (`closeAccount`), `private.delete_my_account` | `users.routes.test.ts`, `rls.test.sql` |
| Keeping a driver's position too long | Cleared when sharing is turned off and 7 days after delivery (pg_cron) | `20261125190000_location_retention.sql` | `rls.test.sql` (5 checks) |
| Offline copies leaking private data | The service worker never caches signed-in pages or APIs, writes, or API answers marked `private`/`no-store`; your board copy sits in IndexedDB under your user id; sign-out wipes IndexedDB and every cache | `public/sw.js`, `src/ui/offline/private-store.ts` | `sw-policy.test.ts` |
| A queued report posted as someone else | The outbox checks `GET /api/v1/me` and sends only the signed-in author's reports, with the original `Idempotency-Key`; sign-out empties it | `src/ui/offline/outbox.ts` | `outbox.test.ts` |

### Gaps we know about

- **Error tracking.** Sentry comes with A7.
- **Inline scripts.** The CSP allows inline scripts because nonces don't work with Partial Prerendering. See `docs/decisions.md` (A5).
## Security headers

`next.config.ts` sends these on every response (pages, API and static files). They are built in `src/server/security-headers.ts`.

- `Content-Security-Policy`: scripts only from our origin (inline allowed), the Clerk host for our instance, Cloudflare's captcha and Clerk's bot protection. Connections only to our origin, Clerk, our Supabase project (https and wss), the map tiles and Clerk's bot protection. No plugins, no framing by other sites, forms post only to us. `eval` only in development.
- The Clerk host is decoded from `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and the Supabase host comes from `NEXT_PUBLIC_SUPABASE_URL`, so the policy names exact hosts, not wildcards. Without keys, those hosts are left out.
- `CSP_REPORT_ONLY=1` sends the same policy as report-only (the browser logs problems in the console and blocks nothing). It is an emergency switch for deploy day only.
- `Strict-Transport-Security`, `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Cross-Origin-Opener-Policy`, `Permissions-Policy`.

Checked in a browser on 2026-11-24 with `next start`: the home page, `/status` and Clerk's sign-in form (up to the email code screen) load with no CSP violations in the console.

## How RLS works here

The API checks roles in `withApi()`. The database checks again with Row Level Security, so a route that forgets a check still can't leak or change rows. The server talks to Postgres with Drizzle as `routeguard_app`, a login with no rights of its own: each request is one transaction that switches to `anon` or `authenticated` and sets the caller's Clerk claims (`sub`, `metadata.role`), which is what `auth.jwt()` reads. Only the hourly risk job (GitHub Actions) and the seed script use the secret key, which skips RLS. The queue worker (`POST /api/v1/internal/jobs/run`) switches to a third role, `routeguard_worker`, which can only run the job functions; it gets there only after the `X-Jobs-Secret` check (constant-time, against `JOBS_SECRET`).

Policies read two values from the Clerk token:

- `private.jwt_sub()`: the Clerk user id (`user_...`), or null when signed out.
- `private.jwt_role()`: `metadata.role` from Clerk public metadata, which users can't edit.

Migrations: `supabase/migrations/20261124160006_rls_helpers.sql` and `20261124160007_rls_policies.sql`. Tests: `supabase/tests/rls.test.sql` (run `npm run db:test`; everything is rolled back). `supabase test db --remote` does the same but needs Docker.

| Table | Who reads | Who writes | Tested |
| --- | --- | --- | --- |
| `zones`, `hexes`, `risk_scores` | everyone | risk job only | – |
| `incidents` | everyone, verified rows only | risk data team (secret key) | anon sees no unverified rows |
| `road_status` | everyone | admins update | grower update changes nothing |
| `official_updates` | everyone (not deleted); TCU also sees deleted ones | TCU, as itself; no hard delete | grower blocked, TCU allowed, deleted hidden |
| `reports` | the author; admins | add: as yourself, unconfirmed, source matches role. Admins update | wrong source, pre-confirmed, other name all blocked |
| `public_reports` (view) | everyone; no `user_id`, no `photo_path`, no hidden rows | nobody (read-only) | columns absent, hidden row absent, write blocked |
| `report_confirmations` | your own; admins | driver, agent, TCU; not your own report | own report blocked, grower blocked |
| `report_flags` | your own; admins | any signed-in user, once per report | second flag refused |
| `users` | your own row; agents their drivers; admins all | create your own row with grower/trader/agent/driver and a terms version (the database sets the time); update only `display_name`, `language`, `location_consent`, `consent_version` | self-promotion, police sign-up, verification level all blocked |
| `shipments` | the owner agent, the creator, the assigned driver; admins | growers, traders and agents create as themselves; the owner agent updates and can't hand it to another agent | other agent's shipment hidden and unchanged |
| `verifications` | admins | server functions only (A4, P1) | driver can't verify themselves |
| `audit_log` | admins | only through `write_audit()`; no update, delete or truncate, even by the owner | all three blocked, actor taken from token |
| `admin_set_role()` (function) | – | admins only, never on themselves, reason required; writes the role and the audit row in one transaction | non-admin, self-change, empty reason blocked; audit row checked |
| `agent_invites` | the agent who made them | only through `create_agent_invite()` and `accept_agent_invite()` | grower can't make one, driver reads none |
| `idempotency_keys` | your own | your own | someone else's key blocked |
| `weather_readings` | nobody | risk job only | – |
| `push_subscriptions` | your own | add or change only through `save_push_subscription()` (signed in with a role, known zones, at most 10 browsers); delete your own; the worker reads them only through `push_targets()`; deleted with the account | direct insert and update blocked, grower sees and deletes nobody else's, no role blocked, worker can't read the table, account deletion removes them |
| `job_dead_letters` | admins | only `private.bury_job()` (the queue functions) | driver reads none, admin reads them |
| queue `pgmq.q_jobs` and the job functions | nobody directly | `enqueue_job()`: signed-in writes, known job names and id-only payloads up to 2 KB. `read_jobs()`, `ack_job()`, `fail_job()`: only `routeguard_worker` | unknown job and big payload refused, signed-in user can't read jobs, worker can't read `users` |

The SQL policies still name `police` next to `admin` in a few places. That is harmless: `private.jwt_role()` never returns `police` since the merge into TCU (`20261126040000_tcu_approval.sql`), so only TCU matches. Changing them would need a migration for no change in behaviour.

Signed-out visitors (`anon`) have no access at all to `users`, `reports`, `shipments`, `verifications`, `report_confirmations`, `report_flags`, `audit_log` and `idempotency_keys`.

The tests also check that every table in `public` has RLS on, and that the database refuses 50 tonnes, a 281-character note and an official update that ends before it starts.

## Roles

- A user asks for grower, trader, agent or driver once (`POST /api/v1/me/onboarding`). The row is `pending` (a trigger forces it for self-signups) and nothing goes to Clerk. TCU approves or rejects it (`POST /api/v1/admin/users/{id}/review` → `public.tcu_review_user`, audited); only an approval puts the role into Clerk.
- TCU (`admin`) is the only staff role. The app can't give `admin` or `police` (zod refuses them, `admin_set_role` refuses them again); the police role was merged into TCU, and a token that still says "police" counts as no role (`roleFromClaims`, `private.jwt_role`).
- `private.jwt_role()` returns the token's role only when the caller's `users` row has the same role, is approved and isn't deleted. So even a token with a role can't act for a pending, rejected or deleted account.
- TCU moves approved users between the self-service roles with a reason (`PATCH /api/v1/admin/users/{id}/role`), and every change is in `audit_log`.
- The role lives in Clerk `publicMetadata.role` (users can't edit it) and is mirrored in `users.role`. The database is written first, then Clerk, so the token never holds a role the database and the audit log don't know about.
- Pages: `proxy.ts` sends signed-out visitors of `/board`, `/report/new` and `/admin/...` to sign-in; each page then checks the role with `requirePageRole()`. API routes: `withApi()` checks every route; `defineRoutes()` refuses anything else, and `app/api/routes.test.ts` fails if any route file other than the one entry point appears.

## Web Push endpoints

The queue worker sends a request to each browser's push endpoint, so an endpoint is an address our server will call. The API accepts only the browsers' own push services over https on port 443 (`fcm.googleapis.com`, `updates.push.services.mozilla.com`, `web.push.apple.com`, `*.push.apple.com`, `*.notify.windows.com`; `src/server/push/push.schemas.ts`), and the worker checks again before sending. Anything else (an internal address, a metadata service, another site) is refused with 422. Payloads carry no personal data: the hazard, the zone number, the update's title and source, and a link to our own page; the service worker opens only our own paths.

