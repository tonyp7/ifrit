# Publish an information banner, see it, switch it off

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Test in `e2e/tests/global/information-banner/` (the banner is shared by the whole instance).

Preconditions: signed in with role administrator (`test.use({ role: "administrator" })`). Unique message M containing a suffix. No other test runs at the same time.

Setup: record the starting values with `GET /api/settings/information-banner` (`show_on_login`, `show_site_wide`, `message`, `icon`, `color`). The test starts from both switches off: if either is on, set both off through the API first.

Restoring: put all five recorded values back in an `afterEach` hook or `finally` block, so they are restored even when an assertion fails: `PATCH /api/settings/information-banner` with the recorded object, through `adminApi`, and expect 200.

The login page is opened in a second, signed-out browser context (empty storage state), because the signed-in role session is shared with other tests and must not sign out.

Locators: the banner is a `status` holding M. On Configuration > General the card's preview is a `status` with the same text, so the strip is checked on the timesheet, where it is the only one. Wait for each switch to be enabled again before the next action: the whole card is disabled while it saves.

## Test Scenarios

### 1. Information banner

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Publish the banner on the login page and in the app, then switch it off

**File:** `e2e/tests/global/information-banner/publish-and-switch-off.spec.ts`

**Steps:**

1. Open `/configuration/general`.
   - expect: Switches "Display information banner on login page" and "Display information banner site wide on page top" are off
2. Fill textbox "Message" with M, check radio "Warning" and radio "Yellow".
   - expect: A status shows M (the preview)
   - expect: Text "Not shown anywhere yet." and "You have unsaved changes."
   - expect: Button "Save changes" is enabled
3. Click button "Save changes".
   - expect: Toast "Information banner saved"
   - expect: "Save changes" is disabled and the textbox holds M
4. Turn on switch "Display information banner on login page" and wait until it is enabled again; then turn on "Display information banner site wide on page top" and wait likewise.
   - expect: Each switch is on; toast "Information banner settings saved"
   - expect: `main` now holds two statuses with M (the strip above the tabs, and the preview), without a reload
   - expect: Text "Not shown anywhere yet." is gone
5. Click link "Timesheet".
   - expect: A status in `main` shows M above the radios "Week" and "Month"
6. In a new signed-out context, open `/login`.
   - expect: A status shows M above the textbox "Email"
   - expect: Button "Sign in" is shown
7. Back in the first page, open `/configuration/general`. Turn off each of the two switches, waiting for each to be enabled again.
   - expect: Both switches are off
   - expect: Only the preview status shows M (the strip is gone)
   - expect: Textbox "Message" still holds M
   - expect: Text "Not shown anywhere yet."
8. In the signed-out context, reload `/login`, waiting for the response of `GET /api/information-banner`.
   - expect: The response is `{ "login": null, "site_wide": null }`
   - expect: Button "Sign in" is shown and no status shows M
