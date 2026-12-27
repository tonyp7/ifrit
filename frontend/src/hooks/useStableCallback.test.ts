// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useStableCallback } from "@/hooks/useStableCallback";

afterEach(cleanup);

describe("useStableCallback", () => {
  it("keeps one identity and calls the latest callback", () => {
    const first = vi.fn(() => "first");
    const second = vi.fn(() => "second");
    const { result, rerender } = renderHook((callback) => useStableCallback(callback), {
      initialProps: first,
    });
    const initial = result.current;

    rerender(second);

    expect(result.current).toBe(initial);
    expect(result.current()).toBe("second");
    expect(first).not.toHaveBeenCalled();
  });
});
