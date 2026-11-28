import "server-only";
// The fleet module's HTTP handlers: an agent's drivers and invites.
// Paths are in fleet.routes.ts.
import { getDb } from "@/src/server/db";
import { acceptInvite, createInvite, listDrivers, listInvites, vouchDriver } from "@/src/server/fleet/fleet.repository";
import { acceptInviteBody, createInviteBody } from "@/src/server/fleet/fleet.schemas";
import { readJson } from "@/src/server/http/body";
import { NotFoundError } from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { created, list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { userId } from "@/src/server/shipments/shipments.schemas";

// GET /api/v1/agents/drivers: the drivers in the agent's fleet, by name,
// with their verification level and whether they share their location.
const drivers = withApi({ access: ["agent"] }, async ({ caller }) => {
  const rows = await listDrivers(await getDb(), requireCaller(caller).userId);
  return list(rows, { count: rows.length, next_cursor: null });
});

// POST /api/v1/agents/drivers/{driverId}/vouch: the agent says they know this
// driver. Raises the driver to agent_vouched (their reports count for more)
// and writes it to the audit log. No body. → 200 { verification_level,
// outcome: "vouched" | "repeat" }. 404 if the driver isn't in this fleet.
const vouch = withApi<{ driverId: string }>(
  { access: ["agent"], rateLimit: "verification" },
  async ({ params, requestId }) => {
    if (!userId.safeParse(params.driverId).success) throw new NotFoundError("No driver with this id.");
    return ok(await vouchDriver(await getDb(), params.driverId, requestId));
  },
);

// GET  /api/v1/agents/invites: the agent's invite codes, newest first, with
//      who used each one.
// POST /api/v1/agents/invites: a new 8-character code a driver types to join
//      this agent's fleet. { days?: 1..30 (default 7) } → 201 { code, expires_at }.
//      At most 20 open codes at a time (429).
const invites = withApi({ access: ["agent"] }, async () => {
  const rows = await listInvites(await getDb());
  return list(rows, { count: rows.length, next_cursor: null });
});

const invite = withApi({ access: ["agent"] }, async ({ req }) => {
  const { days } = await readJson(req, createInviteBody);
  const code = await createInvite(await getDb(), days);
  return created(code, "/api/v1/agents/invites");
});

// POST /api/v1/agents/invites/accept: a driver joins an agent's fleet with
// the code the agent gave them. { code } → 200 { agent_id, outcome }, where
// outcome is "joined" or "repeat" (already joined with this code).
//   404 unknown code · 409 used by someone else or expired
// Rate limited with the verification limit (5 an hour), so codes can't be guessed.
const accept = withApi({ access: ["driver"], rateLimit: "verification" }, async ({ req }) => {
  const { code } = await readJson(req, acceptInviteBody);
  return ok(await acceptInvite(await getDb(), code));
});

export const fleetController = { drivers, vouch, invites, invite, accept };
