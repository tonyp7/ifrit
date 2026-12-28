// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

import { ListStateScope } from "@/components/ListStateScope";
import { useKeptState } from "@/hooks/useKeptState";

afterEach(cleanup);

function Counter() {
  const [count, setCount] = useKeptState("count", 0);
  return <button onClick={() => setCount((n) => n + 1)}>count {count}</button>;
}

const LINKS = ["/a", "/a/form", "/b", "/elsewhere"];

function renderApp() {
  render(
    <MemoryRouter initialEntries={["/a"]}>
      {LINKS.map((to) => (
        <Link key={to} to={to}>
          {to}
        </Link>
      ))}
      <Routes>
        {["a", "b"].map((section) => (
          <Route key={section} path={section} element={<ListStateScope key={section} />}>
            <Route index element={<Counter />} />
            <Route path="form" element={<p>form</p>} />
          </Route>
        ))}
        <Route path="elsewhere" element={<p>elsewhere</p>} />
      </Routes>
    </MemoryRouter>,
  );
  return userEvent.setup();
}

const go = (user: ReturnType<typeof userEvent.setup>, to: string) =>
  user.click(screen.getByRole("link", { name: to }));

describe("useKeptState", () => {
  it("keeps a value while a sibling screen of the same scope is shown", async () => {
    const user = renderApp();
    await user.click(screen.getByRole("button", { name: "count 0" }));
    await go(user, "/a/form");
    await go(user, "/a");
    expect(screen.getByRole("button").textContent).toBe("count 1");
  });

  it("drops the value once the scope is left", async () => {
    const user = renderApp();
    await user.click(screen.getByRole("button", { name: "count 0" }));
    await go(user, "/elsewhere");
    await go(user, "/a");
    expect(screen.getByRole("button").textContent).toBe("count 0");
  });

  it("does not share values between scopes with different keys", async () => {
    const user = renderApp();
    await user.click(screen.getByRole("button", { name: "count 0" }));
    await go(user, "/b");
    expect(screen.getByRole("button").textContent).toBe("count 0");
    await go(user, "/a");
    expect(screen.getByRole("button").textContent).toBe("count 0");
  });

  it("behaves as plain state with no scope", async () => {
    render(<Counter />);
    await userEvent.setup().click(screen.getByRole("button", { name: "count 0" }));
    expect(screen.getByRole("button").textContent).toBe("count 1");
  });
});
