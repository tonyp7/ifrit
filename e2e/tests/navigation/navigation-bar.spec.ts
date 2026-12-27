import { expect, test } from "../../fixtures";

const SCREENS = ["Timesheet", "Reporting", "Projects", "Invoices", "Configuration"];

test(
  "bar items by role, current item and unknown address",
  { tag: ["@smoke", "@phone"] },
  async ({ page, newAccount, isMobile }) => {
    const everyRole = await newAccount(["administrator", "manager", "billing", "consultant"]);
    const consultant = await newAccount(["consultant"]);

    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const profile = page.getByRole("button", { name: "Profile" });

    async function signIn({ email, password }: { email: string; password: string }) {
      await page.getByLabel("Email").fill(email);
      await page.getByLabel("Password").fill(password);
      await page.getByRole("button", { name: "Sign in" }).click();
    }

    // Holds the bar to exactly these links, in this order, followed by the profile button.
    async function expectBar(links: string[]) {
      await expect(navigation).toMatchAriaSnapshot(
        [
          "- navigation:",
          "  - /children: equal",
          ...links.map((name) => `  - link "${name}"`),
          '  - button "Profile"',
        ].join("\n"),
      );
    }

    async function expectOnlyCurrent(current: string) {
      await expect(navigation.getByRole("link", { name: current })).toHaveAttribute(
        "aria-current",
        "page",
      );
      for (const name of SCREENS.filter((screen) => screen !== current)) {
        await expect(navigation.getByRole("link", { name })).not.toHaveAttribute(
          "aria-current",
          "page",
        );
      }
    }

    // 1. Sign in with the all-roles account.
    await page.goto("/login");
    await signIn(everyRole);
    await expectBar(SCREENS);
    await expectOnlyCurrent("Timesheet");

    // 2. Open "Reporting", "Projects" and "Invoices" in turn.
    for (const name of ["Reporting", "Projects", "Invoices"]) {
      await navigation.getByRole("link", { name }).click();
      await expect(page).toHaveURL(`/${name.toLowerCase()}`);
      await expectOnlyCurrent(name);
    }

    // 3. Open "Configuration".
    await navigation.getByRole("link", { name: "Configuration" }).click();
    await expect(page).toHaveURL("/configuration/general");
    await expectOnlyCurrent("Configuration");
    await expect(
      page.getByRole("navigation", { name: "Configuration" }).getByRole("link"),
    ).toHaveText(["General", "Companies", "Users", "Invoices"]);
    await expect(page.getByRole("link", { name: "General" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    // 4. Open the "Users" tab.
    await page.getByRole("link", { name: "Users" }).click();
    await expect(page).toHaveURL("/configuration/users");
    await expectOnlyCurrent("Configuration");

    // 5. Open an unknown address.
    await page.goto("/no-such-page");
    await expect(page).toHaveURL("/");

    // 6. Open the profile menu.
    await profile.click();
    const menu = page.getByRole("menu", { name: "Profile" });
    await expect(menu.getByText("Appearance")).toBeVisible();
    for (const name of ["Dark Mode", "Languages", "Sign Out"]) {
      await expect(menu.getByRole("menuitem", { name })).toBeVisible();
    }

    // 7. Sign out, then sign in as the consultant.
    await menu.getByRole("menuitem", { name: "Sign Out" }).click();
    await expect(page).toHaveURL("/login");
    await signIn(consultant);
    await expectBar(["Timesheet"]);

    // 8. The bar stands at the left on a desktop and lies at the bottom on a phone.
    const box = (await navigation.boundingBox())!;
    const viewport = page.viewportSize()!;
    // The two layouts place the bar differently, so each size has its own expectation.
    /* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect */
    if (isMobile) {
      expect(box.width).toBeGreaterThan(box.height);
      expect(box.y + box.height).toBeCloseTo(viewport.height, 0);
    } else {
      expect(box.x).toBe(0);
      expect(box.height).toBeGreaterThan(box.width);
    }
    /* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */
  },
);
