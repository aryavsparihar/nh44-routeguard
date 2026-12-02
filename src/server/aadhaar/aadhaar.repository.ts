import "server-only";
import { sql } from "drizzle-orm";
import type { Db } from "@/src/server/db";
import { DbError } from "@/src/server/http/db-errors";
import { ConflictError, ForbiddenError } from "@/src/server/http/errors";

// Stores the result of one check through private.record_aadhaar_check():
// verdict, last 4 digits, consent and certificate versions, and the card's
// keyed fingerprint (20261203010000_aadhaar_one_card.sql). Nothing else.
// outcome "card_in_use": another account holds this card; nothing changed.
export async function recordAadhaarCheck(
  db: Db,
  r: {
    verdict: string;
    last4: string | null;
    consentVersion: string;
    certVersion: string | null;
    requestId: string;
    fingerprint: string | null;
  },
): Promise<{ verification_level: string; outcome: "recorded" | "card_in_use" }> {
  try {
    const rows = await db.rls((tx) =>
      tx.execute<{ verification_level: string; outcome: "recorded" | "card_in_use" }>(
        sql`select * from private.record_aadhaar_check(${r.verdict}::text, ${r.last4}::text, ${r.consentVersion}::text, ${r.certVersion}::text, ${r.requestId}::text, ${r.fingerprint}::text)`,
      ),
    );
    return rows[0];
  } catch (err) {
    if (err instanceof DbError && err.code === "42501") throw new ForbiddenError("Only drivers and agents use this check.");
    if (err instanceof DbError && err.code === "P0002") {
      throw new ConflictError("Your account has no RouteGuard profile yet. Finish onboarding first.");
    }
    throw err;
  }
}
