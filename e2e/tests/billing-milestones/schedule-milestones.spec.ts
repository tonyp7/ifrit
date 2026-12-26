import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { uniqueSuffix } from "../../fixtures/data";

test(
  "split the contract value into two milestones",
  { tag: ["@smoke"] },
  async ({ page, newEngagement }) => {
    const { manager, project } = await newEngagement({ type: "fixed_price" });
    await signIn(page.request, manager);
    await page.goto(`/projects/${project.id}`);

    const suffix = uniqueSuffix();
    const firstDescription = `E2E Deposit ${suffix}`;
    const secondDescription = `E2E Delivery ${suffix}`;

    // The 15th of the current month, which is the month the date picker opens on.
    const now = new Date();
    const month = (style: "long" | "short") =>
      now.toLocaleString("en-US", { month: style, timeZone: "UTC" });
    const pickerDay = new RegExp(`${month("long")} 15th, ${now.getUTCFullYear()}`);
    const dueDate = `${month("short")} 15, ${now.getUTCFullYear()}`;

    const dueDateHeader = page.getByRole("columnheader", { name: "Due date" });
    const table = page.getByRole("table").filter({ has: dueDateHeader });
    const rowWithCell = (name: string) =>
      table.getByRole("row").filter({ has: page.getByRole("cell", { name, exact: true }) });
    const firstRow = rowWithCell(firstDescription);
    const secondRow = rowWithCell(secondDescription);
    const totalRow = rowWithCell("Total");
    const milestoneRows = table.getByRole("row").filter({ hasText: suffix });
    const warning = page.getByText(
      "The sum of all billing milestones differs from the contract value.",
    );
    // The sections have no accessible name to tell their "Add" buttons apart, so this one is
    // picked by position. The heading order is what makes that position reliable, and the
    // dialog's title confirms which button was pressed.
    const addMilestone = page.getByRole("button", { name: "Add", exact: true }).nth(2);
    const dialog = page.getByRole("dialog", { name: "Add billing milestone" });
    const description = dialog.getByRole("textbox", { name: "Description" });
    const percentage = dialog.getByRole("textbox", { name: "%" });
    const value = dialog.getByRole("textbox", { name: "Value" });
    const dueDateButton = dialog.getByRole("button", { name: "Due date" });

    async function expectFullSchedule() {
      await expect(milestoneRows).toHaveText([
        new RegExp(firstDescription),
        new RegExp(secondDescription),
      ]);
      for (const name of [dueDate, "30.00%", "2,400.00"]) {
        await expect(firstRow.getByRole("cell", { name, exact: true })).toBeVisible();
      }
      for (const name of ["70.00%", "5,600.00"]) {
        await expect(secondRow.getByRole("cell", { name, exact: true })).toBeVisible();
      }
      // No date in the table's "Dec 15, 2026" form.
      await expect(secondRow).not.toContainText(/[A-Z][a-z]{2} \d{1,2}, \d{4}/);
      await expect(
        totalRow.getByRole("cell", { name: "8,000.00", exact: true }),
      ).toBeVisible();
      await expect(warning).toHaveCount(0);
    }

    // 1. Look at the project's form.
    await expect(page.getByRole("combobox", { name: "Project type" })).toHaveText(
      "Fixed Price",
    );
    await expect(
      page.getByRole("group").filter({ hasText: "Total value" }).getByRole("paragraph"),
    ).toHaveText("8,000.00 EUR");
    await expect(page.getByRole("heading", { level: 3 })).toHaveText([
      "Project References",
      "Service Lines",
      "Supporting Documents",
      "Billing Milestones",
    ]);
    await expect(addMilestone).toBeVisible();
    await expect(dueDateHeader).toHaveCount(0);
    await expect(warning).toHaveCount(0);

    // 2. Open the dialog for a new milestone.
    await addMilestone.click();
    await expect(description).toBeVisible();
    await expect(percentage).toBeVisible();
    await expect(value).toBeVisible();
    await expect(dueDateButton).toHaveText("Pick a date");

    // 3. Give the first milestone a percentage: its value follows.
    await description.fill(firstDescription);
    await percentage.fill("30");
    await expect(value).toHaveValue("2400.00");

    // 4. Choose its due date.
    await dueDateButton.click();
    await page.getByRole("button", { name: pickerDay }).click();
    await expect(dueDateButton).not.toHaveText("Pick a date");

    // 5. Save it. Part of the contract value is still unscheduled.
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    for (const name of ["Description", "Due date", "%", "Value"]) {
      await expect(table.getByRole("columnheader", { name, exact: true })).toBeVisible();
    }
    for (const name of [dueDate, "30.00%", "2,400.00"]) {
      await expect(firstRow.getByRole("cell", { name, exact: true })).toBeVisible();
    }
    await expect(totalRow.getByRole("cell", { name: "2,400.00", exact: true })).toBeVisible();
    await expect(warning).toBeVisible();

    // 6. Give the second milestone a value: its percentage follows.
    await addMilestone.click();
    await description.fill(secondDescription);
    await value.fill("5600");
    await expect(percentage).toHaveValue("70.00");

    // 7. Save it without a due date: the milestones now add up to the contract value.
    await expect(dueDateButton).toHaveText("Pick a date");
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    await expectFullSchedule();

    // 8. Reload: both milestones were saved, in the same order.
    await page.reload();
    await expectFullSchedule();
  },
);
