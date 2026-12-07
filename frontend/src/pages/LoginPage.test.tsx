import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import { describe, expect, it, vi } from "vitest";

import { LoginPage } from "@/pages/LoginPage";

vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ login: vi.fn() }) }));
vi.mock("@/hooks/useInformationBanner", () => ({ useInformationBanner: () => null }));

describe("LoginPage", () => {
  it("takes the email in a text field, which leaves a Unicode domain as typed", () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    const field = html.match(/<input[^>]*id="email"[^>]*>/)?.[0] ?? "";
    expect(field).toContain('type="text"');
    expect(field).toContain('inputMode="email"');
    expect(field).toContain('autoComplete="email"');
    expect(field).toContain('autoCapitalize="none"');
  });
});
