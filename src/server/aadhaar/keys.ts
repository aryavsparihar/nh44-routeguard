import "server-only";
import certs from "@/config/uidai/certs.json";
import { aadhaarTestCertAllowed } from "@/src/server/flags";
import { pinnedKeys, type CertEntry, type PinnedKey } from "./secure-qr";

// Loaded once per server instance; fingerprints are checked on first use.
let cached: { allowTest: boolean; keys: PinnedKey[] } | null = null;

export function aadhaarKeys(): PinnedKey[] {
  const allowTest = aadhaarTestCertAllowed();
  if (!cached || cached.allowTest !== allowTest) {
    cached = { allowTest, keys: pinnedKeys(certs.certificates as CertEntry[], allowTest) };
  }
  return cached.keys;
}

// AADHAAR_FINGERPRINT_KEY: the server secret for card fingerprints (one card,
// one account; secure-qr.ts cardFingerprint). At least 32 random bytes,
// base64. Make one with: openssl rand -base64 32
// Changing it later makes every held card look new, so set it once.
export function aadhaarFingerprintKey(): Buffer | null {
  const raw = process.env.AADHAAR_FINGERPRINT_KEY?.trim();
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  return key.length >= 32 ? key : null;
}
