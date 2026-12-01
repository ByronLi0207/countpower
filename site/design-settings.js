import { validateDesignSettings } from "./power.js";

const commonFields = ["model", "direction", "nullValue", "alternativeValue", "alpha", "targetPower", "maxSampleSize"];
const finiteFields = [...commonFields, "populationSize"];

function decimalText(value) {
  if (typeof value === "string") return value.trim();
  return value.toFixed(12).replace(/0+$/, "").replace(/\.$/, "");
}

function normalizeSettings(settings, forExport = false) {
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    throw new TypeError("The settings file must contain a JSON object.");
  }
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

export function parseDesignSettings(text) {
  return normalizeSettings(JSON.parse(text));
}

export function stringifyDesignSettings(settings) {
  return JSON.stringify(normalizeSettings(settings, true), null, 2) + "\n";
}
