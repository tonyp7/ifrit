import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createDraftInvoice, enterTime, makeBillable } from "../../fixtures/data";
import { dayOfMonth, isoDay } from "../../fixtures/dates";

/** Drags a row by its grip onto another's, in steps, as a hand would. */
async function drag(page: Page, grip: Locator, onto: Locator) {
  await grip.scrollIntoViewIfNeeded();
  const from = await grip.boundingBox();
  const to = await onto.boundingBox();
  const centre = (box: typeof from) =>
    [(box?.x ?? 0) + (box?.width ?? 0) / 2, (box?.y ?? 0) + (box?.height ?? 0) / 2] as const;
  await page.mouse.move(...centre(from));
  await page.mouse.down();
  await page.mouse.move(...centre(to), { steps: 10 });
  await page.mouse.up();
}

test("a billing user works on a draft's lines and taxes", async ({
  page,
  adminApi,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  const engagement = await newEngagement();
  await makeBillable(adminApi, engagement);
  await enterTime(
    await apiFor(engagement.consultant),
    engagement.line,
    8,
    isoDay(dayOfMonth(1, -1)),
  );
  const billing = await newAccount(["billing"]);
  const line = (description: string) => ({
    description,
    quantity: "1",
    uom: "hours",
    unit_price: "100",
  });
  const draft = await createDraftInvoice(await apiFor(billing), engagement, {
    lines: [line("One"), line("Two"), line("Three")],
    taxes: [{ label: "VAT", base_mode: "subtotal", rate: "5" }],
  });

  const description = (place: number) =>
    page.getByRole("textbox", { name: `Description, line ${place}` });
  const grip = (place: number) =>
    page.getByRole("button", { name: new RegExp(`^Drag to reorder .*, line ${place}$`) });
  const expectLines = async (...names: string[]) => {
    await expect(page.getByRole("textbox", { name: /^Description, line / })).toHaveCount(
      names.length,
    );
    for (const [index, name] of names.entries()) {
      await expect(description(index + 1)).toHaveValue(name);
    }
  };
  const amount = (tax: number) => page.getByRole("textbox", { name: `Amount, tax ${tax}` });
  // The subtotal carries the currency; the total names it in its label instead.
  const figure = (text: string) =>
    page.getByRole("definition").filter({ hasText: new RegExp(`^${text}$`) });
  const setByHand = page.getByText("Set by hand", { exact: true });
  // For a moment after a drop, the drag library swallows the next click, which a test is quick
  // enough to lose: such a click is repeated until it takes.
  const clickAfterDrag = async (name: string, took: () => Promise<void>) => {
    await expect(async () => {
      await page.getByRole("button", { name }).click();
      await took();
    }).toPass();
  };
  // Counted rather than read off the toast, which may still be up from the save before.
  let saves = 0;
  page.on("response", (response) => {
    saves += Number(response.request().method() === "PATCH" && response.ok());
  });
  const save = async () => {
    const before = saves;
    await clickAfterDrag("Save draft", () =>
      expect.poll(() => saves, { timeout: 2000 }).toBeGreaterThan(before),
    );
  };

  await signIn(page.request, billing);
  await page.goto(`/invoices/${draft}`);

  await test.step("a saved draft opens as it was saved", async () => {
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edit invoice");
    await expectLines("One", "Two", "Three");
    await expect(amount(1)).toHaveValue("15.00");
    await expect(figure("315.00")).toBeVisible();
  });

  await test.step("a new order is forgotten unless saved", async () => {
    await drag(page, grip(2), grip(1));
    await expectLines("Two", "One", "Three");
    await clickAfterDrag("Close", () => expect(page).toHaveURL("/invoices", { timeout: 500 }));
    await page.goto(`/invoices/${draft}`);
    await expectLines("One", "Two", "Three");
  });

  await test.step("a line moves by keyboard", async () => {
    await grip(1).focus();
    await page.keyboard.press("Space");
    await expect(grip(1)).toHaveAttribute("aria-pressed", "true");
    await page.keyboard.press("ArrowDown");
    // What a screen reader is told, which also shows the move has been taken in.
    await expect(page.getByRole("status").filter({ hasText: /over Two/ })).toBeAttached();
    await page.keyboard.press("Space");
    await expectLines("Two", "One", "Three");
  });

  await test.step("a saved order is the order next time", async () => {
    await drag(page, grip(3), grip(1));
    await expectLines("Three", "Two", "One");
    await save();
    await page.reload();
    await expectLines("Three", "Two", "One");
  });

  await test.step("the invoice's label follows its lines", async () => {
    await page.getByRole("button", { name: "Delete line 3" }).click();
    await page.getByRole("button", { name: "Delete line 2" }).click();
    await description(1).fill("Custom Invoice Line");
    await page.getByRole("textbox", { name: "Unit price, line 1" }).fill("19037.5");
    await page.getByRole("button", { name: "Add line" }).click();
    await description(2).fill("Travel");
    await page.getByRole("textbox", { name: "Quantity, line 2" }).fill("1");
    await page.getByRole("textbox", { name: "Unit price, line 2" }).fill("0");
    await expect(page.getByRole("status").filter({ hasText: "labelled as" })).toHaveText(
      "The invoice Billed For will be labelled as: Custom Invoice Line, Travel",
    );
    await expect(amount(1)).toHaveValue("951.88");
  });

  await test.step("a tax can be named freely, and its amount set by hand", async () => {
    await page.getByRole("button", { name: "Add tax" }).click();
    await page.getByRole("combobox", { name: "Tax 2", exact: true }).click();
    await page.keyboard.type("Eco levy");
    await page.getByRole("option", { name: "Use “Eco levy”" }).click();
    await expect(page.getByRole("combobox", { name: "Tax 2", exact: true })).toHaveText(
      "Eco levy",
    );
    await page.getByRole("combobox", { name: "Applies to, tax 2" }).click();
    await page.getByRole("option", { name: "Subtotal", exact: true }).click();
    await amount(2).fill("100.00");
    await amount(2).press("Tab");
    await expect(setByHand).toBeVisible();
    await expect(page.getByText("≈ 0.525 %")).toBeVisible();
  });

  await test.step("the amount can go back to following the rate", async () => {
    await page.getByRole("button", { name: "Calculate from the rate again, tax 2" }).click();
    await expect(setByHand).toHaveCount(0);
    await expect(amount(2)).toHaveValue("99.95");
  });

  await test.step("generated lines move the taxes with the subtotal", async () => {
    await page.getByRole("button", { name: "Generate line items" }).click();
    await expect(page.getByRole("textbox", { name: /^Description, line / })).toHaveCount(3);
    await expect(figure("19,677.50 EUR")).toBeVisible();
    await expect(amount(1)).toHaveValue("983.88");
    await expect(amount(2)).toHaveValue("103.31");
    await expect(figure("20,764.69")).toBeVisible();
  });

  await test.step("the server arrives at the same figures", async () => {
    await save();
    await page.reload();
    await expect(figure("19,677.50 EUR")).toBeVisible();
    await expect(amount(1)).toHaveValue("983.88");
    await expect(amount(2)).toHaveValue("103.31");
    await expect(figure("20,764.69")).toBeVisible();
  });
});
