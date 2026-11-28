import "server-only";
import type { NextRequest } from "next/server";
import { apiInfo, isApiHandler, notAllowed, type ApiHandler, type ApiOptions, type Params } from "./with-api";

// Each module has one controller (<module>.controller.ts: all its handlers)
// and one router (<module>.routes.ts: every path it answers, and which
// handler answers each method). src/server/routes.ts lists every module's
// router, and dispatch() below turns that list into the API's only entry
// point, app/api/[...path]/route.ts:
//
//   export const { GET, POST, PUT, PATCH, DELETE } = api;
//
// So there is one place to read the whole API (src/server/routes.ts), one
// place per module for its paths and handlers, and no route files spread
// over app/api/. app/api/routes.test.ts checks that it stays that way.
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

// ---------------------------------------------------------------------------
// One entry point for every /api/* request.
//
// A path pattern is made of plain segments ("reports"), one-segment params
// ("[id]") and a catch-all ("[...path]", one or more segments). When more
// than one pattern fits, the most specific wins, segment by segment: plain
// beats [param], which beats [...catch-all]. That is the order Next.js uses
// for folders, so moving routes here doesn't change which handler answers.
// ---------------------------------------------------------------------------
type Segment = { kind: "static"; value: string } | { kind: "param"; name: string } | { kind: "rest"; name: string };
type Compiled = { path: string; segments: Segment[]; handlers: Record<Method, ApiHandler<never>> };

const RANK = { static: 3, param: 2, rest: 1 } as const;

function compile(path: string): Segment[] {
  return path
    .split("/")
    .filter(Boolean)
    .map((part): Segment => {
      const rest = /^\[\.\.\.(\w+)\]$/.exec(part);
      if (rest) return { kind: "rest", name: rest[1] };
      const param = /^\[(\w+)\]$/.exec(part);
      if (param) return { kind: "param", name: param[1] };
      if (part.includes("[") || part.includes("]")) throw new Error(`Bad path segment "${part}"`);
      return { kind: "static", value: part };
    });
}

function moreSpecific(a: Compiled, b: Compiled): number {
  const n = Math.max(a.segments.length, b.segments.length);
  for (let i = 0; i < n; i++) {
    const ra = a.segments[i] ? RANK[a.segments[i].kind] : 0;
    const rb = b.segments[i] ? RANK[b.segments[i].kind] : 0;
    if (ra !== rb) return rb - ra;
  }
  return 0;
}

// The params a pattern gives for these path parts, or null if it doesn't fit.
// Parts arrive still URL-encoded; a part that doesn't decode fits no [param].
function matchSegments(segments: Segment[], parts: string[]): Params | null {
  const params: Params = {};
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.kind === "rest") {
      if (i !== segments.length - 1) return null;
      const rest = parts.slice(i);
      if (rest.length === 0) return null;
      // A part that doesn't decode stays as sent, so the catch-all (the 404)
      // still answers it.
      params[seg.name] = rest.map((part) => safeDecode(part) ?? part);
      return params;
    }
    const part = parts[i];
    if (part === undefined) return null;
    if (seg.kind === "static") {
      if (part !== seg.value) return null;
      continue;
    }
    const value = safeDecode(part);
    if (value === null || value === "") return null;
    params[seg.name] = value;
  }
  return parts.length === segments.length ? params : null;
}

function safeDecode(part: string): string | null {
  try {
    return decodeURIComponent(part);
  } catch {
    return null;
  }
}

export type Match = { path: string; params: Params; handlers: Record<Method, ApiHandler<never>> };

// Builds the lookup once. Throws at start-up if two routers claim the same
// path, or if two patterns could never be told apart (same shape).
export function createMatcher(routers: readonly Record<string, Record<Method, unknown>>[]) {
  const compiled: Compiled[] = [];
  const shapes = new Map<string, string>();
  for (const router of routers) {
    for (const [path, handlers] of Object.entries(router)) {
      const segments = compile(path);
      const shape = segments.map((s) => (s.kind === "static" ? s.value : s.kind === "param" ? "[]" : "[...]")).join("/");
      const clash = shapes.get(shape);
      if (clash) throw new Error(clash === path ? `${path} is in two routers` : `${path} and ${clash} can't be told apart`);
      shapes.set(shape, path);
      compiled.push({ path, segments, handlers: handlers as Record<Method, ApiHandler<never>> });
    }
  }
  compiled.sort(moreSpecific);

  return function match(pathname: string): Match | null {
    const parts = pathname.split("/").filter(Boolean);
    for (const route of compiled) {
      const params = matchSegments(route.segments, parts);
      if (params) return { path: route.path, params, handlers: route.handlers };
    }
    return null;
  };
}

// The five method handlers for app/api/[...path]/route.ts. Each finds the
// route for the request's path and hands the request to that route's
// withApi() handler, with the params Next.js would have given a folder
// route. Every router path answers every method (defineRoutes fills a 405),
// and the fallback module's /api/[...path] answers anything left with a 404,
// so a request always reaches a withApi() handler.
export function dispatch(routers: readonly Record<string, Record<Method, unknown>>[]) {
  const match = createMatcher(routers);
  const forMethod = (method: Method) =>
    async function route(req: NextRequest): Promise<Response> {
      const found = match(req.nextUrl.pathname);
      if (!found) throw new Error(`No route answers ${req.nextUrl.pathname}; the fallback router is missing`);
      return found.handlers[method](req, { params: Promise.resolve(found.params as never) });
    };
  return {
    GET: forMethod("GET"),
    POST: forMethod("POST"),
    PUT: forMethod("PUT"),
    PATCH: forMethod("PATCH"),
    DELETE: forMethod("DELETE"),
  };
}
