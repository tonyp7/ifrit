import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  addServiceLine,
  assignServiceLine,
  enterTime,
  lockDay,
  userId,
  type Named,
} from "../../fixtures/data";
import { dayOfMonth, fullDay, isoDay, monthName, shortDay } from "../../fixtures/dates";

const UNASSIGNED = "This consultant is no longer assigned to this service line — read-only.";
// Locked cells are hatched.
const HATCHED = /gradient/;

const backgroundColor = (cell: Locator) =>
  cell.evaluate((element) => getComputedStyle(element).backgroundColor);

const timePut = (page: Page) =>
  page.waitForRequest(
    (request) => request.url().endsWith("/api/time-entries") && request.method() === "PUT",
  );

test("what a consultant can no longer change", async ({ page, newEngagement, apiFor }) => {
  const { manager, consultant, project, line: a } = await newEngagement();
  const managerApi = await apiFor(manager);
  const consultantApi = await apiFor(consultant);
  const me = await userId(consultantApi);
  const add = () => addServiceLine(managerApi, project, [me]);
  const b = await add();
  const c = await add();
  const d = await add();
  const e = await add();
  const f = await add();

  const first = dayOfMonth(1);
  const second = dayOfMonth(2);
  for (const line of [a, e, f]) {
    await enterTime(consultantApi, line, 8, isoDay(first));
    await enterTime(consultantApi, line, 8, isoDay(second));
  }
  for (const line of [b, c]) await enterTime(consultantApi, line, 8, isoDay(first));
  await lockDay(managerApi, me, c, isoDay(first));
  for (const line of [b, c]) await assignServiceLine(managerApi, project, line, []);

  const row = (line: Named) => page.getByRole("row").filter({ hasText: line.name });
  const hours = (line: Named, date: Date) =>
    page.getByRole("spinbutton", {
      name: `${fullDay(date)}, ${project.name}, ${line.name}: hours`,
    });
  const cell = (line: Named, date: Date) =>
    row(line)
      .getByRole("cell")
      .filter({ has: hours(line, date) });
  const remove = (line: Named) =>
    page.getByRole("button", {
      name: `Remove service line: ${project.name}, ${line.name}`,
    });
  const dialog = page.getByRole("alertdialog", { name: "Remove service line?" });
  const confirm = dialog.getByRole("button", { name: "Remove" });

  await signIn(page.request, consultant);
  await page.goto("/");

  await test.step("a line one was removed from keeps its hours, greyed", async () => {
    await expect(hours(b, first)).toHaveValue("8");
    await expect(hours(b, first)).toBeDisabled();
    await expect(hours(b, first)).toHaveAttribute("title", UNASSIGNED);
    await expect(cell(b, first)).not.toHaveCSS(
      "background-color",
      await backgroundColor(cell(a, first)),
    );
  });

  await test.step("a locked day shows as locked, assigned or not", async () => {
    await expect(hours(c, first)).toBeDisabled();
    await expect(cell(c, first)).toHaveCSS("background-image", HATCHED);
    await expect(hours(c, first)).not.toHaveAttribute("title", UNASSIGNED);
  });

  await test.step("a line with nothing on it is removed at once", async () => {
    let saves = 0;
    page.on("request", (request) => {
      saves += Number(request.method() === "PUT");
    });
    await page.getByRole("combobox", { name: "Add service line" }).click();
    await page.getByRole("option", { name: `${project.name} — ${d.name}` }).click();
    await remove(d).click();
    await expect(row(d)).toHaveCount(0);
    await expect(dialog).toHaveCount(0);
    expect(saves).toBe(0);
  });

  await test.step("removing logged time asks first, and can be cancelled", async () => {
    await remove(a).click();
    await expect(dialog).toContainText(monthName(first));
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(hours(a, first)).toHaveValue("8");
  });

  await test.step("confirming clears both days in one save", async () => {
    await remove(a).click();
    const sent = timePut(page);
    await confirm.click();
    expect((await sent).postDataJSON()).toEqual(
      [first, second].map((date) => ({
        service_line_id: a.id,
        date: isoDay(date),
        hours: "0",
      })),
    );
    await expect(row(a)).toHaveCount(0);
  });

  await test.step("a day locked meanwhile refuses the edit and says why", async () => {
    await lockDay(managerApi, me, e, isoDay(first));
    await hours(e, first).fill("3");
    await hours(e, first).press("Tab");
    await expect(page.getByText(`${shortDay(first)} is locked`)).toBeVisible();
    await expect(page.getByText("Your change was not saved. It stays at 8h.")).toBeVisible();
    await expect(hours(e, first)).toHaveValue("8");
    await expect(hours(e, first)).toBeDisabled();
    await expect(cell(e, first)).toHaveCSS("background-image", HATCHED);
  });

  await test.step("a day locked during a removal keeps the line", async () => {
    await remove(f).click();
    await expect(dialog).toBeVisible();
    await lockDay(managerApi, me, f, isoDay(first));
    await confirm.click();
    await expect(
      page.getByText(
        "Some time for this service line couldn't be cleared because it's since been locked. The service line remains visible.",
      ),
    ).toBeVisible();
    await expect(hours(f, second)).toHaveValue("");
    await expect(hours(f, first)).toHaveValue("8");
    await expect(hours(f, first)).toBeDisabled();
    await expect(remove(f)).toBeDisabled();
  });
});
