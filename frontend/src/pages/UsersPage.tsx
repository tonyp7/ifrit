import { useTranslation } from "react-i18next";

import { UsersTable } from "@/components/users/UsersTable";

export function UsersPage() {
  const { t } = useTranslation(["common"]);

  return (
    <div className="p-4">
      <h1 className="sr-only">{t("Users")}</h1>
      <UsersTable />
    </div>
  );
}
