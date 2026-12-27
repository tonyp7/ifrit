import { useTranslation } from "react-i18next";

import { CompaniesTable } from "@/components/companies/CompaniesTable";

export function CompaniesListPage() {
  const { t } = useTranslation(["common"]);

  return (
    <div className="p-4">
      <h1 className="sr-only">{t("Companies")}</h1>
      <CompaniesTable />
    </div>
  );
}
