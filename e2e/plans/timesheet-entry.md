# A consultant records hours and they persist

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/timesheet-entry/timesheet-entry.seed.spec.ts`. Tests in `e2e/tests/timesheet-entry/`.

Preconditions: a new engagement (`newEngagement`): an `Active` project P with one service line L, and a new consultant assigned to L with no time entries. The test signs in as that consultant; locale en-US, UTC.

Dates: "today" is the current UTC date, computed when the test runs. D is its day of the month, W its short English weekday ("Mon" to "Sun"), "Month YYYY" its long month and year, N its ISO week number. Today is inside both the current month and the current Monday-to-Sunday week, so no navigation is needed on any day.

Layouts: desktop opens on choice "Month" with a grid; the phone (390x844) opens on choice "Week" with a day strip and one detail card.

Locators:

- Hours inputs are spinbuttons named "<weekday, month day>, P, L: hours". Test 1.1 matches them by "Hours". Desktop: take the row filtered by the text of P, then `getByRole("spinbutton", { name: "Hours" }).nth(D - 1)`. It picks the day by position within the month; tests 1.2 to 1.4 match the date in the name instead. Phone: the detail card holds the only spinbutton "Hours" (one line).
- "Add service line" is a combobox of that name.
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

---

Tests 1.2 to 1.4: desktop only (1.2 also narrows its window to a phone's), no `@smoke`. Status: checked against the running app.

Names used below: an hours input is the spinbutton "<weekday, month day>, <project>, <line>: hours"; a row's remove button is "Remove service line: <project>, <line>". "The message" is "No service lines added yet. Use “Add service line” below to start logging time.". Days that must exist in any month are the 1st, 2nd and 3rd of the current month.

#### 1.2. A consultant's first weeks

**File:** `e2e/tests/timesheet-entry/first-week.spec.ts`

Preconditions, through the API: a new manager; a new consultant; project D in `Draft` with a line assigned to the consultant.

**Steps:**

1. Sign in as the manager (no consultant role, on no line) and open `/`. - expect: No message and no "Add service line" control; "Total: 0h"
2. Sign in as the consultant and open `/`. - expect: The same: D's line cannot be worked on, so nothing is offered, at desktop and at phone width
3. Through the API, give the consultant two lines on an `Active` project P, one line on a `Closed` project and one deactivated line on P. Hold back the request for eligible service lines, then reload. - expect: No message while it is held - expect: Once released, the message and "Add service line" are shown, at desktop and at phone width
4. Open "Add service line". - expect: Exactly P's two active lines are offered
5. Choose the line that sorts second, then the other. - expect: Two rows of P, ordered by line name; the message is gone
6. In the 1st of the month of one row, type 30 and leave the cell. - expect: 24
7. In the 2nd, type 3.2 and leave. - expect: 3
8. Make saves fail (abort the request), change that 3 to 5 and leave. - expect: The cell shows 3 again and an error toast is shown. Restore saving.
9. Focus the cell of the 20th, then choose "Week". - expect: The week containing the 20th, its first column a Monday, with the rows in the same order
10. Choose "Next", then "Previous". - expect: The week number goes up by one and back
11. Choose "Month", add no hours to the second row, then "Next". - expect: Neither the second line nor any line without hours that month is shown
12. Choose "Previous" twice, to the month before the current one, then "Week". - expect: The week shown contains the last day of that month

#### 1.3. What a consultant can no longer change

**File:** `e2e/tests/timesheet-entry/locked-and-removed.spec.ts`

Preconditions, through the API: a manager and a consultant on project P with lines A to F. Hours this month: A on the 1st and 2nd; B on the 1st, after which the consultant is removed from B; C on the 1st, locked, after which the consultant is removed from C; E and F 8 hours on the 1st and 2nd. D has none.

**Steps:**

1. Sign in as the consultant and open `/`. - expect: B's row is still shown with its hours
2. Look at B's cells. - expect: Read-only and greyed, with a tooltip saying the consultant is no longer assigned
3. Look at C's cell of the 1st. - expect: Read-only with the hatched locked background, and no "no longer assigned" tooltip
4. Add D from "Add service line", then remove it. - expect: It disappears at once; no dialog and no save request
5. Remove A, and in the dialog choose "Cancel". - expect: A and its hours are unchanged
6. Remove A again and confirm. - expect: The dialog names the current month; one save request carries zero for both days; A's row is gone
7. Through the API, lock E's 1st day. On the still open screen, change that 8 to 3 and leave. - expect: The cell shows 8, locked and read-only - expect: A message names the day and says it stays at 8h
8. Open F's remove dialog. Through the API, lock F's 1st day. Confirm. - expect: F's row stays; its 2nd day is empty; its 1st shows 8, locked - expect: An error says the clear was incomplete

#### 1.4. The month grid at different window widths

**File:** `e2e/tests/timesheet-entry/grid-widths.spec.ts`

Preconditions: a consultant on one line of a project with a long name (the project builder needs a name option); 12.5 hours on the 1st of a 31-day month. The test starts at 1920 pixels wide and uses "Previous" or "Next" to reach that month.

**Steps:**

1. At 1920 wide, open the month. - expect: No horizontal scrollbar; note the width of a day column - expect: The header row, the "Timesheet" column, the total column are sticky, and there is a row of day totals - expect: The long name is cut with an ellipsis and its full text is the hover title
2. Resize to 1710. - expect: No horizontal scrollbar; day columns about 43 pixels, narrower than at 1920
3. Resize to 1470. - expect: No horizontal scrollbar; first column 176 pixels; every day column at least 36
4. Resize to 1446. - expect: The input with 12.5 shows the whole value (its content is no wider than the input)
5. Resize to 1280 and scroll the grid to its right end. - expect: The grid scrolls; the first and total columns are still in view
6. Resize to 1710 and choose "Week". - expect: No horizontal scrollbar
