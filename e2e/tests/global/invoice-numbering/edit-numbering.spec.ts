import { expect, test } from "../../../fixtures";
import { signIn } from "../../../fixtures/accounts";
import { createDraftInvoice, makeBillable } from "../../../fixtures/data";

test("an administrator reworks the number format", async ({
  page,
  adminApi,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
  test.slow();

  const engagement = await newEngagement();
  await makeBillable(adminApi, engagement);
  const account = await newAccount(["administrator", "billing"]);
  const api = await apiFor(account);
  const draft = await createDraftInvoice(api, engagement);
  const issued = await api.post(`/api/invoices/${draft}/issue`, { timeout: 45_000 });
  expect(issued.status(), await issued.text()).toBe(200);
  const { number: taken } = (await issued.json()) as { number: string };

  const numbering = async () => {
    const response = await adminApi.get("/api/invoice-numbering");
    expect(response.status()).toBe(200);
    return (await response.json()) as { tokens: unknown[]; next_value: number };
  };
  const saved = await numbering();
  const takenValue = saved.next_value - 1;
  const farAhead = takenValue + 1000;

  // Other cards of this screen have buttons of the same names.
  const card = page.getByRole("group", { name: "Invoice Numbering" });
  const tiles = card.getByRole("group", { name: "Tiles" });
  const tile = (name: string) => tiles.getByRole("button", { name, exact: true });
  const format = card.getByRole("group", { name: "Format" });
  const removes = format.getByRole("button", { name: /^Remove / });
  const labelBox = (place: number) =>
    format.getByRole("textbox", { name: `Label text, part ${place}` });
  const preview = card.getByRole("paragraph").filter({ hasText: "→" });
  const settings = page.getByRole("dialog", { name: "Sequence" });
  const nextNumber = card.getByRole("spinbutton", { name: "Next number" });
  const set = card.getByRole("button", { name: "Set", exact: true });

  /** The chips from first to last, each known by what its remove button takes away. */
  async function expectChips(...names: (string | RegExp)[]) {
    await expect(removes).toHaveCount(names.length);
    for (const [place, name] of names.entries()) {
      await expect(removes.nth(place)).toHaveAccessibleName(name);
    }
  }

  try {
    await signIn(page.request, account);
    await page.goto("/configuration/invoices");

    await test.step("the next number can be moved ahead", async () => {
      await nextNumber.fill(String(farAhead));
      await set.click();
      await expect(page.getByText("Next number set")).toBeVisible();
      // The preview lists this number and the two after it: the first is the one set.
      await expect(preview).toHaveText(new RegExp(`^\\S*${farAhead} → `));
    });

    await test.step("but not onto a number that exists", async () => {
      await nextNumber.fill(String(takenValue));
      await set.click();
      await expect(page.getByText(`The number ${taken} already exists`)).toBeVisible();
      await expect(nextNumber).toHaveValue(String(takenValue));
      expect((await numbering()).next_value).toBe(farAhead);
    });

    await test.step("a second sequence opens the first one's settings", async () => {
      await page.reload();
      await card.getByRole("button", { name: "Reset to default" }).click();
      await expect(removes).toHaveCount(4);
      await tile("Sequence #").click();
      await expect(settings).toBeVisible();
    });

    await test.step("five digits that never restart", async () => {
      await settings.getByRole("radio", { name: "5", exact: true }).click();
      await settings.getByRole("radio", { name: "Never" }).click();
      await expect(settings.getByText(/^Example:/)).toHaveText(
        "Example: 00001, 00002, 00003, ...",
      );
      await page.keyboard.press("Escape");
      await expect(settings).toHaveCount(0);
      await expect(
        format.getByRole("button", { name: "Sequence, 5 digits, never restarts" }),
      ).toBeFocused();
      // The tile that opened these settings added no second sequence. The chips are only
      // within reach once the settings are closed.
      await expect(removes).toHaveCount(4);
      await expect(format).toContainText("Sequence · 5 digits · never restarts");
    });

    await test.step("a format built from nothing", async () => {
      for (let left = 4; left > 0; left--) await removes.first().click();
      await tile("Label").click();
      await page.keyboard.type("A");
      await tile("Year").click();
      await tile("Label").click();
      await page.keyboard.type("B");
      await tile("Sequence #").click();
      await expectChips("Remove A, part 1", "Remove Year", "Remove B, part 3", /Sequence/);
    });

    await test.step("chips move by keyboard", async () => {
      await format.getByRole("button", { name: "Year", exact: true }).press("Alt+ArrowRight");
      await expectChips("Remove A, part 1", "Remove B, part 2", "Remove Year", /Sequence/);
      await labelBox(2).press("Alt+ArrowLeft");
      await expectChips("Remove B, part 1", "Remove A, part 2", "Remove Year", /Sequence/);
      await expect(labelBox(1)).toHaveValue("B");
    });

    await test.step("Backspace at the start of a label removes nothing", async () => {
      await labelBox(1).press("Home");
      await labelBox(1).press("Backspace");
      await expect(labelBox(1)).toHaveValue("B");
      await expect(removes).toHaveCount(4);
    });

    await test.step("applying shows its progress", async () => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/invoice-numbering", async (route) => {
        await held;
        await route.continue();
      });
      await card.getByRole("button", { name: "Apply", exact: true }).click();
      await page
        .getByRole("alertdialog", { name: "Change the invoice numbering?" })
        .getByRole("button", { name: "Apply numbering" })
        .click();
      await expect(card.getByRole("button", { name: "Applying…" })).toBeDisabled();
      release();
      await expect(page.getByText("Invoice numbering applied")).toBeVisible();
    });
  } finally {
    // The format and the counter are shared by the whole instance.
    const format = await adminApi.put("/api/invoice-numbering", {
      data: { tokens: saved.tokens, confirm: true },
    });
    expect(format.status(), await format.text()).toBe(200);
    const counter = await adminApi.put("/api/invoice-numbering/next", {
      data: { next_value: saved.next_value },
    });
    expect(counter.status(), await counter.text()).toBe(200);
  }
});
