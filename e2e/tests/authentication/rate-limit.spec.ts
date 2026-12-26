import { signIn } from "../../fixtures/accounts";
import { forwardedHeaders, randomClientAddress } from "../../fixtures/client";
import { expect, test } from "../../fixtures";

test(
  "the sign-in limit counts each client address separately",
  { tag: "@smoke" },
  async ({ playwright, baseURL, newAccount }) => {
    const account = await newAccount(["consultant"]);
    const clientAt = (address: string) =>
      playwright.request.newContext({ baseURL, extraHTTPHeaders: forwardedHeaders(address) });
    const noisy = await clientAt(randomClientAddress());
    const other = await clientAt(randomClientAddress());
    const wrong = { email: account.email, password: "not-the-password" };

    for (let attempt = 1; attempt <= 10; attempt++) {
      const response = await noisy.post("/api/auth/login", { data: wrong });
      expect(response.status(), `attempt ${attempt}`).toBe(401);
    }
    const refused = await noisy.post("/api/auth/login", { data: wrong });
    expect(refused.status()).toBe(429);
    expect(Number(refused.headers()["retry-after"])).toBeGreaterThan(0);

    await signIn(other, account);

    await noisy.dispose();
    await other.dispose();
  },
);
