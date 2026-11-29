import fs from "node:fs";
import path from "node:path";
import { Column, getTableColumns, getTableName, is, type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, it } from "vitest";
import type { Db } from "@/src/server/db";
import { shipments } from "@/src/server/db/schema";
import { DbError } from "@/src/server/http/db-errors";
import { ConflictError, ForbiddenError } from "@/src/server/http/errors";
import {
  getShipment,
  insertShipment,
  listShipments,
  shipmentColumns,
  shipmentInsert,
  type NewShipment,
} from "./shipments.repository";

// The columns a user token may insert, read from the migration itself so the
// test breaks if the grant and the code drift apart.
function grantedInsertColumns(): string[] {
  const file = path.join(process.cwd(), "supabase/migrations/20261125180000_shipments_fleet.sql");
  const match = fs.readFileSync(file, "utf8").match(/grant insert \(([^)]*)\)\s+on public\.shipments/);
  if (!match) throw new Error("No insert grant on public.shipments in the migration.");
  return match[1].split(",").map((c) => c.trim());
}

// The columns a user token may read, from the migration that hid the
// position (20261129020000_hide_truck_positions.sql).
function grantedSelectColumns(): string[] {
  const file = path.join(process.cwd(), "supabase/migrations/20261129020000_hide_truck_positions.sql");
  const match = fs.readFileSync(file, "utf8").match(/grant select \(([^)]*)\)\s+on public\.shipments/);
  if (!match) throw new Error("No select grant on public.shipments in the migration.");
  return match[1].split(",").map((c) => c.trim());
}

const row: NewShipment = {
  created_by: "user_agent",
  agent_id: "user_agent",
  driver_id: "user_driver",
  truck_number: "MH12AB1234",
  variety: "nagpur_orange",
  tonnes: 10,
  harvest_date: "2026-11-28",
  cold_stored: false,
  truck_type: "heavy",
  origin: null,
  destination: "Delhi",
  advice: {},
  eta: null,
};

// Runs insertShipment's query builder against a connection-less Drizzle and
// keeps the SQL it would send.
function capturingDb(answer: { error?: Error } = {}) {
  const seen: { sql?: string } = {};
  const db = {
    rls: async (fn: (tx: unknown) => { toSQL(): { sql: string } }) => {
      seen.sql = fn(drizzle.mock()).toSQL().sql;
      if (answer.error) throw answer.error;
      return [{ id: "0b6f4c1e-0000-4000-8000-000000000001" }];
    },
  } as unknown as Db;
  return { db, seen };
}

describe("insertShipment", () => {
  it("names only columns a user token may insert (column grants)", async () => {
    const granted = grantedInsertColumns();
    for (const name of Object.keys(getTableColumns(shipmentInsert))) {
      expect(granted, `column ${name}`).toContain(name);
    }
    const { db, seen } = capturingDb();
    await insertShipment(db, row);
    const named = seen.sql!.match(/insert into "shipments" \(([^)]*)\)/)![1].split(", ").map((c) => c.replaceAll('"', ""));
    expect(named).not.toContain("id");
    for (const name of named) expect(granted, `column ${name}`).toContain(name);
    expect(seen.sql).toMatch(/returning id$/);
  });

  it("returns the id the database made", async () => {
    expect(await insertShipment(capturingDb().db, row)).toBe("0b6f4c1e-0000-4000-8000-000000000001");
  });

  it("turns an RLS refusal into a 403", async () => {
    await expect(insertShipment(capturingDb({ error: new DbError("42501") }).db, row)).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it("turns a second active shipment for a truck into a 409", async () => {
    await expect(insertShipment(capturingDb({ error: new DbError("23505") }).db, row)).rejects.toBeInstanceOf(
      ConflictError,
    );
  });
});

// A transaction stand-in: the select chain resolves to `rows`, execute() to
// the positions the database function would return. Keeps the SQL it ran.
function readingDb(rows: { id: string }[], positions: { id: string; lat: number; lng: number }[]) {
  const ran: string[] = [];
  const chain: Record<string, unknown> = {};
  for (const m of ["select", "from", "leftJoin", "where", "orderBy", "limit"]) chain[m] = () => chain;
  chain.then = (resolve: (v: unknown) => void) => resolve(rows);
  const tx = {
    select: () => chain,
    execute: async (q: unknown) => {
      ran.push(new PgDialect().sqlToQuery(q as SQL).sql);
      return positions;
    },
  };
  const db = { rls: (fn: (t: unknown) => Promise<unknown>) => fn(tx) } as unknown as Db;
  return { db, ran };
}

const A = "0b6f4c1e-0000-4000-8000-00000000000a";
const B = "0b6f4c1e-0000-4000-8000-00000000000b";

describe("reading shipments", () => {
  it("reads only columns a user token may read, never last_location", () => {
    const granted = grantedSelectColumns();
    expect(granted).not.toContain("last_location");
    for (const [key, col] of Object.entries(shipmentColumns)) {
      if (!is(col, Column) || getTableName(col.table) !== "shipments") continue;
      expect(granted, `column ${key}`).toContain(col.name);
    }
    // And every shipments column but the position is granted, so a new
    // column can't be left out by mistake.
    const all = Object.values(getTableColumns(shipments)).map((c) => c.name);
    expect(granted.sort()).toEqual(all.filter((c) => c !== "last_location").sort());
  });

  it("gets positions from private.my_truck_positions and fills null for the rest", async () => {
    const { db, ran } = readingDb([{ id: A }, { id: B }], [{ id: A, lat: 33.34, lng: 75.19 }]);
    const rows = await listShipments(db, { limit: 10 });
    expect(rows).toEqual([
      { id: A, last_lat: 33.34, last_lng: 75.19 },
      { id: B, last_lat: null, last_lng: null },
    ]);
    expect(ran).toHaveLength(1);
    expect(ran[0]).toContain("private.my_truck_positions");
  });

  it("asks for no positions when there are no rows, and null when not found", async () => {
    const empty = readingDb([], []);
    expect(await listShipments(empty.db, { limit: 10 })).toEqual([]);
    expect(await getShipment(empty.db, A)).toBeNull();
    expect(empty.ran).toHaveLength(0);
  });
});
