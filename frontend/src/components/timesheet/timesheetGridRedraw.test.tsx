// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import i18n from "i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimesheetDesktopGrid } from "@/components/timesheet/TimesheetDesktopGrid";
import { cellKey, sumHours } from "@/lib/timesheetHours";
import { hoursInputName } from "@/lib/timesheetNames";
import { toDayKey } from "@/lib/timesheetDates";
import type { EntryCell, ServiceLineRow } from "@/types/timesheet";

// A row that is redrawn names each of its inputs again, so counting names counts redrawn cells.
vi.mock("@/lib/timesheetNames", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/timesheetNames")>();
  return { ...actual, hoursInputName: vi.fn(actual.hoursInputName) };
});

const daysFrom = (first: number) =>
  [0, 1, 2].map((n) => new Date(`2026-12-${first + n}T12:00:00`));
const week = daysFrom(21);
const nextWeek = daysFrom(28);
const rows: ServiceLineRow[] = ["Design", "Build", "Test"].map((name) => ({
  service_line_id: name,
  service_line_name: name,
  project_id: "p1",
  project_name: "Apollo",
  user_id: "me",
}));
const CELLS = rows.length * week.length;
const monday = cellKey("me", "Design", "2026-12-21");

// Built as the pages build it: every function is new on each call, and reads these entries.
function grid(
  entries: Record<string, EntryCell> = {},
  { days = week, onCellBlur = vi.fn() } = {},
) {
  const rowCells = (serviceLineId: string) =>
    days.map((day) => entries[cellKey("me", serviceLineId, toDayKey(day))]);
  return (
    <TimesheetDesktopGrid
      periodType="week"
      days={days}
      serviceLines={rows}
      entries={entries}
      dayTotal={() => 0}
      serviceLineTotal={(_user, line) => sumHours(rowCells(line).map((c) => c?.hours))}
      periodTotal={0}
      periodLabel="Week 52"
      isUnassignedInPeriod={() => false}
      isFullyLockedInPeriod={(_user, line) => rowCells(line).every((c) => c?.is_locked)}
      onToggleLock={() => Promise.resolve()}
      hasEntriesInPeriod={(_user, line) => rowCells(line).some((c) => c !== undefined)}
      hasLockedEntriesInPeriod={(_user, line) => rowCells(line).some((c) => c?.is_locked)}
      onRemoveServiceLine={vi.fn()}
      onClearAndRemoveServiceLine={() => Promise.resolve()}
      onCellChange={vi.fn()}
      onCellFocus={vi.fn()}
      onCellBlur={onCellBlur}
      onFocusDay={vi.fn()}
    />
  );
}

const mondayInput = () =>
  screen.getByRole<HTMLInputElement>("spinbutton", { name: /December 21.*Design/ });
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const namesWritten = () => vi.mocked(hoursInputName).mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("which rows of the grid are redrawn", () => {
  it("is none when the cells are the same, although every function is new", () => {
    const entries = { [monday]: { hours: "8", is_locked: false } };
    const { rerender } = render(grid(entries));
    expect(namesWritten()).toBe(CELLS);
    vi.mocked(hoursInputName).mockClear();

    rerender(grid({ ...entries }));

    expect(namesWritten()).toBe(0);
  });

  it("is only the one holding the cell that changed", () => {
    const { rerender } = render(grid());
    vi.mocked(hoursInputName).mockClear();

    rerender(grid({ [monday]: { hours: "4", is_locked: false } }));

    expect(namesWritten()).toBe(week.length);
  });

  it("is every one when the period changes", () => {
    const { rerender } = render(grid());
    vi.mocked(hoursInputName).mockClear();

    rerender(grid({}, { days: nextWeek }));

    expect(namesWritten()).toBe(CELLS);
  });

  it("is every one when the language changes", async () => {
    render(grid());
    vi.mocked(hoursInputName).mockClear();

    await act(() => i18n.changeLanguage("fr"));

    expect(screen.getAllByRole("spinbutton", { name: /décembre/ })).toHaveLength(CELLS);
  });
});

describe("what a redrawn grid shows", () => {
  it("follows the cell's hours in the row total and the remove button", () => {
    const { rerender } = render(grid());
    expect(mondayInput().value).toBe("");

    rerender(grid({ [monday]: { hours: "6.5", is_locked: false } }));

    expect(mondayInput().value).toBe("6.5");
    expect(screen.getByRole("cell", { name: "6.5h" })).toBeTruthy();
  });

  it("follows a cell that a save's answer locked", () => {
    const { rerender } = render(grid());
    expect(mondayInput().disabled).toBe(false);
    expect(button("Remove service line: Apollo, Design").disabled).toBe(false);

    rerender(grid({ [monday]: { hours: "8", is_locked: true } }));

    expect(mondayInput().disabled).toBe(true);
    expect(button("Remove service line: Apollo, Design").disabled).toBe(true);
  });

  it("switches the lock button once the whole row is locked", () => {
    const { rerender } = render(grid());
    const locked = Object.fromEntries(
      week.map((day) => [
        cellKey("me", "Design", toDayKey(day)),
        { hours: "1", is_locked: true },
      ]),
    );

    rerender(grid(locked));

    expect(button("Unlock service line: Apollo, Design")).toBeTruthy();
    expect(button("Lock service line: Apollo, Build")).toBeTruthy();
  });

  it("calls the handler from the latest render, on a row that was not redrawn", () => {
    const first = vi.fn();
    const latest = vi.fn();
    const { rerender } = render(grid({}, { onCellBlur: first }));
    rerender(grid({}, { onCellBlur: latest }));

    fireEvent.focus(mondayInput());
    fireEvent.blur(mondayInput());

    expect(latest).toHaveBeenCalledWith("me", "Design", "2026-12-21", false);
    expect(first).not.toHaveBeenCalled();
  });
});
