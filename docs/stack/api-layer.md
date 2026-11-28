# Our API layer: withApi, problem+json, rate limits

**In one line:** one wrapper, `withApi()`, gives every API route the same sign-in check, error format, logging and limits, so each route only does its own job.

## What it is

Our own small code in `src/server/http/`, not a library. The API is split into modules (reports, risk, users, shipments, ...). Each module has **one controller** (`src/server/<module>/<module>.controller.ts`, all its handlers) and **one router** (`<module>.routes.ts`, every path it answers). `src/server/routes.ts` lists every module's router. Every handler is wrapped:

```ts
// src/server/reports/reports.controller.ts
const create = withApi(
  { access: ["driver", "agent", "admin"], rateLimit: "report" },
  async ({ req, caller }) => { /* the handler's own work */ },
);
export const reportsController = { list, create, confirm, flag, photo, adminList, moderate };

// src/server/reports/reports.routes.ts
export const reportsRoutes = defineRoutes({
  "/api/v1/reports": { GET: c.list, POST: c.create },
  "/api/v1/reports/[id]/confirm": { POST: c.confirm },
  // ...
});
```

Next.js finds a route by its folder, so each path keeps an `app/api/.../route.ts`, which is one line: `export const { GET, POST, PUT, PATCH, DELETE } = reportsRoutes["/api/v1/reports"];`

## Why we built it

- A route can't "forget" the sign-in check, the error format or the request id. `defineRoutes()` refuses any handler `withApi()` didn't make, and `app/api/routes.test.ts` fails the build if a route file is anything but its one line.
- One place per module: a reviewer opens `reports.routes.ts` to see every reports path, and `reports.controller.ts` to see every reports handler.
- Every error looks the same to the app, Postman and the judges.

## Where it is in our project

| Path | What it does |
| --- | --- |
| `src/server/routes.ts` | Every module's router: the whole API in one file |
| `src/server/<module>/<module>.controller.ts` | All of one module's handlers |
| `src/server/<module>/<module>.routes.ts` | All of one module's paths, and which handler answers each method |
| `src/server/http/router.ts` | `defineRoutes()`: checks every handler is from `withApi()`, answers unlisted methods with a JSON 405 |
| `src/server/http/with-api.ts` | The wrapper: request id, logging, access check, Origin check, rate limit, errors |
| `src/server/http/errors.ts` | `NotFoundError`, `ForbiddenError`, `ConflictError`, `ValidationError` ... |
| `src/server/http/problem.ts` | Turns any error into problem+json |
| `src/server/http/body.ts` | `readJson(req, schema)` and `readQuery(req, schema)` |
| `src/server/http/rate-limit.ts` | The limits, counted in Postgres |
| `src/server/http/caller.ts` | Reads the Clerk user id and role from the session |
| `src/server/http/README.md` | How to add a path to a module, with a full example |

## How it works in RouteGuard

**1. Access.** `access: "public"`, `"signed-in"` or a list of roles like `["admin"]`. Signed out gets **401**, wrong role gets **403**.

**2. CSRF check.** Writes (POST, PUT, PATCH, DELETE) need an `Origin` header that matches our host, or they get 403. Browsers send it; in Postman you add it by hand.

**3. Errors as problem+json** (RFC 9457, `Content-Type: application/problem+json`):

```json
{
  "type": "about:blank",
  "title": "Invalid input",
  "status": 422,
  "detail": "Some fields are not valid.",
  "instance": "/api/v1/shipments",
  "request_id": "…",
  "errors": [{ "path": "truck", "message": "Not a truck number. Use a format like JK05G7712 or 22BH1234AA." }]
}
```

Status codes we use (full list with examples in [status-codes.md](status-codes.md)): 400 bad JSON or bad query, 401, 403, 404, 405, 409 conflict, 413 too big, 415 wrong content type, 422 bad body fields, 429 too many requests, 503 a service is down.

**4. Request id.** Every answer has an `X-Request-Id` header, also in the log line and in the error body, so one id finds the matching log.

**5. Rate limits**, counted in Postgres (`private.rate_limit_hit()`), so they hold across several servers. Over the limit gives 429 with `Retry-After`.

| Name | Limit |
| --- | --- |
| advice | 60 a minute per IP |
| report | 10 an hour per user |
| confirmation | 30 an hour per user |
| role | 5 an hour per user |
| verification | 5 an hour per user |
| push | 20 an hour per user |
| review (TCU approvals) | 120 an hour per user |

These limits are our own choices, not figures from a source.

**6. Caching for public reads.** `/api/v1/risk` sends an `ETag` (the latest run time). A phone that sends it back gets `304 Not Modified` with no body. See `docs/scaling.md`.

## Questions you may be asked

**Q: Where are your controllers and routers?**
A: One of each per module. `src/server/reports/reports.controller.ts` holds every reports handler; `src/server/reports/reports.routes.ts` lists every reports path and which handler answers it; `src/server/routes.ts` lists every module's router. The `route.ts` files under `app/api/` are one line each, because Next.js finds routes by folder.

**Q: Why not one catch-all route with your own router, like Express?**
A: Next.js routes by folder, and its build checks each route file's types and params. A catch-all would hide our paths from Next and from its type check. The one-line route files keep Next's routing, and the module routers keep each module in one place.

**Q: What happens if a developer forgets to check the role in a new route?**
A: Three locks. `defineRoutes()` refuses a handler that isn't from `withApi()`, at start-up. A test fails if a route file is anything but its one line. And the database's Row Level Security checks again, so even a wrong route can't read rows the caller may not see.

**Q: Why problem+json?**
A: It's a standard (RFC 9457), so any client knows where to find the status, a readable message and the field errors.

**Q: What is the difference between 400 and 422?**
A: 400: we couldn't read the request (broken JSON or a bad query string). 422: we read it, but a field is wrong, like a bad truck number.

**Q: Why store rate limits in the database and not in memory?**
A: On Azure the app can run as up to 3 copies. A memory counter would be per copy, so someone could get 3 times the limit. Postgres is shared.

**Q: What is CSRF and how do you stop it?**
A: Another website tricking your browser into sending a request to us with your cookies. We refuse any write whose `Origin` isn't our own site.
