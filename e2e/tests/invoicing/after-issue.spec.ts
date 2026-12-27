import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";
import {
  createDraftInvoice,
  makeBillable,
  setProjectStatus,
  type Engagement,
} from "../../fixtures/data";

const NOT_ACTIVE = "This invoice cannot be issued because its project is not Active.";
const NOT_A_DRAFT = "Only a draft invoice can be changed or deleted";

test("what happens to a draft when others act on it", async ({
  page,
  adminApi,
  newAccount,
  newEngagement,
  apiFor,
}) => {
  // Issuing converts a PDF, one invoice at a time, so it may wait behind other tests.
  test.slow();

  const billing = await newAccount(["billing"]);
  const api = await apiFor(billing);
  const billable = async () => {
    const engagement = await newEngagement();
    await makeBillable(adminApi, engagement);
    return engagement;
  };
  const a = await billable();
  const b = await billable();
  const c = await billable();
  const asManagerOf = (engagement: Engagement) => apiFor(engagement.manager);
  const draftOf = (engagement: Engagement, description: string) =>
    createDraftInvoice(api, engagement, {
      lines: [{ description, quantity: "1", uom: "hours", unit_price: "80" }],
    });
  const issue = async (id: string) => {
    const issued = await api.post(`/api/invoices/${id}/issue`, { timeout: 45_000 });
    expect(issued.status(), await issued.text()).toBe(200);
  };
  const ofB = await draftOf(b, "Work for B");
  const openWhenIssued = await draftOf(c, "Issued while open");
  const listedWhenIssued = await draftOf(c, "Issued while listed");
  const deleted = await draftOf(c, "To be deleted");

  const heading = page.getByRole("heading", { level: 1 });
  const saveDraft = page.getByRole("button", { name: "Save draft" });
  const issueButton = page.getByRole("button", { name: "Issue", exact: true });
  const description = page.getByRole("textbox", { name: "Description, line 1" });
  const generateGroup = page.getByRole("group", { name: "Generate line items" });
  const information = page.getByRole("heading", { name: "Information" });

  await signIn(page.request, billing);

  await test.step("a save refused for its project keeps what was typed", async () => {
    await page.goto("/invoices/new");
    await page.getByRole("combobox", { name: "Project" }).click();
    await page.getByRole("option", { name: a.project.name }).click();
    await page.getByRole("button", { name: "Add line" }).click();
    await description.fill("Typed by hand");
    await page.getByRole("textbox", { name: "Quantity, line 1" }).fill("1");
    await page.getByRole("textbox", { name: "Unit price, line 1" }).fill("10");
    await setProjectStatus(await asManagerOf(a), a.project, "closed");
    const refused = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/invoices") && response.request().method() === "POST",
    );
    await saveDraft.click();
    const response = await refused;
    expect(response.status()).toBe(409);
    const { detail } = (await response.json()) as { detail: string };
    await expect(page.getByText(detail)).toBeVisible();
    await expect(description).toHaveValue("Typed by hand");
  });

  await test.step("a draft of a closed project can be saved but not issued", async () => {
    await setProjectStatus(await asManagerOf(b), b.project, "closed");
    await page.goto(`/invoices/${ofB}`);
    await expect(page.getByText(NOT_ACTIVE)).toBeVisible();
    await expect(issueButton).toBeDisabled();
    await saveDraft.click();
    await expect(page.getByText("Draft saved")).toBeVisible();
  });

  await test.step("reopened, it is issued and shows as issued invoices do", async () => {
    await setProjectStatus(await asManagerOf(b), b.project, "active");
    await page.reload();
    await expect(page.getByText(NOT_ACTIVE)).toHaveCount(0);
    await issueButton.click();
    await page
      .getByRole("alertdialog", { name: "Issue this invoice?" })
      .getByRole("button", { name: "Issue", exact: true })
      .click();
    const toast = page.getByText(/^Invoice .+ issued$/);
    await expect(toast).toBeVisible({ timeout: 45_000 });
    const number = (await toast.innerText()).replace(/^Invoice (.+) issued$/, "$1");
    await expect(heading).toContainText(number);
    await expect(page.getByText("Issued", { exact: true })).toBeVisible();
    await expect(generateGroup).toHaveCount(0);
    await expect(information).toHaveCount(0);
  });

  await test.step("saving a draft issued meanwhile shows what it now is", async () => {
    await page.goto(`/invoices/${openWhenIssued}`);
    await expect(description).toBeEnabled();
    await issue(openWhenIssued);
    await saveDraft.click();
    await expect(page.getByText(NOT_A_DRAFT)).toBeVisible();
    await expect(description).toBeDisabled();
    await expect(saveDraft).toHaveCount(0);
  });

  const rows = page.getByRole("row");
  const row = (work: string) => rows.filter({ hasText: work });
  const choose = async (work: string, item: string) => {
    await row(work)
      .getByRole("button", { name: /^Actions for / })
      .click();
    await page.getByRole("menuitem", { name: item }).click();
  };
  const confirmation = page.getByRole("alertdialog", {
    name: `Delete the draft for ${c.project.name}?`,
  });
  const confirm = confirmation.getByRole("button", { name: "Delete" });

  await test.step("deleting a row issued meanwhile says why and reloads", async () => {
    await page.goto("/invoices");
    await page.getByRole("textbox", { name: "Search invoices…" }).fill(c.project.name);
    // The search's own results must be in before the draft is issued behind the list's back.
    await expect(page.getByText("3 invoices", { exact: true })).toBeVisible();
    await expect(row("Issued while listed")).toContainText("Draft");
    await issue(listedWhenIssued);
    await choose("Issued while listed", "Delete");
    await confirm.click();
    await expect(page.getByText(NOT_A_DRAFT)).toBeVisible();
    await expect(confirmation).toHaveCount(0);
    await expect(row("Issued while listed")).toContainText("Issued");
  });

  await test.step("a deleted draft is gone", async () => {
    await choose("To be deleted", "Delete");
    await confirm.click();
    await expect(page.getByText("Draft deleted")).toBeVisible();
    await expect(row("To be deleted")).toHaveCount(0);
    expect((await api.get(`/api/invoices/${deleted}`)).status()).toBe(404);
  });
});
