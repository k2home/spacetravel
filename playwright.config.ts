import { defineConfig } from "@playwright/test";
import { addresses } from "./e2e/environment.js";

/** Tests the built application in a real browser, see docs/testing.md. */
export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.spec.ts",
  outputDir: "e2e/results",
  // The tests share one world, and every login counts towards the limit.
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    baseURL: addresses.app,
    // The machines of GitHub already have Chrome, so there is nothing to download.
    ...(process.env.CI ? { channel: "chrome" } : {}),
    screenshot: "only-on-failure",
    trace: process.env.CI ? "off" : "retain-on-failure",
  },
  webServer: {
    command: "npx tsx e2e/server.ts",
    url: addresses.app + "/ready",
    reuseExistingServer: false,
    timeout: 60_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 5_000 },
  },
});
