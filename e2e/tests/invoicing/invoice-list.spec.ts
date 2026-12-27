import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  addServiceLine,
  createDraftInvoice,
  createProject,
  makeBillable,
  uniqueSuffix,
  userId,
  type Engagement,
} from "../../fixtures/data";
import { dayOfMonth, isoDay } from "../../fixtures/dates";

test(
  "a billing user finds invoices in the list",
  { tag: ["@smoke"] },
  async ({ page, context, adminApi, newAccount, newEngagement, apiFor }) => {
    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    const billing = await newAccount(["billing"]);
    const api = await apiFor(billing);
    const managerApi = await apiFor(engagement.manager);
    const another = async (): Promise<Engagement> => {
      const project = await createProject(managerApi, {
        client: engagement.client,
        vendor: engagement.vendor,
        managerIds: [await userId(managerApi)],
      });
      const line = await addServiceLine(managerApi, project, []);
      return { ...engagement, project, line };
    };
    const line = (description: string) => ({
      lines: [{ description, quantity: "1", uom: "hours", unit_price: "80" }],
    });
    const preset = await createDraftInvoice(api, engagement, line("Preset work"));
    await createDraftInvoice(api, engagement, {
      ...line("Dated work"),
      payment_terms: null,
      due_date: isoDay(dayOfMonth(1, 2)),
    });
    const other = await another();
    await createDraftInvoice(api, other);
    // More than a page of them, so that there is a second page to search from.
    const filler = await another();
    await Promise.all(Array.from({ length: 51 }, () => createDraftInvoice(api, filler)));

    const { name } = engagement.project;
    const table = page.getByRole("table");
    const headers = table.getByRole("columnheader");
    // The header is a row too.
    const rows = table.getByRole("row").filter({ hasNot: page.getByRole("columnheader") });
    const search = page.getByRole("textbox", { name: "Search invoices…" });
    const columns = page.getByRole("button", { name: "Columns" });
    const column = (label: string) => page.getByRole("menuitemcheckbox", { name: label });
    const fixed = ["Number", "Status", "Project", "Client", "Billed for", "Created", "Total"];

    await test.step("only the billing role gets in", async () => {
      await page.goto("/invoices");
      await expect(page).toHaveURL("/login");
      await signIn(page.request, await newAccount(["administrator", "manager"]));
      await page.goto("/invoices");
      await expect(page).toHaveURL("/");
      await context.clearCookies();
      await signIn(page.request, billing);
    });

    await test.step("a search starts again from the first page", async () => {
      await page.goto("/invoices");
      const previous = page.getByRole("button", { name: "Previous" });
      await page.getByRole("button", { name: "Next" }).click();
      await expect(previous).toBeEnabled();
      await search.fill(name);
      await expect(rows).toHaveCount(2);
      await expect(previous).toBeDisabled();
    });

    await test.step("a draft has no number, and a control that names it", async () => {
      const link = rows.getByRole("link", { name: `Edit invoice for ${name}` });
      await expect(link).toHaveCount(2);
      await expect(rows.first().getByRole("cell").first()).toHaveText("");
    });

    await test.step("Issued and Due can be shown, without fetching again", async () => {
      let fetches = 0;
      page.on("request", (request) => {
        fetches += Number(new URL(request.url()).pathname === "/api/invoices");
      });
      await columns.click();
      await column("Issued").click();
      await column("Due").click();
      await expect(column("Due")).toBeChecked();
      await page.keyboard.press("Escape");
      await expect(headers).toHaveText([...fixed, "Issued", "Due", "Actions"]);
      expect(fetches).toBe(0);
    });

    await test.step("a draft's preset due date is named, not dated", async () => {
      await expect(rows.filter({ hasText: "Preset work" })).toContainText("Net 30");
    });

    await test.step("the project filter keeps one project's invoices", async () => {
      await search.fill("");
      await page.getByRole("button", { name: "Project", exact: true }).first().click();
      await page.getByRole("option", { name: other.project.name }).click();
      await page.keyboard.press("Escape");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(other.project.name);
    });

    await test.step("a search that matches nothing says so", async () => {
      await search.fill(`nothing-${uniqueSuffix()}`);
      await expect(page.getByText("No invoices yet")).toBeVisible();
    });

    await test.step("the chosen columns are forgotten on leaving", async () => {
      await page.getByRole("link", { name: "Timesheet" }).click();
      await expect(page).toHaveURL("/");
      await page.getByRole("link", { name: "Invoices" }).click();
      await expect(headers).toHaveText([...fixed, "Actions"]);
    });

    await test.step("a draft's menu, and the draft opened from its row", async () => {
      await search.fill(name);
      await expect(rows).toHaveCount(2);
      const row = rows.filter({ hasText: "Preset work" });
      await row.getByRole("button", { name: /^Actions for / }).click();
      await expect(page.getByRole("menuitem")).toHaveText(["Edit", "Duplicate", "Delete"]);
      await expect(page.getByRole("separator")).toHaveCount(1);
      await page.keyboard.press("Escape");
      // The link has no text, so no size of its own to click: its overlay covers the row.
      await row.click();
      await expect(page).toHaveURL(`/invoices/${preset}`);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Edit invoice");
    });
  },
);
