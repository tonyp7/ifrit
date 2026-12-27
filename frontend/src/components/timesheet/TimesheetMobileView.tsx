import { Trans, useTranslation } from "react-i18next";

import { AddServiceLineSelect } from "@/components/timesheet/AddServiceLineSelect";
import { LockServiceLineControl } from "@/components/timesheet/LockServiceLineControl";
import { RemoveServiceLineControl } from "@/components/timesheet/RemoveServiceLineControl";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { lockedCellClass, serviceLineBorderColor } from "@/lib/timesheetColors";
import { formatFullDate, formatWeekdayShort, isToday, toDayKey } from "@/lib/timesheetDates";
import { hoursInputName, rowName } from "@/lib/timesheetNames";
import { cellKey, formatHoursDisplay } from "@/lib/timesheetHours";
import { shouldShowAddLineHint } from "@/lib/timesheetServiceLines";
import type { EligibleServiceLine, EntryCell, ServiceLineRow } from "@/types/timesheet";

interface TimesheetMobileViewProps {
  days: Date[];
  selectedKey: string;
  onSelectDay: (dayKey: string) => void;
  serviceLines: ServiceLineRow[];
  entries: Record<string, EntryCell>;
  dayTotal: (dayKey: string) => number;
  monthToDateTotal?: number;
  /** My Timesheet only (default true): Reporting hides it: it has no month-to-date
   * figure of its own and relies on the shared header's period total instead. */
  showSummaryFooter?: boolean;
  periodLabel: string;
  /** My Timesheet only: see TimesheetDesktopGrid's identical props for
   * why these (and the two below) are optional here. */
  addOptions?: EligibleServiceLine[];
  onAddServiceLine?: (serviceLineId: string) => void;
  hasEntriesInPeriod?: (userId: string, serviceLineId: string) => boolean;
  hasLockedEntriesInPeriod?: (userId: string, serviceLineId: string) => boolean;
  /** The entry owner is no longer currently assigned to this service line:
   * read-only regardless of lock. */
  isUnassignedInPeriod: (userId: string, serviceLineId: string) => boolean;
  /** Reporting only: see TimesheetDesktopGrid's identical prop. */
  unassignedTooltip?: (userId: string, serviceLineId: string) => string;
  onRemoveServiceLine?: (userId: string, serviceLineId: string) => void;
  onClearAndRemoveServiceLine?: (userId: string, serviceLineId: string) => Promise<void>;
  onCellChange: (userId: string, serviceLineId: string, dayKey: string, value: string) => void;
  onCellFocus: (userId: string, serviceLineId: string, dayKey: string) => void;
  onCellBlur: (
    userId: string,
    serviceLineId: string,
    dayKey: string,
    badInput: boolean,
  ) => void;
  /** My Timesheet never sets these: no lock control there. */
  isFullyLockedInPeriod?: (userId: string, serviceLineId: string) => boolean;
  onToggleLock?: (userId: string, serviceLineId: string) => Promise<void>;
}

export function TimesheetMobileView({
  days,
  selectedKey,
  onSelectDay,
  serviceLines,
  entries,
  dayTotal,
  monthToDateTotal = 0,
  showSummaryFooter = true,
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
  isFullyLockedInPeriod,
  onToggleLock,
}: TimesheetMobileViewProps) {
  const { t } = useTranslation(["timesheet"]);
  const selectedDate = days.find((d) => toDayKey(d) === selectedKey) ?? days[0];
  const selectedDateLabel = formatFullDate(selectedDate);

  return (
    <div className="flex flex-col md:hidden">
      <div className="flex gap-2 overflow-x-auto border-b p-3">
        {days.map((day) => {
          const dayKey = toDayKey(day);
          const selected = dayKey === selectedKey;
          const total = dayTotal(dayKey);
          return (
            <button
              key={dayKey}
              type="button"
              onClick={() => onSelectDay(dayKey)}
              className={cn(
                "flex shrink-0 flex-col items-center gap-0.5 rounded-md border px-3 py-2 text-xs",
                selected
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-input bg-background",
              )}
            >
              <span className="relative font-medium">
                {formatWeekdayShort(day)}
                {isToday(day) && (
                  <span
                    className={cn(
                      "absolute -top-1 -right-1.5 h-1.5 w-1.5 rounded-full",
                      selected ? "bg-primary-foreground" : "bg-primary",
                    )}
                  />
                )}
              </span>
              <span className="text-sm font-semibold">{day.getDate()}</span>
              <span className="opacity-80">
                {t("{{hours}}h", { hours: formatHoursDisplay(total) })}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col gap-4 p-4 pb-24">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold">{selectedDateLabel}</h2>
          <span className="text-sm font-medium">
            {t("{{hours}}h", { hours: formatHoursDisplay(dayTotal(selectedKey)) })}
          </span>
        </div>

        {shouldShowAddLineHint(serviceLines.length, addOptions?.length) && (
          <p className="text-muted-foreground text-sm">
            {t(
              "No service lines added yet. Use “Add service line” below to start logging time.",
            )}
          </p>
        )}

        <div className="flex flex-col gap-2">
          {serviceLines.map((line, index) => {
            const key = cellKey(line.user_id, line.service_line_id, selectedKey);
            const cell = entries[key];
            const locked = cell?.is_locked ?? false;
            const unassigned =
              !locked && isUnassignedInPeriod(line.user_id, line.service_line_id);
            return (
              <div
                key={`${line.user_id}__${line.service_line_id}`}
                className={cn(
                  "bg-card flex items-center gap-3 rounded-md border-l-4 p-3",
                  serviceLineBorderColor(index),
                  // Locked wins over unassigned if both apply.
                  locked && lockedCellClass(false),
                  unassigned && "bg-muted/60",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{line.project_name}</p>
                  <p className="text-muted-foreground truncate text-xs">
                    {line.service_line_name ?? t("(unnamed service line)")}
                  </p>
                  {/* Reporting only: see TimesheetDesktopGrid's identical addition. */}
                  {line.consultant_name && (
                    <p className="text-muted-foreground truncate text-xs">
                      {line.consultant_name}
                    </p>
                  )}
                </div>
                <Input
                  type="number"
                  step={0.5}
                  min={0}
                  max={24}
                  inputMode="decimal"
                  disabled={locked || unassigned}
                  title={
                    unassigned
                      ? (unassignedTooltip?.(line.user_id, line.service_line_id) ??
                        t(
                          "This consultant is no longer assigned to this service line: read-only.",
                        ))
                      : undefined
                  }
                  value={cell?.hours ?? ""}
                  onChange={(e) =>
                    onCellChange(
                      line.user_id,
                      line.service_line_id,
                      selectedKey,
                      e.target.value,
                    )
                  }
                  onFocus={() => onCellFocus(line.user_id, line.service_line_id, selectedKey)}
                  onBlur={(e) =>
                    onCellBlur(
                      line.user_id,
                      line.service_line_id,
                      selectedKey,
                      e.currentTarget.validity.badInput,
                    )
                  }
                  className="w-20 text-right"
                  aria-label={hoursInputName(t, line, selectedDateLabel)}
                />
                {isFullyLockedInPeriod && onToggleLock && (
                  <LockServiceLineControl
                    rowName={rowName(t, line)}
                    isFullyLocked={isFullyLockedInPeriod(line.user_id, line.service_line_id)}
                    onToggle={() => onToggleLock(line.user_id, line.service_line_id)}
                  />
                )}
                {hasEntriesInPeriod &&
                  hasLockedEntriesInPeriod &&
                  onRemoveServiceLine &&
                  onClearAndRemoveServiceLine && (
                    <RemoveServiceLineControl
                      rowName={rowName(t, line)}
                      hasEntries={hasEntriesInPeriod(line.user_id, line.service_line_id)}
                      hasLockedEntries={hasLockedEntriesInPeriod(
                        line.user_id,
                        line.service_line_id,
                      )}
                      isUnassigned={isUnassignedInPeriod(line.user_id, line.service_line_id)}
                      periodLabel={periodLabel}
                      onRemove={() => onRemoveServiceLine(line.user_id, line.service_line_id)}
                      onConfirmedClear={() =>
                        onClearAndRemoveServiceLine(line.user_id, line.service_line_id)
                      }
                    />
                  )}
              </div>
            );
          })}
        </div>

        {onAddServiceLine && (
          <AddServiceLineSelect options={addOptions ?? []} onAdd={onAddServiceLine} />
        )}
      </div>

      {showSummaryFooter && (
        <div className="bg-background/95 fixed inset-x-0 bottom-14 flex items-center justify-between border-t p-3 text-sm backdrop-blur">
          <span>
            <Trans
              t={t}
              i18nKey="Today: <strong>{{hours}}</strong>"
              values={{
                hours: t("{{hours}}h", { hours: formatHoursDisplay(dayTotal(selectedKey)) }),
              }}
              components={{ strong: <strong /> }}
            />
          </span>
          <span>
            <Trans
              t={t}
              i18nKey="Month to date: <strong>{{hours}}</strong>"
              values={{
                hours: t("{{hours}}h", { hours: formatHoursDisplay(monthToDateTotal) }),
              }}
              components={{ strong: <strong /> }}
            />
          </span>
        </div>
      )}
    </div>
  );
}
