import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { planAcceptanceSampling } from "../site/power.js";

test("acceptance sampling includes equality in both risk limits", () => {
  const settings = { aql: "0.25", ltpd: "0.75", alpha: "0.25", beta: "0.25", maxSampleSize: 1 };
  const { plan } = planAcceptanceSampling(settings);

  assert.equal(plan.sampleSize, 1);
  assert.equal(plan.acceptanceNumber, 0);
  assert.equal(plan.producerRisk, 0.25);
  assert.equal(plan.consumerRisk, 0.25);
  assert.equal(planAcceptanceSampling({ ...settings, alpha: "0.249999999999" }).plan, null);
  assert.equal(planAcceptanceSampling({ ...settings, beta: "0.249999999999" }).plan, null);
});

test("acceptance sampling preserves a small exact consumer risk", () => {
  const { plan } = planAcceptanceSampling({
    aql: "0", ltpd: "0.999999999999", alpha: "0.05", beta: "0.000000000001",
  });

  assert.equal(plan.sampleSize, 1);
  assert.equal(plan.acceptanceNumber, 0);
  assert.equal(plan.consumerRisk, 1e-12);
});

test("a zero-defect plan at the search cap preserves its midpoint probability", () => {
  const { plan } = planAcceptanceSampling({ aql: "0", ltpd: "0.000500000001", beta: "0.08205" });

  assert.equal(plan.sampleSize, 5000);
  assert.equal(plan.acceptanceNumber, 0);
  const midpoint = plan.oc.find(({ point }) => point === "Midpoint");
  assert.equal(midpoint.defectiveFraction, 0.0002500000005);
  // R: pbinom(0, 5000, 0.0002500000005).
  assertProbability(midpoint.acceptanceProbability, 0.2864600258052468, "midpoint acceptance");
});

test("a finite lot with one good item meets the exact risk at the moving support boundary", () => {
  const settings = { populationSize: 5000, aql: "0.9998", ltpd: "1", alpha: "0.05", beta: "0.10" };

  // A plan must reject an all-defective sample. At AQL it rejects exactly when
  // the one good item is missed, which has probability (5000 - n) / 5000.
  assert.equal(planAcceptanceSampling({ ...settings, maxSampleSize: 4749 }).plan, null);
  const { plan } = planAcceptanceSampling(settings);
  assert.equal(plan.sampleSize, 4750);
  assert.equal(plan.acceptanceNumber, 4749);
  assert.equal(plan.producerRisk, 0.05);
  assert.equal(plan.consumerRisk, 0);
});

function readReference() {
  const file = new URL("./fixtures/acceptance-r-reference.csv", import.meta.url);
  const [header, ...lines] = readFileSync(file, "utf8").trim().split(/\r?\n/);
  const fields = header.split(",");
  return lines.map((line) => {
    const cells = line.split(",");
    assert.equal(cells.length, fields.length, `Invalid acceptance reference row: ${line}`);
    return Object.fromEntries(fields.map((field, index) => [field, cells[index]]));
  });
}

function assertProbability(actual, expected, label) {
  const reference = Number(expected);
  if (reference === 0 || reference === 1) {
    assert.equal(actual, reference, label);
    return;
  }
  const tolerance = 1e-15 + 2e-12 * reference;
  assert.ok(Math.abs(actual - reference) <= tolerance, `${label}: ${actual} vs ${reference}`);
}

for (const [name, rows] of Map.groupBy(readReference(), (row) => row.case)) {
  test(`acceptance sampling agrees with the R reference for ${name}`, () => {
    const [reference] = rows;
    const { populationSize, aql, ltpd, alpha, beta, maxSampleSize } = reference;
    const settings = { aql, ltpd, alpha, beta };
    if (populationSize !== "") settings.populationSize = Number(populationSize);
    if (maxSampleSize !== "") settings.maxSampleSize = Number(maxSampleSize);

    const actual = planAcceptanceSampling(settings);
    assert.equal(actual.populationSize, settings.populationSize ?? null);
    assert.equal(actual.maxSampleSize, Number(reference.searchLimit));
    const { plan } = actual;
    if (reference.sampleSize === "") {
      assert.equal(plan, null);
      return;
    }

    assert.equal(plan.sampleSize, Number(reference.sampleSize));
    assert.equal(plan.acceptanceNumber, Number(reference.acceptanceNumber));
    assertProbability(plan.producerRisk, reference.producerRisk, "producer risk");
    assertProbability(plan.consumerRisk, reference.consumerRisk, "consumer risk");
    assert.equal(plan.oc.length, rows.length);
    for (const [index, point] of plan.oc.entries()) {
      const expected = rows[index];
      assert.equal(point.point, expected.point);
      assert.equal(point.defectiveCount, expected.defectiveCount === "" ? undefined : Number(expected.defectiveCount));
      assertProbability(point.defectiveFraction, expected.defectiveFraction, `${point.point} defective fraction`);
      assertProbability(point.acceptanceProbability, expected.acceptanceProbability, `${point.point} acceptance probability`);
    }
  });
}
