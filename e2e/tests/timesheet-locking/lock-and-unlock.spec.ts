import type { Page, Response } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { forwardedHeaders, randomClientAddress } from "../../fixtures/client";
import { enterTime, today } from "../../fixtures/data";

const isPut = (path: string) => (response: Response) =>
  response.url().endsWith(path) && response.request().method() === "PUT";

// The phone shows a week with a day strip and one card, the desktop a month grid, so the
// steps branch on the layout.
/* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect */
test(
  "a locked service line cannot be edited by the consultant until it is unlocked",
  { tag: ["@smoke", "@phone"] },
  async ({
    page,
    browser,
    newEngagement,
    apiFor,
    viewport,
    isMobile,
    hasTouch,
    userAgent,
  }) => {
    const { manager, consultant, project, line } = await newEngagement();
    const date = today();
    await enterTime(await apiFor(consultant), line, 6, date);

    const day = new Date(`${date}T00:00:00Z`);
    const dayOfMonth = day.getUTCDate();
    const daysInMonth = new Date(
      Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 0),
    ).getUTCDate();
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
    }).format(day);

    function timesheet(view: Page) {
      const row = view.getByRole("row").filter({ hasText: project.name });
      const allHours = isMobile
        ? view.getByRole("spinbutton", { name: "Hours" })
        : row.getByRole("spinbutton", { name: "Hours" });
      return {
        row,
        // The grid's inputs have no date in their name, so a day is found by its position
        // in the month. The phone card holds the only one.
        hours: isMobile ? allHours : allHours.nth(dayOfMonth - 1),
        // Some day of the month other than today, for the grid only.
        emptyDay: allHours.nth(dayOfMonth === 1 ? 1 : 0),
        disabledDays: row.getByRole("spinbutton", { name: "Hours", disabled: true }),
        lock: view.getByRole("button", { name: "Lock service line", exact: true }),
        unlock: view.getByRole("button", { name: "Unlock service line" }),
        remove: view.getByRole("button", { name: "Remove service line" }),
      };
    }

    async function showToday(view: Page) {
      if (isMobile) {
        await view
          .getByRole("button", { name: new RegExp(`^${weekday} ${dayOfMonth} `) })
          .click();
      }
    }

    const asManager = timesheet(page);

    // 1. As the manager, open the report.
    await signIn(page.request, manager);
    await page.goto("/reporting");
    await showToday(page);
    if (isMobile) {
      // Both layouts are in the document and only one of them is shown.
      for (const name of [project.name, line.name, consultant.fullName]) {
        await expect(
          page.getByText(name, { exact: true }).filter({ visible: true }),
        ).toBeVisible();
      }
    } else {
      await expect(asManager.row).toContainText(project.name);
      await expect(asManager.row).toContainText(line.name);
      await expect(asManager.row).toContainText(consultant.fullName);
    }
    await expect(asManager.hours).toHaveValue("6");
    await expect(asManager.lock).toBeVisible();

    // 2. As the manager, lock the line.
    const locked = page.waitForResponse(isPut("/api/time-entries/lock"));
    await asManager.lock.click();
    expect((await locked).status()).toBe(200);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(asManager.unlock).toBeVisible();
    await expect(asManager.hours).toHaveValue("6");
    await expect(asManager.hours).toBeDisabled();
    if (!isMobile) {
      await expect(asManager.disabledDays).toHaveCount(daysInMonth);
    }

    // 3. As the consultant, open the timesheet.
    // A context made here takes on the test's options; the manager's session is cleared out
    // explicitly, and it gets a client address of its own.
    const consultantContext = await browser.newContext({
      storageState: { cookies: [], origins: [] },
      extraHTTPHeaders: forwardedHeaders(randomClientAddress()),
      viewport,
      isMobile,
      hasTouch,
      userAgent,
    });
    const other = await consultantContext.newPage();
    const asConsultant = timesheet(other);
    await signIn(other.request, consultant);
    await other.goto("/");
    await showToday(other);
    await expect(asConsultant.hours).toHaveValue("6");
    await expect(asConsultant.hours).toBeDisabled();
    if (!isMobile) {
      await expect(asConsultant.disabledDays).toHaveCount(daysInMonth);
    }
    await expect(asConsultant.remove).toBeDisabled();
    await expect(asConsultant.remove).toHaveAccessibleDescription(
      "Can't remove — time logged for this period has been locked.",
    );
    await expect(asConsultant.lock).toHaveCount(0);
    await expect(asConsultant.unlock).toHaveCount(0);

    // 4. As the manager, unlock the line.
    const unlocked = page.waitForResponse(isPut("/api/time-entries/lock"));
    await asManager.unlock.click();
    expect((await unlocked).status()).toBe(200);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(asManager.lock).toBeVisible();
    await expect(asManager.hours).toBeEnabled();
    await expect(asManager.hours).toHaveValue("6");
    if (!isMobile) {
      await expect(asManager.emptyDay).toBeEnabled();
      await expect(asManager.emptyDay).toHaveValue("");
    }

    // 5. As the consultant, reload.
    await other.reload();
    await showToday(other);
    await expect(asConsultant.hours).toBeEnabled();
    await expect(asConsultant.hours).toHaveValue("6");
    await expect(asConsultant.remove).toBeEnabled();

    // 6. As the consultant, change today's hours.
    await asConsultant.hours.fill("8");
    const saved = other.waitForResponse(isPut("/api/time-entries"));
    await asConsultant.hours.press("Tab");
    expect((await saved).status()).toBe(200);
    await other.reload();
    await showToday(other);
    await expect(asConsultant.hours).toHaveValue("8");

    await consultantContext.close();
  },
);
/* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */
