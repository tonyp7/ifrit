import { Check, ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { listCompanies } from "@/api/companies";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import type { CompanyListResponse } from "@/types/company";

const SEARCH_DEBOUNCE_MS = 300;

export interface PickedCompany {
  id: string;
  name: string;
}

interface CompanyPickerProps {
  /** Given to the trigger, so a `Label`'s `htmlFor` points at it. */
  id: string;
  /** The company shown in the closed field, or null to show the placeholder. */
  selected: PickedCompany | null;
  onSelect: (company: PickedCompany) => void;
  placeholder: string;
  vendorOnly?: boolean;
  disabled?: boolean;
  invalid?: boolean;
}

/**
 * A company field searched on the server, so every company can be reached however many there
 * are. Looks like the app's `Select` when closed. The closed field shows `selected` and never
 * looks the name up in the search results, which hold only the first page of matches.
 */
export function CompanyPicker({
  id,
  selected,
  onSelect,
  placeholder,
  vendorOnly,
  disabled,
  invalid,
}: CompanyPickerProps) {
  const { t } = useTranslation(["projects", "common"]);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Null until the first answer since opening, so that "none found" is not shown while loading.
  const [results, setResults] = useState<Pick<CompanyListResponse, "items" | "total"> | null>(
    null,
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const handle = setTimeout(
      () => {
        listCompanies({
          search: search || undefined,
          is_vendor: vendorOnly ? true : undefined,
        })
          .then((response) => {
            if (!cancelled) setResults(response);
          })
          .catch(() => {
            if (!cancelled) setResults({ items: [], total: 0 });
          });
      },
      search ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [open, search, vendorOnly]);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (!next) {
      setSearch("");
      setResults(null);
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid}
          disabled={disabled}
          className="border-input bg-background focus:ring-ring flex h-10 w-full items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm focus:ring-2 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className={cn("truncate text-left", !selected && "text-muted-foreground")}>
            {selected ? selected.name : placeholder}
          </span>
          <ChevronDown className="h-4 w-4 shrink-0 opacity-50" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        aria-label={placeholder}
        className="w-[var(--radix-popover-trigger-width)] min-w-64 p-0"
      >
        <Command shouldFilter={false} label={t("Search companies…")}>
          <CommandInput
            placeholder={t("Search companies…")}
            value={search}
            onValueChange={setSearch}
          />
          <CommandList>
            {results && <CommandEmpty>{t("No company found.")}</CommandEmpty>}
            <CommandGroup>
              {results?.items.map((company) => (
                <CommandItem
                  key={company.id}
                  value={company.id}
                  onSelect={() => {
                    onSelect({ id: company.id, name: company.legal_name });
                    handleOpenChange(false);
                  }}
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{company.legal_name}</span>
                    {company.trading_name && (
                      <span className="text-muted-foreground truncate text-xs">
                        {company.trading_name}
                      </span>
                    )}
                  </span>
                  <Check
                    className={cn(
                      "ml-auto h-4 w-4 shrink-0",
                      company.id === selected?.id ? "opacity-100" : "opacity-0",
                    )}
                    aria-hidden="true"
                  />
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
          {results && results.total > results.items.length && (
            <p className="text-muted-foreground border-t px-3 py-2 text-xs">
              {t("First {{count}} shown. Type to narrow the list.", {
                count: results.items.length,
              })}
            </p>
          )}
        </Command>
      </PopoverContent>
    </Popover>
  );
}
