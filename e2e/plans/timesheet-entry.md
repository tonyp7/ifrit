# A consultant records hours and they persist

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/timesheet-entry/timesheet-entry.seed.spec.ts`. Tests in `e2e/tests/timesheet-entry/`.

Preconditions: a new engagement (`newEngagement`): an `Active` project P with one service line L, and a new consultant assigned to L with no time entries. The test signs in as that consultant; locale en-US, UTC.

Dates: "today" is the current UTC date, computed when the test runs. D is its day of the month, W its short English weekday ("Mon" to "Sun"), "Month YYYY" its long month and year, N its ISO week number. Today is inside both the current month and the current Monday-to-Sunday week, so no navigation is needed on any day.

Layouts: desktop opens on choice "Month" with a grid; the phone (390x844) opens on choice "Week" with a day strip and one detail card.

Locators:

- Hours inputs are spinbuttons all named "Hours". Desktop: take the row filtered by the text of P, then `getByRole("spinbutton", { name: "Hours" }).nth(D - 1)`. The cells have no date in their name, so position within the month (column headers 1 to the last day) is the only role-based way. Phone: the detail card holds the only spinbutton "Hours" (one line).
- "Add service line" is a combobox with no accessible name: `getByRole("combobox").filter({ hasText: "Add service line" })`.
- Phone day chips are buttons named "W D <total>h": match `^W D ` with a regular expression.
- Phone bottom bar: the labels "Today:" and "Month to date:" are followed by the value in the same line; assert the text of the containing element.

## Test Scenarios

### 1. Timesheet entry

**Seed:** `e2e/tests/timesheet-entry/timesheet-entry.seed.spec.ts`

#### 1.1. A consultant records hours for today and they persist

**File:** `e2e/tests/timesheet-entry/record-hours.spec.ts`

**Steps:**

1. Sign in as the seeded consultant and open `/`. - expect: Desktop: radio "Month" is checked, with text "Month YYYY" and "Total: 0h" - expect: Phone: radio "Week" is checked, with text "Week N" and "Total: 0h" - expect: Text "No service lines added yet. Use “Add service line” below to start logging time." is shown
2. Click the "Add service line" combobox and click the option named "P — L" (the seeded project, an em dash, the seeded line). - expect: The message is gone - expect: Desktop: a row shows P, L and a button "Remove service line" - expect: Phone: the detail card shows P, L, a spinbutton "Hours" and a button "Remove service line"
3. Phone only: tap today's day chip. - expect: Level-2 heading with today's weekday, month and day (for example the form "Saturday, August 1")
4. Type `7.5` into today's hours input without leaving it (desktop: the spinbutton at position D - 1 in P's row; phone: the card's spinbutton). - expect: Text "Total: 7.5h" is shown before the cell is saved - expect: Desktop: P's row ends with cell "7.5h" - expect: Phone: today's chip name ends with "7.5h" and the bottom bar reads "Month to date: 7.5h"
5. Start waiting for the `PUT /api/time-entries` response, then press Tab. - expect: The response is 200 - expect: The input still reads 7.5 - expect: Phone: the bottom bar still reads "Month to date: 7.5h"
6. Reload the page. - expect: Desktop: P's row is shown without adding the line again, its spinbutton at position D - 1 reads 7.5, and text "Total: 7.5h" is shown - expect: Phone: text "Total: 7.5h" is shown and today's chip name ends with "7.5h"
7. Phone only: tap today's day chip. - expect: The card shows P and L and the spinbutton reads 7.5 - expect: The bottom bar reads "Today: 7.5h" and, once loaded, "Month to date: 7.5h"
