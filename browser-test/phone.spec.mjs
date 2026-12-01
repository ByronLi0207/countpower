import { expect, test } from "@playwright/test";

test("fits the chart and scrolls the audit independently at phone width", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  const chart = page.getByRole("img", { name: "Power by sample size (rounded)" });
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

test("keeps captions for 12-decimal inputs inside their cards at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await page.getByLabel("Significance level").fill("0.054321098765");
  await page.getByLabel("Target power").fill("0.812345678901");
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(page.locator("#alpha-caption")).toHaveText("Nominal 5.4321098765%");
  await expect(page.locator("#sample-caption")).toHaveText("First to reach 81.2345678901%");
  await expect(page.locator("#power-caption")).toHaveText("Target 81.2345678901%");

  const clippedCaptions = await page.locator(".metric-subtext").evaluateAll((captions) => captions
    .filter((caption) => {
      const card = caption.closest(".metric").getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(caption);
      return Array.from(text.getClientRects()).some(({ left, right }) => left < card.left || right > card.right);
    })
    .map((caption) => caption.id));
  expect(clippedCaptions).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
