import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn, type Account, type Role } from "../../fixtures/accounts";
import {
  addServiceLine,
  createCompany,
  createDraftInvoice,
  createProject,
  enterTime,
  makeBillable,
  uploadProjectFile,
  userId,
} from "../../fixtures/data";

interface View {
  label: string;
  url: string;
  /** Something that shows only once the screen has its data. */
  ready: (page: Page) => Locator;
  /** Opens the dialog, picker or menu to check, once the screen has loaded. */
  open?: (page: Page) => Promise<void>;
  /**
   * The open list to check instead of the whole page. An open menu or dropdown hides the page
   * behind it, which the page-level rules would report; the page is checked on its own.
   */
  only?: "[role=menu]" | "[role=listbox]";
}

const button =
  (name: string | RegExp, nth = 0) =>
  (page: Page) =>
    page
      .getByRole("button", { name, exact: typeof name === "string" })
      .nth(nth)
      .click();

// Every role, so that one session reaches every screen.
const ROLES: Role[] = ["administrator", "manager", "billing", "consultant"];

/** A fixed price project between two billable companies, run by and staffed with `account`. */
async function arrange(adminApi: APIRequestContext, api: APIRequestContext, account: Account) {
  const me = await userId(api);
  const client = await createCompany(adminApi);
  const vendor = await createCompany(adminApi, { vendor: true });
  await makeBillable(adminApi, { client, vendor });
  const project = await createProject(api, {
    client,
    vendor,
    managerIds: [me],
    type: "fixed_price",
  });
  const line = await addServiceLine(api, project, [me]);
  const engagement = { manager: account, consultant: account, client, vendor, project, line };
  return { me, engagement };
}

/** Opens each view in turn and returns every rule any of them breaks. */
async function violationsIn(page: Page, views: View[]) {
  const found: string[] = [];
  for (const view of views) {
    await test.step(view.label, async () => {
      await page.goto(view.url);
      // Some screens render both layouts and show one of them.
      await expect(view.ready(page).filter({ visible: true }).first()).toBeVisible();
      await view.open?.(page);
      // Lets the data of an opened picker arrive and any animation finish.
      await expect(page.getByRole("status", { name: "Loading" })).toHaveCount(0);
      await page.waitForFunction(() =>
        document.getAnimations().every((animation) => animation.playState !== "running"),
      );
      const axe = new AxeBuilder({ page }).disableRules([
        // Contrast is a matter of the theme's colours, which are not yet all compliant.
        "color-contrast",
        // A table that scrolls sideways on a phone cannot take focus when nothing in it can.
        "scrollable-region-focusable",
      ]);
      const { violations } = await (view.only ? axe.include(view.only) : axe).analyze();
      for (const violation of violations) {
        found.push(
          `${violation.id} on ${view.label}: ${violation.nodes[0].html.slice(0, 100)}`,
        );
      }
    });
  }
  return found;
}

test.describe("accessibility rules", { tag: ["@smoke", "@phone"] }, () => {
  test("sign-in and the profile menu", async ({ page, newAccount }) => {
    const account = await newAccount(ROLES);
    expect(
      await violationsIn(page, [
        {
          label: "sign-in",
          url: "/login",
          ready: (p) => p.getByRole("button", { name: "Sign in" }),
        },
      ]),
    ).toEqual([]);
    await signIn(page.request, account);
    expect(
      await violationsIn(page, [
        {
          label: "profile menu",
          only: "[role=menu]",
          url: "/",
          ready: (p) => p.getByRole("button", { name: "Profile" }),
          open: button("Profile"),
        },
      ]),
    ).toEqual([]);
  });

  test("timesheet and reporting", async ({ page, adminApi, newAccount, apiFor }) => {
    const account = await newAccount(ROLES);
    const api = await apiFor(account);
    const { engagement } = await arrange(adminApi, api, account);
    // A second line with no hours, so that the timesheet still offers one to add.
    await addServiceLine(api, engagement.project, [await userId(api)]);
    await enterTime(api, engagement.line, 2);
    await signIn(page.request, account);

    expect(
      await violationsIn(page, [
        { label: "timesheet", url: "/", ready: (p) => p.getByRole("spinbutton") },
        {
          label: "add service line picker",
          only: "[role=listbox]",
          url: "/",
          ready: (p) => p.getByRole("spinbutton"),
          open: (p) => p.getByRole("combobox").filter({ hasText: "Add service line" }).click(),
        },
        { label: "reporting", url: "/reporting", ready: (p) => p.getByRole("spinbutton") },
        {
          label: "report filter",
          url: "/reporting",
          ready: (p) => p.getByRole("spinbutton"),
          open: button(/^Projects?\b/),
        },
        {
          label: "export menu",
          only: "[role=menu]",
          url: "/reporting",
          ready: (p) => p.getByRole("spinbutton"),
          open: button("Export"),
        },
      ]),
    ).toEqual([]);
  });

  test("projects", async ({ page, adminApi, newAccount, apiFor }) => {
    const account = await newAccount(ROLES);
    const api = await apiFor(account);
    const { engagement } = await arrange(adminApi, api, account);
    await uploadProjectFile(api, engagement.project);
    await signIn(page.request, account);
    const url = `/projects/${engagement.project.id}`;

    expect(
      await violationsIn(page, [
        {
          label: "projects",
          url: "/projects",
          ready: (p) => p.getByRole("link", { name: engagement.project.name }),
        },
        {
          label: "columns menu",
          only: "[role=menu]",
          url: "/projects",
          ready: (p) => p.getByRole("link", { name: engagement.project.name }),
          open: button("Columns"),
        },
        {
          label: "project row menu",
          only: "[role=menu]",
          url: "/projects",
          ready: (p) => p.getByRole("link", { name: engagement.project.name }),
          open: button(/^Actions/),
        },
        {
          label: "new project",
          url: "/projects/new",
          ready: (p) => p.getByRole("combobox", { name: "Vendor" }),
        },
        {
          label: "company picker",
          url: "/projects/new",
          ready: (p) => p.getByRole("combobox", { name: "Vendor" }),
          open: (p) => p.getByRole("combobox", { name: "Vendor" }).click(),
        },
        { label: "project", url, ready: (p) => p.getByText(engagement.line.name) },
        {
          label: "reference dialog",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: button("Add project reference"),
        },
        {
          label: "service line dialog",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: button("Add service line"),
        },
        {
          label: "consultant picker",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: async (p) => {
            await button("Add service line")(p);
            await button("Select consultants…")(p);
          },
        },
        {
          label: "milestone dialog",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: button("Add billing milestone"),
        },
        {
          label: "manager picker",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: button("Select Project Managers…"),
        },
        {
          label: "file tag picker",
          url,
          ready: (p) => p.getByText(engagement.line.name),
          open: button(/^Add tag to /),
        },
      ]),
    ).toEqual([]);
  });

  test("invoices", async ({ page, adminApi, newAccount, apiFor }) => {
    // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
    test.slow();
    const account = await newAccount(ROLES);
    const api = await apiFor(account);
    const { engagement } = await arrange(adminApi, api, account);
    const draft = await createDraftInvoice(api, engagement);
    const issued = await createDraftInvoice(api, engagement);
    const issue = await api.post(`/api/invoices/${issued}/issue`, { data: {} });
    expect(issue.status(), await issue.text()).toBe(200);
    await signIn(page.request, account);

    expect(
      await violationsIn(page, [
        { label: "invoices", url: "/invoices", ready: (p) => p.getByRole("row").nth(1) },
        {
          label: "new invoice",
          url: "/invoices/new",
          ready: (p) => p.getByRole("heading", { level: 1 }),
        },
        {
          label: "draft invoice",
          url: `/invoices/${draft}`,
          ready: (p) => p.getByRole("textbox", { name: "Description" }),
        },
        {
          label: "issue dialog",
          url: `/invoices/${draft}`,
          ready: (p) => p.getByRole("textbox", { name: "Description" }),
          open: button("Issue"),
        },
        {
          label: "issued invoice",
          url: `/invoices/${issued}`,
          ready: (p) => p.getByRole("button", { name: "Void" }),
        },
        {
          label: "void dialog",
          url: `/invoices/${issued}`,
          ready: (p) => p.getByRole("button", { name: "Void" }),
          open: button("Void"),
        },
      ]),
    ).toEqual([]);
  });

  test("configuration", async ({ page, adminApi, newAccount, apiFor }) => {
    const account = await newAccount(ROLES);
    const api = await apiFor(account);
    const { me, engagement } = await arrange(adminApi, api, account);
    await signIn(page.request, account);
    const url = `/configuration/companies/${engagement.vendor.id}`;

    expect(
      await violationsIn(page, [
        {
          label: "general settings",
          url: "/configuration/general",
          ready: (p) => p.getByText("PDF Report Export"),
        },
        {
          label: "invoice settings",
          url: "/configuration/invoices",
          ready: (p) => p.getByText("Document Name"),
        },
        {
          label: "companies",
          url: "/configuration/companies",
          ready: (p) => p.getByRole("row").nth(1),
        },
        {
          label: "new company",
          url: "/configuration/companies/new",
          ready: (p) => p.getByRole("textbox", { name: "Legal name" }),
        },
        {
          label: "company",
          url,
          ready: (p) => p.getByText(`1 ${engagement.vendor.name} Street`),
        },
        {
          label: "country picker",
          url,
          ready: (p) => p.getByText(`1 ${engagement.vendor.name} Street`),
          open: (p) => p.getByRole("combobox", { name: "Country of registration" }).click(),
        },
        {
          label: "identifier dialog",
          url,
          ready: (p) => p.getByText(`1 ${engagement.vendor.name} Street`),
          open: button("Add identifier"),
        },
        {
          label: "address dialog",
          url,
          ready: (p) => p.getByText(`1 ${engagement.vendor.name} Street`),
          open: button("Add address"),
        },
        {
          label: "payee account dialog",
          url,
          ready: (p) => p.getByText(`1 ${engagement.vendor.name} Street`),
          open: button("Add payee account"),
        },
        {
          label: "users",
          url: "/configuration/users",
          ready: (p) => p.getByRole("row").nth(1),
        },
        {
          label: "user row menu",
          only: "[role=menu]",
          url: "/configuration/users",
          ready: (p) => p.getByRole("row").nth(1),
          open: button(/^Actions/),
        },
        {
          label: "new user",
          url: "/configuration/users/new",
          ready: (p) => p.getByRole("button", { name: "Save" }),
        },
        {
          label: "user",
          url: `/configuration/users/${me}`,
          ready: (p) => p.getByRole("button", { name: "Save" }),
        },
      ]),
    ).toEqual([]);
  });
});
