# A manager exports the report

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/report-export/report-export.seed.spec.ts`. Tests in `e2e/tests/report-export/`.

Preconditions: a new engagement (`newEngagement`): project P, service line L, a new manager M listed on P, a new consultant C assigned to L, with 6 hours on L today (`enterTime`). The test signs in as M; locale en-US, UTC.

Dates: "today" is the current UTC date, computed when the test runs. The report period is today's month, so the expected file name is `<month>-<year>.pdf`: the English month name in lower case and the four-digit year of today (form `august-2031.pdf`). No filter is selected, so the name has no project or consultant part.

The contents of the file are not checked.

## Test Scenarios

### 1. Report export

**Seed:** `e2e/tests/report-export/report-export.seed.spec.ts`

#### 1.1. A manager exports the month's report

**File:** `e2e/tests/report-export/download-report.spec.ts`

**Steps:**

1. Open `/`, then click link "Reporting". - expect: Address `/reporting`, choice "Month" checked - expect: A row shows P, L and C's name, and text "Total: 6h" is shown
2. Click button "Export". - expect: Menu "Export" has enabled menuitems "Export as PDF", "Export as Excel" and "Export as CSV" - expect: Below them is the text "Export as…" with menuitemradio "Hours" (checked) and "Days" (not checked)
3. Start waiting for the `download` event and the `GET /api/time-entries/report/export` response, then click menuitem "Export as PDF". - expect: The response is 200 with content type `application/pdf` - expect: A file is downloaded with the suggested name `<month>-<year>.pdf` and `download.failure()` is null - expect: The page is still `/reporting` and P's row is still shown
4. Click button "Export", then menuitemradio "Days". - expect: "Days" is checked and "Hours" is not - expect: The menu stays open and no further export is requested
5. Start waiting for the `download` event, then click menuitem "Export as Excel". - expect: The request asks for `unit=days` - expect: A file that is not empty is downloaded with the suggested name `<month>-<year>.xlsx`
6. Make every export request fail (abort it in the browser), click button "Export", then menuitem "Export as CSV". - expect: The toast "Failed to export." - expect: Button "Export" is enabled, the page is still `/reporting`, and P's row and "Total: 6h" are still shown
7. Click link "Timesheet", then link "Reporting", then button "Export". - expect: "Hours" is checked and "Days" is not
