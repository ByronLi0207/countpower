import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { serializeDesignCsv } from "../site/design-csv.js";
import { analyzeDesign } from "../site/power.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const runCustomDesign = (...args) => spawnSync(process.execPath, ["examples/custom-design.js", ...args], {
  cwd: repo, encoding: "utf8",
});

test("the dependency-free CLI reproduces the versioned inspection CSV", () => {
  const output = execFileSync(process.execPath, ["examples/finite-lot.js", "--csv"], {
    cwd: repo,
  });
  assert.deepEqual(output, readFileSync(new URL("../docs/inspection-example.csv", import.meta.url)));
  const [header, ...rows] = output.toString("utf8").trimEnd().split("\r\n").map((line) => line.split(","));
  const selected = rows.find((row) => row[header.indexOf("selected_design")] === "true");
  const { version } = JSON.parse(read("../package.json"));

  assert.equal(rows.length, 120);
  assert.equal(selected[header.indexOf("sample_size")], "47");
  assert.equal(selected[header.indexOf("critical_count")], "8");
  assert.equal(selected[header.indexOf("engine_version")], version);
  assert.equal(selected[header.indexOf("csv_schema_version")], "1");
  assert.equal(selected[header.indexOf("attained_alpha_comparison")], "below");
});

test("the CSV records exact alpha equality and requires comparison metadata", () => {
  const settings = {
    model: "binomial", direction: "greater", nullValue: "0.25", alternativeValue: "0.75",
    alpha: "0.25", targetPower: "0.75", maxSampleSize: 1,
  };
  const design = analyzeDesign(settings, { includeAlphaComparison: true });
  const [header, row] = serializeDesignCsv(settings, design).trimEnd().split("\r\n")
    .map((line) => line.split(","));

  assert.equal(row[header.indexOf("attained_alpha_comparison")], "equal");
  assert.throws(() => serializeDesignCsv(settings, analyzeDesign(settings)), /exact attained-alpha comparison/);
});

test("the CSV canonicalizes validated integers and preserves decimal precision", () => {
  const settings = {
    model: "hypergeometric", direction: "less", populationSize: 60, nullValue: 18,
    alternativeValue: 8, alpha: "0.050", targetPower: "0.80", maxSampleSize: 2,
  };
  const padded = {
    ...settings, populationSize: "\r\n060\t", nullValue: "\t018\n", alternativeValue: "\n008\r\n",
    alpha: " \n0.050\n", targetPower: "\r0.80 ", maxSampleSize: " 002\r\n",
  };
  const options = { includeAlphaComparison: true };
  const csv = serializeDesignCsv(padded, analyzeDesign(padded, options));

  assert.equal(csv, serializeDesignCsv(settings, analyzeDesign(settings, options)));
  assert.match(csv.split("\r\n")[1], /^hypergeometric,less,60,18,8,0\.050,0\.80,2,/);
});

test("the CSV leaves the binomial population size empty", () => {
  const settings = {
    model: "binomial", direction: "greater", nullValue: "0.25", alternativeValue: "0.75",
    alpha: "0.25", targetPower: "0.75", maxSampleSize: 1,
  };
  const withPopulation = { ...settings, populationSize: "unrelated,\r\nvalue" };
  const options = { includeAlphaComparison: true };

  assert.equal(
    serializeDesignCsv(withPopulation, analyzeDesign(withPopulation, options)),
    serializeDesignCsv(settings, analyzeDesign(settings, options)),
  );
});

test("the custom CLI replays the saved lower-count example as versioned CSV", () => {
  const { status, stdout, stderr } = runCustomDesign("examples/custom-design.json");
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");

  const settings = JSON.parse(read("../examples/custom-design.json"));
  assert.equal(stdout, serializeDesignCsv(settings, analyzeDesign(settings, { includeAlphaComparison: true })));

  const [header, ...rows] = stdout.trimEnd().split("\r\n").map((line) => line.split(","));
  const selected = rows.find((row) => row[header.indexOf("selected_design")] === "true");
  assert.equal(rows.length, 45);
  assert.equal(selected[header.indexOf("sample_size")], "25");
  assert.equal(selected[header.indexOf("critical_count")], "4");
  assert.equal(selected[header.indexOf("comparison")], "<=");
  assert.equal(selected[header.indexOf("first_meeting")], "true");
});

test("the custom CLI replays the saved binomial response example", () => {
  const { status, stdout, stderr } = runCustomDesign("examples/custom-binomial.json");
  assert.equal(status, 0, stderr);
  const [header, ...rows] = stdout.trimEnd().split("\r\n").map((line) => line.split(","));
  const selected = rows.find((row) => row[header.indexOf("selected_design")] === "true");

  assert.equal(rows.length, 120);
  assert.equal(selected[header.indexOf("population_size")], "");
  assert.equal(selected[header.indexOf("sample_size")], "35");
  assert.equal(selected[header.indexOf("critical_count")], "12");
  assert.equal(selected[header.indexOf("comparison")], ">=");
  assert.equal(selected[header.indexOf("first_meeting")], "true");
});

test("the custom CLI replays a file with a UTF-8 byte-order mark", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "bom-design.json");
  writeFileSync(settingsFile, "\uFEFF" + read("../examples/custom-design.json"), "utf8");

  const { status, stdout, stderr } = runCustomDesign(settingsFile);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");
  assert.equal(stdout, runCustomDesign("examples/custom-design.json").stdout);
});

test("the custom CLI requires exactly one settings file", () => {
  for (const args of [[], ["first.json", "second.json"]]) {
    const { status, stdout, stderr } = runCustomDesign(...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, /Usage: node examples\/custom-design\.js <settings\.json>/);
  }
});

test("the custom CLI does not include filenames or source excerpts in JSON syntax errors", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "malformed-input.json");
  writeFileSync(settingsFile, "synthetic design excerpt", "utf8");

  const { status, stdout, stderr } = runCustomDesign(settingsFile);
  assert.equal(status, 1);
  assert.equal(stdout, "");
  assert.equal(stderr, "Invalid JSON in the settings file.\n");
});

test("the custom CLI identifies file-read failures without exposing file paths", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const pathErrors = [
    [join(temp, "missing-design.json"), "Settings file not found (ENOENT). Check the path."],
    [temp, "The settings path points to a directory (EISDIR). Supply a JSON file."],
  ];
  if (process.platform !== "win32" && process.getuid() !== 0) {
    const deniedPath = join(temp, "unreadable-design.json");
    writeFileSync(deniedPath, "synthetic design excerpt", "utf8");
    chmodSync(deniedPath, 0o000);
    pathErrors.push([deniedPath, "Permission denied while reading the settings file (EACCES)."]);
  }
  for (const [path, message] of pathErrors) {
    const { status, stdout, stderr } = runCustomDesign(path);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.equal(stderr, message + "\n");
  }
});

test("the custom CLI reports JSON and validation errors on stderr", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "invalid.json");
  const settings = JSON.parse(read("../examples/custom-design.json"));
  const { populationSize, ...withoutPopulation } = settings;

  for (const [contents, message] of [
    ["{", /Invalid JSON/],
    ["null", /JSON object/],
    ["[]", /JSON object/],
    ["42", /JSON object/],
    ["{}", /missing.*model/i],
    [JSON.stringify(settings).replace('"alpha":"0.05"', '"alpha":"0.05","\\u0061lpha":0.10'), /duplicate.*alpha/i],
    [JSON.stringify(settings).replace('"alpha":"0.05"', '"alpha":0.050000000000000001'), /alpha|decimal|precision/i],
    [JSON.stringify({ ...settings, alhpa: "0.05" }), /unknown.*alhpa/i],
    [JSON.stringify(withoutPopulation), /missing.*populationSize/i],
    [JSON.stringify({ ...settings, model: "binomial" }), /unknown.*populationSize/i],
    [JSON.stringify({ ...settings, maxSampleSize: 61 }), /Maximum sample size must be an integer from 1 to 60/],
  ]) {
    writeFileSync(settingsFile, contents);
    const { status, stdout, stderr } = runCustomDesign(settingsFile);
    assert.equal(status, 1);
    assert.equal(stdout, "");
    assert.match(stderr, message);
  }
});
