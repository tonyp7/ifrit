import { stat } from "node:fs/promises";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createDraftInvoice, makeBillable } from "../../fixtures/data";

test(
  "a draft is previewed, issued and downloaded as a PDF",
  { tag: ["@smoke"] },
  async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
    // Preview and issue both convert a PDF, and issuing converts one invoice at a time,
    // so it may wait behind other tests.
    test.slow();

    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    const billing = await newAccount(["billing"]);
    const draftId = await createDraftInvoice(await apiFor(billing), engagement);
    await signIn(page.request, billing);
    await page.goto(`/invoices/${draftId}`);
    const draftUrl = page.url();

    const preview = page.getByRole("button", { name: "Preview" });
    const issue = page.getByRole("button", { name: "Issue", exact: true });
    const download = page.getByRole("button", { name: "Download PDF" });
    const draftStatus = page.getByText("Draft", { exact: true });

    // 1. The draft can be previewed and issued, but not downloaded.
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edit invoice");
    await expect(draftStatus).toBeVisible();
    await expect(preview).toBeEnabled();
    await expect(issue).toBeEnabled();
    await expect(download).toHaveCount(0);

    // 2. Preview opens the PDF in a new tab and leaves the draft as it was.
    const popupOpened = page.waitForEvent("popup");
    // The conversion takes longer than an ordinary request.
    const previewed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/invoices/preview-pdf") &&
        response.request().method() === "POST",
      { timeout: 30_000 },
    );
    await preview.click();
    const popup = await popupOpened;
    const previewResponse = await previewed;
    expect(previewResponse.status()).toBe(200);
    expect(previewResponse.headers()["content-type"]).toContain("application/pdf");
    expect((await previewResponse.body()).length).toBeGreaterThan(0);
    await popup.close();
    await expect(page).toHaveURL(draftUrl);
    await expect(draftStatus).toBeVisible();
    await expect(preview).toBeEnabled({ timeout: 30_000 });

    // 3. Issue it, and read the number the invoice was given.
    await issue.click();
    await page
      .getByRole("alertdialog", { name: "Issue this invoice?" })
      .getByRole("button", { name: "Issue", exact: true })
      .click();
    const issuedToast = page.getByText(/^Invoice .+ issued$/);
    // The conversion for issuing can queue behind another one.
    await expect(issuedToast).toBeVisible({ timeout: 45_000 });
    const number = (await issuedToast.innerText()).replace(/^Invoice (.+) issued$/, "$1");
    await expect(page.getByText("Issued", { exact: true })).toBeVisible();
    await expect(preview).toHaveCount(0);
    await expect(download).toBeVisible();

    // 4. Download the issued invoice.
    const downloading = page.waitForEvent("download");
    const fetched = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/api/invoices/${draftId}/pdf`) &&
        response.request().method() === "GET",
    );
    await download.click();
    const file = await downloading;
    expect(file.suggestedFilename()).toBe(`${number}.pdf`);
    expect((await fetched).headers()["content-type"]).toContain("application/pdf");
    expect((await stat(await file.path())).size).toBeGreaterThan(0);
  },
);
