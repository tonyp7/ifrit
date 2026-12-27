import { expect, test } from "../fixtures";

test.use({ role: "administrator" });

// The starting point for new tests: a signed-in user on the landing screen.
test(
  "a signed-in user lands on the timesheet",
  { tag: ["@smoke", "@phone"] },
  async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("link", { name: "Timesheet" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await expect(page.getByRole("radio", { name: "Month" })).toBeVisible();
  },
);
