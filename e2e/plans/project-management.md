# Create a project with a manager and a service line

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/project-management/project-management.seed.spec.ts`. Tests in `e2e/tests/project-management/`.

Preconditions: signed in with role manager (the seeded manager), a seeded vendor company and a seeded client company exist, and the Projects screen is open. The test also creates a consultant account (`newAccount(["consultant"])`). Unique suffix S, used in the project name and the service line name. The test has to know the names of its vendor, client, manager and consultant; the seed does not hand back the company names, so the test creates the companies itself. It first creates 50 vendor companies named "Journey Filler S n", then its own "Journey Own Client S" and "Journey Own Vendor S", so that both of its companies sort beyond the first page.

Locating:

- "Project References" and "Service Lines" both have a button named "Add" and their sections have no accessible name. The only way by role is by position, which is the required section order: `getByRole("button", { name: "Add", exact: true }).nth(1)` is the service lines one. Assert the level-3 headings "Project References" and "Service Lines" in that order first. The dialog title confirms which button was used.
- The name field of dialog "Add service line" has a visible label "Name" but no accessible name. It is the first textbox of the dialog: `getByRole("dialog", { name: "Add service line" }).getByRole("textbox").first()`.
- The search field inside an open multi-select has no accessible name; it is `getByRole("combobox", { expanded: true })`, and the options are found by the user's full name.

- Comboboxes "Vendor" and "Client" open a list with a search field, combobox "Search companies…".

"New Project" and "Edit Project" are plain text, not headings.

## Test Scenarios

### 1. Project management

**Seed:** `e2e/tests/project-management/project-management.seed.spec.ts`

#### 1.1. Create a project with a project manager and a service line, and find it in the list

**File:** `e2e/tests/project-management/create-project.spec.ts`

**Steps:**

1. On `/projects`, click button "New". - expect: Address `/projects/new`, text "New Project" - expect: Combobox "Project type" reads "Time & Material" and combobox "Status" reads "Draft"
2. Fill textbox "Name" (exact) with a value containing S. Open combobox "Vendor" (text "First 50 shown. Type to narrow the list." is shown), type the vendor's name in "Search companies…" and click its option; do the same for combobox "Client" with the client. Then choose in combobox "Invoicing currency" the option "Euro (EUR)", and in combobox "Status" the option "Active". - expect: Each combobox reads the chosen value
3. Click button "Select Project Managers…", click the option with the seeded manager's full name, press Escape. - expect: The picker closes - expect: The manager is shown with a button "Remove <manager full name>"
4. Click button "Save". - expect: Text "Project saved." - expect: Text "Edit Project"; the address is `/projects/<id>` - expect: "Total value" shows "0.00 EUR"
5. Click the "Add" button of "Service Lines". - expect: Dialog "Add service line" opens with "Unit" at "Hours"
6. Fill the dialog's name field with a value containing S and textbox "Quantity" with `10`, choose "Days" in combobox "Unit", fill textbox "Unit price" with `800`. Click button "Select consultants…", click the option with the consultant's full name, press Escape, then click the dialog's button "Save". - expect: The dialog closes - expect: A table row has the line name, "10", "Days", "800.00", "8,000.00" and the consultant's full name - expect: "Total value" shows "8,000.00 EUR"
7. Click the page's button "Close". - expect: Address `/projects`, heading "Projects" - expect: Switch "Only see my projects" is on
8. Fill textbox "Search by name…" with S. - expect: Text "1 project" - expect: One row with the project name (a link), "Active", the client name and "Time & Material"
9. Click the link with the project name. - expect: Textbox "Name" and the comboboxes show the saved values - expect: The service line row is shown and "Total value" is "8,000.00 EUR" - expect: The manager is still listed
