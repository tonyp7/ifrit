import type { Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { forwardedHeaders, randomClientAddress } from "../../fixtures/client";

type MarkedWindow = Window & { marker?: boolean };

// The language and the theme show only on the root element, which no role or text locator reaches.
async function expectLanguage(page: Page, language: string) {
  await expect.poll(() => page.evaluate(() => document.documentElement.lang)).toBe(language);
}

async function expectTheme(page: Page, theme: "dark" | "light") {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.classList.contains("dark")))
    .toBe(theme === "dark");
}

test.use({ locale: "en-US", colorScheme: "light" });

test(
  "theme follows the user and language stays in the browser",
  { tag: ["@smoke", "@phone"] },
  async ({ page, browser, newAccount }) => {
    // Its own account: the theme is saved on the user.
    const consultant = await newAccount(["consultant"]);

    async function signInWithEnglishLabels(target: Page) {
      await target.goto("/");
      await target.getByRole("textbox", { name: "Email" }).fill(consultant.email);
      await target.getByRole("textbox", { name: "Password" }).fill(consultant.password);
      await target.getByRole("button", { name: "Sign in" }).click();
    }

    // 1. Sign in.
    await signInWithEnglishLabels(page);
    await expect(page.getByRole("radio", { name: "Month" })).toBeVisible();
    await expectLanguage(page, "en");
    await expectTheme(page, "light");

    // 2. Open the theme menu.
    await page.getByRole("button", { name: "Profile" }).click();
    await page.getByRole("menuitem", { name: "Dark Mode" }).click();
    const themes = page.getByRole("menu", { name: "Dark Mode" });
    await expect(themes.getByRole("menuitemradio")).toHaveText(["Light", "Dark", "System"]);
    await expect(themes.getByRole("menuitemradio", { name: "System" })).toBeChecked();

    // 3. Choose the dark theme.
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/users/me/theme-preference" &&
        response.request().method() === "PATCH",
    );
    await themes.getByRole("menuitemradio", { name: "Dark" }).click();
    expect((await saved).status()).toBe(200);
    await expectTheme(page, "dark");

    // 4. Open the language menu.
    await page.getByRole("button", { name: "Profile" }).click();
    await page.getByRole("menuitem", { name: "Languages" }).click();
    const languages = page.getByRole("menu", { name: "Languages" });
    await expect(languages.getByRole("menuitemradio")).toHaveText([
      "English",
      "Français",
      "简体中文",
    ]);
    await expect(languages.getByRole("menuitemradio", { name: "English" })).toBeChecked();

    // 5. Choose French; a marker that a page reload would lose shows the change is made in place.
    await page.evaluate(() => {
      (window as MarkedWindow).marker = true;
    });
    await languages.getByRole("menuitemradio", { name: "Français" }).click();
    await expect(page.getByRole("link", { name: "CRA" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Profil", exact: true })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Semaine" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Mois" })).toBeVisible();
    await expectLanguage(page, "fr");
    expect(await page.evaluate(() => (window as MarkedWindow).marker)).toBe(true);
    await expectTheme(page, "dark");

    // 6. Sign out.
    await page.getByRole("button", { name: "Profil", exact: true }).click();
    await page.getByRole("menuitem", { name: "Se déconnecter" }).click();
    await expect(page).toHaveURL("/login");
    const signIn = page.getByRole("button", { name: "Se connecter" });
    const email = page.getByRole("textbox", { name: "Adresse e-mail" });
    const password = page.getByRole("textbox", { name: "Mot de passe" });
    await expect(signIn).toBeVisible();
    await expect(email).toBeVisible();
    await expect(password).toBeVisible();
    await expectLanguage(page, "fr");
    await expectTheme(page, "light");

    // 7. Sign in again in the same browser.
    await email.fill(consultant.email);
    await password.fill(consultant.password);
    await signIn.click();
    await expect(page.getByRole("radio", { name: "Semaine" })).toBeVisible();
    await expectLanguage(page, "fr");
    await expectTheme(page, "dark");

    // 8. Sign in from another browser.
    const otherContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
      locale: "en-US",
      colorScheme: "light",
    });
    const other = await otherContext.newPage();
    await signInWithEnglishLabels(other);
    await expect(other.getByRole("radio", { name: "Month" })).toBeVisible();
    await expectTheme(other, "dark");
    await expectLanguage(other, "en");
    await otherContext.close();
  },
);
