# Draft an invoice from logged hours, issue it and void it

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/invoicing/invoicing.seed.spec.ts`. Tests in `e2e/tests/invoicing/`.

Preconditions: a billable engagement (`newEngagement` + `makeBillable`), 10 hours entered today by the seeded consultant on the seeded service line (unit price 80 EUR), signed in as a new account with role billing, on `/invoices`. Other invoices may exist: never assert on the list as a whole, a count of all invoices, or a particular invoice number.

Dates: "This month" is used because it contains today on every day of a month (the panel's default, Last month, would not contain today's hours). Dates on screen are en-US, for example "Dec 26, 2026". Compute today and today + 30 days in UTC.

Waiting: issuing converts a PDF and only one conversion for issuing runs at a time (another test may be issuing), so the issue step needs a longer wait (expect timeout of at least 45 s, and `test.slow()`).

The project combobox lists every invoiceable project (no paging); pick the seeded one by its name.

## Test Scenarios

### 1. Invoicing

**Seed:** `e2e/tests/invoicing/invoicing.seed.spec.ts`

#### 1.1. Draft from timesheet hours, issue, then void

**File:** `e2e/tests/invoicing/issue-and-void.spec.ts`

**Steps:**

1. On `/invoices`, click button "New". Click combobox "Project" and click the option with the seeded project's name.
   - expect: Address `/invoices/new`, heading "New invoice"; text "Number assigned when issued"
   - expect: Textbox "Name" in group "Bill From" holds the seeded vendor's name and the one in group "Bill To" the seeded client's name
   - expect: Textbox "IBAN" holds `BE71 0961 2345 6769`
   - expect: Checkbox with the seeded service line's name is checked; button "Last month" is pressed
2. Click button "This month", then button "Generate line items".
   - expect: One table row: textbox "Description" starts with the service line's name, textbox "Quantity" is `10`, textbox "Unit price" is `80`, cell "800.00"
   - expect: Text "800.00 EUR" (Subtotal)
   - expect: A status reads "The invoice Billed For will be labelled as: ..." (the current month)
   - expect: An alert starts with "Unlocked hours: " followed by the line name and "(1 day)"
3. Click combobox "Payment terms" and click option "Net 30" (exact).
   - expect: Text "Calculated when the invoice is issued. If issued today: <today + 30 days>."
4. Click button "Save draft".
   - expect: Toast "Draft saved"
   - expect: The address is `/invoices/<id>`
5. Click button "Issue" (exact).
   - expect: Alert dialog "Issue this invoice?"
   - expect: It shows "Invoice date" with today, "Due date" with today + 30 days followed by "(Net 30)", and a "Number" followed by "(unless another invoice is issued first)"
   - expect: It repeats the "Unlocked hours" warning
6. In the dialog click button "Issue". Wait up to 45 s. Read the number from the toast "Invoice <number> issued" (do not assume its format).
   - expect: The dialog closes and the level-1 heading contains <number> (its accessible name is "Invoice<number>": match by substring)
   - expect: Text "Issued" (exact)
   - expect: Combobox "Project" and textbox "Description" are disabled
   - expect: Buttons "Download PDF", "Duplicate", "Void" and "Close" are shown; no "Save draft", "Issue" or "Delete draft"
7. Click button "Void". In alert dialog "Void invoice <number>?", fill textbox "Reason (optional)" with a unique reason and click button "Void invoice".
   - expect: Toast "Invoice <number> voided"
   - expect: Text "Void" (exact), and an alert containing "Voided by " the billing account's full name and "Reason: <reason>"
   - expect: No button "Void"; the heading still contains <number>
8. Click the link "Invoices" inside `main` (the navigation has a link of the same name). Fill textbox "Search invoices…" with the seeded project's name.
   - expect: No row contains <number> (void invoices are hidden by default)
9. Click the button named /^Status \d/ (the column header button is named "Status" exactly), click option "Void", press Escape.
   - expect: The row containing <number> has a link <number>, cell "Void", the project name, the client name and "800.00 EUR"
10. In that row click button "Actions".
    - expect: Menu with menuitems "View", "Duplicate" and "Download PDF"; no "Delete"

---

Scenarios 1.2 to 1.5: desktop only. Status: checked against the running app. Dates are worked out from today in UTC, never written in.

A click that follows a drag can be lost for a moment to the drag library, so in 1.4 those clicks are repeated until they take.

#### 1.2. Find invoices in the list

**File:** `e2e/tests/invoicing/invoice-list.spec.ts`, `@smoke`

Preconditions: a billable engagement with project P; two drafts on P through the API (one `net_30`, one with a fixed due date) with lines of different descriptions, and one draft on a second project Q; 51 further drafts, so that the list has a second page. A billing account, and an account with roles administrator and manager.

**Steps:**

1. Signed out, open `/invoices`. - expect: `/login`
2. Sign in as the administrator and manager and open `/invoices`. - expect: `/`
3. Sign in as billing, open `/invoices`, choose "Next", then search for P's name. - expect: Page 1 of the matches: P's two drafts
4. Look at a draft's row. - expect: An empty Number cell whose link is named "Edit invoice for P"
5. Open "Columns" and tick "Issued" and "Due". - expect: Both columns after "Total"; the menu stays open; the list is not requested again
6. Look at the `net_30` draft's Due cell. - expect: "Net 30"
7. Clear the search, and choose Q in the project filter. - expect: Only Q's draft
8. Search for text that nothing contains. - expect: The empty state
9. Leave for another screen and come back. - expect: "Issued" and "Due" are hidden
10. Open a draft row's menu. - expect: "Edit", "Duplicate", a separator, "Delete"
11. Close the menu and click the row, not the link (it has no size). - expect: The draft's address and heading "Edit invoice"

#### 1.3. Prepare a draft from a project

**File:** `e2e/tests/invoicing/prepare-draft.spec.ts`

Preconditions: project T (Time & Material) between a vendor with three addresses (registered, bill-to, postal) and EUR and USD payee accounts, and a client with legal and trading names; three service lines, two with hours last month and one with none, and hours this month on one. Project F (Fixed Price) between other companies with a milestone "Phase 1" already on an issued invoice. A billing account.

**Steps:**

1. Choose "New" on `/invoices` and pick T. - expect: Five numbered sections: Project, References, Parties, Payment, Line items; the Generate line items group comes before the lines table
2. Look at the parties and payment. - expect: Bill To's name is the client's trading name; the "No due date" warning is shown
3. Pick the vendor's postal address for Bill From. - expect: The fields show the postal address
4. Pick the USD payee account and change its account name. - expect: The fields hold the USD details with the new name; the company's account, read through the API, is unchanged
5. Choose "Net 30", then pick a date in the date picker. - expect: The preset is cleared and the helper reads "Fixed date"
6. Look at the billing panel. - expect: All three lines selected, "Last month" pressed, no period on the draft
7. Choose "This week", then "Save draft". - expect: The saved draft, read through the API, has no period
8. Change the end of the panel's date range. - expect: No preset is pressed
9. Choose "Last month" and generate. - expect: Two lines; a note names the line without hours; the period is last month, and the first Information item reads "The invoice Billed For will be labelled as: <last month>"
10. Edit one line's description, add a line "Travel", choose "This month" and generate. - expect: No confirmation; the earlier lines unchanged and in place, the new ones after them; the period is this month
11. Select only lines with hours last month, choose "Last month", generate. - expect: The earlier note about the line without hours is gone
12. Pick F as the project and choose "Cancel". - expect: Everything stays
13. Pick F again and confirm. - expect: The lines are cleared; parties, payee account and references are F's
14. Look at the milestone checklist. - expect: "Phase 1" is listed with no hint that it was invoiced

#### 1.4. Work on lines and taxes

**File:** `e2e/tests/invoicing/lines-and-taxes.spec.ts`

Preconditions: a billable engagement with a saved draft of three lines and a 5 % tax row, made through the API; hours logged last month. A billing account.

**Steps:**

1. Open the draft. - expect: "Edit invoice" with the saved lines, tax and totals
2. Delete two lines, set the remaining description to "Custom Invoice Line" and add a line "Travel". - expect: The Billed For item reads "... Custom Invoice Line, Travel"
3. Drag the second line above the first and choose "Close" without saving; reopen. - expect: The saved order
4. Move the first line down with the keyboard (focus its grip, Space, arrow down, Space). - expect: It is second
5. Add a third line and drag it to the top, then "Save draft" and reload. - expect: It is first
6. Add a tax row, type "Eco levy" as its label and 100.00 as its amount. - expect: The label is "Eco levy"; the amount is marked as set by hand
7. Choose the action that calculates from the rate again, with a rate of 1. - expect: The marker is gone and the amount follows the rate
8. Note the 5 % amount, then generate lines. - expect: The 5 % amount follows the new subtotal
9. Note every amount, the subtotal and total; "Save draft" and reload. - expect: The same figures

#### 1.5. What happens to an invoice once others act

**File:** `e2e/tests/invoicing/after-issue.spec.ts`

Preconditions: three billable engagements, with drafts made through the API. A billing account.

**Steps:**

1. On a new invoice pick project A, type a line, then close A through the API and choose "Save draft". - expect: The reason is shown and the typed line is still there
2. Reopen A through the API. Open a draft of B after closing B through the API. - expect: Banner "This invoice cannot be issued because its project is not Active."; "Issue" disabled; "Save draft" works
3. Reopen B, reload and issue. - expect: It is issued: heading with its number, badge "Issued", no Generate line items group and no Information section
4. Open a draft of C, issue it through the API, then choose "Save draft". - expect: "Only a draft invoice can be changed or deleted"; the form shows the issued invoice, read-only
5. On the list, filtered to C, open a second draft's menu after issuing it through the API, choose "Delete" and confirm. - expect: The reason is shown, the confirmation closes, and the row shows "Issued"
6. Delete a third draft from its row menu and confirm. - expect: It leaves the list, and reading it through the API gives 404
