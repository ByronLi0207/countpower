import assert from "node:assert/strict";
import test from "node:test";
import { parseDesignSettings, stringifyDesignSettings } from "../site/design-settings.js";

const binomial = {
  model: "binomial", direction: "greater", nullValue: "0.20", alternativeValue: "0.40",
  alpha: "0.05", targetPower: "0.80", maxSampleSize: 120,
};

test("saved design settings preserve decimal strings and canonicalize finite-lot integers", () => {
  const design = {
    model: "hypergeometric", direction: "less", populationSize: "0060", nullValue: "018",
    alternativeValue: "08", alpha: " .050 ", targetPower: "0.80", maxSampleSize: "045",
  };
  const expected = {
    model: "hypergeometric", direction: "less", populationSize: 60, nullValue: 18,
    alternativeValue: 8, alpha: ".050", targetPower: "0.80", maxSampleSize: 45,
  };

  assert.deepEqual(parseDesignSettings(JSON.stringify(design)), expected);
  assert.deepEqual(JSON.parse(stringifyDesignSettings(design)), expected);
});

test("saved binomial settings omit the unused population field", () => {
  const encoded = stringifyDesignSettings({ ...binomial, populationSize: null });

  assert.deepEqual(JSON.parse(encoded), binomial);
  assert.deepEqual(parseDesignSettings(encoded), binomial);
});

test("numeric probabilities in older settings become plain decimal strings", () => {
  const legacy = { ...binomial, nullValue: 0, alternativeValue: 0.4, alpha: 1e-12, targetPower: 0.8 };

  assert.deepEqual(parseDesignSettings(JSON.stringify(legacy)), {
    ...binomial, nullValue: "0", alternativeValue: "0.4", alpha: "0.000000000001", targetPower: "0.8",
  });
  assert.throws(() => parseDesignSettings(JSON.stringify({ ...legacy, alpha: 1e-13 })), {
    name: "RangeError", field: "alpha",
  });
});

test("a saved design must pass engine validation before it can be opened", () => {
  const badDirection = { ...binomial, direction: "less" };

  assert.throws(() => parseDesignSettings(JSON.stringify(badDirection)), {
    name: "RangeError", field: "alternativeValue",
  });
  assert.throws(() => stringifyDesignSettings({ ...binomial, targetPower: null }), {
    name: "RangeError", field: "targetPower",
  });
});
