#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { serializeDesignCsv, serializeSelectedDesignCsv } from "../site/design-csv.js";
import { parseDesignSettings, parseWholeCount } from "../site/design-settings.js";
import { analyzeDesign, MAX_SAMPLE_SIZE } from "../site/power.js";
import { runAcceptance } from "./acceptance.js";
import { percentToFraction } from "./percent.js";

const usage = `Usage:
  countpower binomial --p0 0.20 --p1 0.40 [options]
  countpower lot --size 120 --k0 12 --k1 24 [options]
  countpower --input <settings.json|-> [--csv | --design-csv]
  countpower acceptance --help

binomial   independent trials; p0 is the null rate, p1 the rate to detect
           round calculated rates to at most 12 decimal places
lot        sampling without replacement from a lot of --size items;
           k0 is the null count in the whole lot, k1 the count to detect

The test is one-sided. Its direction follows from whether the value to
detect is above or below the null value.
Use a decimal fraction or a percent suffix for probability flags.

Options:
  --alpha <a>   significance level (default 0.05)
  --power <b>   target power (default 0.80)
  --max <n>     largest sample size to check (up to ${MAX_SAMPLE_SIZE}, or the lot size if smaller)
  --sample-size <n>  evaluate exactly n trials or draws in the text summary
                     or with lot --design-csv
  --input       read design JSON from a file or use - for standard input
  --csv         print one row per sample size as CSV
  --design-csv  print only the selected design row as CSV
  --per-week <n>  estimate enrollment weeks in the binomial text summary
  --help        show this message

Exit status 1 means the target power was not reached. Exit status 2 means an input error.
`;

function fail(message) {
  console.error(`countpower: ${message}\n\n${usage}`);
  process.exit(2);
}

function required(values, name) {
  if (values[name] === undefined) fail(`--${name} is required`);
  return values[name];
}

function probabilityArgument(value, name) {
  const text = value.trim();
  return text.endsWith("%")
    ? percentToFraction(text, (message) => new TypeError(`--${name}: ${message}`))
    : value;
}

function readSavedSettings(path) {
  const stdin = path === "-";
  let source;
  try {
    source = readFileSync(stdin ? 0 : path, "utf8");
  } catch (error) {
    if (stdin) return fail("Could not read standard input. Pipe in design JSON or pass a file to --input.");
    switch (error.code) {
      case "ENOENT":
        return fail("Settings file not found (ENOENT). Check the path.");
      case "EACCES":
      case "EPERM":
        return fail(`Permission denied while reading the settings file (${error.code}).`);
      case "EISDIR":
        return fail("The settings path points to a directory (EISDIR). Supply a JSON file.");
      default:
        return fail("Could not read the settings file. Check that it is a readable file.");
    }
  }
  try {
    return parseDesignSettings(source);
  } catch (error) {
    const location = stdin ? "on standard input" : "in the settings file";
    return fail(error instanceof SyntaxError ? `Invalid JSON ${location}.` : error.message);
  }
}

function readSettings(argv) {
  const { values, positionals, tokens } = parseArgs({
    args: argv,
    allowPositionals: true,
    tokens: true,
    options: {
      p0: { type: "string" }, p1: { type: "string" },
      size: { type: "string" }, k0: { type: "string" }, k1: { type: "string" },
      alpha: { type: "string" },
      power: { type: "string" },
      max: { type: "string" }, "sample-size": { type: "string" },
      "per-week": { type: "string" },
      input: { type: "string", multiple: true },
      csv: { type: "boolean", default: false },
      "design-csv": { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });
  if (values.help) {
    console.log(usage);
    process.exit(0);
  }
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== "option" || token.value === undefined || token.name === "input") continue;
    if (seen.has(token.name)) fail(`Pass --${token.name} only once.`);
    seen.add(token.name);
  }
  const designCsv = values["design-csv"];
  if (values.csv && designCsv) fail("Choose either --csv or --design-csv.");
  const [model] = positionals;
  const fixedSampleSize = values["sample-size"];
  const fixedSize = fixedSampleSize !== undefined;
  if (fixedSize) {
    if ((model !== "binomial" && model !== "lot") || values.input !== undefined) {
      fail("Use --sample-size with binomial or lot and explicit test parameters.");
    }
    if (values.max !== undefined) fail("Use --sample-size or --max, or omit both.");
    if (model === "lot" && values.csv) fail("Use --max with --csv to list results by sample size.");
    if (model === "binomial" && (values.csv || designCsv)) {
      fail("--sample-size is available in the binomial text summary.");
    }
  }
  const weeklyVolume = values["per-week"]?.trim();
  const perWeek = weeklyVolume === undefined ? undefined : Number(weeklyVolume);
  if (perWeek !== undefined) {
    if (!/^\d+$/.test(weeklyVolume) || !Number.isSafeInteger(perWeek) || perWeek < 1) {
      fail("--per-week: Enter a positive whole number of trials per week.");
    }
    if (values.csv) fail("--per-week is available in the binomial text summary. Remove --csv to see the estimate.");
    if (designCsv) fail("--per-week is available in the binomial text summary. Remove --design-csv to see the estimate.");
  }
  const output = { csv: values.csv, designCsv, fixedSize, perWeek };
  if (values.input !== undefined) {
    if (values.input.length !== 1) fail("Pass exactly one settings file to --input.");
    const testOptions = ["p0", "p1", "size", "k0", "k1", "alpha", "power", "max"];
    if (positionals.length || testOptions.some((option) => values[option] !== undefined)) {
      fail("Use --input with a saved design JSON or enter a model and test parameters.");
    }
    return { ...output, settings: readSavedSettings(values.input[0]) };
  }
  if (positionals.length === 0) fail("Choose binomial or lot, or pass a saved JSON file to --input.");
  if (positionals.length > 1) fail(`Unexpected argument "${positionals[1]}".`);
  const otherModelOptions = model === "binomial" ? ["size", "k0", "k1"]
    : model === "lot" ? ["p0", "p1"] : [];
  for (const name of otherModelOptions) {
    if (values[name] !== undefined) fail(`--${name} is not an option for ${model}.`);
  }
  const common = {
    alpha: probabilityArgument(values.alpha ?? "0.05", "alpha"),
    targetPower: probabilityArgument(values.power ?? "0.80", "power"),
  };
  if (model === "binomial") {
    const nullValue = probabilityArgument(required(values, "p0"), "p0");
    const alternativeValue = probabilityArgument(required(values, "p1"), "p1");
    return {
      ...output,
      settings: {
        model: "binomial",
        direction: Number(alternativeValue) > Number(nullValue) ? "greater" : "less",
        nullValue, alternativeValue, ...common,
        maxSampleSize: fixedSize ? parseWholeCount(fixedSampleSize) : Number(values.max ?? MAX_SAMPLE_SIZE),
      },
    };
  }
  if (model === "lot") {
    const populationSize = parseWholeCount(required(values, "size"));
    const nullValue = parseWholeCount(required(values, "k0"));
    const alternativeValue = parseWholeCount(required(values, "k1"));
    const max = fixedSampleSize ?? values.max;
    return {
      ...output,
      settings: {
        model: "hypergeometric",
        direction: alternativeValue > nullValue ? "greater" : "less",
        populationSize, nullValue, alternativeValue, ...common,
        maxSampleSize: max === undefined ? Math.min(MAX_SAMPLE_SIZE, populationSize) : parseWholeCount(max),
      },
    };
  }
  return fail(`unknown model "${model}"`);
}

function formatProbability(value, roundedToEndpoint, threshold, belowThreshold) {
  if (roundedToEndpoint) return value === 0 ? "positive, too small to display" : "just below 1";
  const limit = Number(threshold);
  // The exact comparison can differ even when the binary64 values coincide.
  if (belowThreshold && value >= limit) return `just below ${limit}`;
  const rounded = Number(value.toPrecision(6));
  if (rounded === 1 && value < 1) return String(value);
  return String((rounded < limit) === belowThreshold ? rounded : value);
}

function summary(settings, row, { perWeek, fixedSize }) {
  const lot = settings.model === "hypergeometric";
  const greater = settings.direction === "greater";
  const unit = lot ? "marked items" : "occurrences of the counted event";
  const lines = [];
  if (fixedSize) {
    lines.push(`Fixed sample size: ${row.sampleSize}. Target power ${row.meetsTarget ? "met" : "not met"}.`);
  } else if (row.meetsTarget) {
    lines.push(`Target power met. Sample size: ${row.sampleSize}.`);
  } else {
    lines.push(`No sample size up to ${settings.maxSampleSize} reaches the target power.`);
    lines.push(`Best candidate: sample size ${row.sampleSize}.`);
  }
  lines.push(row.criticalCount === null
    ? "No count in a sample of this size rejects the null."
    : `Reject the null if the sample has ${row.criticalCount} or ${greater ? "more" : "fewer"} ${unit}.`);
  const nullValue = String(settings.nullValue).trim();
  const alternativeValue = String(settings.alternativeValue).trim();
  lines.push(lot
    ? `Hypergeometric model with lot size ${settings.populationSize}, null boundary k0 = ${nullValue}, and planning alternative k1 = ${alternativeValue}.`
    : `Binomial model with null boundary p0 = ${nullValue} and planning alternative p1 = ${alternativeValue}.`);
  const alphaLimit = String(settings.alpha).trim();
  const alpha = row.achievedAlphaBelowNominal
    ? formatProbability(row.achievedAlpha, row.achievedAlphaRoundedToEndpoint, alphaLimit, true)
    : alphaLimit;
  const power = formatProbability(row.power, row.powerRoundedToEndpoint, settings.targetPower, !row.meetsTarget);
  lines.push(`Power: ${power} (target ${settings.targetPower}). Attained significance level: ${alpha} (limit ${alphaLimit}).`);
  if (row.meetsTarget && perWeek !== undefined) {
    const weeks = Math.ceil(row.sampleSize / perWeek);
    lines.push(`Estimated enrollment: ${weeks} ${weeks === 1 ? "week" : "weeks"} at ${perWeek} ${perWeek === 1 ? "trial" : "trials"} per week.`);
  }
  if (fixedSize) {
    const optionsToReplace = perWeek === undefined ? "--sample-size" : "--sample-size and --per-week";
    lines.push(`Use --max ${row.sampleSize} --csv in place of ${optionsToReplace} for results by sample size.`);
  } else {
    lines.push(perWeek === undefined
      ? "Use --csv for results by sample size."
      : "Use --csv without --per-week for results by sample size.");
  }
  return lines.join("\n");
}

const [command, ...args] = process.argv.slice(2);
if (command === "acceptance") {
  process.exitCode = runAcceptance(args);
} else {
  let input;
  let settings;
  try {
    input = readSettings(process.argv.slice(2));
    settings = input.settings;
    if (input.perWeek !== undefined && settings.model !== "binomial") {
      fail("--per-week is available for binomial designs.");
    }
    const design = analyzeDesign(settings, { includeAlphaComparison: true });
    const row = input.fixedSize ? design.rows.at(-1) : design.firstMeeting ?? design.bestPower;
    if (input.csv) process.stdout.write(serializeDesignCsv(settings, design));
    else if (input.designCsv) process.stdout.write(serializeSelectedDesignCsv(settings, design, row));
    else console.log(summary(settings, row, input));
    process.exitCode = row.meetsTarget ? 0 : 1;
  } catch (error) {
    const lot = settings?.model === "hypergeometric";
    const option = {
      nullValue: lot ? "k0" : "p0",
      alternativeValue: lot ? "k1" : "p1",
      populationSize: "size",
      alpha: "alpha",
      targetPower: "power",
      maxSampleSize: input?.fixedSize ? "sample-size" : "max",
    }[error.field];
    let message = error.code === "ERR_PARSE_ARGS_UNKNOWN_OPTION"
      ? error.message.split(". ")[0] : error.message;
    if (option === "sample-size") message = message.replace(/^Maximum sample size/, "Sample size");
    fail(option ? `--${option}: ${message}` : message);
  }
}
