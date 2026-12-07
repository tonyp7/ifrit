import { currentLocale } from "@/lib/language";
import { parseDayKey } from "@/lib/timesheetDates";
import { formatHours, formatHoursDisplay } from "@/lib/timesheetHours";
import type { EntryCell, TimeEntryUpsertResult } from "@/types/timesheet";

// Long enough to be noticed by someone whose eyes are on the cells, not on the corner of
// the screen where the message appears.
export const LOCKED_MESSAGE_DURATION_MS = 8000;

// The grid state after one cell's save has been answered, so that a cell never keeps
// showing hours the server didn't store. `result` is null when the request itself failed.
// `valueOnFocus` is what the cell held before the edit: by the time a save is sent, the
// grid state already holds the new text, so it can't be used to undo.
export function applySaveResult(
  entries: Record<string, EntryCell>,
  key: string,
  result: TimeEntryUpsertResult | null,
  valueOnFocus: string,
): Record<string, EntryCell> {
  const next = { ...entries };
  const stored = result?.entry;

  if (result?.error === "locked") {
    // The server's value wins: the day may have been corrected before it was locked, in
    // which case this screen never saw what is stored.
    next[key] = {
      hours: stored ? formatHours(Number(stored.hours)) : valueOnFocus,
      is_locked: stored?.is_locked ?? true,
    };
  } else if (result?.ok && stored) {
    next[key] = { hours: formatHours(Number(stored.hours)), is_locked: stored.is_locked };
  } else if (!result?.ok && Number(valueOnFocus) > 0) {
    next[key] = { hours: valueOnFocus, is_locked: false };
  } else {
    // A successful delete, or a failed first save of an empty cell.
    delete next[key];
  }
  return next;
}

function formatRefusedDay(dayKey: string): string {
  return new Intl.DateTimeFormat(currentLocale(), {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parseDayKey(dayKey));
}

// What to say about a cell edit refused because the day is locked. It names the day because
// the message appears away from the cell and the cursor has usually moved on; Reporting
// also names the consultant, since its grid holds many people's days.
export function lockedRefusalMessage(
  t: (key: string, values: Record<string, string>) => string,
  result: TimeEntryUpsertResult,
  consultant?: string,
): { title: string; description: string } {
  const date = formatRefusedDay(result.date);
  return {
    title: consultant
      ? t("{{consultant}}, {{date}} is locked", { consultant, date })
      : t("{{date}} is locked", { date }),
    description: t("Your change was not saved. It stays at {{hours}}h.", {
      hours: formatHoursDisplay(Number(result.entry?.hours ?? 0)),
    }),
  };
}
