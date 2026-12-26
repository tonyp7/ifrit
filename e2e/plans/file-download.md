# Download a project document

## Application Overview

Status: checked against the running app.

Desktop and phone. `@smoke @phone`.
Seed: `e2e/tests/file-download/file-download.seed.spec.ts`. Tests in `e2e/tests/file-download/`.

Preconditions: signed in with role manager, the form of the seeded project is open and it has one seeded text document. The document's content is the line `Contents of <file name>` followed by a newline.

The document row is a list item and the file name is a button. The download is observed with the download event. On a phone project the device is not iOS, so the file is saved directly, as on desktop. Delivery through the iOS share sheet cannot be automated and is not covered.

## Test Scenarios

### 1. File download

**Seed:** `e2e/tests/file-download/file-download.seed.spec.ts`

#### 1.1. A manager downloads a project document under its own name

**File:** `e2e/tests/file-download/download-document.spec.ts`

**Steps:**

1. On the seeded project's form, look at the section under the level-3 heading "Supporting Documents". - expect: A list item with a button named after the seeded document
2. Click (on a phone, tap) the button with the document's name, waiting for the download. - expect: A download starts with the suggested file name equal to the document's name - expect: The downloaded content is the seeded content - expect: The page stays on the project form at the same address, and no dialog opens
