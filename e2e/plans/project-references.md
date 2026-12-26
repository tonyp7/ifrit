# Record the invoice references of a project

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/project-references/project-references.seed.spec.ts`. Tests in `e2e/tests/project-references/`.

Preconditions: signed in with role manager, the form of the seeded project (no references yet) is open.

Locating: "Project References" and "Service Lines" both have a button named "Add" and their sections have no accessible name. The only way by role is by position, which is the required section order: `getByRole("button", { name: "Add", exact: true }).first()` is the references one. Assert the level-3 headings "Project References" and "Service Lines" in that order first. The dialog title confirms which button was used.

The references table comes before the service lines table; rows are found by their value. Its grip column has a screen-reader header "Order" that is not visible.

## Test Scenarios

### 1. Project references

**Seed:** `e2e/tests/project-references/project-references.seed.spec.ts`

#### 1.1. Add a purchase order and a custom reference, then correct the purchase order

**File:** `e2e/tests/project-references/manage-references.spec.ts`

**Steps:**

1. Look at the seeded project's form. - expect: Level-3 heading "Project References" with button "Add" - expect: No column header "Reference Name"
2. Click the references "Add" button. - expect: Dialog "Add project reference" with combobox "Type" at "Purchase order" and textbox "Value" - expect: No textbox "Label"
3. Fill textbox "Value" with `4500123456` and click "Save". - expect: The dialog closes - expect: Column headers "Reference Name" and "Value" - expect: A row with "Purchase order" and "4500123456"
4. Click the references "Add" button, choose "Custom" in combobox "Type", fill textbox "Label" with `Cost center` and textbox "Value" with `CC-77`, click "Save". - expect: The dialog closes - expect: A second row, after the first, with "Cost center" and "CC-77"
5. In the purchase order row click button "Actions", then menu item "Edit". - expect: Dialog "Edit project reference" with "Type" at "Purchase order" and "Value" filled with `4500123456`
6. Replace the value with `4500999999` and click "Save". - expect: The dialog closes - expect: The first row reads "Purchase order" and "4500999999"
7. Reload the page. - expect: Both rows are shown in the same order: "Purchase order" "4500999999", then "Cost center" "CC-77"
