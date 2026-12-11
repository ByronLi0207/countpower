import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { serializeDesignCsv, serializeSelectedDesignCsv } from "../site/design-csv.js";
import { analyzeDesign } from "../site/power.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const runCli = (...args) => spawnSync(process.execPath, ["bin/countpower.js", ...args], {
  cwd: repo, encoding: "utf8",
});
const replay = (path) => runCli("--input", path, "--csv");

test("the CLI writes one selected design row for a weekly handoff", () => {
  const args = ["binomial", "--p0", "0.18", "--p1", "0.30", "--power", "0.85", "--max", "160"];
  const { status, stdout, stderr } = runCli(...args, "--design-csv");
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");
  assert.equal(stdout, [
    "model,direction,population_size,null_value,alternative_value,nominal_alpha,target_power,max_sample_size,"
      + "sample_size,critical_count,comparison,attained_alpha,power,meets_target,attained_alpha_comparison",
    "binomial,greater,,0.18,0.30,0.05,0.85,160,90,23,>=,0.046387308853340074,0.8500460690297578,true,below",
    "",
  ].join("\r\n"));
});

test("the lot design CSV reports the booked permit review quota and its verdict", () => {
  const cases = [
    [["120", "12", "24", "49"], 1,
      "hypergeometric,greater,120,12,24,0.05,0.80,49,49,9,>=,0.01327956744184709,0.724724244213838,false,below"],
    [["156", "15", "31", "55"], 0,
      "hypergeometric,greater,156,15,31,0.05,0.80,55,55,9,>=,0.03636132692928916,0.8463318967877183,true,below"],
  ];
  for (const [[size, k0, k1, booked], expectedStatus, expectedRow] of cases) {
    const { status, stdout, stderr } = runCli("lot", "--size", size, "--k0", k0, "--k1", k1,
      "--sample-size", booked, "--design-csv");
    assert.equal(status, expectedStatus, stderr);
    assert.equal(stderr, "");
    assert.equal(stdout, [
      "model,direction,population_size,null_value,alternative_value,nominal_alpha,target_power,max_sample_size,"
        + "sample_size,critical_count,comparison,attained_alpha,power,meets_target,attained_alpha_comparison",
      expectedRow,
      "",
    ].join("\r\n"));
  }
});

test("selected CSV replays a BOM and CRLF design and preserves a barely missed target", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-selected-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const path = join(temp, "r\u00e9sum\u00e9.json");
  const saved = {
    schemaVersion: 1, model: "binomial", direction: "greater", nullValue: "0.049999999999",
    alternativeValue: "0.799999999999", alpha: "0.05", targetPower: "0.80", maxSampleSize: 2,
  };
  writeFileSync(path, "\uFEFF" + JSON.stringify(saved, null, 2).replaceAll("\n", "\r\n") + "\r\n");
  const { status, stdout, stderr } = runCli("--input", path, "--design-csv");
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  const [header, row, end] = stdout.split("\r\n");
  assert.equal(end, "");
  const cells = row.split(",");
  const fields = header.split(",");
  assert.equal(cells[fields.indexOf("sample_size")], "1");
  assert.equal(cells[fields.indexOf("power")], "0.799999999999");
  assert.equal(cells[fields.indexOf("meets_target")], "false");
});

test("selected CSV leaves an impossible cutoff blank and rejects conflicting modes", () => {
  const args = ["binomial", "--p0", "0.20", "--p1", "0.40", "--max", "1", "--design-csv"];
  const result = runCli(...args);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stdout, /\r\nbinomial,greater,,0\.20,0\.40,0\.05,0\.80,1,1,,,0,0,false,below\r\n$/);

  for (const [options, error] of [
    [["--csv"], /Choose either --csv or --design-csv/],
    [["--per-week", "12"], /Remove --design-csv to see the estimate/],
  ]) {
    const conflict = runCli(...args, ...options);
    assert.equal(conflict.status, 2);
    assert.equal(conflict.stdout, "");
    assert.match(conflict.stderr, error);
  }
});

test("the inspection CSV records the search, first match and power drop", () => {
  const output = execFileSync(process.execPath, [
    "bin/countpower.js", "lot", "--size", "120", "--k0", "12", "--k1", "24", "--csv",
  ], {
    cwd: repo, encoding: "utf8",
  });
  const [header, ...rows] = output.trimEnd().split("\r\n").map((line) => line.split(","));

  assert.deepEqual(header, [
    "model", "direction", "population_size", "null_value", "alternative_value", "nominal_alpha",
    "target_power", "max_sample_size", "sample_size", "critical_count", "comparison",
    "attained_alpha", "power", "meets_target", "first_meeting", "attained_alpha_rounded_endpoint",
    "power_rounded_endpoint", "selected_design", "engine_version", "csv_schema_version",
    "attained_alpha_comparison",
  ]);
  assert.equal(rows.length, 120);
  assert.ok(rows.every((row) => row.length === header.length));
  assert.deepEqual(rows.map((row) => Number(row[8])), Array.from({ length: 120 }, (_, index) => index + 1));
  const { version } = JSON.parse(read("../package.json"));
  assert.deepEqual(rows[46], [
    "hypergeometric", "greater", "120", "12", "24", "0.05", "0.80", "120", "47", "8", ">=",
    "0.041919173501238825", "0.8120321153151056", "true", "true", "false", "false", "true",
    version, "1", "below",
  ]);
  assert.deepEqual(rows.filter((row) => row[14] === "true" || row[17] === "true"), [rows[46]]);
  assert.ok(rows.slice(0, 46).every((row) => row[13] === "false"));
  assert.deepEqual(rows[47].slice(8, 14), ["48", "8", ">=", "0.04805623194253705", "0.8358433528881785", "true"]);
  assert.deepEqual(rows[48].slice(8, 14), ["49", "9", ">=", "0.01327956744184709", "0.724724244213838", "false"]);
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

test("the selected design CSV keeps the exact verdict for a best candidate below target", () => {
  const settings = {
    model: "binomial", direction: "greater", nullValue: "0.049999999999", alternativeValue: "0.799999999999",
    alpha: "0.05", targetPower: "0.80", maxSampleSize: 2,
  };
  const design = analyzeDesign(settings, { includeAlphaComparison: true });

  assert.equal(serializeSelectedDesignCsv(settings, design), [
    "model,direction,population_size,null_value,alternative_value,nominal_alpha,target_power,max_sample_size,"
      + "sample_size,critical_count,comparison,attained_alpha,power,meets_target,attained_alpha_comparison",
    "binomial,greater,,0.049999999999,0.799999999999,0.05,0.80,2,1,1,>=,0.049999999999,0.799999999999,false,below",
    "",
  ].join("\r\n"));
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

test("the CLI replays the saved lower-count example with or without a UTF-8 byte-order mark", (t) => {
  const { status, stdout, stderr } = replay("examples/custom-design.json");
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");

  const [header, ...rows] = stdout.trimEnd().split("\r\n").map((line) => line.split(","));
  const selected = rows.find((row) => row[header.indexOf("selected_design")] === "true");
  assert.equal(rows.length, 45);
  assert.equal(selected[header.indexOf("sample_size")], "25");
  assert.equal(selected[header.indexOf("critical_count")], "4");
  assert.equal(selected[header.indexOf("comparison")], "<=");
  assert.equal(selected[header.indexOf("first_meeting")], "true");

  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "bom-design.json");
  writeFileSync(settingsFile, "\uFEFF" + read("../examples/custom-design.json"), "utf8");
  const withBom = replay(settingsFile);
  assert.equal(withBom.status, 0, withBom.stderr);
  assert.equal(withBom.stderr, "");
  assert.equal(withBom.stdout, stdout);
});

test("the CLI replays the saved binomial response example", () => {
  const { status, stdout, stderr } = replay("examples/custom-binomial.json");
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

test("saved-design replay rejects a missing path or mixed design arguments", () => {
  for (const args of [["--input"], ["--input", "settings.json", "lot"], ["--input", "settings.json", "--alpha", "0.05"]]) {
    const { status, stdout, stderr } = runCli(...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, /--input/);
  }
});

test("the CLI does not include filenames or source excerpts in JSON syntax errors", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "malformed-input.json");
  writeFileSync(settingsFile, "synthetic design excerpt", "utf8");

  const { status, stdout, stderr } = replay(settingsFile);
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /Invalid JSON in the settings file/);
  assert.ok(!stderr.includes(settingsFile));
  assert.ok(!stderr.includes("synthetic design excerpt"));
});

test("the CLI identifies file-read failures without exposing file paths", (t) => {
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
    const { status, stdout, stderr } = replay(path);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(message));
    assert.ok(!stderr.includes(path));
  }
});

test("the CLI reports saved-design validation errors on stderr", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "countpower-custom-design-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const settingsFile = join(temp, "invalid.json");
  const settings = JSON.parse(read("../examples/custom-design.json"));
  const { populationSize, ...withoutPopulation } = settings;

  for (const [contents, message] of [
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
    const { status, stdout, stderr } = replay(settingsFile);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, message);
  }
});
