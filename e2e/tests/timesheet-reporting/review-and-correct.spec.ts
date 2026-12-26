import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { addServiceLine, enterTime, today, userId } from "../../fixtures/data";

// The phone shows a week with a day strip and one card per line, the desktop a month grid,
// so the steps branch on the layout.
/* eslint-disable playwright/no-conditional-in-test, playwright/no-conditional-expect */
test(
  "a manager views, filters and edits a consultant's hours",
  { tag: ["@smoke", "@phone"] },
  async ({ page, newEngagement, newAccount, apiFor, isMobile }) => {
    const { manager, consultant, project, line } = await newEngagement();
    // A second consultant on a second line, so that the filter has something to hide.
    const second = await newAccount(["consultant"]);
    const secondId = await userId(await apiFor(second));
    const secondLine = await addServiceLine(await apiFor(manager), project, [secondId]);
    const date = today();
    await enterTime(await apiFor(consultant), line, 6, date);

    const day = new Date(`${date}T00:00:00Z`);
    const dayOfMonth = day.getUTCDate();
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
    }).format(day);

    const row = page.getByRole("row").filter({ hasText: consultant.fullName });
    const secondRow = page.getByRole("row").filter({ hasText: second.fullName });
    // The grid's inputs have no date in their name, so today's is found by its position in
    // the month. The phone cards cannot tie an input to a consultant, so it is only read or
    // changed while the list is filtered to one consultant.
    const hours = isMobile
      ? page.getByRole("spinbutton", { name: "Hours" })
      : row.getByRole("spinbutton", { name: "Hours" }).nth(dayOfMonth - 1);
    // Both layouts are in the document and only one of them is shown.
    const visibleText = (text: string) =>
      page.getByText(text, { exact: true }).filter({ visible: true });

    async function showToday() {
      if (isMobile) {
        await page
          .getByRole("button", { name: new RegExp(`^${weekday} ${dayOfMonth} `) })
          .click();
      }
    }

    async function filterToConsultant() {
      await page.getByRole("button", { name: "Consultants", exact: true }).click();
      const filtered = page.waitForResponse((response) =>
        response.url().includes("/api/time-entries/report?"),
      );
      await page.getByRole("option", { name: consultant.fullName }).click();
      // The rows that arrive would replace anything typed before them.
      await filtered;
      await page.keyboard.press("Escape");
      await expect(
        page.getByRole("button", { name: "Consultants 1", exact: true }),
      ).toBeVisible();
      await expect(visibleText(second.fullName)).toHaveCount(0);
      await expect(visibleText(secondLine.name)).toHaveCount(0);
    }

    // 1. As the manager, open the report.
    await signIn(page.request, manager);
    await page.goto("/");
    await page.getByRole("link", { name: "Reporting" }).click();
    await showToday();
    await expect(page).toHaveURL("/reporting");
    await expect(page.getByRole("switch", { name: "Only see my projects" })).toBeChecked();
    for (const name of [
      "Consultants",
      "Projects",
      "Service Lines",
      "Project Status",
      "Export",
    ]) {
      await expect(page.getByRole("button", { name, exact: true })).toBeVisible();
    }
    await expect(visibleText("Total: 6h")).toBeVisible();
    if (isMobile) {
      for (const name of [line.name, consultant.fullName]) {
        await expect(visibleText(name)).toBeVisible();
      }
      await expect(visibleText(secondLine.name)).toBeVisible();
      await expect(visibleText(second.fullName)).toBeVisible();
    } else {
      await expect(row).toHaveCount(1);
      await expect(row).toContainText(project.name);
      await expect(row).toContainText(line.name);
      await expect(hours).toHaveValue("6");
      await expect(secondRow).toHaveCount(1);
      await expect(secondRow).toContainText(project.name);
      await expect(secondRow).toContainText(secondLine.name);
    }
    await expect(page.getByRole("button", { name: "Remove service line" })).toHaveCount(0);

    // 2. Filter on the first consultant.
    await filterToConsultant();
    await expect(visibleText(consultant.fullName)).toBeVisible();
    await expect(visibleText(line.name)).toBeVisible();
    await expect(visibleText("Total: 6h")).toBeVisible();

    // 3. Change today's hours without leaving the input.
    await hours.fill("7.5");
    await expect(visibleText("Total: 7.5h")).toBeVisible();

    // 4. Leave the input, which saves it.
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/time-entries") && response.request().method() === "PUT",
    );
    await hours.press("Tab");
    expect((await saved).status()).toBe(200);
    await expect(hours).toHaveValue("7.5");

    // 5. Reload.
    await page.reload();
    await showToday();
    await expect(page.getByRole("button", { name: "Consultants", exact: true })).toBeVisible();
    await expect(visibleText(second.fullName)).toBeVisible();
    await expect(visibleText("Total: 7.5h")).toBeVisible();
    if (!isMobile) {
      await expect(hours).toHaveValue("7.5");
    }

    // 6. On the phone, filter again to read the saved hours.
    if (isMobile) {
      await filterToConsultant();
      await expect(hours).toHaveValue("7.5");
    }
  },
);
/* eslint-enable playwright/no-conditional-in-test, playwright/no-conditional-expect */
