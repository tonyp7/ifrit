# Expired access, then ended session

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/session-refresh/`.

Preconditions: a new administrator account (the `newAccount` fixture), signed out.

Cookies are `access_token` (path `/`) and `refresh_token` (path `/api/auth`); pass a URL under `/api/auth` to `context.cookies()` to see both.

## Test Scenarios

### 1. Session refresh

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Silent refresh, then return to sign-in without a reload

**File:** `e2e/tests/session-refresh/silent-refresh.spec.ts`

**Steps:**

1. Sign in (textbox "Email", textbox "Password", button "Sign in"); click link "Configuration", then link "Companies". - expect: Address `/configuration/companies` and the companies table is shown
2. Set a marker on `window` to detect a reload. - expect: The marker is set
3. Remove only the `access_token` cookie with `context.clearCookies({ name: "access_token" })`. - expect: `refresh_token` is still present
4. Start waiting for the response of `POST /api/auth/refresh`, click link "Users", fill textbox "Search by name or login identity…" with the account's email. - expect: `POST /api/auth/refresh` answers 200 - expect: Text "1 user" and a row with the account's email - expect: No error, no sign-in screen; address `/configuration/users` - expect: The `access_token` cookie exists again
5. Remove all cookies with `context.clearCookies()`, then click link "Companies". - expect: Address `/login`, text "Sign in to Ifrit" - expect: The marker is still set (no full page reload)
