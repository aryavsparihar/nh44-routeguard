import "server-only";
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "@/src/server/db";
import { agentInvites, users } from "@/src/server/db/schema";
import { driverTag } from "@/src/shared/driver-tag";
import { DbError } from "@/src/server/http/db-errors";
import { ConflictError, ForbiddenError, NotFoundError, RateLimitError } from "@/src/server/http/errors";

// An agent's fleet. The writes are database functions (private schema) that
// check the caller's role from the token: create_agent_invite,
// revoke_agent_invite, accept_agent_invite, vouch_driver,
// remove_fleet_driver, leave_fleet, and the email requests (request_driver,
// my_fleet_requests_sent, cancel_fleet_request, my_fleet_requests,
// answer_fleet_request). See 20261203020000_fleet_invites.sql.

const CODE_GONE = "This invite code was already used, cancelled or has expired. Ask your agent for a new one.";

function mapFleetError(err: unknown, notFound: string, conflict: string = CODE_GONE): never {
  if (err instanceof DbError) {
    if (err.code === "42501") throw new ForbiddenError("Your role can't do this.");
    if (err.code === "P0002") throw new NotFoundError(notFound);
    if (err.code === "55000") throw new ConflictError(conflict);
    if (err.code === "23503") {
      throw new ConflictError("Your account has no RouteGuard profile yet. Finish onboarding first.");
    }
    if (err.code === "54000") throw new RateLimitError(3600);
  }
  throw err;
}

// The code itself comes back only here, once: the database keeps its hash.
export async function createInvite(db: Db, days: number): Promise<{ id: string; code: string; expires_at: Date }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ id: string; code: string; expires_at: string }>(
        sql`select * from private.create_agent_invite(${days}::integer)`,
      ),
    );
    return { id: rows[0].id, code: rows[0].code, expires_at: new Date(rows[0].expires_at) };
  } catch (err) {
    mapFleetError(err, "Not found.");
  }
}

export async function revokeInvite(db: Db, id: string): Promise<void> {
  try {
    await db.rls((tx) => tx.execute(sql`select private.revoke_agent_invite(${id}::uuid)`));
  } catch (err) {
    mapFleetError(err, "No open invite code with this id.");
  }
}

// The agent's own codes, newest first (RLS: agents read only their own).
// Only the last 2 characters of each code (code_hint): the code itself isn't
// stored.
export async function listInvites(db: Db) {
  return db.rls((tx) =>
    tx
      .select({
        id: agentInvites.id,
        code_hint: agentInvites.code_hint,
        created_at: agentInvites.created_at,
        expires_at: agentInvites.expires_at,
        accepted_at: agentInvites.accepted_at,
        revoked_at: agentInvites.revoked_at,
        accepted_by_name: users.display_name,
      })
      .from(agentInvites)
      .leftJoin(users, eq(users.id, agentInvites.accepted_by))
      .orderBy(desc(agentInvites.created_at))
      .limit(50),
  );
}

export async function acceptInvite(db: Db, code: string): Promise<{ agent_id: string; outcome: "joined" | "repeat" }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ agent_id: string; outcome: "joined" | "repeat" }>(
        sql`select * from private.accept_agent_invite(${code}::text)`,
      ),
    );
    return rows[0];
  } catch (err) {
    mapFleetError(err, "No invite with this code.");
  }
}

// The drivers in the caller's fleet (RLS "Agents read their drivers"), each
// with a short tag so two drivers with one name can be told apart.
export async function listDrivers(db: Db, agentId: string) {
  const rows = await db.rls((tx) =>
    tx
      .select({
        id: users.id,
        display_name: users.display_name,
        verification_level: users.verification_level,
        location_consent: users.location_consent,
      })
      .from(users)
      .where(and(eq(users.agent_id, agentId), eq(users.role, "driver")))
      .orderBy(users.display_name),
  );
  return rows.map((row) => ({ ...row, tag: driverTag(row.id) }));
}

export async function vouchDriver(
  db: Db,
  driverId: string,
  requestId: string,
): Promise<{ verification_level: string; outcome: "vouched" | "repeat" }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ verification_level: string; outcome: "vouched" | "repeat" }>(
        sql`select * from private.vouch_driver(${driverId}::text, ${requestId}::text)`,
      ),
    );
    return rows[0];
  } catch (err) {
    mapFleetError(err, "No driver with this id in your fleet.");
  }
}

// The agent takes a driver off their fleet: the vouch goes, and the driver
// comes off the agent's open shipments.
export async function removeDriver(
  db: Db,
  driverId: string,
  requestId: string,
): Promise<{ shipments_unassigned: number }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ shipments_unassigned: number }>(
        sql`select * from private.remove_fleet_driver(${driverId}::text, ${requestId}::text)`,
      ),
    );
    return { shipments_unassigned: Number(rows[0].shipments_unassigned) };
  } catch (err) {
    mapFleetError(err, "No driver with this id in your fleet.");
  }
}

// The driver leaves their agent's fleet. Same effects as being removed.
export async function leaveFleet(db: Db, requestId: string): Promise<{ shipments_unassigned: number }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ shipments_unassigned: number }>(sql`select * from private.leave_fleet(${requestId}::text)`),
    );
    return { shipments_unassigned: Number(rows[0].shipments_unassigned) };
  } catch (err) {
    mapFleetError(err, "You are not in an agent's fleet.");
  }
}

// --- Invite by email -------------------------------------------------------

const REQUEST_GONE = "This request was already answered, cancelled or has expired.";

// driverId is the account Clerk has for the email, or null. The database
// keeps it only if that account is an approved driver; the agent sees the
// same "waiting" either way.
export async function requestDriver(db: Db, driverId: string | null, emailHint: string): Promise<string> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ request_driver: string }>(
        sql`select private.request_driver(${driverId}::text, ${emailHint}::text) as request_driver`,
      ),
    );
    return rows[0].request_driver;
  } catch (err) {
    mapFleetError(err, "Not found.");
  }
}

export type SentRequest = {
  id: string;
  email_hint: string;
  status: "waiting" | "joined" | "cancelled" | "expired";
  created_at: string;
  expires_at: string;
};

export async function listSentRequests(db: Db): Promise<SentRequest[]> {
  try {
    const rows = await db.rls((tx) => tx.execute<SentRequest>(sql`select * from private.my_fleet_requests_sent()`));
    return [...rows];
  } catch (err) {
    mapFleetError(err, "Not found.");
  }
}

export async function cancelRequest(db: Db, id: string): Promise<void> {
  try {
    await db.rls((tx) => tx.execute(sql`select private.cancel_fleet_request(${id}::uuid)`));
  } catch (err) {
    mapFleetError(err, "No waiting request with this id.");
  }
}

export type DriverRequest = {
  id: string;
  agent_id: string;
  agent_name: string | null;
  created_at: string;
  expires_at: string;
};

// The requests waiting for the signed-in driver.
export async function myRequests(db: Db): Promise<DriverRequest[]> {
  try {
    const rows = await db.rls((tx) => tx.execute<DriverRequest>(sql`select * from private.my_fleet_requests()`));
    return [...rows];
  } catch (err) {
    mapFleetError(err, "Not found.");
  }
}

export async function answerRequest(
  db: Db,
  id: string,
  accept: boolean,
): Promise<{ agent_id: string; outcome: "joined" | "declined" }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ agent_id: string; outcome: "joined" | "declined" }>(
        sql`select * from private.answer_fleet_request(${id}::uuid, ${accept}::boolean)`,
      ),
    );
    return rows[0];
  } catch (err) {
    mapFleetError(err, "No request with this id.", REQUEST_GONE);
  }
}
