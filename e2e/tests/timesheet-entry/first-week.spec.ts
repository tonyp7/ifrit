import type { Locator, Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  addServiceLine,
  createCompany,
  createProject,
  deleteServiceLine,
  setProjectStatus,
  userId,
} from "../../fixtures/data";
import { dayOfMonth, fullDay, isoWeek, monthName } from "../../fixtures/dates";

/** Leaves the input, which saves it, and waits for the answer. */
async function save(page: Page, input: Locator) {
  const saved = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/time-entries") && response.request().method() === "PUT",
  );
  await input.press("Tab");
  expect((await saved).status()).toBe(200);
}

test("a consultant's first weeks on the timesheet", async ({
  page,
  context,
  adminApi,
  newAccount,
  apiFor,
}) => {
  const manager = await newAccount(["manager"]);
  const consultant = await newAccount(["consultant"]);
  const managerApi = await apiFor(manager);
  const me = await userId(await apiFor(consultant));
  const client = await createCompany(adminApi);
  const vendor = await createCompany(adminApi, { vendor: true });
  const owned = { client, vendor, managerIds: [await userId(managerApi)] };
  const draft = await createProject(managerApi, { ...owned, status: "draft" });
  await addServiceLine(managerApi, draft, [me]);

  // Both layouts are in the document and only one of them is shown.
  const visible = (text: string) =>
    page.getByText(text, { exact: true }).filter({ visible: true });
  const hint = visible(
    "No service lines added yet. Use “Add service line” below to start logging time.",
  );
  const addLine = page.getByRole("combobox", { name: "Add service line" });
  const next = page.getByRole("button", { name: "Next" });
  const previous = page.getByRole("button", { name: "Previous" });
  const week = page.getByRole("radio", { name: "Week" });
  const month = page.getByRole("radio", { name: "Month" });
  // The phone layout has its own list and its own invitation to add a line.
  const onAPhone = async (check: () => Promise<void>) => {
    const desktop = page.viewportSize() ?? { width: 1280, height: 720 };
    await page.setViewportSize({ width: 390, height: 844 });
    await check();
    await page.setViewportSize(desktop);
  };

  await test.step("a manager who is on no line is offered nothing", async () => {
    await signIn(page.request, manager);
    await page.goto("/");
    await expect(visible("Total: 0h")).toBeVisible();
    await expect(addLine).toHaveCount(0);
    await expect(hint).toHaveCount(0);
  });

  await test.step("nor is a consultant whose only line is on a draft project", async () => {
    await context.clearCookies();
    await signIn(page.request, consultant);
    await page.goto("/");
    await expect(visible("Total: 0h")).toBeVisible();
    await expect(addLine).toHaveCount(0);
    await expect(hint).toHaveCount(0);
    await onAPhone(async () => {
      await expect(visible("Total: 0h")).toBeVisible();
      await expect(addLine).toHaveCount(0);
      await expect(hint).toHaveCount(0);
    });
  });

  const project = await createProject(managerApi, owned);
  const lines = [
    await addServiceLine(managerApi, project, [me]),
    await addServiceLine(managerApi, project, [me]),
  ];
  const [first, second] = lines.sort((a, b) => a.name.localeCompare(b.name));
  const retired = await addServiceLine(managerApi, project, [me]);
  await deleteServiceLine(managerApi, project, retired);
  const closed = await createProject(managerApi, owned);
  await addServiceLine(managerApi, closed, [me]);
  await setProjectStatus(managerApi, closed, "closed");

  await test.step("the invitation waits for the lines to have loaded", async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route("**/api/time-entries/eligible-service-lines", async (route) => {
      await held;
      await route.continue();
    });
    await page.reload();
    await expect(visible("Total: 0h")).toBeVisible();
    await expect(hint).toHaveCount(0);
    release();
    await expect(hint).toBeVisible();
    await expect(addLine).toBeVisible();
    await onAPhone(async () => {
      await expect(hint).toBeVisible();
      await expect(addLine).toBeVisible();
    });
  });

  const option = (line: { name: string }) =>
    page.getByRole("option", { name: `${project.name} — ${line.name}` });
  const rows = page.getByRole("row").filter({ hasText: project.name });
  const hours = (date: Date, line: { name: string }) =>
    page.getByRole("spinbutton", {
      name: `${fullDay(date)}, ${project.name}, ${line.name}: hours`,
    });

  await test.step("only the two workable lines can be added, and sort by name", async () => {
    await addLine.click();
    await expect(option(first)).toBeVisible();
    await expect(option(second)).toBeVisible();
    await expect(page.getByRole("option")).toHaveCount(2);
    await option(second).click();
    await addLine.click();
    await option(first).click();
    await expect(rows).toContainText([first.name, second.name]);
    await expect(hint).toHaveCount(0);
  });

  await test.step("what is typed is brought within range and to half hours", async () => {
    await hours(dayOfMonth(1), first).fill("30");
    await save(page, hours(dayOfMonth(1), first));
    await expect(hours(dayOfMonth(1), first)).toHaveValue("24");
    await hours(dayOfMonth(2), first).fill("3.2");
    await save(page, hours(dayOfMonth(2), first));
    await expect(hours(dayOfMonth(2), first)).toHaveValue("3");
  });

  await test.step("a save that fails puts the old value back", async () => {
    await page.route("**/api/time-entries", (route) => route.abort());
    await hours(dayOfMonth(2), first).fill("5");
    await hours(dayOfMonth(2), first).press("Tab");
    await expect(page.getByText("Failed to save time entry.")).toBeVisible();
    await expect(hours(dayOfMonth(2), first)).toHaveValue("3");
    await page.unroute("**/api/time-entries");
  });

  await test.step("the week of the day in focus is shown, from Monday", async () => {
    for (const line of [second, first]) {
      await hours(dayOfMonth(20), line).fill("2");
      await save(page, hours(dayOfMonth(20), line));
    }
    await hours(dayOfMonth(20), first).focus();
    await week.click();
    const number = isoWeek(dayOfMonth(20));
    await expect(visible(`Week ${number}`)).toBeVisible();
    await expect(page.getByRole("columnheader").nth(1)).toContainText("Mon");
    await expect(rows).toContainText([first.name, second.name]);
    await expect(hours(dayOfMonth(20), first)).toHaveValue("2");

    await next.click();
    await expect(visible(`Week ${isoWeek(dayOfMonth(27))}`)).toBeVisible();
    await previous.click();
    await expect(visible(`Week ${number}`)).toBeVisible();
  });

  await test.step("an added line stays in the period it was added to", async () => {
    await month.click();
    await next.click();
    await expect(visible(monthName(dayOfMonth(1, 1)))).toBeVisible();
    await expect(rows).toHaveCount(0);
    await addLine.click();
    await option(second).click();
    await expect(rows).toHaveCount(1);
    await next.click();
    await expect(visible(monthName(dayOfMonth(1, 2)))).toBeVisible();
    await expect(rows).toHaveCount(0);
  });

  await test.step("stepping back puts a month's last day in focus", async () => {
    await previous.click();
    await previous.click();
    await previous.click();
    await expect(visible(monthName(dayOfMonth(1, -1)))).toBeVisible();
    await week.click();
    await expect(visible(`Week ${isoWeek(dayOfMonth(0))}`)).toBeVisible();
  });
});
