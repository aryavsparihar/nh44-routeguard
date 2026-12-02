// An agent's fleet: invite codes, email requests, joining, vouching,
// removing and leaving (D4, section 11).
import { z } from "zod";

// 8 characters from the 32 that can't be confused (no I, O, 0, 1). Typed
// codes are trimmed, uppercased and may contain a space or dash.
export const inviteCode = z
  .string()
  .max(20)
  .transform((c) => c.replace(/[\s-]/g, "").toUpperCase())
  .refine((c) => /^[A-HJ-NP-Z2-9]{8}$/.test(c), "Not an invite code. It has 8 letters and digits.");

export const acceptInviteBody = z.object({ code: inviteCode }).strict();
export const createInviteBody = z.object({ days: z.number().int().min(1).max(30).default(7) }).strict();

// Invite a driver by the email they sign in with.
export const fleetRequestBody = z
  .object({ email: z.string().trim().toLowerCase().max(254).pipe(z.email("Not an email address.")) })
  .strict();

// A driver answers an agent's request.
export const answerRequestBody = z.object({ accept: z.boolean() }).strict();

export const uuidParam = z.uuid();

// What the agent's list shows for an email: the first letter of the name
// part and the whole domain ("r•••@gmail.com"). The agent typed it, so this
// tells them nothing new, and the full address is never stored.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const hint = `${local.slice(0, 1)}•••@${domain}`;
  return hint.length <= 80 ? hint : `${hint.slice(0, 79)}…`;
}
