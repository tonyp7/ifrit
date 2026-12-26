import { readFile } from "node:fs/promises";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { uploadProjectFile } from "../../fixtures/data";

test(
  "a manager downloads a project document under its own name",
  { tag: ["@smoke", "@phone"] },
  async ({ page, newEngagement, apiFor }) => {
    const { manager, project } = await newEngagement();
    const document = await uploadProjectFile(await apiFor(manager), project);
    await signIn(page.request, manager);
    await page.goto(`/projects/${project.id}`);

    const fileButton = page.getByRole("button", { name: document.name, exact: true });

    // 1. The document is listed on the project's form.
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      project.name,
    );
    await expect(
      page.getByRole("heading", { level: 3, name: "Supporting Documents" }),
    ).toBeVisible();
    await expect(page.getByRole("listitem").filter({ has: fileButton })).toBeVisible();

    // 2. Download it by its name.
    const address = page.url();
    const downloadPromise = page.waitForEvent("download");
    await fileButton.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toBe(document.name);
    expect(await readFile(await download.path(), "utf8")).toBe(
      `Contents of ${document.name}\n`,
    );
    await expect(page).toHaveURL(address);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  },
);
