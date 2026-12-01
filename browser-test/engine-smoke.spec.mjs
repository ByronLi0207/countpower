import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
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

async function downloadFile(page, button) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: button }).click(),
  ]);
  return download;
}

test("replays a saved design and its complete audit at a Pages project path", async ({ page }) => {
  const siteUrl = new URL("/countpower/", `http://127.0.0.1:${process.env.COUNTPOWER_PROJECT_TEST_PORT}`);
  const workerUrl = new URL("design-worker.js", siteUrl).href;
  const rootScript = await page.request.get(new URL("/ui.js", siteUrl).href);
  expect(rootScript.status()).toBe(404);

  await Promise.all([
    page.waitForEvent("worker", (worker) => worker.url() === workerUrl),
    page.goto(siteUrl.href).then((response) => expect(response?.status()).toBe(200)),
  ]);

  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await expect(page.locator("#audit-body tr")).toHaveCount(120);
  await page.getByRole("button", { name: "View in audit" }).press("Enter");
  const selected = page.locator("#audit-row-47");
  await expect(selected).toBeFocused();
  await expect(selected).toBeInViewport();

  const download = await downloadFile(page, "Download CSV");
  expect(download.suggestedFilename()).toBe("countpower-design.csv");
  const actual = await readFile(await download.path(), "utf8");
  const expected = await readFile(new URL("../docs/inspection-example.csv", import.meta.url), "utf8");
  expect(actual.replaceAll("\r\n", "\n")).toBe(expected.replaceAll("\r\n", "\n"));

  const savedDesign = await downloadFile(page, "Save design JSON");
  expect(savedDesign.suggestedFilename()).toBe("countpower-design.json");
  await page.getByRole("radio", { name: "Binomial" }).check();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Open design JSON" }).click(),
  ]);
  await chooser.setFiles({
    name: savedDesign.suggestedFilename(), mimeType: "application/json",
    buffer: await readFile(await savedDesign.path()),
  });
  await expect(page.getByRole("radio", { name: "Finite population" })).toBeChecked();
  await expect(page.locator("#reject-rule")).toContainText("observed success count");
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  const replayed = await downloadFile(page, "Download CSV");
  expect(await readFile(await replayed.path(), "utf8")).toBe(actual);
});
