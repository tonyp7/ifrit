import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { enterTime, makeBillable } from "../../fixtures/data";

test("seed: invoicing", async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
  const engagement = await newEngagement();
  await makeBillable(adminApi, engagement);
  await enterTime(await apiFor(engagement.consultant), engagement.line, 10);
  await signIn(page.request, await newAccount(["billing"]));
  await page.goto("/invoices");
  await expect(page.getByRole("button", { name: "New" })).toBeVisible();
});
