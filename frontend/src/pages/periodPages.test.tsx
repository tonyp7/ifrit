// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ReportingPage } from "@/pages/ReportingPage";
import { TimesheetPage } from "@/pages/TimesheetPage";

const api = vi.hoisted(() => ({
  listTimeEntries: vi.fn(),
  listEligibleServiceLines: vi.fn(),
  getReportFilters: vi.fn(),
  getTimesheetReport: vi.fn(),
  exportTimesheetReport: vi.fn(),
}));

vi.mock("@/api/timeEntries", () => ({
  listTimeEntries: api.listTimeEntries,
  listEligibleServiceLines: api.listEligibleServiceLines,
  getReportFilters: api.getReportFilters,
  getTimesheetReport: api.getTimesheetReport,
  exportTimesheetReport: api.exportTimesheetReport,
  upsertTimeEntries: vi.fn(),
  setServiceLineLock: vi.fn(),
}));
vi.mock("@/lib/download", () => ({ downloadBlob: vi.fn() }));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));

// The header, grids and filter widgets are stand-ins that expose the callbacks the pages give
// them, so a test can drive the page the way a user would without rendering every cell.
vi.mock("@/components/timesheet/TimesheetHeader", () => ({
  TimesheetHeader: (props: {
    onNavigate: (direction: 1 | -1) => void;
    onPeriodTypeChange: (next: "week" | "month") => void;
  }) => (
    <>
      <button onClick={() => props.onNavigate(1)}>next period</button>
      <button onClick={() => props.onPeriodTypeChange("week")}>week view</button>
    </>
  ),
}));
vi.mock("@/components/timesheet/TimesheetMobileView", () => ({
  TimesheetMobileView: () => null,
}));
vi.mock("@/components/timesheet/TimesheetDesktopGrid", () => ({
  TimesheetDesktopGrid: (props: { onFocusDay: (key: string) => void }) => (
    <button onClick={() => props.onFocusDay("2026-03-20")}>select day</button>
  ),
}));
vi.mock("@/components/reporting/ReportFilterDropdown", () => ({
  ReportFilterDropdown: (props: {
    label: string;
    options: { id: string }[];
    selected: string[];
    onChange: (ids: string[]) => void;
  }) => (
    <>
      <button onClick={() => props.onChange(props.options.slice(0, 1).map((o) => o.id))}>
        pick {props.label}
      </button>
      <p>
        {props.label} selected: {props.selected.join(",")}
      </p>
    </>
  ),
}));
vi.mock("@/components/reporting/ProjectStatusFilterDropdown", () => ({
  ProjectStatusFilterDropdown: () => null,
}));
vi.mock("@/components/MineOnlySwitch", () => ({
  MineOnlySwitch: (props: {
    checked: boolean;
    onCheckedChange: (checked: boolean) => void;
  }) => <button onClick={() => props.onCheckedChange(!props.checked)}>toggle scope</button>,
}));
vi.mock("@/components/reporting/ExportMenu", () => ({
  ExportMenu: (props: { onExport: (format: "pdf", unit: "hours") => void }) => (
    <button onClick={() => props.onExport("pdf", "hours")}>export</button>
  ),
}));

const OPTIONS_MINE = {
  projects: [{ project_id: "p1", name: "Alpha" }],
  service_lines: [],
  consultants: [],
};
const OPTIONS_ALL = {
  projects: [{ project_id: "p2", name: "Beta" }],
  service_lines: [],
  consultants: [],
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => {
  // A fixed "today" in a month with a known shape, with timers left real.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-03-18T12:00:00") });
  window.matchMedia = ((query: string) => ({
    matches: true,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
  api.listTimeEntries.mockResolvedValue({ items: [] });
  api.listEligibleServiceLines.mockResolvedValue({ items: [] });
  api.getReportFilters.mockResolvedValue(OPTIONS_MINE);
  api.getTimesheetReport.mockResolvedValue({ items: [] });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("TimesheetPage", () => {
  it("loads the month's entries and the eligible service lines on mount", async () => {
    render(<TimesheetPage />);

    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-31"),
    );
    expect(api.listEligibleServiceLines).toHaveBeenCalledTimes(1);
  });

  it("loads the next month's entries when the period moves", async () => {
    render(<TimesheetPage />);
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-31"),
    );

    await userEvent.click(screen.getByRole("button", { name: "next period" }));

    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-04-01", "2026-04-30"),
    );
  });

  it("does not reload the period when only the selected day changes", async () => {
    render(<TimesheetPage />);
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-31"),
    );
    api.listTimeEntries.mockClear();

    await userEvent.click(screen.getByRole("button", { name: "select day" }));

    // Only the month-to-date total follows the selected day.
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-20"),
    );
    expect(api.listTimeEntries).toHaveBeenCalledTimes(1);
  });

  it("loads the week's entries when the view switches to a week", async () => {
    render(<TimesheetPage />);
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-31"),
    );

    await userEvent.click(screen.getByRole("button", { name: "week view" }));

    // The week of the selected day, Monday to Sunday.
    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-02-23", "2026-03-01"),
    );
  });
});

describe("ReportingPage", () => {
  const lastRowsCall = () => api.getTimesheetReport.mock.calls.at(-1)?.[0];

  it("loads the filter options and the rows on mount", async () => {
    render(<ReportingPage />);

    await waitFor(() => expect(api.getTimesheetReport).toHaveBeenCalledTimes(1));
    expect(api.getReportFilters).toHaveBeenCalledTimes(1);
    expect(api.getReportFilters).toHaveBeenCalledWith(true);
    expect(lastRowsCall()).toMatchObject({
      startDate: "2026-03-01",
      endDate: "2026-03-31",
      projectIds: [],
      mineOnly: true,
    });
  });

  it("reloads the rows, not the options, when a filter is picked", async () => {
    render(<ReportingPage />);
    await waitFor(() => expect(screen.getByText("Projects selected:")).toBeTruthy());
    await waitFor(() => expect(api.getReportFilters).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole("button", { name: "pick Projects" }));

    await waitFor(() => expect(lastRowsCall()).toMatchObject({ projectIds: ["p1"] }));
    expect(api.getReportFilters).toHaveBeenCalledTimes(1);
  });

  it("reloads the rows when the period moves", async () => {
    render(<ReportingPage />);
    await waitFor(() => expect(api.getTimesheetReport).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole("button", { name: "next period" }));

    await waitFor(() =>
      expect(lastRowsCall()).toMatchObject({ startDate: "2026-04-01", endDate: "2026-04-30" }),
    );
  });

  it("drops a selection the new scope no longer offers, and fetches rows only after", async () => {
    api.getReportFilters.mockImplementation((mineOnly: boolean) =>
      Promise.resolve(mineOnly ? OPTIONS_MINE : OPTIONS_ALL),
    );
    render(<ReportingPage />);
    await waitFor(() => expect(api.getReportFilters).toHaveBeenCalledTimes(1));
    await userEvent.click(screen.getByRole("button", { name: "pick Projects" }));
    await waitFor(() => expect(lastRowsCall()).toMatchObject({ projectIds: ["p1"] }));
    api.getTimesheetReport.mockClear();

    await userEvent.click(screen.getByRole("button", { name: "toggle scope" }));

    await waitFor(() => expect(api.getReportFilters).toHaveBeenLastCalledWith(false));
    await waitFor(() =>
      expect(lastRowsCall()).toMatchObject({ projectIds: [], mineOnly: false }),
    );
    // Never fetched with the new scope and the old selection.
    for (const [params] of api.getTimesheetReport.mock.calls) {
      expect(params).not.toMatchObject({ projectIds: ["p1"], mineOnly: false });
    }
  });

  it("lets only the latest scope's options land when toggled twice quickly", async () => {
    const slow = deferred<typeof OPTIONS_ALL>();
    api.getReportFilters
      .mockResolvedValueOnce(OPTIONS_MINE)
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(OPTIONS_MINE);
    render(<ReportingPage />);
    await waitFor(() => expect(api.getReportFilters).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole("button", { name: "toggle scope" }));
    await userEvent.click(screen.getByRole("button", { name: "toggle scope" }));
    await waitFor(() => expect(api.getReportFilters).toHaveBeenCalledTimes(3));
    await act(async () => slow.resolve(OPTIONS_ALL));

    for (const [params] of api.getTimesheetReport.mock.calls) {
      expect(params).toMatchObject({ mineOnly: true });
    }
  });

  it("does not reload the rows when an export runs", async () => {
    api.exportTimesheetReport.mockResolvedValue({ blob: new Blob(), filename: "r.pdf" });
    render(<ReportingPage />);
    await waitFor(() => expect(api.getTimesheetReport).toHaveBeenCalledTimes(1));

    await userEvent.click(screen.getByRole("button", { name: "export" }));

    await waitFor(() => expect(api.exportTimesheetReport).toHaveBeenCalledTimes(1));
    expect(api.getTimesheetReport).toHaveBeenCalledTimes(1);
    expect(api.getReportFilters).toHaveBeenCalledTimes(1);
  });
});
