import { Check, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { listUsers } from "@/api/users";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { User } from "@/types/user";

const SEARCH_DEBOUNCE_MS = 300;

interface Person {
  id: string;
  full_name: string;
}

interface PeoplePickerProps<T extends Person> {
  /** Only active accounts holding this role are offered. */
  role: "manager" | "consultant";
  selected: T[];
  onChange: (next: (T | User)[]) => void;
  /** The button that opens the list, and the name of the list itself. */
  buttonLabel: string;
  searchLabel: string;
  emptyLabel: string;
  /** How a chosen person reads on their chip; the plain name by default. */
  renderChip?: (person: T) => ReactNode;
  disabled?: boolean;
}

/**
 * Chooses several people: a list searched on the server that stays open for more than one
 * choice, and a removable chip for each person chosen. It saves nothing itself.
 */
export function PeoplePicker<T extends Person>({
  role,
  selected,
  onChange,
  buttonLabel,
  searchLabel,
  emptyLabel,
  renderChip,
  disabled,
}: PeoplePickerProps<T>) {
  const { t } = useTranslation(["projects", "common"]);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<User[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const handle = setTimeout(
      () => {
        listUsers({ role, search: search || undefined })
          .then((response) => {
            if (!cancelled) setResults(response.items);
          })
          .catch(() => {
            if (!cancelled) setResults([]);
          });
      },
      search ? SEARCH_DEBOUNCE_MS : 0,
    );
    return () => {
      cancelled = true;
      clearTimeout(handle);
    };
  }, [open, role, search]);

  const isSelected = (id: string) => selected.some((person) => person.id === id);

  function toggle(person: T | User) {
    onChange(
      isSelected(person.id)
        ? selected.filter((other) => other.id !== person.id)
        : [...selected, person],
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" className="w-fit" disabled={disabled}>
            {buttonLabel}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-72 p-0" align="start" aria-label={buttonLabel}>
          <Command shouldFilter={false} label={searchLabel}>
            <CommandInput placeholder={searchLabel} value={search} onValueChange={setSearch} />
            <CommandList>
              <CommandEmpty>{emptyLabel}</CommandEmpty>
              <CommandGroup>
                {results.map((person) => (
                  <CommandItem
                    key={person.id}
                    value={person.id}
                    aria-checked={isSelected(person.id)}
                    onSelect={() => toggle(person)}
                  >
                    <span className="flex h-4 w-4 items-center justify-center">
                      {isSelected(person.id) && (
                        <Check className="h-4 w-4" aria-hidden="true" />
                      )}
                    </span>
                    {person.full_name}
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selected.map((person) => (
            <Badge key={person.id} variant="secondary" className="gap-1 pr-1">
              {renderChip ? renderChip(person) : person.full_name}
              {!disabled && (
                <button
                  type="button"
                  onClick={() => toggle(person)}
                  className="hover:bg-background rounded-full p-0.5"
                >
                  <X className="h-3 w-3" aria-hidden="true" />
                  <span className="sr-only">
                    {t("Remove {{name}}", { name: person.full_name })}
                  </span>
                </button>
              )}
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
}
