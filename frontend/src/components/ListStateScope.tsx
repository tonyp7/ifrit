import { useState } from "react";
import { Outlet } from "react-router";

import { ListStateContext, type ListStateStore } from "@/providers/listStateContext";

/**
 * The parent route of a list and its create and edit screens. The list is unmounted while a
 * form is open, so its page, search and filters are held here, and dropped with this route
 * when the user leaves the section.
 *
 * `section` names the list. The sections sit at the same place in the element tree, so without
 * a key of its own React would carry one section's values over to the next.
 */
export function ListStateScope({ section }: { section: string }) {
  return <SectionStore key={section} />;
}

function SectionStore() {
  const [store] = useState<ListStateStore>(() => new Map());

  return (
    <ListStateContext.Provider value={store}>
      <Outlet />
    </ListStateContext.Provider>
  );
}
