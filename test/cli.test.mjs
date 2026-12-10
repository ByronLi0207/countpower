import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("binomial design prints the sample size and rejection rule", () => {
  const { status, stdout } = run("binomial", "--p0", "0.20", "--p1", "0.40");
  assert.equal(status, 0);
  assert.match(stdout, /^Sample size: 35$/m);
  assert.match(stdout, /12 or more successes/);
  assert.match(stdout, /Attained alpha 0\.0344, power 0\.8048/);
});

test("lot design infers a lower-tail test when the alternative is below the null", () => {
  const { status, stdout } = run("lot", "--size", "60", "--k0", "18", "--k1", "8", "--max", "45");
  assert.equal(status, 0);
  assert.match(stdout, /^Sample size: 25$/m);
  assert.match(stdout, /4 or fewer marked items/);
});

test("an unreachable target reports the best available sample size", () => {
  const { status, stdout } = run("binomial", "--p0", "0.05", "--p1", "0.06", "--max", "50");
  assert.equal(status, 0);
  assert.match(stdout, /No sample size up to 50 reaches the target power/);
});

test("csv output has one row per sample size", () => {
  const { stdout } = run("lot", "--size", "120", "--k0", "12", "--k1", "24", "--csv");
  assert.equal(stdout.trim().split("\r\n").length, 121);
});

test("bad input exits with status 2 and a usage message", () => {
  const { status, stderr } = run("binomial", "--p0", "2", "--p1", "0.4");
  assert.equal(status, 2);
  assert.match(stderr, /Usage:/);
});
