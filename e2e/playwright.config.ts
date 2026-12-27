import { defineConfig, devices } from "@playwright/test";

const isCI = !!process.env.CI;
// Set by a test-authoring agent's server. Such tools work on the first project that no other
// project depends on, and write an empty file over tests/seed.spec.ts when that project does not
// contain it. The last project below must therefore not depend on the others for them. A normal
// run never sets this.
const isAuthoring = !!process.env.E2E_AUTHORING;

// Seed files (*.seed.spec.ts) prepare the data a test-authoring agent starts from. They are not
// tests, so a normal run leaves them out.
const seeds = isAuthoring ? [] : ["**/*.seed.spec.ts"];

// Pull requests run the tests tagged @smoke; a phone runs only the tests tagged @phone. These are
// set on each project because `--grep` on the command line does not filter a project that another
// one depends on.
const isSmoke = !!process.env.E2E_SMOKE;
const smoke = isSmoke ? /@smoke/ : /.*/;
const phone = isSmoke ? /(?=.*@phone)(?=.*@smoke)/ : /@phone/;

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
    // To watch a test at a human pace, uncomment the line below and set E2E_SLOWMO to the
    // milliseconds to pause after each browser action. It slows headless runs too.
    // launchOptions: { slowMo: Number(process.env.E2E_SLOWMO ?? 0) },
  },
  projects: [
    { name: "setup", testMatch: /.*\.setup\.ts/ },
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: ["global/**", ...seeds],
      grep: smoke,
      dependencies: ["setup"],
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 7"] },
      testIgnore: ["global/**", ...seeds],
      grep: phone,
      dependencies: ["setup"],
    },
    {
      // Tests that change something shared by the whole instance, such as its settings. They
      // run after the others and one at a time.
      name: "global",
      testMatch: "global/**/*.spec.ts",
      testIgnore: seeds,
      grep: smoke,
      use: { ...devices["Desktop Chrome"] },
      workers: 1,
      dependencies: isAuthoring ? ["setup"] : ["desktop-chromium", "mobile-chromium"],
    },
  ],
});
