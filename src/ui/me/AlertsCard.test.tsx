import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import { AlertsCard } from "./AlertsCard";

// The zone list as if /api/v1/zones answered, and a browser that can do push.
vi.mock("@/src/ui/api", () => ({
  useApi: () => [{ state: "ready", value: { data: [{ id: 1, name: "Jammu-Udhampur" }, { id: 6, name: "Qazigund-Srinagar" }] } }],
  getJson: vi.fn(),
}));
vi.mock("./push", () => ({
  pushSupported: () => true,
  currentSubscription: async () => ({ reg: null, sub: null }),
  keyBytes: () => new Uint8Array(),
}));

function render(hasBoard: boolean) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={en} timeZone="Asia/Kolkata">
      <AlertsCard publicKey="BPublicKey" hasBoard={hasBoard} />
    </NextIntlClientProvider>,
  );
}

describe("AlertsCard", () => {
  it("offers the zones on your trucks' routes when you have a board", () => {
    const html = render(true);
    expect(html).toContain("Pick the zones on my trucks&#x27; routes");
    expect(html).toContain("Zone 6: Qazigund-Srinagar");
  });

  it("doesn't offer it to someone without a board", () => {
    const html = render(false);
    expect(html).not.toContain("my trucks");
    expect(html).toContain("Zone 1: Jammu-Udhampur");
  });
});
