# Bar items, active item and unknown address

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/navigation/`.

Preconditions: signed out; one new account with all four roles, one new consultant account.

The bar is the `navigation` landmark. Its links and the "Profile" button have the same names on desktop and phone. The current screen's link carries `aria-current="page"`. While the profile menu is open the bar is not reachable by role, so measure it with the menu closed.

## Test Scenarios

### 1. Navigation

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Bar items by role, current item and unknown address

**File:** `e2e/tests/navigation/navigation-bar.spec.ts`

**Steps:**

1. Sign in (textbox "Email", textbox "Password", button "Sign in") with the all-roles account. - expect: Links "Timesheet", "Reporting", "Projects", "Invoices", "Configuration" in that order, then button "Profile" - expect: Only "Timesheet" is current
2. Click links "Reporting", "Projects" and "Invoices" in turn. - expect: The address is `/reporting`, `/projects`, `/invoices` respectively - expect: Only the clicked link is current
3. Click link "Configuration". - expect: Address `/configuration/general`, "Configuration" current - expect: Navigation "Configuration" with links "General" (current page), "Companies", "Users", "Invoices"
4. Click link "Users". - expect: Address `/configuration/users` - expect: "Configuration" is still current
5. Open `/no-such-page`. - expect: The address becomes `/`
6. Click button "Profile". - expect: Menu with the text "Appearance", menuitems "Dark Mode", "Languages" and "Sign Out"
7. Click menuitem "Sign Out", then sign in as the consultant. - expect: The bar holds only link "Timesheet" and button "Profile"
8. Read the bounding box of the `navigation` landmark and compare it with the viewport. - expect: Desktop: a vertical strip at the left edge (x is 0, taller than wide) - expect: Phone: a horizontal strip at the bottom (wider than tall, its bottom edge is the viewport's bottom edge)
