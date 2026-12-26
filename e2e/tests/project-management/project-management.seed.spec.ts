import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

import { createCompany } from "../../fixtures/data";

test("seed: project management", async ({ page, adminApi, newAccount }) => {
  await createCompany(adminApi);
  await createCompany(adminApi, { vendor: true });
  await signIn(page.request, await newAccount(["manager"]));
  await page.goto("/projects");
  await expect(page.getByRole("button", { name: "New" })).toBeVisible();
});
