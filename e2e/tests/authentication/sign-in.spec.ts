import { expect, test } from "../../fixtures";

test("a consultant signs in, sees only their screens and signs out", async ({
  page,
  newAccount,
}) => {
  // Its own account: signing out revokes every session of the user who does it.
  const consultant = await newAccount(["consultant"]);

  await page.goto("/login");
  await page.getByLabel("Email").fill(consultant.email);
  await page.getByLabel("Password").fill(consultant.password);
  await page.getByRole("button", { name: "Sign in" }).click();

  const timesheet = page.getByRole("link", { name: "Timesheet" });
  await expect(timesheet).toHaveAttribute("aria-current", "page");
  for (const screen of ["Reporting", "Projects", "Invoices", "Configuration"]) {
    await expect(page.getByRole("link", { name: screen })).toHaveCount(0);
  }

  // An address the role does not grant leads back to the timesheet.
  await page.goto("/reporting");
  await expect(page).toHaveURL("/");

  await page.getByRole("button", { name: "Profile" }).click();
  await page.getByRole("menuitem", { name: "Sign Out" }).click();
  await expect(page).toHaveURL("/login");
});
