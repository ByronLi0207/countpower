import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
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
  assert.match(stderr, /countpower: --p0: Null probability must be/);
  assert.match(stderr, /Usage:/);
});

test("a blank lot count is rejected instead of treated as zero", () => {
  const { status, stdout, stderr } = run("lot", "--size", "1", "--k0", " ", "--k1", "1");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /--k0.*integer from 0 to 1/);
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
  assert.match(exact.stdout, /Attained alpha 0\.0000, power 1\.0000/);

  const tiny = run("binomial", "--p0", "0.000000000001", "--p1", "0.000000000002", "--max", "1");
  assert.equal(tiny.status, 0);
  assert.match(tiny.stdout, /Attained alpha <0\.0001, power <0\.0001/);

  const nearOne = run("binomial", "--p0", "0", "--p1", "0.999999999999",
    "--power", "1", "--max", "2");
  assert.equal(nearOne.status, 0);
  assert.match(nearOne.stdout, /No sample size up to 2 reaches the target power/);
  assert.match(nearOne.stdout, /Attained alpha 0\.0000, power >0\.9999/);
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
