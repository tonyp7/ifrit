import { Suspense } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router";

import { PageLoadErrorBoundary } from "@/components/PageLoadErrorBoundary";
import { PageLoading } from "@/components/PageLoading";
import { CONFIGURATION_TABS } from "@/config/configurationTabs";

// Shared frame for every /configuration screen. The tab bar is a list of real links, so each
// section is directly addressable and openable in a new browser tab, and the link of the
// section the address is in (nested screens included) is marked as the current page. Choosing
// one from a form screen simply navigates away, discarding the form like its Cancel button.
export function ConfigurationLayout() {
  const { t } = useTranslation(["common"]);
  const { pathname } = useLocation();

  return (
    <div>
      {/* Each screen below supplies its own padding, so only the top and sides here. */}
      <nav aria-label={t("Configuration")} className="px-4 pt-4">
        <ul className="bg-secondary text-muted-foreground inline-flex h-10 items-center justify-center rounded-md p-1">
          {CONFIGURATION_TABS.map((tab) => (
            <li key={tab.value}>
              <NavLink
                to={`/configuration/${tab.value}`}
                className="ring-offset-background focus-visible:ring-ring aria-[current=page]:bg-background aria-[current=page]:text-foreground inline-flex items-center justify-center rounded-sm px-3 py-1.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none aria-[current=page]:shadow-sm"
              >
                {t(tab.label)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
      {/* The tab bar stays while a tab's page downloads or fails to: without a boundary here
          the nearest one is the app-wide layout's, which would replace this whole area. */}
      <PageLoadErrorBoundary resetKey={pathname}>
        <Suspense fallback={<PageLoading />}>
          <Outlet />
        </Suspense>
      </PageLoadErrorBoundary>
    </div>
  );
}
