import "server-only";
// The users module's HTTP handlers: your own account, and TCU's user
// approvals and roles. Paths are in users.routes.ts.
import { auth } from "@clerk/nextjs/server";
import { getDb } from "@/src/server/db";
import { readJson, readQuery } from "@/src/server/http/body";
import { AuthError, NotFoundError } from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { created, list, noContent, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import {
  clerkUserId,
  deleteMeBody,
  onboardingBody,
  patchMeBody,
  reviewBody,
  roleChangeBody,
  aadhaarReleaseBody,
  usersListQuery,
} from "@/src/server/users/users.schemas";
import { tcuReleaseAadhaar } from "@/src/server/users/users.repository";
import {
  changeRole,
  deleteMe,
  getMe,
  listForReview,
  onboard,
  reviewUser,
  updateMe,
} from "@/src/server/users/users.service";

// A malformed id can't belong to any user.
const checkUserId = (id: string) => {
  if (!clerkUserId.safeParse(id).success) throw new NotFoundError("No user with this id.");
};

// GET    /api/v1/me: the signed-in user's profile and role. onboarded is
//        false until they pick a role with POST /api/v1/me/onboarding.
// PATCH  /api/v1/me: change display_name, language or location_consent.
//        Turning location_consent on records the privacy notice version.
// DELETE /api/v1/me: delete your account. Body { "confirm": "DELETE" }.
//        Your profile, shipments, invites, confirmations and photos go; your
//        road reports stay in the history without your user id. Police and
//        admin accounts are removed by an admin (409). → 204.
const showMe = withApi({ access: "signed-in" }, async ({ caller }) => {
  const me = await getMe(await getDb(), requireCaller(caller));
  return ok(me);
});

const editMe = withApi({ access: "signed-in" }, async ({ req, caller }) => {
  const input = await readJson(req, patchMeBody);
  return ok(await updateMe(await getDb(), requireCaller(caller), input));
});

const closeAccount = withApi({ access: "signed-in", rateLimit: "role" }, async ({ req, caller, requestId, log }) => {
  await readJson(req, deleteMeBody);
  await deleteMe(await getDb(), requireCaller(caller), requestId, log);
  return noContent();
});

// POST /api/v1/me/onboarding: a signed-in user picks grower, trader, agent or
// driver, once (BUILD_PROMPT section 8). police and admin give 422; changing
// the role later needs an admin (PATCH /api/v1/admin/users/{id}/role).
//
// 201 the first time. 200 if an earlier attempt with the same role stopped
// halfway (it finishes the job). The new role is in the session token only
// after it refreshes, so the client calls getToken({ skipCache: true }).
//
// Rate limited: 5 role attempts an hour per user (section 10).
const finishOnboarding = withApi({ access: "signed-in", rateLimit: "role" }, async ({ req, caller }) => {
  const input = await readJson(req, onboardingBody);
  const result = await onboard(await getDb(), requireCaller(caller), input);
  const data = { ...result.me, token_refresh_needed: true };
  return result.created ? created(data, "/api/v1/me") : ok(data);
});

// GET /api/v1/me/realtime-token: the caller's own Clerk session token (it
// lives about a minute), so the board can open Supabase Realtime as them and
// RLS decides which shipment changes they hear about. It is the same token
// the browser already holds in Clerk's __session cookie; this route only
// saves loading Clerk's whole browser library on the board. Never cached.
const realtimeToken = withApi({ access: "signed-in" }, async () => {
  const token = await (await auth()).getToken();
  if (!token) throw new AuthError();
  return ok({ token }, { headers: { "Cache-Control": "no-store" } });
});

// GET /api/v1/admin/users?approval=pending: the accounts waiting for TCU
// (or, with approval=rejected, the ones TCU turned down), oldest first, with
// each sign-in email so TCU knows who is asking. TCU only.
const listForAdmin = withApi({ access: ["admin"] }, async ({ req }) => {
  const query = readQuery(req, usersListQuery);
  const rows = await listForReview(await getDb(), query.approval);
  return list(rows, { count: rows.length, next_cursor: null });
});

// POST /api/v1/admin/users/{id}/review: TCU approves or rejects an account
// that is waiting (decision + audit row in the tcu_review_user database
// function). On approval the role is put into Clerk, so it reaches the
// person's session token within about a minute. A rejection needs a reason.
//
// Rate limited: 120 decisions an hour per TCU account ("review" in
// rate-limit.ts). The 5-an-hour role limit would be too few for a queue.
const review = withApi<{ id: string }>(
  { access: ["admin"], rateLimit: "review" },
  async ({ req, params, caller, requestId }) => {
    checkUserId(params.id);
    const input = await readJson(req, reviewBody);
    const result = await reviewUser(await getDb(), requireCaller(caller), params.id, input, requestId);
    return ok(result);
  },
);

// PATCH /api/v1/admin/users/{id}/role: an admin sets any user's role,
// including police and admin, with a written reason (BUILD_PROMPT sections 8
// and 10). The change and its audit_log row are written together by the
// admin_set_role database function; then Clerk is updated so the role
// reaches the user's session token (within about a minute).
//
// Rate limited: 5 role attempts an hour per admin (section 10).
const setRole = withApi<{ id: string }>(
  { access: ["admin"], rateLimit: "role" },
  async ({ req, params, caller, requestId }) => {
    checkUserId(params.id);
    const input = await readJson(req, roleChangeBody);
    const result = await changeRole(await getDb(), requireCaller(caller), params.id, input, requestId);
    return ok({ ...result, token_refresh_needed: true });
  },
);

// POST /api/v1/admin/users/{id}/aadhaar-release: TCU frees the Aadhaar card
// an account holds, with a written reason (one card, one account). Used when
// someone's check says their card is used on another account: the audit log
// names that account ("Aadhaar card already used"). If the account was
// "Aadhaar checked", it falls back to vouched or email. Audited. TCU only.
// → 200 { released: number of cards freed, verification_level }.
const releaseAadhaar = withApi<{ id: string }>(
  { access: ["admin"], rateLimit: "review" },
  async ({ req, params, requestId }) => {
    checkUserId(params.id);
    const input = await readJson(req, aadhaarReleaseBody);
    return ok(await tcuReleaseAadhaar(await getDb(), { targetId: params.id, reason: input.reason, requestId }));
  },
);

export const usersController = {
  showMe,
  editMe,
  closeAccount,
  finishOnboarding,
  realtimeToken,
  listForAdmin,
  review,
  setRole,
  releaseAadhaar,
};
