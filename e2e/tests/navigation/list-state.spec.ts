import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { createCompany, createDraftInvoice, uniqueSuffix } from "../../fixtures/data";

/** The body rows of the list shown; the header is a row too. */
const rowsOf = (page: Page): Locator =>
  page
    .getByRole("table")
    .getByRole("row")
    .filter({ hasNot: page.getByRole("columnheader") });

const close = (page: Page) => page.getByRole("button", { name: "Close", exact: true }).click();

test("a list is shown as it was left after one of its forms", async ({
  page,
  adminApi,
  newAccount,
}) => {
  const prefix = `E2E Paged ${uniqueSuffix()}`;
  // One more than a page, so that the last one in name order is alone on the second.
  const companies = await Promise.all(
    Array.from({ length: 51 }, (_, i) =>
      createCompany(adminApi, { name: `${prefix} ${String(i + 1).padStart(2, "0")}` }),
    ),
  );
  const last = `${prefix} 51`;
  await signIn(page.request, await newAccount(["administrator"]));

  const search = page.getByRole("textbox", { name: "Search by legal or trading name…" });
  const next = page.getByRole("button", { name: "Next" });
  const previous = page.getByRole("button", { name: "Previous" });
  const lastRow = page.getByRole("link", { name: last });
  const rows = rowsOf(page);

  async function expectSecondPage() {
    // A search that applied again on return would go back to page 1 after its delay, so the
    // page only counts as restored once that delay has passed.
    // eslint-disable-next-line playwright/no-wait-for-timeout -- waiting for nothing to happen
    await page.waitForTimeout(600);
    await expect(search).toHaveValue(prefix);
    await expect(rows).toHaveCount(1);
    await expect(lastRow).toBeVisible();
    await expect(previous).toBeEnabled();
  }

  await test.step("go to the second page of a search", async () => {
    await page.goto("/configuration/companies");
    await search.fill(prefix);
    await expect(rows).toHaveCount(50);
    await expect(page.getByText("51 companies")).toBeVisible();
    await next.click();
    await expect(rows).toHaveCount(1);
  });

  await test.step("Close comes back to it", async () => {
    await lastRow.click();
    await close(page);
    await expectSecondPage();
  });

  await test.step("so does the browser's Back", async () => {
    await lastRow.click();
    await expect(page.getByRole("button", { name: "Close", exact: true })).toBeVisible();
    await page.goBack();
    await expectSecondPage();
  });

  await test.step("deleting the page's only row shows the page before", async () => {
    await page.getByRole("button", { name: `Actions for ${last}` }).click();
    await page.getByRole("menuitem", { name: "Delete" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
    await expect(rows).toHaveCount(50);
    await expect(previous).toBeDisabled();
  });

  await test.step("another tab clears it", async () => {
    await page.getByRole("link", { name: "Users", exact: true }).click();
    await page.getByRole("link", { name: "Companies", exact: true }).click();
    await expect(search).toHaveValue("");
    await expect(previous).toBeDisabled();
  });

  await test.step("a form opened by its address closes onto the default list", async () => {
    await page.goto(`/configuration/companies/${companies[0].id}`);
    await close(page);
    await expect(page).toHaveURL("/configuration/companies");
    await expect(search).toHaveValue("");
    await expect(previous).toBeDisabled();
  });
});

test("the users, projects and invoices lists keep their search", async ({
  page,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  const engagement = await newEngagement();
  const billing = await newAccount(["billing"]);
  await createDraftInvoice(await apiFor(billing), engagement);
  // Not listed as the project's manager, so the project shows only with the switch off.
  const everyRole = await newAccount(["administrator", "manager", "billing"]);
  await signIn(page.request, everyRole);

  const rows = rowsOf(page);
  const { name } = engagement.project;

  // The row is clicked rather than its link: a draft has no number, so the link in that cell
  // has no size of its own, and it is stretched over the row to be clicked there.
  // By content, not by count: the empty state is also a single row, and can be on screen while
  // the answer to a search is on its way.
  const expectOnly = (text: string) => expect(rows).toHaveText([new RegExp(text)]);

  async function openAndClose() {
    await rows.click();
    await close(page);
  }

  await test.step("users", async () => {
    await page.goto("/configuration/users");
    const search = page.getByPlaceholder(/^Search/);
    await search.fill(everyRole.fullName);
    await expectOnly(everyRole.fullName);
    await openAndClose();
    await expect(search).toHaveValue(everyRole.fullName);
    await expectOnly(everyRole.fullName);
  });

  await test.step("projects, with the switch", async () => {
    await page.getByRole("link", { name: "Projects", exact: true }).click();
    const search = page.getByRole("textbox", { name: "Search by name…" });
    const mine = page.getByRole("switch", { name: "Only see my projects" });
    await mine.click();
    await search.fill(name);
    await expectOnly(name);
    await openAndClose();
    await expect(search).toHaveValue(name);
    await expect(mine).not.toBeChecked();
    await expectOnly(name);
  });

  await test.step("invoices", async () => {
    await page.getByRole("link", { name: "Invoices", exact: true }).click();
    const search = page.getByRole("textbox", { name: "Search invoices…" });
    await search.fill(name);
    await expectOnly(name);
    await openAndClose();
    await expect(search).toHaveValue(name);
    await expectOnly(name);
  });

  await test.step("leaving a section clears its search", async () => {
    await page.getByRole("link", { name: "Projects", exact: true }).click();
    await expect(page.getByRole("textbox", { name: "Search by name…" })).toHaveValue("");
    await expect(page.getByRole("switch", { name: "Only see my projects" })).toBeChecked();
  });
});
