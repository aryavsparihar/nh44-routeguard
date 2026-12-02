import { describe, expect, it } from "vitest";
import { driverTag } from "./driver-tag";

describe("driverTag", () => {
  it("is 4 characters a person can read out (no I, O, 0, 1)", () => {
    for (const id of ["user_driver1", "user_2abcDEF", "user_x"]) {
      expect(driverTag(id)).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
    }
  });

  it("is the same every time for one account and differs between accounts", () => {
    expect(driverTag("user_driver1")).toBe(driverTag("user_driver1"));
    const tags = new Set(Array.from({ length: 200 }, (_, i) => driverTag(`user_driver${i}`)));
    expect(tags.size).toBeGreaterThan(195);
  });
});
