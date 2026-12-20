// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect, useState } from "react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { afterEach, describe, expect, it } from "vitest";

// Proves the DOM test setup works with the installed Vitest, React and React Router: an effect
// runs, a click updates state, and a route param change re-renders. Server-rendered tests cannot
// see any of these.

afterEach(cleanup);

function Counter() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    document.title = "effect ran";
  }, []);
  return <button onClick={() => setCount((c) => c + 1)}>count {count}</button>;
}

function Id() {
  const { id } = useParams();
  return <p>id {id}</p>;
}

describe("DOM test environment", () => {
  it("runs effects and handles clicks", async () => {
    render(<Counter />);

    const button = screen.getByRole("button");
    expect(document.title).toBe("effect ran");
    expect(button.textContent).toBe("count 0");
    await userEvent.click(button);
    expect(button.textContent).toBe("count 1");
  });

  it("renders a route parameter", () => {
    render(
      <MemoryRouter initialEntries={["/things/7"]}>
        <Routes>
          <Route path="/things/:id" element={<Id />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText("id 7")).toBeTruthy();
  });
});
