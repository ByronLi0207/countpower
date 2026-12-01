import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

test("starts the module worker, focuses the selected audit row, and downloads the audit", async ({ page }) => {
  const workerStarted = page.waitForEvent("worker", (worker) =>
    new URL(worker.url()).pathname === "/design-worker.js");
  await Promise.all([
    workerStarted,
    page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`),
  ]);

  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await expect(page.locator("#audit-body tr")).toHaveCount(120);
  await page.getByRole("button", { name: "View in audit" }).press("Enter");
  const selected = page.locator("#audit-row-47");
  await expect(selected).toBeFocused();
  await expect(selected).toBeInViewport();

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Download CSV" }).click(),
  ]);
  expect(download.suggestedFilename()).toBe("countpower-design.csv");
  const actual = await readFile(await download.path(), "utf8");
  const expected = await readFile(new URL("../docs/inspection-example.csv", import.meta.url), "utf8");
  expect(actual.replaceAll("\r\n", "\n")).toBe(expected.replaceAll("\r\n", "\n"));
});
