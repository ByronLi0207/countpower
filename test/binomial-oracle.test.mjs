import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDesign } from "../site/power.js";

const decimalPlaces = 12;
const drawDenominator = 10n ** BigInt(decimalPlaces);

function decimalUnits(value) {
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole + fraction.padEnd(decimalPlaces, "0"));
}

// Visit each ordered sequence and multiply its individual draw weights.
function sequenceWeights(sampleSize, success) {
  const weights = Array(sampleSize + 1).fill(0n);
  function visit(remaining, count, weight) {
    if (remaining === 0) {
      weights[count] += weight;
      return;
    }
    visit(remaining - 1, count, weight * (drawDenominator - success));
    visit(remaining - 1, count + 1, weight * success);
  }
  visit(sampleSize, 0, 1n);
  return weights;
}

function tail(weights, cutoff, direction) {
  const included = direction === "greater" ? weights.slice(cutoff) : weights.slice(0, cutoff + 1);
  return included.reduce((sum, weight) => sum + weight, 0n);
}

function reportedProbability(weight, sampleSize) {
  // Parse the exact terminating decimal to obtain the displayed binary64 value.
  const places = sampleSize * decimalPlaces;
  const digits = weight.toString().padStart(places + 1, "0");
  return Number(`${digits.slice(0, -places)}.${digits.slice(-places)}`);
}

function checkDesign(settings) {
  const { direction, nullValue, alternativeValue, alpha, targetPower, maxSampleSize } = settings;
  const nullSuccess = decimalUnits(nullValue);
  const alternativeSuccess = decimalUnits(alternativeValue);
  const level = decimalUnits(alpha);
  const target = decimalUnits(targetPower);
  const rows = [];
  let best = null;
  for (let n = 1; n <= maxSampleSize; ++n) {
    const nullWeights = sequenceWeights(n, nullSuccess);
    const alternativeWeights = sequenceWeights(n, alternativeSuccess);
    const denominator = drawDenominator ** BigInt(n);
    const cutoffs = [...nullWeights.keys()];
    if (direction === "less") cutoffs.reverse();
    const criticalCount = cutoffs.find((cutoff) => tail(nullWeights, cutoff, direction) * drawDenominator
      <= level * denominator) ?? null;
    const alphaWeight = criticalCount === null ? 0n : tail(nullWeights, criticalCount, direction);
    const powerWeight = criticalCount === null ? 0n : tail(alternativeWeights, criticalCount, direction);
    const power = reportedProbability(powerWeight, n);
    const row = {
      sampleSize: n,
      criticalCount,
      achievedAlpha: reportedProbability(alphaWeight, n),
      power,
      meetsTarget: powerWeight * drawDenominator >= target * denominator,
      achievedAlphaBelowNominal: alphaWeight * drawDenominator < level * denominator,
    };
    if (power === 1 && powerWeight < denominator) row.powerRoundedToEndpoint = true;
    rows.push(row);
    if (!best || powerWeight * best.denominator > best.weight * denominator) {
      best = { row, weight: powerWeight, denominator };
    }
  }
  const expected = { rows, firstMeeting: rows.find((row) => row.meetsTarget) ?? null, bestPower: best.row };
  const actual = analyzeDesign({ model: "binomial", ...settings }, { includeAlphaComparison: true });
  assert.deepEqual(actual, expected, JSON.stringify(settings));
  return expected;
}

for (const direction of ["greater", "less"]) {
  test(`small binomial ${direction} designs agree with exact sequence enumeration`, () => {
    const rates = ["0", "0.1", "0.3", "0.5", "0.7", "0.9", "1"];
    for (const [index, lowerRate] of rates.entries()) {
      for (const higherRate of rates.slice(index + 1)) {
        const [nullValue, alternativeValue] = direction === "greater"
          ? [lowerRate, higherRate] : [higherRate, lowerRate];
        for (const [alpha, targetPower] of [["0.05", "0.8"], ["0.25", "0.35"], ["0.25", "1"]]) {
          checkDesign({ direction, nullValue, alternativeValue, alpha, targetPower, maxSampleSize: 6 });
        }
      }
    }
  });

  test(`binomial ${direction} accepts exact cutoff and target equality`, () => {
    const [nullValue, alternativeValue, cutoff] = direction === "greater" ? ["0.3", "0.7", 2] : ["0.7", "0.3", 1];
    const settings = { direction, nullValue, alternativeValue, alpha: "0.216", targetPower: "0.784", maxSampleSize: 4 };
    // At n = 3, four ordered sequences meet the cutoff. The next sample size has less power.
    const { rows, firstMeeting, bestPower } = checkDesign(settings);
    assert.equal(rows[2].criticalCount, cutoff);
    assert.equal(rows[2].achievedAlphaBelowNominal, false);
    assert.equal(rows[3].meetsTarget, false);
    assert.equal(firstMeeting, rows[2]);
    assert.equal(bestPower, rows[2]);

    const below = checkDesign({ ...settings, alpha: "0.215999999999" });
    assert.equal(below.rows[2].criticalCount, direction === "greater" ? 3 : 0);
    assert.equal(below.firstMeeting, null);

    const above = checkDesign({ ...settings, targetPower: "0.784000000001" });
    assert.equal(above.firstMeeting, null);
    assert.equal(above.bestPower, above.rows[2]);
  });

  test(`binomial ${direction} ranks exact powers at the displayed endpoint`, () => {
    const [nullValue, alternativeValue, endpoint] = direction === "greater"
      ? ["0", "0.999999999999", "1"] : ["1", "0.000000000001", "0"];
    const settings = { direction, nullValue, alternativeValue, alpha: "0.05", targetPower: "1", maxSampleSize: 3 };
    const increasing = checkDesign(settings);
    assert.equal(increasing.rows[1].power, 1);
    assert.equal(increasing.rows[2].power, 1);
    assert.equal(increasing.firstMeeting, null);
    assert.equal(increasing.bestPower, increasing.rows[2]);

    const tied = checkDesign({ ...settings, alternativeValue: endpoint });
    assert.equal(tied.firstMeeting, tied.rows[0]);
    assert.equal(tied.bestPower, tied.rows[0]);
  });
}
