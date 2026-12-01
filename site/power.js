export const MAX_SAMPLE_SIZE = 500;
export const MAX_POPULATION_SIZE = 1_000_000;

function integer(value, name, min, max) {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    value = Number(value);
  }
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function decimal(value, name) {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) {
    const fixed = value.toFixed(12);
    if (Number(fixed) === value) value = fixed;
  }
  const match = typeof value === "string"
    && /^(?:(0|1)(?:\.(\d{0,12}))?|\.(\d{1,12}))$/.exec(value.trim());
  if (!match) {
    throw new RangeError(`${name} must be a decimal from 0 to 1 with at most 12 decimal places.`);
  }
  const fraction = match[2] ?? match[3] ?? "";
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(match[1] ?? "0") * denominator + BigInt(fraction || "0");
  if (numerator > denominator) {
    throw new RangeError(`${name} must be between 0 and 1.`);
  }
  let a = denominator;
  let b = numerator;
  while (b !== 0n) [a, b] = [b, a % b];
  return { numerator: numerator / a, denominator: denominator / a };
}

function compare(left, right) {
  return left.numerator * right.denominator - right.numerator * left.denominator;
}

function complement({ numerator, denominator }) {
  return { numerator: denominator - numerator, denominator };
}

function choose(population, count) {
  const size = Math.min(count, population - count);
  let result = 1n;
  for (let i = 1; i <= size; ++i) {
    result = result * BigInt(population - size + i) / BigInt(i);
  }
  return result;
}

// Every mass is an integer weight on a common denominator. The adjacent
// weight ratios are exact divisions after multiplying their numerators.
function binomial(n, { numerator: success, denominator: base }) {
  if (success === 0n) {
    return { min: 0, max: 0, denominator: 1n, topWeight: 1n };
  }
  if (success === base) {
    return { min: n, max: n, denominator: 1n, topWeight: 1n };
  }
  const failure = base - success;
  return {
    min: 0,
    max: n,
    denominator: base ** BigInt(n),
    topWeight: success ** BigInt(n),
    stepDown: (weight, count) =>
      weight * BigInt(count) * failure / (BigInt(n - count + 1) * success),
  };
}

function hypergeometric(n, population, successes, denominator) {
  const failures = population - successes;
  const max = Math.min(n, successes);
  return {
    min: Math.max(0, n - failures),
    max,
    denominator,
    topWeight: choose(successes, max) * choose(failures, n - max),
    stepDown: (weight, count) => {
      const drawnFailures = n - count;
      return weight * BigInt(count) * BigInt(failures - drawnFailures)
        / (BigInt(successes - count + 1) * BigInt(drawnFailures + 1));
    },
  };
}

function upperRule(n, distribution, alpha) {
  const { min, max, denominator, topWeight, stepDown } = distribution;
  const limit = alpha.numerator * denominator;
  let weight = topWeight;
  let tail = 0n;
  for (let count = max; count >= min; --count) {
    if ((tail + weight) * alpha.denominator > limit) {
      return { criticalCount: count < n ? count + 1 : null, tail };
    }
    tail += weight;
    if (count > min) weight = stepDown(weight, count);
  }
  throw new Error("The null distribution weights did not sum to one.");
}

function upperTail(criticalCount, { min, max, denominator, topWeight, stepDown }) {
  if (criticalCount === null || criticalCount > max) return 0n;
  if (criticalCount <= min) return denominator;
  let weight = topWeight;
  let tail = weight;
  for (let count = max; count > criticalCount; --count) {
    weight = stepDown(weight, count);
    tail += weight;
  }
  return tail;
}

function leadingBits(value) {
  const shift = Math.max(0, value.toString(2).length - 54);
  return [Number(value >> BigInt(shift)), shift];
}

// Convert only for presentation, avoiding Infinity / Infinity for large weights.
function asNumber(numerator, denominator) {
  if (numerator === 0n) return 0;
  if (numerator === denominator) return 1;
  const [top, topShift] = leadingBits(numerator);
  const [bottom, bottomShift] = leadingBits(denominator);
  const exponent = topShift - bottomShift;
  const mantissa = top / bottom;
  if (exponent < -1022) {
    return (mantissa * 2 ** (exponent + 1022)) * 2 ** -1022;
  }
  return mantissa * 2 ** exponent;
}

/**
 * Evaluate inclusive, nonrandomized one-sided rejection rules for n = 1..max.
 * Pass decimal strings to preserve the intended alpha, power and probabilities.
 */
export function analyzeDesign({
  model, direction, nullValue, alternativeValue, populationSize, alpha, targetPower, maxSampleSize,
}) {
  if (model !== "binomial" && model !== "hypergeometric") {
    throw new RangeError("Choose a binomial or hypergeometric model.");
  }
  if (direction !== "greater" && direction !== "less") {
    throw new RangeError("Choose a greater or less alternative.");
  }
  const reverse = direction === "less";
  const finiteLot = model === "hypergeometric";
  const population = finiteLot
    ? integer(populationSize, "Lot size", 1, MAX_POPULATION_SIZE)
    : null;
  const maxN = integer(maxSampleSize, "Maximum sample size", 1,
    finiteLot ? Math.min(population, MAX_SAMPLE_SIZE) : MAX_SAMPLE_SIZE);
  const level = decimal(alpha, "Alpha");
  const target = decimal(targetPower, "Target power");
  if (level.numerator === 0n || level.numerator === level.denominator) {
    throw new RangeError("Alpha must be strictly between 0 and 1.");
  }
  if (target.numerator === 0n) throw new RangeError("Target power must be greater than 0.");

  let nullDistribution;
  let alternativeDistribution;
  if (finiteLot) {
    let nullCount = integer(nullValue, "Null success count", 0, population);
    let alternativeCount = integer(alternativeValue, "Alternative success count", 0, population);
    if (reverse) {
      nullCount = population - nullCount;
      alternativeCount = population - alternativeCount;
    }
    if (alternativeCount <= nullCount) {
      throw new RangeError("The alternative success count must follow the chosen direction.");
    }
    nullDistribution = (n, denominator) => hypergeometric(n, population, nullCount, denominator);
    alternativeDistribution = (n, denominator) =>
      hypergeometric(n, population, alternativeCount, denominator);
  } else {
    let nullRate = decimal(nullValue, "Null success probability");
    let alternativeRate = decimal(alternativeValue, "Alternative success probability");
    if (reverse) {
      nullRate = complement(nullRate);
      alternativeRate = complement(alternativeRate);
    }
    if (compare(alternativeRate, nullRate) <= 0n) {
      throw new RangeError("The alternative success probability must follow the chosen direction.");
    }
    nullDistribution = (n) => binomial(n, nullRate);
    alternativeDistribution = (n) => binomial(n, alternativeRate);
  }

  const rows = [];
  for (let n = 1; n <= maxN; ++n) {
    const sharedDenominator = finiteLot ? choose(population, n) : undefined;
    const underNull = nullDistribution(n, sharedDenominator);
    const underAlternative = alternativeDistribution(n, sharedDenominator);
    const { criticalCount, tail } = upperRule(n, underNull, level);
    const powerWeight = upperTail(criticalCount, underAlternative);
    rows.push({
      sampleSize: n,
      criticalCount: reverse && criticalCount !== null ? n - criticalCount : criticalCount,
      achievedAlpha: asNumber(tail, underNull.denominator),
      power: asNumber(powerWeight, underAlternative.denominator),
      meetsTarget: powerWeight * target.denominator >= target.numerator * underAlternative.denominator,
    });
  }
  return { rows, firstMeeting: rows.find((row) => row.meetsTarget) ?? null };
}
