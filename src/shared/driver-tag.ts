// A short tag shown next to a driver's name, so an agent can tell two
// drivers with the same name apart (and a driver can read theirs out on the
// phone). It is worked out from the account id, the same on the server and
// the phone, and is not a secret: the agent already has the id.
//
// 4 characters from the same 32 the invite codes use (no I, O, 0 or 1), so
// it reads cleanly. FNV-1a over the id; two drivers in one fleet sharing a
// tag is possible but unlikely (about 1 in a million per pair), and the
// name plus the tag is only a hint, never an identity check.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function driverTag(userId: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < userId.length; i++) {
    h ^= userId.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  let out = "";
  for (let i = 0; i < 4; i++) {
    out += ALPHABET[h & 31];
    h >>>= 5;
  }
  return out;
}
