import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import test from 'node:test';

import { analyzeDesign } from '../site/power.js';

test('finds the first sample size to reach target even when the next size misses', () => {
  const { rows, firstMeeting } = analyzeDesign({
    model: 'binomial',
    direction: 'greater',
    nullValue: '0.05',
    alternativeValue: '0.20',
    alpha: '0.025',
    targetPower: '0.80',
    maxSampleSize: 34,
  });

  assert.equal(firstMeeting.sampleSize, 33);
  assert.equal(rows[32].criticalCount, 5);
  assert.equal(rows[32].meetsTarget, true);
  assert.equal(rows[33].criticalCount, 6);
  assert.equal(rows[33].meetsTarget, false);
});

test('allows upper-tail binomial equality at both alpha and target power', () => {
  const inputs = {
    model: 'binomial',
    direction: 'greater',
    nullValue: '0.1',
    alternativeValue: '0.3',
    alpha: '0.01',
    targetPower: '0.09',
    maxSampleSize: 2,
  };

  // The sole rejecting outcome at n = 2 has probabilities 1/100 and 9/100.
  const { rows, firstMeeting } = analyzeDesign(inputs);
  assert.deepEqual(rows[1], {
    sampleSize: 2,
    criticalCount: 2,
    achievedAlpha: 0.01,
    power: 0.09,
    meetsTarget: true,
  });
  assert.deepEqual(firstMeeting, rows[1]);

  const lowerAlpha = analyzeDesign({ ...inputs, alpha: '0.009999999999' });
  assert.equal(lowerAlpha.rows[1].criticalCount, null);
  assert.equal(lowerAlpha.firstMeeting, null);
  const higherTarget = analyzeDesign({ ...inputs, targetPower: '0.090000000001' });
  assert.equal(higherTarget.rows[1].meetsTarget, false);
  assert.equal(higherTarget.firstMeeting, null);
});

test('allows lower-tail binomial equality using the failure probabilities', () => {
  const { firstMeeting } = analyzeDesign({
    model: 'binomial',
    direction: 'less',
    nullValue: 0.9,
    alternativeValue: 0.7,
    alpha: 0.01,
    targetPower: 0.09,
    maxSampleSize: 2,
  });

  // P(X = 0) is (1 - p)^2, giving the exact probabilities 1/100 and 9/100.
  assert.deepEqual(firstMeeting, {
    sampleSize: 2,
    criticalCount: 0,
    achievedAlpha: 0.01,
    power: 0.09,
    meetsTarget: true,
  });
});

test('allows upper-tail hypergeometric equality for a two-item draw', () => {
  const { firstMeeting } = analyzeDesign({
    model: 'hypergeometric',
    direction: 'greater',
    nullValue: 1,
    alternativeValue: 2,
    populationSize: 5,
    alpha: '0.4',
    targetPower: '0.7',
    maxSampleSize: 2,
  });

  // Four of the ten unordered pairs meet the cutoff under H0, and seven under H1.
  assert.deepEqual(firstMeeting, {
    sampleSize: 2,
    criticalCount: 1,
    achievedAlpha: 0.4,
    power: 0.7,
    meetsTarget: true,
  });
});

test('allows lower-tail hypergeometric equality for a two-item draw', () => {
  const { firstMeeting } = analyzeDesign({
    model: 'hypergeometric',
    direction: 'less',
    nullValue: 4,
    alternativeValue: 3,
    populationSize: 5,
    alpha: '0.4',
    targetPower: '0.7',
    maxSampleSize: 2,
  });

  // The rejection event is finding a failure in the pair. It covers 4 or 7 of 10 pairs.
  assert.deepEqual(firstMeeting, {
    sampleSize: 2,
    criticalCount: 1,
    achievedAlpha: 0.4,
    power: 0.7,
    meetsTarget: true,
  });
});

test('includes a finite-population cutoff exactly at alpha for a rare event', () => {
  const { rows } = analyzeDesign({
    model: 'hypergeometric',
    direction: 'greater',
    nullValue: 1,
    alternativeValue: 300,
    populationSize: 1_000_000,
    alpha: '0.000005',
    targetPower: '0.8',
    maxSampleSize: 6,
  });

  // Under H0, finding the unique marked item has exact probability n/N.
  assert.equal(rows[4].criticalCount, 1);
  assert.equal(rows[4].achievedAlpha, 0.000005);
  assert.equal(rows[5].criticalCount, 2);
  assert.equal(rows[5].achievedAlpha, 0);
});

test('does not treat a power that rounds to one as an exact guarantee', () => {
  const { rows, firstMeeting } = analyzeDesign({
    model: 'binomial',
    direction: 'greater',
    nullValue: '0',
    alternativeValue: '0.999999999999',
    alpha: '0.05',
    targetPower: '1',
    maxSampleSize: 2,
  });

  // Zero successes has probability 10^-24 under H1. Display precision hides that tail.
  assert.equal(rows[1].criticalCount, 1);
  assert.equal(rows[1].power, 1);
  assert.equal(rows[1].powerRoundedToEndpoint, true);
  assert.equal(rows[1].meetsTarget, false);
  assert.equal(firstMeeting, null);
});

test('rounds powers just below one to the nearest binary64 value', () => {
  for (const [alternativeValue, maxSampleSize] of [['0.499', 54], ['0.9', 16]]) {
    const { rows, firstMeeting } = analyzeDesign({
      model: 'binomial',
      direction: 'greater',
      nullValue: '0',
      alternativeValue,
      alpha: '0.05',
      targetPower: '1',
      maxSampleSize,
    });

    assert.deepEqual(rows.at(-1), {
      sampleSize: maxSampleSize,
      criticalCount: 1,
      achievedAlpha: 0,
      power: 0.9999999999999999,
      meetsTarget: false,
    });
    assert.equal(firstMeeting, null);
  }
});

test('rounds the midpoint below one toward the even significand', () => {
  const { rows } = analyzeDesign({
    model: 'binomial',
    direction: 'greater',
    nullValue: '0',
    alternativeValue: '0.5',
    alpha: '0.05',
    targetPower: '1',
    maxSampleSize: 54,
  });

  // Exact powers at n = 53 and n = 54 are 1 - 2^-53 and 1 - 2^-54.
  assert.equal(rows[52].power, 0.9999999999999999);
  assert.equal(rows[52].powerRoundedToEndpoint, undefined);
  assert.equal(rows[53].power, 1);
  assert.equal(rows[53].powerRoundedToEndpoint, true);
  assert.equal(rows[53].meetsTarget, false);
});

test('ranks candidates by exact power after their reported power rounds to one', () => {
  for (const [alternativeValue, maxSampleSize] of [['0.5', 100], ['0.999999999999', 3]]) {
    const { rows, firstMeeting, bestPower } = analyzeDesign({
      model: 'binomial',
      direction: 'greater',
      nullValue: '0',
      alternativeValue,
      alpha: '0.05',
      targetPower: '1',
      maxSampleSize,
    });

    // The rejection cutoff is one, so the exact power is 1 - (1 - p)^n.
    assert.equal(firstMeeting, null);
    assert.equal(rows.at(-2).power, 1);
    assert.equal(rows.at(-1).power, 1);
    assert.equal(bestPower, rows.at(-1));
    assert.equal(bestPower.powerRoundedToEndpoint, true);
  }
});

test('keeps the earliest sample size on an exact power tie', () => {
  const { rows, firstMeeting, bestPower } = analyzeDesign({
    model: 'binomial',
    direction: 'greater',
    nullValue: '0',
    alternativeValue: '1',
    alpha: '0.05',
    targetPower: '1',
    maxSampleSize: 3,
  });

  assert.equal(firstMeeting, rows[0]);
  assert.equal(bestPower, rows[0]);
  assert.equal(bestPower.powerRoundedToEndpoint, undefined);
});

const validBinomial = {
  model: 'binomial',
  direction: 'greater',
  nullValue: 0.2,
  alternativeValue: 0.4,
  alpha: 0.05,
  targetPower: 0.8,
  maxSampleSize: 10,
};
const validHypergeometric = {
  ...validBinomial,
  model: 'hypergeometric',
  nullValue: 3,
  alternativeValue: 7,
  populationSize: 20,
};

test('identifies the offending field when the supplied design is invalid', () => {
  const invalidFields = [
    ['alternativeValue', { alternativeValue: '0.10' }],
    ['alpha', { alpha: '1' }],
    ['maxSampleSize', { maxSampleSize: '501' }],
  ];
  for (const [field, changes] of invalidFields) {
    assert.throws(() => analyzeDesign({ ...validBinomial, ...changes }), { name: 'RangeError', field });
  }
});

const invalidCases = [
  ['unknown model', validBinomial, { model: 'poisson' }],
  ['unknown direction', validBinomial, { direction: 'two-sided' }],
  ['empty probability', validBinomial, { nullValue: '' }],
  ['negative probability', validBinomial, { nullValue: '-0.1' }],
  ['probability above one', validBinomial, { alternativeValue: 1.1 }],
  ['non-finite probability', validBinomial, { nullValue: NaN }],
  ['more than 12 decimal places', validBinomial, { nullValue: '0.2000000000001' }],
  ['equal null and alternative', validBinomial, { alternativeValue: 0.2 }],
  ['alternative on the wrong side', validBinomial, { direction: 'less' }],
  ['zero alpha', validBinomial, { alpha: 0 }],
  ['unit alpha', validBinomial, { alpha: 1 }],
  ['zero target power', validBinomial, { targetPower: 0 }],
  ['target power above one', validBinomial, { targetPower: 1.01 }],
  ['zero search bound', validBinomial, { maxSampleSize: 0 }],
  ['fractional search bound', validBinomial, { maxSampleSize: 1.5 }],
  ['search bound above 500', validBinomial, { maxSampleSize: 501 }],
  ['sample larger than population', validHypergeometric, { maxSampleSize: 21 }],
  ['fractional population size', validHypergeometric, { populationSize: 20.5 }],
  ['population above one million', validHypergeometric, { populationSize: 1_000_001 }],
  ['fractional marked count', validHypergeometric, { nullValue: 3.5 }],
  ['marked count above population size', validHypergeometric, { alternativeValue: 21 }],
  ['negative marked count', validHypergeometric, { nullValue: -1 }],
];

for (const [name, validInputs, changes] of invalidCases) {
  test(`rejects ${name}`, () => {
    assert.throws(() => analyzeDesign({ ...validInputs, ...changes }));
  });
}

function readFixture(name) {
  const contents = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
  const [header, ...records] = contents.trim().split(/\r?\n/);
  const fields = header.split(',');
  return records.map((record) => {
    const values = record.split(',');
    assert.equal(values.length, fields.length, `Invalid record in ${name}: ${record}`);
    return Object.fromEntries(fields.map((field, index) => [field, values[index]]));
  });
}

function assertProbability(actual, expected, label) {
  if (expected === 0 || expected === 1) {
    assert.equal(actual, expected, label);
    return;
  }
  // R's upper phyper tail can lose absolute precision for rare outcomes.
  const tolerance = 1e-15 + 2e-12 * expected;
  assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} vs ${expected}`);
}

const fixtureCases = readFixture('design-cases.csv');
const fixtureRows = readFixture('r-reference.csv');

for (const { case: name, populationSize, maxSampleSize, ...inputs } of fixtureCases) {
  test(`agrees with the R reference for ${name}`, () => {
    const design = { ...inputs, maxSampleSize: Number(maxSampleSize) };
    if (populationSize !== '') {
      design.populationSize = Number(populationSize);
    }
    const expected = fixtureRows.filter((row) => row.case === name);
    const { rows, firstMeeting } = analyzeDesign(design);

    assert.equal(expected.length, design.maxSampleSize, 'Incomplete reference fixture');
    assert.equal(rows.length, expected.length);
    for (const [index, row] of rows.entries()) {
      const reference = expected[index];
      const label = `n = ${reference.sampleSize}`;
      const cutoff = reference.criticalCount === '' ? null : Number(reference.criticalCount);
      assert.equal(row.sampleSize, Number(reference.sampleSize), `${label} sample size`);
      assert.equal(row.criticalCount, cutoff, `${label} critical count`);
      assertProbability(row.achievedAlpha, Number(reference.achievedAlpha), `${label} achieved alpha`);
      assertProbability(row.power, Number(reference.power), `${label} power`);
      assert.equal(row.meetsTarget, reference.meetsTarget === 'TRUE', `${label} meets target`);
    }

    const firstIndex = expected.findIndex((row) => row.meetsTarget === 'TRUE');
    assert.deepEqual(firstMeeting, firstIndex === -1 ? null : rows[firstIndex]);
  });
}

test('includes the supported sample size limit in the search', () => {
  const { rows, firstMeeting } = analyzeDesign({
    ...validBinomial,
    nullValue: 0,
    alternativeValue: 1,
    maxSampleSize: 500,
  });

  assert.equal(rows.length, 500);
  assert.equal(firstMeeting.sampleSize, 1);
  assert.deepEqual(rows.at(-1), {
    sampleSize: 500,
    criticalCount: 1,
    achievedAlpha: 0,
    power: 1,
    meetsTarget: true,
  });
});

test('includes a one-item census with disjoint null and alternative counts', () => {
  const { rows, firstMeeting } = analyzeDesign({
    ...validHypergeometric,
    nullValue: 0,
    alternativeValue: 1,
    populationSize: 1,
    maxSampleSize: 1,
  });

  assert.deepEqual(rows, [{
    sampleSize: 1,
    criticalCount: 1,
    achievedAlpha: 0,
    power: 1,
    meetsTarget: true,
  }]);
  assert.deepEqual(firstMeeting, rows[0]);
});
