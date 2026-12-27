import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

test("seed: timesheet entry", async ({ page, newEngagement }) => {
  const { consultant } = await newEngagement();
  await signIn(page.request, consultant);
  await page.goto("/");
  await expect(page.getByRole("radio", { name: "Month" })).toBeVisible();
});
