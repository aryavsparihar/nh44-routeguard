// What a road report card says and offers, signed in and signed out.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import messages from "@/messages/en.json";
import type { PublicReport } from "@/src/shared/api-types";
import { RoadReports } from "./FeedLists";

const session = vi.hoisted(() => ({ signedIn: null as boolean | null }));
vi.mock("@/src/ui/auth/useSignedIn", () => ({ useSignedIn: () => session.signedIn }));

const base: PublicReport = {
  id: "8c2d4e6f-1a3b-4c5d-8e7f-9a0b1c2d3e4f",
  source: "driver",
  hazard_type: "other",
  lat: 33.242,
  lng: 75.238,
  zone_id: 1,
  note: "Road khrb haii aghe",
  status: "unconfirmed",
  confirmations: 0,
  created_at: "2026-11-25T08:00:00.000Z",
  expires_at: "2026-11-25T14:00:00.000Z",
  has_photo: false,
  is_demo: false,
};

function render(report: PublicReport) {
  return renderToStaticMarkup(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Kolkata">
      <RoadReports reports={[report]} />
    </NextIntlClientProvider>,
  );
}

describe("road report card", () => {
  beforeEach(() => {
    session.signedIn = true;
  });

  it("says who confirmed a report that was confirmed when posted", () => {
    const html = render({ ...base, status: "confirmed", confirmations: 0 });
    expect(html).toContain("Confirmed: posted by a verified driver");
    expect(html).not.toContain("No confirmations");
  });

  it("keeps the count for a report others confirmed", () => {
    const html = render({ ...base, status: "confirmed", confirmations: 2 });
    expect(html).toContain("Confirmed · Driver · 2 confirmations");
  });

  it("signed out: a sign-in link instead of the confirm and flag buttons", () => {
    session.signedIn = false;
    const html = render(base);
    expect(html).toContain("Sign in to confirm or flag reports.");
    expect(html).toContain('href="/sign-in?redirect_url=%2F"');
    expect(html).not.toContain("I see it too");
  });

  it("signed in: the confirm and flag buttons", () => {
    const html = render(base);
    expect(html).toContain("I see it too");
    expect(html).not.toContain("Sign in to confirm");
  });
});
