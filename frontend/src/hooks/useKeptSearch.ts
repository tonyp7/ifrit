import { useEffect } from "react";

import { useKeptState } from "@/hooks/useKeptState";
import { useStableCallback } from "@/hooks/useStableCallback";

// A request per keystroke is wasted work.
const SEARCH_DEBOUNCE_MS = 300;

/**
 * A list's search box: `searchInput` is what is typed, `search` what the list asks the server
 * for, which follows after a pause. Both are kept like any `useKeptState` value.
 * `onSearchChange` runs when a new search applies, for what depends on it, such as the page.
 */
export function useKeptSearch(onSearchChange: () => void) {
  const [searchInput, setSearchInput] = useKeptState("searchInput", "");
  const [search, setSearch] = useKeptState("search", "");
  const searchChanged = useStableCallback(onSearchChange);

  useEffect(() => {
    // Nothing new was typed. Without this, coming back to a list with its search and page
    // restored would send it to page 1.
    if (searchInput === search) return;
    const handle = setTimeout(() => {
      setSearch(searchInput);
      searchChanged();
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [searchInput, search, setSearch, searchChanged]);

  return { searchInput, setSearchInput, search };
}
