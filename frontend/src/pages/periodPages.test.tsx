// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type ComponentProps, Fragment } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { TimesheetMobileView as MobileView } from "@/components/timesheet/TimesheetMobileView";
import { toDayKey } from "@/lib/timesheetDates";
import { cellKey } from "@/lib/timesheetHours";
import { ReportingPage } from "@/pages/ReportingPage";
import { TimesheetPage } from "@/pages/TimesheetPage";

const api = vi.hoisted(() => ({
  listTimeEntries: vi.fn(),
  listEligibleServiceLines: vi.fn(),
  getReportFilters: vi.fn(),
  getTimesheetReport: vi.fn(),
  exportTimesheetReport: vi.fn(),
  upsertTimeEntries: vi.fn(),
}));

vi.mock("@/api/timeEntries", () => ({
  listTimeEntries: api.listTimeEntries,
  listEligibleServiceLines: api.listEligibleServiceLines,
  getReportFilters: api.getReportFilters,
  getTimesheetReport: api.getTimesheetReport,
  exportTimesheetReport: api.exportTimesheetReport,
  upsertTimeEntries: api.upsertTimeEntries,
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
  TimesheetMobileView: (props: ComponentProps<typeof MobileView>) => (
    <>
      <p data-testid="month-to-date">{props.monthToDateTotal}</p>
      {props.days.map((day) => (
        <button key={toDayKey(day)} onClick={() => props.onSelectDay(toDayKey(day))}>
          day {toDayKey(day)}
        </button>
      ))}
      {props.serviceLines.map(({ user_id, service_line_id }) => {
        const cell = [user_id, service_line_id, props.selectedKey] as const;
        return (
          <Fragment key={service_line_id}>
            <input
              aria-label="hours"
              value={props.entries[cellKey(...cell)]?.hours ?? ""}
              onChange={(e) => props.onCellChange(...cell, e.target.value)}
              onFocus={() => props.onCellFocus(...cell)}
              onBlur={() => props.onCellBlur(...cell, false)}
            />
            <button
              onClick={() =>
                void props.onClearAndRemoveServiceLine?.(user_id, service_line_id)
              }
            >
              remove line
            </button>
          </Fragment>
        );
      })}
    </>
  ),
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

describe("TimesheetPage month to date on a phone", () => {
  const entry = (date: string, hours: string) => ({
    id: date,
    service_line_id: "l1",
    service_line_name: "Line",
    project_id: "p1",
    project_name: "Alpha",
    date,
    hours,
    is_locked: false,
  });
  // What the server holds; each request is answered with the part inside its range.
  let stored: ReturnType<typeof entry>[];
  const answer = (start: string, end: string) =>
    Promise.resolve({ items: stored.filter((e) => e.date >= start && e.date <= end) });
  const total = () => screen.getByTestId("month-to-date").textContent;
  const selectDay = (key: string) =>
    userEvent.click(screen.getByRole("button", { name: `day ${key}` }));
  const hoursInput = () => screen.findByRole("textbox", { name: "hours" });

  // Renders the page, which opens on the week of Monday 16 March, and moves to Wednesday 18.
  async function openOnWednesday() {
    render(<TimesheetPage />);
    await hoursInput();
    await selectDay("2026-03-18");
  }

  beforeEach(() => {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
    stored = [entry("2026-03-18", "2")];
    api.listTimeEntries.mockImplementation(answer);
    api.listEligibleServiceLines.mockResolvedValue({ items: [entry("2026-03-18", "0")] });
    // A save that is still on its way, unless a test answers it.
    api.upsertTimeEntries.mockReturnValue(new Promise(() => undefined));
  });

  it("counts hours as they are typed", async () => {
    await openOnWednesday();
    await waitFor(() => expect(total()).toBe("2"));

    await userEvent.clear(await hoursInput());
    await userEvent.type(await hoursInput(), "7.5");

    expect(total()).toBe("7.5");
  });

  it("drops the hours of a cleared input", async () => {
    await openOnWednesday();
    await waitFor(() => expect(total()).toBe("2"));

    await userEvent.clear(await hoursInput());

    expect(total()).toBe("0");
  });

  it("drops the hours of a removed service line", async () => {
    api.upsertTimeEntries.mockResolvedValue([
      {
        service_line_id: "l1",
        date: "2026-03-18",
        ok: true,
        entry: null,
        error: null,
      },
    ]);
    await openOnWednesday();
    await waitFor(() => expect(total()).toBe("2"));

    await userEvent.click(screen.getByRole("button", { name: "remove line" }));

    await waitFor(() => expect(total()).toBe("0"));
  });

  it("leaves out days after the selected day", async () => {
    stored = [entry("2026-03-18", "2"), entry("2026-03-19", "4")];
    await openOnWednesday();

    await waitFor(() => expect(total()).toBe("2"));
    await selectDay("2026-03-19");
    await waitFor(() => expect(total()).toBe("6"));
  });

  it("counts days before the week shown once", async () => {
    stored = [entry("2026-03-02", "3"), entry("2026-03-16", "1"), entry("2026-03-18", "2")];
    await openOnWednesday();

    await waitFor(() => expect(total()).toBe("6"));
  });

  it("leaves out the earlier month of a week that spans two", async () => {
    vi.setSystemTime(new Date("2026-04-01T12:00:00"));
    stored = [entry("2026-03-31", "5"), entry("2026-04-01", "2")];
    render(<TimesheetPage />);
    await hoursInput();

    await selectDay("2026-04-01");

    await waitFor(() => expect(total()).toBe("2"));
  });

  it("counts typed hours when another day is selected while they are being saved", async () => {
    await openOnWednesday();
    await userEvent.clear(await hoursInput());
    await userEvent.type(await hoursInput(), "4");

    // Leaving the input starts the save, and the server still answers with the old hours.
    await selectDay("2026-03-19");

    await waitFor(() =>
      expect(api.listTimeEntries).toHaveBeenCalledWith("2026-03-01", "2026-03-19"),
    );
    expect(api.upsertTimeEntries).toHaveBeenCalledTimes(1);
    expect(total()).toBe("4");
  });

  it("ignores a late response for an earlier selection", async () => {
    stored = [entry("2026-03-02", "3")];
    const late = deferred<{ items: ReturnType<typeof entry>[] }>();
    api.listTimeEntries.mockImplementation((start: string, end: string) =>
      start === "2026-03-01" && end === "2026-03-16" ? late.promise : answer(start, end),
    );
    render(<TimesheetPage />);
    await screen.findByRole("button", { name: "day 2026-03-18" });
    await selectDay("2026-03-18");
    await waitFor(() => expect(total()).toBe("3"));

    await act(async () => late.resolve({ items: [] }));

    expect(total()).toBe("3");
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
