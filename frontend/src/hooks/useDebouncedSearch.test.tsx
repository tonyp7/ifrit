// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { Activity, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useDebouncedSearch } from "@/hooks/useDebouncedSearch";

function SearchHarness({ onSearchChange }: { onSearchChange: () => void }) {
  const { searchInput, setSearchInput, search } = useDebouncedSearch(onSearchChange);
  return (
    <div>
      <input
        aria-label="Search"
        value={searchInput}
        onChange={(e) => setSearchInput(e.target.value)}
      />
      <p data-testid="applied">{search}</p>
    </div>
  );
}

function ActivityHarness({ onSearchChange }: { onSearchChange: () => void }) {
  const [visible, setVisible] = useState(true);
  return (
    <div>
      <button type="button" onClick={() => setVisible((v) => !v)}>
        toggle
      </button>
      <Activity mode={visible ? "visible" : "hidden"}>
        <SearchHarness onSearchChange={onSearchChange} />
      </Activity>
    </div>
  );
}

describe("useDebouncedSearch", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
  });

  it("debounces input by 300ms and fires onSearchChange only when search changes", () => {
    const onSearchChange = vi.fn();
    render(<SearchHarness onSearchChange={onSearchChange} />);

    // Initial mount with matching empty input/search does not trigger onSearchChange.
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onSearchChange).not.toHaveBeenCalled();

    const input = screen.getByLabelText("Search");
    act(() => {
      // Simulate typing through React's controlled input.
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "ann");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    act(() => {
      vi.advanceTimersByTime(299);
    });
    expect(screen.getByTestId("applied").textContent).toBe("");
    expect(onSearchChange).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.getByTestId("applied").textContent).toBe("ann");
    expect(onSearchChange).toHaveBeenCalledTimes(1);
  });

  it("does not fire onSearchChange when Activity hides and reveals an unchanged search", () => {
    const onSearchChange = vi.fn();
    render(<ActivityHarness onSearchChange={onSearchChange} />);

    const input = screen.getByLabelText("Search");
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(input, "acme");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      vi.advanceTimersByTime(300);
    });
    expect(onSearchChange).toHaveBeenCalledTimes(1);

    const toggle = screen.getByRole("button", { name: "toggle" });
    act(() => {
      toggle.click();
    });
    act(() => {
      toggle.click();
    });
    act(() => {
      vi.advanceTimersByTime(500);
    });

    expect(screen.getByTestId("applied").textContent).toBe("acme");
    expect(onSearchChange).toHaveBeenCalledTimes(1);
  });
});
