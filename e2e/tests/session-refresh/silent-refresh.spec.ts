import { expect, test } from "../../fixtures";

type MarkedWindow = Window & { marker?: boolean };

test(
  "silent refresh, then return to sign-in without a reload",
  { tag: ["@smoke"] },
  async ({ page, context, newAccount }) => {
    // Its own account: the test ends by throwing its session away.
    const administrator = await newAccount(["administrator"]);

    // 1. Sign in, then open the companies.
    await page.goto("/login");
    await page.getByLabel("Email").fill(administrator.email);
    await page.getByLabel("Password").fill(administrator.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.getByRole("link", { name: "Configuration" }).click();
    await page.getByRole("link", { name: "Companies" }).click();
    await expect(page).toHaveURL("/configuration/companies");
    await expect(page.getByRole("table")).toBeVisible();

    // The refresh cookie is only sent under /api/auth, so it is only listed for such an address.
    const authUrl = new URL("/api/auth", page.url()).href;
    const cookieNames = async () =>
      (await context.cookies(authUrl)).map((cookie) => cookie.name);

    // 2. Set a marker that a full page reload would lose.
    await page.evaluate(() => {
      (window as MarkedWindow).marker = true;
    });
    const marker = () => page.evaluate(() => (window as MarkedWindow).marker);
    expect(await marker()).toBe(true);

    // 3. Remove only the access cookie, as if it had expired.
    await context.clearCookies({ name: "access_token" });
    expect(await cookieNames()).not.toContain("access_token");
    expect(await cookieNames()).toContain("refresh_token");

    // 4. Open the users and search for the account.
    const refresh = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/auth/refresh" &&
        response.request().method() === "POST",
    );
    await page.getByRole("link", { name: "Users" }).click();
    await page
      .getByRole("textbox", { name: "Search by name or login identity…" })
      .fill(administrator.email);
    expect((await refresh).status()).toBe(200);
    await expect(page.getByText("1 user", { exact: true })).toBeVisible();
    await expect(page.getByRole("row").filter({ hasText: administrator.email })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.getByText("Sign in to Ifrit")).toHaveCount(0);
    await expect(page).toHaveURL("/configuration/users");
    expect(await cookieNames()).toContain("access_token");

    // 5. Remove all cookies, then move on to another screen.
    await context.clearCookies();
    await page.getByRole("link", { name: "Companies" }).click();
    await expect(page).toHaveURL("/login");
    await expect(page.getByText("Sign in to Ifrit")).toBeVisible();
    expect(await marker()).toBe(true);
  },
);
