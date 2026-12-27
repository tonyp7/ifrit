import { useCallback, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { ApiError } from "@/api/client";
import { setServiceLineLock, upsertTimeEntries } from "@/api/timeEntries";
import { errorMessage } from "@/hooks/useTimesheetGrid";
import { toDayKey } from "@/lib/timesheetDates";
import { createPendingSaves } from "@/lib/pendingSaves";
import { seedReportGrid } from "@/lib/timesheetGridSeed";
import {
  applySaveResult,
  LOCKED_MESSAGE_DURATION_MS,
  lockedRefusalMessage,
} from "@/lib/timesheetSave";
import {
  cellKey,
  formatHours,
  isUnchangedHours,
  normalizeHours,
  sumHours,
} from "@/lib/timesheetHours";
import type {
  EntryCell,
  ServiceLineRow,
  TimeEntryUpsertResult,
  TimesheetReportRow,
} from "@/types/timesheet";

export interface UseReportGridOptions {
  days: Date[];
  // Reporting's row data, one row per (consultant, service_line) pair, already
  // sorted server-side (full_name, project_name, service_line_name,
  // service_line_id). A new array reference re-seeds all local state below (see
  // the re-seed below), produced on every period/filter change.
  rows: TimesheetReportRow[];
}

// Reporting's counterpart to useTimesheetGrid: deliberately a separate, lighter
// hook rather than forced through that one: Reporting's row set is entirely
// filter-driven (no "Add service line"/"Remove" affordance, per its own spec), and
// a single grid instance here spans many different consultants at once, unlike
// useTimesheetGrid's one-owner-per-instance design. What IS shared: the same
// cellKey/formatHours/normalizeHours utilities, the same bulk PUT /time-entries
// and PUT /time-entries/lock endpoints, and: critically: the exact same
// TimesheetDesktopGrid/TimesheetMobileView components this hook's return value
// feeds into, via the same widened (userId, serviceLineId, ...) callback shape
// useTimesheetGrid's own handlers already use.
export function useReportGrid({ days, rows }: UseReportGridOptions) {
  const { t } = useTranslation(["timesheet"]);

  const [entries, setEntries] = useState<Record<string, EntryCell>>(
    () => seedReportGrid(rows).entries,
  );
  // Each cell's hours as they were when it gained focus: the baseline handleCellBlur
  // compares against to skip saves when nothing changed. A ref, not state: it must
  // not trigger renders and is only ever read from the blur handler.
  const focusValueRef = useRef<Record<string, string>>({});
  const [pendingSaves] = useState(createPendingSaves);
  // Whether each (user_id, service_line_id) pair is currently assigned, per the
  // backend's narrower is_assigned rule (see TimesheetReportRowOut): what
  // isUnassignedInPeriod below reads, instead of computing eligibility
  // client-side the way useTimesheetGrid does from a fetched eligible-lines list.
  const [assignedByPair, setAssignedByPair] = useState<Record<string, boolean>>(
    () => seedReportGrid(rows).assignedByPair,
  );
  // The row's project_status, for unassignedTooltip below: already sent on
  // every row (TimesheetReportRowOut.project_status), so this needs no extra
  // fetch or backend change.
  const [projectStatusByPair, setProjectStatusByPair] = useState<Record<string, string>>(
    () => seedReportGrid(rows).projectStatusByPair,
  );

  const serviceLines: ServiceLineRow[] = useMemo(
    () =>
      rows.map((row) => ({
        service_line_id: row.service_line_id,
        service_line_name: row.service_line_name,
        project_id: row.project_id,
        project_name: row.project_name,
        user_id: row.user_id,
        consultant_name: row.full_name,
      })),
    [rows],
  );

  // Re-seed all of the above whenever the report's rows are replaced (a period or filter
  // change). Done while rendering, by comparing with the rows the state was last seeded from,
  // rather than in an effect: an effect would first render the grid from the previous rows'
  // state and then render again.
  const [seededFromRows, setSeededFromRows] = useState(rows);
  if (seededFromRows !== rows) {
    const seed = seedReportGrid(rows);
    setSeededFromRows(rows);
    setEntries(seed.entries);
    setAssignedByPair(seed.assignedByPair);
    setProjectStatusByPair(seed.projectStatusByPair);
  }

  const isUnassignedInPeriod = useCallback(
    (userId: string, serviceLineId: string) =>
      assignedByPair[`${userId}__${serviceLineId}`] !== true,
    [assignedByPair],
  );

  // Distinguishes *why* a cell is read-only, using only the project_status
  // already sent on every row, not a full reason taxonomy (that would also
  // need the service line's own active flag and a real "never assigned at all"
  // signal, neither of which is sent today): when the project itself isn't
  // active, that's almost certainly the actual cause, and saying so beats
  // always claiming the consultant was personally removed, which often isn't
  // true (e.g. a freshly Duplicated project, still Draft, with every
  // assignment copied over verbatim). Falls back to the original generic
  // message when the project *is* active, that's the one case this can't
  // disambiguate further without backend changes (service line deactivated vs.
  // genuinely never assigned).
  const unassignedTooltip = useCallback(
    (userId: string, serviceLineId: string) => {
      const status = projectStatusByPair[`${userId}__${serviceLineId}`];
      if (status === "draft") {
        return t("This service line is read-only because the project is still in Draft.");
      }
      if (status === "closed") {
        return t("This service line is read-only because the project has been closed.");
      }
      return t("This consultant is no longer assigned to this service line — read-only.");
    },
    [projectStatusByPair, t],
  );

  const isFullyLockedInPeriod = useCallback(
    (userId: string, serviceLineId: string) =>
      days.every(
        (day) => entries[cellKey(userId, serviceLineId, toDayKey(day))]?.is_locked === true,
      ),
    [days, entries],
  );

  const dayTotal = useCallback(
    (dayKey: string) =>
      sumHours(
        serviceLines.map(
          (line) => entries[cellKey(line.user_id, line.service_line_id, dayKey)]?.hours,
        ),
      ),
    [serviceLines, entries],
  );

  const serviceLineTotal = useCallback(
    (userId: string, serviceLineId: string) =>
      sumHours(
        days.map((day) => entries[cellKey(userId, serviceLineId, toDayKey(day))]?.hours),
      ),
    [days, entries],
  );

  const periodTotal = useMemo(
    () =>
      serviceLines.reduce(
        (sum, line) => sum + serviceLineTotal(line.user_id, line.service_line_id),
        0,
      ),
    [serviceLines, serviceLineTotal],
  );

  function handleCellChange(
    userId: string,
    serviceLineId: string,
    dayKey: string,
    value: string,
  ) {
    const key = cellKey(userId, serviceLineId, dayKey);
    setEntries((prev) => ({
      ...prev,
      [key]: { hours: value, is_locked: prev[key]?.is_locked ?? false },
    }));
  }

  function handleCellFocus(userId: string, serviceLineId: string, dayKey: string) {
    const key = cellKey(userId, serviceLineId, dayKey);
    focusValueRef.current[key] = entries[key]?.hours ?? "";
  }

  async function handleCellBlur(
    userId: string,
    serviceLineId: string,
    dayKey: string,
    badInput: boolean,
  ) {
    const key = cellKey(userId, serviceLineId, dayKey);
    const baseline = focusValueRef.current[key];
    delete focusValueRef.current[key];

    // A number input holding unparseable text (e.g. "1e") reports "", which would
    // otherwise be read as "clear this cell" and delete the saved entry: put the
    // value the cell had on focus back and send nothing.
    if (badInput) {
      if (baseline !== undefined) {
        setEntries((prev) => {
          const next = { ...prev };
          if (Number(baseline) > 0) {
            next[key] = { hours: baseline, is_locked: prev[key]?.is_locked ?? false };
          } else {
            delete next[key];
          }
          return next;
        });
      }
      return;
    }

    const corrected = normalizeHours(entries[key]?.hours ?? "", baseline || "0");

    // Writing the shown value back would redraw the grid for nothing: most cells lose focus
    // without having been touched.
    const shown = entries[key]?.hours;
    if (Number(corrected) === 0) {
      if (shown !== undefined) {
        setEntries((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    } else if (shown !== corrected) {
      setEntries((prev) => ({ ...prev, [key]: { hours: corrected, is_locked: false } }));
    }

    // Nothing changed since focus (a plain tab-through, or an edit that normalizes
    // back to the same value): no save. Matters most here: a manager
    // tabbing through a consultant's row must not take over last_updated_by.
    if (isUnchangedHours(baseline, corrected)) return;

    function apply(result: TimeEntryUpsertResult | null) {
      setEntries((prev) => applySaveResult(prev, key, result, baseline ?? ""));
    }

    try {
      // Always an array, per the bulk endpoint's contract, and always an
      // explicit user_id here, never omitted: Reporting never edits an implicit
      // "caller's own" entry the way My Timesheet does, every row has a known
      // owner.
      const request = upsertTimeEntries([
        { service_line_id: serviceLineId, date: dayKey, hours: corrected, user_id: userId },
      ]);
      pendingSaves.track(`${userId}__${serviceLineId}`, request);
      const [result] = await request;
      apply(result);
      if (result.ok) return;
      if (result.error === "locked") {
        const { title, description } = lockedRefusalMessage(
          t,
          result,
          rows.find((row) => row.user_id === userId)?.full_name,
        );
        toast.error(title, { description, duration: LOCKED_MESSAGE_DURATION_MS });
      } else {
        toast.error(errorMessage(result.error, t));
      }
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("Failed to save time entry."));
      apply(null);
    }
  }

  async function handleToggleLock(userId: string, serviceLineId: string) {
    const nextLocked = !isFullyLockedInPeriod(userId, serviceLineId);
    try {
      await pendingSaves.settled(`${userId}__${serviceLineId}`);
      const updated = await setServiceLineLock({
        user_id: userId,
        service_line_id: serviceLineId,
        start_date: toDayKey(days[0]),
        end_date: toDayKey(days[days.length - 1]),
        locked: nextLocked,
      });
      setEntries((prev) => {
        const next = { ...prev };
        const updatedByDate = new Map(updated.map((entry) => [entry.date, entry]));
        for (const day of days) {
          const dayKey = toDayKey(day);
          const key = cellKey(userId, serviceLineId, dayKey);
          const entry = updatedByDate.get(dayKey);
          if (entry) {
            next[key] = {
              hours: formatHours(Number(entry.hours)),
              is_locked: entry.is_locked,
            };
          } else if (!nextLocked) {
            // Unlock deleted this gap-day row (it had no real hours): same as
            // useTimesheetGrid's applyLockResult.
            delete next[key];
          }
        }
        return next;
      });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t("Failed to update lock state."));
    }
  }

  return {
    entries,
    serviceLines,
    isUnassignedInPeriod,
    unassignedTooltip,
    isFullyLockedInPeriod,
    dayTotal,
    serviceLineTotal,
    periodTotal,
    handleCellChange,
    handleCellFocus,
    handleCellBlur,
    handleToggleLock,
  };
}
