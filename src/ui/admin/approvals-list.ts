// The cards on TCU's approvals list (src/ui/admin/ApprovalsAdmin.tsx).
// After TCU approves or rejects someone, the list reloads and that person
// leaves the "pending" list, which would take the card, and its "Approved."
// line, off the screen at once. So each card TCU just decided is kept, at the
// place it was, with its outcome and no buttons, until TCU switches tabs or
// leaves the page.
import type { ReviewUser } from "@/src/shared/api-types";

export type Decided = { user: ReviewUser; index: number; text: string };
export type Card = { user: ReviewUser; done: string | null };

export function shownCards(rows: readonly ReviewUser[], decided: ReadonlyMap<string, Decided>): Card[] {
  const out: Card[] = rows.map((user) => ({ user, done: decided.get(user.id)?.text ?? null }));
  const listed = new Set(rows.map((u) => u.id));
  const gone = [...decided.values()].filter((d) => !listed.has(d.user.id)).sort((a, b) => a.index - b.index);
  for (const d of gone) out.splice(Math.min(d.index, out.length), 0, { user: d.user, done: d.text });
  return out;
}
