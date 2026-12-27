import { memo } from "react";
import { useTranslation } from "react-i18next";

import { LockServiceLineControl } from "@/components/timesheet/LockServiceLineControl";
import { RemoveServiceLineControl } from "@/components/timesheet/RemoveServiceLineControl";
import { lockedCellClass, serviceLineBorderColor } from "@/lib/timesheetColors";
import { isWeekend, toDayKey } from "@/lib/timesheetDates";
import { cellKey, formatHoursDisplay } from "@/lib/timesheetHours";
import { hoursInputName, rowName } from "@/lib/timesheetNames";
import { cn } from "@/lib/utils";
import type { EntryCell, ServiceLineRow } from "@/types/timesheet";

// Every prop but `entries` is compared by identity to decide whether the row is redrawn, so
// each must be a plain value or keep its identity while what it stands for is unchanged. Only
// this row's own cells are looked at in `entries`, so a value worked out from other rows' cells
// has to arrive as a prop of its own.
interface TimesheetDesktopGridRowProps {
  line: ServiceLineRow;
  /** Position in the grid, which picks the row's color. */
  index: number;
  isMonth: boolean;
  days: Date[];
  /** The days written out, for the inputs' names. */
  dayLabels: string[];
  entries: Record<string, EntryCell>;
  total: number;
  isUnassigned: boolean;
  unassignedTitle: string | undefined;
  /** Undefined where the screen has no lock control. */
  isFullyLocked: boolean | undefined;
  /** These two are undefined where the screen has no remove control. */
  hasEntries: boolean | undefined;
  hasLockedEntries: boolean | undefined;
  periodLabel: string;
  onCellChange: (userId: string, serviceLineId: string, dayKey: string, value: string) => void;
  onCellFocus: (userId: string, serviceLineId: string, dayKey: string) => void;
  onCellBlur: (
    userId: string,
    serviceLineId: string,
    dayKey: string,
    badInput: boolean,
  ) => void;
  onFocusDay: (dayKey: string) => void;
  onToggleLock: (userId: string, serviceLineId: string) => Promise<void>;
  onRemoveServiceLine: (userId: string, serviceLineId: string) => void;
  onClearAndRemoveServiceLine: (userId: string, serviceLineId: string) => Promise<void>;
}

function Row({
  line,
  index,
  isMonth,
  days,
  dayLabels,
  entries,
  total,
  isUnassigned,
  unassignedTitle,
  isFullyLocked,
  hasEntries,
  hasLockedEntries,
  periodLabel,
  onCellChange,
  onCellFocus,
  onCellBlur,
  onFocusDay,
  onToggleLock,
  onRemoveServiceLine,
  onClearAndRemoveServiceLine,
}: TimesheetDesktopGridRowProps) {
  const { t } = useTranslation(["timesheet"]);
  const firstColWidth = isMonth ? "w-[var(--grid-first)]" : "w-60 min-w-60 max-w-60";
  const lastColWidth = isMonth ? "w-16" : "min-w-20";
  // See the grid's note on Month view's paddings.
  const dayCellPadding = isMonth ? "px-0.5 py-1" : "p-1";
  const dayInputPadding = isMonth ? "px-0 py-1" : "p-1";

  return (
    <tr>
      <td
        className={cn(
          "bg-background sticky left-0 z-10 border-r border-b border-l-4 p-2",
          firstColWidth,
          serviceLineBorderColor(index),
        )}
      >
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium" title={line.project_name}>
              {line.project_name}
            </p>
            <p
              className="text-muted-foreground truncate text-xs"
              title={line.service_line_name ?? t("(unnamed service line)")}
            >
              {line.service_line_name ?? t("(unnamed service line)")}
            </p>
            {/* Reporting only: a row here can belong to any consultant,
                not just one implicit owner, so the label needs a third
                line to disambiguate. */}
            {line.consultant_name && (
              <p
                className="text-muted-foreground truncate text-xs"
                title={line.consultant_name}
              >
                {line.consultant_name}
              </p>
            )}
          </div>
          {isFullyLocked !== undefined && (
            <LockServiceLineControl
              rowName={rowName(t, line)}
              isFullyLocked={isFullyLocked}
              onToggle={() => onToggleLock(line.user_id, line.service_line_id)}
            />
          )}
          {hasEntries !== undefined && hasLockedEntries !== undefined && (
            <RemoveServiceLineControl
              rowName={rowName(t, line)}
              hasEntries={hasEntries}
              hasLockedEntries={hasLockedEntries}
              isUnassigned={isUnassigned}
              periodLabel={periodLabel}
              onRemove={() => onRemoveServiceLine(line.user_id, line.service_line_id)}
              onConfirmedClear={() =>
                onClearAndRemoveServiceLine(line.user_id, line.service_line_id)
              }
            />
          )}
        </div>
      </td>
      {days.map((day, dayIndex) => {
        const dayKey = toDayKey(day);
        const key = cellKey(line.user_id, line.service_line_id, dayKey);
        const cell = entries[key];
        const locked = cell?.is_locked ?? false;
        const unassigned = !locked && isUnassigned;
        const weekend = isWeekend(day);
        // Resolved to a single class, not left as several `cn()` entries that
        // could combine: `cn()`/`tailwind-merge` treats same-property
        // background-color utilities as conflicting and silently drops all but
        // the last one, so e.g. `isWeekend && "bg-muted/40"` plus
        // `locked && "bg-slate-200"` on the same weekend+locked cell would only
        // ever render the slate, losing the weekend shading entirely. Each branch
        // here already bakes the weekend variant in, so there's nothing left to
        // merge/collide. Locked still wins over unassigned if both apply.
        const backgroundClass = locked
          ? lockedCellClass(weekend)
          : unassigned
            ? weekend
              ? "bg-muted/80"
              : "bg-muted/60"
            : weekend
              ? "bg-muted/40"
              : undefined;
        return (
          <td
            key={dayKey}
            className={cn("border-b text-center", dayCellPadding, backgroundClass)}
          >
            <input
              type="number"
              step={0.5}
              min={0}
              max={24}
              inputMode="decimal"
              disabled={locked || unassigned}
              title={
                unassigned
                  ? (unassignedTitle ??
                    t(
                      "This consultant is no longer assigned to this service line — read-only.",
                    ))
                  : undefined
              }
              value={cell?.hours ?? ""}
              onChange={(e) =>
                onCellChange(line.user_id, line.service_line_id, dayKey, e.target.value)
              }
              onBlur={(e) =>
                onCellBlur(
                  line.user_id,
                  line.service_line_id,
                  dayKey,
                  e.currentTarget.validity.badInput,
                )
              }
              onFocus={() => {
                onCellFocus(line.user_id, line.service_line_id, dayKey);
                onFocusDay(dayKey);
              }}
              aria-label={hoursInputName(t, line, dayLabels[dayIndex])}
              className={cn(
                "w-full rounded border border-transparent bg-transparent text-center text-sm transition-colors outline-none",
                dayInputPadding,
                // At-rest + hover affordance for editable cells only (see
                // conversation before this change): reuses this project's
                // own tokens: bg-muted is already used for weekend shading
                // in this same grid, hover:bg-secondary/50 is the exact
                // convention TableRow (ui/table.tsx) already uses elsewhere.
                // `enabled:` scopes both so a locked cell stays visually
                // flat, distinguishing editable from locked at a glance.
                "enabled:bg-muted/20 enabled:hover:bg-secondary/50",
                // `!` (important) here isn't decorative: without it, focus
                // loses to the enabled:* rules above on equal specificity
                // (Tailwind sorts `enabled:` after `focus:` in its generated
                // cascade), so a focused cell would silently keep showing
                // the at-rest/hover tint instead of the intended solid
                // focus background. Confirmed via computed styles before
                // adding this.
                "focus:!border-input focus:!bg-background",
                // Matches ui/input.tsx's own disabled convention
                // (cursor-not-allowed + opacity-50) rather than a
                // one-off treatment.
                "disabled:cursor-not-allowed disabled:opacity-50",
                "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none",
              )}
            />
          </td>
        );
      })}
      <td
        className={cn(
          "bg-background sticky right-0 z-10 border-b border-l p-2 text-right font-medium",
          lastColWidth,
        )}
      >
        {t("{{hours}}h", {
          hours: formatHoursDisplay(total),
        })}
      </td>
    </tr>
  );
}

// An edit replaces only the objects of the cells it changes, so identity says whether one did.
function sameRow(prev: TimesheetDesktopGridRowProps, next: TimesheetDesktopGridRowProps) {
  const names = Object.keys(next) as (keyof TimesheetDesktopGridRowProps)[];
  return names.every((name) => {
    if (name !== "entries") return Object.is(prev[name], next[name]);
    return next.days.every((day) => {
      const key = cellKey(next.line.user_id, next.line.service_line_id, toDayKey(day));
      return prev.entries[key] === next.entries[key];
    });
  });
}

// A report holds thousands of cells, and most changes concern one of them.
export const TimesheetDesktopGridRow = memo(Row, sameRow);
