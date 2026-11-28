import "server-only";
// The reports module's HTTP handlers: road reports from the people on the
// road, and TCU's moderation of them. Paths are in reports.routes.ts.
import { getDb } from "@/src/server/db";
import { reportsWriteEnabled } from "@/src/server/flags";
import { readJson, readMultipart, readQuery, toFieldErrors } from "@/src/server/http/body";
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  PayloadTooLargeError,
  ServiceUnavailableError,
  ValidationError,
} from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { created, list as listResponse, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { maskNote } from "@/src/server/reports/mask";
import { cleanPhoto, PhotoError } from "@/src/server/reports/photo";
import {
  confirmReport,
  flagReport,
  listActiveReports,
  listReportsForAdmin,
  moderateReport,
  submitReport,
  visiblePhotoPath,
} from "@/src/server/reports/reports.repository";
import {
  adminReportsQuery,
  confirmBody,
  flagBody,
  idempotencyKey,
  moderateBody,
  publicReportsQuery,
  reportFields,
  reportId,
} from "@/src/server/reports/reports.schemas";
import { REPORT_RULES } from "@/src/server/reports/rules";
import { photoPath, readPhoto, removePhoto, uploadPhoto } from "@/src/server/reports/storage";
import { findUser } from "@/src/server/users/users.repository";
import { isVerifiedLevel } from "@/src/shared/verification";
import { nearestOnRoad } from "@/src/shared/corridor";

const paused = () => new ServiceUnavailableError("Reporting is paused for now.");
const checkId = (id: string) => {
  if (!reportId.safeParse(id).success) throw new NotFoundError("No report with this id.");
};

// GET /api/v1/reports?zone=&status=: road reports on the map right now
// (unconfirmed or confirmed, not expired, not hidden). Public. No user ids.
const list = withApi({ access: "public" }, async ({ req }) => {
  const { zone, status } = readQuery(req, publicReportsQuery);
  const rows = await listActiveReports(await getDb(), { zone, status });
  return listResponse(rows, { count: rows.length, next_cursor: null }, {
    headers: { "Cache-Control": "public, max-age=30" },
  });
});

// The photo plus the text fields and the form's own boundaries.
const MAX_FORM_BYTES = REPORT_RULES.photo.max_bytes + 64 * 1024;

// POST /api/v1/reports: a new road report from a verified driver, an agent or
// TCU. multipart/form-data: hazard_type, lat, lng, note (optional), photo
// (optional, JPEG/PNG/WebP up to 5 MB). Needs an Idempotency-Key header (a
// UUID made once per report): sending it again returns the first answer
// instead of a second report.
//   201  a new report (Location: /api/v1/reports/{id})
//   200  the same report again, or merged into an earlier one nearby
//        (same hazard within 500 m and 60 min counts as a confirmation)
// Drivers must be verified (vouched by their agent, or the optional Aadhaar
// QR check); others get 403. The database checks it again.
// Rate limited: 10 an hour per user. FEATURE_REPORTS_WRITE=false → 503.
const create = withApi(
  { access: ["driver", "agent", "admin"], rateLimit: "report" },
  async ({ req, caller, log }) => {
    if (!reportsWriteEnabled()) throw paused();
    const { userId, role } = requireCaller(caller);
    // Before reading the photo: a driver who isn't verified can't post.
    if (role === "driver" && !isVerifiedLevel((await findUser(await getDb(), userId))?.verification_level)) {
      throw new ForbiddenError(
        "Only verified drivers can post road reports. Ask your agent to vouch for you, or do the Aadhaar QR check on your account page.",
      );
    }

    const key = idempotencyKey.safeParse(req.headers.get("idempotency-key"));
    if (!key.success) {
      throw new BadRequestError("Send an Idempotency-Key header: a UUID made once for this report.", [
        { path: "Idempotency-Key", message: "Must be a UUID." },
      ]);
    }
    const clientId = key.data;

    const form = await readMultipart(req, MAX_FORM_BYTES);
    const fields: Record<string, string> = {};
    let photo: File | null = null;
    for (const [name, value] of form.entries()) {
      if (name === "photo" && typeof value !== "string") photo = value;
      else if (typeof value === "string") fields[name] = value;
      else throw new ValidationError([{ path: name, message: "Only the photo field can be a file." }]);
    }
    const parsed = reportFields.safeParse(fields);
    if (!parsed.success) throw new ValidationError(toFieldErrors(parsed.error.issues));
    const input = parsed.data;

    let path: string | null = null;
    if (photo && photo.size > 0) {
      let webp: Buffer;
      try {
        webp = await cleanPhoto(new Uint8Array(await photo.arrayBuffer()));
      } catch (err) {
        if (err instanceof PhotoError && err.message === "too_big") throw new PayloadTooLargeError(REPORT_RULES.photo.max_bytes);
        throw new ValidationError([{ path: "photo", message: "Send a JPEG, PNG or WebP photo." }]);
      }
      path = photoPath(userId, clientId);
      await uploadPhoto(path, webp);
    }

    const removeUploaded = async () => {
      if (!path) return;
      await removePhoto(path).catch(() => log.warn("could not remove an unused report photo"));
    };

    let result;
    try {
      result = await submitReport(await getDb(), {
        clientId,
        hazard: input.hazard_type,
        lat: input.lat,
        lng: input.lng,
        zoneId: nearestOnRoad(input.lat, input.lng).zone,
        note: input.note ? maskNote(input.note) : null,
        photoPath: path,
      });
    } catch (err) {
      await removeUploaded();
      throw err;
    }

    if (result.outcome === "merged") await removeUploaded();
    const body = { id: result.id, status: result.status, outcome: result.outcome };
    return result.outcome === "created" ? created(body, `/api/v1/reports/${result.id}`) : ok(body);
  },
);

// POST /api/v1/reports/{id}/confirm: "I see it too". Verified drivers, agents
// and TCU, once per person, never on your own report. The body may carry
// where you are now ({ lat, lng }); only the distance to the report is kept.
// Two verified people within 2 km and 3 h, or TCU, make an unconfirmed report
// confirmed (section 9). A TCU confirmation is written to the audit log
// (report.official_confirm). Rate limited: 30 an hour per user.
const confirm = withApi<{ id: string }>(
  { access: ["driver", "agent", "admin"], rateLimit: "confirmation" },
  async ({ req, params, requestId }) => {
    if (!reportsWriteEnabled()) throw paused();
    checkId(params.id);
    const at = await readJson(req, confirmBody);
    return ok(await confirmReport(await getDb(), params.id, at, requestId));
  },
);

// POST /api/v1/reports/{id}/flag: "this is wrong", with a reason. Any
// signed-in user, once per report. Three flags from different people hide an
// unconfirmed report until an admin looks at it (section 9).
const flag = withApi<{ id: string }>({ access: "signed-in", rateLimit: "confirmation" }, async ({ req, params }) => {
  if (!reportsWriteEnabled()) throw paused();
  checkId(params.id);
  const { reason } = await readJson(req, flagBody);
  return ok(await flagReport(await getDb(), params.id, reason));
});

// GET /api/v1/reports/{id}/photo: the report's photo (WebP, EXIF removed).
// Public for reports that aren't hidden; 404 when there is no photo. The
// server reads it from private Storage and sends the bytes itself, so the
// storage path (which holds the reporter's user id) never leaves the server.
const photo = withApi<{ id: string }>({ access: "public" }, async ({ params }) => {
  checkId(params.id);
  const path = await visiblePhotoPath(await getDb(), params.id);
  const bytes = path ? await readPhoto(path) : null;
  if (!bytes) throw new NotFoundError("This report has no photo.");
  // private: a moderator can hide the report, so shared caches must not keep it.
  return new Response(bytes as Uint8Array<ArrayBuffer>, {
    status: 200,
    headers: {
      "Content-Type": "image/webp",
      "Content-Length": String(bytes.byteLength),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
    },
  });
});

// GET /api/v1/admin/reports?status=&limit=&cursor=: every report, hidden ones
// too, with its flag count, for the moderation page. Admin only.
const adminList = withApi({ access: ["admin"] }, async ({ req }) => {
  const { status, limit, cursor } = readQuery(req, adminReportsQuery);
  const rows = await listReportsForAdmin(await getDb(), { status, limit, after: cursor });
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  const next = rows.length > limit && last ? `${last.created_at.getTime()}_${last.id}` : null;
  return listResponse(page, { count: page.length, next_cursor: next });
});

// PATCH /api/v1/admin/reports/{id}: hide, resolve or restore a report, with a
// reason. Audited in the same transaction. Admin only (section 7).
//   hide     off the map (spam, people in the photo, wrong place)
//   resolve  the road is clear again
//   restore  back to unconfirmed, after flags hid it by mistake
const moderate = withApi<{ id: string }>({ access: ["admin"] }, async ({ req, params, requestId }) => {
  checkId(params.id);
  const input = await readJson(req, moderateBody);
  return ok(await moderateReport(await getDb(), params.id, input, requestId));
});

export const reportsController = { list, create, confirm, flag, photo, adminList, moderate };
