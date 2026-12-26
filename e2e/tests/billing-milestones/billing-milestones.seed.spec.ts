import { expect, test } from "../../fixtures";
import { signIn } from "../../fixtures/accounts";

test("seed: billing milestones", async ({ page, newEngagement }) => {
  const { manager, project } = await newEngagement({ type: "fixed_price" });
  await signIn(page.request, manager);
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByRole("textbox", { name: "Name", exact: true })).toHaveValue(
    project.name,
  );
});
