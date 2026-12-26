import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

test(
  "add a purchase order and a custom reference, then correct the purchase order",
  { tag: ["@smoke"] },
  async ({ page, newEngagement }) => {
    const { manager, project } = await newEngagement();
    await signIn(page.request, manager);
    await page.goto(`/projects/${project.id}`);

    const referenceHeader = page.getByRole("columnheader", { name: "Reference Name" });
    const referencesTable = page.getByRole("table").filter({ has: referenceHeader });
    // Every row but the header one, so that both their content and their order are checked.
    const referenceRows = referencesTable
      .getByRole("row")
      .filter({ has: page.getByRole("cell") });
    // The sections have no accessible name to tell their "Add" buttons apart, so this one is
    // picked by position. The heading order is what makes that position reliable, and each
    // dialog's title confirms which button was pressed.
    const addReference = page.getByRole("button", { name: "Add", exact: true }).first();

    // 1. Look at the project's form.
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      project.name,
    );
    await expect(page.getByRole("heading", { level: 3 })).toHaveText([
      "Project References",
      "Service Lines",
      "Supporting Documents",
    ]);
    await expect(addReference).toBeVisible();
    await expect(referenceHeader).toHaveCount(0);

    // 2. Open the dialog for a new reference.
    await addReference.click();
    const addDialog = page.getByRole("dialog", { name: "Add project reference" });
    await expect(addDialog.getByRole("combobox", { name: "Type" })).toHaveText(
      "Purchase order",
    );
    await expect(addDialog.getByRole("textbox", { name: "Value" })).toBeVisible();
    await expect(addDialog.getByRole("textbox", { name: "Label" })).toHaveCount(0);

    // 3. Add a purchase order.
    await addDialog.getByRole("textbox", { name: "Value" }).fill("4500123456");
    await addDialog.getByRole("button", { name: "Save" }).click();
    await expect(addDialog).toBeHidden();
    await expect(referenceHeader).toBeVisible();
    await expect(referencesTable.getByRole("columnheader", { name: "Value" })).toBeVisible();
    await expect(referenceRows).toHaveText([/Purchase order.*4500123456/]);

    // 4. Add a custom reference.
    await addReference.click();
    await addDialog.getByRole("combobox", { name: "Type" }).click();
    await page.getByRole("option", { name: "Custom" }).click();
    await addDialog.getByRole("textbox", { name: "Label" }).fill("Cost center");
    await addDialog.getByRole("textbox", { name: "Value" }).fill("CC-77");
    await addDialog.getByRole("button", { name: "Save" }).click();
    await expect(addDialog).toBeHidden();
    await expect(referenceRows).toHaveText([
      /Purchase order.*4500123456/,
      /Cost center.*CC-77/,
    ]);

    // 5. Open the purchase order for editing.
    await referenceRows
      .filter({ hasText: "4500123456" })
      .getByRole("button", { name: "Actions" })
      .click();
    await page.getByRole("menuitem", { name: "Edit" }).click();
    const editDialog = page.getByRole("dialog", { name: "Edit project reference" });
    await expect(editDialog.getByRole("combobox", { name: "Type" })).toHaveText(
      "Purchase order",
    );
    await expect(editDialog.getByRole("textbox", { name: "Value" })).toHaveValue("4500123456");

    // 6. Correct the purchase order number.
    await editDialog.getByRole("textbox", { name: "Value" }).fill("4500999999");
    await editDialog.getByRole("button", { name: "Save" }).click();
    await expect(editDialog).toBeHidden();
    await expect(referenceRows).toHaveText([
      /Purchase order.*4500999999/,
      /Cost center.*CC-77/,
    ]);

    // 7. Reload: both references were saved, in the same order.
    await page.reload();
    await expect(referenceRows).toHaveText([
      /Purchase order.*4500999999/,
      /Cost center.*CC-77/,
    ]);
  },
);
