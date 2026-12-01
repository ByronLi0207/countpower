export const FINITE_LOT_PRESET = Object.freeze({
  model: "hypergeometric",
  direction: "greater",
  populationSize: 120,
  nullValue: 12,
  alternativeValue: 24,
  alpha: "0.05",
  targetPower: "0.80",
  maxSampleSize: 120,
});

export const BINOMIAL_PRESET = Object.freeze({
  model: "binomial",
  direction: "greater",
  nullValue: "0.20",
  alternativeValue: "0.40",
  alpha: "0.05",
  targetPower: "0.80",
  maxSampleSize: 120,
});
