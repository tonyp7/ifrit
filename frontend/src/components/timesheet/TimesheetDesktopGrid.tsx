import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { AddServiceLineSelect } from "@/components/timesheet/AddServiceLineSelect";
import { TimesheetDesktopGridRow } from "@/components/timesheet/TimesheetDesktopGridRow";
import { useStableCallback } from "@/hooks/useStableCallback";
import {
  formatFullDate,
  formatWeekdayNarrow,
  formatWeekdayShort,
  isToday,
  isWeekend,
  toDayKey,
} from "@/lib/timesheetDates";
import { formatHoursDisplay } from "@/lib/timesheetHours";
import { shouldShowAddLineHint } from "@/lib/timesheetServiceLines";
import { cn } from "@/lib/utils";
import type {
  EligibleServiceLine,
  EntryCell,
  PeriodType,
  ServiceLineRow,
} from "@/types/timesheet";

interface TimesheetDesktopGridProps {
  periodType: PeriodType;
  days: Date[];
  serviceLines: ServiceLineRow[];
  entries: Record<string, EntryCell>;
  dayTotal: (dayKey: string) => number;
  // Every callback below that identifies "which row" takes a leading `userId`,
  // needed because Reporting's rows span many different consultants in one grid
  // instance, unlike My Timesheet (whose hook ignores it, already
  // knowing its own single owner), see useTimesheetGrid's own comment on this.
  serviceLineTotal: (userId: string, serviceLineId: string) => number;
  periodTotal: number;
  periodLabel: string;
  /** My Timesheet only: Reporting has no "Add service line" affordance
   * (its row set is entirely filter-driven), so these three are left undefined
   * there and the Add control simply isn't rendered. */
  addOptions?: EligibleServiceLine[];
  onAddServiceLine?: (serviceLineId: string) => void;
  /** My Timesheet only, alongside the above: Reporting has "no X icon
   * to delete a line" per its own spec, so these two (and the row's remove
   * control) are left undefined there too. */
  hasEntriesInPeriod?: (userId: string, serviceLineId: string) => boolean;
  hasLockedEntriesInPeriod?: (userId: string, serviceLineId: string) => boolean;
  onRemoveServiceLine?: (userId: string, serviceLineId: string) => void;
  onClearAndRemoveServiceLine?: (userId: string, serviceLineId: string) => Promise<void>;
  /** The entry owner is no longer currently assigned to this service line:
   * read-only regardless of lock. Still required on every screen, including
   * Reporting (driven there by each row's own `is_assigned`). */
  isUnassignedInPeriod: (userId: string, serviceLineId: string) => boolean;
  /** Reporting only: overrides the tooltip shown on an unassigned cell with a
   * reason specific to *why* (the project's still in Draft, or closed), rather
   * than always claiming the consultant was personally removed, which often
   * isn't the actual cause. My Timesheet leave this undefined and
   * keep the default generic message below. */
  unassignedTooltip?: (userId: string, serviceLineId: string) => string;
  onCellChange: (userId: string, serviceLineId: string, dayKey: string, value: string) => void;
  onCellFocus: (userId: string, serviceLineId: string, dayKey: string) => void;
  onCellBlur: (
    userId: string,
    serviceLineId: string,
    dayKey: string,
    badInput: boolean,
  ) => void;
  // Keeps `selectedKey` pointed at whatever day the user is actually looking at on
  // desktop, so a later Week<->Month switch re-anchors on that day instead of a
  // stale value.
  onFocusDay: (dayKey: string) => void;
  /** My Timesheet never sets these: no lock control there. */
  isFullyLockedInPeriod?: (userId: string, serviceLineId: string) => boolean;
  onToggleLock?: (userId: string, serviceLineId: string) => Promise<void>;
}

export function TimesheetDesktopGrid({
  periodType,
  days,
  serviceLines,
  entries,
  dayTotal,
  serviceLineTotal,
  periodTotal,
  periodLabel,
  addOptions,
  onAddServiceLine,
  hasEntriesInPeriod,
  hasLockedEntriesInPeriod,
  isUnassignedInPeriod,
  unassignedTooltip,
  onRemoveServiceLine,
  onClearAndRemoveServiceLine,
  onCellChange,
  onCellFocus,
  onCellBlur,
  onFocusDay,
  isFullyLockedInPeriod,
  onToggleLock,
}: TimesheetDesktopGridProps) {
  const { t } = useTranslation(["timesheet"]);

  // The callers' handlers are new functions on every render, which would redraw every row.
  const handleCellChange = useStableCallback(onCellChange);
  const handleCellFocus = useStableCallback(onCellFocus);
  const handleCellBlur = useStableCallback(onCellBlur);
  const handleFocusDay = useStableCallback(onFocusDay);
  const handleToggleLock = useStableCallback(
    (userId: string, serviceLineId: string) =>
      onToggleLock?.(userId, serviceLineId) ?? Promise.resolve(),
  );
  const handleRemove = useStableCallback((userId: string, serviceLineId: string) =>
    onRemoveServiceLine?.(userId, serviceLineId),
  );
  const handleClearAndRemove = useStableCallback(
    (userId: string, serviceLineId: string) =>
      onClearAndRemoveServiceLine?.(userId, serviceLineId) ?? Promise.resolve(),
  );
  const canRemove = onRemoveServiceLine && onClearAndRemoveServiceLine;

  // Month view crams up to 31 day columns into the same viewport Week view only needs
  // 7 for, so it sizes its columns differently: the table is `table-fixed`, the first
  // and Total columns have set widths and the day columns (no width of their own) split
  // what is left equally, so a wider window gives wider days instead of empty space.
  // A table-wide `min-width` (first + Total + 36px per day) stops them shrinking below
  // a readable cell, and overflow-x-auto below takes over from there, the sticky first
  // and last columns staying in view. Around the table the page spends 90px (56 nav
  // rail, 32 padding, 2 border), so with the 36px floor a full month fits from a
  // 1446px window up, which is why the first column is 176px (--grid-first) below a
  // 1600px window and 208px from there: at 1600px it still leaves each day about 40px.
  // Names that no longer fit are truncated with the full text on hover (`title`); the
  // fixed layout is also what makes `truncate` work, as the cell takes the column's
  // width instead of growing to the longest text (356px on Reporting once).
  // Week view keeps its original automatic layout and widths: it already fits.
  const isMonth = periodType === "month";
  // Written once here for the inputs' names, which every row repeats for every day. Kept as the
  // same array until the text itself changes (another period or language), since a new one
  // would redraw every row.
  const dayLabelText = days.map(formatFullDate).join("\n");
  const dayLabels = useMemo(() => dayLabelText.split("\n"), [dayLabelText]);
  const dayColWidth = isMonth ? undefined : "min-w-16";
  const firstColWidth = isMonth ? "w-[var(--grid-first)]" : "w-60 min-w-60 max-w-60";
  const lastColWidth = isMonth ? "w-16" : "min-w-20";
  // A day cell is a td around a number input, and its paddings and the input's 2px of
  // (transparent) border are spent from the column's width: 18px of it at the old
  // p-1/p-1, which at 36px would leave "12.5" (27px of text) 18px. Month keeps 2px of td
  // padding per side and none on the input, leaving 30px; vertical padding is unchanged
  // so the rows keep their height.
  const dayHeadPadding = isMonth ? "px-1 py-2" : "p-2";
  const dayTotalPadding = isMonth ? "px-0.5 py-2" : "p-2";

  return (
    <div className="hidden flex-col gap-4 p-4 md:flex">
      <div
        className={cn(
          "overflow-x-auto rounded-md border",
          isMonth && "[--grid-first:11rem] min-[1600px]:[--grid-first:13rem]",
        )}
      >
        <table
          className={cn("w-full border-collapse text-sm", isMonth && "table-fixed")}
          style={
            isMonth
              ? { minWidth: `calc(var(--grid-first) + 4rem + ${days.length} * 2.25rem)` }
              : undefined
          }
        >
          <thead>
            <tr>
              <th
                className={cn(
                  "bg-background sticky top-0 left-0 z-30 border-r border-b p-2 text-left",
                  firstColWidth,
                )}
              >
                {t("Timesheet")}
              </th>
              {days.map((day) => {
                const dayKey = toDayKey(day);
                return (
                  <th
                    key={dayKey}
                    className={cn(
                      "sticky top-0 z-20 border-b text-center font-medium",
                      dayHeadPadding,
                      dayColWidth,
                      isWeekend(day) && "bg-muted/40",
                      !isWeekend(day) && "bg-background",
                      isToday(day) && "border-t-primary border-t-2",
                    )}
                  >
                    <div className="text-muted-foreground text-xs">
                      {periodType === "week"
                        ? formatWeekdayShort(day)
                        : formatWeekdayNarrow(day)}
                    </div>
                    <div>{day.getDate()}</div>
                  </th>
                );
              })}
              <th
                className={cn(
                  "bg-background sticky top-0 right-0 z-30 border-b border-l p-2 text-right",
                  lastColWidth,
                )}
              >
                {t("Total")}
              </th>
            </tr>
          </thead>
          <tbody>
            {serviceLines.map((line, index) => (
              <TimesheetDesktopGridRow
                key={`${line.user_id}__${line.service_line_id}`}
                line={line}
                index={index}
                isMonth={isMonth}
                days={days}
                dayLabels={dayLabels}
                entries={entries}
                total={serviceLineTotal(line.user_id, line.service_line_id)}
                isUnassigned={isUnassignedInPeriod(line.user_id, line.service_line_id)}
                unassignedTitle={unassignedTooltip?.(line.user_id, line.service_line_id)}
                isFullyLocked={
                  onToggleLock
                    ? isFullyLockedInPeriod?.(line.user_id, line.service_line_id)
                    : undefined
                }
                hasEntries={
                  canRemove
                    ? hasEntriesInPeriod?.(line.user_id, line.service_line_id)
                    : undefined
                }
                hasLockedEntries={
                  canRemove
                    ? hasLockedEntriesInPeriod?.(line.user_id, line.service_line_id)
                    : undefined
                }
                periodLabel={periodLabel}
                onCellChange={handleCellChange}
                onCellFocus={handleCellFocus}
                onCellBlur={handleCellBlur}
                onFocusDay={handleFocusDay}
                onToggleLock={handleToggleLock}
                onRemoveServiceLine={handleRemove}
                onClearAndRemoveServiceLine={handleClearAndRemove}
              />
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td className="bg-background sticky left-0 z-10 border-r p-2 font-semibold">
                {t("Total")}
              </td>
              {days.map((day) => {
                const dayKey = toDayKey(day);
                return (
                  <td
                    key={dayKey}
                    className={cn(
                      "text-center font-medium",
                      dayTotalPadding,
                      isWeekend(day) && "bg-muted/40",
                    )}
                  >
                    {formatHoursDisplay(dayTotal(dayKey))}
                  </td>
                );
              })}
              <td className="bg-background border-l p-2 text-right font-semibold">
                {t("{{hours}}h", { hours: formatHoursDisplay(periodTotal) })}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      {onAddServiceLine && (
        <>
          {shouldShowAddLineHint(serviceLines.length, addOptions?.length) && (
            <p className="text-muted-foreground text-sm">
              {t(
                "No service lines added yet. Use “Add service line” below to start logging time.",
              )}
            </p>
          )}
          <AddServiceLineSelect options={addOptions ?? []} onAdd={onAddServiceLine} />
        </>
      )}
    </div>
  );
}
