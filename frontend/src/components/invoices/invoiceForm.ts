import { z } from "zod";

import { addressToFields, partyFromCompany, type PartyFormValues } from "@/lib/invoiceParties";
import {
  payeeFormFromAccount,
  payeeFormFromInvoice,
  preselectPayee,
  toInvoicePayee,
} from "@/lib/invoicePayee";
import {
  prefillReferences,
  rowsFromInvoice,
  toInvoiceReferences,
  type InvoiceReferenceRow,
} from "@/lib/invoiceReferences";
import { milestoneDecimals, roundDecimal } from "@/lib/milestoneMath";
import {
  BLANK_ADDRESS_FIELDS,
  compactIban,
  isValidBic,
  isValidIban,
  missingBankAddressFields,
  toBankAddress,
  type PayeeAccountFormValues,
} from "@/lib/payeeAccounts";
import {
  PAYMENT_TERMS,
  type BillingContext,
  type GeneratedLine,
  type InvoiceDetail,
  type InvoiceInput,
  type PaymentTerms,
  type TaxBaseMode,
} from "@/types/invoice";
import { REFERENCE_KIND_LABELS, type ReferenceKind, type Uom } from "@/types/project";

export interface InvoiceLineFormValues {
  /** Stable row identity for drag and drop and React keys; never sent. */
  key: string;
  description: string;
  quantity: string;
  uom: Uom;
  unit_price: string;
}

export interface InvoiceTaxFormValues {
  /** Stable row identity for drag and drop and React keys; never sent. */
  key: string;
  label: string;
  base_mode: TaxBaseMode;
  /** The rate as typed; what counts while the amount is not set by hand. */
  rate: string;
  /** The amount as typed; what counts once it is set by hand. */
  amount: string;
  amount_set_by_hand: boolean;
}

export interface InvoiceFormValues {
  project_id: string;
  bill_from: PartyFormValues;
  bill_to: PartyFormValues;
  /** The period the invoice is billed for. Empty until the user picks one or generates
   * lines; the Generate panel keeps its own range, which is copied here on generating. */
  period_start: string | null;
  period_end: string | null;
  service_line_ids: string[];
  payment_terms: PaymentTerms | null;
  due_date: string | null;
  payee: PayeeAccountFormValues | null;
  references: InvoiceReferenceRow[];
  lines: InvoiceLineFormValues[];
  taxes: InvoiceTaxFormValues[];
}

let nextKey = 0;
export function newLineKey(): string {
  nextKey += 1;
  return `line-${nextKey}`;
}

export const BLANK_PARTY: PartyFormValues = { name: "", address: BLANK_ADDRESS_FIELDS };

export const BLANK_INVOICE_FORM: InvoiceFormValues = {
  project_id: "",
  bill_from: BLANK_PARTY,
  bill_to: BLANK_PARTY,
  period_start: null,
  period_end: null,
  service_line_ids: [],
  payment_terms: null,
  due_date: null,
  payee: null,
  references: [],
  lines: [],
  taxes: [],
};

/** The fields a project fills in when it is chosen: parties, payment terms, payee, references
 * and the service lines to bill, all from the billing context. */
export function prefillFromProject(context: BillingContext): Partial<InvoiceFormValues> {
  const account = preselectPayee(context.payee_accounts, context.currency_code);
  return {
    project_id: context.id,
    bill_from: partyFromCompany(context.vendor, "bill_from"),
    bill_to: partyFromCompany(context.client, "bill_to"),
    payment_terms: context.client?.default_payment_terms ?? null,
    due_date: null,
    payee: account ? payeeFormFromAccount(account) : null,
    references: prefillReferences(context.references),
    service_line_ids: context.service_lines.map((line) => line.id),
    lines: [],
    // A Fixed Price invoice bills milestones, not a stretch of time, and the server stores no
    // period for it: drop one the form still holds from a Time & Material project.
    ...(context.project_type === "fixed_price"
      ? { period_start: null, period_end: null }
      : {}),
  };
}

export function blankLine(): InvoiceLineFormValues {
  return { key: newLineKey(), description: "", quantity: "", uom: "hours", unit_price: "" };
}

export function blankTax(): InvoiceTaxFormValues {
  return {
    key: newLineKey(),
    label: "",
    base_mode: "subtotal",
    rate: "",
    amount: "",
    amount_set_by_hand: false,
  };
}

// Free text while typing, checked on save: the same limits as the API's.
const QUANTITY = /^\d{1,7}(\.\d{1,5})?$/;
const UNIT_PRICE = /^-?\d{1,10}(\.\d{1,4})?$/;
const TAX_RATE = /^\d{1,3}(\.\d{1,3})?$/;
const TAX_AMOUNT = /^-?\d{1,18}(\.\d{1,4})?$/;

type Translate = (key: string) => string;

/** Built inside the form so the messages go through t(); mirrors the API's rules. */
export function invoiceSchema(t: Translate) {
  const text = z.string();
  const address = z.object({
    line1: text,
    line2: text,
    line3: text,
    city: text,
    postal_zone: text,
    country_subdivision: text,
    country_code: text,
  });
  const party = z.object({
    name: z
      .string()
      .trim()
      .min(1, t("A name is required"))
      .max(255, t("At most 255 characters")),
    address,
  });
  const addressMessages = {
    line1: t("Line 1 is required"),
    city: t("City is required"),
    country_code: t("A country is required"),
  };
  return z
    .object({
      project_id: z.string().min(1, t("Choose a project")),
      bill_from: party,
      bill_to: party,
      period_start: z.string().nullable(),
      period_end: z.string().nullable(),
      service_line_ids: z.array(z.string()),
      payment_terms: z.enum(PAYMENT_TERMS as [PaymentTerms, ...PaymentTerms[]]).nullable(),
      due_date: z.string().nullable(),
      payee: z
        .object({
          payment_means_code: z.enum(["30", "42", "58"]),
          account_scheme: z.enum(["iban", "other"]),
          account_identifier: z.string().trim().min(1, t("Account identifier is required")),
          account_name: text,
          currency_code: z.string().min(1, t("Currency is required")),
          bic: text.refine((value) => !value.trim() || isValidBic(value), {
            message: t("A BIC is 8 or 11 letters or digits"),
          }),
          bank_name: text,
          bank_address: address,
          is_primary: z.boolean(),
        })
        .nullable(),
      references: z.array(
        z.object({
          kind: z.enum(
            Object.keys(REFERENCE_KIND_LABELS) as [ReferenceKind, ...ReferenceKind[]],
          ),
          label: text,
          value: text,
          options: z.array(z.string()),
        }),
      ),
      lines: z
        .array(
          z.object({
            key: z.string(),
            description: z
              .string()
              .trim()
              .min(1, t("A description is required"))
              .max(500, t("At most 500 characters")),
            quantity: z
              .string()
              .trim()
              .regex(QUANTITY, t("Zero or more, with up to 5 decimals")),
            uom: z.enum(["hours", "days", "ea"]),
            unit_price: z
              .string()
              .trim()
              .regex(UNIT_PRICE, t("A number with up to 4 decimals")),
          }),
        )
        .max(200, t("An invoice has at most 200 lines")),
      taxes: z
        .array(
          z.object({
            key: z.string(),
            label: z
              .string()
              .trim()
              .min(1, t("A tax name is required"))
              .max(100, t("At most 100 characters")),
            base_mode: z.enum(["subtotal", "cumulative"]),
            rate: z.string(),
            amount: z.string(),
            amount_set_by_hand: z.boolean(),
          }),
        )
        .max(20, t("An invoice has at most 20 taxes")),
    })
    .superRefine((data, ctx) => {
      for (const side of ["bill_from", "bill_to"] as const) {
        for (const name of missingBankAddressFields(data[side].address)) {
          ctx.addIssue({
            code: "custom",
            path: [side, "address", name],
            message: addressMessages[name],
          });
        }
      }
      if (data.payee) {
        if (
          data.payee.account_scheme === "iban" &&
          !isValidIban(compactIban(data.payee.account_identifier))
        ) {
          ctx.addIssue({
            code: "custom",
            path: ["payee", "account_identifier"],
            message: t("This is not a valid IBAN"),
          });
        }
        for (const name of missingBankAddressFields(data.payee.bank_address)) {
          ctx.addIssue({
            code: "custom",
            path: ["payee", "bank_address", name],
            message: addressMessages[name],
          });
        }
      }
      // Only the value typed counts, so only that one is checked.
      data.taxes.forEach((row, index) => {
        if (row.amount_set_by_hand) {
          if (!TAX_AMOUNT.test(row.amount.trim())) {
            ctx.addIssue({
              code: "custom",
              path: ["taxes", index, "amount"],
              message: t("A number with up to 4 decimals"),
            });
          }
        } else if (!TAX_RATE.test(row.rate.trim()) || Number(row.rate) > 100) {
          ctx.addIssue({
            code: "custom",
            path: ["taxes", index, "rate"],
            message: t("0 to 100, with up to 3 decimals"),
          });
        }
      });
      data.references.forEach((row, index) => {
        if (!row.value.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["references", index, "value"],
            message: t("Pick or type a value, or remove the reference"),
          });
        }
        if (row.kind === "custom" && !row.label.trim()) {
          ctx.addIssue({
            code: "custom",
            path: ["references", index, "label"],
            message: t("A label is required"),
          });
        }
      });
    });
}

/** The form's values as the API's write body. */
export function toInvoiceInput(values: InvoiceFormValues): InvoiceInput {
  return {
    project_id: values.project_id,
    bill_from: {
      name: values.bill_from.name.trim(),
      address: toBankAddress(values.bill_from.address),
    },
    bill_to: {
      name: values.bill_to.name.trim(),
      address: toBankAddress(values.bill_to.address),
    },
    period_start: values.period_start,
    period_end: values.period_end,
    payment_terms: values.payment_terms,
    due_date: values.payment_terms ? null : values.due_date,
    payee: values.payee ? toInvoicePayee(values.payee) : null,
    references: toInvoiceReferences(values.references),
    lines: values.lines.map((line) => ({
      description: line.description.trim(),
      quantity: line.quantity.trim(),
      uom: line.uom,
      unit_price: line.unit_price.trim(),
    })),
    taxes: values.taxes.map((tax) => ({
      label: tax.label.trim(),
      base_mode: tax.base_mode,
      rate: tax.amount_set_by_hand ? null : tax.rate.trim(),
      amount: tax.amount_set_by_hand ? tax.amount.trim() : null,
      amount_set_by_hand: tax.amount_set_by_hand,
    })),
  };
}

/** A saved invoice as the form's values. The service line selection is a form choice that
 * is not saved, so the caller sets it from the project. */
export function fromInvoiceDetail(detail: InvoiceDetail): InvoiceFormValues {
  return {
    project_id: detail.project_id,
    bill_from: {
      name: detail.bill_from.name,
      address: addressToFields(detail.bill_from.address),
    },
    bill_to: { name: detail.bill_to.name, address: addressToFields(detail.bill_to.address) },
    period_start: detail.period_start,
    period_end: detail.period_end,
    service_line_ids: [],
    payment_terms: detail.payment_terms,
    due_date: detail.due_date,
    payee: payeeFormFromInvoice(detail.payee),
    references: rowsFromInvoice(detail.references),
    lines: detail.lines.map((line) => ({
      key: newLineKey(),
      description: line.description,
      quantity: trimZeros(line.quantity),
      uom: line.uom,
      unit_price: trimZeros(line.unit_price),
    })),
    // Each row keeps only the value that was typed; the other is worked out again live.
    taxes: detail.taxes.map((tax) => ({
      key: newLineKey(),
      label: tax.label,
      base_mode: tax.base_mode,
      rate: !tax.amount_set_by_hand && tax.rate !== null ? trimZeros(tax.rate) : "",
      amount: tax.amount_set_by_hand
        ? (roundDecimal(tax.amount, milestoneDecimals(detail.currency_minor_unit)) ??
          tax.amount)
        : "",
      amount_set_by_hand: tax.amount_set_by_hand,
    })),
  };
}

/** `152.50000` → `152.5`, `95.0000` → `95`: what a person types, not the column's scale. */
export function trimZeros(value: string): string {
  return value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value;
}

/**
 * The draft's lines with the generated ones after them. Nothing already on the draft is touched,
 * hand-edited lines included, and a generated line is not compared with them: generating the same
 * selection twice adds it twice.
 */
export function appendGeneratedLines(
  existing: InvoiceLineFormValues[],
  generated: GeneratedLine[],
  describe: (line: GeneratedLine) => string,
): InvoiceLineFormValues[] {
  return [
    ...existing,
    ...generated.map((line) => ({
      key: newLineKey(),
      description: describe(line),
      quantity: trimZeros(line.quantity),
      uom: line.uom,
      unit_price: trimZeros(line.unit_price),
    })),
  ];
}
