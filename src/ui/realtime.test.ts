import { describe, expect, it } from "vitest";
import { openRealtime, realtimeUrl } from "./realtime";

describe("realtimeUrl", () => {
  it("turns the Supabase https address into a wss socket address", () => {
    expect(realtimeUrl("https://abc.supabase.co")).toBe("wss://abc.supabase.co/realtime/v1");
    expect(realtimeUrl("https://abc.supabase.co/")).toBe("wss://abc.supabase.co/realtime/v1");
  });

  it("uses ws for a local http Supabase", () => {
    expect(realtimeUrl("http://127.0.0.1:54321")).toBe("ws://127.0.0.1:54321/realtime/v1");
  });
});

describe("openRealtime", () => {
  it("gives null instead of throwing for an address it can't use", () => {
    expect(openRealtime("not a url", { params: { apikey: "k" } })).toBeNull();
  });
});
