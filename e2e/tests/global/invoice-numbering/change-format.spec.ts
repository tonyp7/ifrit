import { expect, test } from "../../../fixtures";
import { signIn } from "../../../fixtures/accounts";
import { createDraftInvoice, makeBillable, uniqueSuffix } from "../../../fixtures/data";

/** The format of the whole instance as it was before the test. */
let recorded: unknown[] | undefined;

test.afterEach(async ({ adminApi }) => {
  // Nothing was recorded if the test failed before it could change anything.
  if (recorded) {
    const restored = await adminApi.put("/api/invoice-numbering", {
      data: { tokens: recorded, confirm: true },
    });
    expect(restored.status(), await restored.text()).toBe(200);
    recorded = undefined;
  }
});

test(
  "the next issued invoice uses the new number format",
  { tag: ["@smoke"] },
  async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
    // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
    test.slow();

    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    const account = await newAccount(["administrator", "billing"]);
    const api = await apiFor(account);
    const draftId = await createDraftInvoice(api, engagement);

    const current = await adminApi.get("/api/invoice-numbering");
    expect(current.status()).toBe(200);
    recorded = ((await current.json()) as { tokens: unknown[] }).tokens;

    // Changing the format asks for confirmation only once an invoice has been issued.
    const earlierId = await createDraftInvoice(api, engagement);
    const issued = await api.post(`/api/invoices/${earlierId}/issue`, { timeout: 45_000 });
    expect(issued.status(), await issued.text()).toBe(200);
    const { number: earlierNumber } = (await issued.json()) as { number: string };

    const label = `-E2E${uniqueSuffix()}`;
    await signIn(page.request, account);
    await page.goto("/configuration/invoices");

    const format = page.getByRole("group", { name: "Format" });
    const preview = page.getByRole("paragraph").filter({ hasText: "→" });
    const apply = page.getByRole("button", { name: "Apply", exact: true });

    // 1. Look at the numbering card.
    await expect(page.getByText("Invoice Numbering", { exact: true })).toBeVisible();
    await expect(format).toBeVisible();
    await expect(preview).toBeVisible();
    await expect(apply).toBeDisabled();

    // 2. Add a label at the end of the format.
    await page.getByRole("button", { name: "Label", exact: true }).click();
    await expect(format.getByRole("textbox", { name: "Label text" }).last()).toBeFocused();
    await page.keyboard.type(label);
    await page.keyboard.press("Tab");
    await expect(page.getByRole("button", { name: `Remove ${label}` })).toBeVisible();
    await expect(preview).toHaveText(
      new RegExp(`^\\S+${label} → \\S+${label} → \\S+${label}$`),
    );
    const next = (await preview.innerText()).split(" → ")[0];
    await expect(apply).toBeEnabled();

    // 3. Ask to apply it.
    await apply.click();
    const confirmation = page.getByRole("alertdialog", {
      name: "Change the invoice numbering?",
    });
    await expect(confirmation).toContainText(
      "The new numbering system will affect newly issued invoices. Already issued invoices will keep their numbering.",
    );

    // 4. Confirm.
    await confirmation.getByRole("button", { name: "Apply numbering" }).click();
    await expect(page.getByText("Invoice numbering applied")).toBeVisible();
    await expect(apply).toBeDisabled();

    // 5. Open the waiting draft.
    await page.goto(`/invoices/${draftId}`);
    await expect(page.getByText(`Likely number ${next}, assigned when issued`)).toBeVisible();

    // 6. Issue it.
    await page.getByRole("button", { name: "Issue", exact: true }).click();
    const issueDialog = page.getByRole("alertdialog", { name: "Issue this invoice?" });
    await expect(
      issueDialog
        .getByRole("definition")
        .filter({ hasText: `${next} (unless another invoice is issued first)` }),
    ).toBeVisible();
    await issueDialog.getByRole("button", { name: "Issue", exact: true }).click();
    // The conversion for issuing can queue behind another one.
    await expect(page.getByText(`Invoice ${next} issued`)).toBeVisible({
      timeout: 45_000,
    });
    await expect(page.getByRole("heading", { level: 1 })).toContainText(next);

    // 7. Back on the list, the earlier invoice kept its number.
    await page.getByRole("main").getByRole("link", { name: "Invoices" }).click();
    const newRow = page
      .getByRole("row")
      .filter({ has: page.getByRole("link", { name: next, exact: true }) });
    await expect(newRow.getByRole("cell", { name: "Issued", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: earlierNumber, exact: true })).toBeVisible();
  },
);
