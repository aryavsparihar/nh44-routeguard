import "server-only";
// The shipments module's HTTP handlers: the shipment board and truck
// positions. Paths are in shipments.routes.ts.
import { getDb } from "@/src/server/db";
import { readJson, readQuery } from "@/src/server/http/body";
import { NotFoundError, ServiceUnavailableError, ValidationError } from "@/src/server/http/errors";
import { requireCaller } from "@/src/server/http/guards";
import { created, list, ok } from "@/src/server/http/responses";
import { withApi } from "@/src/server/http/with-api";
import { getLatestRun } from "@/src/server/risk/risk.service";
import { getRoadStatus } from "@/src/server/road-status/road-status.service";
import {
  getShipment,
  insertShipment,
  listShipments,
  sendLocation,
  updateShipment,
} from "@/src/server/shipments/shipments.repository";
import {
  createShipmentBody,
  daysSincePicking,
  locationBody,
  patchShipmentBody,
  shipmentId,
  shipmentsQuery,
} from "@/src/server/shipments/shipments.schemas";
import { decide, type Lot } from "@/src/shared/decide";

// A truck's position goes only to the people the privacy notice names: the
// shipment's own agent and its driver. Everyone else on the board (a grower
// or trader who saved the lot, TCU) gets null in last_lat/last_lng.
export function hidePosition<T extends { agent_id: string | null; driver_id: string | null; last_lat: number | null; last_lng: number | null }>(
  row: T,
  userId: string,
): T {
  if (row.agent_id === userId || row.driver_id === userId) return row;
  return { ...row, last_lat: null, last_lng: null };
}

function checkId(id: string) {
  if (!shipmentId.safeParse(id).success) throw new NotFoundError("No shipment with this id.");
}

// GET  /api/v1/shipments?status=&limit=&cursor=: the shipments on your board,
//      newest first. RLS decides which: an agent sees their own, a driver the
//      ones assigned to them, a grower or trader the lots they saved, an admin
//      all. Paged with next_cursor.
// POST /api/v1/shipments: save a lot (grower, trader) or a truck on your
//      board (agent). The advice at that moment (SEND, HOLD, RAIL, DIVERT) is
//      stored with it. Agents may set driver_id to one of their own drivers.
//        201  Location: /api/v1/shipments/{id}
//        409  this truck already has a shipment that isn't delivered
const board = withApi(
  { access: ["grower", "trader", "agent", "driver", "admin"] },
  async ({ req, caller }) => {
    const { userId } = requireCaller(caller);
    const q = readQuery(req, shipmentsQuery);
    const rows = await listShipments(await getDb(), { status: q.status, limit: q.limit, after: q.cursor });
    const more = rows.length > q.limit;
    const page = (more ? rows.slice(0, q.limit) : rows).map((row) => hidePosition(row, userId));
    const last = page.at(-1);
    const next = more && last ? `${last.created_at.getTime()}_${last.id}` : null;
    return list(page, { count: page.length, next_cursor: next });
  },
);

const create = withApi({ access: ["grower", "trader", "agent"] }, async ({ req, caller }) => {
  const { userId, role } = requireCaller(caller);
  const body = await readJson(req, createShipmentBody);
  const isAgent = role === "agent";
  if (!isAgent && body.driver_id) {
    throw new ValidationError([{ path: "driver_id", message: "Only an agent assigns a driver." }]);
  }
  // An agent's shipment is a truck on the road, so it needs the truck's
  // number. A grower's or trader's lot can wait for one (it may not be
  // booked yet, or go by rail).
  if (isAgent && !body.truck_number) {
    throw new ValidationError([{ path: "truck_number", message: "Add the truck number: an agent's shipment is a truck on the road." }]);
  }

  const lot = {
    variety: body.variety,
    days_since_picking: daysSincePicking(body.harvest_date),
    tonnes: body.tonnes,
    destination: body.destination,
    truck_type: body.truck_type,
  } as Lot;
  const [run, road] = await Promise.all([getLatestRun(getDb), getDb().then(getRoadStatus)]).catch(() => {
    throw new ServiceUnavailableError("The risk scores can't be read right now. Try again soon.");
  });
  const advice = decide(lot, { rows: run.rows, run_at: run.runAt?.toISOString() ?? null }, road);

  const id = await insertShipment(await getDb(), {
    created_by: userId,
    agent_id: isAgent ? userId : null,
    driver_id: isAgent ? (body.driver_id ?? null) : null,
    truck_number: body.truck_number ?? null,
    variety: body.variety,
    tonnes: body.tonnes,
    harvest_date: body.harvest_date,
    cold_stored: body.cold_stored ?? false,
    truck_type: body.truck_type,
    origin: body.origin ?? null,
    destination: body.destination,
    advice,
    eta: body.eta ? new Date(body.eta) : null,
  });
  return created({ id, status: "planned", advice }, `/api/v1/shipments/${id}`);
});

// GET   /api/v1/shipments/{id}: one shipment, if it is on your board (else 404).
// PATCH /api/v1/shipments/{id}: the owner agent changes status, driver_id
//       (one of their own drivers, or null) or eta (or null).
const show = withApi<{ id: string }>(
  { access: ["grower", "trader", "agent", "driver", "admin"] },
  async ({ params, caller }) => {
    const { userId } = requireCaller(caller);
    checkId(params.id);
    const row = await getShipment(await getDb(), params.id);
    if (!row) throw new NotFoundError("No shipment with this id on your board.");
    return ok(hidePosition(row, userId));
  },
);

const update = withApi<{ id: string }>({ access: ["agent"] }, async ({ req, params, caller }) => {
  const { userId } = requireCaller(caller);
  checkId(params.id);
  const body = await readJson(req, patchShipmentBody);
  const db = await getDb();
  await updateShipment(db, params.id, {
    ...(body.status !== undefined ? { status: body.status } : {}),
    ...(body.driver_id !== undefined ? { driver_id: body.driver_id } : {}),
    ...(body.eta !== undefined ? { eta: body.eta === null ? null : new Date(body.eta) } : {}),
  });
  const row = await getShipment(db, params.id);
  if (!row) throw new NotFoundError("No shipment with this id on your board.");
  return ok(hidePosition(row, userId));
});

// POST /api/v1/shipments/{id}/location: the assigned driver shares where the
// truck is. Needs location sharing turned on (PATCH /api/v1/me). Stored
// rounded to 2 decimals (about 1 km), so the agent sees the stretch of road,
// not an exact spot. { lat, lng } → 200 { last_seen_at }.
const addLocation = withApi<{ id: string }>({ access: ["driver"] }, async ({ req, params }) => {
  checkId(params.id);
  const at = await readJson(req, locationBody);
  const lastSeenAt = await sendLocation(await getDb(), params.id, at);
  return ok({ last_seen_at: lastSeenAt });
});

export const shipmentsController = { board, create, show, update, addLocation };
