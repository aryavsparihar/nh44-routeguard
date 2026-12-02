// Demo accounts and demo rows for the round (BUILD_PROMPT section 19).
//
//   node scripts/seed-demo.mts --dry-run   show what it would do (no keys needed)
//   node scripts/seed-demo.mts             create or update everything
//   node scripts/seed-demo.mts --reset     remove the demo rows (is_demo) and
//                                         the demo accounts' reports and
//                                         official updates
//
// Idempotent: accounts are found by email, rows are replaced, so running it
// twice never makes copies. Aryaveer runs it on his machine; it needs:
//   CLERK_SECRET_KEY                     .env.local
//   SUPABASE_URL (or NEXT_PUBLIC_…)      .env.local or jobs/.env
//   SUPABASE_SECRET_KEY                  jobs/.env
//   DEMO_APP_URL (default http://localhost:3000), a running app: each demo
//   shipment's advice comes from its POST /api/v1/advice, the same code the
//   board uses, so no advice is made up here.
// It never prints a key.
//
// Accounts use Clerk test emails (…+clerk_test@example.com). On a Clerk
// development instance they sign in with the code 424242 and no email is
// sent. No real people, phone numbers or truck numbers.
import fs from "node:fs";
import path from "node:path";
import { createClerkClient } from "@clerk/backend";
import { createClient } from "@supabase/supabase-js";

const args = new Set(process.argv.slice(2));
const dryRun = args.has("--dry-run");
const reset = args.has("--reset");

function loadEnvFile(file: string) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const key = t.slice(0, t.indexOf("=")).trim();
    const val = t.slice(t.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
    if (!process.env[key]) process.env[key] = val;
  }
}
const root = path.resolve(import.meta.dirname, "..");
loadEnvFile(path.join(root, ".env.local"));
loadEnvFile(path.join(root, "jobs/.env"));

// ---- What we create --------------------------------------------------------

// TCU (the admin role) is the only staff account; the police role was merged
// into it on 26 Nov 2026. Every other account must be approved by TCU: the
// "waiting" driver shows the approval flow on stage.
type Role = "admin" | "agent" | "driver" | "grower";
type Level = "email" | "agent_vouched" | "official";
type DemoUser = { key: string; email: string; name: string; role: Role; level: Level; approval: "approved" | "pending" };

const USERS: DemoUser[] = [
  { key: "admin", email: "routeguard.admin+clerk_test@example.com", name: "TCU (demo account)", role: "admin", level: "official", approval: "approved" },
  { key: "agent", email: "routeguard.agent+clerk_test@example.com", name: "Demo agent", role: "agent", level: "email", approval: "approved" },
  { key: "driverVouched", email: "routeguard.driver1+clerk_test@example.com", name: "Demo driver (vouched)", role: "driver", level: "agent_vouched", approval: "approved" },
  { key: "driverNew", email: "routeguard.driver2+clerk_test@example.com", name: "Demo driver (not vouched)", role: "driver", level: "email", approval: "approved" },
  { key: "grower", email: "routeguard.grower+clerk_test@example.com", name: "Demo grower", role: "grower", level: "email", approval: "approved" },
  { key: "waiting", email: "routeguard.newdriver+clerk_test@example.com", name: "Demo driver (waiting for TCU)", role: "driver", level: "email", approval: "pending" },
];

// The old demo police account (before the merge). Its data is cleaned up
// with the rest; the account itself has no role any more.
const OLD_POLICE_EMAIL = "routeguard.police+clerk_test@example.com";

type Lot = { variety: string; days_since_picking: number; tonnes: number; destination: string; truck_type: "light" | "heavy" };
type DemoShipment = {
  // Who saved it: the demo agent's board, or the demo grower's own lots. A
  // grower's lot has no truck yet ("add it when the truck is booked").
  owner?: "agent" | "grower";
  truck: string | null;
  lot: Lot;
  status: "planned" | "holding" | "moving" | "stuck" | "on_rail" | "diverted" | "delivered";
  driver: "driverVouched" | "driverNew" | null;
  // Last position (lat, lng) for trucks on the road, rounded to 0.01° (~1 km)
  // like the app does. Places are on NH-44, from data/incidents.csv.
  at?: [number, number];
};

// Fake truck numbers in the JK format; "ZZ" series is not issued in J&K.
const SHIPMENTS: DemoShipment[] = [
  { truck: "JK02ZZ0001", lot: { variety: "delicious", days_since_picking: 4, tonnes: 9, destination: "azadpur", truck_type: "heavy" }, status: "planned", driver: null },
  { truck: "JK02ZZ0002", lot: { variety: "kullu_delicious", days_since_picking: 10, tonnes: 12, destination: "azadpur", truck_type: "heavy" }, status: "holding", driver: "driverVouched" },
  { truck: "JK02ZZ0003", lot: { variety: "maharaji", days_since_picking: 6, tonnes: 8, destination: "narwal", truck_type: "heavy" }, status: "moving", driver: "driverVouched", at: [33.34, 75.19] },
  { truck: "JK02ZZ0004", lot: { variety: "ambri", days_since_picking: 15, tonnes: 5, destination: "narwal", truck_type: "light" }, status: "stuck", driver: "driverNew", at: [33.3, 75.18] },
  { truck: "JK02ZZ0005", lot: { variety: "delicious", days_since_picking: 8, tonnes: 10, destination: "azadpur", truck_type: "heavy" }, status: "on_rail", driver: null },
  { truck: "JK02ZZ0006", lot: { variety: "delicious", days_since_picking: 3, tonnes: 11, destination: "parimpora", truck_type: "heavy" }, status: "delivered", driver: null },
  { truck: "JK02ZZ0007", lot: { variety: "kullu_delicious", days_since_picking: 16, tonnes: 10, destination: "azadpur", truck_type: "heavy" }, status: "holding", driver: null },
  { truck: "JK02ZZ0008", lot: { variety: "maharaji", days_since_picking: 2, tonnes: 7, destination: "narwal", truck_type: "light" }, status: "planned", driver: null },
  { truck: "JK02ZZ0009", lot: { variety: "delicious", days_since_picking: 11, tonnes: 12, destination: "azadpur", truck_type: "heavy" }, status: "diverted", driver: null },
  { truck: "JK02ZZ0010", lot: { variety: "ambri", days_since_picking: 6, tonnes: 6, destination: "azadpur", truck_type: "heavy" }, status: "on_rail", driver: null },
  { owner: "grower", truck: null, lot: { variety: "delicious", days_since_picking: 9, tonnes: 4, destination: "azadpur", truck_type: "heavy" }, status: "planned", driver: null },
  { owner: "grower", truck: null, lot: { variety: "ambri", days_since_picking: 20, tonnes: 3, destination: "narwal", truck_type: "light" }, status: "holding", driver: null },
];

const HOUR = 3600_000;
const now = Date.now();

// How long the demo official updates stay in force, counted from the time you
// run the seed. The sources are past news reports with no validity of their
// own, so this is a demo window, not a real one: long enough to seed the
// evening before and present the next day. Set DEMO_WINDOW_HOURS to change it.
const DEMO_WINDOW_HOURS = Math.min(Math.max(Number(process.env.DEMO_WINDOW_HOURS ?? 36) || 36, 1), 72);

type DemoReport = {
  by: "admin" | "driverVouched" | "agent";
  source: "admin" | "driver";
  hazard: "landslide" | "rockfall" | "snow_ice";
  zone: number;
  at: [number, number];
  status: "confirmed" | "unconfirmed" | "expired";
  confirmations: number;
  ageHours: number;
  // From config/report-rules.json expiry_hours, counted from created_at. We
  // keep the real rule instead of stretching it for the demo, so seed within
  // 2 hours of presenting (docs/demo-script.md, "Before we present").
  lifeHours: number;
  note: string;
};

const REPORTS: DemoReport[] = [
  { by: "admin", source: "admin", hazard: "rockfall", zone: 4, at: [33.3028, 75.1798], status: "confirmed", confirmations: 0, ageHours: 1, lifeHours: 6, note: "Demo report: stones on the road near Digdol, one lane open." },
  { by: "driverVouched", source: "driver", hazard: "landslide", zone: 5, at: [33.3365, 75.1924], status: "confirmed", confirmations: 2, ageHours: 2, lifeHours: 6, note: "Demo report: debris near Ramsoo, traffic stopped." },
  { by: "agent", source: "driver", hazard: "landslide", zone: 3, at: [33.1775, 75.3003], status: "unconfirmed", confirmations: 0, ageHours: 0.5, lifeHours: 6, note: "Demo report: small slide near Peerah." },
  { by: "driverVouched", source: "driver", hazard: "snow_ice", zone: 5, at: [33.4379, 75.1955], status: "expired", confirmations: 1, ageHours: 20, lifeHours: 12, note: "Demo report: ice on the road at Banihal (old)." },
];

// Past closures for TCU's reports console (/admin/reports, filter
// "Resolved"): one report per verified row of data/incidents.csv, on its date,
// place and hazard, with the source in the note. Nothing here is made up: no
// counts or hours, only what the verified row says. They are already resolved
// and long expired, so they never show on the public map, change a score or
// send an alert; the public lists only reports that haven't expired.
type Incident = Record<string, string>;
// The same RFC 4180 CSV parser the incidents seed uses. seed.mjs only runs
// when started itself, so importing it is safe. Loaded at run time (like
// consent.ts below) because the Docker image, which type-checks this file,
// leaves seed.mjs out.
const { parseCsv } = (await import(new URL("../seed.mjs", import.meta.url).href)) as {
  parseCsv: (text: string) => Incident[];
};
const REPORT_RULES = JSON.parse(fs.readFileSync(path.join(root, "config/report-rules.json"), "utf8")) as { expiry_hours: Record<string, number> };
const PAST: Incident[] = parseCsv(fs.readFileSync(path.join(root, "data/incidents.csv"), "utf8")).filter(
  (r) => r.verified_by && r.is_demo !== "true" && r.lat && r.lng,
);
const HAZARD_WORD: Record<string, string> = {
  landslide: "Landslide", rockfall: "Rockfall", flash_flood: "Flash flood", snow_ice: "Snow and ice", accident: "Accident", other: "Closure",
};
function pastNote(r: Incident): string {
  const day = new Date(`${r.event_start_date}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const base = `Past closure (demo copy): ${HAZARD_WORD[r.hazard_type] ?? "Closure"} at ${r.place}, ${day}. Source: ${r.source_publisher}`;
  const withUrl = `${base}, ${r.source_url}`;
  return withUrl.length <= 280 ? withUrl : `${base.slice(0, 279)}.`;
}

// Copies of what public sources reported, from verified rows of
// data/incidents.csv. Titles say "Demo" and give the original date, so
// nobody mistakes them for a current advisory.
const UPDATES = [
  {
    zone_id: 2,
    kind: "closure" as const,
    title: "Demo update: highway shut after landslides at Jakhani and Samroli (reported 22 Jul 2026)",
    body: "Demo copy of a past news report, to show how official updates look. Check the source.",
    source_url: "https://www.tribuneindia.com/news/j-k/jammu-srinagar-highway-shut-for-third-day-following-landslides/",
    source_name: "The Tribune",
  },
  {
    zone_id: 4,
    kind: "reopened" as const,
    title: "Demo update: highway reopened after 3 days near Digdol (reported 6 Apr 2026)",
    body: "Demo copy of a past news report, to show how official updates look. Check the source.",
    source_url: "https://www.lokmattimes.com/national/srinagar-jammu-national-highway-reopened-after-3-days",
    source_name: "Lokmat Times (IANS)",
  },
];

// ---- Dry run ---------------------------------------------------------------

if (dryRun) {
  console.log(reset ? "Would remove:" : "Would create or update:");
  console.log(`  ${USERS.length} Clerk test accounts: ${USERS.map((u) => `${u.role} <${u.email}>`).join(", ")}`);
  console.log(`  ${SHIPMENTS.length} shipments on the demo agent's board (${SHIPMENTS.map((s) => s.status).join(", ")})`);
  console.log(`  ${SHIPMENTS.filter((s) => s.owner === "grower").length} of them the demo grower's own lots (no truck yet)`);
  console.log(`  ${REPORTS.length} reports (${REPORTS.map((r) => r.status).join(", ")})`);
  console.log(`  ${PAST.length} resolved reports of past closures for TCU's console, from the verified rows of data/incidents.csv`);
  console.log(`  ${UPDATES.length} official updates with sources, in force for ${DEMO_WINDOW_HOURS} h, each with an audit entry, and road_status (Mughal Road, rail) set to unknown`);
  process.exit(0);
}

// ---- Clients ---------------------------------------------------------------

function need(name: string, ...alts: string[]): string {
  for (const n of [name, ...alts]) if (process.env[n]) return process.env[n]!;
  console.error(`Missing ${name}. See the comment at the top of scripts/seed-demo.mts.`);
  process.exit(1);
}
const clerk = createClerkClient({ secretKey: need("CLERK_SECRET_KEY") });
const db = createClient(need("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL"), need("SUPABASE_SECRET_KEY"), {
  auth: { persistSession: false },
});
const appUrl = (process.env.DEMO_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");

function check<T>(label: string, res: { data: T; error: { message: string } | null }): T {
  if (res.error) {
    console.error(`${label}: ${res.error.message}`);
    process.exit(1);
  }
  return res.data;
}

async function findUserId(email: string): Promise<string | null> {
  const list = await clerk.users.getUserList({ emailAddress: [email] });
  return list.data[0]?.id ?? null;
}

// ---- Reset -----------------------------------------------------------------

if (reset) {
  const ids = (await Promise.all([...USERS.map((u) => u.email), OLD_POLICE_EMAIL].map(findUserId))).filter((x): x is string => !!x);
  check("reports", await db.from("reports").delete().eq("is_demo", true));
  if (ids.length) check("demo accounts' reports", await db.from("reports").delete().in("user_id", ids));
  check("shipments", await db.from("shipments").delete().eq("is_demo", true));
  if (ids.length) check("official updates", await db.from("official_updates").delete().in("created_by", ids));
  if (ids.length) check("demo Aadhaar checks", await db.from("verifications").delete().in("user_id", ids).eq("method", "aadhaar_qr"));
  if (ids.length) check("demo Aadhaar cards", await db.from("aadhaar_holds").delete().in("user_id", ids));
  console.log("Removed demo reports, shipments and the demo accounts' official updates.");
  console.log("The demo accounts stay; delete them in the Clerk dashboard if you want them gone.");
  process.exit(0);
}

// ---- Accounts --------------------------------------------------------------

const ids: Record<string, string> = {};
for (const u of USERS) {
  let id = await findUserId(u.email);
  if (!id) {
    const created = await clerk.users.createUser({
      emailAddress: [u.email],
      firstName: u.name,
      skipPasswordRequirement: true,
      // A waiting account has no role in its token until TCU approves it.
      publicMetadata: { role: u.approval === "approved" ? u.role : null },
    });
    id = created.id;
    console.log(`created ${u.role} account`);
  } else {
    await clerk.users.updateUserMetadata(id, { publicMetadata: { role: u.approval === "approved" ? u.role : null } });
  }
  ids[u.key] = id;
}

// A driver whose demo truck has a position has location sharing on, as the
// app requires before it stores one (privacy notice: only with their own
// agent).
// The consent records the privacy notice version the app uses
// (src/shared/consent.ts; Node runs that file as is).
const { PRIVACY_VERSION } = (await import(new URL("../src/shared/consent.ts", import.meta.url).href)) as { PRIVACY_VERSION: string };
const sharing = new Set(SHIPMENTS.filter((s) => s.at && s.driver).map((s) => s.driver as string));

for (const u of USERS) {
  const agentId = u.role === "driver" && u.approval === "approved" ? ids.agent : null;
  const shares = sharing.has(u.key);
  check(
    `user ${u.key}`,
    await db.from("users").upsert(
      {
        id: ids[u.key],
        role: u.role,
        display_name: u.name,
        agent_id: agentId,
        language: "en",
        location_consent: shares,
        consent_version: shares ? PRIVACY_VERSION : null,
        verification_level: u.level,
        deleted_at: null,
        approval: u.approval,
        reviewed_by: null,
        reviewed_at: null,
        review_note: null,
      },
      { onConflict: "id" },
    ),
  );
}

// Demo Aadhaar QR checks (docs/demo/aadhaar-demo-qr.png) start over, so the
// demo driver can scan it again on stage.
check("demo Aadhaar checks", await db.from("verifications").delete().in("user_id", Object.values(ids)).eq("method", "aadhaar_qr"));
// The demo card is held by whichever demo account scanned it last (one card,
// one account); free it so any demo account can scan it.
check("demo Aadhaar cards", await db.from("aadhaar_holds").delete().in("user_id", Object.values(ids)));

// The vouched driver's verification record, once.
const vouch = check(
  "verifications",
  await db.from("verifications").select("id").eq("user_id", ids.driverVouched).eq("method", "agent_vouch").limit(1),
);
if (!vouch?.length) {
  check(
    "verifications insert",
    await db.from("verifications").insert({ user_id: ids.driverVouched, method: "agent_vouch", verdict: "verified", verified_by: ids.agent }),
  );
}

// ---- Road status: unknown until an admin sets it with a source --------------

for (const item of ["mughal_road", "rail_parcel"]) {
  check(`road_status ${item}`, await db.from("road_status").upsert({ item, state: "unknown", source_url: null, updated_by: ids.admin }));
}

// ---- Shipments ---------------------------------------------------------------

async function adviceFor(lot: Lot): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`${appUrl}/api/v1/advice`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: appUrl },
      body: JSON.stringify(lot),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return ((await res.json()) as { data: Record<string, unknown> }).data;
  } catch (err) {
    console.warn(`advice not saved (${err instanceof Error ? err.message : err}); is the app running at ${appUrl}?`);
    return null;
  }
}

check("old demo shipments", await db.from("shipments").delete().eq("is_demo", true));
for (const s of SHIPMENTS) {
  const advice = await adviceFor(s.lot);
  const harvest = new Date(now - s.lot.days_since_picking * 24 * HOUR).toISOString().slice(0, 10);
  const onRoad = !!s.at;
  check(
    `shipment ${s.truck ?? `${s.owner} lot`}`,
    await db.from("shipments").insert({
      agent_id: s.owner === "grower" ? null : ids.agent,
      driver_id: s.driver ? ids[s.driver] : null,
      truck_number: s.truck,
      variety: s.lot.variety,
      tonnes: s.lot.tonnes,
      harvest_date: harvest,
      truck_type: s.lot.truck_type,
      origin: "Sopore",
      destination: s.lot.destination,
      status: s.status,
      advice,
      last_location: onRoad ? `SRID=4326;POINT(${s.at![1]} ${s.at![0]})` : null,
      last_seen_at: onRoad ? new Date(now - 10 * 60_000).toISOString() : null,
      created_by: s.owner === "grower" ? ids.grower : ids.agent,
      is_demo: true,
    }),
  );
}

// ---- Reports -----------------------------------------------------------------

check("old demo reports", await db.from("reports").delete().eq("is_demo", true));
// Reports the signed-in Playwright tests posted as demo users.
check("demo accounts' reports", await db.from("reports").delete().in("user_id", Object.values(ids)));
for (const r of REPORTS) {
  const created = now - r.ageHours * HOUR;
  check(
    `report ${r.hazard} z${r.zone}`,
    await db.from("reports").insert({
      user_id: ids[r.by],
      source: r.source,
      hazard_type: r.hazard,
      location: `SRID=4326;POINT(${r.at[1]} ${r.at[0]})`,
      zone_id: r.zone,
      note: r.note,
      status: r.status,
      confirmations: r.confirmations,
      created_at: new Date(created).toISOString(),
      expires_at: new Date(created + r.lifeHours * HOUR).toISOString(),
      is_demo: true,
    }),
  );
}

// Past closures: resolved reports on their own dates (12:00 IST, the time the
// backtest uses), each expiring by the report rules like any report.
for (const r of PAST) {
  const created = Date.parse(`${r.event_start_date}T06:30:00Z`);
  const life = REPORT_RULES.expiry_hours[r.hazard_type] ?? 3;
  check(
    `past report ${r.id}`,
    await db.from("reports").insert({
      user_id: ids.admin,
      source: "admin",
      hazard_type: r.hazard_type,
      location: `SRID=4326;POINT(${r.lng} ${r.lat})`,
      zone_id: Number(r.zone_id),
      note: pastNote(r),
      status: "resolved",
      confirmations: 0,
      created_at: new Date(created).toISOString(),
      expires_at: new Date(created + life * HOUR).toISOString(),
      is_demo: true,
    }),
  );
}

// ---- Official updates --------------------------------------------------------

const oldPolice = await findUserId(OLD_POLICE_EMAIL);
check("old demo updates", await db.from("official_updates").delete().in("created_by", [ids.admin, ...(oldPolice ? [oldPolice] : [])]));
if (oldPolice) check("old police account's reports", await db.from("reports").delete().eq("user_id", oldPolice));
// Its token still said "police"; that already counts as no role (caller.ts and
// private.jwt_role), but clear it so nobody is confused.
if (oldPolice) await clerk.users.updateUserMetadata(oldPolice, { publicMetadata: { role: null } });
for (const [i, u] of UPDATES.entries()) {
  const row = check(
    `official update ${i + 1}`,
    await db
      .from("official_updates")
      .insert({
        ...u,
        issued_at: new Date(now - (i + 1) * HOUR).toISOString(),
        valid_until: new Date(now + DEMO_WINDOW_HOURS * HOUR).toISOString(),
        created_by: ids.admin,
      })
      .select("id, kind, zone_id")
      .single(),
  );
  // The same audit entry the console writes (official_update.created), so
  // /admin/audit lists the demo updates too. The reason says it came from
  // this script, not from someone using the console.
  if (row) {
    check(
      `audit for official update ${i + 1}`,
      await db.from("audit_log").insert({
        actor_id: ids.admin,
        actor_role: "admin",
        action: "official_update.created",
        target_type: "official_update",
        target_id: row.id,
        reason: `Demo seed (scripts/seed-demo.mts), copied from ${u.source_name}`,
        meta: { version: 1, kind: row.kind, zone_id: row.zone_id, seed: true },
      }),
    );
  }
}

console.log(`Demo data ready: ${USERS.length} accounts, ${SHIPMENTS.length} shipments, ${REPORTS.length} reports and ${PAST.length} past closures, ${UPDATES.length} official updates.`);
console.log("Sign in with any demo email and the code 424242.");
