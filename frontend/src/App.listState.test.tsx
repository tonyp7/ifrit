// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Outlet } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import App from "@/App";

// The real routes, lists and Configuration tabs. The shell around them, the guards and the
// forms are stand-ins: only which list is mounted, and what it asks the server for, matters.
const api = vi.hoisted(() => ({
  listUsers: vi.fn(),
  listCompanies: vi.fn(),
  listProjects: vi.fn(),
  listInvoices: vi.fn(),
  listInvoiceProjects: vi.fn(),
}));

vi.mock("@/api/users", () => ({ listUsers: api.listUsers }));
vi.mock("@/api/companies", () => ({ listCompanies: api.listCompanies }));
vi.mock("@/api/projects", () => ({ listProjects: api.listProjects }));
vi.mock("@/api/invoices", () => ({
  listInvoices: api.listInvoices,
  listInvoiceProjects: api.listInvoiceProjects,
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("@/components/ProtectedRoute", () => ({ ProtectedRoute: () => <Outlet /> }));
vi.mock("@/components/RequireRoles", () => ({ RequireRoles: () => <Outlet /> }));
vi.mock("@/components/AppLayout", () => ({
  AppLayout: () => (
    <>
      <Link to="/">nav home</Link>
      <Link to="/projects">nav projects</Link>
      <Link to="/invoices">nav invoices</Link>
      <Link to="/configuration/users">nav users</Link>
      <Link to="/configuration/companies">nav companies</Link>
      <Outlet />
    </>
  ),
}));
vi.mock("@/pages/TimesheetPage", () => ({ TimesheetPage: () => <p>timesheet</p> }));
vi.mock("@/pages/UserFormPage", () => ({
  UserFormPage: () => <Link to="/configuration/users">Close form</Link>,
}));
vi.mock("@/pages/CompanyFormPage", () => ({
  CompanyFormPage: () => <Link to="/configuration/companies">Close form</Link>,
}));
vi.mock("@/pages/ProjectFormPage", () => ({
  ProjectFormPage: () => <Link to="/projects">Close form</Link>,
}));
vi.mock("@/pages/InvoiceFormPage", () => ({
  InvoiceFormPage: () => <Link to="/invoices">Close form</Link>,
}));

interface ListCase {
  name: string;
  path: string;
  nav: string;
  list: () => ReturnType<typeof vi.fn>;
  item: Record<string, unknown>;
  open: string;
  sortColumn: string;
}

const LISTS: ListCase[] = [
  {
    name: "users",
    path: "/configuration/users",
    nav: "nav users",
    list: () => api.listUsers,
    item: { id: "u1", full_name: "Ann Row", name_id: "ann", is_sso: false, roles: [] },
    open: "Ann Row",
    sortColumn: "Name",
  },
  {
    name: "companies",
    path: "/configuration/companies",
    nav: "nav companies",
    list: () => api.listCompanies,
    item: { id: "c1", legal_name: "Acme Row", country_of_registration: "BE" },
    open: "Acme Row",
    sortColumn: "Legal name",
  },
  {
    name: "projects",
    path: "/projects",
    nav: "nav projects",
    list: () => api.listProjects,
    item: {
      id: "p1",
      name: "Site Row",
      status: "active",
      project_type: "time_and_material",
      created_at: "2026-10-14T09:00:00Z",
    },
    open: "Site Row",
    sortColumn: "Name",
  },
  {
    name: "invoices",
    path: "/invoices",
    nav: "nav invoices",
    list: () => api.listInvoices,
    item: {
      id: "i1",
      status: "issued",
      number: "INV-1",
      project_id: "p1",
      project_name: "Site",
      client_name: "Acme",
      currency_code: "EUR",
      currency_minor_unit: 2,
      total: "10",
      created_at: "2026-10-14T09:00:00Z",
    },
    open: "INV-1",
    sortColumn: "Number",
  },
];

/** Two pages of one row each. */
const twoPages = (item: Record<string, unknown>) => ({
  items: [item],
  total: 51,
  page_size: 50,
});

beforeEach(() => {
  for (const list of LISTS) list.list().mockResolvedValue(twoPages(list.item));
  api.listInvoiceProjects.mockResolvedValue([{ id: "p1", name: "Site" }]);
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

type User = ReturnType<typeof userEvent.setup>;

function renderAt(path: string): User {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
  return userEvent.setup();
}

/** Longer than the delay before a typed search applies. */
const pastSearchDelay = () => act(() => new Promise((done) => setTimeout(done, 450)));

const searchBox = () => screen.getByRole<HTMLInputElement>("textbox");
const click = async (user: User, role: "button" | "link", name: string | RegExp) =>
  user.click(await screen.findByRole(role, { name }, { timeout: 3000 }));
/** A toolbar filter, told apart from the column header of the same name by what it opens. */
const filterButton = (name: string) =>
  screen
    .getAllByRole("button", { name: new RegExp(`^${name}`) })
    .find((button) => button.getAttribute("aria-haspopup") === "dialog")!;
const nextPage = async (user: User) => {
  const next = await screen.findByRole<HTMLButtonElement>("button", { name: "Next" });
  await waitFor(() => expect(next.disabled).toBe(false));
  await user.click(next);
};

describe.each(LISTS)("the $name list", ({ path, nav, list, item, open, sortColumn }) => {
  const lastQuery = () => list().mock.lastCall?.[0] as Record<string, unknown>;

  async function arrangeSecondPage() {
    const user = renderAt(path);
    await screen.findByRole("link", { name: open }, { timeout: 3000 });
    await click(user, "button", sortColumn);
    await user.type(searchBox(), "row");
    await pastSearchDelay();
    await nextPage(user);
    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 2, search: "row" }));
    return user;
  }

  it("keeps the page, search and sort across one of its forms", async () => {
    const user = await arrangeSecondPage();
    const before = lastQuery();
    expect(before.sort_by).toBeDefined();

    await click(user, "link", open);
    await click(user, "link", "Close form");
    await screen.findByRole("link", { name: open });
    await pastSearchDelay();

    expect(searchBox().value).toBe("row");
    expect(lastQuery()).toEqual(before);
  });

  it("returns to page 1 when a new search applies", async () => {
    const user = await arrangeSecondPage();

    await user.type(searchBox(), "s");
    await pastSearchDelay();

    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1, search: "rows" }));
  });

  it("starts afresh after the section is left", async () => {
    const user = await arrangeSecondPage();

    await click(user, "link", "nav home");
    await click(user, "link", nav);
    await screen.findByRole("link", { name: open });

    expect(searchBox().value).toBe("");
    expect(lastQuery()).toMatchObject({ page: 1 });
    expect(lastQuery().search).toBeUndefined();
    expect(lastQuery().sort_by).toBeUndefined();
  });

  it("steps back when its page no longer exists", async () => {
    const user = renderAt(path);
    await screen.findByRole("link", { name: open }, { timeout: 3000 });
    list().mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({ items: page === 1 ? [item] : [], total: 50, page_size: 50 }),
    );

    await nextPage(user);

    await waitFor(() => expect(lastQuery()).toMatchObject({ page: 1 }));
    expect(list().mock.calls.at(-2)?.[0]).toMatchObject({ page: 2 });
    expect(await screen.findByRole("link", { name: open })).toBeDefined();
  });

  it("stays on the empty state when nothing matches", async () => {
    list().mockResolvedValue({ items: [], total: 0, page_size: 50 });
    renderAt(path);

    await screen.findByText(/^No \w+ found\.$|^No invoices/, {}, { timeout: 3000 });
    await pastSearchDelay();

    expect(list()).toHaveBeenCalledTimes(1);
  });
});

describe("leaving one section for another", () => {
  it("does not carry a Configuration list's state to another tab or back", async () => {
    const user = renderAt("/configuration/users");
    await screen.findByRole("link", { name: "Ann Row" }, { timeout: 3000 });
    await nextPage(user);

    await click(user, "link", "Companies");
    await screen.findByRole("link", { name: "Acme Row" }, { timeout: 3000 });
    expect(api.listCompanies.mock.lastCall?.[0]).toMatchObject({ page: 1 });

    await click(user, "link", "Users");
    await screen.findByRole("link", { name: "Ann Row" });
    expect(api.listUsers.mock.lastCall?.[0]).toMatchObject({ page: 1 });
  });

  it("shows the default list after a form opened by its address", async () => {
    const user = renderAt("/configuration/users/u1");

    await click(user, "link", "Close form");
    await screen.findByRole("link", { name: "Ann Row" }, { timeout: 3000 });

    expect(api.listUsers.mock.lastCall?.[0]).toMatchObject({ page: 1 });
  });
});

describe("the other choices on a list", () => {
  it("keeps the projects switch until the section is left", async () => {
    const user = renderAt("/projects");
    await screen.findByRole("link", { name: "Site Row" }, { timeout: 3000 });
    await user.click(screen.getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Vendor" }));
    await user.keyboard("{Escape}");

    await click(user, "link", "Site Row");
    await click(user, "link", "Close form");
    await screen.findByRole("link", { name: "Site Row" });
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("false");
    expect(screen.getByRole("columnheader", { name: "Vendor" })).toBeDefined();
    expect(api.listProjects.mock.lastCall?.[0]).toMatchObject({ mineOnly: false });

    await click(user, "link", "nav home");
    await click(user, "link", "nav projects");
    await screen.findByRole("link", { name: "Site Row" });
    expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByRole("columnheader", { name: "Vendor" })).toBeNull();
  });

  it("keeps the invoice filters and columns until the section is left", async () => {
    const user = renderAt("/invoices");
    await screen.findByRole("link", { name: "INV-1" }, { timeout: 3000 });
    await user.click(filterButton("Status"));
    await user.click(screen.getByRole("option", { name: "Void" }));
    await user.keyboard("{Escape}");
    await user.click(filterButton("Project"));
    await user.click(screen.getByRole("option", { name: "Site" }));
    await user.keyboard("{Escape}");
    await user.click(screen.getByRole("button", { name: "Columns" }));
    await user.click(screen.getByRole("menuitemcheckbox", { name: "Due" }));
    await user.keyboard("{Escape}");
    const before = api.listInvoices.mock.lastCall?.[0];
    expect(before).toMatchObject({ projectId: "p1", statuses: ["draft", "issued", "void"] });

    await click(user, "link", "INV-1");
    await click(user, "link", "Close form");
    await screen.findByRole("link", { name: "INV-1" });
    expect(api.listInvoices.mock.lastCall?.[0]).toEqual(before);
    expect(screen.getByRole("columnheader", { name: "Due" })).toBeDefined();

    await click(user, "link", "nav home");
    await click(user, "link", "nav invoices");
    await screen.findByRole("link", { name: "INV-1" });
    expect(api.listInvoices.mock.lastCall?.[0]).toMatchObject({
      statuses: ["draft", "issued"],
    });
    expect(screen.queryByRole("columnheader", { name: "Due" })).toBeNull();
  });
});

describe("a filtered project with no invoice left", () => {
  async function filterThenReturn(projects: () => Promise<unknown>) {
    const user = renderAt("/invoices");
    await screen.findByRole("link", { name: "INV-1" }, { timeout: 3000 });
    await user.click(filterButton("Project"));
    await user.click(screen.getByRole("option", { name: "Site" }));
    await user.keyboard("{Escape}");
    await click(user, "link", "INV-1");
    api.listInvoiceProjects.mockImplementation(projects);
    await click(user, "link", "Close form");
    await screen.findByRole("link", { name: "INV-1" });
    await act(() => new Promise((done) => setTimeout(done, 50)));
    return user;
  }

  it("is removed from the filter", async () => {
    await filterThenReturn(() => Promise.resolve([{ id: "p2", name: "Other" }]));

    expect(api.listInvoices.mock.lastCall?.[0]).toMatchObject({ page: 1 });
    expect(api.listInvoices.mock.lastCall?.[0]?.projectId).toBeUndefined();
  });

  it("is kept, and can be unticked, when the project list cannot be loaded", async () => {
    const user = await filterThenReturn(() => Promise.reject(new Error("offline")));
    expect(api.listInvoices.mock.lastCall?.[0]).toMatchObject({ projectId: "p1" });

    await user.click(filterButton("Project"));
    await user.click(screen.getByRole("option", { name: "Site" }));

    await waitFor(() =>
      expect(api.listInvoices.mock.lastCall?.[0]?.projectId).toBeUndefined(),
    );
  });
});
