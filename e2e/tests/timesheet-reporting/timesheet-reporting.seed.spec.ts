import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

import { enterTime } from "../../fixtures/data";

test("seed: timesheet reporting", async ({ page, newEngagement, apiFor }) => {
  const { manager, consultant, project, line } = await newEngagement();
  await enterTime(await apiFor(consultant), line, 6);
  await signIn(page.request, manager);
  await page.goto("/reporting");
  await expect(page.getByRole("row").filter({ hasText: project.name })).toBeVisible();
});
