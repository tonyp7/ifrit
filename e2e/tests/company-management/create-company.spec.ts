import { randomUUID } from "node:crypto";

import { expect, test } from "../../fixtures";

test.use({ role: "administrator" });

test(
  "create a company with an identifier, an address and a payee account",
  { tag: ["@smoke"] },
  async ({ page }) => {
    const suffix = randomUUID().slice(0, 8);
    const legalName = `E2E Legal ${suffix}`;
    const tradingName = `E2E Trading ${suffix}`;
    const identifier = `BE-${suffix}`;
    const street = `1 Test Street ${suffix}`;

    const legalNameBox = page.getByRole("textbox", { name: "Legal name" });
    const tradingNameBox = page.getByRole("textbox", { name: "Trading name" });
    const country = page.getByRole("combobox", { name: "Country of registration" });

    // The country list's search box has no label, only its placeholder.
    async function chooseBelgium() {
      await page.getByPlaceholder("Search countries…").fill("belg");
      await page.getByRole("option", { name: "Belgium BE" }).click();
    }

    const identifierRow = page.getByRole("row").filter({ hasText: identifier });
    const addressRow = page.getByRole("row").filter({ hasText: street });
    const accountRow = page.getByRole("row").filter({ hasText: /BE71 ?0961 ?2345 ?6769/ });

    async function expectDetailRows() {
      await expect(identifierRow.getByRole("button", { name: /^VAT\b/ })).toBeVisible();
      await expect(
        identifierRow.getByRole("cell", { name: identifier, exact: true }),
      ).toBeVisible();
      await expect(addressRow.getByRole("button", { name: /^Registered\b/ })).toBeVisible();
      await expect(addressRow.getByRole("cell", { name: street, exact: true })).toBeVisible();
      await expect(addressRow.getByRole("cell", { name: "Ghent", exact: true })).toBeVisible();
      await expect(addressRow.getByRole("cell", { name: "BE", exact: true })).toBeVisible();
      await expect(addressRow.getByRole("cell", { name: "Yes", exact: true })).toBeVisible();
      await expect(
        accountRow.getByRole("button", { name: /^SEPA credit transfer,/ }),
      ).toBeVisible();
      await expect(
        accountRow.getByRole("cell", { name: /^BE71 ?0961 ?2345 ?6769$/ }),
      ).toBeVisible();
      await expect(accountRow.getByRole("cell", { name: "EUR", exact: true })).toBeVisible();
      await expect(accountRow.getByRole("cell", { name: "Yes", exact: true })).toBeVisible();
    }

    // 1. Open the form for a new company.
    await page.goto("/");
    await page.getByRole("link", { name: "Configuration" }).click();
    await page.getByRole("link", { name: "Companies" }).click();
    await page.getByRole("button", { name: "New" }).click();
    await expect(page).toHaveURL("/configuration/companies/new");
    await expect(page.getByText("New Company")).toBeVisible();
    await expect(page.getByRole("heading", { level: 2 })).toHaveText([
      "Party Identifiers",
      "Addresses",
      "Payee Accounts",
    ]);
    await expect(page.getByRole("button", { name: "Close" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Save" })).toBeVisible();

    // 2. Fill in the company and save it.
    await legalNameBox.fill(legalName);
    await tradingNameBox.fill(tradingName);
    await country.click();
    await chooseBelgium();
    await page.getByRole("button", { name: "Save" }).click();
    await expect(country).toHaveText("Belgium");
    await expect(page.getByText("Company saved.")).toBeVisible();
    await expect(page.getByText("Edit Company")).toBeVisible();
    await expect(page).toHaveURL(/\/configuration\/companies\/[0-9a-f-]{36}$/);

    // 3. Add an identifier.
    await page.getByRole("button", { name: "Add identifier" }).click();
    const identifierDialog = page.getByRole("dialog", { name: "Add identifier" });
    await expect(identifierDialog.getByRole("combobox", { name: "Type" })).toHaveText("VAT");
    await identifierDialog.getByRole("textbox", { name: "Value" }).fill(identifier);
    await identifierDialog.getByRole("button", { name: "Save" }).click();
    await expect(identifierDialog).toBeHidden();
    await expect(identifierRow.getByRole("button", { name: /^VAT\b/ })).toBeVisible();
    await expect(
      identifierRow.getByRole("cell", { name: identifier, exact: true }),
    ).toBeVisible();

    // 4. Add an address.
    await page.getByRole("button", { name: "Add address" }).click();
    // Found by its title text, not only its role: the country list opens as a second dialog.
    const addressDialog = page.getByRole("dialog", { name: "Add address" });
    await expect(addressDialog.getByRole("combobox", { name: "Type" })).toHaveText(
      "Registered",
    );
    await addressDialog.getByRole("textbox", { name: "Line 1" }).fill(street);
    await addressDialog.getByRole("textbox", { name: "City" }).fill("Ghent");
    await addressDialog.getByRole("textbox", { name: "Postal code" }).fill("9000");
    await addressDialog.getByRole("combobox", { name: "Country" }).click();
    await chooseBelgium();
    await addressDialog.getByRole("checkbox", { name: "Primary" }).check();
    await addressDialog.getByRole("button", { name: "Save" }).click();
    await expect(addressDialog).toBeHidden();
    await expect(addressRow.getByRole("button", { name: /^Registered\b/ })).toBeVisible();
    await expect(addressRow.getByRole("cell", { name: street, exact: true })).toBeVisible();
    await expect(addressRow.getByRole("cell", { name: "Ghent", exact: true })).toBeVisible();
    await expect(addressRow.getByRole("cell", { name: "BE", exact: true })).toBeVisible();
    await expect(addressRow.getByRole("cell", { name: "Yes", exact: true })).toBeVisible();

    // 5. Add a payee account.
    await page.getByRole("button", { name: "Add payee account" }).click();
    const accountDialog = page.getByRole("dialog", { name: "Add payee account" });
    await expect(accountDialog.getByRole("combobox", { name: "Payment means" })).toHaveText(
      "SEPA credit transfer",
    );
    await expect(accountDialog.getByRole("combobox", { name: "Scheme" })).toHaveText("IBAN");
    await accountDialog.getByRole("textbox", { name: "IBAN" }).fill("be71 0961 2345 6769");
    await accountDialog.getByRole("combobox", { name: "Currency" }).click();
    await page.getByRole("option", { name: /EUR/ }).click();
    await accountDialog.getByRole("checkbox", { name: "Primary for this currency" }).check();
    await accountDialog.getByRole("button", { name: "Save" }).click();
    await expect(accountDialog).toBeHidden();
    await expectDetailRows();

    // 6. Close the company.
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL("/configuration/companies");

    // 7. Find it in the list.
    await page.getByRole("textbox", { name: "Search by legal or trading name…" }).fill(suffix);
    await expect(page.getByText("1 company", { exact: true })).toBeVisible();
    const companyRow = page.getByRole("row").filter({ hasText: suffix });
    await expect(companyRow).toHaveCount(1);
    await expect(companyRow.getByRole("link", { name: legalName })).toBeVisible();
    await expect(companyRow.getByRole("cell", { name: tradingName })).toBeVisible();
    await expect(companyRow.getByRole("cell", { name: "BE", exact: true })).toBeVisible();

    // 8. Open it again: everything was saved.
    await companyRow.getByRole("link", { name: legalName }).click();
    await expect(legalNameBox).toHaveValue(legalName);
    await expect(tradingNameBox).toHaveValue(tradingName);
    await expect(country).toHaveText("Belgium");
    await expectDetailRows();
  },
);

test("set, duplicate and clear default payment terms on a company", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8);
  const legalName = `E2E Terms ${suffix}`;

  await page.goto("/configuration/companies/new");
  await page.getByRole("textbox", { name: "Legal name" }).fill(legalName);
  await page.getByRole("combobox", { name: "Country of registration" }).click();
  await page.getByPlaceholder("Search countries…").fill("belg");
  await page.getByRole("option", { name: "Belgium BE" }).click();

  const terms = page.getByRole("combobox", { name: "Default payment terms" });
  await expect(terms).toHaveText("No preset");
  await terms.click();
  await page.getByRole("option", { name: "Net 30", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Company saved.")).toBeVisible();
  await expect(page).toHaveURL(/\/configuration\/companies\/[0-9a-f-]{36}$/);

  // Reopen via list, duplicate, and verify the copy keeps Net 30.
  await page.getByRole("button", { name: "Close" }).click();
  await page.getByRole("textbox", { name: "Search by legal or trading name…" }).fill(suffix);
  await expect(page.getByText("1 company", { exact: true })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: legalName });
  await expect(row).toHaveCount(1);
  await row.getByRole("button", { name: "Actions" }).click();
  await page.getByRole("menuitem", { name: "Duplicate" }).click();
  await expect(page.getByText(`${legalName} duplicated.`)).toBeVisible();
  await expect(terms).toHaveText("Net 30");

  // Clear default payment terms back to No preset and verify it persists after reload.
  await terms.click();
  await page.getByRole("option", { name: "No preset", exact: true }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Company saved.")).toBeVisible();
  await page.reload();
  await expect(terms).toHaveText("No preset");
});
