import { stat } from "node:fs/promises";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { enterTime, today } from "../../fixtures/data";

test(
  "a manager exports the month's report",
  { tag: ["@smoke"] },
  async ({ page, newEngagement, apiFor }) => {
    const { manager, consultant, project, line } = await newEngagement();
    const date = today();
    await enterTime(await apiFor(consultant), line, 6, date);

    const day = new Date(`${date}T00:00:00Z`);
    const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" })
      .format(day)
      .toLowerCase();
    const fileStem = `${month}-${day.getUTCFullYear()}`;

    const row = page.getByRole("row").filter({ hasText: project.name });

    const exportRequests: URL[] = [];
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname === "/api/time-entries/report/export") exportRequests.push(url);
    });
    const exportButton = page.getByRole("button", { name: "Export" });
    const menu = page.getByRole("menu", { name: "Export" });
    const hoursUnit = menu.getByRole("menuitemradio", { name: "Hours" });
    const daysUnit = menu.getByRole("menuitemradio", { name: "Days" });

    // 1. As the manager, open the report.
    await signIn(page.request, manager);
    await page.goto("/");
    await page.getByRole("link", { name: "Reporting" }).click();
    await expect(page).toHaveURL("/reporting");
    await expect(page.getByRole("radio", { name: "Month" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(row).toContainText(line.name);
    await expect(row).toContainText(consultant.fullName);
    await expect(page.getByText("Total: 6h")).toBeVisible();

    // 2. Open the export menu.
    await exportButton.click();
    for (const name of ["Export as PDF", "Export as Excel", "Export as CSV"]) {
      await expect(menu.getByRole("menuitem", { name })).toBeEnabled();
    }
    await expect(menu.getByText("Export as…")).toBeVisible();
    await expect(hoursUnit).toBeChecked();
    await expect(daysUnit).not.toBeChecked();

    // 3. Export as PDF.
    const download = page.waitForEvent("download");
    const exported = page.waitForResponse((response) =>
      response.url().includes("/api/time-entries/report/export"),
    );
    await menu.getByRole("menuitem", { name: "Export as PDF" }).click();
    const response = await exported;
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/pdf");
    const file = await download;
    expect(file.suggestedFilename()).toBe(`${fileStem}.pdf`);
    expect(await file.failure()).toBeNull();
    await expect(page).toHaveURL("/reporting");
    await expect(row).toBeVisible();

    // 4. Choose days: the menu stays open and nothing is exported yet.
    await exportButton.click();
    await daysUnit.click();
    await expect(daysUnit).toBeChecked();
    await expect(hoursUnit).not.toBeChecked();
    await expect(menu).toBeVisible();
    expect(exportRequests).toHaveLength(1);

    // 5. Export as Excel, in days.
    const workbook = page.waitForEvent("download");
    await menu.getByRole("menuitem", { name: "Export as Excel" }).click();
    const excel = await workbook;
    expect(excel.suggestedFilename()).toBe(`${fileStem}.xlsx`);
    expect((await stat(await excel.path())).size).toBeGreaterThan(0);
    expect(exportRequests[1].searchParams.get("unit")).toBe("days");

    // 6. An export that fails says so and leaves the screen as it was.
    await page.route("**/api/time-entries/report/export**", (route) => route.abort());
    await exportButton.click();
    await menu.getByRole("menuitem", { name: "Export as CSV" }).click();
    await expect(page.getByText("Failed to export.")).toBeVisible();
    await expect(exportButton).toBeEnabled();
    await expect(page).toHaveURL("/reporting");
    await expect(row).toBeVisible();
    await expect(page.getByText("Total: 6h")).toBeVisible();

    // 7. Leave the screen and come back: hours is selected again.
    await page.getByRole("link", { name: "Timesheet" }).click();
    await expect(page).toHaveURL("/");
    await page.getByRole("link", { name: "Reporting" }).click();
    await expect(row).toBeVisible();
    await exportButton.click();
    await expect(hoursUnit).toBeChecked();
    await expect(daysUnit).not.toBeChecked();
  },
);
