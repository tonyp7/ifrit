# Change the number format and issue an invoice with it

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/invoice-numbering/invoice-numbering.seed.spec.ts`. Test in `e2e/tests/global/invoice-numbering/` (the numbering format is shared by the whole instance).

Preconditions: a billable engagement, a saved draft (`createDraftInvoice`), signed in as a new account with roles administrator and billing, on `/configuration/invoices`. Unique label L = `-E2E<suffix>` (letters, digits and `-` only). No other test issues invoices while this one runs.

Setup, before the first step:

- Record the starting format: `GET /api/invoice-numbering`, member `tokens`.
- Issue one other draft through the API (`createDraftInvoice`, then `POST /api/invoices/<id>/issue`, timeout 45 s) and note its number N0. This makes the confirmation of step 3 appear whether or not the database already held issued invoices.

Restoring: put the recorded format back in an `afterEach` hook or `finally` block, so it is restored even when an assertion fails: `PUT /api/invoice-numbering` with `{ "tokens": <recorded>, "confirm": true }`, and expect 200. Issued numbers and the counter cannot be undone and are not restored; never assert a literal sequence value.

Waiting: issuing converts a PDF and only one conversion for issuing runs at a time, so use an expect timeout of at least 45 s and `test.slow()`.

Dates: take the year from today in UTC only if needed; prefer reading the expected number from the card's preview.

Locators: "Format" is a group (not a text field) holding the chips; the added Label is its textbox "Label text" (several share that name: use the one that has focus right after clicking the tile). A draft's link in the invoice list has no visible area, so open the draft by its address.

## Test Scenarios

### 1. Invoice numbering

**Seed:** `e2e/tests/invoice-numbering/invoice-numbering.seed.spec.ts`

#### 1.1. The next issued invoice uses the new format

**File:** `e2e/tests/global/invoice-numbering/change-format.spec.ts`

**Steps:**

1. On `/configuration/invoices`, look at the "Invoice Numbering" card.
   - expect: Group "Format" and a preview are shown
   - expect: Button "Apply" (exact) is disabled
2. Click button "Label" (exact), type L on the keyboard, press Tab.
   - expect: Button "Remove L" is shown
   - expect: The preview paragraph lists three numbers each ending in L; read the first one as P
   - expect: Button "Apply" is enabled
3. Click button "Apply" (exact).
   - expect: Alert dialog "Change the invoice numbering?" with the text "The new numbering system will affect newly issued invoices. Already issued invoices will keep their numbering."
4. Click button "Apply numbering".
   - expect: Toast "Invoice numbering applied"
   - expect: Button "Apply" is disabled again
5. Open `/invoices/<draft id>`.
   - expect: Text "Likely number P, assigned when issued"
6. Click button "Issue" (exact), then in alert dialog "Issue this invoice?" click "Issue". Wait up to 45 s.
   - expect: Before confirming, the dialog's "Number" reads P followed by "(unless another invoice is issued first)"
   - expect: Toast "Invoice P issued"
   - expect: The level-1 heading contains P
7. Click the link "Invoices" inside `main`.
   - expect: A row has link P and "Issued"
   - expect: A row still has link N0 (the earlier invoice kept its number)
