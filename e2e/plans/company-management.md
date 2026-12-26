# Create a company with its details

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/seed.spec.ts`. Tests in `e2e/tests/company-management/`.

Preconditions: signed in with role administrator. Unique suffix S, used in the legal name, trading name and identifier value.

Locating the sub-sections: "Party Identifiers", "Addresses" and "Payee Accounts" are level-3 headings, but their sections have no accessible name and all three add buttons are named "Add". They cannot be scoped by role, label or text; the only such way is by position, which is the required section order: `getByRole("button", { name: "Add" }).nth(0)` identifiers, `.nth(1)` addresses, `.nth(2)` payee accounts. Assert the heading order first so the position is trustworthy. Each dialog's title confirms which button was used. Rows are found by their unique text.

"New Company", "Edit Company" and "Company saved." are plain text, not headings.

## Test Scenarios

### 1. Company management

**Seed:** `e2e/tests/seed.spec.ts`

#### 1.1. Create a company with an identifier, an address and a payee account

**File:** `e2e/tests/company-management/create-company.spec.ts`

**Steps:**

1. Open `/`, click link "Configuration", then tab "Companies", then button "New". - expect: Address `/configuration/companies/new`, text "New Company" - expect: Level-3 headings "Party Identifiers", "Addresses", "Payee Accounts" in that order - expect: Buttons "Close" and "Save"
2. Fill textbox "Legal name" and textbox "Trading name" with values containing S. Click combobox "Country of registration", type `belg`, click option "Belgium BE". Click button "Save". - expect: The combobox reads "Belgium" - expect: Text "Company saved." - expect: Text "Edit Company"; the address is `/configuration/companies/<id>`
3. Click the first button "Add". In dialog "Add identifier", leave combobox "Type" at "VAT", fill textbox "Value" with a value containing S, click the dialog's button "Save". - expect: The dialog closes - expect: A row has a button "VAT" and the value
4. Click the second button "Add". In dialog "Add address", leave "Type" at "Registered"; fill textboxes "Line 1", "City" and "Postal code"; choose "Belgium BE" in combobox "Country" (type `belg`); check checkbox "Primary"; click "Save". - expect: The dialog closes - expect: A row has button "Registered", the line, the city, "BE" and "Yes"
5. Click the third button "Add". In dialog "Add payee account", leave "Payment means" at "SEPA credit transfer" and "Scheme" at "IBAN"; fill textbox "IBAN" with `be71 0961 2345 6769`; click combobox "Currency" and choose the Euro option (name matches /EUR/); check checkbox "Primary for this currency"; click "Save". - expect: The dialog closes - expect: A row has button "SEPA credit transfer", the IBAN in upper case (match /BE71 ?0961 ?2345 ?6769/; it is displayed in groups of four), "EUR" and primary "Yes"
6. Click the page's button "Close". - expect: Address `/configuration/companies`
7. Fill textbox "Search by legal or trading name…" with S. - expect: Text "1 company" - expect: One row with the legal name (a link), the trading name and "BE"
8. Click the link with the legal name. - expect: Legal name and trading name are filled with the saved values and "Country of registration" reads "Belgium" - expect: The identifier, address and payee account rows are shown with the saved values
