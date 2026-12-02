// The API is built from modules (src/server/routes.ts): each module has one
// controller with all its handlers and one router with every path it
// answers. Every /api/* request comes in through one file,
// app/api/[...path]/route.ts, which finds the route in those routers. These
// checks keep it that way (no route files spread over app/api/), keep every
// handler going through withApi(), where access is checked (a handler made
// any other way could leak data without anyone noticing), and check that the
// one entry point really reaches every path.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { createMatcher, defineRoutes, METHODS, routeEntries } from "@/src/server/http/router";
import { apiInfo, withApi } from "@/src/server/http/with-api";
import { ok } from "@/src/server/http/responses";
import { MODULE_ROUTERS } from "@/src/server/routes";

const API_DIR = join(process.cwd(), "app", "api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return /^route\.(ts|tsx|js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

// A concrete URL path for a router pattern: [id] → a uuid, [...rest] → "x".
const sample = (path: string) =>
  path
    .replace(/\[\.\.\.\w+\]/g, "x/y")
    .replace(/\[\w+\]/g, "0b6f4c1e-0000-4000-8000-000000000001");

describe("one API entry point", () => {
  it("has exactly one route file, app/api/[...path]/route.ts, that hands everything to src/server/routes.ts", () => {
    const files = routeFiles(API_DIR).map((f) => relative(process.cwd(), f).split(sep).join("/"));
    expect(files).toEqual(["app/api/[...path]/route.ts"]);
    expect(readFileSync(join(API_DIR, "[...path]", "route.ts"), "utf8")).toMatch(
      /import \{ api \} from "@\/src\/server\/routes";\s+export const \{ GET, POST, PUT, PATCH, DELETE \} = api;\s*$/,
    );
  });

  it("lists every module router in src/server/routes.ts", () => {
    const dir = join(process.cwd(), "src", "server");
    const routers = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .filter((d) => readdirSync(join(dir, d.name)).includes(`${d.name}.routes.ts`))
      .map((d) => d.name)
      .sort();
    expect(Object.keys(MODULE_ROUTERS).sort()).toEqual(routers);
    expect(routers.length).toBeGreaterThan(10);
  });

  it("answers every method of every path with a withApi() handler", () => {
    for (const [path, handlers] of Object.values(MODULE_ROUTERS).flatMap((r) => Object.entries(r))) {
      for (const m of METHODS) expect(apiInfo((handlers as Record<string, unknown>)[m]), `${m} ${path}`).toBeDefined();
    }
    expect(routeEntries(Object.values(MODULE_ROUTERS)).length).toBeGreaterThan(40);
  });

  it("finds every router path from a real URL, with the right params", () => {
    const match = createMatcher(Object.values(MODULE_ROUTERS));
    for (const [path, handlers] of Object.values(MODULE_ROUTERS).flatMap((r) => Object.entries(r))) {
      const found = match(sample(path));
      expect(found?.path, path).toBe(path);
      expect(found?.handlers, path).toBe(handlers);
    }
    expect(match("/api/v1/reports/abc/flag")?.params).toEqual({ id: "abc" });
    expect(match("/api/v1/agents/drivers/user_1/vouch")?.params).toEqual({ driverId: "user_1" });
    // A fixed segment wins over an id: "accept" is not an invite id.
    expect(match("/api/v1/agents/invites/accept")?.path).toBe("/api/v1/agents/invites/accept");
    expect(match("/api/v1/nope")?.path).toBe("/api/[...path]");
  });

  it("sends a request through the entry point to the right handler", async () => {
    const { GET, POST } = await import("./[...path]/route");
    const health = await GET(new NextRequest("http://localhost:3000/api/v1/health"));
    expect(health.status).toBe(200);
    const wrongMethod = await POST(new NextRequest("http://localhost:3000/api/v1/health", { method: "POST" }));
    expect(wrongMethod.status).toBe(405);
    expect(wrongMethod.headers.get("Allow")).toBe("GET, HEAD");
    const unknown = await GET(new NextRequest("http://localhost:3000/api/v1/nothing-here"));
    expect(unknown.status).toBe(404);
  });
});

describe("the matcher", () => {
  const h = withApi({ access: "public" }, async () => ok(1));
  const router = defineRoutes({
    "/api/v1/things": { GET: h },
    "/api/v1/things/mine": { GET: h },
    "/api/v1/things/[id]": { GET: h },
    "/api/v1/things/[id]/parts": { GET: h },
    "/api/[...rest]": { GET: h },
  });
  const match = createMatcher([router]);

  it("prefers a plain segment over a [param], and a [param] over a catch-all", () => {
    expect(match("/api/v1/things/mine")?.path).toBe("/api/v1/things/mine");
    expect(match("/api/v1/things/42")?.path).toBe("/api/v1/things/[id]");
    expect(match("/api/v1/things/42/parts")?.path).toBe("/api/v1/things/[id]/parts");
    expect(match("/api/v1/things/42/other")?.path).toBe("/api/[...rest]");
    expect(match("/api/v1/things/42/other")?.params).toEqual({ rest: ["v1", "things", "42", "other"] });
  });

  it("decodes params, and sends a path that doesn't decode to the catch-all", () => {
    expect(match("/api/v1/things/a%20b")?.params).toEqual({ id: "a b" });
    expect(match("/api/v1/things/%E0%A4")?.path).toBe("/api/[...rest]");
  });

  it("refuses two routers with the same path, and two patterns of the same shape", () => {
    expect(() => createMatcher([router, router])).toThrow("is in two routers");
    const other = defineRoutes({ "/api/v1/things/[slug]": { GET: h } });
    expect(() => createMatcher([router, other])).toThrow("can't be told apart");
  });
});

describe("the router itself", () => {
  const handler = withApi({ access: "public" }, async () => ok(1));

  it("refuses a handler that withApi() didn't make", () => {
    const plain = async () => new Response("hi");
    expect(() => defineRoutes({ "/api/v1/x": { GET: plain as never } })).toThrow("must be made with withApi()");
  });

  it("refuses a path outside /api/ and a path with no handlers", () => {
    expect(() => defineRoutes({ "/v1/x": { GET: handler } })).toThrow("start with /api/");
    expect(() => defineRoutes({ "/api/v1/x": {} })).toThrow("has no handlers");
  });

  it("answers the methods a path doesn't list with a JSON 405 naming the ones it does", async () => {
    const routes = defineRoutes({ "/api/v1/x": { GET: handler, POST: handler } });
    expect(routes["/api/v1/x"].GET).toBe(handler);
    expect(apiInfo(routes["/api/v1/x"].DELETE)?.notAllowed).toBe(true);
    expect(routeEntries([routes]).map((e) => e.method)).toEqual(["GET", "POST"]);
    const { NextRequest } = await import("next/server");
    const res = await routes["/api/v1/x"].DELETE(new NextRequest("http://localhost/api/v1/x", { method: "DELETE" }), {
      params: Promise.resolve({}),
    });
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, POST, HEAD");
  });
});
