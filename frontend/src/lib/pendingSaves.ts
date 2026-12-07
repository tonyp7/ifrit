// Saves still on their way to the server, by grid row. A cell saves when it loses focus, so
// clicking a row's lock button right after typing sends the save and the lock together, and
// the server may handle the lock first and then refuse the hours just typed.
export function createPendingSaves() {
  const byRow = new Map<string, Set<Promise<unknown>>>();

  return {
    // Must be called as soon as the request is made, before anything is awaited, so that a
    // click dispatched right after the blur already sees it.
    track(row: string, save: Promise<unknown>) {
      const saves = byRow.get(row) ?? new Set<Promise<unknown>>();
      byRow.set(row, saves.add(save));
      const forget = () => saves.delete(save);
      void save.then(forget, forget);
    },
    // Resolves once the row's saves are answered, successfully or not.
    async settled(row: string): Promise<void> {
      await Promise.allSettled([...(byRow.get(row) ?? [])]);
    },
  };
}
