import { expect, test } from "../../../fixtures";
import { uniqueSuffix } from "../../../fixtures/data";

test.use({ role: "administrator" });

const LOGO = "/api/settings/org-logo";

interface Logo {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

/** The logo of the whole instance as it was before the test; null when there was none. */
let recorded: Logo | null | undefined;

test.afterEach(async ({ adminApi }) => {
  // Nothing was recorded if the test failed before it could change anything.
  if (recorded === null) {
    const removed = await adminApi.delete(LOGO);
    expect([204, 404]).toContain(removed.status());
  } else if (recorded) {
    const restored = await adminApi.put(LOGO, { multipart: { file: recorded } });
    expect(restored.status(), await restored.text()).toBe(200);
  }
  recorded = undefined;
});

test(
  "the organization logo is uploaded and removed",
  { tag: ["@smoke"] },
  async ({ page, adminApi }) => {
    const current = await adminApi.get(LOGO);
    expect([200, 404]).toContain(current.status());
    /* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect */
    // The journey starts without a logo, so an existing one is kept aside and removed.
    if (current.status() === 200) {
      const logo = (await current.json()) as {
        file_id: string;
        original_filename: string;
        content_type: string;
      };
      const content = await adminApi.get(`/api/files/${logo.file_id}/content`);
      expect(content.status()).toBe(200);
      recorded = {
        name: logo.original_filename,
        mimeType: logo.content_type,
        buffer: await content.body(),
      };
      expect((await adminApi.delete(LOGO)).status()).toBe(204);
    } else {
      recorded = null;
    }
    /* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */

    const none = page.getByText("No logo uploaded");
    const image = page.getByRole("img", { name: "Organization logo" });
    const browse = page.getByRole("button", { name: "Browse…" });
    const remove = page.getByRole("button", { name: "Remove", exact: true });

    // 1. Open the general configuration.
    await page.goto("/configuration/general");
    await expect(page.getByText("Organization Logo", { exact: true })).toBeVisible();
    await expect(none).toBeVisible();
    await expect(browse).toBeEnabled();
    await expect(remove).toHaveCount(0);

    // 2. Upload an image.
    // The server only accepts a real image, and a piece of the page makes one.
    const png = await page.screenshot({ clip: { x: 0, y: 0, width: 64, height: 64 } });
    const chooser = page.waitForEvent("filechooser");
    await browse.click();
    await (
      await chooser
    ).setFiles({
      name: `e2e-logo-${uniqueSuffix()}.png`,
      mimeType: "image/png",
      buffer: png,
    });
    await expect(page.getByText("Logo updated")).toBeVisible();
    await expect(image).toBeVisible();
    await expect(remove).toBeVisible();
    await expect(none).toHaveCount(0);

    // 3. Reload: the stored image is served.
    await page.reload();
    await expect(image).toBeVisible();
    await expect(image).not.toHaveJSProperty("naturalWidth", 0);

    // 4. Ask to remove it.
    await remove.click();
    const confirmation = page.getByRole("alertdialog", { name: "Remove logo?" });
    await expect(confirmation).toContainText("The organization logo will be deleted.");

    // 5. Confirm.
    await confirmation.getByRole("button", { name: "Remove", exact: true }).click();
    await expect(page.getByText("Logo removed")).toBeVisible();
    await expect(none).toBeVisible();
    await expect(image).toHaveCount(0);
    await expect(remove).toHaveCount(0);

    // 6. Reload: it stays removed.
    await page.reload();
    await expect(none).toBeVisible();
  },
);
