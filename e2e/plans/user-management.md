# Create, sign in, deactivate, refused

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/user-management/`.

Preconditions: signed in with role administrator (do not sign it out). Unique suffix S, used in the full name and login identity.

The second browser context must be given an empty storage state (`browser.newContext({ storageState: { cookies: [], origins: [] } })`), otherwise it inherits the administrator's session from the test's options. Give it its own client address too (the fixtures' forwarded headers), and close it at the end.

## Test Scenarios

### 1. User management

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. A created user can sign in until deleted

**File:** `e2e/tests/user-management/create-and-deactivate.spec.ts`

**Steps:**

1. Open `/`, click link "Configuration", link "Users", button "New". - expect: Text "New User" - expect: Checkbox "Consultant" is checked ("Administrator", "Manager", "Billing" are not) - expect: Switch "SSO User" is off
2. Fill textbox "Full name", textbox "Login identity" (an email containing S) and textbox "Initial password" (12 characters or more); click button "Save". - expect: Text "User saved."
3. Click link "Users" and fill textbox "Search by name or login identity…" with S. - expect: Text "1 user" - expect: One row with the full name, the login identity, "Consultant" and "Local"
4. In a second browser context with an empty storage state, open `/`, fill textbox "Email" and textbox "Password" with the new user's credentials, click button "Sign in". - expect: Address `/`, radio "Month" visible
5. As administrator, click button "Actions" in the user's row, then menuitem "Delete". - expect: Alert dialog "Delete <full name>?" with buttons "Cancel" and "Delete" - expect: It says the user can no longer log in, is removed as project manager from every project, keeps their history, and that this cannot be undone from the app
6. Click the dialog's button "Delete". - expect: Text "<full name> deleted." - expect: Text "No users found."
7. Reload the page in the second context. - expect: Address `/login`, button "Sign in"
8. In the second context, sign in again with the same credentials. - expect: Text "Invalid email or password" - expect: Still `/login`
