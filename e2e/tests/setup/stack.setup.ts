import { SEED_ADMIN, signIn } from "../../fixtures/accounts";
import { expect, test as setup } from "../../fixtures";

// Fails the whole run early, with one clear message, when the stack is not usable.
setup("the stack is ready and the seeded administrator can sign in", async ({ request }) => {
  const ready = await request.get("/api/ready");
  expect(ready.status()).toBe(200);

  await signIn(request, SEED_ADMIN);
});
