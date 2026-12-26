import { defineConfig, devices } from "@playwright/test";

const isCI = !!process.env.CI;
// Set by a test-authoring agent's server. Such tools work on the first project that no other
// project depends on, and write an empty file over tests/seed.spec.ts when that project does not
// contain it. The last project below must therefore not depend on the others for them. A normal
// run never sets this.
const isAuthoring = !!process.env.E2E_AUTHORING;

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  forbidOnly: isCI,
  // A test that only passes on its retry still fails the run: the retry is there to record a
  // trace, not to hide the failure.
  retries: isCI ? 1 : 0,
  failOnFlakyTests: isCI,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    // The runner container sets this; from the host the stack is on port 8090.
    baseURL: process.env.E2E_BASE_URL || "http://localhost:8090",
    locale: "en-US",
    timezoneId: "UTC",
    trace: "on-first-retry",
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: "global/**",
      dependencies: ["setup"],
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
      testIgnore: "global/**",
      dependencies: ["setup"],
    },
    {
      // Tests that change something shared by the whole instance, such as its settings. They
      // run after the others and one at a time.
      name: "global",
      testMatch: "global/**/*.spec.ts",
      use: { ...devices["Desktop Chrome"] },
      workers: 1,
      dependencies: isAuthoring ? ["setup"] : ["desktop-chromium", "mobile-chromium"],
    },
  ],
});
