import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("binomial design prints the sample size, rejection rule, and model inputs", () => {
  const { status, stdout } = run("binomial", "--p0", "0.20", "--p1", "0.40");
  assert.equal(status, 0);
  assert.deepEqual(stdout.split("\n").slice(0, 3), [
    "Target power met. Sample size: 35.",
    "Reject the null if the sample has 12 or more occurrences of the counted event.",
    "Binomial model with null boundary p0 = 0.20 and planning alternative p1 = 0.40.",
  ]);
  assert.match(stdout, /Power: 0\.804825 \(target 0\.80\)\. Attained significance level: 0\.0343574 \(limit 0\.05\)\./);
  assert.match(stdout, /Use --csv for results by sample size/);
});

test("SECOM failure-rate design names the counted event in the cutoff", () => {
  const input = fileURLToPath(new URL("../examples/secom-design.json", import.meta.url));
  const { status, stdout, stderr } = run("--input", input);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /Target power met\. Sample size: 97\./);
  assert.match(stdout, /Reject the null if the sample has 4 or fewer occurrences of the counted event\./);
});

test("binomial input errors give a rounding step for computed rates", () => {
  const { status, stderr } = run("binomial", "--p0", "0.0918918918918919", "--p1", "0.0288135593220339");
  assert.equal(status, 2);
  assert.match(stderr, /--p0: Null probability must be .*at most 12 decimal places/);
  assert.match(stderr, /round calculated rates to at most 12 decimal places/);
});

test("binomial accepts spreadsheet percentages without rounding the design inputs", () => {
  const percentages = run("binomial", "--p0", "24.5%", "--p1", "14.5%", "--alpha", "5%", "--power", "80%");
  const decimals = run("binomial", "--p0", "0.245", "--p1", "0.145", "--alpha", "0.05", "--power", "0.8");
  assert.equal(percentages.status, 0, percentages.stderr);
  assert.equal(percentages.stdout, decimals.stdout);

  const tiny = run("binomial", "--p0", "0.0000000001%", "--p1", "0.000000000002", "--max", "1");
  assert.equal(tiny.status, 1, tiny.stderr);
  assert.match(tiny.stdout, /Attained significance level: 1e-12/);

  for (const [value, message] of [["24,5%", /decimal point/], ["100.01%", /0 to 100/], ["0.00000000001%", /at most 10 decimal places/]]) {
    const invalid = run("binomial", "--p0", value, "--p1", "14.5%");
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /--p0:/);
    assert.match(invalid.stderr, message);
  }
});

test("binomial summaries estimate whole enrollment weeks only for a qualifying design", () => {
  const pilot = ["binomial", "--p0", "0.245", "--p1", "0.145"];
  const qualifying = run(...pilot, "--per-week", "45");
  assert.equal(qualifying.status, 0, qualifying.stderr);
  assert.match(qualifying.stdout, /Target power met\. Sample size: 100\./);
  assert.match(qualifying.stdout, /^Estimated enrollment: 3 weeks at 45 trials per week\.$/m);

  const tooSmall = run(...pilot, "--per-week", "45", "--max", "99");
  assert.equal(tooSmall.status, 1, tooSmall.stderr);
  assert.doesNotMatch(tooSmall.stdout, /Estimated enrollment/);

  const saved = fileURLToPath(new URL("../examples/custom-binomial.json", import.meta.url));
  const exactWeek = run("--input", saved, "--per-week", "35");
  assert.equal(exactWeek.status, 0, exactWeek.stderr);
  assert.match(exactWeek.stdout, /^Estimated enrollment: 1 week at 35 trials per week\.$/m);

  for (const volume of ["0", "3.5", "9007199254740993"]) {
    const invalid = run(...pilot, "--per-week", volume);
    assert.equal(invalid.status, 2);
    assert.equal(invalid.stdout, "");
    assert.match(invalid.stderr, /--per-week: Enter a positive whole number/);
  }

  const csv = run(...pilot, "--per-week", "45", "--csv");
  assert.equal(csv.status, 2);
  assert.equal(csv.stdout, "");
  assert.match(csv.stderr, /--per-week.*text summary/);

  const finite = run("lot", "--size", "120", "--k0", "12", "--k1", "24", "--per-week", "45");
  assert.equal(finite.status, 2);
  assert.equal(finite.stdout, "");
  assert.match(finite.stderr, /--per-week.*binomial/);
});

test("lot design prints the lower-tail rule and model inputs", () => {
  const { status, stdout } = run("lot", "--size", "60", "--k0", "18", "--k1", "8", "--max", "45");
  assert.equal(status, 0);
  assert.deepEqual(stdout.split("\n").slice(0, 3), [
    "Target power met. Sample size: 25.",
    "Reject the null if the sample has 4 or fewer marked items.",
    "Hypergeometric model with lot size 60, null boundary k0 = 18, and planning alternative k1 = 8.",
  ]);
});

test("a fixed lot quota reports its own power rather than an earlier qualifying size", () => {
  const lot = ["lot", "--size", "120", "--k0", "12", "--k1", "24"];
  const fixed = run(...lot, "--sample-size", "49");
  assert.equal(fixed.status, 1, fixed.stderr);
  assert.equal(fixed.stderr, "");
  assert.match(fixed.stdout, /^Fixed sample size: 49\. Target power not met\./);
  assert.match(fixed.stdout, /9 or more marked items/);
  assert.match(fixed.stdout, /Power: 0\.724724 .*Attained significance level: 0\.0132796/);

  const capped = run(...lot, "--max", "49");
  assert.equal(capped.status, 0, capped.stderr);
  assert.match(capped.stdout, /^Target power met\. Sample size: 47\./);
});

test("a fixed binomial review quota reports the booked sample and verdict", () => {
  const trial = ["binomial", "--p0", "30%", "--p1", "20%"];
  const fixed = run(...trial, "--sample-size", "120");
  assert.equal(fixed.status, 1, fixed.stderr);
  assert.equal(fixed.stderr, "");
  assert.match(fixed.stdout, /^Fixed sample size: 120\. Target power not met\./);
  assert.match(fixed.stdout, /27 or fewer occurrences of the counted event/);
  assert.match(fixed.stdout, /Power: 0\.790211 .*Attained significance level: 0\.0424797/);

  const capped = run(...trial, "--max", "120");
  assert.equal(capped.status, 0, capped.stderr);
  assert.match(capped.stdout, /^Target power met\. Sample size: 119\./);
});

test("fixed binomial quotas keep exact one-trial decisions and direct readers to a valid audit", () => {
  const trial = ["binomial", "--p0", "95%", "--p1", "20%"];
  const exact = run(...trial, "--sample-size", "1", "--per-week", "1");
  assert.equal(exact.status, 0, exact.stderr);
  assert.match(exact.stdout, /^Fixed sample size: 1\. Target power met\./);
  assert.match(exact.stdout, /0 or fewer occurrences of the counted event/);
  assert.match(exact.stdout, /Power: 0\.8 .*Attained significance level: 0\.05 /);
  assert.match(exact.stdout, /Estimated enrollment: 1 week at 1 trial per week\./);
  assert.match(exact.stdout, /Use --max 1 --csv in place of --sample-size and --per-week for results by sample size\./);

  const audit = run(...trial, "--max", "1", "--csv");
  assert.equal(audit.status, 0, audit.stderr);
  assert.match(audit.stdout, /,1,1,0,<=,0\.05,0\.8,true,/);

  const noCutoff = run("binomial", "--p0", "30%", "--p1", "20%", "--sample-size", "1");
  assert.equal(noCutoff.status, 1, noCutoff.stderr);
  assert.match(noCutoff.stdout, /No count in a sample of this size rejects the null\./);
  assert.match(noCutoff.stdout, /Power: 0 .*Attained significance level: 0 /);

  const ceiling = run("binomial", "--p0", "0%", "--p1", "100%", "--power", "100%", "--sample-size", "500.000");
  assert.equal(ceiling.status, 0, ceiling.stderr);
  assert.match(ceiling.stdout, /^Fixed sample size: 500\. Target power met\./);
  assert.match(ceiling.stdout, /Power: 1 .*Attained significance level: 0 /);
});

test("fixed binomial quotas reject inexact counts and conflicting output modes", () => {
  const trial = ["binomial", "--p0", "30%", "--p1", "20%"];
  const range = /--sample-size: Sample size must be an integer from 1 to 500/;
  for (const [args, error] of [
    ...["", "120,0", "120.0000000000000001", "501"].map((count) => [["--sample-size", count], range]),
    [["--sample-size", "120", "--max", "120"], /Use --sample-size or --max/],
    [["--sample-size", "120", "--csv"], /available in the binomial text summary/],
    [["--sample-size", "120", "--design-csv"], /available in the binomial text summary/],
  ]) {
    const { status, stdout, stderr } = run(...trial, ...args);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, error);
    assert.doesNotMatch(stderr, /node:internal/);
  }
});

test("fixed lot quotas handle one draw and a complete lower-tail census", () => {
  const one = run("lot", "--size", "4", "--k0", "1", "--k1", "3", "--alpha", "25%", "--power", "75%",
    "--sample-size", "1");
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.stdout, /^Fixed sample size: 1\. Target power met\./);
  assert.match(one.stdout, /1 or more marked items/);
  assert.match(one.stdout, /Power: 0\.75 .*Attained significance level: 0\.25/);

  const census = run("lot", "--size", "4", "--k0", "3", "--k1", "1", "--power", "100%", "--sample-size", "4");
  assert.equal(census.status, 0, census.stderr);
  assert.match(census.stdout, /^Fixed sample size: 4\. Target power met\./);
  assert.match(census.stdout, /2 or fewer marked items/);
  assert.match(census.stdout, /Power: 1 .*Attained significance level: 0 /);

  const noCutoff = run("lot", "--size", "4", "--k0", "1", "--k1", "3", "--sample-size", "1");
  assert.equal(noCutoff.status, 1, noCutoff.stderr);
  assert.match(noCutoff.stdout, /No count in a sample of this size rejects the null\./);
});

test("fixed lot quotas reject bad counts and conflicting settings", () => {
  const lot = ["lot", "--size", "120", "--k0", "12", "--k1", "24"];
  const saved = fileURLToPath(new URL("../examples/custom-design.json", import.meta.url));
  const range = /--sample-size: Sample size must be an integer from 1 to 120/;
  for (const [args, error] of [
    ...["", "49,0", "49.0000000000000001", "121"].map((count) => [[...lot, "--sample-size", count], range]),
    [[...lot, "--sample-size", "49", "--max", "49"], /Use --sample-size or --max/],
    [[...lot, "--sample-size", "49", "--csv"], /available in the lot text summary/],
    [[...lot, "--sample-size", "49", "--design-csv"], /available in the lot text summary/],
    [["--input", saved, "--sample-size", "49"], /Use --sample-size with binomial or lot and explicit test parameters/],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, error);
    assert.doesNotMatch(stderr, /node:internal/);
  }
});

test("a design piped to standard input matches the same design file", () => {
  const input = fileURLToPath(new URL("../examples/custom-design.json", import.meta.url));
  const file = run("--input", input);
  const piped = spawnSync(process.execPath, [cli, "--input", "-"], {
    encoding: "utf8", input: readFileSync(input),
  });
  assert.equal(file.status, 0, file.stderr);
  assert.equal(piped.status, 0, piped.stderr);
  assert.equal(piped.stdout, file.stdout);
});

test("unreachable targets exit with status 1 in text and CSV modes", () => {
  for (const [args, max] of [
    [["binomial", "--p0", "0.01", "--p1", "0.02"], 500],
    [["lot", "--size", "120", "--k0", "12", "--k1", "24", "--max", "1"], 1],
  ]) {
    const summary = run(...args);
    assert.equal(summary.status, 1);
    assert.equal(summary.stderr, "");
    assert.ok(summary.stdout.startsWith(`No sample size up to ${max} reaches the target power.`));
    assert.match(summary.stdout, /Best candidate: sample size \d+/);

    const csv = run(...args, "--csv");
    assert.equal(csv.status, 1);
    assert.equal(csv.stderr, "");
    const [header, ...rows] = csv.stdout.trimEnd().split("\r\n").map((line) => line.split(","));
    const selected = rows.filter((row) => row[header.indexOf("selected_design")] === "true");
    assert.equal(rows.length, max);
    assert.equal(selected.length, 1);
    assert.equal(selected[0][header.indexOf("meets_target")], "false");
  }
});

test("the summary keeps below-target power and below-limit alpha visible near a threshold", () => {
  const { status, stdout } = run("binomial", "--p0", "0.049999999999", "--p1", "0.799999999999", "--max", "2");
  assert.equal(status, 1);
  assert.match(stdout, /Power: 0\.799999999999 \(target 0\.80\)/);
  assert.match(stdout, /Attained significance level: 0\.049999999999 \(limit 0\.05\)/);

  const equalAlpha = run("binomial", "--p0", "0.123456789123", "--p1", "0.9",
    "--alpha", "0.123456789123", "--max", "1");
  assert.equal(equalAlpha.status, 0);
  assert.match(equalAlpha.stdout, /Attained significance level: 0\.123456789123 \(limit 0\.123456789123\)/);
});

test("the design search reports the supported limit when the budget exceeds it", () => {
  const { status, stderr } = run("binomial", "--p0", "0.01", "--p1", "0.02", "--max", "1000");
  assert.equal(status, 2);
  assert.match(stderr, /--max: Maximum sample size must be an integer from 1 to 500\./);
});

test("bad input exits with status 2 and a usage message", () => {
  const { status, stderr } = run("binomial", "--p0", "2", "--p1", "0.4");
  assert.equal(status, 2);
  assert.match(stderr, /countpower: --p0: Null probability must be/);
  assert.match(stderr, /Usage:/);
});

test("a blank lot count is rejected instead of treated as zero", () => {
  const { status, stdout, stderr } = run("lot", "--size", "1", "--k0", " ", "--k1", "1");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /--k0.*integer from 0 to 1/);
});

test("finite-lot CLI validates the original whole counts before rounding", () => {
  const lot = { size: "120", k0: "12", k1: "24", max: "47" };
  for (const [flag, value] of [
    ["size", "120.0000000000000001"], ["k0", "12.0000000000000001"],
    ["k1", "24.0000000000000001"], ["max", "47.0000000000000001"],
  ]) {
    const args = Object.entries({ ...lot, [flag]: value }).flatMap(([name, val]) => [`--${name}`, val]);
    const { status, stdout, stderr } = run("lot", ...args);
    assert.equal(status, 2, `--${flag}`);
    assert.equal(stdout, "");
    assert.match(stderr, new RegExp(`--${flag}: .*must be an integer`));
  }
  const exact = run("lot", "--size", "0120", "--k0", "12.0", "--k1", "2.4e1", "--max", "+47");
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exact.stdout, run("lot", "--size", "120", "--k0", "12", "--k1", "24", "--max", "47").stdout);
});

test("design rejects repeated single-value options", () => {
  const { status, stdout, stderr } = run("binomial", "--p0", "0.20", "--p1", "0.40", "--alpha", "0.01", "--alpha=0.05");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /Pass --alpha only once/);
});

test("equal null and alternative values identify the needed change", () => {
  for (const [args, option] of [
    [["lot", "--size", "1", "--k0", "0", "--k1", "0"], "--k1"],
    [["binomial", "--p0", "0", "--p1", "0.0"], "--p1"],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(option));
    assert.match(stderr, /must differ from the null/);
  }
});

test("a flag for another model or an extra argument does not silently go unused", () => {
  for (const [args, message] of [
    [["binomial", "--p0", "0.20", "--p1", "0.40", "--size", "120"], /--size.*binomial/],
    [["lot", "--size", "120", "--k0", "12", "--k1", "24", "extra"], /unexpected argument.*extra/i],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, message);
  }
});

test("a misspelled option or missing value gets usage without a Node stack trace", () => {
  for (const [args, option] of [
    [["--p1", "0.40", "--powre", "0.90"], "--powre"],
    [["--p1"], "--p1"],
  ]) {
    const { status, stdout, stderr } = run("binomial", "--p0", "0.20", ...args);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.startsWith("countpower:"));
    assert.ok(stderr.includes(option));
    assert.match(stderr, /Usage:/);
    assert.doesNotMatch(stderr, /node:internal/);
  }
});

test("exact and rounded probability endpoints are distinguishable in the summary", () => {
  const exact = run("binomial", "--p0", "0", "--p1", "1", "--max", "1");
  assert.equal(exact.status, 0);
  assert.match(exact.stdout, /Power: 1 .*Attained significance level: 0 /);

  const tiny = run("binomial", "--p0", "0.000000000001", "--p1", "0.000000000002", "--max", "1");
  assert.equal(tiny.status, 1);
  assert.match(tiny.stdout, /Power: 2e-12 .*Attained significance level: 1e-12 /);

  const nearOne = run("binomial", "--p0", "0", "--p1", "0.999999999999",
    "--power", "1", "--max", "2");
  assert.equal(nearOne.status, 1);
  assert.match(nearOne.stdout, /No sample size up to 2 reaches the target power/);
  assert.match(nearOne.stdout, /Power: just below 1 .*Attained significance level: 0 /);

  const nearOneAboveTarget = run("binomial", "--p0", "0", "--p1", "0.99999999", "--max", "1");
  assert.equal(nearOneAboveTarget.status, 0);
  assert.match(nearOneAboveTarget.stdout, /Power: 0\.99999999 \(target 0\.80\)/);
});

test("the local calculator gives a working command when the port is taken", async (t) => {
  const listener = createServer().listen(0, "127.0.0.1");
  t.after(() => listener.close());
  await once(listener, "listening");
  const server = fileURLToPath(new URL("../scripts/serve.js", import.meta.url));
  const { status, stderr } = spawnSync(process.execPath, [server, String(listener.address().port)],
    { encoding: "utf8" });
  assert.equal(status, 1);
  assert.match(stderr, /already in use/);
  assert.match(stderr, /npm start -- 0/);
});
