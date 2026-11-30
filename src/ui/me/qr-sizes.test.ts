import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { MAX_PICTURE_SIZE, PICTURE_SIZES, pictureSizes, scaledTo } from "./qr-sizes";

describe("pictureSizes", () => {
  it("tries the picture's own size first, then the fixed list, without repeats", () => {
    expect(pictureSizes(1080)).toEqual([1080, ...PICTURE_SIZES]);
    expect(pictureSizes(2000)).toEqual([2000, 1400, 2400, 1600, 3000, 1000]);
  });

  it("skips the own size when it is too big for a canvas", () => {
    expect(pictureSizes(4000)).toEqual(PICTURE_SIZES);
    expect(Math.max(...pictureSizes(4000))).toBe(MAX_PICTURE_SIZE);
  });

  it("enlarges small pictures too", () => {
    expect(Math.max(...pictureSizes(600))).toBeGreaterThan(600);
  });
});

describe("scaledTo", () => {
  it("keeps the shape and puts the longest side at the size", () => {
    expect(scaledTo(4000, 3000, 2000)).toEqual({ width: 2000, height: 1500 });
    expect(scaledTo(1080, 2400, 1400)).toEqual({ width: 630, height: 1400 });
  });
});

describe("scripts/aadhaar/qr-kind.mjs", () => {
  it("tries the same sizes as /me", () => {
    const script = readFileSync("scripts/aadhaar/qr-kind.mjs", "utf8");
    expect(script).toContain(`const PICTURE_SIZES = [${PICTURE_SIZES.join(", ")}];`);
    expect(script).toContain(`const MAX_PICTURE_SIZE = ${MAX_PICTURE_SIZE};`);
  });
});
