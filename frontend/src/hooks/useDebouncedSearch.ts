import { useEffect, useState } from "react";

import { useStableCallback } from "@/hooks/useStableCallback";

// A request per keystroke is wasted work.
const SEARCH_DEBOUNCE_MS = 300;

/**
 * A list's search box: `searchInput` is what is typed, `search` is what the list asks the
 * server for after a short pause. `onSearchChange` runs when a new search applies, for
 * dependent state such as returning to page 1.
 */
export function useDebouncedSearch(onSearchChange: () => void) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const searchChanged = useStableCallback(onSearchChange);

  useEffect(() => {
    // Nothing new was typed. Without this, re-running effects after returning to a hidden
    // list would apply the unchanged search and reset the page to 1.
    if (searchInput === search) return;
    const handle = setTimeout(() => {
      setSearch(searchInput);
      searchChanged();
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [searchInput, search, searchChanged]);

  return { searchInput, setSearchInput, search };
}
