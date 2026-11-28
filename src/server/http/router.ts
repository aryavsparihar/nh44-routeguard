import "server-only";
import { apiInfo, isApiHandler, notAllowed, type ApiHandler, type ApiOptions, type Params } from "./with-api";

// Each module has one controller (<module>.controller.ts: all its handlers)
// and one router (<module>.routes.ts: every path it answers, and which
// handler answers each method). Next.js finds routes by folder, so each path
// still needs an app/api/.../route.ts; that file is one line that hands the
// path to its module's router:
//
//   export const { GET, POST, PUT, PATCH, DELETE } = reportsRoutes["/api/v1/reports"];
//
// app/api/routes.test.ts checks that every route.ts is exactly that line and
// that every path in a router has its route.ts.
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type Method = (typeof METHODS)[number];

type PathHandlers = Partial<Record<Method, ApiHandler<never>>>;

// Each path gets all five methods: the ones it lists, and a JSON 405 (with
// the right Allow header) for the rest.
export type Routes<T extends Record<string, PathHandlers>> = {
  [K in keyof T]: { [M in Method]: M extends keyof T[K] ? NonNullable<T[K][M]> : ApiHandler<Params> };
};

export function defineRoutes<const T extends Record<string, PathHandlers>>(table: T): Routes<T> {
  const out: Record<string, Record<Method, unknown>> = {};
  for (const [path, handlers] of Object.entries(table)) {
    if (!path.startsWith("/api/")) throw new Error(`Route paths start with /api/: ${path}`);
    const allowed = METHODS.filter((m) => handlers[m] !== undefined);
    if (allowed.length === 0) throw new Error(`${path} has no handlers`);
    for (const m of allowed) {
      // Access is checked inside withApi(); anything else could leak data.
      if (!isApiHandler(handlers[m])) throw new Error(`${m} ${path} must be made with withApi()`);
    }
    const notSupported = notAllowed([...allowed]);
    out[path] = Object.fromEntries(METHODS.map((m) => [m, handlers[m] ?? notSupported])) as Record<Method, unknown>;
  }
  return out as Routes<T>;
}

// Every method a set of routers really answers (not the 405 fillers), with
// the options its withApi() was given. For tests and checks: the OpenAPI
// coverage test and the service worker policy test read access and rate
// limits from here instead of parsing source files.
export type RouteEntry = { path: string; method: Method; options: ApiOptions; handler: ApiHandler<never> };

export function routeEntries(routers: readonly Record<string, Record<Method, unknown>>[]): RouteEntry[] {
  const out: RouteEntry[] = [];
  for (const router of routers) {
    for (const [path, handlers] of Object.entries(router)) {
      for (const method of METHODS) {
        const info = apiInfo(handlers[method]);
        if (info && !info.notAllowed) out.push({ path, method, options: info.options, handler: handlers[method] as ApiHandler<never> });
      }
    }
  }
  return out;
}
