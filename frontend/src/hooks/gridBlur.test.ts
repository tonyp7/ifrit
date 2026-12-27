// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { upsertTimeEntries } from "@/api/timeEntries";
import { useReportGrid } from "@/hooks/useReportGrid";
import { useTimesheetGrid } from "@/hooks/useTimesheetGrid";
import { cellKey } from "@/lib/timesheetHours";
import type { EntryCell, TimeEntry, TimesheetReportRow } from "@/types/timesheet";

vi.mock("@/api/timeEntries", () => ({
  upsertTimeEntries: vi.fn(),
  setServiceLineLock: vi.fn(),
}));

const days = [new Date("2026-12-21T12:00:00"), new Date("2026-12-22T12:00:00")];
const logged = "2026-12-21";
const empty = "2026-12-22";

const names = {
  service_line_id: "l1",
  service_line_name: "Design",
  project_id: "p1",
  project_name: "Apollo",
};
const entry = { ...names, id: "e1", date: logged, hours: "8", is_locked: false } as TimeEntry;
const initialEntries = [entry];
const eligibleLines = [names];
const rows: TimesheetReportRow[] = [
  {
    ...names,
    user_id: "me",
    full_name: "Ada",
    project_status: "active",
    is_assigned: true,
    entries: [entry],
  },
];

// What the two hooks share, and all a grid cell calls on them.
interface CellHandlers {
  entries: Record<string, EntryCell>;
  handleCellFocus: (userId: string, serviceLineId: string, dayKey: string) => void;
  handleCellChange: (
    userId: string,
    serviceLineId: string,
    dayKey: string,
    value: string,
  ) => void;
  handleCellBlur: (
    userId: string,
    serviceLineId: string,
    dayKey: string,
    badInput: boolean,
  ) => Promise<void>;
}

function useMyTimesheet(): CellHandlers {
  return useTimesheetGrid({ days, initialEntries, eligibleLines, rowOwnerId: "me" });
}

function useReporting(): CellHandlers {
  return useReportGrid({ days, rows });
}

const key = (dayKey: string) => cellKey("me", "l1", dayKey);

beforeEach(() => {
  vi.mocked(upsertTimeEntries).mockImplementation((items) =>
    Promise.resolve(
      items.map((item) => ({
        service_line_id: item.service_line_id,
        date: item.date,
        ok: true,
        error: null,
        entry: { ...entry, ...item },
      })),
    ),
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe.each([
  ["My Timesheet", useMyTimesheet],
  ["Reporting", useReporting],
])("leaving a cell on %s", (_screen, useGrid) => {
  async function visit(dayKey: string, typed?: string) {
    const { result } = renderHook(useGrid);
    act(() => result.current.handleCellFocus("me", "l1", dayKey));
    if (typed !== undefined) {
      act(() => result.current.handleCellChange("me", "l1", dayKey, typed));
    }
    const before = result.current.entries;
    await act(() => result.current.handleCellBlur("me", "l1", dayKey, false));
    return { before, after: result.current.entries };
  }

  it.each([
    ["holds hours", logged],
    ["is empty", empty],
  ])("changes nothing when an untouched cell %s", async (_case, dayKey) => {
    const { before, after } = await visit(dayKey);

    expect(after).toBe(before);
    expect(upsertTimeEntries).not.toHaveBeenCalled();
  });

  it("still tidies what was typed when it amounts to the same hours", async () => {
    const { after } = await visit(logged, "8.0");

    expect(after[key(logged)].hours).toBe("8");
    expect(upsertTimeEntries).not.toHaveBeenCalled();
  });

  it("still clears a zero typed into an empty cell", async () => {
    const { after } = await visit(empty, "0");

    expect(after[key(empty)]).toBeUndefined();
    expect(upsertTimeEntries).not.toHaveBeenCalled();
  });

  it("still saves a changed value", async () => {
    const { after } = await visit(logged, "6.4");

    expect(after[key(logged)].hours).toBe("6.5");
    expect(upsertTimeEntries).toHaveBeenCalledOnce();
  });
});
