# Rename the invoice document and see it on the next issued invoice

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Test in `e2e/tests/global/app-settings/` (the Document name is shared by the whole instance).

Preconditions: the test builds its own data: a billable engagement (`newEngagement` + `makeBillable`), a saved draft (`createDraftInvoice`), and signs in as a new account with roles administrator and billing (the seed's administrator has no billing role). Unique document name D = `Tax Invoice <suffix>` (at most 60 characters). No other test runs at the same time.

Setup: record the starting value with `GET /api/settings/invoicing`, member `document_name`.

Restoring: put the recorded value back in an `afterEach` hook or `finally` block, so it is restored even when an assertion fails: `PATCH /api/settings/invoicing` with `{ "document_name": <recorded> }`, and expect 200. The invoice issued by this test keeps D for good (issued invoices are frozen), and its number is consumed.

Waiting: issuing converts a PDF and only one conversion for issuing runs at a time, so use an expect timeout of at least 45 s and `test.slow()`.

Locators: the level-1 heading of an issued invoice has no space between the document name and the number (accessible name `<name><number>`), so match the name by substring.

## Test Scenarios

### 1. App settings

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. A new document name appears on the next issued invoice

**File:** `e2e/tests/global/app-settings/document-name.spec.ts`

**Steps:**

1. Open `/configuration/invoices`.
   - expect: Textbox "Document name" is enabled and holds the recorded value
2. Fill textbox "Document name" with D and press Enter.
   - expect: Toast "Document name saved"
   - expect: The textbox holds D
3. Reload the page.
   - expect: Textbox "Document name" holds D
4. Open `/invoices/<draft id>`.
   - expect: Heading "Edit invoice"
5. Click button "Issue" (exact), then in alert dialog "Issue this invoice?" click "Issue". Wait up to 45 s.
   - expect: Toast "Invoice <number> issued"
   - expect: The level-1 heading contains D and the number
