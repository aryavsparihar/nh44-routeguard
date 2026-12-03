// Apple varieties and markets are shown in the page's language, on the
// advisor and the shipment board, not as the English names in
// config/advice-assumptions.json.
import { renderToStaticMarkup } from "react-dom/server";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it, vi } from "vitest";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import ur from "@/messages/ur.json";
import { DESTINATIONS, VARIETIES } from "@/src/shared/priority";
import { AdvisorScreen } from "./AdvisorScreen";

vi.mock("@/src/ui/auth/useSignedIn", () => ({ useSignedIn: () => null }));

const MESSAGES = { en, hi, ur } as const;

describe("variety and market names", () => {
  it.each(Object.keys(MESSAGES) as (keyof typeof MESSAGES)[])("%s has a name for every variety and market in the config", (locale) => {
    const advice = MESSAGES[locale].advice as unknown as {
      varieties: Record<string, string>;
      destinations: Record<string, string>;
    };
    for (const v of VARIETIES) expect(advice.varieties[v], v).toBeTruthy();
    for (const d of DESTINATIONS) expect(advice.destinations[d], d).toBeTruthy();
  });

  it("Hindi and Urdu names are translated, not copied from English", () => {
    for (const locale of ["hi", "ur"] as const) {
      const advice = MESSAGES[locale].advice;
      for (const d of DESTINATIONS) expect(advice.destinations[d]).not.toBe(en.advice.destinations[d]);
      for (const v of VARIETIES) expect(advice.varieties[v]).not.toBe(en.advice.varieties[v]);
    }
  });

  it("the advisor form shows them in Hindi", () => {
    const html = renderToStaticMarkup(
      <NextIntlClientProvider locale="hi" messages={hi} timeZone="Asia/Kolkata">
        <AdvisorScreen />
      </NextIntlClientProvider>,
    );
    expect(html).toContain(hi.advice.destinations.azadpur);
    expect(html).toContain(hi.advice.varieties.kullu_delicious);
    expect(html).not.toContain("Azadpur (Delhi)");
  });
});
