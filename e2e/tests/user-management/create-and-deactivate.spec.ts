import { randomUUID } from "node:crypto";

import { expect, test } from "../../fixtures";
import { forwardedHeaders, randomClientAddress } from "../../fixtures/client";

test.use({ role: "administrator" });

test(
  "a created user can sign in until deleted",
  { tag: ["@smoke"] },
  async ({ page, browser }) => {
    const suffix = randomUUID().slice(0, 8);
    const fullName = `E2E Created ${suffix}`;
    const loginIdentity = `e2e-created-${suffix}@e2e.example`;
    const password = `pw-${randomUUID()}`;

    // 1. Open the form for a new user.
    await page.goto("/");
    await page.getByRole("link", { name: "Configuration" }).click();
    await page.getByRole("link", { name: "Users" }).click();
    await page.getByRole("button", { name: "New" }).click();
    await expect(page.getByText("New User")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Consultant" })).toBeChecked();
    for (const role of ["Administrator", "Manager", "Billing"]) {
      await expect(page.getByRole("checkbox", { name: role })).not.toBeChecked();
    }
    await expect(page.getByRole("switch", { name: "SSO User" })).not.toBeChecked();

    // 2. Fill the form and save.
    await page.getByRole("textbox", { name: "Full name" }).fill(fullName);
    await page.getByRole("textbox", { name: "Login identity" }).fill(loginIdentity);
    await page.getByRole("textbox", { name: "Initial password" }).fill(password);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("User saved.")).toBeVisible();

    // 3. Find the new user in the list.
    await page.getByRole("link", { name: "Users" }).click();
    await page
      .getByRole("textbox", { name: "Search by name or login identity…" })
      .fill(suffix);
    await expect(page.getByText("1 user", { exact: true })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: loginIdentity });
    await expect(row).toHaveCount(1);
    await expect(row.getByRole("cell", { name: fullName, exact: true })).toBeVisible();
    await expect(row.getByRole("cell", { name: "Consultant", exact: true })).toBeVisible();
    await expect(row.getByRole("cell", { name: "Local", exact: true })).toBeVisible();

    // 4. Sign in as the new user elsewhere.
    // A context made here takes on the test's options, so the administrator's session has to be
    // cleared out explicitly, and it gets a client address of its own.
    const otherContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
    });
    const other = await otherContext.newPage();
    async function signInAsNewUser() {
      await other.getByRole("textbox", { name: "Email" }).fill(loginIdentity);
      await other.getByRole("textbox", { name: "Password" }).fill(password);
      await other.getByRole("button", { name: "Sign in" }).click();
    }
    await other.goto("/");
    await signInAsNewUser();
    await expect(other).toHaveURL("/");
    await expect(other.getByRole("radio", { name: "Month" })).toBeVisible();

    // 5. As administrator, ask to delete the user.
    await row.getByRole("button", { name: "Actions" }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    const dialog = page.getByRole("alertdialog", { name: `Delete ${fullName}?` });
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Delete" })).toBeVisible();
    await expect(dialog).toContainText("they can no longer log in");
    await expect(dialog).toContainText("removed as project manager from every project");
    await expect(dialog).toContainText(/history .* is kept/);
    await expect(dialog).toContainText("This can't be undone from the app.");

    // 6. Confirm.
    await dialog.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByText(`${fullName} deleted.`)).toBeVisible();
    await expect(page.getByText("No users found.")).toBeVisible();

    // 7. The deleted user's open session is over.
    await other.reload();
    await expect(other).toHaveURL("/login");
    await expect(other.getByRole("button", { name: "Sign in" })).toBeVisible();

    // 8. The same credentials are refused.
    await signInAsNewUser();
    await expect(other.getByText("Invalid email or password")).toBeVisible();
    await expect(other).toHaveURL("/login");

    await otherContext.close();
  },
);
