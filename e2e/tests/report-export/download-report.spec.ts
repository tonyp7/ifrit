import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import { enterTime, today } from "../../fixtures/data";

test(
  "a manager downloads the month's report as a PDF",
  { tag: ["@smoke"] },
  async ({ page, newEngagement, apiFor }) => {
    const { manager, consultant, project, line } = await newEngagement();
    const date = today();
    await enterTime(await apiFor(consultant), line, 6, date);

    const day = new Date(`${date}T00:00:00Z`);
    const month = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "long" })
      .format(day)
      .toLowerCase();
    const fileName = `${month}-${day.getUTCFullYear()}.pdf`;

    const row = page.getByRole("row").filter({ hasText: project.name });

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
    await page.getByRole("button", { name: "Export" }).click();
    const menu = page.getByRole("menu", { name: "Export" });
    for (const name of ["Export as PDF", "Export as Excel", "Export as CSV"]) {
      await expect(menu.getByRole("menuitem", { name })).toBeEnabled();
    }
    await expect(menu.getByText("Export as…")).toBeVisible();
    await expect(menu.getByRole("menuitemradio", { name: "Hours" })).toBeChecked();
    await expect(menu.getByRole("menuitemradio", { name: "Days" })).not.toBeChecked();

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
    expect(file.suggestedFilename()).toBe(fileName);
    expect(await file.failure()).toBeNull();
    await expect(page).toHaveURL("/reporting");
    await expect(row).toBeVisible();
  },
);
