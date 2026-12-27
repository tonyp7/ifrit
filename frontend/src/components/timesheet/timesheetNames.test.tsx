// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TimesheetDesktopGrid } from "@/components/timesheet/TimesheetDesktopGrid";
import { TimesheetMobileView } from "@/components/timesheet/TimesheetMobileView";
import type { ServiceLineRow } from "@/types/timesheet";

const row = (id: string, line: string | null, consultant?: string): ServiceLineRow => ({
  service_line_id: id,
  service_line_name: line,
  project_id: "p1",
  project_name: "Apollo",
  user_id: consultant ?? "me",
  consultant_name: consultant,
});

const days = [new Date("2026-12-21T12:00:00"), new Date("2026-12-22T12:00:00")];

const shared = {
  days,
  entries: {},
  dayTotal: () => 0,
  periodLabel: "Week 52",
  isUnassignedInPeriod: () => false,
  isFullyLockedInPeriod: () => false,
  onToggleLock: () => Promise.resolve(),
  hasEntriesInPeriod: () => false,
  hasLockedEntriesInPeriod: () => false,
  onRemoveServiceLine: vi.fn(),
  onClearAndRemoveServiceLine: () => Promise.resolve(),
  onCellChange: vi.fn(),
  onCellFocus: vi.fn(),
  onCellBlur: vi.fn(),
};

const layouts = {
  desktop: (rows: ServiceLineRow[]) => (
    <TimesheetDesktopGrid
      {...shared}
      periodType="week"
      serviceLines={rows}
      serviceLineTotal={() => 0}
      periodTotal={0}
      onFocusDay={vi.fn()}
    />
  ),
  phone: (rows: ServiceLineRow[]) => (
    <TimesheetMobileView
      {...shared}
      serviceLines={rows}
      selectedKey="2026-12-21"
      onSelectDay={vi.fn()}
    />
  ),
};

afterEach(cleanup);

describe.each(Object.entries(layouts))(
  "accessible names on the %s layout",
  (_name, layout) => {
    it("names each hour input by day, project and line", () => {
      render(layout([row("l1", "Design"), row("l2", null)]));

      expect(
        screen.getByRole("spinbutton", { name: "Monday, December 21, Apollo, Design: hours" }),
      ).toBeTruthy();
      expect(
        screen.getByRole("spinbutton", {
          name: "Monday, December 21, Apollo, (unnamed service line): hours",
        }),
      ).toBeTruthy();
    });

    it("names the consultant where rows belong to different people", () => {
      render(layout([row("l1", "Design", "Jane Doe"), row("l1", "Design", "Sam Roe")]));

      for (const person of ["Jane Doe", "Sam Roe"]) {
        expect(
          screen.getByRole("spinbutton", {
            name: `Monday, December 21, ${person}, Apollo, Design: hours`,
          }),
        ).toBeTruthy();
        expect(
          screen.getByRole("button", { name: `Lock service line: Apollo, Design, ${person}` }),
        ).toBeTruthy();
        expect(
          screen.getByRole("button", {
            name: `Remove service line: Apollo, Design, ${person}`,
          }),
        ).toBeTruthy();
      }
    });
  },
);
