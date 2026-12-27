import type { Role } from "../../fixtures/accounts";
import { expect, test } from "../../fixtures";

const SCREENS: Record<string, string> = {
  "/": "Timesheet",
  "/reporting": "Reporting",
  "/projects": "Projects",
  "/invoices": "Invoices",
  "/configuration": "Configuration",
};

const ROLES: { role: Role; allowed: string[] }[] = [
  { role: "consultant", allowed: ["/"] },
  { role: "manager", allowed: ["/", "/reporting", "/projects"] },
  { role: "billing", allowed: ["/", "/invoices"] },
  { role: "administrator", allowed: ["/", "/configuration"] },
];

test(
  "sign in, reach only the screens of the role, sign out",
  { tag: ["@smoke", "@phone"] },
  async ({ page, newAccount }) => {
    // Four accounts, each signing in and out in turn, is long for one test.
    test.slow();

    const email = page.getByLabel("Email");
    const password = page.getByLabel("Password");
    const signIn = page.getByRole("button", { name: "Sign in" });
    const navigation = page.getByRole("navigation", { name: "Main navigation" });
    const timesheet = navigation.getByRole("link", { name: "Timesheet" });
    const profile = page.getByRole("button", { name: "Profile" });

    // Accounts of the test's own: signing out revokes every session of the user who does it.
    const accounts = await Promise.all(
      ROLES.map(async (entry) => ({ ...entry, account: await newAccount([entry.role]) })),
    );
    const first = accounts[0].account;

    // 1. Signed out, open `/`.
    await page.goto("/");
    await expect(page).toHaveURL("/login");
    await expect(page.getByText("Sign in to Ifrit")).toBeVisible();
    await expect(email).toBeVisible();
    await expect(password).toBeVisible();
    await expect(signIn).toBeVisible();
    // Accounts are created by an administrator and there is no self-service recovery.
    await expect(
      page.getByRole("link", { name: /register|sign up|create.*account|forgot|reset/i }),
    ).toHaveCount(0);

    // 2. Sign in with a wrong password.
    await email.fill(first.email);
    await password.fill(`${first.password}-wrong`);
    await signIn.click();
    await expect(page.getByText("Invalid email or password")).toBeVisible();
    await expect(page).toHaveURL("/login");

    for (const { allowed, account } of accounts) {
      // 3. Sign in with the correct password. (7. The same for each further role.)
      await email.fill(account.email);
      await password.fill(account.password);
      await signIn.click();
      await expect(page).toHaveURL("/");
      await expect(page.getByRole("radio", { name: "Month" })).toBeVisible();
      await expect(timesheet).toHaveAttribute("aria-current", "page");

      // 4. Check the links in the navigation, then open each denied address of the role.
      const links = allowed.map((path) => `  - link "${SCREENS[path]}"`);
      await expect(navigation).toMatchAriaSnapshot(
        ["- navigation:", "  - /children: equal", ...links, '  - button "Profile"'].join("\n"),
      );
      for (const denied of Object.keys(SCREENS).filter((path) => !allowed.includes(path))) {
        await page.goto(denied);
        await expect(profile).toBeVisible();
        await expect(page).toHaveURL("/");
        await expect(timesheet).toHaveAttribute("aria-current", "page");
      }

      // 5. Open each allowed address of the role.
      for (const path of allowed) {
        await page.goto(path);
        await expect(page).toHaveURL(
          path === "/configuration" ? "/configuration/general" : path,
        );
        await expect(navigation.getByRole("link", { name: SCREENS[path] })).toHaveAttribute(
          "aria-current",
          "page",
        );
      }

      // 6. Sign out, then open `/`.
      await profile.click();
      await page.getByRole("menuitem", { name: "Sign Out" }).click();
      await expect(page).toHaveURL("/login");
      await page.goto("/");
      await expect(page).toHaveURL("/login");
    }
  },
);
