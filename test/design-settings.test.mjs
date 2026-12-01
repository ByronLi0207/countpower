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
  assert.deepEqual(JSON.parse(stringifyDesignSettings(design)), { schemaVersion: 1, ...expected });
});

test("saved binomial settings omit the unused population field", () => {
  const encoded = stringifyDesignSettings({ ...binomial, populationSize: null });

  assert.deepEqual(JSON.parse(encoded), { schemaVersion: 1, ...binomial });
  assert.deepEqual(parseDesignSettings(encoded), binomial);
});

test("the parser accepts version one and legacy files and rejects unsupported versions", () => {
  const legacy = JSON.stringify(binomial);
  assert.deepEqual(parseDesignSettings(legacy), binomial);
  assert.deepEqual(parseDesignSettings(`{"schemaVersion":10e-1,${legacy.slice(1)}`), binomial);

  for (const version of ['"1"', "null", "2", "1.000000000000000001"]) {
    assert.throws(() => parseDesignSettings(`{"schemaVersion":${version},${legacy.slice(1)}`), /schema version/i);
  }
});

test("a single leading UTF-8 byte-order mark is accepted before validating JSON", () => {
  const json = stringifyDesignSettings(binomial);
  const withBom = "\uFEFF" + json;
  assert.deepEqual(parseDesignSettings(withBom), binomial);

  assert.throws(() => parseDesignSettings("\uFEFF" + withBom), SyntaxError);
  assert.throws(() => parseDesignSettings(" " + withBom), SyntaxError);
  assert.throws(() => parseDesignSettings(withBom.replace('"0.05"', "0.050000000000000001")), {
    name: "RangeError", field: "alpha",
  });
});

test("the parser rejects duplicate top-level keys, including escaped aliases", () => {
  const settings = JSON.stringify(binomial);

  assert.throws(() => parseDesignSettings(`{"alpha":0.1,${settings.slice(1)}`), /duplicate.*alpha/i);
  assert.throws(() => parseDesignSettings(String.raw`{"\u0061lpha":0.1,${settings.slice(1)}`), /duplicate.*alpha/i);
  assert.throws(() => parseDesignSettings(`{"schemaVersion":1,"schemaVersion":1,${settings.slice(1)}`),
    /duplicate.*schemaVersion/i);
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

test("numeric settings normalize supported exponent forms and insignificant trailing zeros", () => {
  const text = JSON.stringify(binomial).replace('"0.05"', "5.000000000000000000e-2").replace("120", "12.000E1");

  assert.deepEqual(parseDesignSettings(text), binomial);
});

test("numeric probability tokens are checked before binary rounding or underflow", () => {
  const text = JSON.stringify(binomial);
  for (const [quotedValue, invalidToken, field] of [
    ['"0.05"', "0.050000000000000001", "alpha"],
    ['"0.80"', "1.000000000000000001", "targetPower"],
    ['"0.20"', "1e-999999999999999999999", "nullValue"],
    ['"0.20"', "-1e-999999999999999999999", "nullValue"],
    ['"0.20"', "1e+999999999999999999999", "nullValue"],
  ]) {
    assert.throws(() => parseDesignSettings(text.replace(quotedValue, invalidToken)), { name: "RangeError", field });
  }
});

test("an integer token must be integral before binary rounding", () => {
  const text = JSON.stringify(binomial).replace("120", "120.000000000000000001");

  assert.throws(() => parseDesignSettings(text), { name: "RangeError", field: "maxSampleSize" });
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
