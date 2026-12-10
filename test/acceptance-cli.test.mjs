import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const example = fileURLToPath(new URL("../examples/receiving-inspection.csv", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, "acceptance", ...args], {
  encoding: "utf8",
});

test("the receiving specification prints an inspection rule and the attained risks", () => {
  const { status, stdout, stderr } = run("--input", example);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Lot size: 1200$/m);
  assert.match(stdout, /^Sample size n: 128$/m);
  assert.match(stdout, /^Acceptance number c: 3$/m);
  assert.match(stdout, /Accept the lot if at most 3 sampled items are defective\./);
  assert.match(stdout, /^Producer risk at AQL: 0\.030981159$/m);
  assert.match(stdout, /^Consumer risk at LTPD: 0\.099499582$/m);
  assert.match(stdout, /^Midpoint,0\.03,36,0\.45328509$/m);
});

test("the binomial plan can be entered directly and an insufficient cap exits with status 1", () => {
  const args = ["--aql", "0", "--ltpd", "0.5", "--alpha", "0.05", "--beta", "0.125"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^Model: binomial$/m);
  assert.match(plan.stdout, /^Sample size n: 3$/m);
  assert.match(plan.stdout, /^Acceptance number c: 0$/m);
  assert.match(plan.stdout, /^Consumer risk at LTPD: 0\.125$/m);

  const noPlan = run(...args, "--max", "2");
  assert.equal(noPlan.status, 1, noPlan.stderr);
  assert.match(noPlan.stdout, /^No plan up to sample size 2 meets both risk limits\.$/m);
});

test("acceptance flags default either risk independently", () => {
  const args = ["--aql", "0.01", "--ltpd", "0.05"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
  assert.match(plan.stdout, /^Sample size n: 132$/m);
  assert.match(plan.stdout, /^Acceptance number c: 3$/m);

  const producerOverride = run(...args, "--alpha", "0.075");
  assert.equal(producerOverride.status, 0, producerOverride.stderr);
  assert.match(producerOverride.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.075, beta 0.10$/m);

  const consumerOverride = run(...args, "--beta", "0.15");
  assert.equal(consumerOverride.status, 0, consumerOverride.stderr);
  assert.match(consumerOverride.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.15$/m);
});

test("acceptance CSV defaults omitted risk columns and blank risk cells", () => {
  for (const input of ["aql,ltpd\n0.01,0.05\n", "aql,alpha,ltpd,beta\n0.01,,0.05,\n"]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath, [cli, "acceptance", "--input", "-"], { encoding: "utf8", input },
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
    assert.match(stdout, /^Sample size n: 132$/m);
    assert.match(stdout, /^Acceptance number c: 3$/m);
  }
});

test("CSV validation locates a bad probability and writes no partial report", () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-"], {
      encoding: "utf8",
      input: "\uFEFFLTPD,Lot_Size,AQL,Alpha,Beta\r\n.05,\"1,200\",.01,.05,.1\r\n\r\n.05,,.01,.05,1\r\n",
    });
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 4, column 5 \(beta\): Consumer risk/);
  assert.equal(stderr.trim().split("\n").length, 1);
});

test("CSV validation locates a field after a multiline note", () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-"], {
      encoding: "utf8", input: 'Notes,AQL,LTPD,Beta\r\nFirst order,.01,.05,.1\r\n"Vendor note\r\ncontinued",.01,.05,1\r\n',
    });
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 4, column 4 \(beta\): Consumer risk/);
});

test("a repeated near-cap policy retains each line and the batch exit status", () => {
  const rows = Array(120).fill("500000,0.010,0.012");
  rows.push("500000,0.010,0.050");
  const { status, stdout, stderr, error } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-"], {
      encoding: "utf8", timeout: 8_000, input: `lot_size,aql,ltpd\n${rows.join("\n")}\n`,
    });
  assert.ifError(error);
  assert.equal(status, 1, stderr);
  assert.equal(stdout.match(/^CSV line \d+$/gm)?.length, 121);
  assert.equal(stdout.match(/^No plan up to sample size 5000/gm)?.length, 120);
  assert.match(stdout, /^CSV line 122\nModel: hypergeometric\nLot size: 500000\nAQL 0\.010, LTPD 0\.050, alpha 0\.05, beta 0\.10\nSample size n: 132$/m);
});

test("an unreadable CSV names the path and how to correct it", () => {
  const missing = `${example}.missing`;
  const result = run("--input", missing);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.ok(result.stderr.includes(JSON.stringify(missing)));
  assert.match(result.stderr, /Check that the file exists and is readable/);

  const directory = fileURLToPath(new URL("../examples/", import.meta.url));
  const directoryResult = run("--input", directory);
  assert.equal(directoryResult.status, 2);
  assert.equal(directoryResult.stdout, "");
  assert.ok(directoryResult.stderr.includes(JSON.stringify(directory)));
  assert.match(directoryResult.stderr, /Pass the path to a CSV file/);
});
