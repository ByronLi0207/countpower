import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const exampleSettings = { alpha: "0.05", targetPower: "0.80", maxSampleSize: 120 };
const finiteExample = {
  ...exampleSettings, model: "hypergeometric", direction: "greater",
  populationSize: 120, nullValue: "12", alternativeValue: "24",
};
const binomialExample = {
  ...exampleSettings, model: "binomial", direction: "greater",
  nullValue: "0.20", alternativeValue: "0.40",
};

async function downloadFile(page, button, filename) {
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: button }).click();
  const download = await downloadEvent;
  expect(download.suggestedFilename()).toBe(filename);
  return readFile(await download.path(), "utf8");
}

function saveDesign(page) {
  return downloadFile(page, "Save design JSON", "countpower-design.json");
}

async function downloadSelectedDesign(page) {
  const csv = await downloadFile(page, "Download design CSV", "countpower-design.csv");
  const [header, ...rows] = csv.trimEnd().split(/\r?\n/).map((line) => line.split(","));
  expect(rows).toHaveLength(1);
  return Object.fromEntries(header.map((column, index) => [column, rows[0][index]]));
}

async function openDesign(page, contents) {
  const fileEvent = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Open design JSON" }).click();
  const chooser = await fileEvent;
  await chooser.setFiles({ name: "countpower-design.json", mimeType: "application/json", buffer: Buffer.from(contents) });
}

test.beforeEach(async ({ page }) => {
  await page.goto(`http://127.0.0.1:${process.env.COUNTPOWER_TEST_PORT}/`);
  await expect(page.locator("#result-content")).toBeVisible();
});

test("links to the one-lot acceptance guide", async ({ page }) => {
  await expect(page.getByRole("link", { name: "acceptance sampling command" })).toHaveAttribute(
    "href", "https://github.com/ByronLi0207/countpower/blob/main/docs/method.md#set-a-rule-for-one-lot",
  );
});

test("shows the finite-lot example and offers separate design and results downloads", async ({ page }) => {
  await expect(page.getByRole("radio", { name: "Finite population" })).toBeChecked();
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await expect(page.locator("#achieved-power")).toHaveText(/^81\.20?%$/);
  await expect(page.locator("#attained-alpha")).toHaveText("4.19%");
  await expect(page.locator("#reject-rule")).toContainText("X ≥ 8");
  await expect(page.locator("#reject-rule")).toContainText("marked items in the sample");
  await expect(page.locator("#result-null")).toHaveText("H₀: K ≤ 12");
  await expect(page.locator("#result-alternative")).toHaveText("K = 24");
  await expect(page.locator("#hypothesis-note")).toContainText("whole lot (N = 120)");
  for (const id of ["null-count", "alternative-count"]) {
    await expect(page.locator("#" + id)).toHaveAccessibleDescription(/whole-lot counts of marked items/);
  }
  await expect(page.getByRole("img", { name: "Power by sample size (rounded)" })).toBeVisible();
  const chartLabel = page.locator(".chart-marker-label");
  await expect(chartLabel).toHaveText("n = 47 · Target met");
  const labelBottom = await chartLabel.evaluate((label) => label.getBoundingClientRect().bottom);
  const curveTop = await page.locator(".chart-power").evaluate((curve) => curve.getBoundingClientRect().top);
  expect(labelBottom).toBeLessThan(curveTop);
  await expect(page.locator("#audit-body tr")).toHaveCount(120);
  await expect(page.locator("#audit-body tr.first-meeting").getByRole("rowheader")).toHaveAccessibleName("47, selected design");
  await expect(page.locator("#fixed-sample-note")).toContainText("before observing outcomes");
  await expect(page.locator("#audit-overflow-note")).toBeHidden();
  await expect(page.locator("#audit-table-frame")).not.toHaveAttribute("aria-describedby", /audit-overflow-note/);

  expect(await downloadSelectedDesign(page)).toMatchObject({ sample_size: "47", meets_target: "true" });

  const results = await downloadFile(page, "Download results CSV", "countpower-results.csv");
  expect(results.trimEnd().split(/\r?\n/)).toHaveLength(121);
});

test("explains a blocked calculator module and clears the message on reload", async ({ page }) => {
  const settingsModule = "**/design-settings.js";
  await page.route(settingsModule, (route) => route.abort());
  await page.reload();
  const startup = page.locator("#startup-status");
  await expect(startup).toBeVisible();
  await expect(startup).toContainText("The calculator could not start");
  await expect(page.getByRole("button", { name: "Calculate design" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Open design JSON" })).toBeDisabled();

  await page.unroute(settingsModule);
  await page.reload();
  await expect(startup).toBeHidden();
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
});

test("shows a startup message when initialization fails", async ({ page }) => {
  await page.addInitScript(() => { window.ResizeObserver = undefined; });
  await page.reload();
  const startup = page.locator("#startup-status");
  await expect(startup).toBeVisible();
  await expect(startup).toContainText("The calculator could not start");
  await expect(page.locator("#result-content")).toBeHidden();
});

test("explains when the initial calculation worker cannot start", async ({ page }) => {
  await page.addInitScript(() => { window.Worker = undefined; });
  await page.reload();
  const placeholder = page.locator("#result-placeholder");
  await expect(placeholder).toBeVisible();
  await expect(placeholder).toContainText("could not start its calculation worker");
  await expect(page.getByRole("button", { name: "Calculate design" })).toBeEnabled();
});

test("keeps the same count meaning after editing the finite-lot example", async ({ page }) => {
  const rule = page.locator("#reject-rule");
  await page.locator("#null-count").fill("10");
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(page.locator("#result-null")).toHaveText("H₀: K ≤ 10");
  await expect(rule).toContainText("marked items in the sample");
  await expect(page.locator("#hypothesis-note")).toContainText("marked items in the whole lot (N = 120)");

  const contents = await saveDesign(page);
  await page.getByRole("radio", { name: "Binomial" }).check();
  await openDesign(page, contents);
  await expect(page.getByRole("radio", { name: "Finite population" })).toBeChecked();
  await expect(page.locator("#null-count")).toHaveValue("10");
  await expect(rule).toContainText("marked items in the sample");
});

test("accepts grouped whole counts and explains malformed population sizes", async ({ page }) => {
  const population = page.getByLabel("Population size");
  const limit = page.getByRole("button", { name: "Use limit" });
  const calculate = page.getByRole("button", { name: "Calculate design" });
  const error = page.locator("#form-error");

  await population.fill("20,00");
  await expect(limit).toBeDisabled();
  await calculate.click();
  await expect(error).toContainText("enter a whole number from 1 to 1,000,000, such as 2,000");
  await expect(population).toBeFocused();

  await population.fill("2,000");
  await expect(limit).toBeEnabled();
  await expect(page.getByLabel("Maximum sample size")).toHaveAccessibleDescription(/current limit is 500 draws/i);
  await page.locator("#null-count").fill("1,000");
  await page.locator("#alternative-count").fill("1,200");
  await calculate.click();
  await expect(page.locator("#result-null")).toHaveText("H₀: K ≤ 1,000");
  await expect(page.locator("#result-alternative")).toHaveText("K = 1,200");
  await expect(error).toBeHidden();
  expect(JSON.parse(await saveDesign(page))).toMatchObject({
    populationSize: 2000, nullValue: 1000, alternativeValue: 1200,
  });
});

test("keeps exact decimals when saving and opening a design", async ({ page }) => {
  const settings = {
    ...binomialExample, direction: "less", nullValue: "0.670012345678", alternativeValue: "0.4100",
    alpha: "0.0300", targetPower: "0.7500", maxSampleSize: 50,
  };
  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.getByRole("radio", { name: "Lower count" }).check();
  await page.locator("#null-probability").fill(settings.nullValue);
  await page.locator("#alternative-probability").fill(settings.alternativeValue);
  await page.getByLabel("Significance level").fill(settings.alpha);
  await page.getByLabel("Target power").fill(settings.targetPower);
  await page.getByLabel("Maximum sample size").fill(String(settings.maxSampleSize));
  await page.getByRole("button", { name: "Calculate design" }).click();

  const contents = await saveDesign(page);
  expect(JSON.parse(contents)).toEqual({ schemaVersion: 1, ...settings });

  await page.getByRole("radio", { name: "Finite population" }).check();
  await openDesign(page, contents);
  await expect(page.getByRole("radio", { name: "Binomial" })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Lower count" })).toBeChecked();
  await expect(page.locator("#null-probability")).toHaveValue(settings.nullValue);
  await expect(page.locator("#alternative-probability")).toHaveValue(settings.alternativeValue);
  await expect(page.getByLabel("Significance level")).toHaveValue(settings.alpha);
  await expect(page.getByLabel("Target power")).toHaveValue(settings.targetPower);
  await expect(page.getByLabel("Maximum sample size")).toHaveValue("50");
  expect(await saveDesign(page)).toBe(contents);
});

test("keeps a matching result when a design file has invalid settings", async ({ page }) => {
  const settings = { ...finiteExample, nullValue: 12, alternativeValue: 24 };
  for (const [contents, error] of [
    ["{", /invalid json|valid json/i],
    ["\ufeff\ufeff" + JSON.stringify(settings), /invalid json/i],
    [JSON.stringify({ ...settings, unexpected: true }), /unknown.*unexpected/i],
    [JSON.stringify({ ...settings, maxSampleSize: 121 }), /maximum sample size/i],
  ]) {
    await openDesign(page, contents);
    await expect(page.getByRole("alert")).toContainText(error);
    await expect(page.locator("#minimum-sample-size")).toHaveText("47");
    await expect(page.getByLabel("Maximum sample size")).toHaveValue("120");
    await expect(page.getByRole("button", { name: "Save design JSON" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Download design CSV" })).toBeEnabled();
  }
  await openDesign(page, "\ufeff" + JSON.stringify({ ...settings, maxSampleSize: 60 }));
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);
});

test("rejects a design over 16 KiB before reading it", async ({ page }) => {
  await page.evaluate(() => {
    const readFile = File.prototype.arrayBuffer;
    window.designFileReads = 0;
    File.prototype.arrayBuffer = function () {
      window.designFileReads += 1;
      return readFile.call(this);
    };
  });
  const fileAtLimit = JSON.stringify({ ...finiteExample, maxSampleSize: 60 }).padEnd(16_384, " ");
  await openDesign(page, fileAtLimit + " ");
  await expect(page.getByRole("alert")).toContainText("16 KiB or smaller");
  await expect(page.locator("#minimum-sample-size")).toHaveText("47");
  await expect(page.getByLabel("Maximum sample size")).toHaveValue("120");
  await expect(page.getByRole("button", { name: "Save design JSON" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Download design CSV" })).toBeEnabled();
  expect(await page.evaluate(() => window.designFileReads)).toBe(0);

  await openDesign(page, fileAtLimit);
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);
});

test("keeps later edits when a previously selected design finishes reading", async ({ page }) => {
  await page.evaluate(() => {
    const readFile = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      const contents = await readFile.call(this);
      return new Promise((resolve) => { window.finishDesignRead = () => resolve(contents); });
    };
  });
  await openDesign(page, JSON.stringify(binomialExample));
  await page.waitForFunction(() => typeof window.finishDesignRead === "function");
  const save = page.getByRole("button", { name: "Save design JSON" });
  await expect(save).toBeDisabled();
  await page.getByLabel("Maximum sample size").fill("60");
  await page.evaluate(async () => {
    window.finishDesignRead();
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
  await expect(page.getByRole("radio", { name: "Finite population" })).toBeChecked();
  await expect(page.getByLabel("Maximum sample size")).toHaveValue("60");
  await expect(save).toBeDisabled();
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(save).toBeEnabled();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);
});

test("clamps an untouched sample maximum and shows each model's current limit", async ({ page }) => {
  const population = page.locator("#population-size");
  const maximum = page.getByLabel("Maximum sample size");
  const useLimit = page.getByRole("button", { name: "Use limit" });
  const limitDescription = /current limit is /i;

  await expect(maximum).toHaveAccessibleDescription(/current limit is 120 draws/i);
  await expect(population).toHaveAccessibleDescription(/1,000,000/);
  await expect(page.getByLabel("Significance level")).toHaveAccessibleDescription(/12 decimal places/i);
  await expect(page.getByLabel("Target power")).toHaveAccessibleDescription(/12 decimal places/i);
  await population.fill("000000000000000000000000000000000000000000060");
  await expect(maximum).toHaveValue("60");
  await expect(maximum).toHaveAccessibleDescription(/current limit is 60 draws/i);
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);

  await population.fill("1e3");
  await expect(maximum).not.toHaveAccessibleDescription(limitDescription);
  await expect(useLimit).toBeDisabled();
  await population.fill("1000001");
  await expect(maximum).not.toHaveAccessibleDescription(limitDescription);
  await expect(useLimit).toBeDisabled();
  await population.fill("1000000");
  await expect(maximum).toHaveAccessibleDescription(/current limit is 500 draws/i);
  await expect(useLimit).toBeEnabled();

  await page.getByRole("radio", { name: "Binomial" }).check();
  await expect(maximum).toHaveAccessibleDescription(/current limit is 500 draws/i);
  await expect(page.locator("#null-probability")).toHaveAccessibleDescription(/12 decimal places/i);
  await expect(page.locator("#alternative-probability")).toHaveAccessibleDescription(/12 decimal places/i);
});

test("keeps an edited sample maximum until the user chooses the limit", async ({ page }) => {
  const population = page.locator("#population-size");
  const maximum = page.getByLabel("Maximum sample size");
  const calculate = page.getByRole("button", { name: "Calculate design" });

  await maximum.fill("91");
  await population.fill("60");
  await expect(maximum).toHaveValue("91");
  await expect(maximum).toHaveAccessibleDescription(/current limit is 60 draws/i);
  await calculate.click();
  await expect(page.getByRole("alert")).toContainText("Maximum sample size must be an integer from 1 to 60.");
  await expect(maximum).toBeFocused();

  await page.getByRole("button", { name: "Use limit" }).click();
  await expect(maximum).toHaveValue("60");
  await expect(page.getByRole("alert")).toBeHidden();
  await calculate.click();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);

  await population.fill("50");
  await expect(maximum).toHaveValue("60");
  await expect(maximum).toHaveAccessibleDescription(/current limit is 50 draws/i);
});

test("runs the binomial preset and displays a lower-tail cutoff", async ({ page }) => {
  await page.getByRole("radio", { name: "Binomial" }).check();
  await expect(page.getByRole("button", { name: "Download design CSV" })).toBeDisabled();
  await page.getByRole("button", { name: "Load example" }).click();

  await expect(page.locator("#result-model")).toHaveText("Binomial");
  await expect(page.locator("#minimum-sample-size")).toHaveText("35");
  await expect(page.locator("#achieved-power")).toHaveText("80.48%");
  await expect(page.locator("#reject-rule")).toContainText("X ≥ 12");
  await expect(page.locator("#reject-rule")).toContainText("occurrences of the counted event in the sample");
  await expect(page.locator("#result-null")).toHaveText("H₀: p ≤ 20%");
  await expect(page.locator("#result-alternative")).toHaveText("p = 40%");
  await expect(page.locator("#hypothesis-note")).toContainText("common success probability");
  await expect(page.locator("#fixed-sample-note")).toContainText("can inflate the false-alert rate");

  await page.getByRole("radio", { name: "Lower count" }).check();
  await page.locator("#null-probability").fill("0.80");
  await page.locator("#alternative-probability").fill("0.60");
  await page.getByRole("button", { name: "Calculate design" }).click();

  await expect(page.locator("#minimum-sample-size")).toHaveText("35");
  await expect(page.locator("#reject-rule")).toContainText("X ≤ 23");
  await expect(page.locator("#result-null")).toHaveText("H₀: p ≥ 80%");
  await expect(page.locator("#result-alternative")).toHaveText("p = 60%");
  await expect(page.locator("#audit-body tr.first-meeting")).toContainText("X ≤ 23");
});

test("normalizes leading-zero integers when saving a lower-count lot design", async ({ page }) => {
  await page.getByRole("radio", { name: "Lower count" }).check();
  await page.locator("#population-size").fill("0070");
  await page.locator("#null-count").fill("000000000000000000000000000000000000000000021");
  await page.locator("#alternative-count").fill("008");
  await page.getByLabel("Maximum sample size").fill("070");
  await page.getByRole("button", { name: "Calculate design" }).click();

  await expect(page.locator("#result-null")).toHaveText("H₀: K ≥ 21");
  await expect(page.locator("#result-alternative")).toHaveText("K = 8");
  await expect(page.locator("#hypothesis-note")).toContainText("whole lot (N = 70)");
  await expect(page.locator("#reject-rule")).toContainText("X ≤");

  const settings = {
    ...finiteExample, direction: "less", populationSize: 70, nullValue: 21, alternativeValue: 8, maxSampleSize: 70,
  };
  expect(JSON.parse(await saveDesign(page))).toEqual({ schemaVersion: 1, ...settings });
});

test("jumps to a candidate by keyboard within the current audit range", async ({ page }) => {
  const size = page.getByLabel("Jump to sample size");
  const error = page.getByRole("alert");
  await expect(size).toHaveAccessibleDescription("Sample sizes 1 to 120.");
  for (const invalid of ["", "0", "48.5", "121"]) {
    await size.fill(invalid);
    await size.press("Enter");
    await expect(error).toHaveText("Enter a whole-number sample size from 1 to 120.");
    await expect(size).toBeFocused();
    await expect(size).toHaveAttribute("aria-invalid", "true");
  }

  await size.fill("48");
  await size.press("Enter");
  const candidate = page.locator("#audit-row-48");
  await expect(candidate).toBeFocused();
  await expect(candidate).toBeInViewport();
  await expect(candidate).toHaveCSS("outline-style", "solid");
  await expect(error).toBeHidden();
  await page.getByRole("button", { name: "View in table" }).press("Enter");
  const firstMeeting = page.locator("#audit-row-47");
  await expect(firstMeeting).toBeFocused();
  await expect(firstMeeting).toBeInViewport();

  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.getByLabel("Maximum sample size").fill("500");
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(size).toHaveAccessibleDescription("Sample sizes 1 to 500.");
  await size.fill("501");
  await size.press("Enter");
  await expect(error).toContainText("1 to 500");
  await size.fill("500");
  await size.press("Enter");
  await expect(page.locator("#audit-row-500")).toBeFocused();
});

test("disables downloads for edited or invalid inputs until recalculation", async ({ page }) => {
  const download = page.getByRole("button", { name: "Download design CSV" });
  const downloadResults = page.getByRole("button", { name: "Download results CSV" });
  const save = page.getByRole("button", { name: "Save design JSON" });
  const calculate = page.getByRole("button", { name: "Calculate design" });
  const maximum = page.getByLabel("Maximum sample size");
  const jump = page.getByRole("button", { name: "Jump", exact: true });
  const error = page.getByRole("alert");

  await expect(download).toBeEnabled();
  await expect(downloadResults).toBeEnabled();
  await expect(save).toBeEnabled();
  await maximum.fill("121");
  await expect(page.locator("#stale-note")).toBeVisible();
  await expect(page.locator("#audit-stale-note")).toBeVisible();
  await expect(page.locator("#result-status")).toContainText("Inputs changed");
  await expect(page.locator("#show-audit-row")).toBeHidden();
  await expect(download).toBeDisabled();
  await expect(downloadResults).toBeDisabled();
  await expect(save).toBeDisabled();
  await expect(jump).toBeDisabled();
  await calculate.click();

  await expect(error).toBeVisible();
  await expect(error).toContainText("Maximum sample size");
  await expect(maximum).toHaveAttribute("aria-invalid", "true");
  await expect(maximum).toBeFocused();
  await expect(download).toBeDisabled();
  await expect(downloadResults).toBeDisabled();
  await expect(save).toBeDisabled();

  await maximum.fill("60");
  await calculate.click();
  await expect(error).toBeHidden();
  await expect(maximum).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#stale-note")).toBeHidden();
  await expect(page.locator("#audit-stale-note")).toBeHidden();
  await expect(page.locator("#audit-body tr")).toHaveCount(60);
  await expect(download).toBeEnabled();
  await expect(downloadResults).toBeEnabled();
  await expect(save).toBeEnabled();
  await expect(jump).toBeEnabled();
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
  const chart = page.locator("#power-chart svg");
  await expect(chart.locator(".chart-marker-label")).toHaveText("n = 100 · Target not met");
  await expect(chart).toHaveAccessibleName("Power by sample size (rounded)");
  await expect(chart).toHaveAccessibleDescription(/Highest power occurs at sample size 100.*Target not met/);
  await expect(chart.locator(".chart-marker")).toHaveAttribute("data-sample-size", "100");
  expect(await chart.locator(".chart-marker").getAttribute("cy")).toBe(
    await chart.locator(".chart-target").getAttribute("y1"),
  );
  const selectedRow = page.locator("#audit-body tr.selected-design");
  await expect(selectedRow.getByRole("rowheader")).toContainText("100");
  await expect(selectedRow).toHaveAttribute("id", "audit-row-100");
  await page.locator("#show-audit-row").press("Enter");
  await expect(selectedRow).toBeFocused();
  await expect(selectedRow).toBeInViewport();
  expect(await downloadSelectedDesign(page)).toMatchObject({ sample_size: "100", meets_target: "false" });
});

test("keeps radio focus visible without parent-selector styles", async ({ page }) => {
  await page.evaluate(() => {
    // Simulate dropping the CSS rules that depend on :has() in an older browser.
    const [sheet] = document.styleSheets;
    for (let index = sheet.cssRules.length - 1; index >= 0; index -= 1) {
      if (sheet.cssRules[index].cssText.includes(".segments label:has(")) sheet.deleteRule(index);
    }
  });

  await page.getByRole("radio", { name: "Finite population" }).press("ArrowRight");
  const binomial = page.getByRole("radio", { name: "Binomial" });
  await expect(binomial).toBeFocused();
  await expect(binomial).toBeChecked();
  await expect(binomial).not.toHaveCSS("outline-style", "none");
});

for (const forcedColors of ["none", "active"]) {
  test(`shows native radio indicators and supports keyboard selection with forced colors ${forcedColors}`, async ({ page }) => {
    await page.emulateMedia({ forcedColors });

    const finite = page.getByRole("radio", { name: "Finite population" });
    const binomial = page.getByRole("radio", { name: "Binomial" });
    const higher = page.getByRole("radio", { name: "Higher count" });
    const lower = page.getByRole("radio", { name: "Lower count" });
    for (const radio of [finite, binomial, higher, lower]) {
      expect(await radio.evaluate((element) => {
        const { opacity, appearance } = getComputedStyle(element);
        return opacity === "1" && appearance !== "none" && element.getBoundingClientRect().width >= 12;
      })).toBe(true);
    }
    await expect(finite).toBeChecked();
    await expect(higher).toBeChecked();
    await finite.press("ArrowRight");
    await expect(binomial).toBeChecked();
    await expect(binomial).toBeFocused();
    await expect(finite).not.toBeChecked();
    await higher.press("ArrowRight");
    await expect(lower).toBeChecked();
    await expect(lower).toBeFocused();
    await expect(higher).not.toBeChecked();

    const selected = page.getByRole("rowheader", { name: "47, selected design" });
    await expect(selected.getByText("Selected", { exact: true })).toBeVisible();
    await expect(page.locator("#audit-body").getByText("Selected", { exact: true })).toHaveCount(1);
  });
}

for (const probe of [
  { name: "near zero", nullValue: "0.000001", alternativeValue: "0.000002",
    alpha: "0.000005", targetPower: "0.000003", attained: "0.0001%", power: "0.0002%", meets: "No" },
  { name: "near one", nullValue: "0.00004", alternativeValue: "0.999999",
    alpha: "0.00005", targetPower: "0.9999991", attained: "0.004%", power: "99.9999%", meets: "No" },
]) {
  test(`shows interior attained alpha and power ${probe.name} without rounding to endpoints`, async ({ page }) => {
    await page.getByRole("radio", { name: "Binomial" }).check();
    await page.locator("#null-probability").fill(probe.nullValue);
    await page.locator("#alternative-probability").fill(probe.alternativeValue);
    await page.getByLabel("Significance level").fill(probe.alpha);
    await page.getByLabel("Target power").fill(probe.targetPower);
    await page.getByLabel("Maximum sample size").fill("1");
    await page.getByRole("button", { name: "Calculate design" }).click();

    await expect(page.locator("#attained-alpha")).toHaveText(probe.attained);
    await expect(page.locator("#achieved-power")).toHaveText(probe.power);
    const audit = page.locator("#audit-row-1");
    await expect(audit.getByRole("cell")).toHaveText(["X ≥ 1", probe.attained, probe.power, probe.meets]);
  });
}

test("keeps values on the correct side of near-equal thresholds in the summary and audit", async ({ page }) => {
  const settings = {
    ...binomialExample, nullValue: "0.04999", alternativeValue: "0.79999",
    alpha: "0.049999", maxSampleSize: 1,
  };
  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.locator("#null-probability").fill(settings.nullValue);
  await page.locator("#alternative-probability").fill(settings.alternativeValue);
  await page.getByLabel("Significance level").fill(settings.alpha);
  await page.getByLabel("Maximum sample size").fill(String(settings.maxSampleSize));
  await page.getByRole("button", { name: "Calculate design" }).click();

  await expect(page.locator("#minimum-sample-size")).toHaveText("None");
  await expect(page.locator("#power-caption")).toContainText("target 80%");
  await expect(page.locator("#achieved-power")).toHaveText("79.999%");
  await expect(page.locator("#alpha-caption")).toHaveText("Nominal 4.9999%");
  await expect(page.locator("#attained-alpha")).toHaveText("4.999%");
  const auditRow = page.locator("#audit-row-1");
  for (const value of ["4.999%", "79.999%", "No"]) {
    await expect(auditRow.getByRole("cell", { name: value, exact: true })).toBeVisible();
  }

  await page.locator("#alternative-probability").fill("0.99995");
  await page.getByLabel("Target power").fill("0.99999");
  await page.getByRole("button", { name: "Calculate design" }).click();
  await expect(page.locator("#power-caption")).toContainText("target 99.999%");
  await expect(page.locator("#minimum-sample-size")).toHaveText("None");
  await expect(page.locator("#achieved-power")).toHaveText("99.995%");
});

test("keeps inputs editable while calculating and ignores a result for edited inputs", async ({ page }) => {
  await page.evaluate(() => {
    // Buffer a real worker response so the pending and stale checks do not depend on CPU speed.
    const BrowserWorker = window.Worker;
    window.Worker = class extends BrowserWorker {
      constructor(...args) {
        super(...args);
        this.addEventListener("message", (event) => {
          event.stopImmediatePropagation();
          window.heldCalculationRows = event.data.result?.rows.length;
          window.deliverHeldResult = () => {
            this.dispatchEvent(new MessageEvent("message", { data: event.data }));
          };
        }, { once: true });
      }
    };
    window.restoreBrowserWorker = () => { window.Worker = BrowserWorker; };
  });

  const max = page.getByLabel("Maximum sample size");
  const calculate = page.getByRole("button", { name: "Calculate design" });
  const download = page.getByRole("button", { name: "Download design CSV" });
  const pending = page.locator("#calculation-status");
  const status = page.locator("#result-status");
  const auditRows = page.locator("#audit-body tr");
  await page.getByRole("radio", { name: "Binomial" }).check();
  await page.locator("#null-probability").fill("0.123456789012");
  await page.locator("#alternative-probability").fill("0.234567890123");
  await max.fill("500");
  await calculate.click();
  await expect(pending).toBeVisible();
  await expect(pending).toContainText("Calculating design");
  await expect(download).toBeDisabled();
  await expect(page.locator("#show-audit-row")).toBeHidden();
  await page.waitForFunction(() => typeof window.deliverHeldResult === "function");
  expect(await page.evaluate(() => window.heldCalculationRows)).toBe(500);
  await max.fill("30");
  await expect(max).toHaveValue("30");
  await expect(status).toContainText("Inputs changed");
  await expect(page.locator("#audit-stale-note")).toBeVisible();
  await page.evaluate(() => {
    window.deliverHeldResult();
    window.restoreBrowserWorker();
  });
  await expect(download).toBeDisabled();
  await expect(auditRows).toHaveCount(120);

  await calculate.click();
  await expect(auditRows).toHaveCount(30);
  await expect(pending).toBeHidden();
  await expect(page.locator("#audit-stale-note")).toBeHidden();
  await expect(download).toBeEnabled();
});

test("ignores duplicate pending settings and keeps the matching audit if a retry fails", async ({ page }) => {
  await page.evaluate(() => {
    window.retryAttempts = 0;
    window.Worker = class {
      constructor() {
        window.retryAttempts += 1;
        window.failRetry = () => this.onerror(new ErrorEvent("error"));
      }
      postMessage() {}
      terminate() {}
    };
  });

  const calculate = page.locator("#run-design");
  const save = page.getByRole("button", { name: "Save design JSON" });
  const jump = page.getByRole("button", { name: "Jump", exact: true });
  const resultStatus = page.locator("#result-status");
  const auditJump = page.getByRole("button", { name: "View in table" });
  await calculate.click();
  await expect(calculate).toHaveAccessibleName("Calculating design…");
  await expect(calculate).toBeDisabled();
  await expect(save).toBeDisabled();
  await expect(jump).toBeDisabled();
  await expect(resultStatus).toHaveText("Calculating design…");
  await page.locator("#design-form").dispatchEvent("submit", { cancelable: true });
  await page.getByRole("button", { name: "Load example" }).click();
  expect(await page.evaluate(() => window.retryAttempts)).toBe(1);

  await page.evaluate(() => window.failRetry());
  await expect(page.getByRole("alert")).toContainText("previous result still matches these inputs");
  await expect(calculate).toHaveText(/Calculate design/);
  await expect(calculate).toBeEnabled();
  await expect(save).toBeEnabled();
  await expect(jump).toBeEnabled();
  await expect(page.locator("#stale-note")).toBeHidden();
  await expect(page.locator("#audit-stale-note")).toBeHidden();
  await expect(page.getByRole("button", { name: "Download design CSV" })).toBeEnabled();
  await auditJump.click();
  await expect(page.locator("#audit-row-47")).toBeFocused();
});
