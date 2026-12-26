import { expect, test } from "../../fixtures";

test.describe("Service health", () => {
  // No role is set, so the requests carry no session: monitoring tools have none.
  test(
    "Health and readiness answer without a session",
    { tag: ["@smoke"] },
    async ({ request }) => {
      // 1. Send GET /api/health
      const health = await request.get("/api/health");
      expect(health.status()).toBe(200);
      expect(await health.json()).toEqual({ status: "ok" });

      // 2. Send GET /api/ready
      const ready = await request.get("/api/ready");
      expect(ready.status()).toBe(200);
      expect(await ready.json()).toEqual({ status: "ready" });
    },
  );
});
