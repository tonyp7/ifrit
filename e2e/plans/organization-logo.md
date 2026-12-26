# Upload the organization logo and remove it

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Test in `e2e/tests/global/organization-logo/` (the logo is shared by the whole instance).

Preconditions: signed in with role administrator (`test.use({ role: "administrator" })`). No other test runs at the same time. The image is a PNG made by the test itself, for example the buffer returned by `page.screenshot({ clip: ... })`, given to the file chooser as `{ name: "e2e-logo-<suffix>.png", mimeType: "image/png", buffer }` (the server rejects bytes that are not a real image).

Setup: record the starting logo with `GET /api/settings/org-logo`: 404 means none; if 200, keep `original_filename`, `content_type` and the bytes from `GET /api/files/<file_id>/content`. The journey starts without a logo: delete an existing one through the API first.

Restoring: in an `afterEach` hook or `finally` block, so it happens even when an assertion fails: if there was no logo, `DELETE /api/settings/org-logo` (204, or 404 if already removed); otherwise `PUT /api/settings/org-logo` with the recorded file.

## Test Scenarios

### 1. Organization logo

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Upload a logo and remove it

**File:** `e2e/tests/global/organization-logo/upload-and-remove.spec.ts`

**Steps:**

1. Open `/configuration/general`.
   - expect: Text "Organization Logo" and "No logo uploaded"
   - expect: Button "Browse…" is enabled; no button "Remove" (exact)
2. Wait for the file chooser, click button "Browse…" and set the PNG.
   - expect: Toast "Logo updated"
   - expect: Image "Organization logo" is shown
   - expect: Button "Remove" (exact) is shown; "No logo uploaded" is gone
3. Reload the page.
   - expect: Image "Organization logo" is shown and has loaded (its natural width is greater than 0)
4. Click button "Remove" (exact).
   - expect: Alert dialog "Remove logo?" with text "The organization logo will be deleted."
5. Click the dialog's button "Remove".
   - expect: Toast "Logo removed"
   - expect: Text "No logo uploaded"; no image "Organization logo" and no button "Remove"
6. Reload the page.
   - expect: Text "No logo uploaded"
