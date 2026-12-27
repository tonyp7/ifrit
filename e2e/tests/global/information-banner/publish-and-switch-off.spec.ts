import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../../../fixtures";
import { forwardedHeaders, randomClientAddress } from "../../../fixtures/client";
import { uniqueSuffix } from "../../../fixtures/data";

test.use({ role: "administrator" });

const SETTINGS = "/api/settings/information-banner";

/** The banner of the whole instance as it was before the test. */
let recorded: Record<string, unknown> | undefined;

test.afterEach(async ({ adminApi }) => {
  // Nothing was recorded if the test failed before it could change anything.
  if (recorded) {
    const restored = await adminApi.patch(SETTINGS, { data: recorded });
    expect(restored.status(), await restored.text()).toBe(200);
    recorded = undefined;
  }
});

async function expectAbove(upper: Locator, lower: Locator) {
  await expect(upper).toBeVisible();
  await expect(lower).toBeVisible();
  const top = await upper.boundingBox();
  const bottom = await lower.boundingBox();
  expect(top!.y).toBeLessThan(bottom!.y);
}

/** Flips a switch and waits for the save: the card is disabled while it runs. */
async function flip(page: Page, toggle: Locator) {
  const saved = page.waitForResponse(
    (response) => response.url().endsWith(SETTINGS) && response.request().method() === "PATCH",
  );
  await toggle.click();
  expect((await saved).status()).toBe(200);
  await expect(toggle).toBeEnabled();
}

test(
  "the information banner is published on the login page and in the app, then switched off",
  { tag: ["@smoke"] },
  async ({ page, browser, adminApi }) => {
    const current = await adminApi.get(SETTINGS);
    expect(current.status()).toBe(200);
    recorded = (await current.json()) as Record<string, unknown>;
    const off = await adminApi.patch(SETTINGS, {
      data: { show_on_login: false, show_site_wide: false },
    });
    expect(off.status(), await off.text()).toBe(200);

    const message = `E2E banner ${uniqueSuffix()}`;
    const onLogin = page.getByRole("switch", {
      name: "Display information banner on login page",
    });
    const siteWide = page.getByRole("switch", {
      name: "Display information banner site wide on page top",
    });
    const field = page.getByRole("textbox", { name: "Message" });
    const save = page.getByRole("button", { name: "Save changes" });
    const banners = page.getByRole("main").getByRole("status").filter({ hasText: message });
    const notShown = page.getByText("Not shown anywhere yet.");
    const settingsSaved = page.getByText("Information banner settings saved").first();

    // 1. Open the general configuration.
    await page.goto("/configuration/general");
    await expect(onLogin).not.toBeChecked();
    await expect(siteWide).not.toBeChecked();

    // 2. Write the banner.
    await field.fill(message);
    await page.getByRole("radio", { name: "Warning" }).check();
    await page.getByRole("radio", { name: "Yellow" }).check();
    await expect(banners).toHaveCount(1);
    await expect(banners).toBeVisible();
    await expect(notShown).toBeVisible();
    await expect(page.getByText("You have unsaved changes.")).toBeVisible();
    await expect(save).toBeEnabled();

    // 3. Save it.
    await save.click();
    await expect(page.getByText("Information banner saved")).toBeVisible();
    await expect(save).toBeDisabled();
    await expect(field).toHaveValue(message);

    // 4. Show it on the login page and across the application.
    await flip(page, onLogin);
    await expect(onLogin).toBeChecked();
    await expect(settingsSaved).toBeVisible();
    await flip(page, siteWide);
    await expect(siteWide).toBeChecked();
    await expect(settingsSaved).toBeVisible();
    await expect(banners).toHaveCount(2);
    await expect(notShown).toHaveCount(0);

    // 5. The strip is above the timesheet.
    await page.getByRole("link", { name: "Timesheet" }).click();
    await expect(page.getByRole("radio", { name: "Month" })).toBeVisible();
    await expectAbove(banners, page.getByRole("radio", { name: "Week" }));
    await expectAbove(banners, page.getByRole("radio", { name: "Month" }));

    // 6. Someone who is not signed in sees it on the login page.
    // The signed-in session is shared with other tests, so it is not signed out.
    const visitorContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
    });
    const visitor = await visitorContext.newPage();
    const visitorBanner = visitor.getByRole("status").filter({ hasText: message });
    const signIn = visitor.getByRole("button", { name: "Sign in", exact: true });
    await visitor.goto("/login");
    await expectAbove(visitorBanner, visitor.getByRole("textbox", { name: "Email" }));
    await expect(signIn).toBeVisible();

    // 7. Switch both off again.
    await page.goto("/configuration/general");
    await expect(onLogin).toBeChecked();
    await flip(page, onLogin);
    await flip(page, siteWide);
    await expect(onLogin).not.toBeChecked();
    await expect(siteWide).not.toBeChecked();
    await expect(banners).toHaveCount(1);
    await expect(field).toHaveValue(message);
    await expect(notShown).toBeVisible();

    // 8. It is gone from the login page.
    const reloaded = visitor.waitForResponse(
      (response) =>
        response.url().endsWith("/api/information-banner") &&
        response.request().method() === "GET",
    );
    await visitor.reload();
    expect(await (await reloaded).json()).toEqual({ login: null, site_wide: null });
    await expect(signIn).toBeVisible();
    await expect(visitorBanner).toHaveCount(0);

    await visitorContext.close();
  },
);
