import { useId } from "react";
import { useTranslation } from "react-i18next";

import { PaymentTermsSelect } from "@/components/PaymentTermsSelect";
import { DueDatePicker } from "@/components/projects/DueDatePicker";
import { formatDueDate } from "@/lib/billingMilestones";
import { dueDateFor } from "@/lib/paymentTerms";
import { toDayKey } from "@/lib/timesheetDates";
import type { PaymentTerms } from "@/types/invoice";

interface PaymentTermsFieldProps {
  paymentTerms: PaymentTerms | null;
  dueDate: string | null;
  /** Picking one clears the other: a draft has a preset or a fixed date, never both. */
  onChange: (value: { paymentTerms: PaymentTerms | null; dueDate: string | null }) => void;
  /** Today, for the estimate shown under a preset. */
  today: Date;
  disabled?: boolean;
}

export function PaymentTermsField({
  paymentTerms,
  dueDate,
  onChange,
  today,
  disabled,
}: PaymentTermsFieldProps) {
  const { t } = useTranslation(["invoices"]);
  const fieldId = useId();

  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-4">
      <legend className="px-1 text-sm font-medium">{t("Payment terms")}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <PaymentTermsSelect
          id={`${fieldId}-payment_terms`}
          value={paymentTerms}
          disabled={disabled}
          ariaLabel={t("Payment terms")}
          onChange={(next) => onChange({ paymentTerms: next, dueDate: null })}
        />
        {disabled ? (
          <p className="text-sm">{dueDate ? formatDueDate(dueDate) : ""}</p>
        ) : (
          <DueDatePicker
            id={`${fieldId}-due_date`}
            value={dueDate}
            onChange={(value) => onChange({ paymentTerms: null, dueDate: value })}
          />
        )}
      </div>
      {paymentTerms ? (
        <p className="text-muted-foreground text-sm" data-testid="due-estimate">
          {t("Calculated when the invoice is issued. If issued today: {{date}}.", {
            date: formatDueDate(toDayKey(dueDateFor(paymentTerms, today))),
          })}
        </p>
      ) : dueDate ? (
        <p className="text-muted-foreground text-sm">{t("Fixed date")}</p>
      ) : (
        <p className="text-muted-foreground text-sm">{t("No due date")}</p>
      )}
    </fieldset>
  );
}
