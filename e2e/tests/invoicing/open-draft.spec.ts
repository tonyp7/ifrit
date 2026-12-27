import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createDraftInvoice, makeBillable } from "../../fixtures/data";

test(
  "a draft opens from its row in the invoice list",
  { tag: ["@smoke", "@phone"] },
  async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    const billing = await newAccount(["billing"]);
    const draft = await createDraftInvoice(await apiFor(billing), engagement);
    await signIn(page.request, billing);
    const { name } = engagement.project;

    // 1. On the invoice list, find the draft by its project.
    await page.goto("/invoices");
    await page.getByRole("textbox", { name: "Search invoices…" }).fill(name);
    const link = page.getByRole("link", { name: `Edit invoice for ${name}` });
    const row = page.getByRole("row").filter({ has: link });
    // A draft has no number yet.
    await expect(row.getByRole("cell").first()).toHaveText("");

    // 2. Open it by clicking the row. The link has no text, so no size of its own to click:
    // what covers the row is its overlay.
    await row.click();
    await expect(page).toHaveURL(new RegExp(`/invoices/${draft}$`));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edit invoice");
  },
);
