# Attach a supporting document to a project and tag it

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/project-documents/project-documents.seed.spec.ts`. Tests in `e2e/tests/project-documents/`.

Preconditions: signed in with role manager, the form of the seeded project (no documents yet) is open. Unique suffix S, used in the file name. The test builds a small PDF in memory (bytes starting `%PDF-1.4`, ending `%%EOF`), named `contract-S.pdf`.

The file is chosen through the file chooser that button "Upload File..." opens. A document row is a list item, found by the file name. The file name is itself a button. A tag on a row is recognised by its text and its button "Remove tag <tag>". The "+ Tag" button's accessible name is "Add tag". The tag picker's search field has no accessible name; it is `getByRole("combobox", { expanded: true })`, and tags are options.

Downloading the document is not part of this journey; it has its own plan.

## Test Scenarios

### 1. Project documents

**Seed:** `e2e/tests/project-documents/project-documents.seed.spec.ts`

#### 1.1. Upload a document and give it two tags

**File:** `e2e/tests/project-documents/upload-and-tag.spec.ts`

**Steps:**

1. Look at the seeded project's form. - expect: Level-3 heading "Supporting Documents" with button "Upload File..." below it - expect: No button whose name starts with "Delete file"
2. Click button "Upload File..." and choose `contract-S.pdf`. - expect: Text "contract-S.pdf uploaded." - expect: A list item with button "Delete file contract-S.pdf", button "contract-S.pdf", the size in bytes (for example "45 B") and button "Add tag" - expect: No button whose name starts with "Remove tag"
3. In that row click button "Add tag" and click the option "contract" (exact). - expect: The row shows "contract" with button "Remove tag contract" - expect: The picker stays open and no longer offers "contract"
4. Type `order` in the picker's search field. - expect: The only option is "purchase order"
5. Click the option "purchase order", then press Escape. - expect: The picker closes - expect: The row shows both tags, with buttons "Remove tag contract" and "Remove tag purchase order"
6. Reload the page. - expect: The row for `contract-S.pdf` is still listed with its size and both tags
