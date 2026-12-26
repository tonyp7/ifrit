import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

test("seed: project references", async ({ page, newEngagement }) => {
  const { manager, project } = await newEngagement();
  await signIn(page.request, manager);
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
    project.name,
  );
});
