// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/api/client";
import { AddressFormDialog } from "@/components/companies/AddressFormDialog";
import { IdentifierFormDialog } from "@/components/companies/IdentifierFormDialog";
import { PayeeAccountFormDialog } from "@/components/companies/PayeeAccountFormDialog";
import { BillingMilestoneFormDialog } from "@/components/projects/BillingMilestoneFormDialog";
import { ProjectReferenceFormDialog } from "@/components/projects/ProjectReferenceFormDialog";
import { ServiceLineFormDialog } from "@/components/projects/ServiceLineFormDialog";

const api = vi.hoisted(() => ({
  addAddress: vi.fn(),
  updateAddress: vi.fn(),
  addIdentifier: vi.fn(),
  updateIdentifier: vi.fn(),
  addPayeeAccount: vi.fn(),
  updatePayeeAccount: vi.fn(),
  addServiceLine: vi.fn(),
  updateServiceLine: vi.fn(),
  addProjectReference: vi.fn(),
  updateProjectReference: vi.fn(),
  addBillingMilestone: vi.fn(),
  updateBillingMilestone: vi.fn(),
  listCurrencies: vi.fn(),
  listUsers: vi.fn(),
}));

vi.mock("@/api/companies", () => ({
  addAddress: api.addAddress,
  updateAddress: api.updateAddress,
  addIdentifier: api.addIdentifier,
  updateIdentifier: api.updateIdentifier,
  addPayeeAccount: api.addPayeeAccount,
  updatePayeeAccount: api.updatePayeeAccount,
}));
vi.mock("@/api/projects", () => ({
  addServiceLine: api.addServiceLine,
  updateServiceLine: api.updateServiceLine,
  addProjectReference: api.addProjectReference,
  updateProjectReference: api.updateProjectReference,
  addBillingMilestone: api.addBillingMilestone,
  updateBillingMilestone: api.updateBillingMilestone,
}));
vi.mock("@/api/currencies", () => ({ listCurrencies: api.listCurrencies }));
vi.mock("@/api/users", () => ({ listUsers: api.listUsers }));

// The six form dialogs are mounted by their parent tables as `{dialogState && <Dialog open />}`,
// so each use is a fresh mount with `open` already true. These tests pin what a user sees under
// that contract: the starting values, a clean slate on the next use, and no error carried over.

interface DialogCase {
  name: string;
  // A text input that holds one of the starting values.
  inputId: string;
  // Valid starting values, and what the input shows for them.
  initial: Record<string, unknown>;
  shown: string;
  // The call a save makes, which the tests make fail.
  save: () => ReturnType<typeof vi.fn>;
  mount: (initial?: Record<string, unknown>) => ReactElement;
}

const noop = () => undefined;

const CASES: DialogCase[] = [
  {
    name: "AddressFormDialog",
    inputId: "line1",
    initial: {
      address_type: "registered",
      line1: "Rue de la Loi 1",
      city: "Brussels",
      country_code: "BE",
    },
    shown: "Rue de la Loi 1",
    save: () => api.addAddress,
    mount: (initial) => (
      <AddressFormDialog
        open
        onOpenChange={noop}
        companyId="c1"
        initialValues={initial}
        onSaved={noop}
      />
    ),
  },
  {
    name: "IdentifierFormDialog",
    inputId: "id_value",
    initial: { id_type: "vat", id_value: "BE0123456789" },
    shown: "BE0123456789",
    save: () => api.addIdentifier,
    mount: (initial) => (
      <IdentifierFormDialog
        open
        onOpenChange={noop}
        companyId="c1"
        initialValues={initial}
        onSaved={noop}
      />
    ),
  },
  {
    name: "PayeeAccountFormDialog",
    inputId: "account_identifier",
    initial: {
      payment_means_code: "58",
      account_scheme: "iban",
      account_identifier: "BE71096123456769",
      currency_code: "EUR",
    },
    shown: "BE71096123456769",
    save: () => api.addPayeeAccount,
    mount: (initial) => (
      <PayeeAccountFormDialog
        open
        onOpenChange={noop}
        companyId="c1"
        initialValues={initial}
        onSaved={noop}
      />
    ),
  },
  {
    name: "ServiceLineFormDialog",
    inputId: "name",
    initial: { name: "Development", quantity: "1", unit_price: "10" },
    shown: "Development",
    save: () => api.addServiceLine,
    mount: (initial) => (
      <ServiceLineFormDialog
        open
        onOpenChange={noop}
        projectId="p1"
        initialValues={initial}
        minorUnit={2}
        onSaved={noop}
      />
    ),
  },
  {
    name: "ProjectReferenceFormDialog",
    inputId: "reference-value",
    initial: { kind: "purchase_order", label: "", value: "PO-1" },
    shown: "PO-1",
    save: () => api.addProjectReference,
    mount: (initial) => (
      <ProjectReferenceFormDialog
        open
        onOpenChange={noop}
        projectId="p1"
        initialValues={initial as never}
        onSaved={noop}
      />
    ),
  },
  {
    name: "BillingMilestoneFormDialog",
    inputId: "milestone-description",
    initial: { description: "Kickoff", dueDate: null, percent: "", value: "100" },
    shown: "Kickoff",
    save: () => api.addBillingMilestone,
    mount: (initial) => (
      <BillingMilestoneFormDialog
        open
        onOpenChange={noop}
        projectId="p1"
        initialValues={initial as never}
        contractValue="1000"
        minorUnit={2}
        onSaved={noop}
      />
    ),
  },
];

function input(id: string): HTMLInputElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`no input #${id}`);
  return element;
}

beforeEach(() => {
  api.listCurrencies.mockResolvedValue([]);
  api.listUsers.mockResolvedValue({ items: [], total: 0 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each(CASES)("$name", (dialog) => {
  it("opens with the values it was given", () => {
    render(dialog.mount(dialog.initial));

    expect(input(dialog.inputId).value).toBe(dialog.shown);
  });

  it("opens blank when it is given nothing", () => {
    render(dialog.mount());

    expect(input(dialog.inputId).value).toBe("");
  });

  it("starts from a clean slate the next time it is used", async () => {
    const first = render(dialog.mount());
    await userEvent.type(input(dialog.inputId), "left over");
    expect(input(dialog.inputId).value).toBe("left over");
    first.unmount();

    render(dialog.mount());

    expect(input(dialog.inputId).value).toBe("");
  });

  it("starts from the given values again after they were edited", async () => {
    const first = render(dialog.mount(dialog.initial));
    await userEvent.type(input(dialog.inputId), "-edited");
    first.unmount();

    render(dialog.mount(dialog.initial));

    expect(input(dialog.inputId).value).toBe(dialog.shown);
  });

  it("shows a failed save's message, and not on the next use", async () => {
    dialog.save().mockRejectedValue(new ApiError(409, "Save was refused"));
    const first = render(dialog.mount(dialog.initial));

    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.getByText("Save was refused")).toBeTruthy());
    first.unmount();

    render(dialog.mount());

    expect(screen.queryByText("Save was refused")).toBeNull();
  });
});

describe("ServiceLineFormDialog consultants", () => {
  const consultant = { id: "u1", full_name: "Ada Lovelace" } as never;

  it("opens with the line's consultants and no carried-over selection", () => {
    const first = render(
      <ServiceLineFormDialog
        open
        onOpenChange={noop}
        projectId="p1"
        initialValues={{ name: "Dev", quantity: "1", unit_price: "1", user_ids: ["u1"] }}
        initialConsultants={[consultant]}
        minorUnit={2}
        onSaved={noop}
      />,
    );
    expect(screen.getByText("Ada Lovelace")).toBeTruthy();
    first.unmount();

    render(
      <ServiceLineFormDialog
        open
        onOpenChange={noop}
        projectId="p1"
        minorUnit={2}
        onSaved={noop}
      />,
    );

    expect(screen.queryByText("Ada Lovelace")).toBeNull();
  });
});
