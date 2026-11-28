# Writing an API route: controller, router, `withApi()`

The API is split into modules, one per area of `src/server/` (reports, risk, users, shipments, ...). Each module has:

- **one controller**, `<module>.controller.ts`: every HTTP handler of the module, each made with `withApi()`, exported together as one object (`reportsController`);
- **one router**, `<module>.routes.ts`: every path the module answers and which handler answers each method (`defineRoutes()` in `router.ts` fills in a JSON 405 for the rest);
- its `*.schemas.ts` (zod), `*.repository.ts` (database) and, where there is logic, `*.service.ts`.

`src/server/routes.ts` lists every module's router: the whole API in one file. Every `/api/*` request comes in through one route file, and `api` finds the path in those routers (most specific pattern first: plain segment, then `[param]`, then catch-all, the order Next.js uses for folders):

```ts
// app/api/[...path]/route.ts, the only API route file
import { api } from "@/src/server/routes";

export const { GET, POST, PUT, PATCH, DELETE } = api;
```

`withApi()` gives every handler request ids, logging, the login and role check, the Origin (CSRF) check and problem+json errors, so the handler only does its own job.

## A full example: adding a path to a module

```ts
// src/server/shipments/shipments.controller.ts
import { z } from "zod";
import { readJson } from "@/src/server/http/body";
import { ConflictError } from "@/src/server/http/errors";
import { created } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { truckNumber } from "@/src/server/schemas/common";

const newShipment = z
  .object({
    truck: truckNumber,
    tonnes: z.number().min(0.1).max(40),
  })
  .strict(); // unknown fields → 422

// POST /api/v1/shipments: ...what it does, who may call it, what it returns.
const create = withApi(
  { access: ["grower", "trader", "agent"] }, // others get 403, signed out gets 401
  async ({ req, caller }) => {
    const input = await readJson(req, newShipment); // 415 / 413 / 400 / 422
    // ...call your service or repository here...
    if (alreadyActive) throw new ConflictError("This truck already has an active shipment.");
    return created(shipment, `/api/v1/shipments/${shipment.id}`); // 201 + Location
  },
);

export const shipmentsController = { board, create, show, update, addLocation };
```

```ts
// src/server/shipments/shipments.routes.ts
export const shipmentsRoutes = defineRoutes({
  "/api/v1/shipments": { GET: c.board, POST: c.create }, // PUT, PATCH, DELETE → JSON 405
  // ...
});
```

A brand-new path needs no new file under `app/api/`: adding it to the module's router is enough. It also needs an entry in `src/server/openapi/operations.ts`. A brand-new module also goes into `src/server/routes.ts`. The tests below tell you if you miss any of these.

## What to use

| You want | Use |
|---|---|
| Who may call it | `access: "public"`, `"signed-in"`, or a role list like `["admin"]` |
| Read a JSON body | `readJson(req, schema)` |
| Read `?zone=3&horizon=24` | `readQuery(req, schema)`; use `z.coerce.number()` for numbers |
| Return one item / a list | `ok(data)` / `list(rows, { count, next_cursor })` |
| Return a new item | `created(data, location)` |
| Return nothing | `noContent()` |
| Fail on purpose | `throw new NotFoundError()`, `ForbiddenError`, `ConflictError`, ... (see `errors.ts`) |
| Dynamic segment like `[id]` | `withApi<{ id: string }>(..., async ({ params }) => ...)` |
| Methods you don't support | Leave them out of the router: `defineRoutes()` answers them with a JSON 405 and the right `Allow` header |
| Log something | `log.info({ zone }, "message")`. Never log bodies, tokens, phone numbers or query strings |
| The caller in a non-public route | `requireCaller(caller)` gives a `Caller` instead of `Caller \| null` |
| Talk to the database | `const db = await getDb()` then `db.rls((tx) => tx.select()…)` (`src/server/db`): one transaction as the caller's role and claims, so RLS applies; 503 if `DATABASE_URL` isn't set. `sql` templates only, never `sql.raw()` |
| Record a privileged action | `await writeAudit(db, { action, targetType, targetId, reason, requestId })` (`src/server/audit.ts`); when the change and its audit row must succeed together, `await tx.execute(auditSql(entry))` inside the same `db.rls()` |
| Is the data stale? | `dataAgeMinutes(runAt)` and `isStale(age)` from `src/shared/freshness.ts` (over 90 min, or no run). `GET /api/v1/health/ready` reports the same |

Shared zod pieces live in `src/server/schemas/common.ts`: `cleanText(max)`, `truckNumber`, `corridorLat`, `corridorLng`, `pageQuery`. Always end objects with `.strict()`.

## Rules

- Don't catch errors just to return a response yourself. Throw an `ApiError` and let `withApi()` format it.
- Never put user input into Supabase `.or()`, `.filter()` or `.textSearch()` strings. Use `.eq()`, `.in()`, `.gte()` with values that passed zod.
- Writes (POST, PUT, PATCH, DELETE) need an `Origin` header that matches our host. Browsers send it. In curl or Postman, add `Origin: http://localhost:3000`.
- In tests, mock the caller (see `with-api.test.ts` and `src/server/users/users.routes.test.ts`).
- Every handler is made with `withApi()`: `defineRoutes()` throws at start-up for anything else. `app/api/routes.test.ts` fails the build if a second route file appears under `app/api/`, if a router path can't be reached from a real URL, or if a module router is missing from `src/server/routes.ts`.
- TCU (admin) actions need a `reason` in the body and an audit row. Write the audit row in the same database function as the change when you can (like `admin_set_role`); otherwise call `writeAudit()` right after the change.
- Pages: start every protected page with `await requirePageRole([...])` (`src/server/auth/page.ts`). `proxy.ts` only sends signed-out visitors to sign-in; it doesn't check roles.
- Put a `<module>.routes.test.ts` next to the controller and call the path's handlers with a `NextRequest`: `(await import("@/src/server/routes")).routeAt("/api/v1/shipments").POST(req, { params })`. To test the URL matching too, call `GET`/`POST` from `app/api/[...path]/route.ts`. `npm test` runs them.
