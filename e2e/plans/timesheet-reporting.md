# A manager views, filters and edits a consultant's hours

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/timesheet-reporting/timesheet-reporting.seed.spec.ts`. Tests in `e2e/tests/timesheet-reporting/`.

Preconditions: a new engagement (`newEngagement`): project P, service line L, a new manager M listed on P, a new consultant C assigned to L, with 6 hours on L today (`enterTime`). So the filter has something to hide, a second new consultant C2 (`newAccount(["consultant"])`) is assigned to a second line L2 of P (`addServiceLine` with M's session) and has no hours. The test signs in as M; locale en-US, UTC. M is new, so P is the only project M is listed on.

Dates: "today" is the current UTC date, computed when the test runs. D is its day of the month, W its short English weekday. The period in view always contains today: the current month on desktop (choice "Month"), the current Monday-to-Sunday week on the phone (choice "Week", 390x844).

Locators:

- Desktop: a row is `getByRole("row")` filtered by the consultant's full name. Hours inputs are spinbuttons all named "Hours"; today's is `.nth(D - 1)` in the row (position is the only role-based way).
- Phone: there are no rows; the detail card lists, per line, the project, line and consultant names as plain paragraphs, one spinbutton "Hours" and one lock button, with no accessible group around them. With two consultants shown, a spinbutton cannot be tied to a consultant by role, label or text, and their order follows their random names. Read or edit C's input only while the list is filtered to C, when exactly one spinbutton remains.
- A filter button's name gains the number of selections, for example "Consultants 1".
- Choosing a filter reloads the rows. Wait for the `GET /api/time-entries/report?` response before typing, or the arriving rows can replace what was typed.

## Test Scenarios

### 1. Timesheet reporting

**Seed:** `e2e/tests/timesheet-reporting/timesheet-reporting.seed.spec.ts`

#### 1.1. A manager views, filters and edits a consultant's hours

**File:** `e2e/tests/timesheet-reporting/review-and-correct.spec.ts`

**Steps:**

1. Open `/`, then click link "Reporting". Phone: tap today's day chip (button matching `^W D `). - expect: Address `/reporting` - expect: Switch "Only see my projects" is checked; buttons "Consultants", "Projects", "Service Lines", "Project Status" and "Export" are shown - expect: Text "Total: 6h" is shown - expect: Desktop: one row shows P, L and C's name with today's spinbutton reading 6, and one row shows P, L2 and C2's name - expect: Phone: the card shows L and C's name, and L2 and C2's name - expect: There is no button "Remove service line"
2. Click button "Consultants", click the option named with C's full name, wait for the report response, then press Escape. - expect: The button is named "Consultants 1" - expect: C2's name and L2 are no longer shown - expect: C's name and L are still shown, with text "Total: 6h"
3. Fill today's spinbutton of C with `7.5` (desktop: `.nth(D - 1)` in C's row; phone: the only spinbutton). - expect: Text "Total: 7.5h" is shown before the cell is saved
4. Start waiting for the `PUT /api/time-entries` response, then press Tab. - expect: The response is 200 - expect: The input reads 7.5
5. Reload the page. Phone: tap today's day chip. - expect: The filter is cleared (button "Consultants") and C2's name is shown again - expect: Text "Total: 7.5h" is shown - expect: Desktop: today's spinbutton in C's row reads 7.5
6. Phone only: select C in the "Consultants" filter again as in step 2. - expect: The only spinbutton reads 7.5
