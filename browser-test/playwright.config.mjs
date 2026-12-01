import { fileURLToPath } from "node:url";
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  workers: 1,
  reporter: "list",
  outputDir: "../test-results",
  webServer: {
    command: "node scripts/serve.js 0",
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    wait: { stdout: /CountPower is available at http:\/\/127\.0\.0\.1:(?<countpower_test_port>\d+)\// },
  },
});
