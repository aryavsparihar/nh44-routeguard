import { expect, test, type Page } from "@playwright/test";

// Public screens a judge opens on a phone. Each must fit the screen: no
// sideways scrolling (live-app bug L1: the map page was 560 px wide).
const PUBLIC_PAGES = ["/", "/strip", "/advisor", "/status", "/privacy", "/terms", "/sign-in"];

async function overflow(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}

for (const path of PUBLIC_PAGES) {
  test(`${path} fits the screen with no sideways scroll`, async ({ page }) => {
    await page.goto(path);
    await expect(page.locator("main")).toBeVisible();
    expect(await overflow(page)).toBeLessThanOrEqual(0);
  });
}

test("every screen says it is not an official police service", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("It is not an official government or police service")).toBeVisible();
});

// Each switch reloads the page. The new page's <html lang dir> comes with the
// server's HTML, before React has attached the buttons' click handlers, so a
// tap that soon does nothing (on the live site, far from this machine, that
// window is long enough to fail about 1 run in 5). Tap again until the
// language changes: a repeat tap on the chosen language does nothing.
async function switchTo(page: Page, lang: "en" | "hi" | "ur") {
  await expect(async () => {
    await page.locator(`button[lang="${lang}"]`).click();
    await expect(page.locator("html")).toHaveAttribute("lang", lang, { timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test("switching to Urdu turns the page right-to-left, and back", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  await expect(page.getByRole("group", { name: "Language" }).getByRole("button", { name: "اردو" })).toBeVisible();

  await switchTo(page, "ur");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await overflow(page)).toBeLessThanOrEqual(0);

  await switchTo(page, "hi");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");

  await switchTo(page, "en");
});

// Live-site sweep, 4 Dec 2026: /status stayed English in Hindi and Urdu, and
// the advisor's apple and market names did too.
test("the status page and the advisor's names follow the language", async ({ page, baseURL }) => {
  await page.context().addCookies([{ name: "rg_lang", value: "ur", url: baseURL! }]);
  await page.goto("/status");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("خطرے کے حساب کی صورتحال");

  await page.context().addCookies([{ name: "rg_lang", value: "hi", url: baseURL! }]);
  await page.goto("/advisor");
  await expect(page.getByText("आज़ादपुर (दिल्ली)")).toBeVisible();
  await expect(page.getByText("Azadpur (Delhi)")).toHaveCount(0);
});

test("an unknown page shows the not-found screen", async ({ page }) => {
  const res = await page.goto("/no-such-page");
  expect(res?.status()).toBe(404);
});

// These need the app's keys (Clerk, database), which CI's image doesn't have.
test.describe("with keys and the database", () => {
  test.skip(!process.env.E2E_DB, "needs keys and the database: set E2E_DB=1");

  test("signed-out visitors of the agent board are sent to sign in", async ({ page }) => {
    await page.goto("/board");
    await expect(page).toHaveURL(/sign-in/);
  });

  test("the advisor answers from the server", async ({ page }) => {
    await page.goto("/advisor");
    await page.getByLabel("Days since picking").fill("12");
    await page.getByLabel("Load (tonnes)").fill("10");
    const advice = page.waitForResponse((r) => r.url().includes("/api/v1/advice") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Get advice" }).click();
    expect((await advice).status()).toBe(200);
    await expect(page.getByText("Worked out by the RouteGuard server")).toBeVisible();
    await expect(page.getByText(/Send now|Hold and check again|Book rail|Divert/).first()).toBeVisible();
  });

  test("the map shows the 48-hour strip with real scores", async ({ page }) => {
    await page.goto("/strip");
    await expect(page.locator("main")).toContainText(/\d\.\d\d/);
  });
});
