import { describe, expect, it } from "vitest";

import { createPendingSaves } from "@/lib/pendingSaves";

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

// Lets every already-resolved promise run its callbacks.
const flush = () => new Promise((done) => setTimeout(done, 0));

describe("createPendingSaves", () => {
  it("waits for every pending save of the row, including one that fails", async () => {
    const saves = createPendingSaves();
    const first = deferred();
    const second = deferred();
    saves.track("row", first.promise);
    saves.track("row", second.promise);

    let settled = false;
    void saves.settled("row").then(() => (settled = true));
    first.resolve();
    await flush();
    expect(settled).toBe(false);

    second.reject(new Error("network"));
    await flush();
    expect(settled).toBe(true);
  });

  it("does not wait for another row", async () => {
    const saves = createPendingSaves();
    saves.track("other", deferred().promise);

    await expect(saves.settled("row")).resolves.toBeUndefined();
  });
});
