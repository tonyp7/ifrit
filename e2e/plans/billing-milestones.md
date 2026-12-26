# Schedule the billing of a Fixed Price project in milestones

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/billing-milestones/billing-milestones.seed.spec.ts`. Tests in `e2e/tests/billing-milestones/`.

Preconditions: signed in with role manager, the form of the seeded Fixed Price project is open. Its contract value is 8,000.00 EUR (one service line) and it has no milestones. Unique suffix S, used in the milestone descriptions.

Locating:

- "Project References", "Service Lines" and "Billing Milestones" each have a button named "Add" and their sections have no accessible name. The only way by role is by position, which is the required section order: `getByRole("button", { name: "Add", exact: true }).nth(2)` is the billing milestones one. Assert the level-3 headings in the order "Project References", "Service Lines", "Supporting Documents", "Billing Milestones" first. The dialog title confirms which button was used.
- A milestone row has two cells whose names contain the description (the drag handle cell too), so match the description cell with `exact: true`.
- The date picker's days are buttons named with the long date, for example "Tuesday, December 15th, 2026" (today's starts with "Today, "). Match by the month, day and year, computed from today in UTC.

## Test Scenarios

### 1. Billing milestones

**Seed:** `e2e/tests/billing-milestones/billing-milestones.seed.spec.ts`

#### 1.1. Split the contract value into two milestones

**File:** `e2e/tests/billing-milestones/schedule-milestones.spec.ts`

**Steps:**

1. Look at the seeded project's form. - expect: Combobox "Project type" reads "Fixed Price" and "Total value" shows "8,000.00 EUR" - expect: Level-3 heading "Billing Milestones", after "Supporting Documents", with button "Add" - expect: No column header "Due date" and no milestone warning
2. Click the billing milestones "Add" button. - expect: Dialog "Add billing milestone" with textboxes "Description", "%" and "Value" and button "Due date" reading "Pick a date"
3. Fill textbox "Description" with a first description containing S and textbox "%" with `30`. - expect: Textbox "Value" reads "2400.00"
4. Click button "Due date" and choose the 15th of the month shown. - expect: The button "Due date" no longer reads "Pick a date"
5. Click the dialog's button "Save". - expect: The dialog closes - expect: Column headers "Description", "Due date", "%", "Value" - expect: A row with the description, the date as "Dec 15, 2026" for a December 2026 choice (short month, day, year), "30.00%" and "2,400.00" - expect: A total row with "2,400.00" - expect: Text "The sum of all billing milestones differs from the contract value."
6. Click the billing milestones "Add" button, fill "Description" with a second description containing S and textbox "Value" with `5600`. - expect: Textbox "%" reads "70.00"
7. Click the dialog's button "Save" without choosing a date. - expect: A second row, after the first, with an empty due date, "70.00%" and "5,600.00" - expect: The total row shows "8,000.00" - expect: The warning text is gone
8. Reload the page. - expect: Both rows are shown in the same order with the same date, percentages and values - expect: The total row shows "8,000.00" and there is no warning
