// The API is built from modules (src/server/routes.ts): each module has one
// controller with all its handlers and one router with every path it
// answers. Next.js finds routes by folder, so each path also has a
// route.ts, and that file must be nothing but the one line that hands the
// path to its module's router. These checks keep the three in step, and keep
// every handler going through withApi(), where access is checked: a handler
// made any other way could leak data without anyone noticing.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { defineRoutes, METHODS, routeEntries } from "@/src/server/http/router";
import { apiInfo, withApi } from "@/src/server/http/with-api";
import { ok } from "@/src/server/http/responses";
import { MODULE_ROUTERS } from "@/src/server/routes";

const API_DIR = join(process.cwd(), "app", "api");

function routeFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return routeFiles(path);
    return entry.name === "route.ts" ? [path] : [];
  });
}

// "app/api/v1/reports/[id]/route.ts" → "/api/v1/reports/[id]"
const pathOf = (file: string) => `/${relative(join(process.cwd(), "app"), file).split(sep).slice(0, -1).join("/")}`;
const camel = (mod: string) => mod.replace(/-(\w)/g, (_, c: string) => c.toUpperCase());

// The only thing a route.ts may contain.
function expectedRouteFile(path: string, mod: string): string {
  const v = `${camel(mod)}Routes`;
  return `// ${path}: see src/server/${mod}/${mod}.routes.ts and ${mod}.controller.ts.
import { ${v} } from "@/src/server/${mod}/${mod}.routes";

export const { GET, POST, PUT, PATCH, DELETE } = ${v}["${path}"];
`;
}

const files = routeFiles(API_DIR);
const owner = new Map<string, string>(); // path → module
for (const [mod, router] of Object.entries(MODULE_ROUTERS)) {
  for (const path of Object.keys(router)) {
    expect(owner.has(path), `${path} is in two modules`).toBe(false);
    owner.set(path, mod);
  }
}

describe("API modules and route files", () => {
  it("finds the route files and the modules", () => {
    expect(files.length).toBeGreaterThan(40);
    expect(Object.keys(MODULE_ROUTERS).length).toBeGreaterThan(10);
  });

  it.each(files.map((file) => [relative(process.cwd(), file), file]))(
    "%s only hands its path to its module's router",
    (_name, file) => {
      const path = pathOf(file);
      const mod = owner.get(path);
      expect(mod, `${path} is in no module's router`).toBeDefined();
      expect(readFileSync(file, "utf8")).toBe(expectedRouteFile(path, mod!));
    },
  );

  it("has a route file for every path in every router", () => {
    const onDisk = new Set(files.map(pathOf));
    expect([...owner.keys()].filter((p) => !onDisk.has(p))).toEqual([]);
  });

  it("lists every module router in src/server/routes.ts", () => {
    const dir = join(process.cwd(), "src", "server");
    const routers = readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .filter((d) => readdirSync(join(dir, d.name)).includes(`${d.name}.routes.ts`))
      .map((d) => d.name)
      .sort();
    expect(Object.keys(MODULE_ROUTERS).sort()).toEqual(routers);
  });

  it("answers every method of every path with a withApi() handler", () => {
    for (const [path, handlers] of Object.values(MODULE_ROUTERS).flatMap((r) => Object.entries(r))) {
      for (const m of METHODS) expect(apiInfo((handlers as Record<string, unknown>)[m]), `${m} ${path}`).toBeDefined();
    }
    expect(routeEntries(Object.values(MODULE_ROUTERS)).length).toBeGreaterThan(40);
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
