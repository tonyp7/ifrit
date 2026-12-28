import { createContext } from "react";

/** Where a list's view state is held while its forms are open, by name. */
export type ListStateStore = Map<string, unknown>;

// Null outside a ListStateScope, where kept state behaves as plain component state.
export const ListStateContext = createContext<ListStateStore | null>(null);
