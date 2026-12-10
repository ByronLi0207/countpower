import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));

function details(...args) {
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", ...args, "--details"], { encoding: "utf8" },
  );
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Plan meets both risk limits\./);
  return stdout;
}

test("acceptance details keep displayed risks within their limits", () => {
  const consumer = details("--size", "6", "--aql", ".01", "--ltpd", ".1", "--beta", ".166666666667");
  const consumerRisk = consumer.match(/Risk of accepting at LTPD .*: ([\d.]+)%\./);
  assert.ok(consumerRisk, consumer);
  assert.ok(Number(consumerRisk[1]) <= 16.6666666667, consumerRisk[0]);
  assert.ok(Math.abs(Number(consumerRisk[1]) - 100 / 6) < 1e-10, consumerRisk[0]);
  const ltpd = consumer.match(/^LTPD,[^\n]+,(\d+\.\d+)$/m);
  assert.ok(ltpd, consumer);
  assert.ok(Number(ltpd[1]) <= .166666666667, ltpd[0]);

  const producer = details("--size", "6", "--aql", ".2", "--ltpd", ".9", "--alpha", ".166666666667");
  const producerRisk = producer.match(/Risk of rejecting at AQL .*: ([\d.]+)%\./);
  assert.ok(producerRisk, producer);
  assert.ok(Number(producerRisk[1]) <= 16.6666666667, producerRisk[0]);
  assert.ok(Math.abs(Number(producerRisk[1]) - 100 / 6) < 1e-10, producerRisk[0]);
});

test("acceptance details distinguish near-certain acceptance from certainty", () => {
  const near = details("--aql", ".000000000001", "--ltpd", ".80", "--alpha", ".000000000001");
  assert.match(near, /^Risk of rejecting at AQL .*: 6e-22%\.$/m);
  assert.match(near, /^AQL,1e-12,just below 1$/m);

  const certain = details("--aql", "0", "--ltpd", ".80", "--alpha", ".000000000001");
  assert.match(certain, /^AQL,0,1$/m);
});
