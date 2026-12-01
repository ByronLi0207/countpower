import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  workers: 1,
  reporter: "list",
  outputDir: "../test-results",
  projects: [
    { name: "chromium", testMatch: "calculator.spec.mjs" },
    {
      name: "phone", testMatch: "phone.spec.mjs",
      use: { ...devices["Pixel 7"], viewport: { ...devices["Pixel 7"].viewport, width: 390 } },
    },
    { name: "firefox", testMatch: "engine-smoke.spec.mjs", use: { browserName: "firefox" } },
    { name: "webkit", testMatch: "engine-smoke.spec.mjs", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "node scripts/serve.js 0",
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    wait: { stdout: /CountPower is available at http:\/\/127\.0\.0\.1:(?<countpower_test_port>\d+)\// },
  },
});
