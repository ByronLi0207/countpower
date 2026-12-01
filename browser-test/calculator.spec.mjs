import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { analyzeDesign } from "../site/power.js";

const exampleSettings = { alpha: "0.05", targetPower: "0.80", maxSampleSize: 120 };
const finiteExample = {
  ...exampleSettings, model: "hypergeometric", direction: "greater",
  populationSize: 120, nullValue: "12", alternativeValue: "24",
};
const binomialExample = {
  ...exampleSettings, model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
};

async function expectCsvMatchesDesign(page, settings) {
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download CSV" }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe("countpower-design.csv");
  const [header, ...records] = (await readFile(await download.path(), "utf8"))
    .trimEnd().split(/\r?\n/).map((line) => line.split(","));

  expect(header).toEqual([
    "model", "direction", "population_size", "null_value", "alternative_value", "nominal_alpha",
    "target_power", "max_sample_size", "sample_size", "critical_count", "comparison",
    "attained_alpha", "power", "meets_target", "first_meeting", "attained_alpha_rounded_endpoint",
    "power_rounded_endpoint",
  ]);
  const { rows, firstMeeting } = analyzeDesign(settings);
  const comparison = settings.direction === "greater" ? ">=" : "<=";
  expect(records).toEqual(rows.map((row) => [
    settings.model, settings.direction, settings.populationSize ?? "", settings.nullValue,
    settings.alternativeValue, settings.alpha, settings.targetPower, settings.maxSampleSize,
    row.sampleSize, row.criticalCount ?? "", row.criticalCount === null ? "" : comparison,
    row.achievedAlpha, row.power, row.meetsTarget, row.sampleSize === firstMeeting?.sampleSize,
    Boolean(row.achievedAlphaRoundedToEndpoint), Boolean(row.powerRoundedToEndpoint),
  ].map(String)));
}

test.beforeEach(async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  await expect(page.locator("#result-content")).toBeVisible();
});

test("shows the finite-population preset and exports the complete engine audit", async ({ page }) => {
  await expect(page.getByRole("radio", { name: "Finite population" })).toBeChecked();
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await expect(page.locator("#achieved-power")).toHaveText(/^81\.20?%$/);
  await expect(page.locator("#attained-alpha")).toHaveText("4.19%");
  await expect(page.locator("#reject-rule")).toContainText("X ≥ 8");
  await expect(page.getByRole("img", { name: "Exact power by sample size" })).toBeVisible();
  await expect(page.locator("#audit-body tr")).toHaveCount(120);
  await expect(page.locator("#audit-body tr.first-meeting").getByRole("rowheader")).toHaveText("47");

  await page.locator("#show-audit-row").press("Enter");
  const firstMeetingRow = page.locator("#audit-row-47");
  await expect(firstMeetingRow).toBeFocused();
  await expect(firstMeetingRow).toBeInViewport();

  await expectCsvMatchesDesign(page, finiteExample);
});

test("runs the binomial preset and exports a lower-tail cutoff", async ({ page }) => {
  await page.getByRole("radio", { name: "Binomial" }).check();
  await expect(page.getByRole("button", { name: "Download CSV" })).toBeDisabled();
  await page.getByRole("button", { name: "Load example" }).click();

  await expect(page.locator("#result-model")).toHaveText("Binomial");
  await expect(page.locator("#minimum-sample-size")).toHaveText("35");
  await expect(page.locator("#achieved-power")).toHaveText("80.48%");
  await expect(page.locator("#reject-rule")).toContainText("X ≥ 12");
  await expectCsvMatchesDesign(page, binomialExample);

  await page.getByRole("radio", { name: "Lower count" }).check();
  await page.locator("#null-probability").fill("0.80");
  await page.locator("#alternative-probability").fill("0.60");
  await page.getByRole("button", { name: "Calculate design" }).click();

  await expect(page.locator("#minimum-sample-size")).toHaveText("35");
  await expect(page.locator("#reject-rule")).toContainText("X ≤ 23");
  await expect(page.locator("#audit-body tr.first-meeting")).toContainText("X ≤ 23");
  await expectCsvMatchesDesign(page, {
    ...binomialExample, direction: "less", nullValue: "0.80", alternativeValue: "0.60",
  });
});

test("disables downloads for edited or invalid inputs until recalculation", async ({ page }) => {
  const download = page.getByRole("button", { name: "Download CSV" });
  const calculate = page.getByRole("button", { name: "Calculate design" });
  const maximum = page.getByLabel("Maximum sample size");
  const error = page.getByRole("alert");

  await expect(download).toBeEnabled();
  await maximum.fill("121");
  await expect(page.locator("#stale-note")).toBeVisible();
  await expect(page.locator("#show-audit-row")).toBeHidden();
  await expect(download).toBeDisabled();
  await calculate.click();

  await expect(error).toBeVisible();
  await expect(error).toContainText("Maximum sample size");
  await expect(maximum).toHaveAttribute("aria-invalid", "true");
  await expect(maximum).toBeFocused();
  await expect(download).toBeDisabled();

  await maximum.fill("60");
  await calculate.click();
  await expect(error).toBeHidden();
  await expect(maximum).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#stale-note")).toBeHidden();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);
  await expect(download).toBeEnabled();
});

test("selects the exact highest-power row for an unattained 100% target", async ({ page }) => {
  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.locator("#null-probability").fill("0");
  await page.locator("#alternative-probability").fill("0.5");
  await page.getByLabel("Target power").fill("1");
  await page.getByLabel("Maximum sample size").fill("100");
  await page.getByRole("button", { name: "Calculate design" }).click();

  await expect(page.locator("#minimum-sample-size")).toHaveText("None");
  await expect(page.locator("#power-label")).toHaveText("Highest power");
  await expect(page.locator("#power-caption")).toContainText("n = 100");
  await expect(page.locator("#achieved-power")).toHaveText("≈100%");
  await expect(page.locator("#audit-body tr").last()).toContainText("≈100%");
  await expect(page.locator("#audit-body tr.first-meeting")).toHaveCount(0);
  await expect(page.locator("#show-audit-row")).toBeHidden();
  await expectCsvMatchesDesign(page, {
    ...binomialExample, nullValue: "0", alternativeValue: "0.5", targetPower: "1", maxSampleSize: 100,
  });
});
