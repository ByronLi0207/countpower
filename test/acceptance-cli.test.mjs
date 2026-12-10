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
  assert.match(stdout, /^Plan meets both risk limits \(CSV line 2\)\./);
  assert.match(stdout, /^Sample 128 items\. Accept the lot if at most 3 sampled items are defective\.$/m);
  assert.match(stdout, /^Risk of rejecting at AQL \(12\/1200 defective, 1%\): 3\.0981159%\.$/m);
  assert.match(stdout, /^Risk of accepting at LTPD \(60\/1200 defective, 5%\): 9\.9499582%\.$/m);
  assert.match(stdout, /Use --details for inputs and acceptance probabilities\./);
  assert.doesNotMatch(stdout, /acceptance_probability/);

  const detailed = run("--input", example, "--details");
  assert.equal(detailed.status, 0, detailed.stderr);
  assert.match(detailed.stdout, /^Lot size: 1200$/m);
  assert.match(detailed.stdout, /^Midpoint,0\.03,36,0\.45328509$/m);
});

test("finite-lot risk labels report the actual rounded defect counts", () => {
  const { status, stdout, stderr } = run("--size", "31", "--aql", "0.01", "--ltpd", "0.05");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Sample 21 items\. Accept the lot only if none of the sampled items are defective\.$/m);
  assert.match(stdout, /^Risk of rejecting at AQL \(0\/31 defective, 0%\): 0%\.$/m);
  assert.match(stdout, /^Risk of accepting at LTPD \(2\/31 defective, 6\.45%\): 9\.6774194%\.$/m);
});

test("the binomial plan can be entered directly and an insufficient cap exits with status 1", () => {
  const args = ["--aql", "0", "--ltpd", "0.5", "--alpha", "0.05", "--beta", "0.125"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^Plan meets both risk limits\./);
  assert.match(plan.stdout, /^Sample 3 items\. Accept the lot only if none of the sampled items are defective\.$/m);
  assert.match(plan.stdout, /^Risk of accepting at LTPD \(50% defective\): 12\.5%\.$/m);

  const noPlan = run(...args, "--max", "2");
  assert.equal(noPlan.status, 1, noPlan.stderr);
  assert.match(noPlan.stdout, /^No plan up to sample size 2 meets both risk limits\.$/m);

  const highRisk = run("--aql", "0", "--ltpd", "0.000000000001", "--beta", "0.999999999999", "--max", "1");
  assert.equal(highRisk.status, 0, highRisk.stderr);
  assert.match(highRisk.stdout, /^Risk of accepting at LTPD \(1e-10% defective\): 99\.9999999999%\.$/m);
});

test("acceptance flags default either risk independently", () => {
  const args = ["--aql", "0.01", "--ltpd", "0.05", "--details"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
  assert.match(plan.stdout, /^Sample 132 items\. Accept the lot if at most 3 sampled items are defective\.$/m);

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
      process.execPath, [cli, "acceptance", "--input", "-", "--details"], { encoding: "utf8", input },
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
    assert.match(stdout, /^Sample 132 items\. Accept the lot if at most 3 sampled items are defective\.$/m);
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
  assert.equal(stdout.match(/\(CSV line \d+\)\.$/gm)?.length, 121);
  assert.equal(stdout.match(/^No plan up to sample size 5000/gm)?.length, 120);
  assert.match(stdout, /^No plan up to sample size 5000 meets both risk limits \(CSV line 2\)\./);
  assert.match(stdout, /^Plan meets both risk limits \(CSV line 122\)\.\nSample 132 items\. Accept the lot if at most 3 sampled items are defective\.$/m);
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
