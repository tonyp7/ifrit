// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CompanyPicker } from "@/components/projects/CompanyPicker";

const api = vi.hoisted(() => ({ listCompanies: vi.fn() }));
vi.mock("@/api/companies", () => ({ listCompanies: api.listCompanies }));

const company = (id: string, legalName: string, tradingName: string | null = null) => ({
  id,
  legal_name: legalName,
  trading_name: tradingName,
  country_of_registration: "BE",
});
const page = (items: ReturnType<typeof company>[], total = items.length) => ({
  items,
  total,
  page: 1,
  page_size: 50,
});

function mount(props: Partial<Parameters<typeof CompanyPicker>[0]> = {}) {
  const onSelect = vi.fn();
  render(
    <CompanyPicker
      id="company"
      placeholder="Select a vendor…"
      selected={null}
      onSelect={onSelect}
      {...props}
    />,
  );
  return onSelect;
}

const trigger = () => document.getElementById("company") as HTMLButtonElement;
const open = () => userEvent.click(trigger());
const searchBox = () => screen.getByRole("combobox", { name: "Search companies…" });
const narrowHint = () => screen.queryByText(/Type to narrow/);

beforeEach(() => {
  api.listCompanies.mockResolvedValue(page([company("1", "Alpha")]));
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("CompanyPicker", () => {
  it("searches on the server and picks a result, closing the list", async () => {
    api.listCompanies.mockImplementation(({ search }: { search?: string }) =>
      Promise.resolve(page(search ? [company("9", "Zulu")] : [company("1", "Alpha")])),
    );
    const onSelect = mount();
    await open();
    await screen.findByRole("option", { name: "Alpha" });

    await userEvent.type(searchBox(), "zu");
    await userEvent.click(await screen.findByRole("option", { name: "Zulu" }));

    expect(api.listCompanies).toHaveBeenLastCalledWith({ search: "zu" });
    expect(onSelect).toHaveBeenCalledWith({ id: "9", name: "Zulu" });
    expect(screen.queryByRole("option")).toBeNull();
  });

  it("asks only for vendors when it is the vendor field", async () => {
    mount({ vendorOnly: true });

    await open();

    await waitFor(() => expect(api.listCompanies).toHaveBeenCalledWith({ is_vendor: true }));
  });

  it("shows a result's trading name", async () => {
    api.listCompanies.mockResolvedValue(page([company("1", "Alpha", "Beta Trading")]));
    mount();

    await open();

    expect(await screen.findByText("Beta Trading")).toBeTruthy();
  });

  it("says when more companies match than are listed", async () => {
    api.listCompanies.mockResolvedValue(page([company("1", "Alpha")], 2));
    mount();

    await open();

    expect(await screen.findByText("First 1 shown. Type to narrow the list.")).toBeTruthy();
  });

  it("says nothing of the sort when everything is listed", async () => {
    mount();

    await open();
    await screen.findByRole("option", { name: "Alpha" });

    expect(narrowHint()).toBeNull();
  });

  it("says when no company matches", async () => {
    api.listCompanies.mockResolvedValue(page([]));
    mount();

    await open();

    expect(await screen.findByText("No company found.")).toBeTruthy();
  });

  it("names the selected company whatever the search returns", async () => {
    mount({ selected: { id: "9", name: "Zulu" } });
    expect(trigger().textContent).toBe("Zulu");

    await open();
    await screen.findByRole("option", { name: "Alpha" });

    expect(trigger().textContent).toBe("Zulu");
  });

  it("ignores the answer to a search that has been replaced", async () => {
    let answerFirst!: (value: unknown) => void;
    api.listCompanies.mockImplementation(({ search }: { search?: string }) =>
      search
        ? Promise.resolve(page([company("9", "Zulu")]))
        : new Promise((resolve) => (answerFirst = resolve)),
    );
    mount();
    await open();
    await waitFor(() => expect(api.listCompanies).toHaveBeenCalledTimes(1));
    await userEvent.type(searchBox(), "zu");
    await screen.findByRole("option", { name: "Zulu" });

    await act(async () => answerFirst(page([company("1", "Alpha")])));

    expect(screen.queryByRole("option", { name: "Alpha" })).toBeNull();
    expect(screen.getByRole("option", { name: "Zulu" })).toBeTruthy();
  });

  it("cannot be opened when disabled", async () => {
    mount({ disabled: true });

    await open();

    expect(trigger().disabled).toBe(true);
    expect(api.listCompanies).not.toHaveBeenCalled();
  });
});
