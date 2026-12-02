// Shapes of the public list endpoints, shared by the routes' tests and the
// screens. JSON turns dates into ISO strings.
import type { RiskRow } from "./risk";

export type Zone = {
  id: number;
  name: string;
  from_place: string;
  to_place: string;
  length_km: number;
  danger_km: number;
};

export type PublicReport = {
  id: string;
  source: "driver" | "police" | "admin";
  hazard_type: "landslide" | "rockfall" | "flash_flood" | "snow_ice" | "accident" | "other";
  lat: number;
  lng: number;
  zone_id: number | null;
  note: string | null;
  status: "unconfirmed" | "confirmed";
  confirmations: number;
  created_at: string;
  expires_at: string;
  has_photo: boolean;
  is_demo: boolean;
};

export type OfficialUpdate = {
  id: string;
  zone_id: number | null;
  kind: "closure" | "one_way" | "reopened" | "advisory";
  title: string;
  body: string | null;
  source_url: string;
  source_name: string;
  issued_at: string;
  valid_until: string;
  version: number;
};

// GET /api/v1/shipments (and /shipments/{id}). driver_name is null when the
// reader may not see the driver's profile. last_lat/last_lng are rounded to
// 2 decimals (about 1 km), and null for anyone but the shipment's own agent
// and driver (TCU included).
export type ShipmentStatus = "planned" | "holding" | "moving" | "stuck" | "on_rail" | "diverted" | "delivered";
export type Shipment = {
  id: string;
  agent_id: string | null;
  created_by: string | null;
  driver_id: string | null;
  driver_name: string | null;
  truck_number: string | null;
  truck_type: "light" | "heavy";
  variety: string;
  tonnes: number;
  harvest_date: string;
  cold_stored: boolean;
  origin: string | null;
  destination: string;
  status: ShipmentStatus;
  advice: import("./decide").Advice | null;
  eta: string | null;
  last_seen_at: string | null;
  last_lat: number | null;
  last_lng: number | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
};

export type FleetDriver = {
  id: string;
  display_name: string | null;
  verification_level: "none" | "email" | "agent_vouched" | "aadhaar_qr" | "official";
  location_consent: boolean;
  // 4 characters from the account id (src/shared/driver-tag.ts), to tell two
  // drivers with the same name apart.
  tag: string;
};

// GET /api/v1/agents/invites. The code itself is shown only when it is made.
export type AgentInvite = {
  id: string;
  code_hint: string;
  created_at: string;
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
  accepted_by_name: string | null;
};

// GET /api/v1/agents/requests: the agent's email invites. "waiting" also
// covers an email with no driver behind it, or a driver who declined.
export type SentFleetRequest = {
  id: string;
  email_hint: string;
  status: "waiting" | "joined" | "cancelled" | "expired";
  created_at: string;
  expires_at: string;
};

// GET /api/v1/me/fleet-requests: agents asking this driver to join.
export type FleetRequest = {
  id: string;
  agent_id: string;
  agent_name: string | null;
  created_at: string;
  expires_at: string;
};

// GET /api/v1/me
export type MeProfile = {
  id: string;
  role: "grower" | "trader" | "agent" | "driver" | "police" | "admin" | null;
  display_name: string | null;
  language: string | null;
  verification_level: FleetDriver["verification_level"] | null;
  location_consent: boolean;
  consent_version: string | null;
  // The /terms version this account agreed to at onboarding, and when.
  terms_version?: string | null;
  terms_accepted_at?: string | null;
  agent_id: string | null;
  // Every account waits for TCU (null before onboarding).
  approval: "pending" | "approved" | "rejected" | null;
  review_note: string | null;
  onboarded: boolean;
};

// GET /api/v1/admin/users (TCU's approvals list).
export type ReviewUser = {
  id: string;
  role: NonNullable<MeProfile["role"]>;
  display_name: string | null;
  email: string | null;
  verification_level: FleetDriver["verification_level"];
  approval: "pending" | "approved" | "rejected";
  review_note: string | null;
  reviewed_at: string | null;
  created_at: string;
};

// GET /api/v1/risk/hexes (src/server/risk/hexes.ts).
export type RiskHex = {
  h3_index: string;
  zone_id: number | null;
  overall: number | null;
  hazards: { landslide: number; rockfall: number; flash_flood: number; snow_ice: number };
  level: "low" | "medium" | "high";
  top_hazard: string | null;
  confidence: string | null;
  reason: string;
  reason_code: string | null;
  reason_params: Record<string, unknown> | null;
  slope_deg: number | null;
  boundary: [number, number][];
};

// GET /api/v1/incidents: a verified past closure (data/incidents.csv).
export type PastClosure = {
  id: number;
  date: string; // YYYY-MM-DD
  end_date: string | null;
  zone_id: number | null;
  place: string;
  lat: number | null;
  lng: number | null;
  hazard_type: string;
  hours_closed: number | null;
  vehicles_stranded: number | null;
  source_url: string;
  source_publisher: string;
  confidence: string | null;
};

// GET /api/v1/risk/replays: a real past storm (jobs/replay.py), scored on
// the weather that actually happened. Never today's conditions.
export type ReplaySummary = {
  id: string;
  date: string; // incident date, YYYY-MM-DD
  scored_at: string; // 12:00 IST on that date
  zone_id: number;
  place: string;
  hazard: string;
  source_publisher: string;
  source_url: string;
};

// GET /api/v1/risk/replays/{id}?horizon=
export type Replay = ReplaySummary & { rows: RiskRow[]; hexes: RiskHex[] };
