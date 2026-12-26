import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createDraftInvoice, makeBillable } from "../../fixtures/data";

test("seed: invoice pdf", async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
  const engagement = await newEngagement();
  await makeBillable(adminApi, engagement);
  const account = await newAccount(["billing"]);
  const draft = await createDraftInvoice(await apiFor(account), engagement);
  await signIn(page.request, account);
  await page.goto(`/invoices/${draft}`);
  await expect(page.getByRole("button", { name: /Preview/ })).toBeVisible();
  expect(draft).toBeTruthy();
});
