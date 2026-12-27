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

#### 1.2. Open a draft from the list

**File:** `e2e/tests/invoicing/open-draft.spec.ts`

Desktop and phone. `@smoke @phone`. Preconditions: a billable engagement and a draft of one line made through the API (`createDraftInvoice`), signed in as a new account with role billing.

A draft has no number, so the link in its Number cell has no text and measures nothing; its overlay covers the row. Click the row: a click aimed at the link is refused as not visible.

**Steps:**

1. On `/invoices`, fill textbox "Search invoices…" with the seeded project's name.
   - expect: The row holding the link "Edit invoice for <project name>" has an empty first cell
2. Click that row.
   - expect: The address is `/invoices/<id of the draft>`
   - expect: Level-1 heading "Edit invoice"
