// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ListSection } from "@/components/ListSection";

afterEach(cleanup);

function CounterList({ onEffectRun }: { onEffectRun?: () => void }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    onEffectRun?.();
  }, [onEffectRun]);

  return (
    <button type="button" onClick={() => setCount((n) => n + 1)}>
      count {count}
    </button>
  );
}

function renderApp({
  initialPath = "/a",
  onEffectRunA,
  onEffectRunB,
}: {
  initialPath?: string;
  onEffectRunA?: () => void;
  onEffectRunB?: () => void;
} = {}) {
  render(
    <MemoryRouter initialEntries={[initialPath]}>
      <nav>
        <Link to="/a">/a</Link>
        <Link to="/a/form">/a/form</Link>
        <Link to="/b">/b</Link>
        <Link to="/elsewhere">/elsewhere</Link>
      </nav>
      <Routes>
        <Route
          path="a"
          element={
            <ListSection section="a" list={<CounterList onEffectRun={onEffectRunA} />} />
          }
        >
          <Route path="form" element={<p>form a</p>} />
        </Route>
        <Route
          path="b"
          element={
            <ListSection section="b" list={<CounterList onEffectRun={onEffectRunB} />} />
          }
        >
          <Route path="form" element={<p>form b</p>} />
        </Route>
        <Route path="elsewhere" element={<p>elsewhere</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const go = (user: ReturnType<typeof userEvent.setup>, to: string) =>
  user.click(screen.getByRole("link", { name: to }));

describe("ListSection", () => {
  it("keeps list state while a child form route is open and re-runs effects on return", async () => {
    const onEffectRunA = vi.fn();
    const user = renderApp({ onEffectRunA });

    expect(onEffectRunA).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: "count 0" }));
    expect(screen.getByRole("button", { name: "count 1" })).toBeTruthy();

    await go(user, "/a/form");
    expect(screen.getByText("form a")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /count/ })).toBeNull();

    await go(user, "/a");
    expect(screen.getByRole("button", { name: "count 1" })).toBeTruthy();
    expect(onEffectRunA).toHaveBeenCalledTimes(2);
  });

  it("discards list state once the section is left", async () => {
    const user = renderApp();
    await user.click(screen.getByRole("button", { name: "count 0" }));

    await go(user, "/elsewhere");
    await go(user, "/a");
    expect(screen.getByRole("button", { name: "count 0" })).toBeTruthy();
  });

  it("does not carry list state across sibling sections with different keys", async () => {
    const user = renderApp();
    await user.click(screen.getByRole("button", { name: "count 0" }));

    await go(user, "/b");
    expect(screen.getByRole("button", { name: "count 0" })).toBeTruthy();

    await go(user, "/a");
    expect(screen.getByRole("button", { name: "count 0" })).toBeTruthy();
  });

  it("does not mount the list when opening a form route directly", async () => {
    const onEffectRunA = vi.fn();
    const user = renderApp({ initialPath: "/a/form", onEffectRunA });

    expect(screen.getByText("form a")).toBeTruthy();
    expect(onEffectRunA).not.toHaveBeenCalled();

    await go(user, "/a");
    expect(screen.getByRole("button", { name: "count 0" })).toBeTruthy();
    expect(onEffectRunA).toHaveBeenCalledTimes(1);
  });
});
