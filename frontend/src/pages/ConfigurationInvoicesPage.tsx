import { useTranslation } from "react-i18next";

import { DocumentNameCard } from "@/components/configuration/DocumentNameCard";
import { InvoiceNumberingCard } from "@/components/configuration/InvoiceNumberingCard";
import { InvoiceTemplateCard } from "@/components/configuration/InvoiceTemplateCard";

// Laid out like the General tab: the column supplies the padding and the spacing between
// cards, so cards need no margin of their own.
export function ConfigurationInvoicesPage() {
  const { t } = useTranslation(["common"]);

  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="sr-only">{t("Invoices")}</h1>
      <DocumentNameCard />
      <InvoiceNumberingCard />
      <InvoiceTemplateCard />
    </div>
  );
}
