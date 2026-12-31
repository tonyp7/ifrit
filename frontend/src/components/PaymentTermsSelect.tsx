import { useTranslation } from "react-i18next";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PAYMENT_TERMS, PAYMENT_TERMS_LABELS, type PaymentTerms } from "@/types/company";

// Radix Select has no empty value: "none" stands for no preset.
const NONE = "none";

interface PaymentTermsSelectProps {
  id?: string;
  value: PaymentTerms | null;
  onChange: (value: PaymentTerms | null) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export function PaymentTermsSelect({
  id,
  value,
  onChange,
  disabled,
  ariaLabel,
}: PaymentTermsSelectProps) {
  const { t } = useTranslation(["invoices"]);

  return (
    <Select
      value={value ?? NONE}
      disabled={disabled}
      onValueChange={(next) => onChange(next === NONE ? null : (next as PaymentTerms))}
    >
      <SelectTrigger id={id} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{t("No preset")}</SelectItem>
        {PAYMENT_TERMS.map((preset) => (
          <SelectItem key={preset} value={preset}>
            {t(PAYMENT_TERMS_LABELS[preset])}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
