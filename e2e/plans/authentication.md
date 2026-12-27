# Sign in, sign out and role access

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/authentication/`.

Preconditions: signed out; four new accounts (the `newAccount` fixture, since the test signs out), one each with only consultant, manager, billing, administrator.

Locators are the same on desktop and phone; only the position of the bar differs. The current screen's link carries `aria-current="page"`. Links are those inside the `navigation` landmark.

| Role          | Links besides "Timesheet" | Allowed                                                  | Redirected to `/`                                        |
| ------------- | ------------------------- | -------------------------------------------------------- | -------------------------------------------------------- |
| consultant    | none                      | `/`                                                      | `/reporting`, `/projects`, `/invoices`, `/configuration` |
| manager       | "Reporting", "Projects"   | `/`, `/reporting`, `/projects`                           | `/invoices`, `/configuration`                            |
| billing       | "Invoices"                | `/`, `/invoices`                                         | `/reporting`, `/projects`, `/configuration`              |
| administrator | "Configuration"           | `/`, `/configuration` (ends at `/configuration/general`) | `/reporting`, `/projects`, `/invoices`                   |

## Test Scenarios

### 1. Authentication

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Sign in, reach only the screens of the role, sign out

**File:** `e2e/tests/authentication/role-access.spec.ts`

**Steps:**

1. Signed out, open `/`. - expect: Address `/login` - expect: Text "Sign in to Ifrit", textbox "Email", textbox "Password", button "Sign in" - expect: No registration or forgot-password link
2. Fill textbox "Email" with the consultant's email and textbox "Password" with a wrong password; click button "Sign in". - expect: Text "Invalid email or password" - expect: Still `/login`
3. Fill textbox "Password" with the correct password; click button "Sign in". - expect: Address `/`, radio "Month" visible - expect: Link "Timesheet" is current
4. Check the links in the navigation, then open each denied address of the role in the table, waiting for button "Profile" each time. - expect: Exactly the role's links, in order after "Timesheet", plus button "Profile" - expect: Each denied address ends at `/` with "Timesheet" current
5. Open each allowed address of the role. - expect: The address is kept (`/configuration` becomes `/configuration/general`) - expect: The matching link ("Timesheet", "Reporting", "Projects", "Invoices" or "Configuration") is current
6. Click button "Profile", then menuitem "Sign Out". Then open `/`. - expect: Address `/login` after signing out - expect: Opening `/` ends at `/login` again
7. Repeat from filling the sign-in form with the correct password for the manager, billing and administrator accounts. - expect: Each role matches its row of the table
