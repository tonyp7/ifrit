# Preview a draft invoice, issue it and download its PDF

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/invoice-pdf/invoice-pdf.seed.spec.ts`. Tests in `e2e/tests/invoice-pdf/`.

Preconditions: a billable engagement (`newEngagement` + `makeBillable`), a saved draft (`createDraftInvoice`: one line, 10 hours at 80, Net 30), signed in as a new account with role billing, on `/invoices/<draft id>`.

Scope: the PDF itself. Only its file name, type and that it is not empty are checked, never its contents. The issuing screen details are covered by the invoicing journey and are not repeated here.

Do not assert the URL of the preview tab (it opens as `about:blank` before it shows the PDF, and a headless browser may not render it); assert that a tab opens and check the preview response.

Waiting: preview and issue convert a PDF. Only one conversion for issuing runs at a time (another test may be issuing), so the issue step needs a longer wait (expect timeout of at least 45 s, and `test.slow()`); give the preview at least 30 s.

Never assert a particular invoice number or format.

## Test Scenarios

### 1. Invoice PDF

**Seed:** `e2e/tests/invoice-pdf/invoice-pdf.seed.spec.ts`

#### 1.1. Preview a draft, issue it and download the PDF

**File:** `e2e/tests/invoice-pdf/preview-and-download.spec.ts`

**Steps:**

1. On the draft, note the heading.
   - expect: Heading "Edit invoice", text "Draft" (exact)
   - expect: Buttons "Preview" and "Issue" are enabled; no button "Download PDF"
2. Wait for both a popup and the response of `POST /api/invoices/preview-pdf`, then click button "Preview". Close the popup.
   - expect: A new tab opens
   - expect: The response is 200, `content-type` is `application/pdf`, and the body is not empty
   - expect: The draft page keeps its address, still reads "Draft", and "Preview" is enabled again
3. Click button "Issue" (exact). In alert dialog "Issue this invoice?" click button "Issue". Wait up to 45 s and read the number from the toast "Invoice <number> issued".
   - expect: The toast is shown, text "Issued" (exact)
   - expect: No button "Preview"
   - expect: Button "Download PDF" is shown
4. Wait for a download and for the response of `GET /api/invoices/<id>/pdf`, then click button "Download PDF".
   - expect: The suggested file name is `<number>.pdf`
   - expect: The response's `content-type` is `application/pdf`
   - expect: The downloaded file is not empty
