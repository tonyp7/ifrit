import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { uniqueSuffix } from "../../fixtures/data";

test(
  "upload a document and give it two tags",
  { tag: ["@smoke"] },
  async ({ page, newEngagement }) => {
    const { manager, project } = await newEngagement();
    await signIn(page.request, manager);
    await page.goto(`/projects/${project.id}`);

    const fileName = `contract-${uniqueSuffix()}.pdf`;
    const content = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");

    const uploadButton = page.getByRole("button", { name: "Upload File..." });
    // The notification about the upload is a list item too, so the row is told apart by the
    // button that carries the file's name.
    const row = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: fileName, exact: true }) });
    // The tag picker's search field has no accessible name.
    const search = page.getByRole("combobox", { expanded: true });

    async function expectFileWithBothTags() {
      await expect(row.getByText(`${content.length} B`, { exact: true })).toBeVisible();
      for (const tag of ["contract", "purchase order"]) {
        await expect(row.getByText(tag, { exact: true })).toBeVisible();
        await expect(row.getByRole("button", { name: `Remove tag ${tag}` })).toBeVisible();
      }
    }

    // 1. Look at the project's form: the upload button sits below the section's heading.
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      project.name,
    );
    await expect(page.getByRole("main")).toMatchAriaSnapshot(`
      - heading "Supporting Documents" [level=3]
      - button "Upload File..."
    `);
    await expect(page.getByRole("button", { name: /^Delete file/ })).toHaveCount(0);

    // 2. Upload a document.
    const chooserPromise = page.waitForEvent("filechooser");
    await uploadButton.click();
    const chooser = await chooserPromise;
    await chooser.setFiles({ name: fileName, mimeType: "application/pdf", buffer: content });
    await expect(page.getByText(`${fileName} uploaded.`)).toBeVisible();
    await expect(row.getByRole("button", { name: `Delete file ${fileName}` })).toBeVisible();
    await expect(row.getByRole("button", { name: fileName, exact: true })).toBeVisible();
    await expect(row.getByText(`${content.length} B`, { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Add tag" })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Remove tag/ })).toHaveCount(0);

    // 3. Add the "contract" tag.
    await row.getByRole("button", { name: "Add tag" }).click();
    await page.getByRole("option", { name: "contract", exact: true }).click();
    await expect(row.getByText("contract", { exact: true })).toBeVisible();
    await expect(row.getByRole("button", { name: "Remove tag contract" })).toBeVisible();
    await expect(search).toBeVisible();
    await expect(page.getByRole("option", { name: "purchase order" })).toBeVisible();
    await expect(page.getByRole("option", { name: "contract", exact: true })).toHaveCount(0);

    // 4. Search the remaining tags.
    await search.fill("order");
    await expect(page.getByRole("option")).toHaveText(["purchase order"]);

    // 5. Add the "purchase order" tag and close the picker.
    await page.getByRole("option", { name: "purchase order" }).click();
    await page.keyboard.press("Escape");
    await expect(search).toBeHidden();
    await expectFileWithBothTags();

    // 6. Reload: the document and its tags were saved.
    await page.reload();
    await expect(row.getByRole("button", { name: fileName, exact: true })).toBeVisible();
    await expectFileWithBothTags();
  },
);
