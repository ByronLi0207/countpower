export const ENGINE_VERSION = "0.2.2";
export const MAX_SAMPLE_SIZE = 500;
export const MAX_POPULATION_SIZE = 1_000_000;
export const MAX_ACCEPTANCE_SAMPLE_SIZE = 5_000;
export const DEFAULT_ACCEPTANCE_ALPHA = "0.05";
export const DEFAULT_ACCEPTANCE_BETA = "0.10";

function inputError(field, message) {
  return Object.assign(new RangeError(message), { field });
}

function integer(value, field, name, min, max) {
  if (typeof value === "string" && /^\d+$/.test(value.trim())) {
    value = Number(value);
  }
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw inputError(field, `${name} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function decimal(value, field, name, hint = "") {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1) {
    const fixed = value.toFixed(12);
    if (Number(fixed) === value) value = fixed;
  }
  const match = typeof value === "string"
    && /^(?:(0|1)(?:\.(\d{0,12}))?|\.(\d{1,12}))$/.exec(value.trim());
  if (!match) {
    throw inputError(field, `${name} must be a decimal from 0 to 1 with at most 12 decimal places.${hint}`);
  }
  const fraction = match[2] ?? match[3] ?? "";
  const denominator = 10n ** BigInt(fraction.length);
  const numerator = BigInt(match[1] ?? "0") * denominator + BigInt(fraction || "0");
  if (numerator > denominator) {
    throw inputError(field, `${name} must be between 0 and 1.${hint}`);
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

// Round the exact probability to binary64 for presentation.
function asNumber(numerator, denominator) {
  if (numerator === 0n) return 0;
  if (numerator === denominator) return 1;

  let exponent = numerator.toString(2).length - denominator.toString(2).length;
  if ((numerator << BigInt(-exponent)) < denominator) --exponent;

  // Scale to the spacing of adjacent binary64 values, including subnormals.
  const spacingExponent = Math.max(exponent - 52, -1074);
  const scaledNumerator = numerator << BigInt(-spacingExponent);
  let significand = scaledNumerator / denominator;
  const twiceRemainder = 2n * (scaledNumerator % denominator);
  if (twiceRemainder > denominator
      || (twiceRemainder === denominator && significand % 2n === 1n)) {
    ++significand;
  }
  return Number(significand) * 2 ** spacingExponent;
}

function roundedToEndpoint(value, numerator, denominator) {
  return (value === 0 && numerator !== 0n) || (value === 1 && numerator !== denominator);
}

function prepareDesign({
  model, direction, nullValue, alternativeValue, populationSize, alpha, targetPower, maxSampleSize,
}) {
  if (model !== "binomial" && model !== "hypergeometric") {
    throw inputError("model", "Choose a binomial or hypergeometric model.");
  }
  if (direction !== "greater" && direction !== "less") {
    throw inputError("direction", "Choose a greater or less alternative.");
  }
  const reverse = direction === "less";
  const finiteLot = model === "hypergeometric";
  const population = finiteLot
    ? integer(populationSize, "populationSize", "Population size", 1, MAX_POPULATION_SIZE)
    : null;
  const maxN = integer(maxSampleSize, "maxSampleSize", "Maximum sample size", 1,
    finiteLot ? Math.min(population, MAX_SAMPLE_SIZE) : MAX_SAMPLE_SIZE);
  const level = decimal(alpha, "alpha", "Significance level");
  const target = decimal(targetPower, "targetPower", "Target power");
  if (level.numerator === 0n || level.numerator === level.denominator) {
    throw inputError("alpha", "Significance level must be strictly between 0 and 1.");
  }
  if (target.numerator === 0n) throw inputError("targetPower", "Target power must be greater than 0.");

  const relation = reverse ? "less" : "greater";
  let nullDistribution;
  let alternativeDistribution;
  if (finiteLot) {
    let nullCount = integer(nullValue, "nullValue", "Null count", 0, population);
    let alternativeCount = integer(alternativeValue, "alternativeValue", "Alternative count", 0, population);
    if (reverse) {
      nullCount = population - nullCount;
      alternativeCount = population - alternativeCount;
    }
    if (alternativeCount === nullCount) {
      throw inputError("alternativeValue", "The alternative count must differ from the null count.");
    }
    if (alternativeCount < nullCount) {
      throw inputError("alternativeValue", `The alternative count must be ${relation} than the null count.`);
    }
    nullDistribution = (n, denominator) => hypergeometric(n, population, nullCount, denominator);
    alternativeDistribution = (n, denominator) =>
      hypergeometric(n, population, alternativeCount, denominator);
  } else {
    let nullRate = decimal(nullValue, "nullValue", "Null probability");
    let alternativeRate = decimal(alternativeValue, "alternativeValue", "Alternative probability");
    if (reverse) {
      nullRate = complement(nullRate);
      alternativeRate = complement(alternativeRate);
    }
    const comparison = compare(alternativeRate, nullRate);
    if (comparison === 0n) {
      throw inputError("alternativeValue", "The alternative probability must differ from the null probability.");
    }
    if (comparison < 0n) {
      throw inputError("alternativeValue", `The alternative probability must be ${relation} than the null probability.`);
    }
    nullDistribution = (n) => binomial(n, nullRate);
    alternativeDistribution = (n) => binomial(n, alternativeRate);
  }
  return { reverse, finiteLot, population, maxN, level, target, nullDistribution, alternativeDistribution };
}

/** Validate design inputs without evaluating the sample-size scan. */
export function validateDesignSettings(settings) {
  prepareDesign(settings);
}

/**
 * Evaluate inclusive, nonrandomized one-sided rejection rules for n = 1..max.
 * Pass decimal strings to preserve the intended alpha, power and probabilities.
 * Best power uses exact comparisons and keeps the earliest sample size on a tie.
 */
export function analyzeDesign(settings, { includeAlphaComparison = false } = {}) {
  const { reverse, finiteLot, population, maxN, level, target, nullDistribution, alternativeDistribution } =
    prepareDesign(settings);
  const rows = [];
  let bestPower = null;
  let bestPowerFraction = null;
  for (let n = 1; n <= maxN; ++n) {
    const sharedDenominator = finiteLot ? choose(population, n) : undefined;
    const underNull = nullDistribution(n, sharedDenominator);
    const underAlternative = alternativeDistribution(n, sharedDenominator);
    const { criticalCount, tail } = upperRule(n, underNull, level);
    const powerFraction = {
      numerator: upperTail(criticalCount, underAlternative),
      denominator: underAlternative.denominator,
    };
    const achievedAlpha = asNumber(tail, underNull.denominator);
    const power = asNumber(powerFraction.numerator, powerFraction.denominator);
    const row = {
      sampleSize: n,
      criticalCount: reverse && criticalCount !== null ? n - criticalCount : criticalCount,
      achievedAlpha,
      power,
      meetsTarget: compare(powerFraction, target) >= 0n,
    };
    if (includeAlphaComparison) {
      row.achievedAlphaBelowNominal = tail * level.denominator < level.numerator * underNull.denominator;
    }
    if (roundedToEndpoint(achievedAlpha, tail, underNull.denominator)) {
      row.achievedAlphaRoundedToEndpoint = true;
    }
    if (roundedToEndpoint(power, powerFraction.numerator, powerFraction.denominator)) {
      row.powerRoundedToEndpoint = true;
    }
    if (!bestPowerFraction || compare(powerFraction, bestPowerFraction) > 0n) {
      bestPowerFraction = powerFraction;
      bestPower = row;
    }
    rows.push(row);
  }
  return { rows, firstMeeting: rows.find((row) => row.meetsTarget) ?? null, bestPower };
}

function acceptanceRisk(value, field, name) {
  const risk = decimal(value, field, name);
  if (risk.numerator === 0n || risk.numerator === risk.denominator) {
    throw inputError(field, `${name} must be strictly between 0 and 1.`);
  }
  return risk;
}

// For a fixed cutoff, drawing one more item removes from the CDF only
// the samples that were exactly at the cutoff and draw a defective item.
function binomialAcceptanceCdf({ numerator: defective, denominator: base }) {
  const sound = base - defective;
  return {
    denominator: 1n,
    accepted: 1n,
    weight: 1n,
    advance(n, c) {
      this.accepted = this.accepted * base - this.weight * defective;
      this.denominator *= base;
      this.higherWeight = this.weight * BigInt(n) * defective / BigInt(c + 1);
      this.weight = this.weight * BigInt(n) * sound / BigInt(n - c);
    },
  };
}

function lotAcceptanceCdf(population, defective) {
  const sound = population - defective;
  return {
    denominator: 1n,
    accepted: 1n,
    weight: 1n,
    advance(n, c) {
      const available = BigInt(population - n + 1);
      const remainingDefective = BigInt(defective - c);
      // Each n-item subset can be reached from n distinct (n-1)-item subsets.
      this.accepted = (this.accepted * available - this.weight * remainingDefective) / BigInt(n);
      this.denominator = this.denominator * available / BigInt(n);
      this.higherWeight = this.weight * remainingDefective / BigInt(c + 1);
      this.weight = this.weight * BigInt(sound - (n - 1 - c)) / BigInt(n - c);
    },
  };
}

function raiseAcceptanceCutoff(cdf) {
  cdf.weight = cdf.higherWeight;
  cdf.accepted += cdf.weight;
}

/** Find the smallest single-sampling plan. Accept when the defective count is at most c. */
export function planAcceptanceSampling({
  populationSize, aql, ltpd, alpha = DEFAULT_ACCEPTANCE_ALPHA, beta = DEFAULT_ACCEPTANCE_BETA,
  maxSampleSize = MAX_ACCEPTANCE_SAMPLE_SIZE,
}) {
  const lotSize = typeof populationSize === "string" && /^\d{1,3}(,\d{3})+$/.test(populationSize.trim())
    ? populationSize.replaceAll(",", "") : populationSize;
  const population = lotSize == null ? null
    : integer(lotSize, "populationSize", "Lot size", 1, MAX_POPULATION_SIZE);
  const maxN = Math.min(population ?? MAX_ACCEPTANCE_SAMPLE_SIZE,
    integer(maxSampleSize, "maxSampleSize", "Maximum sample size", 1, MAX_ACCEPTANCE_SAMPLE_SIZE));
  const aqlHint = " Enter 0.01 for 1%.";
  const acceptable = decimal(aql, "aql", "AQL", aqlHint);
  const intolerable = decimal(ltpd, "ltpd", "LTPD");
  if (acceptable.numerator === acceptable.denominator) {
    throw inputError("aql", `AQL must be less than 1 because LTPD must be greater than AQL.${aqlHint}`);
  }
  if (compare(acceptable, intolerable) >= 0n) {
    throw inputError("ltpd", "LTPD must be greater than AQL.");
  }
  const producerLimit = acceptanceRisk(alpha, "alpha", "Producer risk");
  const consumerLimit = acceptanceRisk(beta, "beta", "Consumer risk");

  const finiteLot = population !== null;
  let atAql = acceptable;
  let atLtpd = intolerable;
  let midpoint = {
    numerator: acceptable.numerator * intolerable.denominator + intolerable.numerator * acceptable.denominator,
    denominator: 2n * acceptable.denominator * intolerable.denominator,
  };
  if (finiteLot) {
    // The nearest attainable rates in the two protected quality ranges.
    const size = BigInt(population);
    atAql = Number(size * acceptable.numerator / acceptable.denominator);
    atLtpd = Number((size * intolerable.numerator + intolerable.denominator - 1n) / intolerable.denominator);
    midpoint = Math.floor((atAql + atLtpd) / 2);
  }
  const result = { populationSize: population, maxSampleSize: maxN };
  if (finiteLot) {
    result.aqlDefectiveCount = atAql;
    result.ltpdDefectiveCount = atLtpd;
  }

  const good = finiteLot ? lotAcceptanceCdf(population, atAql) : binomialAcceptanceCdf(atAql);
  const bad = finiteLot ? lotAcceptanceCdf(population, atLtpd) : binomialAcceptanceCdf(atLtpd);
  let c = 0;
  for (let n = 1; n <= maxN; ++n) {
    good.advance(n, c);
    bad.advance(n, c);
    let rejected = good.denominator - good.accepted;
    // The smallest producer-feasible cutoff stays put or rises by one when
    // one item is added. Larger cutoffs only increase the consumer risk.
    if (rejected * producerLimit.denominator > producerLimit.numerator * good.denominator) {
      ++c;
      raiseAcceptanceCutoff(good);
      raiseAcceptanceCutoff(bad);
      rejected = good.denominator - good.accepted;
    }
    if (bad.accepted * consumerLimit.denominator > consumerLimit.numerator * bad.denominator) continue;

    const points = [["AQL", atAql, good], ["LTPD", atLtpd, bad]];
    if (midpoint !== atAql) {
      // Sum the shorter tail. At most c defective items means at least n - c sound items.
      const minDefects = finiteLot ? Math.max(0, n - (population - midpoint)) : 0;
      const maxDefects = finiteLot ? Math.min(n, midpoint) : n;
      const countSound = c - minDefects + 1 < maxDefects - c;
      const mass = finiteLot
        ? hypergeometric(n, population, countSound ? population - midpoint : midpoint, good.denominator)
        : binomial(n, countSound ? complement(midpoint) : midpoint);
      const tail = upperTail(countSound ? n - c : c + 1, mass);
      const accepted = countSound ? tail : mass.denominator - tail;
      points.splice(1, 0, ["Midpoint", midpoint, { accepted, denominator: mass.denominator }]);
    }
    const oc = points.map(([point, value, { accepted, denominator }]) => {
      const acceptanceProbability = asNumber(accepted, denominator);
      const row = finiteLot
        ? { point, defectiveCount: value, defectiveFraction: value / population, acceptanceProbability }
        : { point, defectiveFraction: asNumber(value.numerator, value.denominator), acceptanceProbability };
      if (roundedToEndpoint(acceptanceProbability, accepted, denominator)) {
        row.acceptanceProbabilityRoundedToEndpoint = true;
      }
      return row;
    });
    return {
      ...result,
      plan: {
        sampleSize: n,
        acceptanceNumber: c,
        producerRisk: asNumber(rejected, good.denominator),
        consumerRisk: asNumber(bad.accepted, bad.denominator),
        oc,
      },
    };
  }
  return { ...result, plan: null };
}
