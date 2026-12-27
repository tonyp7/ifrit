# A manager locks a service line, then unlocks it

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/timesheet-locking/timesheet-locking.seed.spec.ts`. Tests in `e2e/tests/timesheet-locking/`.

Preconditions: a new engagement (`newEngagement`): project P, service line L, a new manager M listed on P, a new consultant C assigned to L. C has 6 hours on L today (`enterTime`). Locale en-US, UTC.

Two people, two sessions: M uses the test's page; C uses a second browser context with the same viewport, signed in as C. Neither signs out.

Dates: "today" is the current UTC date, computed when the test runs. D is its day of the month, W its short English weekday. The lock covers the period in view, which always contains today: the current month on desktop (choice "Month"), the current Monday-to-Sunday week on the phone (choice "Week", 390x844).

Locators:

- Desktop: M's and C's row is `getByRole("row")` filtered by the text of P. Hours inputs are spinbuttons all named "Hours"; today's is `.nth(D - 1)` in that row (position is the only role-based way, as the cells carry no date in their name).
- Phone: tap the day chip (button matching `^W D `) to show today; the card holds the only spinbutton "Hours" and, for M, the lock button.
- The lock button is named "Lock service line" or "Unlock service line". Use `exact: true` for "Lock service line".
- The disabled remove button has the title "Can't remove — time logged for this period has been locked."
- Cell colour has no role or text and is not automated.

## Test Scenarios

### 1. Timesheet locking

**Seed:** `e2e/tests/timesheet-locking/timesheet-locking.seed.spec.ts`

#### 1.1. A locked service line cannot be edited by the consultant until it is unlocked

**File:** `e2e/tests/timesheet-locking/lock-and-unlock.spec.ts`

**Steps:**

1. As M, open `/reporting`. Phone: tap today's day chip. - expect: Desktop: a row shows P, L, C's name and a button "Lock service line"; today's spinbutton reads 6 - expect: Phone: the card shows P, L, C's name, a spinbutton "Hours" reading 6 and a button "Lock service line"
2. As M, click button "Lock service line" and wait for the `PUT /api/time-entries/lock` response. - expect: The response is 200 and no confirmation dialog appears - expect: The button is now named "Unlock service line" - expect: Today's spinbutton still reads 6 and is disabled - expect: Desktop: every spinbutton in the row is disabled, including days without hours - expect: Locked cells show a light red background (checked by eye only)
3. As C, open `/`. Phone: tap today's day chip. - expect: Desktop: P's row shows today's spinbutton reading 6, and every spinbutton in the row is disabled - expect: Phone: the card's spinbutton reads 6 and is disabled - expect: Button "Remove service line" is disabled - expect: There is no button "Lock service line" or "Unlock service line"
4. As M, click button "Unlock service line" and wait for the `PUT /api/time-entries/lock` response. - expect: The response is 200 and no confirmation dialog appears - expect: The button is named "Lock service line" again - expect: Today's spinbutton is enabled and still reads 6 - expect: Desktop: a day that had no hours is enabled and empty
5. As C, reload `/`. Phone: tap today's day chip. - expect: Today's spinbutton is enabled and reads 6 - expect: Button "Remove service line" is enabled
6. As C, fill today's spinbutton with `8`, start waiting for the `PUT /api/time-entries` response and press Tab; then reload (phone: tap today's day chip again). - expect: The response is 200 - expect: Today's spinbutton reads 8 after the reload
