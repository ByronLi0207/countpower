import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as base } from "@playwright/test";

const test = base.extend({
  launchOptions: [async ({ browserName, launchOptions }, use) => {
    const env = launchOptions.env ?? process.env;
    if (process.platform !== "darwin" || browserName !== "firefox" || env.CFFIXED_USER_HOME) {
      await use(launchOptions);
      return;
    }

    // The bundled Firefox still uses shared macOS app data with a temporary profile.
    // https://github.com/microsoft/playwright/issues/42768
    const firefoxHome = await mkdtemp(join(tmpdir(), "countpower-firefox-"));
    try {
      // Core Foundation adds deletion-denying ACLs if it creates these folders.
      await mkdir(join(firefoxHome, "Library", "Application Support"), { recursive: true });
      await mkdir(join(firefoxHome, "Downloads"));
      await use({ ...launchOptions, env: { ...env, CFFIXED_USER_HOME: firefoxHome } });
    } finally {
      await rm(firefoxHome, { recursive: true, force: true });
    }
  }, { scope: "worker" }],
});

test("calculates and downloads a design at the Pages project path", async ({ page }) => {
  const siteUrl = new URL("/countpower/", `http://127.0.0.1:${process.env.COUNTPOWER_PROJECT_TEST_PORT}`);
  const workerUrl = new URL("design-worker.js", siteUrl).href;
  const rootScript = await page.request.get(new URL("/ui.js", siteUrl).href);
  expect(rootScript.status()).toBe(404);

  await Promise.all([
    page.waitForEvent("worker", (worker) => worker.url() === workerUrl),
    page.goto(siteUrl.href).then((response) => expect(response?.status()).toBe(200)),
  ]);

  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download design CSV" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("countpower-design.csv");
  expect(await download.failure()).toBeNull();
});
