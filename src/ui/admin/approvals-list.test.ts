import { describe, expect, it } from "vitest";
import type { ReviewUser } from "@/src/shared/api-types";
import { shownCards, type Decided } from "./approvals-list";

const user = (id: string) => ({ id }) as ReviewUser;
const decided = (...list: [string, number, string][]) =>
  new Map<string, Decided>(list.map(([id, index, text]) => [id, { user: user(id), index, text }]));
const ids = (cards: ReturnType<typeof shownCards>) => cards.map((c) => `${c.user.id}${c.done ? `:${c.done}` : ""}`);

describe("shownCards", () => {
  it("shows the server's list as it is when nothing was decided", () => {
    expect(ids(shownCards([user("a"), user("b")], new Map()))).toEqual(["a", "b"]);
  });

  it("marks a decided card that the reload hasn't dropped yet", () => {
    expect(ids(shownCards([user("a"), user("b")], decided(["b", 1, "Approved."])))).toEqual(["a", "b:Approved."]);
  });

  it("keeps a decided card the reload dropped, at the place it was", () => {
    expect(ids(shownCards([user("a"), user("c")], decided(["b", 1, "Approved."])))).toEqual(["a", "b:Approved.", "c"]);
    expect(ids(shownCards([], decided(["b", 1, "Approved."], ["a", 0, "Rejected."])))).toEqual([
      "a:Rejected.",
      "b:Approved.",
    ]);
  });
});
