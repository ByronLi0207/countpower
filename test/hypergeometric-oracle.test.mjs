import assert from "node:assert/strict";
import test from "node:test";
import { analyzeDesign } from "../site/power.js";

function countBits(mask) {
  let count = 0;
  for (; mask !== 0; mask &= mask - 1) ++count;
  return count;
}

// Enumerate actual subsets of a tiny lot, with the first K items marked.
function subsetCounts(population, sampleSize, successes) {
  const counts = Array(sampleSize + 1).fill(0);
  const marked = (1 << successes) - 1;
  for (let subset = 0; subset < (1 << population); ++subset) {
    if (countBits(subset) === sampleSize) ++counts[countBits(subset & marked)];
  }
  return counts;
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function exactRow(settings, sampleSize, alphaPercent, targetPercent) {
  const { populationSize, nullValue, alternativeValue, direction } = settings;
  const nullCounts = subsetCounts(populationSize, sampleSize, nullValue);
  const alternativeCounts = subsetCounts(populationSize, sampleSize, alternativeValue);
  const denominator = sum(nullCounts);
  const counts = Array.from(nullCounts.keys());
  if (direction === "less") counts.reverse();
  const tail = (distribution, cutoff) =>
    sum(direction === "greater" ? distribution.slice(cutoff) : distribution.slice(0, cutoff + 1));
  const criticalCount = counts.find((count) => tail(nullCounts, count) * 100 <= alphaPercent * denominator) ?? null;
  const alpha = criticalCount === null ? 0 : tail(nullCounts, criticalCount);
  const power = criticalCount === null ? 0 : tail(alternativeCounts, criticalCount);
  return {
    row: {
      sampleSize, criticalCount, achievedAlpha: alpha / denominator, power: power / denominator,
      meetsTarget: power * 100 >= targetPercent * denominator,
      achievedAlphaBelowNominal: alpha * 100 < alphaPercent * denominator,
    },
    power, denominator,
  };
}

test("small finite lots agree with direct subset enumeration for both tails", () => {
  let noMatch = false;
  let outsideNullSupport = false;
  for (let populationSize = 2; populationSize <= 7; ++populationSize) {
    for (let nullValue = 0; nullValue <= populationSize; ++nullValue) {
      for (let alternativeValue = 0; alternativeValue <= populationSize; ++alternativeValue) {
        if (nullValue === alternativeValue) continue;
        const direction = alternativeValue > nullValue ? "greater" : "less";
        for (const maxSampleSize of [populationSize - 1, populationSize]) {
          for (const [alpha, targetPower] of [["0.05", "0.80"], ["0.25", "0.75"]]) {
            const settings = {
              model: "hypergeometric", direction, populationSize, nullValue, alternativeValue,
              alpha, targetPower, maxSampleSize,
            };
            const actual = analyzeDesign(settings, { includeAlphaComparison: true });
            const label = JSON.stringify(settings);
            let first = null;
            let best = null;
            for (let n = 1; n <= maxSampleSize; ++n) {
              const candidate = exactRow(settings, n, Number(alpha) * 100, Number(targetPower) * 100);
              assert.deepEqual(actual.rows[n - 1], candidate.row, `${label}, n=${n}`);
              if (!first && candidate.row.meetsTarget) first = candidate.row;
              if (!best || candidate.power * best.denominator > best.power * candidate.denominator) {
                best = candidate;
              }
              const { criticalCount, achievedAlpha, power } = candidate.row;
              if (criticalCount !== null && achievedAlpha === 0 && power > 0) outsideNullSupport = true;
            }
            assert.deepEqual(actual.firstMeeting, first, label);
            assert.deepEqual(actual.bestPower, best.row, label);
            if (!first) noMatch = true;
          }
        }
      }
    }
  }
  assert.ok(noMatch, "A capped search should exercise the highest-power fallback");
  assert.ok(outsideNullSupport, "A cutoff outside the null support can still have positive power");
});
