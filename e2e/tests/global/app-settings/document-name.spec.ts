import { expect, test } from "../../../fixtures";
import { signIn } from "../../../fixtures/accounts";
import { createDraftInvoice, makeBillable, uniqueSuffix } from "../../../fixtures/data";

/** The document name of the whole instance as it was before the test. */
let recorded: string | undefined;

test.afterEach(async ({ adminApi }) => {
  // Nothing was recorded if the test failed before it could change anything.
  if (recorded !== undefined) {
    const restored = await adminApi.patch("/api/settings/invoicing", {
      data: { document_name: recorded },
    });
    expect(restored.status(), await restored.text()).toBe(200);
    recorded = undefined;
  }
});

test(
  "a new document name appears on the next issued invoice",
  { tag: ["@smoke"] },
  async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
    // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
    test.slow();

    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    const account = await newAccount(["administrator", "billing"]);
    const draftId = await createDraftInvoice(await apiFor(account), engagement);

    const current = await adminApi.get("/api/settings/invoicing");
    expect(current.status()).toBe(200);
    const original = ((await current.json()) as { document_name: string }).document_name;
    recorded = original;

    const documentName = `Tax Invoice ${uniqueSuffix()}`;
    await signIn(page.request, account);

    const field = page.getByRole("textbox", { name: "Document name" });

    // 1. Open the invoice configuration.
    await page.goto("/configuration/invoices");
    await expect(field).toBeEnabled();
    await expect(field).toHaveValue(original);

    // 2. Rename the document.
    await field.fill(documentName);
    await field.press("Enter");
    await expect(page.getByText("Document name saved")).toBeVisible();
    await expect(field).toHaveValue(documentName);

    // 3. Reload.
    await page.reload();
    await expect(field).toHaveValue(documentName);

    // 4. Open the waiting draft.
    await page.goto(`/invoices/${draftId}`);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveText("Edit invoice");

    // 5. Issue it: the invoice carries the new name.
    await page.getByRole("button", { name: "Issue", exact: true }).click();
    await page
      .getByRole("alertdialog", { name: "Issue this invoice?" })
      .getByRole("button", { name: "Issue", exact: true })
      .click();
    const issuedToast = page.getByText(/^Invoice .+ issued$/);
    // The conversion for issuing can queue behind another one.
    await expect(issuedToast).toBeVisible({ timeout: 45_000 });
    const number = (await issuedToast.innerText()).replace(/^Invoice (.+) issued$/, "$1");
    await expect(heading).toContainText(documentName);
    await expect(heading).toContainText(number);
  },
);
