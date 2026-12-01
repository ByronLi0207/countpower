import { expect, test } from "@playwright/test";

test("fits the chart and scrolls the audit independently at phone width", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  const chart = page.getByRole("img", { name: "Exact power by sample size" });
  await expect(chart).toBeVisible();
  await page.locator("#power-chart").scrollIntoViewIfNeeded();
  await expect(chart).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize().width);

  await page.locator("#show-audit-row").press("Enter");
  const firstMeeting = page.locator("#audit-row-47");
  await expect(firstMeeting).toBeFocused();
  await expect(firstMeeting).toBeInViewport();

  const audit = page.locator("#audit-table-frame");
  expect(await audit.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  await audit.press("ArrowRight");
  await expect.poll(() => audit.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);
});
