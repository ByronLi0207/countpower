import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const repoRoot = fileURLToPath(new URL("../", import.meta.url));
const channel = process.env.COUNTPOWER_BROWSER_CHANNEL;

export default defineConfig({
  testDir: ".",
  workers: 1,
  reporter: "list",
  outputDir: "../test-results",
  projects: [
    {
      name: "chromium",
      testMatch: channel ? ["calculator.spec.mjs", "engine-smoke.spec.mjs"] : "calculator.spec.mjs",
      use: { channel },
    },
    {
      name: "phone", testMatch: "phone.spec.mjs",
      use: { ...devices["Pixel 7"], channel, viewport: { ...devices["Pixel 7"].viewport, width: 390 } },
    },
    { name: "firefox", testMatch: "engine-smoke.spec.mjs", use: { browserName: "firefox" } },
    { name: "webkit", testMatch: "engine-smoke.spec.mjs", use: { browserName: "webkit" } },
  ],
  webServer: [
    {
      command: "node scripts/serve.js 0",
      cwd: repoRoot,
      wait: { stdout: /CountPower is available at http:\/\/127\.0\.0\.1:(?<countpower_test_port>\d+)\// },
    },
    {
      // A separate origin keeps site assets unavailable at root for the Pages smoke test.
      command: "node scripts/serve.js 0 countpower",
      cwd: repoRoot,
      wait: { stdout: /CountPower is available at http:\/\/127\.0\.0\.1:(?<countpower_project_test_port>\d+)\/countpower\// },
    },
  ],
});
