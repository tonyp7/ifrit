import type { Locator } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createCompany, uniqueSuffix } from "../../fixtures/data";

test(
  "create a project with a project manager and a service line, and find it in the list",
  { tag: ["@smoke"] },
  async ({ page, adminApi, newAccount }) => {
    const suffix = uniqueSuffix();
    // A full page of vendors that sort ahead of this test's own two companies, so that both can
    // only be reached by searching. They sort after the "E2E …" companies of other tests, which
    // they therefore push nowhere.
    await Promise.all(
      Array.from({ length: 50 }, (_, index) =>
        createCompany(adminApi, {
          vendor: true,
          name: `Journey Filler ${suffix} ${index}`,
        }),
      ),
    );
    const client = await createCompany(adminApi, { name: `Journey Own Client ${suffix}` });
    const vendor = await createCompany(adminApi, {
      vendor: true,
      name: `Journey Own Vendor ${suffix}`,
    });
    const manager = await newAccount(["manager"]);
    const consultant = await newAccount(["consultant"]);
    await signIn(page.request, manager);

    const projectName = `E2E Project ${suffix}`;
    const lineName = `E2E Line ${suffix}`;

    const nameBox = page.getByRole("textbox", { name: "Name", exact: true });
    const vendorBox = page.getByRole("combobox", { name: "Vendor" });
    const clientBox = page.getByRole("combobox", { name: "Client" });
    const currencyBox = page.getByRole("combobox", { name: "Invoicing currency" });
    const typeBox = page.getByRole("combobox", { name: "Project type" });
    const statusBox = page.getByRole("combobox", { name: "Status" });
    const totalValue = page
      .getByRole("group")
      .filter({ hasText: "Total value" })
      .getByRole("paragraph");
    const removeManager = page.getByRole("button", {
      name: `Remove ${manager.fullName}`,
    });
    // The search field of an open multi-select has no accessible name.
    const pickerSearch = page.getByRole("combobox", { expanded: true });
    const lineRow = page.getByRole("row").filter({ hasText: lineName });
    const companySearch = page.getByRole("combobox", { name: "Search companies…" });
    const moreCompanies = page.getByText("First 50 shown. Type to narrow the list.");

    async function chooseCompany(box: Locator, name: string) {
      await box.click();
      await expect(moreCompanies).toBeVisible();
      await companySearch.fill(name);
      await page.getByRole("option", { name }).click();
      // The list is still in the page while it fades out, and the next company's list has a
      // search field of the same name.
      await expect(companySearch).toBeHidden();
      await expect(box).toHaveText(name);
    }

    async function expectLineRow() {
      for (const value of ["10", "Days", "800.00", "8,000.00", consultant.fullName]) {
        await expect(lineRow.getByRole("cell", { name: value, exact: true })).toBeVisible();
      }
      await expect(totalValue).toHaveText("8,000.00 EUR");
    }

    // 1. Open the form for a new project.
    await page.goto("/projects");
    await page.getByRole("button", { name: "New" }).click();
    await expect(page).toHaveURL("/projects/new");
    await expect(page.getByText("New Project", { exact: true })).toBeVisible();
    await expect(typeBox).toHaveText("Time & Material");
    await expect(statusBox).toHaveText("Draft");

    // 2. Fill in the project.
    await nameBox.fill(projectName);
    await chooseCompany(vendorBox, vendor.name);
    await chooseCompany(clientBox, client.name);
    await currencyBox.click();
    await page.getByRole("option", { name: "Euro (EUR)" }).click();
    await expect(currencyBox).toHaveText("Euro (EUR)");
    await statusBox.click();
    await page.getByRole("option", { name: "Active" }).click();
    await expect(statusBox).toHaveText("Active");

    // 3. Choose the project manager.
    await page.getByRole("button", { name: "Select Project Managers…" }).click();
    // The picker offers one page of matches, so the name has to be searched for.
    await pickerSearch.fill(manager.fullName);
    await page.getByRole("option", { name: manager.fullName }).click();
    await page.keyboard.press("Escape");
    await expect(pickerSearch).toBeHidden();
    await expect(removeManager).toBeVisible();

    // 4. Save the project.
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("Project saved.")).toBeVisible();
    await expect(page.getByText("Edit Project", { exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/);
    await expect(totalValue).toHaveText("0.00 EUR");

    // 5. Add a service line.
    // The sections have no accessible name to tell their "Add" buttons apart, so this one is
    // picked by position. The heading order is what makes that position reliable, and the
    // dialog's title confirms which button was pressed.
    await expect(page.getByRole("heading", { level: 3 })).toHaveText([
      "Project References",
      "Service Lines",
      "Supporting Documents",
    ]);
    await page.getByRole("button", { name: "Add", exact: true }).nth(1).click();
    const lineDialog = page.getByRole("dialog", { name: "Add service line" });
    await expect(lineDialog.getByRole("combobox", { name: "Unit" })).toHaveText("Hours");

    // 6. Fill in the service line and save it.
    // The name field's label is not tied to it; it is the dialog's first textbox.
    await lineDialog.getByRole("textbox").first().fill(lineName);
    await lineDialog.getByRole("textbox", { name: "Quantity" }).fill("10");
    await lineDialog.getByRole("combobox", { name: "Unit" }).click();
    await page.getByRole("option", { name: "Days" }).click();
    await lineDialog.getByRole("textbox", { name: "Unit price" }).fill("800");
    await lineDialog.getByRole("button", { name: "Select consultants…" }).click();
    // The picker offers one page of matches, so the name has to be searched for.
    await pickerSearch.fill(consultant.fullName);
    await page.getByRole("option", { name: consultant.fullName }).click();
    await page.keyboard.press("Escape");
    await expect(pickerSearch).toBeHidden();
    await lineDialog.getByRole("button", { name: "Save" }).click();
    await expect(lineDialog).toBeHidden();
    await expectLineRow();

    // 7. Close the project.
    await page.getByRole("button", { name: "Close" }).click();
    await expect(page).toHaveURL("/projects");
    await expect(page.getByRole("heading", { name: "Projects" })).toBeVisible();
    await expect(page.getByRole("switch", { name: "Only see my projects" })).toBeChecked();

    // 8. Find it in the list.
    await page.getByRole("textbox", { name: "Search by name…" }).fill(suffix);
    await expect(page.getByText("1 project", { exact: true })).toBeVisible();
    const projectRow = page.getByRole("row").filter({ hasText: suffix });
    await expect(projectRow).toHaveCount(1);
    await expect(projectRow.getByRole("link", { name: projectName })).toBeVisible();
    for (const value of ["Active", client.name, "Time & Material"]) {
      await expect(projectRow.getByRole("cell", { name: value, exact: true })).toBeVisible();
    }

    // 9. Open it again: everything was saved.
    await projectRow.getByRole("link", { name: projectName }).click();
    await expect(nameBox).toHaveValue(projectName);
    await expect(vendorBox).toHaveText(vendor.name);
    await expect(clientBox).toHaveText(client.name);
    await expect(currencyBox).toHaveText("Euro (EUR)");
    await expect(typeBox).toHaveText("Time & Material");
    await expect(statusBox).toHaveText("Active");
    await expectLineRow();
    await expect(removeManager).toBeVisible();
  },
);
