import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { prefillFromProject } from "@/components/invoices/invoiceForm";
import { InvoiceFormPage } from "@/pages/InvoiceFormPage";
import type { BillingContext, PaymentTerms } from "@/types/invoice";

// Requests never settle: the markup is what the page shows before anything has loaded.
vi.mock("@/api/invoices", () => ({
  listInvoiceProjects: vi.fn(() => new Promise(() => {})),
  getInvoice: vi.fn(() => new Promise(() => {})),
  getBillingContext: vi.fn(() => new Promise(() => {})),
  generateLines: vi.fn(),
  previewInvoicePdf: vi.fn(),
  createInvoice: vi.fn(),
  updateInvoice: vi.fn(),
  deleteInvoice: vi.fn(),
}));

function render(path: string) {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/invoices/new" element={<InvoiceFormPage />} />
        <Route path="/invoices/:invoiceId" element={<InvoiceFormPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("InvoiceFormPage", () => {
  it("titles a new invoice and starts with the project step only", () => {
    const html = render("/invoices/new");
    expect(html).toContain("New invoice");
    expect(html).toContain("Draft");
    expect(html).toContain("Choose a project…");
    expect(html).not.toContain("Line items");
    expect(html).toContain("Save draft");
    expect(html).toMatch(/>Issue</);
    // Preview sits in the action row before Save draft.
    expect(html).toMatch(/>Preview<[\s\S]*>Save draft</);
    expect(html).not.toContain("Delete draft");
    expect(html).not.toContain(">Void<");
  });

  it("titles a saved draft as an edit", () => {
    const html = render("/invoices/abc");
    expect(html).toContain("Edit invoice");
    expect(html).toContain("Delete draft");
  });
});

function billingContext(
  clientTerms: PaymentTerms | null,
  vendorTerms: PaymentTerms | null = null,
): BillingContext {
  return {
    id: "p1",
    name: "Project",
    project_type: "time_and_material",
    status: "active",
    is_active: true,
    currency_code: "EUR",
    currency_minor_unit: 2,
    vendor: {
      id: "v1",
      display_name: "Vendor",
      is_active: true,
      default_payment_terms: vendorTerms,
      addresses: [],
    },
    client: {
      id: "c1",
      display_name: "Client",
      is_active: true,
      default_payment_terms: clientTerms,
      addresses: [],
    },
    payee_accounts: [],
    service_lines: [],
    milestones: [],
    references: [],
  };
}

describe("prefillFromProject payment terms", () => {
  it("prefills payment terms from the client and clears due_date", () => {
    const filled = prefillFromProject(billingContext("net_30", "net_60"));
    expect(filled.payment_terms).toBe("net_30");
    expect(filled.due_date).toBeNull();
  });

  it("clears payment terms and due_date when the client has no default, ignoring vendor default", () => {
    const filled = prefillFromProject(billingContext(null, "net_60"));
    expect(filled.payment_terms).toBeNull();
    expect(filled.due_date).toBeNull();
  });
});
