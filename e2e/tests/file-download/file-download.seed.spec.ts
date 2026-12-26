import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

import { uploadProjectFile } from "../../fixtures/data";

test("seed: file download", async ({ page, newEngagement, apiFor }) => {
  const { manager, project } = await newEngagement();
  const document = await uploadProjectFile(await apiFor(manager), project);
  await signIn(page.request, manager);
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByText(document.name)).toBeVisible();
});
