import { useState } from "react";
import { Outlet } from "react-router";

import { ListStateContext, type ListStateStore } from "@/providers/listStateContext";

/**
 * The parent route of a list and its create and edit screens. The list is unmounted while a
 * form is open, so its page, search and filters are held here, and dropped with this route
 * when the user leaves the section.
 *
 * Give each section's scope its own `key`: the sections sit at the same place in the element
 * tree, so React would otherwise carry one scope, and its values, over to the next.
 */
export function ListStateScope() {
  const [store] = useState<ListStateStore>(() => new Map());

  return (
    <ListStateContext.Provider value={store}>
      <Outlet />
    </ListStateContext.Provider>
  );
}
