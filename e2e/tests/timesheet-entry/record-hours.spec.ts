import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { today } from "../../fixtures/data";

// The phone shows a week with a day strip and one card, the desktop a month grid, so the
// steps branch on the layout.
/* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect */
test(
  "a consultant records hours for today and they persist",
  { tag: ["@smoke", "@phone"] },
  async ({ page, newEngagement, isMobile }) => {
    const { consultant, project, line } = await newEngagement();

    const date = new Date(`${today()}T00:00:00Z`);
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...options }).format(date);
    const dayOfMonth = date.getUTCDate();
    const weekday = format({ weekday: "short" });
    const monthYear = format({ month: "long", year: "numeric" });
    const fullDay = format({ weekday: "long", month: "long", day: "numeric" });
    // An ISO week belongs to the year of its Thursday.
    const thursday = new Date(date);
    thursday.setUTCDate(dayOfMonth - ((date.getUTCDay() + 6) % 7) + 3);
    const dayOfYear =
      (thursday.getTime() - Date.UTC(thursday.getUTCFullYear(), 0, 1)) / 86_400_000;
    const week = Math.floor(dayOfYear / 7) + 1;

    const row = page.getByRole("row").filter({ hasText: project.name });
    // The grid's inputs have no date in their name, so today's is found by its position in
    // the month. The phone card holds the only one.
    const hours = isMobile
      ? page.getByRole("spinbutton", { name: "Hours" })
      : row.getByRole("spinbutton", { name: "Hours" }).nth(dayOfMonth - 1);
    const todayChip = page.getByRole("button", {
      name: new RegExp(`^${weekday} ${dayOfMonth} `),
    });
    // Both layouts are in the document and only one of them is shown.
    const visibleText = (text: string) =>
      page.getByText(text, { exact: true }).filter({ visible: true });
    const hint = visibleText(
      "No service lines added yet. Use “Add service line” below to start logging time.",
    );
    const removeLine = page.getByRole("button", { name: "Remove service line" });
    // The phone's bottom bar.
    const monthToDate = page.getByText("Month to date:");

    // 1. Sign in as the consultant and open the timesheet.
    await signIn(page.request, consultant);
    await page.goto("/");
    await expect(page.getByRole("tab", { name: isMobile ? "Week" : "Month" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    await expect(visibleText(isMobile ? `Week ${week}` : monthYear)).toBeVisible();
    await expect(visibleText("Total: 0h")).toBeVisible();
    await expect(hint).toBeVisible();

    // 2. Add the service line.
    await page.getByRole("combobox").filter({ hasText: "Add service line" }).click();
    await page.getByRole("option", { name: `${project.name} — ${line.name}` }).click();
    await expect(hint).toBeHidden();
    if (isMobile) {
      await expect(visibleText(project.name)).toBeVisible();
      await expect(visibleText(line.name)).toBeVisible();
      await expect(hours).toBeVisible();
    } else {
      await expect(row).toContainText(project.name);
      await expect(row).toContainText(line.name);
    }
    await expect(removeLine).toBeVisible();

    // 3. On the phone, show today.
    if (isMobile) {
      await todayChip.click();
      await expect(page.getByRole("heading", { level: 2, name: fullDay })).toBeVisible();
    }

    // 4. Type today's hours without leaving the input.
    await hours.fill("7.5");
    await expect(visibleText("Total: 7.5h")).toBeVisible();
    if (isMobile) {
      await expect(todayChip).toHaveAccessibleName(/ 7\.5h$/);
      await expect(monthToDate).toHaveText("Month to date: 7.5h");
    } else {
      await expect(row.getByRole("cell", { name: "7.5h", exact: true })).toBeVisible();
    }

    // 5. Leave the input, which saves it.
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/time-entries") && response.request().method() === "PUT",
    );
    await hours.press("Tab");
    expect((await saved).status()).toBe(200);
    await expect(hours).toHaveValue("7.5");
    if (isMobile) {
      await expect(monthToDate).toHaveText("Month to date: 7.5h");
    }

    // 6. Reload.
    await page.reload();
    await expect(visibleText("Total: 7.5h")).toBeVisible();
    if (isMobile) {
      await expect(todayChip).toHaveAccessibleName(/ 7\.5h$/);
    } else {
      await expect(row).toBeVisible();
      await expect(hours).toHaveValue("7.5");
    }

    // 7. On the phone, show today again.
    if (isMobile) {
      await todayChip.click();
      await expect(visibleText(project.name)).toBeVisible();
      await expect(visibleText(line.name)).toBeVisible();
      await expect(hours).toHaveValue("7.5");
      await expect(page.getByText("Today:")).toHaveText("Today: 7.5h");
      await expect(monthToDate).toHaveText("Month to date: 7.5h");
    }
  },
);
/* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */
