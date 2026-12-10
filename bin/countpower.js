#!/usr/bin/env node
import { parseArgs } from "node:util";
import { serializeDesignCsv } from "../site/design-csv.js";
import { analyzeDesign, MAX_SAMPLE_SIZE } from "../site/power.js";
import { runAcceptance } from "./acceptance.js";

const usage = `Usage:
  countpower binomial --p0 0.20 --p1 0.40 [options]
  countpower lot --size 120 --k0 12 --k1 24 [options]
  countpower acceptance --help

binomial   independent trials; p0 is the null rate, p1 the rate to detect
lot        sampling without replacement from a lot of --size items;
           k0 is the null count in the whole lot, k1 the count to detect

The test is one-sided. Its direction follows from whether the value to
detect is above or below the null value.

Options:
  --alpha <a>   significance level (default 0.05)
  --power <b>   target power (default 0.80)
  --max <n>     largest sample size to check (default ${MAX_SAMPLE_SIZE}, or the lot size if smaller)
  --csv         print one row per sample size as CSV
  --help        show this message
`;

function fail(message) {
  console.error(`countpower: ${message}\n\n${usage}`);
  process.exit(2);
}

function required(values, name) {
  if (values[name] === undefined) fail(`--${name} is required`);
  return values[name];
}

function readSettings(argv) {
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      p0: { type: "string" }, p1: { type: "string" },
      size: { type: "string" }, k0: { type: "string" }, k1: { type: "string" },
      alpha: { type: "string", default: "0.05" },
      power: { type: "string", default: "0.80" },
      max: { type: "string" },
      csv: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help || positionals.length === 0) {
    console.log(usage);
    process.exit(values.help ? 0 : 2);
  }
  const [model] = positionals;
  if (positionals.length > 1) fail(`Unexpected argument "${positionals[1]}".`);
  const otherModelOptions = model === "binomial" ? ["size", "k0", "k1"]
    : model === "lot" ? ["p0", "p1"] : [];
  for (const name of otherModelOptions) {
    if (values[name] !== undefined) fail(`--${name} is not an option for ${model}.`);
  }
  const common = { alpha: values.alpha, targetPower: values.power };
  if (model === "binomial") {
    const nullValue = required(values, "p0");
    const alternativeValue = required(values, "p1");
    return {
      csv: values.csv,
      settings: {
        model: "binomial",
        direction: Number(alternativeValue) > Number(nullValue) ? "greater" : "less",
        nullValue, alternativeValue, ...common,
        maxSampleSize: Number(values.max ?? MAX_SAMPLE_SIZE),
      },
    };
  }
  if (model === "lot") {
    const populationSize = Number(required(values, "size"));
    const nullValue = Number(required(values, "k0").trim() || NaN);
    const alternativeValue = Number(required(values, "k1").trim() || NaN);
    return {
      csv: values.csv,
      settings: {
        model: "hypergeometric",
        direction: alternativeValue > nullValue ? "greater" : "less",
        populationSize, nullValue, alternativeValue, ...common,
        maxSampleSize: Number(values.max ?? Math.min(MAX_SAMPLE_SIZE, populationSize)),
      },
    };
  }
  return fail(`unknown model "${model}"`);
}

function formatProbability(value, roundedToEndpoint) {
  const label = value.toFixed(4);
  if (label === "0.0000" && (value > 0 || roundedToEndpoint)) return "<0.0001";
  if (label === "1.0000" && (value < 1 || roundedToEndpoint)) return ">0.9999";
  return label;
}

function summary(settings, design) {
  const lot = settings.model === "hypergeometric";
  const greater = settings.direction === "greater";
  const unit = lot ? "marked items" : "successes";
  const hypothesis = lot
    ? `Lot of ${settings.populationSize}: null ${greater ? "at most" : "at least"} ${settings.nullValue} marked items, detect ${settings.alternativeValue}`
    : `Binomial: null rate ${greater ? "at most" : "at least"} ${settings.nullValue}, detect ${settings.alternativeValue}`;
  const lines = [`${hypothesis} (alpha ${settings.alpha}, target power ${settings.targetPower})`];
  const row = design.firstMeeting ?? design.bestPower;
  if (design.firstMeeting) {
    lines.push(`Sample size: ${row.sampleSize}`);
  } else {
    lines.push(`No sample size up to ${settings.maxSampleSize} reaches the target power.`);
    lines.push(`Highest power is at sample size ${row.sampleSize}.`);
  }
  lines.push(row.criticalCount === null
    ? "No count in a sample of this size rejects the null."
    : `Reject the null if the sample has ${row.criticalCount} or ${greater ? "more" : "fewer"} ${unit}.`);
  const alpha = formatProbability(row.achievedAlpha, row.achievedAlphaRoundedToEndpoint);
  const power = formatProbability(row.power, row.powerRoundedToEndpoint);
  lines.push(`Attained alpha ${alpha}, power ${power}`);
  return lines.join("\n");
}

const [command, ...args] = process.argv.slice(2);
if (command === "acceptance") {
  process.exitCode = runAcceptance(args);
} else {
  let settings;
  try {
    const input = readSettings(process.argv.slice(2));
    settings = input.settings;
    const design = analyzeDesign(settings, { includeAlphaComparison: input.csv });
    if (input.csv) process.stdout.write(serializeDesignCsv(settings, design));
    else console.log(summary(settings, design));
  } catch (error) {
    const lot = settings?.model === "hypergeometric";
    const option = {
      nullValue: lot ? "k0" : "p0",
      alternativeValue: lot ? "k1" : "p1",
      populationSize: "size",
      alpha: "alpha",
      targetPower: "power",
      maxSampleSize: "max",
    }[error.field];
    const message = error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
      ? error.message.split(". ")[0] : error.message;
    fail(option ? `--${option}: ${message}` : message);
  }
}
