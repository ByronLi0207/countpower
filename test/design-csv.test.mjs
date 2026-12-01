import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { serializeDesignCsv } from "../site/design-csv.js";
import { analyzeDesign } from "../site/power.js";

const repo = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

test("the dependency-free CLI reproduces the versioned inspection CSV", () => {
  const output = execFileSync(process.execPath, ["examples/finite-lot.js", "--csv"], {
    cwd: repo, encoding: "utf8",
  }).replaceAll("\r\n", "\n");
  const [header, ...rows] = output.trimEnd().split("\n").map((line) => line.split(","));
  const selected = rows.find((row) => row[header.indexOf("selected_design")] === "true");
  const { version } = JSON.parse(read("../package.json"));

  assert.equal(rows.length, 120);
  assert.equal(selected[header.indexOf("sample_size")], "47");
  assert.equal(selected[header.indexOf("critical_count")], "8");
  assert.equal(selected[header.indexOf("engine_version")], version);
  assert.equal(selected[header.indexOf("csv_schema_version")], "1");
  assert.equal(selected[header.indexOf("attained_alpha_comparison")], "below");
  assert.equal(output, read("../docs/inspection-example.csv").replaceAll("\r\n", "\n"));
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
