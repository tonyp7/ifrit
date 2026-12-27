export interface ConfigurationTab {
  /** Path segment under /configuration, also the list key. */
  value: string;
  /** English source string, used as the common-namespace translation key. */
  label: string;
}

export const CONFIGURATION_TABS: ConfigurationTab[] = [
  { value: "general", label: "General" },
  { value: "companies", label: "Companies" },
  { value: "users", label: "Users" },
  { value: "invoices", label: "Invoices" },
];
