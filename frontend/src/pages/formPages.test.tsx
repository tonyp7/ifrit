// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState, type ReactElement } from "react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PAYMENT_TERMS, PAYMENT_TERMS_LABELS } from "@/types/company";
import { ApiError } from "@/api/client";
import { CompanyFormPage } from "@/pages/CompanyFormPage";
import { ProjectFormPage } from "@/pages/ProjectFormPage";
import { UserFormPage } from "@/pages/UserFormPage";

const api = vi.hoisted(() => ({
  getCompany: vi.fn(),
  updateCompany: vi.fn(),
  getProject: vi.fn(),
  getUser: vi.fn(),
  listCompanies: vi.fn(),
  listCurrencies: vi.fn(),
  updateProject: vi.fn(),
}));

vi.mock("@/api/companies", () => ({
  getCompany: api.getCompany,
  createCompany: vi.fn(),
  updateCompany: api.updateCompany,
  listCompanies: api.listCompanies,
}));
vi.mock("@/api/projects", () => ({
  getProject: api.getProject,
  createProject: vi.fn(),
  updateProject: api.updateProject,
}));
vi.mock("@/api/users", () => ({
  getUser: api.getUser,
  createUser: vi.fn(),
  updateUser: vi.fn(),
}));
vi.mock("@/api/currencies", () => ({ listCurrencies: api.listCurrencies }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/components/users/PasswordStrengthMeter", () => ({
  PasswordStrengthMeter: () => null,
}));

// The tables and sections below the form fields are not under test. Each stand-in shows that
// the page handed it a record, and where the page passes a change callback, a button calls it
// the way a saved dialog does.
function changedButton(label: string, onChanged?: () => void) {
  return <button onClick={onChanged}>{label}</button>;
}
vi.mock("@/components/companies/PartyIdentifiersTable", () => ({
  PartyIdentifiersTable: (props: { onChanged: () => void }) =>
    changedButton("identifier changed", props.onChanged),
}));
vi.mock("@/components/companies/AddressesTable", () => ({ AddressesTable: () => null }));
vi.mock("@/components/companies/PayeeAccountsTable", () => ({
  PayeeAccountsTable: () => null,
}));
vi.mock("@/components/projects/ProjectReferencesSection", () => ({
  ProjectReferencesSection: (props: { onChanged: () => void }) =>
    changedButton("reference changed", props.onChanged),
}));
vi.mock("@/components/projects/ServiceLinesTable", () => ({ ServiceLinesTable: () => null }));
vi.mock("@/components/projects/BillingMilestonesSection", () => ({
  BillingMilestonesSection: () => null,
}));
vi.mock("@/components/projects/PeoplePicker", () => ({
  PeoplePicker: () => null,
}));
// Holds state of its own, so a test can tell whether the page above it was remounted.
vi.mock("@/components/projects/SupportingDocumentsSection", () => ({
  SupportingDocumentsSection: function Documents() {
    const [uploads, setUploads] = useState(0);
    return <button onClick={() => setUploads((n) => n + 1)}>uploads {uploads}</button>;
  },
}));

const nav: { go: (to: string) => void } = { go: () => undefined };
function CaptureNavigate() {
  const navigate = useNavigate();
  useEffect(() => {
    nav.go = navigate;
  }, [navigate]);
  return null;
}

async function navigateTo(to: string) {
  await act(async () => nav.go(to));
}

function mount(element: ReactElement, paths: [string, string], start: string) {
  return render(
    <MemoryRouter initialEntries={[start]}>
      <CaptureNavigate />
      <Routes>
        <Route path={paths[0]} element={element} />
        <Route path={paths[1]} element={element} />
      </Routes>
    </MemoryRouter>,
  );
}

const company = (id: string, name: string) => ({
  id,
  is_vendor: false,
  legal_name: name,
  trading_name: null,
  legal_form: null,
  country_of_registration: "BE",
  default_payment_terms: null,
  identifiers: [],
  addresses: [],
  payee_accounts: [],
});
const project = (id: string, name: string) => ({
  id,
  name,
  vendor_company_id: null,
  vendor_company_name: null,
  vendor_company_is_active: null,
  client_company_id: null,
  client_company_name: null,
  client_company_is_active: null,
  invoicing_currency: "EUR",
  project_type: "time_and_material",
  status: "draft",
  is_active: true,
  service_lines: [],
  project_managers: [],
  project_references: [],
  billing_milestones: [],
  total_value: "0",
});
const user = (id: string, name: string) => ({
  id,
  full_name: name,
  name_id: `${id}@example.com`,
  is_sso: false,
  is_active: true,
  roles: ["consultant"],
});

interface PageCase {
  name: string;
  element: ReactElement;
  paths: [string, string];
  base: string;
  // The text input that holds the record's name, and the mocked fetch that loads a record.
  nameInputId: string;
  load: ReturnType<typeof vi.fn>;
  record: (id: string, name: string) => unknown;
  loadFailure: string;
  // Present where the page hands a refresh callback to a child.
  childChangedLabel?: string;
}

const CASES: PageCase[] = [
  {
    name: "CompanyFormPage",
    element: <CompanyFormPage />,
    paths: ["/configuration/companies/new", "/configuration/companies/:companyId"],
    base: "/configuration/companies",
    nameInputId: "legal_name",
    load: api.getCompany,
    record: company,
    loadFailure: "Failed to load company.",
    childChangedLabel: "identifier changed",
  },
  {
    name: "ProjectFormPage",
    element: <ProjectFormPage />,
    paths: ["/projects/new", "/projects/:projectId"],
    base: "/projects",
    nameInputId: "name",
    load: api.getProject,
    record: project,
    loadFailure: "Failed to load project.",
    childChangedLabel: "reference changed",
  },
  {
    name: "UserFormPage",
    element: <UserFormPage />,
    paths: ["/configuration/users/new", "/configuration/users/:userId"],
    base: "/configuration/users",
    nameInputId: "full_name",
    load: api.getUser,
    record: user,
    loadFailure: "Failed to load user.",
  },
];

function nameInput(id: string): HTMLInputElement {
  const element = document.getElementById(id);
  if (!(element instanceof HTMLInputElement)) throw new Error(`no input #${id}`);
  return element;
}

beforeEach(() => {
  api.listCompanies.mockResolvedValue({ items: [], total: 0 });
  api.listCurrencies.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe.each(CASES)("$name", (page) => {
  function open(start: string) {
    return mount(page.element, page.paths, start);
  }

  it("loads the record it is pointed at into the form", async () => {
    page.load.mockResolvedValue(page.record("1", "Alpha"));

    open(`${page.base}/1`);

    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Alpha"));
    expect(page.load).toHaveBeenCalledTimes(1);
    expect(page.load).toHaveBeenCalledWith("1");
  });

  it("shows the other record when it is pointed at another one", async () => {
    page.load.mockImplementation((id: string) =>
      Promise.resolve(page.record(id, id === "1" ? "Alpha" : "Beta")),
    );
    open(`${page.base}/1`);
    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Alpha"));

    await navigateTo(`${page.base}/2`);

    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Beta"));
    expect(page.load).toHaveBeenCalledTimes(2);
  });

  it("shows a blank form when it is pointed at a new record", async () => {
    page.load.mockResolvedValue(page.record("1", "Alpha"));
    open(`${page.base}/1`);
    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Alpha"));

    await navigateTo(`${page.base}/new`);

    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe(""));
    expect(page.load).toHaveBeenCalledTimes(1);
  });

  it("starts blank on a new record without loading anything", async () => {
    open(`${page.base}/new`);

    await waitFor(() => expect(document.getElementById(page.nameInputId)).not.toBeNull());
    expect(nameInput(page.nameInputId).value).toBe("");
    expect(page.load).not.toHaveBeenCalled();
  });

  it("shows why a record could not be loaded", async () => {
    page.load.mockRejectedValue(new ApiError(404, "No such record"));

    open(`${page.base}/1`);

    await waitFor(() => expect(screen.getByText("No such record")).toBeTruthy());
  });

  it("ignores a slow response for a record it has since moved away from", async () => {
    // Pointed at record 1, then at record 2 before 1 has answered: when 1's answer finally
    // arrives it must not overwrite what record 2 put in the form.
    let answerFirst!: (record: unknown) => void;
    page.load.mockImplementation((id: string) =>
      id === "1"
        ? new Promise((resolve) => (answerFirst = resolve))
        : Promise.resolve(page.record("2", "Beta")),
    );
    open(`${page.base}/1`);
    await waitFor(() => expect(page.load).toHaveBeenCalledWith("1"));
    await navigateTo(`${page.base}/2`);
    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Beta"));

    await act(async () => answerFirst(page.record("1", "Alpha")));

    expect(nameInput(page.nameInputId).value).toBe("Beta");
  });

  it("reloads the record when a child reports a change", async () => {
    if (!page.childChangedLabel) return;
    page.load
      .mockResolvedValueOnce(page.record("1", "Alpha"))
      .mockResolvedValueOnce(page.record("1", "Alpha renamed"));
    open(`${page.base}/1`);
    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Alpha"));

    await userEvent.click(screen.getByRole("button", { name: page.childChangedLabel }));

    await waitFor(() => expect(nameInput(page.nameInputId).value).toBe("Alpha renamed"));
    expect(page.load).toHaveBeenCalledTimes(2);
  });
});

describe("ProjectFormPage when a new project is saved", () => {
  it("stays mounted as it moves to the new project's own address", async () => {
    // Saving a new project navigates to its id while documents may still be uploading, so the
    // page, and what lives under it, must survive that move.
    api.getProject.mockResolvedValue(project("p1", "Alpha"));
    mount(<ProjectFormPage />, ["/projects/new", "/projects/:projectId"], "/projects/new");
    await userEvent.click(screen.getByRole("button", { name: "uploads 0" }));
    expect(screen.getByRole("button", { name: "uploads 1" })).toBeTruthy();

    await navigateTo("/projects/p1");

    await waitFor(() => expect(nameInput("name").value).toBe("Alpha"));
    expect(screen.getByRole("button", { name: "uploads 1" })).toBeTruthy();
  });
});

describe("ProjectFormPage company fields", () => {
  const linked = (active = true) => ({
    ...project("p1", "Alpha"),
    vendor_company_id: "v1",
    vendor_company_name: "Zulu Vendor",
    vendor_company_is_active: active,
    client_company_id: "c1",
    client_company_name: "Zulu Client",
    client_company_is_active: true,
  });
  const field = (id: string) => document.getElementById(id)?.textContent;
  const save = () => userEvent.click(screen.getByRole("button", { name: "Save" }));

  async function open(record: ReturnType<typeof linked>) {
    api.getProject.mockResolvedValue(record);
    mount(<ProjectFormPage />, ["/projects/new", "/projects/:projectId"], "/projects/p1");
    await waitFor(() => expect(nameInput("name").value).toBe("Alpha"));
  }

  it("names the project's companies when no search returns them", async () => {
    await open(linked());

    expect(field("vendor_company_id")).toBe("Zulu Vendor");
    expect(field("client_company_id")).toBe("Zulu Client");
  });

  it("keeps and still names them when another field is saved", async () => {
    api.updateProject.mockResolvedValue(linked());
    await open(linked());

    await userEvent.type(nameInput("name"), " renamed");
    await save();

    expect(api.updateProject).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ vendor_company_id: "v1", client_company_id: "c1" }),
    );
    expect(field("vendor_company_id")).toBe("Zulu Vendor");
    expect(field("client_company_id")).toBe("Zulu Client");
  });

  it("marks a deactivated company and blocks the save until it is replaced", async () => {
    api.listCompanies.mockResolvedValue({
      items: [{ id: "v2", legal_name: "Other Vendor", trading_name: null }],
      total: 1,
    });
    api.updateProject.mockResolvedValue(linked());
    await open(linked(false));

    expect(field("vendor_company_id")).toBe("Zulu Vendor (inactive)");
    await save();
    expect(api.updateProject).not.toHaveBeenCalled();

    await userEvent.click(document.getElementById("vendor_company_id")!);
    await userEvent.click(await screen.findByRole("option", { name: "Other Vendor" }));
    expect(field("vendor_company_id")).toBe("Other Vendor");
    await save();

    expect(api.updateProject).toHaveBeenCalledWith(
      "p1",
      expect.objectContaining({ vendor_company_id: "v2" }),
    );
  });
});

describe("CompanyFormPage default payment terms", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders all presets, saves a chosen preset, and clears it back to null", async () => {
    const initial = { ...company("c1", "Acme SA"), default_payment_terms: "net_30" as const };
    api.getCompany.mockResolvedValue(initial);
    api.updateCompany.mockResolvedValue({ ...initial, default_payment_terms: "net_45" });

    mount(
      <CompanyFormPage />,
      ["/configuration/companies/new", "/configuration/companies/:companyId"],
      "/configuration/companies/c1",
    );

    const trigger = document.getElementById("default_payment_terms")!;
    await waitFor(() => expect(trigger.textContent).toBe("Net 30"));

    await userEvent.click(trigger);
    const options = (await screen.findAllByRole("option")).map((el) => el.textContent);
    expect(options).toEqual([
      "No preset",
      ...PAYMENT_TERMS.map((p) => PAYMENT_TERMS_LABELS[p]),
    ]);

    await userEvent.click(screen.getByRole("option", { name: "Net 45" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.updateCompany).toHaveBeenCalledWith(
        "c1",
        expect.objectContaining({ default_payment_terms: "net_45" }),
      ),
    );

    api.updateCompany.mockResolvedValue({ ...initial, default_payment_terms: null });
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole("option", { name: "No preset" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(api.updateCompany).toHaveBeenCalledWith(
        "c1",
        expect.objectContaining({ default_payment_terms: null }),
      ),
    );
  });
});
