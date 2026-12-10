import { MAX_POPULATION_SIZE, validateDesignSettings } from "./power.js";

const SCHEMA_VERSION = 1;
const DECIMAL_PLACES = 12;
const INTEGER_DIGITS = String(MAX_POPULATION_SIZE).length;
const commonFields = ["model", "direction", "nullValue", "alternativeValue", "alpha", "targetPower", "maxSampleSize"];
const finiteFields = [...commonFields, "populationSize"];

function decimalText(value) {
  if (typeof value === "string") return value.trim();
  return value.toFixed(DECIMAL_PLACES).replace(/0+$/, "").replace(/\.$/, "");
}

function requireSettingsObject(settings) {
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    throw new TypeError("The settings file must contain a JSON object.");
  }
}

function normalizeSettings(settings, forExport = false) {
  const { model, direction, populationSize, nullValue, alternativeValue, alpha, targetPower, maxSampleSize } = settings;
  const finiteLot = model === "hypergeometric";
  const fields = finiteLot ? finiteFields : commonFields;
  for (const key of fields) {
    if (!Object.hasOwn(settings, key)) throw new TypeError(`Missing required design setting ${JSON.stringify(key)}.`);
  }
  for (const key of Object.keys(settings)) {
    if (forExport && model === "binomial" && key === "populationSize" && populationSize === null) continue;
    if (!fields.includes(key)) throw new TypeError(`Unknown design setting ${JSON.stringify(key)}.`);
  }
  validateDesignSettings(settings);

  return {
    model,
    direction,
    ...(finiteLot ? { populationSize: Number(populationSize) } : {}),
    nullValue: finiteLot ? Number(nullValue) : decimalText(nullValue),
    alternativeValue: finiteLot ? Number(alternativeValue) : decimalText(alternativeValue),
    alpha: decimalText(alpha),
    targetPower: decimalText(targetPower),
    maxSampleSize: Number(maxSampleSize),
  };
}

// JSON.parse has already validated the grammar. Scan the original source for
// decoded top-level keys and numeric spellings that JSON.parse would discard.
function readTopLevelTokens(text) {
  const fields = new Map();
  let depth = 0;
  let key;
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|[{}\[\],]/g)) {
    if (token === "{" || token === "[") depth += 1;
    else if (token === "}" || token === "]") depth -= 1;
    else if (depth === 1) {
      if (token === ",") key = undefined;
      else if (key === undefined) {
        key = JSON.parse(token);
        if (fields.has(key)) throw new TypeError(`Duplicate design setting ${JSON.stringify(key)}.`);
        fields.set(key, undefined);
      } else if (token[0] !== '"') {
        fields.set(key, token);
      }
    }
  }
  return fields;
}

// The engine validates ranges and relationships. Return null for a token it
// cannot represent, and bound the expansion before allocating any zero padding.
function exactNumericText(token, maxDecimalPlaces, maxIntegerDigits) {
  const [mantissa, exponent = "0"] = token.split(/[eE]/);
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = (whole + fraction).replace(/^0+/, "");
  if (!digits) return "0";

  let significantLength = digits.length;
  while (digits[significantLength - 1] === "0") significantLength -= 1;
  const point = digits.length - fraction.length + Number(exponent);
  const places = significantLength - point;
  if (mantissa[0] === "-" || places > maxDecimalPlaces || point > maxIntegerDigits) return null;

  const significant = digits.slice(0, significantLength);
  if (point <= 0) return "0." + "0".repeat(-point) + significant;
  if (places <= 0) return significant + "0".repeat(-places);
  return significant.slice(0, point) + "." + significant.slice(point);
}

export function parseWholeCount(text) {
  const token = text.trim();
  if (/^0(?:x[\da-f]+|o[0-7]+|b[01]+)$/i.test(token)) return Number(token);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(token)) return null;
  const exact = exactNumericText(token.replace(/^\+/, ""), 0, INTEGER_DIGITS);
  return exact === null ? null : Number(exact);
}

export function parseDesignSettings(text) {
  const source = typeof text === "string" ? text.replace(/^\uFEFF/, "") : text;
  const settings = JSON.parse(source);
  requireSettingsObject(settings);
  const fields = readTopLevelTokens(source);
  if (fields.has("schemaVersion")) {
    const version = fields.get("schemaVersion");
    if (version === undefined || exactNumericText(version, 0, INTEGER_DIGITS) !== String(SCHEMA_VERSION)) {
      throw new TypeError(`Unsupported design schema version. Use ${SCHEMA_VERSION}.`);
    }
    delete settings.schemaVersion;
  }
  const finiteLot = settings.model === "hypergeometric";
  const integers = finiteLot ? ["maxSampleSize", "populationSize", "nullValue", "alternativeValue"] : ["maxSampleSize"];
  const probabilities = finiteLot ? ["alpha", "targetPower"] : ["alpha", "targetPower", "nullValue", "alternativeValue"];
  for (const key of integers) {
    const literal = fields.get(key);
    if (literal !== undefined) settings[key] = exactNumericText(literal, 0, INTEGER_DIGITS);
  }
  for (const key of probabilities) {
    const literal = fields.get(key);
    if (literal !== undefined) settings[key] = exactNumericText(literal, DECIMAL_PLACES, 1);
  }
  return normalizeSettings(settings);
}

export function stringifyDesignSettings(settings) {
  requireSettingsObject(settings);
  return JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...normalizeSettings(settings, true) }, null, 2) + "\n";
}
