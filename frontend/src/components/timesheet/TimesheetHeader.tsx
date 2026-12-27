import { ChevronLeft, ChevronRight } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { formatMonthLabel, getIsoWeekNumber } from "@/lib/timesheetDates";
import { formatHoursDisplay } from "@/lib/timesheetHours";
import type { PeriodType } from "@/types/timesheet";

// The look of a segmented control: the chosen item is raised out of a tinted track.
const PERIOD_ITEM =
  "hover:text-muted-foreground data-[state=on]:bg-background data-[state=on]:text-foreground data-[state=on]:hover:bg-background data-[state=on]:hover:text-foreground h-8 min-w-0 rounded-sm px-3 hover:bg-transparent data-[state=on]:shadow-sm";

interface TimesheetHeaderProps {
  periodType: PeriodType;
  periodDate: Date;
  periodTotal: number;
  onPeriodTypeChange: (next: PeriodType) => void;
  onNavigate: (direction: 1 | -1) => void;
}

export function TimesheetHeader({
  periodType,
  periodDate,
  periodTotal,
  onPeriodTypeChange,
  onNavigate,
}: TimesheetHeaderProps) {
  const { t } = useTranslation(["timesheet"]);

  const label =
    periodType === "month"
      ? formatMonthLabel(periodDate)
      : t("Week {{number}}", { number: getIsoWeekNumber(periodDate) });

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
      <ToggleGroup
        type="single"
        value={periodType}
        // Pressing the current choice again reports an empty value: it stays chosen.
        onValueChange={(value) => value && onPeriodTypeChange(value as PeriodType)}
        aria-label={t("Period")}
        className="bg-secondary text-muted-foreground inline-flex h-10 gap-0 rounded-md p-1"
      >
        <ToggleGroupItem value="week" className={PERIOD_ITEM}>
          {t("Week")}
        </ToggleGroupItem>
        <ToggleGroupItem value="month" className={PERIOD_ITEM}>
          {t("Month")}
        </ToggleGroupItem>
      </ToggleGroup>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("Previous", { ns: "common" })}
          onClick={() => onNavigate(-1)}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <span className="min-w-32 text-center text-sm font-medium">{label}</span>
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={t("Next", { ns: "common" })}
          onClick={() => onNavigate(1)}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>

      <div className="text-sm font-semibold">
        {t("Total: {{hours}}", {
          hours: t("{{hours}}h", { hours: formatHoursDisplay(periodTotal) }),
        })}
      </div>
    </div>
  );
}
