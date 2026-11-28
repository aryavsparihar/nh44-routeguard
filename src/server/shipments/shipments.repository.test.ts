import fs from "node:fs";
import path from "node:path";
import { getTableColumns } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, it } from "vitest";
import type { Db } from "@/src/server/db";
import { DbError } from "@/src/server/http/db-errors";
import { ConflictError, ForbiddenError } from "@/src/server/http/errors";
import { insertShipment, shipmentInsert, type NewShipment } from "./shipments.repository";

// The columns a user token may insert, read from the migration itself so the
// test breaks if the grant and the code drift apart.
function grantedInsertColumns(): string[] {
  const file = path.join(process.cwd(), "supabase/migrations/20261125180000_shipments_fleet.sql");
  const match = fs.readFileSync(file, "utf8").match(/grant insert \(([^)]*)\)\s+on public\.shipments/);
  if (!match) throw new Error("No insert grant on public.shipments in the migration.");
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
