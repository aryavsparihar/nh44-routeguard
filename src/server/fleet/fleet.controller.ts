import "server-only";
// The fleet module's HTTP handlers: an agent's drivers, invite codes and
// email invites, and a driver's side of joining and leaving. Paths are in
// fleet.routes.ts.
import { clerkUserIdByEmail } from "@/src/server/clerk/users";
import { getDb } from "@/src/server/db";
import {
  acceptInvite,
  answerRequest,
  cancelRequest,
  createInvite,
  leaveFleet,
  listDrivers,
  listInvites,
  listSentRequests,
  myRequests,
  removeDriver,
  requestDriver,
  revokeInvite,
  vouchDriver,
} from "@/src/server/fleet/fleet.repository";
import {
  acceptInviteBody,
  answerRequestBody,
  createInviteBody,
  fleetRequestBody,
  maskEmail,
  uuidParam,
} from "@/src/server/fleet/fleet.schemas";
import { readJson } from "@/src/server/http/body";
import { NotFoundError } from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { created, list, noContent, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { userId } from "@/src/server/shipments/shipments.schemas";

// GET /api/v1/agents/drivers: the drivers in the agent's fleet, by name,
// with a 4-character tag (to tell two drivers with one name apart), their
// verification level and whether they share their location.
const drivers = withApi({ access: ["agent"] }, async ({ caller }) => {
  const rows = await listDrivers(await getDb(), requireCaller(caller).userId);
  return list(rows, { count: rows.length, next_cursor: null });
});

function driverIdOr404(raw: string): string {
  if (!userId.safeParse(raw).success) throw new NotFoundError("No driver with this id.");
  return raw;
}

// POST /api/v1/agents/drivers/{driverId}/vouch: the agent says they know this
// driver. Raises the driver to agent_vouched (their reports count for more)
// and writes it to the audit log. No body. → 200 { verification_level,
// outcome: "vouched" | "repeat" }. 404 if the driver isn't in this fleet.
const vouch = withApi<{ driverId: string }>(
  { access: ["agent"], rateLimit: "verification" },
  async ({ params, requestId }) => ok(await vouchDriver(await getDb(), driverIdOr404(params.driverId), requestId)),
);

// DELETE /api/v1/agents/drivers/{driverId}: the agent takes a driver off
// their fleet. The vouch goes (back to email; an Aadhaar check stays) and the
// driver comes off the agent's open shipments. Audited.
// → 200 { shipments_unassigned }. 404 if the driver isn't in this fleet.
const remove = withApi<{ driverId: string }>({ access: ["agent"] }, async ({ params, requestId }) =>
  ok(await removeDriver(await getDb(), driverIdOr404(params.driverId), requestId)),
);

// GET  /api/v1/agents/invites: the agent's invite codes, newest first, with
//      who used each one. Only the last 2 characters of a code are shown: the
//      code itself is stored as a hash.
// POST /api/v1/agents/invites: a new 8-character code a driver types to join
//      this agent's fleet. { days?: 1..30 (default 7) } → 201 { id, code,
//      expires_at }. The only time the code is shown. At most 20 open codes
//      and 10 new ones an hour (429).
const invites = withApi({ access: ["agent"] }, async () => {
  const rows = await listInvites(await getDb());
  return list(rows, { count: rows.length, next_cursor: null });
});

const invite = withApi({ access: ["agent"], rateLimit: "invite" }, async ({ req }) => {
  const { days } = await readJson(req, createInviteBody);
  const code = await createInvite(await getDb(), days);
  return created(code, "/api/v1/agents/invites");
});

// DELETE /api/v1/agents/invites/{id}: cancel an open code. → 204.
// 404 if it isn't one of the agent's open codes.
const revoke = withApi<{ id: string }>({ access: ["agent"] }, async ({ params }) => {
  if (!uuidParam.safeParse(params.id).success) throw new NotFoundError("No open invite code with this id.");
  await revokeInvite(await getDb(), params.id);
  return noContent();
});

// POST /api/v1/agents/invites/accept: a driver joins an agent's fleet with
// the code the agent gave them. { code } → 200 { agent_id, outcome }, where
// outcome is "joined" or "repeat" (already joined with this code).
//   404 unknown code · 409 used by someone else, cancelled or expired
// Rate limited with the verification limit (5 an hour), so codes can't be guessed.
const accept = withApi({ access: ["driver"], rateLimit: "verification" }, async ({ req }) => {
  const { code } = await readJson(req, acceptInviteBody);
  return ok(await acceptInvite(await getDb(), code));
});

// GET  /api/v1/agents/requests: the agent's email invites, newest first:
//      waiting, joined, cancelled or expired.
// POST /api/v1/agents/requests: invite a driver by the email they sign in
//      with. { email } → 202 { id, status: "waiting" }, the same answer
//      whether or not the email has an account or is a driver, so nobody can
//      use it to find out who signed up. The driver sees it on their board
//      for 7 days. Only "r•••@gmail.com" is kept, never the email.
const requests = withApi({ access: ["agent"] }, async () => {
  const rows = await listSentRequests(await getDb());
  return list(rows, { count: rows.length, next_cursor: null });
});

const request = withApi({ access: ["agent"], rateLimit: "invite" }, async ({ req }) => {
  const { email } = await readJson(req, fleetRequestBody);
  const driverId = await clerkUserIdByEmail(email);
  const id = await requestDriver(await getDb(), driverId, maskEmail(email));
  return ok({ id, status: "waiting" as const }, { status: 202 });
});

// DELETE /api/v1/agents/requests/{id}: cancel a waiting email invite. → 204.
const cancel = withApi<{ id: string }>({ access: ["agent"] }, async ({ params }) => {
  if (!uuidParam.safeParse(params.id).success) throw new NotFoundError("No waiting request with this id.");
  await cancelRequest(await getDb(), params.id);
  return noContent();
});

// GET /api/v1/me/fleet-requests: the agents asking the signed-in driver to
// join their fleet.
const myFleetRequests = withApi({ access: ["driver"] }, async () => {
  const rows = await myRequests(await getDb());
  return list(rows, { count: rows.length, next_cursor: null });
});

// POST /api/v1/me/fleet-requests/{id}: { accept: true | false } →
// 200 { agent_id, outcome: "joined" | "declined" }. Joining a new agent
// leaves the old one (their vouch goes). 409 if already answered,
// cancelled or expired.
const answer = withApi<{ id: string }>({ access: ["driver"] }, async ({ req, params }) => {
  if (!uuidParam.safeParse(params.id).success) throw new NotFoundError("No request with this id.");
  const { accept } = await readJson(req, answerRequestBody);
  return ok(await answerRequest(await getDb(), params.id, accept));
});

// DELETE /api/v1/me/agent: the driver leaves their agent's fleet. The vouch
// goes and they come off the agent's open shipments. Audited.
// → 200 { shipments_unassigned }. 404 if not in a fleet.
const leave = withApi({ access: ["driver"] }, async ({ requestId }) => ok(await leaveFleet(await getDb(), requestId)));

export const fleetController = {
  drivers,
  vouch,
  remove,
  invites,
  invite,
  revoke,
  accept,
  requests,
  request,
  cancel,
  myFleetRequests,
  answer,
  leave,
};
