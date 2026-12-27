import { useCallback, useLayoutEffect, useRef } from "react";

// A function that keeps one identity for the component's whole life and runs whatever callback
// the latest render gave it. Lets a memoized child hold a handler that reads fresh state without
// redrawing each time that state changes. Only for event handlers: the callback is swapped in
// after the render, so calling it while rendering would run the previous one.
export function useStableCallback<Args extends unknown[], Result>(
  callback: (...args: Args) => Result,
): (...args: Args) => Result {
  const latest = useRef(callback);
  // A layout effect, so the swap is done before the browser can deliver the next event.
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
