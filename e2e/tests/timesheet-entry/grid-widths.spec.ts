import type { Locator } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  addServiceLine,
  createCompany,
  createProject,
  enterTime,
  uniqueSuffix,
  userId,
} from "../../fixtures/data";
import { dayOfMonth, fullDay, isoDay, monthName } from "../../fixtures/dates";

const width = async (element: Locator) => (await element.boundingBox())?.width ?? 0;

/** How far the grid can be scrolled sideways, in pixels. */
const overflow = (table: Locator) =>
  table.evaluate((element) => {
    const scroller = element.parentElement as HTMLElement;
    return scroller.scrollWidth - scroller.clientWidth;
  });

test("the month grid at different window widths", async ({
  page,
  adminApi,
  newAccount,
  apiFor,
}) => {
  const manager = await newAccount(["manager"]);
  const consultant = await newAccount(["consultant"]);
  const managerApi = await apiFor(manager);
  const consultantApi = await apiFor(consultant);
  const project = await createProject(managerApi, {
    client: await createCompany(adminApi),
    vendor: await createCompany(adminApi, { vendor: true }),
    managerIds: [await userId(managerApi)],
    name: `E2E A project with a name far too long for its column ${uniqueSuffix()}`,
  });
  const line = await addServiceLine(managerApi, project, [await userId(consultantApi)]);

  // The first month from this one that has 31 days.
  const ahead = Number(dayOfMonth(0, 1).getUTCDate() !== 31);
  const first = dayOfMonth(1, ahead);
  await enterTime(consultantApi, line, 12.5, isoDay(first));

  await page.setViewportSize({ width: 1920, height: 900 });
  await signIn(page.request, consultant);
  await page.goto("/");
  await expect(page.getByRole("radio", { name: "Month" })).toBeChecked();
  for (let step = 0; step < ahead; step++) {
    await page.getByRole("button", { name: "Next" }).click();
  }
  await expect(page.getByText(monthName(first)).filter({ visible: true })).toBeVisible();

  const table = page.getByRole("table");
  const headers = table.getByRole("columnheader");
  const nameColumn = headers.first();
  const totalColumn = headers.last();
  const firstDay = headers.nth(1);
  const input = page.getByRole("spinbutton", {
    name: `${fullDay(first)}, ${project.name}, ${line.name}: hours`,
  });
  await expect(input).toHaveValue("12.5");
  await expect(headers).toHaveCount(33);
  const resize = (to: number) => page.setViewportSize({ width: to, height: 900 });
  const narrowestDay = () =>
    headers.evaluateAll((cells) =>
      Math.min(...cells.slice(1, -1).map((day) => day.getBoundingClientRect().width)),
    );
  let wide = 0;

  await test.step("wide: fixed edges, day totals and a long name cut short", async () => {
    expect(await overflow(table)).toBe(0);
    wide = await width(firstDay);
    const body = table.getByRole("row").filter({ hasText: project.name });
    const footer = table.getByRole("row").last();
    for (const fixed of [
      nameColumn,
      firstDay,
      totalColumn,
      body.getByRole("cell").first(),
      body.getByRole("cell").last(),
    ]) {
      await expect(fixed).toHaveCSS("position", "sticky");
    }
    await expect(nameColumn).toHaveText("Timesheet");
    await expect(footer).toContainText("12.5h");
    const name = page.getByTitle(project.name);
    await expect(name).toHaveCSS("text-overflow", "ellipsis");
    expect(await name.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(
      true,
    );
  });

  await test.step("1710: the month still fits, in narrower days", async () => {
    await resize(1710);
    await expect.poll(() => overflow(table)).toBe(0);
    await expect.poll(() => width(firstDay)).toBeLessThan(wide);
    expect(await width(firstDay)).toBeGreaterThan(42);
    expect(await width(firstDay)).toBeLessThan(44);
  });

  await test.step("1470: a narrower first column, days of 36 pixels or more", async () => {
    await resize(1470);
    await expect.poll(() => width(nameColumn)).toBeCloseTo(176, 0);
    expect(await overflow(table)).toBe(0);
    expect(await narrowestDay()).toBeGreaterThanOrEqual(36);
  });

  await test.step("at the narrowest, 12.5 is shown whole", async () => {
    await resize(1446);
    await expect.poll(() => narrowestDay()).toBeLessThan(37);
    const room = await input.evaluate((element: HTMLInputElement) => {
      const style = getComputedStyle(element);
      const pen = document.createElement("canvas").getContext("2d");
      pen!.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return element.clientWidth - pen!.measureText(element.value).width;
    });
    expect(room).toBeGreaterThanOrEqual(0);
  });

  await test.step("1280: the grid scrolls and its edges stay in view", async () => {
    await resize(1280);
    await expect.poll(() => overflow(table)).toBeGreaterThan(0);
    const before = await nameColumn.boundingBox();
    await table.evaluate((element) => {
      const scroller = element.parentElement as HTMLElement;
      scroller.scrollLeft = scroller.scrollWidth;
    });
    // It settles against the edge, a border's width from where it started, while the rest has
    // moved by hundreds of pixels.
    const moved = ((await nameColumn.boundingBox())?.x ?? 0) - (before?.x ?? 0);
    expect(Math.abs(moved)).toBeLessThan(5);
    await expect(nameColumn).toBeInViewport({ ratio: 1 });
    await expect(totalColumn).toBeInViewport({ ratio: 1 });
  });

  await test.step("a week never scrolls", async () => {
    await resize(1710);
    await page.getByRole("radio", { name: "Week" }).click();
    await expect(headers).toHaveCount(9);
    expect(await overflow(table)).toBe(0);
  });
});
