import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { enterTime, makeBillable, today, uniqueSuffix } from "../../fixtures/data";

const onScreen = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

test(
  "a draft from logged hours is issued and then voided",
  { tag: ["@smoke"] },
  async ({ page, adminApi, newAccount, newEngagement, apiFor }) => {
    // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
    test.slow();

    const engagement = await newEngagement();
    const { client, vendor, project, line, consultant } = engagement;
    await makeBillable(adminApi, engagement);
    const date = today();
    await enterTime(await apiFor(consultant), line, 10, date);
    const billing = await newAccount(["billing"]);
    await signIn(page.request, billing);

    const day = new Date(`${date}T00:00:00Z`);
    const year = day.getUTCFullYear();
    const month = day.getUTCMonth();
    const currentMonth = onScreen.formatRange(
      new Date(Date.UTC(year, month, 1)),
      new Date(Date.UTC(year, month + 1, 0)),
    );
    const invoiceDate = onScreen.format(day);
    const dueDate = onScreen.format(new Date(Date.UTC(year, month, day.getUTCDate() + 30)));

    const heading = page.getByRole("heading", { level: 1 });
    const projectSelect = page.getByRole("combobox", { name: "Project" });
    const description = page.getByRole("textbox", { name: "Description" });
    const unlockedHours = `Unlocked hours: ${line.name} (1 day)`;

    // 1. On the invoice list, start a new invoice for the project.
    await page.goto("/invoices");
    await page.getByRole("button", { name: "New" }).click();
    await projectSelect.click();
    await page.getByRole("option", { name: project.name }).click();
    await expect(page).toHaveURL(/\/invoices\/new$/);
    await expect(heading).toHaveText("New invoice");
    await expect(page.getByText("Number assigned when issued")).toBeVisible();
    await expect(
      page.getByRole("group", { name: "Bill From" }).getByRole("textbox", { name: "Name" }),
    ).toHaveValue(vendor.name);
    await expect(
      page.getByRole("group", { name: "Bill To" }).getByRole("textbox", { name: "Name" }),
    ).toHaveValue(client.name);
    await expect(page.getByRole("textbox", { name: "IBAN" })).toHaveValue(
      "BE71 0961 2345 6769",
    );
    await expect(page.getByRole("checkbox", { name: line.name })).toBeChecked();
    await expect(page.getByRole("button", { name: "Last month" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // 2. Generate the lines for this month.
    await page.getByRole("button", { name: "This month" }).click();
    await page.getByRole("button", { name: "Generate line items" }).click();
    const lineRow = page.getByRole("row").filter({ has: description });
    await expect(lineRow).toHaveCount(1);
    await expect(description).toHaveValue(new RegExp(`^${line.name}`));
    await expect(lineRow.getByRole("textbox", { name: "Quantity" })).toHaveValue("10");
    await expect(lineRow.getByRole("textbox", { name: "Unit price" })).toHaveValue("80");
    await expect(lineRow.getByRole("cell", { name: "800.00", exact: true })).toBeVisible();
    await expect(
      page.getByText("800.00 EUR", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "labelled as" })).toHaveText(
      `The invoice Billed For will be labelled as: ${currentMonth}`,
    );
    await expect(page.getByRole("alert").filter({ hasText: "Unlocked hours" })).toHaveText(
      new RegExp(`^Unlocked hours: ${line.name} \\(1 day\\)`),
    );

    // 3. Choose the payment terms.
    await page.getByRole("combobox", { name: "Payment terms" }).click();
    await page.getByRole("option", { name: "Net 30", exact: true }).click();
    await expect(
      page.getByText(`Calculated when the invoice is issued. If issued today: ${dueDate}.`),
    ).toBeVisible();

    // 4. Save the draft.
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);

    // 5. Ask to issue it.
    await page.getByRole("button", { name: "Issue", exact: true }).click();
    const issueDialog = page.getByRole("alertdialog", { name: "Issue this invoice?" });
    await expect(issueDialog).toBeVisible();
    await expect(issueDialog.getByRole("term")).toHaveText([
      "Invoice date",
      "Due date",
      "Number",
    ]);
    await expect(issueDialog.getByRole("definition")).toHaveText([
      invoiceDate,
      `${dueDate} (Net 30)`,
      /\S \(unless another invoice is issued first\)$/,
    ]);
    await expect(issueDialog.getByRole("alert")).toContainText(unlockedHours);

    // 6. Confirm, and read the number the invoice was given.
    await issueDialog.getByRole("button", { name: "Issue", exact: true }).click();
    const issuedToast = page.getByText(/^Invoice .+ issued$/);
    // The conversion for issuing can queue behind another one.
    await expect(issuedToast).toBeVisible({ timeout: 45_000 });
    const number = (await issuedToast.innerText()).replace(/^Invoice (.+) issued$/, "$1");
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(heading).toContainText(number);
    await expect(
      page.getByText("Issued", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    await expect(projectSelect).toBeDisabled();
    await expect(description).toBeDisabled();
    for (const name of ["Download PDF", "Duplicate", "Void", "Close"]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    for (const name of ["Save draft", "Issue", "Delete draft"]) {
      await expect(page.getByRole("button", { name, exact: true })).toHaveCount(0);
    }

    // 7. Void it with a reason.
    const reason = `E2E reason ${uniqueSuffix()}`;
    await page.getByRole("button", { name: "Void", exact: true }).click();
    const voidDialog = page.getByRole("alertdialog", {
      name: `Void invoice ${number}?`,
    });
    await voidDialog.getByRole("textbox", { name: "Reason (optional)" }).fill(reason);
    await voidDialog.getByRole("button", { name: "Void invoice" }).click();
    await expect(page.getByText(`Invoice ${number} voided`)).toBeVisible();
    await expect(
      page.getByText("Void", { exact: true }).filter({ visible: true }),
    ).toBeVisible();
    const voidedNotice = page.getByRole("alert").filter({ hasText: "Voided by " });
    await expect(voidedNotice).toContainText(`Voided by ${billing.fullName}`);
    await expect(voidedNotice).toContainText(`Reason: ${reason}`);
    await expect(page.getByRole("button", { name: "Void", exact: true })).toHaveCount(0);
    await expect(heading).toContainText(number);

    // 8. Back on the list, search for the project: void invoices are hidden by default.
    await page.getByRole("main").getByRole("link", { name: "Invoices" }).click();
    await page.getByRole("textbox", { name: "Search invoices…" }).fill(project.name);
    await expect(page.getByText("0 invoices", { exact: true })).toBeVisible();
    const row = page.getByRole("row").filter({ hasText: number });
    await expect(row).toHaveCount(0);

    // 9. Add "Void" to the status filter.
    await page.getByRole("button", { name: /^Status \d/ }).click();
    await page.getByRole("option", { name: "Void", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(row.getByRole("link", { name: number })).toBeVisible();
    for (const name of ["Void", project.name, client.name, "800.00 EUR"]) {
      await expect(row.getByRole("cell", { name, exact: true })).toBeVisible();
    }

    // 10. Open the row's actions.
    await row.getByRole("button", { name: "Actions" }).click();
    await expect(page.getByRole("menuitem")).toHaveText(["View", "Duplicate", "Download PDF"]);
    await expect(page.getByRole("menuitem", { name: "Delete" })).toHaveCount(0);
  },
);
