import "server-only";
// The answer for an /api/* path that has no route of its own: a JSON 404
// (problem+json) instead of the HTML 404 page. Paths are in fallback.routes.ts.
import { NotFoundError } from "@/src/server/http/errors";
import { withApi } from "@/src/server/http/with-api";

const notFound = withApi({ access: "public", checkOrigin: false }, async () => {
  throw new NotFoundError("There is no API route at this path.");
});

export const fallbackController = { notFound };
