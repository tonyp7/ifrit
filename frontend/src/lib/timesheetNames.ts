import type { ServiceLineRow } from "@/types/timesheet";

// Accessible names for the controls of a timesheet row. A grid repeats the same control for
// every line and day, so each name has to say which one it is.

type Translate = (key: string, values: Record<string, string>) => string;

function lineName(t: Translate, row: ServiceLineRow): string {
  return row.service_line_name ?? t("(unnamed service line)", {});
}

/** The row in words: project, line and, on Reporting, the consultant. */
export function rowName(t: Translate, row: ServiceLineRow): string {
  return [row.project_name, lineName(t, row), row.consultant_name].filter(Boolean).join(", ");
}

/**
 * The day comes first, being what changes from one input to the next along a row. It is passed
 * already written out, so that a grid writes each day once and not once for every row.
 */
export function hoursInputName(t: Translate, row: ServiceLineRow, date: string): string {
  const values = {
    date,
    project: row.project_name,
    line: lineName(t, row),
  };
  return row.consultant_name
    ? t("{{date}}, {{consultant}}, {{project}}, {{line}}: hours", {
        ...values,
        consultant: row.consultant_name,
      })
    : t("{{date}}, {{project}}, {{line}}: hours", values);
}
