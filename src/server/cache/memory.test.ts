import { afterEach, describe, expect, it, vi } from "vitest";
import { cachedFor, clearMemoryCache, MAX_ENTRIES } from "./memory";

afterEach(() => clearMemoryCache());

describe("cachedFor", () => {
  it("reads once and answers from memory until the time is up", async () => {
    const make = vi.fn().mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    expect(await cachedFor("k", 1000, make, 0)).toBe("first");
    expect(await cachedFor("k", 1000, make, 999)).toBe("first");
    expect(make).toHaveBeenCalledTimes(1);
    expect(await cachedFor("k", 1000, make, 1000)).toBe("second");
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("keeps different keys apart", async () => {
    expect(await cachedFor("a", 1000, async () => 1, 0)).toBe(1);
    expect(await cachedFor("b", 1000, async () => 2, 0)).toBe(2);
  });

  it("makes visitors who arrive during the first read wait for it", async () => {
    let finish: (v: string) => void = () => {};
    const make = vi.fn(() => new Promise<string>((resolve) => (finish = resolve)));
    const one = cachedFor("k", 1000, make, 0);
    const two = cachedFor("k", 1000, make, 1);
    finish("rows");
    expect(await Promise.all([one, two])).toEqual(["rows", "rows"]);
    expect(make).toHaveBeenCalledTimes(1);
  });

  it("never keeps a failed read", async () => {
    const make = vi.fn().mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce("rows");
    await expect(cachedFor("k", 1000, make, 0)).rejects.toThrow("down");
    expect(await cachedFor("k", 1000, make, 1)).toBe("rows");
    expect(make).toHaveBeenCalledTimes(2);
  });

  it("starts again from empty when full", async () => {
    for (let i = 0; i < MAX_ENTRIES; i++) await cachedFor(`k${i}`, 1000, async () => i, 0);
    const make = vi.fn(async () => "again");
    await cachedFor("new", 1000, async () => "new", 0); // full: everything is dropped first
    expect(await cachedFor("k0", 1000, make, 1)).toBe("again");
    expect(make).toHaveBeenCalledTimes(1);
  });
});
