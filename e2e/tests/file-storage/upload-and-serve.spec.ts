import { readFile } from "node:fs/promises";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { uniqueSuffix } from "../../fixtures/data";

test(
  "a document uploaded on a project comes back byte for byte as an attachment",
  { tag: ["@smoke"] },
  async ({ page, newEngagement }) => {
    const { manager, project } = await newEngagement();
    await signIn(page.request, manager);
    await page.goto(`/projects/${project.id}`);

    const suffix = uniqueSuffix();
    const fileName = `page-${suffix}.html`;
    // A page that would rename the tab if it were ever shown rather than saved.
    const content = Buffer.from(
      `<!doctype html><html><body><script>document.title="ran"</script>${suffix}</body></html>`,
    );

    const fileButton = page.getByRole("button", { name: fileName, exact: true });
    // The notification about the upload is a list item too, so the row is told apart by the
    // button that carries the file's name.
    const row = page.getByRole("listitem").filter({ has: fileButton });

    // 1. Upload the document.
    await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
      project.name,
    );
    const chooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Upload File..." }).click();
    const chooser = await chooserPromise;
    await chooser.setFiles({ name: fileName, mimeType: "text/html", buffer: content });
    await expect(page.getByText(`${fileName} uploaded.`)).toBeVisible();
    await expect(fileButton).toBeVisible();
    await expect(row.getByText(`${content.length} B`, { exact: true })).toBeVisible();

    // 2. Reload: the document was stored.
    await page.reload();
    await expect(row).toBeVisible();

    // 3. Download it.
    const address = page.url();
    const title = await page.title();
    const downloadPromise = page.waitForEvent("download");
    const responsePromise = page.waitForResponse((response) =>
      /^\/api\/files\/[^/]+\/content$/.test(new URL(response.url()).pathname),
    );
    await fileButton.click();
    const download = await downloadPromise;
    const response = await responsePromise;

    expect(download.suggestedFilename()).toBe(fileName);
    expect(await readFile(await download.path())).toEqual(content);

    expect(response.status()).toBe(200);
    const headers = await response.allHeaders();
    expect(headers["content-type"]).toMatch(/^text\/html/);
    expect(headers["content-disposition"]).toMatch(/^attachment/);
    expect(headers["content-disposition"]).toContain(fileName);
    expect(headers["x-content-type-options"]).toContain("nosniff");
    expect(headers["content-security-policy"]).toBe("sandbox; default-src 'none'");

    await expect(page).toHaveURL(address);
    await expect(page).toHaveTitle(title);
  },
);
