# Invoices

Users with the **billing** role turn a project's logged hours, or its billing milestones, into
invoices. Invoices are listed
under the **Invoices** icon in the navigation bar. An invoice starts as a **draft**, which can be
prepared, saved, duplicated and deleted. **Issuing** gives it a number and freezes it; an issued
invoice that turns out wrong is **voided**, never deleted.

Invoices can be started for **Active** projects of type **Time & Material**, **Capped T&M** or
**Fixed Price**. Capped T&M is invoiced exactly like Time & Material: the cap is not checked. Fixed
Price projects bill their milestones instead of hours (see
[Invoicing a Fixed Price project](#invoicing-a-fixed-price-project)).

## The list

The list shows the invoices, newest first, 50 per page. Void invoices are hidden unless you tick
**Void** in the **Status** filter.

| Column | Shows |
|---|---|
| Number | The invoice number; empty for a draft |
| Status | Draft, Issued or Void |
| Project | The project the invoice is for |
| Client | The Bill To name on the invoice |
| Billed for | The invoice's period, for example `1–30 Sep 2026`. An invoice with no period, such as a Fixed Price invoice or one you built by hand, lists its lines instead (for a Fixed Price invoice usually the milestones billed), cut off when they do not fit |
| Created | When the draft was created |
| Total | In the invoice currency |
| Issued | The invoice date; hover it for the exact time it was issued. Hidden until you show it |
| Due | The due date. On a draft with a payment terms preset, the preset's name, greyed out, until it is issued. Hidden until you show it |

**Issued** and **Due** are optional. Use the **Columns** button next to **+ New** to show or hide
them; they then appear after **Total**.

When you come back from an invoice, the list is as you left it: the same page, search, sort,
filters and columns. Going to another screen, or reloading the page, starts the list afresh.

Type in the search box above the list to find an invoice. It matches the invoice number, the
project name, the client (Bill To) name and the description of any line, ignoring upper and lower
case, and shows the invoices that contain what you typed. It does not search dates, totals or
statuses. The search works together with the **Status** and **Project** filters.

Click a column header to sort, and use **Project** to show one project's invoices. Click anywhere on a
row to open the invoice (or Tab to its number and press Enter; Ctrl-click opens it in a new tab).
The row menu offers **Edit** on a draft and **View** on an issued or void invoice, **Duplicate**
and, for a draft, **Delete**.

## Creating an invoice

Choose **+ New**. The form has five steps.

1. **Project.** Pick an Active Time & Material, Capped T&M or Fixed Price project. Its currency and type are
   shown next to it; the invoice is always in the project's currency. Changing the project of an
   invoice that already has lines asks first, because the lines are cleared.
2. **References.** The project's purchase orders, contract and other references are copied in.
   When the project has several values of one kind (several purchase orders, for example), pick
   the one this invoice is for. You can edit, remove and add references without changing the
   project.
3. **Parties.** **Bill From** is filled in from the project's vendor and **Bill To** from its
   client: the trading name (or legal name) and an address. Bill From prefers the registered
   address, Bill To the billing address. When the company has several addresses, a dropdown lets
   you copy another one in. Every field stays editable, and changing the companies later never
   changes the invoice.
4. **Payment.** Two groups, one above the other:
   - **Payment terms**: pick a preset, a fixed date, or neither (see below). When you choose a
     project, this is pre-filled from the client company's default payment terms (if set) and stays
     editable on the draft.
   - **Payee account**: the bank account the client should pay into. One of the vendor's accounts
     is copied in, the first that applies: its primary account in the invoice currency; any
     account in the invoice currency; a primary account in another currency; any account. Between
     accounts that tie, the one with the lowest id is taken. A vendor with no account leaves the
     details empty for you to fill in. When the account is not in the invoice currency, the
     **Payee account currency** warning says so. Pick another one from the dropdown, edit the
     details, or clear them. The details are a copy: editing or deleting the vendor's account
     afterwards does not change the invoice.
5. **Line items.** Start with the **Generate line items** group. For a Fixed Price project, tick
   the milestones to bill (see below). Otherwise, tick the service lines to bill (all of them by
   default) and choose the period to sum: **This month**, **Last month** (pre-selected, or the
   draft's own period when it has one), **This week**,
   **Last week**, or any range in the calendar. Weeks run Monday to Sunday, like the timesheet.
   Then choose **Generate line items**, which builds the lines from the hours logged in the
   period. That range becomes the invoice's period, the one **Billed for** shows in the list;
   picking a range in this group changes nothing on the invoice until you generate, so an
   invoice you build only from lines you type has no period. The lines are added after any
   already on the draft, which are left as they are, so generating the same selection twice adds
   it twice. Delete the lines you do not want.
   Below the group, edit the lines, add more, add taxes under the subtotal (see
   [Taxes](#taxes)), and save with **Save draft**. Below the total, the **Information** section
   says what **Billed for** will show and lists the [warnings](#information-and-warnings) in yellow.

### Previewing the PDF

**Preview**, next to **Save draft**, opens the invoice as a PDF in a new browser tab, so you can
see how it will look before issuing it. It shows what is in the form right now, saved or not, and
it saves nothing. A draft's PDF carries a gray **DRAFT** mark behind the text on every page, and
that mark is what tells it from an issued invoice. It shows what issuing the invoice today would
give: the number it would get, today's date as the invoice date, and the due date worked out from
the payment terms (or the fixed due date, or none). The number is only the next one in line and is
not reserved: if another invoice is issued first, yours gets a later number. The layout comes from
the [invoice template](invoice-template.md), and the amounts are worked out the same way as when
you save.

Making the PDF takes a few seconds. If the server cannot make it, the form says "The PDF engine is
not available" (the converter that makes PDFs is not installed or did not answer), and everything
else keeps working. If nothing opens, allow pop-ups for the site.

## How lines are generated

For each ticked service line, one line:

- **Description**: the service line's name and the period, for example
  `Senior developer — 1–30 Sep 2026`.
- **Quantity**: every hour logged on the line in the period, locked or not, by anyone, including
  consultants who have since left. Lines billed in **days** divide the hours by the
  **Standard Workday Length** an administrator sets under Configuration → General (8 hours by
  default), with up to 5 decimals. Lines billed **each** come out with quantity 0 for you to fill in.
- **Unit and unit price**: the service line's.

Lines with no hours in the period are left out, and a note at the top of the warnings says which. Generating never locks or
unlocks any hours. A generated line is a plain line: editing or removing the service line later
does not change the invoice.

## Invoicing a Fixed Price project

A Fixed Price project is billed by its **billing milestones**, which a manager sets up on the
project. In step 5, the **Generate line items** group lists every milestone in order, with its due date and value;
there is no period. Tick one or more (none are ticked to start with), then **Generate line
items**. The invoice gets one line per ticked milestone, in the project's milestone order whatever
order you ticked them in:

- **Description**: the milestone's description, for example `Phase 2 – Delivery of beta`.
- **Quantity**: 1, unit **Each**.
- **Unit price**: the milestone's value.

Billing several milestones together, a down payment with the first phase for example, is one
invoice. Milestones have no "invoiced" status, so every milestone stays in the list after it has
been invoiced, and nothing warns you about billing the same one twice: check the **Billed for**
column of the project's invoices, which lists each invoice's lines. When the project has no
milestones, the panel says so and a manager must add them first.

The lines are copies: changing or deleting a milestone afterwards does not change the invoice. You
can edit the lines, or add more, like any other.

## Editing lines

- Change the description, quantity, unit or unit price directly in the table. A quantity can have
  up to 5 decimals and a unit price up to 4.
- A **negative unit price** is how a discount or a correction is written.
- **+ Add line** adds a blank line, for expenses or a one-off fee.
- Reorder lines by dragging the grip at the start of each row, with the mouse, a long press on a
  touch screen, or the keyboard (focus the grip, press Space, move with the arrow keys, press Space
  again). The new order is saved with the draft.

Each line's amount is its quantity times its unit price, rounded to the currency's decimals. The
**Subtotal**, the taxes and the **Total** follow every change.

## Taxes

Taxes are charged on the whole invoice, after the subtotal; there is no tax per line. Add them
with **+ Add tax** under the subtotal, up to 20. **Total = Subtotal + every tax amount.**

Each tax row has:

- **Tax**: its name. Pick **GST**, **VAT**, **Sales Tax**, **Standard-Rate**, **Zero-Rate** or
  **Tax-Exempt**, or type any name, such as `Eco levy`. Zero-Rate and Tax-Exempt set the rate to
  0 %; the other names leave the rate for you to fill in, since rates differ from one country to
  the next.
- **Applies to**: **Subtotal**, or **Subtotal + taxes above** for a tax charged on top of the
  taxes before it (a compounding tax, as with some provincial taxes). The first row always applies
  to the subtotal. The amount the row is charged on is shown under it, for example
  `on 19,989.38`.
- **Rate**: a percentage from 0 to 100, with up to 3 decimals (`9.975`).
- **Amount**: worked out from the rate, rounded to the currency's decimals.

You can type the **amount** instead of the rate. The rate is then worked back from it and shown as
`≈ 0.525 %`, and the amount is marked **Set by hand**. When the lines change, a hand-set amount
stays as typed and its rate follows, while every other row recalculates its amount. The ↺ button
next to the marker goes back to calculating the amount from the rate.

**Order matters** for compounding taxes: drag a row by its grip (mouse, long press, or keyboard,
like the lines), and every row below recalculates at once.

For example, on a subtotal of 19,037.50: GST at 5 % is 951.88; QST at 9.975 % applying to
Subtotal + taxes above is charged on 19,989.38 and comes to 1,993.94; an Eco levy typed as 100.00
works out to ≈ 0.525 %. The total is 22,083.32.

!!! note
    E-invoicing formats such as Peppol expect each tax to be its base times its rate, with no
    compounding. An invoice with a compounding tax or a hand-set amount may not suit such exports
    when they become available.

## Payment terms

| Preset | Due date |
|---|---|
| Due on Receipt | The invoice date |
| Net 7, 15, 30, 45, 60 or 90 | The invoice date plus that many days |
| End of Month | The last day of the invoice date's month |
| End of Month + 15, 30, 60 or 90 | That last day plus that many days |

Days are calendar days. The invoice date is the day the invoice is issued, so on a draft the due
date of a preset is an estimate: the form shows the date it would be if the invoice were issued
today. A date picked in the calendar is a fixed date instead. An invoice has a preset or a fixed
date, never both.

## Information and warnings

Below the total, a draft shows an **Information** section. Its first item, on a blue background
like the information banner, says how the invoice will appear in the **Billed for** column of the
list: **The invoice Billed For will be labelled as:** its period when it has one (generating
lines sets it), otherwise its lines, joined with commas, so an invoice made of one custom line is
labelled with that line. It follows the lines as you edit them, and is not shown while there is
nothing to say, for example on a Fixed Price draft before any milestone is generated. A note
about lines left out of a generation comes next, and the warnings follow in yellow.

Warnings never stop you from saving:

- **Unlocked hours**: some days in the period still have hours a manager has not locked, so the
  amounts could still change. An invoice with no period is not checked.
- **Zero-quantity line**: a line has quantity 0.
- **No payee account**: the invoice does not say which account to pay into.
- **Payee account currency**: the payee account is not in the invoice currency.
- **No due date**: the invoice has neither payment terms nor a fixed due date, so it would print
  no due date. A new invoice shows it until you choose one of them.
- **Inactive company**: the project's vendor or client has been deactivated.
- **Tax rate cannot be derived**: a tax amount is set by hand while the subtotal it applies to is
  zero, so it has no rate (shown as `—`).
- **Negative subtotal**: the lines add up to less than zero, so the tax amounts are negative too.

## Issuing

**Issue** turns a draft into an invoice. Any unsaved changes are saved first, then a confirmation
shows:

- the **invoice date**: today, in the server's time zone (see
  [Time zone](../configuration.md#time-zone));
- the **due date**: worked out from the payment terms preset, or the fixed date you picked;
- the **number** it should receive, from the numbering an administrator set under
  Configuration → Invoices. It is the likely number: if someone else issues an invoice first, the
  next one is used;
- every warning, including a due date that would already be past.

Issuing needs at least one line, and the project must be **Active**. While a draft's project is
closed, back to draft or deleted, the draft shows a red banner and cannot be issued; it can still
be edited, saved, duplicated and deleted, and becomes issuable again once the project is Active.

Once issued, the invoice is **read-only** and keeps showing exactly what was sent, whatever
changes later: the parties' names and addresses, the vendor's and client's VAT, legal registration
and Peppol identifiers as they stood that day, the payee account details, the references, the
lines and amounts, each tax with its rate and the amount it was charged on, the dates, and the document name (such as "Tax Invoice"). The due date reads
for example `13 Nov 2026 (Net 30)`.

If a draft you have open is issued in the meantime, by a colleague or from another tab, saving or
deleting it is refused with "Only a draft invoice can be changed or deleted". The screen then
reloads to show the invoice as issued, and changes you had typed but not saved are discarded.

If the number would already be in use, for example after the numbering format was changed,
issuing is refused and nothing changes; an administrator sets the next number under
Configuration → Invoices.

### The invoice PDF

Issuing also makes the invoice's **PDF**, from the invoice template, and keeps it. It is the
document that was sent: it is made once, when the invoice is issued, and never again, so changing
the template or the document name later does not alter it. **Download PDF**, on the invoice and in
the row menu of the list, gives you that file, named after the invoice number. A void invoice's
PDF is the same file.

On an iPhone or iPad, downloads open in the system share sheet; choose **Save to Files** to keep the
file under its name.

If the PDF cannot be made (the converter that makes PDFs is not installed or did not answer),
issuing fails with a message, **nothing is issued** and no number is used, so you can try again
later. Invoices issued before PDFs were kept have none, and show no download.

Invoices are issued one at a time, because each number depends on the one before it. If someone
else is issuing an invoice at the same moment, yours waits for theirs to finish, usually a few
seconds. If the other one takes too long, yours stops with "Another invoice is being issued. Try
again in a moment.": **nothing is issued** and no number is used, so you can simply issue it again.

## Voiding

**Void** cancels an issued invoice, after a confirmation where you can give a reason. A void
invoice keeps its number and stays in the list, marked void, with who voided it, when and why. It
cannot be changed or deleted, and voiding cannot be undone. Voiding is not a credit note: to bill
again, create a new invoice, for example by duplicating the void one.

Voiding also marks the invoice's PDF: a large gray **VOIDED** is drawn across every page, over
the content but light enough to read through, and **Download PDF** from then on gives that marked
copy. Nothing else in the document changes, and the PDF the invoice was issued with is kept in
storage. Making the mark needs no PDF engine, so you can void an invoice even when previews and
issuing are not available. If the stored PDF cannot be read or marked, the void is refused with a
message and the invoice stays issued. An invoice issued before PDFs were kept is voided with no
PDF.

## Duplicate and delete

**Duplicate**, on any invoice, creates a new draft with everything the source has: project,
parties, period, lines, references, taxes (in order, with their rates and hand-set amounts),
payment terms and payee account details. The copy has no
number and no invoice date, and takes the payment terms preset rather than the due date it gave.
It works even if the project is no longer Active.

**Delete** removes a draft for good, after a confirmation. Issued and void invoices are never
deleted.

A draft stays editable if its project is closed or deleted afterwards.
