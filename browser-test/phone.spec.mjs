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
  const verdict = page.locator("#audit-selected-verdict");
  await expect(verdict).toHaveText("n = 47 · Target met");
  await expect(verdict).toBeInViewport({ ratio: 1 });
  await expect(firstMeeting).toHaveAccessibleDescription("n = 47 · Target met");
  await expect(page.locator("#audit-overflow-note")).toBeInViewport({ ratio: 1 });

  const audit = page.locator("#audit-table-frame");
  await expect(audit).toHaveAccessibleName("Results by sample size");
  await expect(audit).toHaveAccessibleDescription(/Swipe or use the arrow keys to see all columns/);
  await expect(audit.getByRole("columnheader", { name: "Target met" })).toHaveCount(1);
  expect(await audit.evaluate((element) => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0);
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => audit.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  const horizontalOffset = await audit.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
    return element.scrollLeft;
  });
  const size = page.getByLabel("Jump to sample size");
  await size.fill("90");
  await size.press("Enter");
  const candidate = page.locator("#audit-row-90");
  await expect(candidate).toBeFocused();
  await expect(candidate).toBeInViewport();
  expect(await audit.evaluate((element) => element.scrollLeft)).toBe(horizontalOffset);
  expect(await page.evaluate(() => window.scrollX)).toBe(0);

  await page.setViewportSize({ width: 900, height: 800 });
  await expect(page.locator("#audit-overflow-note")).toBeHidden();
  await expect(audit).not.toHaveAttribute("aria-describedby", /audit-overflow-note/);
});

test("shows the exact unsuccessful verdict and preserves touch scrolling", async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.locator("#null-probability").fill("0");
  await page.locator("#alternative-probability").fill("0.5");
  await page.getByLabel("Target power").fill("1");
  await page.getByLabel("Maximum sample size").fill("100");
  await page.getByRole("button", { name: "Calculate design" }).tap();
  await expect(page.locator("#achieved-power")).toHaveText("≈100%");
  await page.getByRole("button", { name: "View in table" }).tap();

  await expect(page.locator("#audit-row-100")).toBeFocused();
  const verdict = page.locator("#audit-selected-verdict");
  await expect(verdict).toHaveText("n = 100 · Target not met");
  await expect(verdict).toBeInViewport({ ratio: 1 });

  const audit = page.locator("#audit-table-frame");
  const box = await audit.boundingBox();
  const touch = await page.context().newCDPSession(page);
  const y = box.y + box.height / 2;
  const startX = box.x + box.width - 35;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y }] });
  for (const displacement of [35, 70, 105, 140]) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove", touchPoints: [{ x: startX - displacement, y }],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await touch.detach();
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

test("fits and opens the design file controls at 320px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  const open = page.getByRole("button", { name: "Open design JSON" });
  const save = page.getByRole("button", { name: "Save design JSON" });
  await expect(save).toBeEnabled();
  const fileEvent = page.waitForEvent("filechooser");
  await open.tap();
  const chooser = await fileEvent;
  await chooser.setFiles({
    name: "small-lot.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      model: "hypergeometric", direction: "greater", populationSize: 20,
      nullValue: 2, alternativeValue: 8, alpha: "0.05", targetPower: "0.8", maxSampleSize: 20,
    })),
  });
  await expect(page.locator("#audit-body tr")).toHaveCount(20);
  await expect(save).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
