# An uploaded file is stored and served back unchanged, as a download

## Application Overview

Status: checked against the running app.

Desktop. `@smoke`.
Seed: `e2e/tests/file-storage/file-storage.seed.spec.ts`. Tests in `e2e/tests/file-storage/`.

Preconditions: signed in with role manager, the form of the seeded project (no documents yet) is open. Unique suffix S, used in the file name and inside the content. The file is `page-S.html`, built in memory, holding a short HTML page with a script that would change the page title if it ever ran in the app, for example `<!doctype html><html><body><script>document.title="ran"</script>S</body></html>`. HTML is the chosen type because it must be delivered as a download and never shown as a page.

The file is chosen through the file chooser that button "Upload File..." opens. The test observes the download event and the response of the app's request for the file content (`/api/files/<id>/content`), both caused by clicking the file name.

This plan is about what comes back for what was uploaded. The everyday download of an existing document, on desktop and phone, has its own plan.

## Test Scenarios

### 1. File storage

**Seed:** `e2e/tests/file-storage/file-storage.seed.spec.ts`

#### 1.1. A document uploaded on a project comes back byte for byte as an attachment

**File:** `e2e/tests/file-storage/upload-and-serve.spec.ts`

**Steps:**

1. On the seeded project's form, click button "Upload File..." and choose `page-S.html`. - expect: Text "page-S.html uploaded." - expect: A list item with button "page-S.html" and the file's size in bytes
2. Reload the page. - expect: The list item for `page-S.html` is still there
3. Click button "page-S.html" (exact), waiting for the download and for the response of the file content request. - expect: A download starts with the suggested file name `page-S.html` - expect: The downloaded bytes are identical to the uploaded bytes - expect: The response status is 200, `Content-Type` starts with `text/html`, `Content-Disposition` starts with `attachment` and names `page-S.html` - expect: `X-Content-Type-Options` contains `nosniff` and `Content-Security-Policy` is `sandbox; default-src 'none'` - expect: The page stays on the project form: the address and the page title are unchanged
