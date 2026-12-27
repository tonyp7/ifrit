import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createDraftInvoice, makeBillable } from "../../fixtures/data";

test("seed: invoice numbering", async ({
  page,
  adminApi,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  const engagement = await newEngagement();
  await makeBillable(adminApi, engagement);
  const account = await newAccount(["administrator", "billing"]);
  const draft = await createDraftInvoice(await apiFor(account), engagement);
  await signIn(page.request, account);
  await page.goto("/configuration/invoices");
  await expect(page.getByRole("link", { name: "Invoices" })).toBeVisible();
  expect(draft).toBeTruthy();
});
