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

---

#### 1.2. An administrator reworks the number format

**File:** `e2e/tests/global/invoice-numbering/edit-numbering.spec.ts`

Desktop, no `@smoke`. Status: checked against the running app.

Preconditions: a billable engagement, a new account with roles administrator and billing, and one invoice issued through the API by that account (its number is N and its sequence value V). Read the saved format and the next number after issuing it (`GET /api/invoice-numbering`).

Restoring: whatever happens, put the format back (`PUT /api/invoice-numbering` with `"confirm": true`), then the next number (`PUT /api/invoice-numbering/next`).

Locators: work inside the group "Invoice Numbering", as other cards have buttons of the same names. A Label's text box and remove button carry its place in the format ("Label text, part 1", "Remove A, part 1"); order is asserted from the chips' "Remove ..." buttons, first to last. "Format" is the group holding the chips. While the Sequence settings are open the rest of the card cannot be reached.

**Steps:**

1. On `/configuration/invoices`, in field "Next number", type a value far above V (V + 1000) and choose "Set". - expect: A success toast - expect: The preview's first number carries that value
2. Type V into the field and choose "Set". - expect: A message next to the field says the number N already exists - expect: The field still reads V - expect: The next number read through the API is still V + 1000
3. Reload, then choose "Reset to default". Click the tile "Sequence #". - expect: The Sequence chip's settings open (that no chip was added is checked once they are closed)
4. In the settings choose 5 digits and restart "Never". - expect: The example reads `00001, 00002, 00003, ...` 5. Press Escape. - expect: The settings close and the Sequence chip has focus - expect: It reads "Sequence · 5 digits · never restarts" and there are still four chips
5. Remove every chip, then add "Label" and type `A`, add "Year", add "Label" and type `B`, and add "Sequence #". - expect: The chips are, in order, Label `A`, Year, Label `B`, Sequence
6. Select the Year chip and press Alt+ArrowRight. - expect: The order is Label `A`, Label `B`, Year, Sequence
7. Focus the text box of Label `B` and press Alt+ArrowLeft. - expect: The order is Label `B`, Label `A`, Year, Sequence - expect: The box still reads `B`
8. With the caret at the start of that box, press Backspace. - expect: It still reads `B` and all four chips remain
9. Hold back the save request, choose "Apply", then "Apply numbering" in the confirmation. - expect: The button reads "Applying…" and is disabled
10. Release the request. - expect: Toast "Invoice numbering applied"
