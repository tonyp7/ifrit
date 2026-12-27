// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TimesheetDesktopGrid } from "@/components/timesheet/TimesheetDesktopGrid";
import { formatFullDate } from "@/lib/timesheetDates";
import type { ServiceLineRow } from "@/types/timesheet";

// A report can hold thousands of cells, all drawn again whenever another period is shown, so
// what a cell's name costs matters: writing a date out, and above all making the formatter.
const written = vi.hoisted(() => vi.fn());
vi.mock("@/lib/timesheetDates", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/timesheetDates")>();
  return {
    ...actual,
    formatFullDate: (day: Date) => {
      written();
      return actual.formatFullDate(day);
    },
  };
});

const days = [21, 22, 23].map((day) => new Date(`2026-12-${day}T12:00:00`));
const rows: ServiceLineRow[] = Array.from({ length: 20 }, (_, n) => ({
  service_line_id: `l${n}`,
  service_line_name: `Line ${n}`,
  project_id: "p1",
  project_name: "Apollo",
  user_id: "me",
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the cost of naming a grid's hour inputs", () => {
  it("writes each day's date once, however many rows there are", () => {
    render(
      <TimesheetDesktopGrid
        periodType="week"
        days={days}
        serviceLines={rows}
        entries={{}}
        dayTotal={() => 0}
        serviceLineTotal={() => 0}
        periodTotal={0}
        periodLabel="Week 52"
        isUnassignedInPeriod={() => false}
        onCellChange={vi.fn()}
        onCellFocus={vi.fn()}
        onCellBlur={vi.fn()}
        onFocusDay={vi.fn()}
      />,
    );

    expect(written).toHaveBeenCalledTimes(days.length);
  });

  it("makes one date formatter and reuses it", () => {
    formatFullDate(days[0]);
    const made = vi.spyOn(Intl, "DateTimeFormat");

    for (const day of days) formatFullDate(day);

    expect(made).not.toHaveBeenCalled();
  });
});
