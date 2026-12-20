// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";

import { InvoiceFormPage } from "@/pages/InvoiceFormPage";

const api = vi.hoisted(() => ({ getIssuePreview: vi.fn() }));

// The invoice itself never loads: what is under test is the hand-off from a saved new invoice
// to its own address, where the issue confirmation opens once and the hand-off is forgotten.
vi.mock("@/api/invoices", () => ({
  listInvoiceProjects: vi.fn(() => new Promise(() => {})),
  getInvoice: vi.fn(() => new Promise(() => {})),
  getBillingContext: vi.fn(() => new Promise(() => {})),
  getIssuePreview: api.getIssuePreview,
  generateLines: vi.fn(),
  previewInvoicePdf: vi.fn(),
  downloadInvoicePdf: vi.fn(),
  createInvoice: vi.fn(),
  updateInvoice: vi.fn(),
  deleteInvoice: vi.fn(),
  duplicateInvoice: vi.fn(),
  issueInvoice: vi.fn(),
  voidInvoice: vi.fn(),
}));
vi.mock("@/components/invoices/IssueInvoiceDialog", () => ({
  IssueInvoiceDialog: (props: { open: boolean }) =>
    props.open ? <p>issue dialog open</p> : null,
}));

const seen: { state: unknown } = { state: "unset" };
function LocationProbe() {
  const { state } = useLocation();
  useEffect(() => {
    seen.state = state;
  }, [state]);
  return null;
}

function mount(entry: string | { pathname: string; state: unknown }) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <LocationProbe />
      <Routes>
        <Route path="/invoices/:invoiceId" element={<InvoiceFormPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  seen.state = "unset";
  vi.resetAllMocks();
});

describe("InvoiceFormPage after a new invoice is saved to issue it", () => {
  it("opens the issue confirmation once, and forgets the hand-off", async () => {
    api.getIssuePreview.mockResolvedValue({
      invoice_date: "2026-03-18",
      due_date: null,
      payment_terms: null,
      number: "2026-0001",
      warnings: [],
      blocking: [],
    });

    mount({ pathname: "/invoices/abc", state: { issue: true } });

    await waitFor(() => expect(screen.getByText("issue dialog open")).toBeTruthy());
    expect(api.getIssuePreview).toHaveBeenCalledTimes(1);
    expect(api.getIssuePreview).toHaveBeenCalledWith("abc");
    await waitFor(() => expect(seen.state).toBeNull());
  });

  it("does not open it for an invoice that was merely opened", async () => {
    mount("/invoices/abc");

    await waitFor(() => expect(seen.state).toBeNull());
    expect(screen.queryByText("issue dialog open")).toBeNull();
    expect(api.getIssuePreview).not.toHaveBeenCalled();
  });
});
