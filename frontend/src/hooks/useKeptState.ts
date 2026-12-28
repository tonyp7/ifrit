import { useContext, useEffect, useState, type Dispatch, type SetStateAction } from "react";

import { ListStateContext } from "@/providers/listStateContext";

/**
 * `useState` whose value outlives the component for as long as the surrounding ListStateScope
 * does. `name` tells the values of one scope apart. Without a scope it is plain `useState`.
 */
export function useKeptState<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const store = useContext(ListStateContext);
  const [value, setValue] = useState<T>(() =>
    store?.has(name) ? (store.get(name) as T) : initial,
  );

  useEffect(() => {
    store?.set(name, value);
  }, [store, name, value]);

  return [value, setValue];
}
