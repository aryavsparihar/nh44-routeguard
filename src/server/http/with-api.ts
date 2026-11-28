import "server-only";
import type { NextRequest } from "next/server";
import type { Logger } from "pino";
import { getCaller, type Caller } from "./caller";
import { MethodNotAllowedError } from "./errors";
import { checkOrigin, requireAccess, type Access } from "./guards";
import { hashUserId, logger } from "./logger";
import { toProblemResponse } from "./problem";
import { checkRateLimit, type RateLimitName } from "./rate-limit";
import { getRequestId } from "./request-id";

export type Params = Record<string, string | string[]>;

// What withApi() returns: a Next.js route handler.
export type ApiHandler<P extends Params = Params> = (
  req: NextRequest,
  context: { params: Promise<P> },
) => Promise<Response>;

// Every handler withApi() makes, with its options, so the router can refuse
// anything else (src/server/http/router.ts) and tests can read each route's
// access and rate limit. Access is checked in withApi, so a handler made
// another way could leak data.
type ApiInfo = { options: ApiOptions; handler: (ctx: ApiContext<never>) => Promise<Response>; notAllowed: boolean };
const madeByWithApi = new WeakMap<object, ApiInfo>();
export const apiInfo = (fn: unknown): ApiInfo | undefined =>
  typeof fn === "function" ? madeByWithApi.get(fn) : undefined;
export const isApiHandler = (fn: unknown): boolean => apiInfo(fn) !== undefined;

export type ApiOptions = {
  access: Access;
  // Leave on. Only turn off for server-to-server routes that prove who they
  // are another way (the queue worker uses a JOBS_SECRET header).
  checkOrigin?: boolean;
  // A shared limit from RATE_LIMITS (rate-limit.ts), checked after access.
  rateLimit?: RateLimitName;
};

export type ApiContext<P extends Params> = {
  req: NextRequest;
  params: P;
  caller: Caller | null;
  requestId: string;
  log: Logger; // already tagged with the request id
};

// Wraps every API route handler. In order, it:
//   1. gives the request an id,
//   2. checks Origin on writes (CSRF),
//   3. finds the caller and checks their access,
//   4. checks the route's rate limit, if it has one (429),
//   5. runs the handler,
//   6. turns any thrown error into problem+json,
//   7. adds X-Request-Id (and no-store on non-public routes),
//   8. writes one log line.
//
// Usage in a module's controller (src/server/<module>/<module>.controller.ts):
//   const list = withApi({ access: "public" }, async ({ req }) => ok(...));
export function withApi<P extends Params = Params>(
  options: ApiOptions,
  handler: (ctx: ApiContext<P>) => Promise<Response>,
): ApiHandler<P> {
  const apiHandler = async function apiHandler(
    req: NextRequest,
    context: { params: Promise<P> },
  ): Promise<Response> {
    const started = performance.now();
    const requestId = getRequestId(req.headers);
    // Path only. Query strings are never logged (they can hold personal data).
    const path = new URL(req.url).pathname;
    const log = logger.child({ request_id: requestId });

    let caller: Caller | null = null;
    let response: Response;
    let unexpected: unknown = null;

    try {
      if (options.checkOrigin !== false) checkOrigin(req);
      caller = await getCaller();
      requireAccess(caller, options.access);
      if (options.rateLimit) {
        await checkRateLimit(options.rateLimit, caller, req.headers, (err) =>
          log.warn({ err: { name: (err as Error)?.name }, limit: options.rateLimit }, "rate limit store failed; request allowed"),
        );
      }
      const params = await context.params;
      response = await handler({ req, params, caller, requestId, log });
    } catch (error) {
      response = toProblemResponse(error, requestId, path);
      if (response.status >= 500) unexpected = error;
    }

    // Copy into a new Response so the headers are always writable.
    const headers = new Headers(response.headers);
    headers.set("X-Request-Id", requestId);
    if (options.access !== "public" && !headers.has("Cache-Control")) {
      headers.set("Cache-Control", "no-store");
    }
    const final = new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });

    const line = {
      method: req.method,
      route: path,
      status: final.status,
      duration_ms: Math.round(performance.now() - started),
      user: caller ? hashUserId(caller.userId) : null,
      role: caller?.role ?? null,
    };
    if (unexpected) {
      // The stack stays here on the server. The client only saw a generic 500.
      log.error({ ...line, err: unexpected }, "request failed");
    } else {
      log.info(line, "request");
    }

    return final;
  };
  madeByWithApi.set(apiHandler, { options, handler: handler as ApiInfo["handler"], notAllowed: false });
  return apiHandler;
}

// The answer for a method a path doesn't support, so the client gets a JSON
// 405 with an Allow header instead of Next's plain-text one. The router
// (router.ts) fills these in for you. HEAD is added whenever GET is allowed
// (Next answers HEAD from GET).
export function notAllowed(allowed: string[]) {
  const allow = allowed.includes("GET") && !allowed.includes("HEAD")
    ? [...allowed, "HEAD"]
    : allowed;
  const handler = withApi({ access: "public", checkOrigin: false }, async () => {
    throw new MethodNotAllowedError(allow);
  });
  madeByWithApi.get(handler)!.notAllowed = true;
  return handler;
}
