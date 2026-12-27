import { useTranslation } from "react-i18next";

import { InformationBannerCard } from "@/components/configuration/InformationBannerCard";
import { OrganizationLogoCard } from "@/components/configuration/OrganizationLogoCard";
import { PdfExportCard } from "@/components/configuration/PdfExportCard";
import { WorkdayLengthCard } from "@/components/configuration/WorkdayLengthCard";

// Each settings card sits in this column, which supplies the padding and the spacing
// between cards (like the other Configuration screens), so cards need no margin of their own.
export function ConfigurationGeneralPage() {
  const { t } = useTranslation(["common"]);

  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="sr-only">{t("General")}</h1>
      <OrganizationLogoCard />
      <InformationBannerCard />
      <PdfExportCard />
      <WorkdayLengthCard />
    </div>
  );
}
