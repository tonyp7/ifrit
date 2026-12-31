import type { APIRequestContext } from "@playwright/test";

import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  addAddress,
  addMilestone,
  addPayeeAccount,
  addServiceLine,
  createCompany,
  createDraftInvoice,
  createProject,
  enterTime,
  makeBillable,
  uniqueSuffix,
  userId,
  type Named,
} from "../../fixtures/data";
import { dayOfMonth, isoDay } from "../../fixtures/dates";

/** A month written as the invoice writes a period, counted from the current one. */
const period = (monthsAhead: number) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).formatRange(dayOfMonth(1, monthsAhead), dayOfMonth(0, monthsAhead + 1));

async function read<T>(api: APIRequestContext, url: string): Promise<T> {
  const response = await api.get(url);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as T;
}

test("a billing user prepares a draft from a project", async ({
  page,
  adminApi,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  // Arrange: a vendor with several addresses and accounts, and a client with a trading name.
  const manager = await newAccount(["manager"]);
  const consultant = await newAccount(["consultant"]);
  const managerApi = await apiFor(manager);
  const consultantApi = await apiFor(consultant);
  const tradingName = `E2E Trading ${uniqueSuffix()}`;
  const client = await createCompany(adminApi, { tradingName });
  const vendor = await createCompany(adminApi, { vendor: true });
  await addAddress(adminApi, vendor, "registered", "1 Registered Road");
  await addAddress(adminApi, vendor, "bill_to", "2 Billing Road");
  await addAddress(adminApi, vendor, "postal", "3 Postal Road");
  await addPayeeAccount(adminApi, vendor, { currency: "EUR", name: "Euro account" });
  await addPayeeAccount(adminApi, vendor, { currency: "USD", name: "Dollar account" });
  const managerIds = [await userId(managerApi)];
  const project = await createProject(managerApi, { client, vendor, managerIds });
  const me = await userId(consultantApi);
  const addLine = () => addServiceLine(managerApi, project, [me]);
  const worked = await addLine();
  const alsoWorked = await addLine();
  const idle = await addLine();
  for (const line of [worked, alsoWorked]) {
    await enterTime(consultantApi, line, 8, isoDay(dayOfMonth(1, -1)));
    await enterTime(consultantApi, line, 4, isoDay(dayOfMonth(1)));
  }

  // A second, fixed price project whose only milestone has already been invoiced.
  const billing = await newAccount(["billing"]);
  const billingApi = await apiFor(billing);
  const other = await newEngagement({ type: "fixed_price" });
  await makeBillable(adminApi, other);
  const otherManagerApi = await apiFor(other.manager);
  await addMilestone(otherManagerApi, other.project, "Phase 1", "100");
  const reference = await otherManagerApi.post(
    `/api/projects/${other.project.id}/project-references`,
    { data: { kind: "purchase_order", value: "PO-OTHER" } },
  );
  expect(reference.status(), await reference.text()).toBe(201);
  const earlier = await createDraftInvoice(billingApi, other, {
    lines: [{ description: "Phase 1", quantity: "1", uom: "ea", unit_price: "100" }],
  });
  const issued = await billingApi.post(`/api/invoices/${earlier}/issue`, { timeout: 45_000 });
  expect(issued.status(), await issued.text()).toBe(200);

  const from = page.getByRole("group", { name: "Bill From" });
  const to = page.getByRole("group", { name: "Bill To" });
  const projectSelect = page.getByRole("combobox", { name: "Project" });
  const generate = page.getByRole("button", { name: "Generate line items" });
  const preset = (name: string) =>
    page.getByRole("group", { name: "Period presets" }).getByRole("button", { name });
  const box = (line: Named) => page.getByRole("checkbox", { name: line.name });
  const descriptions = page.getByRole("textbox", { name: /^Description, line / });
  const description = (place: number) =>
    page.getByRole("textbox", { name: `Description, line ${place}` });
  const billedFor = page.getByRole("status").filter({ hasText: "labelled as" });
  const leftOut = page.getByText(`No hours in the period, left out: `);
  const noDueDate = page.getByText(
    "No due date: the invoice has neither payment terms nor a fixed due date.",
  );
  const chooseProject = async (name: string) => {
    await projectSelect.click();
    await page.getByRole("option", { name }).click();
  };

  await signIn(page.request, billing);
  await page.goto("/invoices");
  await page.getByRole("button", { name: "New" }).click();

  await test.step("the form is laid out in five numbered sections", async () => {
    await chooseProject(project.name);
    await expect(page.getByRole("heading", { level: 2 })).toHaveText([
      /^1\s*Project$/,
      /^2\s*References$/,
      /^3\s*Parties$/,
      /^4\s*Payment$/,
      /^5\s*Line items$/,
    ]);
    const group = await page.getByRole("group", { name: "Generate line items" }).boundingBox();
    const lines = await page.getByText("No lines yet.").boundingBox();
    expect(group?.y).toBeLessThan(lines?.y ?? 0);
  });

  await test.step("the client goes by its trading name, and nothing is due yet", async () => {
    await expect(to.getByRole("textbox", { name: "Name" })).toHaveValue(tradingName);
    await expect(noDueDate).toBeVisible();
  });

  await test.step("another of the vendor's addresses can be picked", async () => {
    await expect(from.getByRole("textbox", { name: "Line 1" })).toHaveValue(
      "1 Registered Road",
    );
    await from.getByRole("combobox", { name: "Address" }).click();
    await page.getByRole("option", { name: /3 Postal Road/ }).click();
    await expect(from.getByRole("textbox", { name: "Line 1" })).toHaveValue("3 Postal Road");
  });

  await test.step("the payee details are a copy that can be changed", async () => {
    const accountName = page.getByRole("textbox", { name: "Account name" });
    await expect(accountName).toHaveValue("Euro account");
    await page.getByRole("combobox", { name: "Copy from the vendor's accounts" }).click();
    await page.getByRole("option", { name: /\(USD, primary\)/ }).click();
    await expect(accountName).toHaveValue("Dollar account");
    await accountName.fill("Renamed on the invoice");
    const company = await read<{ payee_accounts: { account_name: string }[] }>(
      adminApi,
      `/api/companies/${vendor.id}`,
    );
    expect(company.payee_accounts.map((account) => account.account_name).sort()).toEqual([
      "Dollar account",
      "Euro account",
    ]);
  });

  await test.step("a picked date replaces the preset", async () => {
    const terms = page.getByRole("combobox", { name: "Payment terms" });
    await terms.click();
    await page.getByRole("option", { name: "Net 30", exact: true }).click();
    await expect(page.getByText("Calculated when the invoice is issued.")).toBeVisible();
    await page.getByRole("button", { name: "Pick a date" }).click();
    await page
      .getByRole("dialog", { name: "Due date" })
      .getByRole("button", { name: /\b15th/ })
      .click();
    await expect(page.getByText("Fixed date", { exact: true })).toBeVisible();
    await expect(terms).toHaveText("No preset");
  });

  await test.step("every service line and last month are offered by default", async () => {
    for (const line of [worked, alsoWorked, idle]) await expect(box(line)).toBeChecked();
    await expect(preset("Last month")).toHaveAttribute("aria-pressed", "true");
    await expect(billedFor).toHaveCount(0);
  });

  await test.step("choosing a period in the panel gives the draft none", async () => {
    await preset("This week").click();
    await page.getByRole("button", { name: "Save draft" }).click();
    await expect(page.getByText("Draft saved")).toBeVisible();
    await expect(page).toHaveURL(/\/invoices\/[0-9a-f-]{36}$/);
    const id = new URL(page.url()).pathname.split("/").at(-1);
    const draft = await read<{ period_start: string | null }>(
      billingApi,
      `/api/invoices/${id}`,
    );
    expect(draft.period_start).toBeNull();
  });

  await test.step("a range edited by hand is no longer a preset", async () => {
    await preset("Last month").click();
    await page.getByRole("button", { name: period(-1) }).click();
    await page
      .getByRole("dialog", { name: "Period" })
      .getByRole("button", { name: /\b15th/ })
      .click();
    await page.keyboard.press("Escape");
    await expect(preset("Last month")).toHaveAttribute("aria-pressed", "false");
  });

  await test.step("generating sets the period, and says what it left out", async () => {
    await preset("Last month").click();
    await generate.click();
    await expect(descriptions).toHaveCount(2);
    await expect(leftOut).toContainText(idle.name);
    await expect(billedFor).toHaveText(
      `The invoice Billed For will be labelled as: ${period(-1)}`,
    );
  });

  await test.step("generating again adds to the lines, whatever was changed", async () => {
    await description(1).fill("Edited by hand");
    await page.getByRole("button", { name: "Add line" }).click();
    await description(3).fill("Travel");
    const second = await description(2).inputValue();
    await preset("This month").click();
    await generate.click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await expect(descriptions).toHaveCount(5);
    await expect(description(1)).toHaveValue("Edited by hand");
    await expect(description(2)).toHaveValue(second);
    await expect(description(3)).toHaveValue("Travel");
    await expect(billedFor).toHaveText(
      `The invoice Billed For will be labelled as: ${period(0)}`,
    );
  });

  await test.step("the note speaks of the latest generation only", async () => {
    await box(idle).click();
    await preset("Last month").click();
    await generate.click();
    await expect(descriptions).toHaveCount(7);
    await expect(leftOut).toHaveCount(0);
  });

  await test.step("another project replaces what came from the first, if confirmed", async () => {
    const confirm = page.getByRole("alertdialog", { name: "Change the project?" });
    await chooseProject(other.project.name);
    await confirm.getByRole("button", { name: "Cancel" }).click();
    await expect(projectSelect).toHaveText(project.name);
    await expect(descriptions).toHaveCount(7);
    await expect(to.getByRole("textbox", { name: "Name" })).toHaveValue(tradingName);

    await chooseProject(other.project.name);
    await confirm.getByRole("button", { name: "Change project" }).click();
    await expect(descriptions).toHaveCount(0);
    await expect(from.getByRole("textbox", { name: "Name" })).toHaveValue(other.vendor.name);
    await expect(to.getByRole("textbox", { name: "Name" })).toHaveValue(other.client.name);
    await expect(page.getByRole("textbox", { name: "Value, reference 1" })).toHaveValue(
      "PO-OTHER",
    );
    await expect(page.getByRole("textbox", { name: "Account name" })).toHaveValue("");
  });

  await test.step("an invoiced milestone is offered again, with no hint", async () => {
    const milestones = page.getByRole("group", { name: "Billing milestones" });
    await expect(milestones.getByRole("checkbox", { name: /Phase 1/ })).not.toBeChecked();
    await expect(milestones).not.toContainText(/invoiced/i);
  });
});

test("pre-fill payment terms from the client company and update on project switch", async ({
  page,
  adminApi,
  newAccount,
  apiFor,
}) => {
  const manager = await newAccount(["manager"]);
  const billing = await newAccount(["billing"]);
  const managerApi = await apiFor(manager);
  const managerId = await userId(managerApi);

  const vendor = await createCompany(adminApi, {
    vendor: true,
    defaultPaymentTerms: "net_60",
  });
  const clientWithTerms = await createCompany(adminApi, {
    defaultPaymentTerms: "net_30",
  });
  const clientWithoutTerms = await createCompany(adminApi, {
    defaultPaymentTerms: null,
  });
  const projectWithTerms = await createProject(managerApi, {
    client: clientWithTerms,
    vendor,
    managerIds: [managerId],
    status: "active",
  });
  const projectWithoutTerms = await createProject(managerApi, {
    client: clientWithoutTerms,
    vendor,
    managerIds: [managerId],
    status: "active",
  });

  await signIn(page.request, billing);
  await page.goto("/invoices/new");
  const projectPicker = page.getByRole("combobox", { name: "Project" });
  const terms = page.getByRole("combobox", { name: "Payment terms" });

  await projectPicker.click();
  await page.getByRole("option", { name: projectWithTerms.name }).click();
  await expect(terms).toHaveText("Net 30");
  await expect(page.getByText("Calculated when the invoice is issued.")).toBeVisible();

  // Switching to a project whose client has no default clears payment terms (never uses vendor's Net 60).
  await projectPicker.click();
  await page.getByRole("option", { name: projectWithoutTerms.name }).click();
  await expect(terms).toHaveText("No preset");
  await expect(page.getByText("No due date", { exact: true })).toBeVisible();
});
