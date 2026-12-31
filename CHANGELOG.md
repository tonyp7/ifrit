# Changelog

All notable changes to Ifrit Timesheet Tracker are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows
[semantic versioning](https://semver.org).

## [4.2.0] - 31 Dec 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **one
database migration**, applied by itself when the container starts, and **no new setting**: pull the
new image and recreate the container.

- **Existing sign-in sessions keep working.** New `refresh_token` cookies are scoped to
  `Path=/api/auth` instead of `Path=/`; existing cookies from earlier versions expire on their own
  within 7 days.
- **Going back to 4.1 takes one extra step.** Stop the app and undo the migration with the 4.2
  image before switching back to 4.1.x:

  ```sh
  docker compose stop app
  docker compose run --rm --entrypoint alembic app downgrade 0007
  ```

### Added

- **Default payment terms** on companies: administrators can set an optional payment terms preset on
  each company (below **Legal form** and **Country of registration**, copied when duplicating a
  company). Choosing or switching a project on an invoice draft now pre-fills **Payment terms** from
  the project's client company and clears any fixed due date, while keeping the field editable.
- Searchable **Vendor** and **Client** pickers on the project form, searching legal and trading
  names on the server instead of listing only the first 50 companies, and always showing the
  currently selected company.
- Preserved list state on **Users**, **Companies**, **Projects**, and **Invoices**: returning from a
  create or edit form keeps your current page, search, sort, filters, switch, and optional columns,
  stepping back to the last valid page if rows were deleted.

### Changed

- Accessibility improvements across every screen: descriptive "Add ..." buttons, distinct accessible
  names for hour inputs and row actions, selected-state announcements, and page headings and
  landmarks.
- Faster redraws on large desktop **My Timesheet** and **Reporting** grids: only changed rows redraw
  as you type, and leaving a cell unchanged no longer triggers a redraw.
- Dependency updates, including Radix UI, TanStack Table, i18next, React Router, and Vite 8.4.6.

### Security

- Scoped the `refresh_token` session cookie to `Path=/api/auth` so browsers only send it to the
  refresh and sign-out endpoints instead of every request.

### Fixed

- On **My Timesheet** on a phone, the **Month to date** total now updates immediately as hours are
  edited, cleared, or removed, instead of showing a stale figure until the day changes.
- Concurrent requests attempting to mark two addresses of the same type as primary on one company
  now answer with `409` instead of `500`.

## [4.1.0] - 17 Dec 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **one
database migration**, applied by itself when the container starts, and **no new setting**: pull the
new image and recreate the container.

- **If you keep your own compose file, add `stop_grace_period: 30s` to the `app` service.** Ifrit
  gives requests in flight 20 seconds to finish when it is stopped, but Docker kills a container
  after 10 seconds unless told otherwise. With `docker run`, pass `--stop-timeout 30`.
- **A deleted file is now deleted for good.** Deleting a project document, or replacing or removing
  the logo or the invoice template, removes the file from the storage volume, unless the identical
  file is still attached somewhere else. To get one back you need a backup of both the database and
  the storage volume. Files deleted before this release are not cleaned up.
- **If you have voided invoices, look at the log of the first start.** Ifrit links each of them to
  the PDF it was originally issued with. If it cannot tell for certain which file that is, it
  changes nothing and logs the invoice numbers on a line containing `could not be identified with
  certainty`. No line means there is nothing to look at.
- **If you call the API from your own scripts**, lists in a request now have a maximum length, such
  as 367 entries in one timesheet save, and a longer one is refused with `422`. The web app stays
  well below these limits.
- **Going back to 4.0 takes one extra step.** Stop the app and undo the migration with the 4.1
  image, before you switch the image back:

  ```sh
  docker compose stop app
  docker compose run --rm --entrypoint alembic app downgrade 0006
  ```

### Added

- A readiness check for monitoring and alerts: `/api/ready` answers `200` when Ifrit can reach its
  database and `503` when it cannot. `/api/health` is unchanged and still does not depend on the
  database. See [Monitoring](https://docs.ifrit.day/self-hosting/#monitoring).

### Changed

- A voided invoice stays linked to the PDF it was originally issued with, and the database refuses
  to delete that file. **Download PDF** still gives the copy marked as void; the original cannot be
  downloaded.
- Requests to the API are limited in how many items a list can hold, so that a single oversized
  request cannot exhaust the server's memory. Sign-in accepts a password of up to 255 characters,
  and the first administrator is no longer created with a `SEED_ADMIN_PASSWORD` longer than that.
- Dependency updates, including FastAPI 0.167, pypdf 7.3 and Vite 8.4.2.

### Fixed

- Deleted project documents, and replaced or removed logos and invoice templates, stayed on the
  server's disk indefinitely. They are now removed.
- Searching projects, companies or users for text containing `%`, `_` or `\` finds that text.
  These characters were read as wildcards, so `100%` also found `1000` and `_` found everything.
- An invoice whose subtotal, taxes or total add up to more than Ifrit can store is refused with a
  message saying which amount is too large, instead of "Request failed with status 500".

## [4.0.1] - 11 Dec 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration** and **no new setting**: pull the new image and recreate the container.

- **Behind a reverse proxy, let it wait at least 90 seconds for an answer.** In the worst case,
  issuing an invoice takes more than a minute, and a proxy that gives up at 60 seconds (the nginx
  default) reports a failure for an invoice that is issued moments later. See
  [Reverse Proxy](https://docs.ifrit.day/reverse-proxy/).
- A PDF conversion now stops after 30 seconds instead of 60. The bundled template takes a few
  seconds even on a slow server; only a very heavy custom template could reach the limit.

### Fixed

- Text longer than a field can hold, in forms such as companies, addresses, bank accounts,
  projects, service lines and users, is refused with a clear message instead of "Request failed
  with status 500", and the inputs stop at the same length. Invoices that failed the same way
  through their bank account or address are fixed too.
- Issuing two invoices at the same moment no longer hangs, or reports a failure for an invoice that
  was in fact issued. The second one waits for the first; if that takes too long, it stops with
  "Another invoice is being issued. Try again in a moment.", with nothing issued and no number
  used. A draft **Preview** no longer waits for an invoice being issued, and the reverse.

## [4.0.0] - 8 Dec 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **one
database migration** and **one new setting**, and **it can refuse to start an installation that 3.x
ran**. Check the first two points before you pull the new image. The steps are in
[Upgrading from 3.x to 4.0](https://docs.ifrit.day/self-hosting/#upgrading-from-3x-to-40).

**1. A short `JWT_SECRET_KEY` stops the application at start-up.** It needs at least 32 bytes for
`HS256`, 48 for `HS384` and 64 for `HS512`. If yours is shorter, generate a new one with
`openssl rand -hex 32`. Changing the key signs everyone out.

**2. Two active accounts whose email differs only by letter case stop the upgrade.** The log names
them, and nothing in the database is changed. Start 3.x again, rename or delete one of the two under
**Configuration → Users**, then upgrade.

Also:

- **Behind a reverse proxy, add `FORWARDED_ALLOW_IPS` to your compose file.** Pulling the new image
  is not enough: without it, all visitors still share one sign-in limit.
- **There is no going back without a backup.** Once 4.0 has started, a 3.x image no longer starts on
  the database.
- Many sign-ins at the same moment can use about 512 MB of memory for a short time.

### Added

- The `FORWARDED_ALLOW_IPS` setting, which names the reverse proxy whose report of the visitor's
  address is believed. The compose files and `.env.example` include it.

### Changed

- **Login emails** are checked when a local user is created or saved, surrounding spaces are removed,
  and letter case is ignored, both at sign-in and when checking that an address is not already taken.
  Accented and other non-English letters are accepted.
- **Reporting** no longer shows an empty row for a deleted consultant, a deleted, **Draft** or
  **Closed** project, or an inactive service line. Rows with hours or locked days are always shown,
  and the exports list the same rows as the screen.
- Dependency updates, with new patch and minor releases of the libraries behind the backend and the
  frontend.

### Security

- The application no longer runs with the placeholder signing secret of the example files, or any
  other short one, which would let someone forge a session.
- Behind a reverse proxy, each visitor can be given their own sign-in limit, so one person sending
  wrong passwords no longer stops everybody from signing in (see Upgrading).

### Fixed

- **An issued invoice stays as issued.** Saving or deleting a draft at the moment someone else issued
  it could rewrite or remove the issued invoice. It is now refused, and the screen shows the issued
  invoice.
- **Locked hours stay locked.** A save under way while a day was being locked could overwrite or
  remove the locked entry. A refused change now shows what is stored, with a message naming the day.
- Invisible characters pasted into an invoice, from Word or a PDF for example, no longer stop its PDF
  from being made.
- Signing in and building a large report export no longer hold up everyone else's requests.

## [3.0.0] - 6 Dec 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration and no new setting**, but **two changes that need your action before you pull the
new image**: the database moves to PostgreSQL 19, and the container now listens on port 8080.

**1. The database moves from PostgreSQL 18 to 19, and an existing installation has to move
its data by hand before it starts.** The PostgreSQL 19 container cannot open a database written by 18:
it exits at start-up and Ifrit does not come up. It stops before touching your old data, so a failed
start does not harm your data, but you must not skip the steps:

1. Take a dump and back up the uploaded files, as under Backups in
   [Self-hosting](https://docs.ifrit.day/self-hosting/).
2. Follow [Upgrading PostgreSQL](https://docs.ifrit.day/self-hosting/#upgrading-postgresql): remove
   the old database volume (never `docker compose down -v`, which also deletes uploaded files), start
   the new database alone, restore the dump, then start the stack.

New installations are not affected. If you run your own PostgreSQL outside the compose stack, this
change does not concern you.

**2. The container listens on port 8080 instead of 80, and no longer runs as root.** Change the
`app` service's port mapping so that it ends in `:8080` (for example `"127.0.0.1:8081:8080"`); the
host side stays as it is, so your reverse proxy keeps pointing where it did. With the old mapping the
site is unreachable until you change it, and anything else that calls the container directly, such as
a health check of your own, must use 8080 too. Things you may notice:

- **The first start repairs the ownership of the uploaded files once.** The application now runs as an
  unprivileged user (uid 10001), so the container hands that user the storage volume and logs a
  single line saying so. A folder on the host mounted in place of the volume is repaired the same way,
  but it then belongs to uid 10001, so your own user needs `sudo` to read it.
- **Starting the container as another user** (`user:` in the compose file) skips that repair. If the
  storage folder is not usable, the container stops at start-up and prints the exact command that
  fixes it.
- **The example compose files add `no-new-privileges` and a short list of capabilities.** Copying
  those lines into your own file is recommended and optional.

The steps are in [Upgrading from 2.x to 3.0](https://docs.ifrit.day/self-hosting/#upgrading-from-2x-to-30).

### Changed

- **PostgreSQL 19** is the database in the compose file and the examples, and the version the
  continuous-integration run tests against. The documentation says so throughout, and Self-hosting has
  a new "Upgrading PostgreSQL" section.
- **The container runs as an unprivileged user on port 8080.** LibreOffice, which makes the invoice
  PDFs, and the code that reads uploaded files no longer run as root, and `docker stop` now shuts the
  application down cleanly: requests in flight finish before the container exits.
- Dependency updates, including react-i18next 18 and Vite 8.4, plus new patch and minor releases of
  the libraries behind the backend and the frontend.

### Fixed

- **File names on iOS.** PDFs from **Reporting**, invoices, the invoice template and project
  **Supporting Documents** are saved under the name Ifrit chose (for example
  `august-2026_jane-doe.pdf`) instead of a random one. On iOS they now open the share sheet, where you
  pick Save to Files, Mail or AirDrop, and CSV exports there do the same, one tap more than before.
  Desktop and Android browsers are unchanged.

## [2.5.1] - 20 Nov 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration and no new setting**: pull the new image and recreate the container. Things you
may notice:

- **The image now ships Debian's patched nginx**, which fixes two HTTP/2 flaws disclosed on 18 Nov
  2026 (see Security below). Pinning `:2.5.0` keeps the older package, so move to `:2.5.1` or
  `:2.5`.
- **Check the nginx in front of Ifrit.** The nginx inside the Ifrit image listens on plain HTTP and
  does not serve HTTP/2, so it is not where the flaws can be reached. If you run your own nginx or
  another reverse proxy in front of Ifrit with `http2` enabled, as the examples and the
  documentation do, update that server's nginx package, or remove `http2` from its `listen` lines
  until you can. Rebuilding the Ifrit image does not change that server.

### Security

- **nginx update.** The image installs nginx from Debian's package, and this release includes the
  build (`1.26.3-3+deb13u11`) that fixes the two NGINX2Shell HTTP/2 flaws, one of which can lead to
  remote code execution. The package suffix is what identifies the fixed build, because Debian keeps
  the upstream version number `1.26.3`. Check it with
  `docker run --rm --entrypoint dpkg ghcr.io/tonyp7/ifrit:2.5.1 -s nginx`.

### Added

- **A Simplified Chinese README**, `README.zh-CN.md`, linked from the top of the English one, along
  with a line in the feature list about the three languages Ifrit now speaks.

### Changed

- Dependency updates, including pypdf 7 and i18next 27, plus new patch and minor releases of the
  libraries behind the backend, the frontend and the build tools.

## [2.5.0] - 8 Nov 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **one
database migration, `0005`, and no new setting**. The migration only adds **Net 45** to the list of
payment terms an invoice may use and changes no data, so it is safe to apply on any installation. If
you need to go back to 2.4.0 after issuing an invoice with Net 45, the downgrade of `0005` refuses to
run while an invoice uses it; change that invoice's payment terms first, or restore the backup you
took before upgrading. Things you may notice:

- **Ifrit now speaks English, French and Simplified Chinese.** The first time someone opens it, it
  starts in the language their browser prefers, or in English when the browser prefers neither
  French nor Simplified Chinese (a browser set to Traditional Chinese starts in English). Anyone can
  change it from the **Languages** submenu of the profile menu. The choice is kept in that browser
  only, not on the user, so it is not shared with another browser or device.
- **The image is about 5 MB larger**, because it now carries the font used for Chinese text. A
  browser downloads that font only when Ifrit is shown in Chinese.
- **A new invoice draft has no period until lines are generated.** A draft used to be given last
  month as its period whether or not you generated lines. Existing drafts keep the period they have.
- **In Supporting Documents, clicking a file's row downloads it**, not only its name.

### Added
- **Net 45** is a new payment term on invoices, between Net 30 and Net 60. Like the other Net terms
  it is worked out when the invoice is issued, as the invoice date plus 45 days, and the invoice PDF
  shows `NET 45`.
- **French and Simplified Chinese interfaces.** Every screen, menu, button and message of the
  application can be shown in French or in Simplified Chinese, with dates, month and weekday names,
  numbers and amounts written the way that language writes them. The **Languages** submenu of the
  profile menu lists English, Français and 简体中文, each in its own language. The week still starts
  on Monday, and a value you type into a field, such as a unit price, is always written with a period
  as the decimal mark. Messages sent back by the server, the invoice PDF, the **Reporting** exports
  and the documentation website stay in English.

### Changed
- **An invoice's period is set when you generate lines.** Choosing a range in **Generate line items**
  changes nothing on the invoice until you press **Generate line items**, which then records that
  range as the invoice's period. An invoice made only of lines you typed has no period: its **Billed
  for** shows its lines instead, and it no longer raises a warning about unlocked hours it has
  nothing to do with.
- **The Warnings section of an invoice draft is now Information.** Its first line, in blue, says what
  **Billed for** will read: the period when there is one, otherwise the descriptions of the lines,
  and it follows the lines as you edit them. The warnings follow, in yellow as before.
- **In Supporting Documents, a click anywhere on a file's row downloads it**, with a pointer cursor
  and the same highlight as a row of the service lines. The trash button and the tag buttons keep
  their own action and do not download. On a closed project, where those buttons are disabled,
  clicking them downloads the file too.
- Dependency updates, including GitHub Actions and the frontend and backend libraries.

## [2.4.0] - 1 Nov 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration and no new setting**, and nothing needs changing. The one thing you may notice is
a new choice in the **Export** menu of **Reporting**: **Hours** (the default) or **Days**. Days use
the **Standard Workday Length** saved in **Configuration > General** (8 hours unless you changed it).
Exports in hours are exactly as before.

### Added
- **Reporting** exports can count in days. Below the three formats the **Export** menu now has an
  "Export as…" choice of **Hours**, selected each time **Reporting** opens, or **Days**. With **Days**
  the PDF, Excel and CSV files show every value in days, and totals are worked out from the exact hours
  before they are converted, so they never add up rounded cells. In the PDF, values show at most three
  decimals and none that are not needed (1, 0.5, 0.625), the Total column and the grand total end in
  "d" instead of "h", and a value too wide for its cell is drawn in a smaller font so the table keeps
  its layout. In Excel the cells hold the exact value, shown with up to three decimals, and the
  **Details** sheet column is headed "Days". In the CSV the values have five decimals and the column is
  headed "Days". The file name and the colors of the PDF cells do not change.

## [2.3.0] - 31 Oct 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **one
database migration, `0004`, and no new setting**. The migration only removes a rule (a company can no
longer be refused for using the same account number twice) and changes no data, so it is safe to apply
on any installation. Two changes you may notice:

- **A company's payee accounts can share an account number.** Saving a second account with a number
  that is already on the company is no longer refused with "An account with this identifier already
  exists for this company". If you need to go back to 2.2.0 after doing this, the downgrade of `0004`
  refuses to run while one number is on two accounts; make the numbers different first, or restore the
  backup you took before upgrading.
- **There is a new Information Banner card** on **Configuration > General**. It is off until an
  administrator turns it on, and nothing is shown to anyone until then.

### Added
- An **Information Banner** for notices such as planned maintenance. On **Configuration > General** an
  administrator writes one short message (up to 200 characters, line breaks kept), picks an icon (none,
  info or warning) and a color (neutral, blue, yellow or red), and shows it above the sign-in form, as a
  strip across the top of every page once someone is signed in, or both, with a switch for each. A
  preview shows what people will see. The message can be written and reviewed while the banner is off,
  and **Save changes** saves it together with the icon and color. Turning a switch on also saves
  anything not yet saved, so what the preview shows is what goes live. The strip scrolls away with the
  page and cannot be closed. The message is plain text and visible to everyone who can reach Ifrit,
  including people who are not signed in, so keep anything private out of it. The banner is read when a
  page opens: the administrator sees a change at once, and people who already have Ifrit open see it
  after they reload the page.

### Changed
- A company can have several payee accounts with the same account number. That is how to record one
  number used in several currencies, or an account offered both as a Wire transfer and as a SEPA credit
  transfer with a different BIC for each. The choice of payee account on an invoice now shows each
  account's payment means next to its currency, so accounts that share a number can be told apart. A
  company still has at most one primary account per currency.
- Dependency updates, including @hookform/resolvers 6.

## [2.2.0] - 25 Oct 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration and no new setting**. Two changes you may notice:

- **The image is bigger.** It now includes the Noto CJK fonts, so that Chinese, Japanese and Korean
  text prints in PDFs: about 1.24 GB instead of about 1.07 GB. Leave room for it when you pull the
  image. If you build your own image, add the `fonts-noto-cjk` package to keep that text printing.
- **The sign-in limit is now 10 attempts per minute per address, up from 5.** A refused sign-in says
  "Too many login attempts. Try again in a minute." and carries a `Retry-After` header, where it used
  to show "Request failed with status 429". If you script against the sign-in endpoint, the body of
  that refusal is now `{"detail": ...}` instead of `{"error": ...}`.

### Added
- Clicking anywhere on a row opens it in the **Invoices**, **Projects**, **Users** and **Companies**
  lists. Each row holds a real link, so it can be reached with the keyboard, read by a screen reader and
  opened in a new tab. The rows of the tables inside a project or a company (service lines, party
  identifiers, addresses, payee accounts, project references and billing milestones) open their dialog
  the same way, from a real button.

### Changed
- On the invoices list the row menu says **Edit** on a draft and **View** on an issued or void invoice,
  where it said "Open". The menus of the six tables inside a project or a company put a separator before
  **Delete**, as the main lists do.
- The sign-in limit is 10 attempts per minute per address instead of 5, and a refused sign-in explains
  itself on the login page.
- Dependency updates, including pypdf 6.21.2.

### Fixed
- Chinese, Japanese and Korean text now prints in the PDF export of the **Reporting** screen and on
  invoice PDFs, where project, service line and consultant names in those scripts showed as empty
  boxes. Characters that Chinese and Japanese share are drawn in the Japanese form.

## [2.1.0] - 22 Oct 2026

### Upgrading

Back up the database and the storage volume first, as with any upgrade. This release has **no
database migration and no new setting**. Two changes you may notice:

- **Payee accounts of type "Credit transfer" now read "Wire transfer".** The payment means are now
  named Wire transfer, Bank transfer and SEPA credit transfer, the same words in the payee account
  form and on the invoice. Nothing is stored differently; if an account was really a local transfer,
  choose **Bank transfer** for it.
- **The default invoice template has a new layout.** The payment details now sit at the foot of the
  page that ends the invoice, and the footer names the issuer. It applies to invoices issued after the
  upgrade: PDFs that were already issued do not change, and neither does a template you uploaded.

### Added
- A **No due date** warning on an invoice draft that has neither payment terms nor a fixed due date, in
  the form and in the issue confirmation. It never blocks saving or issuing.
- The PDF preview of a draft now shows what issuing it today would give: the number the invoice would
  get next, today's date, and the due date worked out from the payment terms, in place of "Assigned
  when issued". The number is not reserved, so it can differ if another invoice is issued first, and the
  DRAFT mark is still what tells the preview from an issued invoice.
- In the default invoice template, the payment details sit at the foot of the page that ends the
  invoice, and the footer names the issuer above the page number.

### Changed
- The payment means of a payee account are named **Wire transfer**, **Bank transfer** and **SEPA credit
  transfer**, in the form and on the invoice (the form used to say "Payment to bank account" where the
  invoice said "Bank transfer").
- In the default invoice template, the bank box reads "Bank Account Information", with a "Recipient"
  line, and there is a little more room above the references and the table.
- Dependency updates, including Pillow 13.

### Fixed
- Uploading a plain `.zip` or `.key` project document no longer fails with "The file content does not
  match its extension" in the container image.
- On the invoice PDF, the currency code on the Total row lines up with the rest of the Currency column.

## [2.0.0] - 20 Oct 2026

### Upgrading

Read this before moving from 1.x. **Back up the database and the storage volume first.**

- **The database changes, and only forward.** Two migrations run when the container starts. One of
  them cannot be undone: once an invoice has been issued, the invoicing migration refuses to go back,
  and the role migration cannot tell who held which role. To return to 1.x, restore your backup.
- **Roles are merged.** The *project admin* and *project manager* roles are now one role,
  **manager**. Everyone who held either, or both, becomes a manager. Check your users afterwards: see
  "Upgrading from separate project roles" in the
  [user guide](https://docs.ifrit.day/guide/roles/).
- **The image is bigger and uses more memory.** It now includes LibreOffice, which makes the invoice
  PDFs: about 1.07 GB instead of about 497 MB. Each PDF takes up to about 225 MB of memory while it is
  made, and two at most are made at once. A custom image must include LibreOffice too, otherwise issuing
  an invoice is refused with a "PDF engine is not available" error.
- **Set your time zone.** `TZ` is optional (UTC when unset) but decides the date on an invoice and the
  year, month and day in its number. Set it to your organization's time zone before issuing invoices.
  See [Configuration](https://docs.ifrit.day/configuration/#time-zone).

### Added

**Invoicing**
- A **billing** role and an **Invoices** screen, with a list you can search and whose columns you can
  choose.
- Invoices for Time & Material projects, with lines generated from the hours logged on service lines
  over a period, and for Fixed Price projects, with **billing milestones** on the project. Generating
  adds to the lines already on a draft.
- References on projects and invoices (purchase order, contract and others), and **payee accounts** on
  companies, copied onto the invoice. A payee account is chosen for you when the vendor has one.
- Taxes on an invoice, as a rate or as an amount, one after another or compounding.
- **Issuing** an invoice gives it a number and freezes everything on it, and **voiding** cancels it
  while keeping its number.
- Configurable **invoice numbering** (year, month, day, a counter, fixed text), the **Document Name**
  setting (for example "Tax Invoice") and the **Standard Workday Length** setting that turns hours into
  days.
- **PDF invoices.** **Preview** shows the PDF of a draft with a DRAFT mark, without saving it. The PDF
  is made when the invoice is issued and kept, and **Download PDF** gives that same file from then on.
  Voiding draws a VOIDED mark on it. An administrator can replace the layout with their own
  OpenDocument template under Configuration, check it with a sample first, and reset to the default.

**Elsewhere**
- A searchable **country picker** with flags for addresses.
- A documentation site at [docs.ifrit.day](https://docs.ifrit.day/), with a user guide, a self-hosting guide and a configuration reference.
- The `TZ` setting for the server's time zone.

### Changed
- **Breaking:** the *project admin* and *project manager* roles are merged into **manager** (see
  Upgrading).
- Locked cells in the timesheet are drawn slate-blue with a hatch instead of red.
- The container image includes LibreOffice (see Upgrading).
- Behind the scenes: the backend is type-checked with pyrefly and both the backend and the frontend
  are checked for formatting in CI, and the backend tests run in parallel.

### Fixed
- Uploading the organization logo no longer fails when another upload replaces it at the same moment.
- The service line dialog shows the consultants already assigned to the line.

## [1.1.1] - 9 Oct 2026

### Changed
- Python 3.14 is now the only supported version, in the container image and for running the
  backend locally. Docker users need to do nothing.
- The frontend now runs on current major versions of its main libraries (React Router 8,
  TypeScript 6, Node 26, zod 4 and others), and the backend dependencies are refreshed.

### Fixed
- Form validation messages, for example for an empty password in the user form, show up
  correctly again.
- Sorting a list of users, companies or projects while on a later page now returns to the first
  page with a single request, instead of fetching a stale page first.
- The theme preference follows the signed-in user when you sign in or out, and "System" tracks
  the operating system's colour scheme live.

## [1.1.0] - 8 Oct 2026

### Added
- A favicon, in SVG with `.ico` and Apple touch icon fallbacks, so the app is recognizable in
  browser tabs, bookmarks and on home screens.
- An ACKNOWLEDGMENTS file crediting the third-party software the project builds on.
- A "Reload" prompt when a page fails to load, which happens when a tab left open across an update
  asks for files that no longer exist. Navigation stays on screen and the message clears when you
  move to another page.

### Changed
- Pages you can only reach with a role (reporting, projects, companies, users and the
  configuration screens) now load on demand. The initial download is about half the size (232 kB to
  118 kB gzipped), which speeds up the login page and first load, especially on mobile.

### Fixed
- The desktop timesheet grid now fits inside shorter screens, including MacBook Air logical
  resolutions below 1080p, instead of spilling past the viewport.

## [1.0.0] - 6 Oct 2026

The first release.

### Added

**Time tracking**
- A personal timesheet in a week or month view that adapts to phones and desktops. Hours are entered
  per service line per day, cells autosave, and the server enforces which lines a user may log
  against and which periods are locked.
- Locking: a project manager can freeze and thaw a consultant's hours for a service line over a
  period, so submitted time can no longer change.

**Projects and companies**
- Projects with a vendor, client, currency, type and status, broken into service lines with
  consultants and prices, and with project managers assigned to review each project's timesheets.
- Supporting documents on a project (contracts, purchase orders, signed addenda), labelled with tags
  from a fixed vocabulary, which can be downloaded or removed later.
- Companies, as clients and vendors, with their legal identifiers and addresses in a model shaped for
  Peppol and UBL.

**Reporting and export**
- A filterable cross-consultant report over the projects a manager manages, using the same grid as
  the personal timesheet, where hours can be reviewed, corrected and locked.
- Export of the report you are looking at as PDF, Excel or CSV, always generated fresh from stored
  data, with user-entered text handled safely.
- The PDF can carry the organization's logo. An administrator chooses, in Configuration, whether the
  logo is included and how tall it is.

**Administration**
- User accounts with fine-grained roles (administrator, project admin, project manager, consultant),
  local sign-in, password reset by an administrator, and deactivation that preserves history.
- A Configuration area with the organization logo, the PDF export settings, companies and users.
- Instance-wide runtime settings that an administrator can change without a redeploy.

**Platform**
- Cookie-based sessions with silent refresh, and revocation on sign out or password reset.
- Light, dark and system themes that follow the user across devices.
- Uploaded files stored on disk, validated and served only to users allowed to see the object they
  belong to.
- A single container image (nginx, the web app and the API) with a standard PostgreSQL 18 database,
  deployed with Docker Compose. Database migrations are applied automatically on start.

### Not included in this release
- Single sign-on (SAML). Only the account flag exists; accounts sign in with email and password.
- Peppol or UBL invoice export. The company model is shaped for it, but nothing exports yet.
