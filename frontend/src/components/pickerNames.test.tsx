// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Folder } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PeoplePicker } from "@/components/projects/PeoplePicker";
import { ReportFilterDropdown } from "@/components/reporting/ReportFilterDropdown";
import { AddServiceLineSelect } from "@/components/timesheet/AddServiceLineSelect";

const api = vi.hoisted(() => ({ listUsers: vi.fn() }));
vi.mock("@/api/users", () => ({ listUsers: api.listUsers }));

const ada = { id: "u1", full_name: "Ada Lovelace" };
const alan = { id: "u2", full_name: "Alan Turing" };

const checked = (name: string) =>
  screen.getByRole("option", { name }).getAttribute("aria-checked");

beforeEach(() => {
  api.listUsers.mockResolvedValue({ items: [ada, alan] });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("PeoplePicker", () => {
  it("names its list and search field, and says who is chosen", async () => {
    render(
      <PeoplePicker
        role="manager"
        selected={[ada]}
        onChange={vi.fn()}
        buttonLabel="Select Project Managers…"
        searchLabel="Search project managers…"
        emptyLabel="No project managers found."
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: "Select Project Managers…" }));
    await screen.findByRole("option", { name: "Ada Lovelace" });

    expect(screen.getByRole("dialog", { name: "Select Project Managers…" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Search project managers…" })).toBeTruthy();
    expect(checked("Ada Lovelace")).toBe("true");
    expect(checked("Alan Turing")).toBe("false");
  });
});

describe("ReportFilterDropdown", () => {
  it("says which options are on, with no separate checkbox", async () => {
    render(
      <ReportFilterDropdown
        label="Projects"
        icon={Folder}
        options={[
          { id: "p1", label: "Apollo" },
          { id: "p2", label: "Borealis" },
        ]}
        selected={["p2"]}
        onChange={vi.fn()}
      />,
    );

    await userEvent.click(screen.getByRole("button", { name: /^Projects/ }));

    expect(screen.getByRole("dialog", { name: "Projects" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Search…" })).toBeTruthy();
    expect(checked("Apollo")).toBe("false");
    expect(checked("Borealis")).toBe("true");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("AddServiceLineSelect", () => {
  it("is named", () => {
    render(
      <AddServiceLineSelect
        options={[
          {
            service_line_id: "l1",
            service_line_name: "Design",
            project_id: "p1",
            project_name: "Apollo",
          },
        ]}
        onAdd={vi.fn()}
      />,
    );

    expect(screen.getByRole("combobox", { name: "Add service line" })).toBeTruthy();
  });
});
