import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
// Through the real entry point, app/api/[...path]/route.ts, so the path in
// the URL picks the route.
import { GET, POST } from "@/app/api/[...path]/route";


describe("GET /api/v1/health", () => {
  it("answers 200 ok with a request id", async () => {
    const res = await GET(new NextRequest("http://localhost:3000/api/v1/health"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ data: { status: "ok" } });
    expect(res.headers.get("X-Request-Id")).toBeTruthy();
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("POST answers a JSON 405 with Allow", async () => {
    const req = new NextRequest("http://localhost:3000/api/v1/health", { method: "POST" });
    const res = await POST(req);

    expect(res.status).toBe(405);
    expect(res.headers.get("Allow")).toBe("GET, HEAD");
  });
});
