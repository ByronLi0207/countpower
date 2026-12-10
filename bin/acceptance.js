import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  DEFAULT_ACCEPTANCE_ALPHA, DEFAULT_ACCEPTANCE_BETA, MAX_ACCEPTANCE_SAMPLE_SIZE, planAcceptanceSampling,
} from "../site/power.js";
import { parseAcceptanceCsv } from "./acceptance-csv.js";

const usage = `Usage:
  countpower acceptance --input <file.csv> [--max <n>]
  countpower acceptance --aql <p> --ltpd <p> [--alpha <p>] [--beta <p>] [--size <N>] [--max <n>]

CSV headers: required aql and ltpd, optional alpha, beta, and lot_size.
Omitted risks or blank CSV risk cells use alpha ${DEFAULT_ACCEPTANCE_ALPHA} and beta ${DEFAULT_ACCEPTANCE_BETA}.
Use --input - to read CSV from standard input. Quote CSV fields that contain commas.
A blank lot_size or omitted --size uses the binomial model.
Use decimal fractions for quality levels and risks. Finite lots use floor(N * AQL)
and ceil(N * LTPD) as the numbers of defective items at the two risk limits.
The maximum sample size defaults to ${MAX_ACCEPTANCE_SAMPLE_SIZE}. Use --max to set a lower limit.
For a finite lot, the search also stops at the lot size.
Exit status 1 means at least one plan was infeasible within the search limit.
Exit status 2 means an input error.
`;

const requiredFields = ["aql", "ltpd"];
const flags = { populationSize: "size", maxSampleSize: "max" };
const maxCachedPlans = 1024;

function readRecords(values) {
  if (values.input === undefined) {
    for (const field of requiredFields) {
      if (values[field] === undefined) throw new Error(`--${field} is required.`);
    }
    const { aql, ltpd, alpha, beta, size: populationSize } = values;
    return [{ settings: { aql, ltpd, alpha, beta, populationSize } }];
  }
  if ([...requiredFields, "alpha", "beta", "size"].some((field) => values[field] !== undefined)) {
    throw new Error("Use --input with a CSV file or enter the plan parameters as flags.");
  }
  let contents;
  try {
    contents = readFileSync(values.input === "-" ? 0 : values.input, "utf8");
  } catch (error) {
    if (values.input === "-") throw new Error("Could not read standard input. Pipe in CSV text or pass a file to --input.");
    const action = error.code === "EISDIR" ? "Pass the path to a CSV file." : "Check that the file exists and is readable.";
    throw new Error(`Could not read CSV file ${JSON.stringify(values.input)}. ${action}`);
  }
  return parseAcceptanceCsv(contents);
}

function solve(record, maxSampleSize) {
  try {
    return planAcceptanceSampling({ ...record.settings, maxSampleSize });
  } catch (error) {
    const field = error.field;
    const column = record.columns?.[field];
    if (column !== undefined) {
      const header = field === "populationSize" ? "lot_size" : field;
      const line = record.fieldLines?.[field] ?? record.line;
      throw new Error(`CSV line ${line}, column ${column} (${header}): ${error.message}`);
    }
    if (field) throw new Error(`--${flags[field] ?? field}: ${error.message}`);
    throw error;
  }
}

function formatProbability(value) {
  const rounded = Number(value.toPrecision(8));
  return String(rounded === 1 ? value : rounded);
}

function summary({ line, settings }, { populationSize, maxSampleSize, plan }) {
  const finiteLot = populationSize !== null;
  const lines = [];
  if (line !== undefined) lines.push(`CSV line ${line}`);
  lines.push(`Model: ${finiteLot ? "hypergeometric" : "binomial"}`);
  if (finiteLot) lines.push(`Lot size: ${populationSize}`);
  const { aql, ltpd, alpha, beta } = settings;
  lines.push(`AQL ${aql}, LTPD ${ltpd}, alpha ${alpha}, beta ${beta}`);
  if (plan === null) {
    lines.push(`No plan up to sample size ${maxSampleSize} meets both risk limits.`);
    return lines.join("\n");
  }
  const { sampleSize, acceptanceNumber, producerRisk, consumerRisk, oc } = plan;
  lines.push(
    `Sample size n: ${sampleSize}`,
    `Acceptance number c: ${acceptanceNumber}`,
    `Accept the lot if at most ${acceptanceNumber} sampled items are defective.`,
    `Producer risk at AQL: ${formatProbability(producerRisk)}`,
    `Consumer risk at LTPD: ${formatProbability(consumerRisk)}`,
    `point,defective_fraction,${finiteLot ? "defective_count," : ""}acceptance_probability`,
  );
  for (const row of oc) {
    const fields = [row.point, formatProbability(row.defectiveFraction)];
    if (finiteLot) fields.push(row.defectiveCount);
    fields.push(formatProbability(row.acceptanceProbability));
    lines.push(fields.join(","));
  }
  return lines.join("\n");
}

export function runAcceptance(args) {
  try {
    const { values } = parseArgs({ args, options: {
      aql: { type: "string" }, ltpd: { type: "string" },
      alpha: { type: "string" }, beta: { type: "string" },
      size: { type: "string" }, max: { type: "string" },
      input: { type: "string" }, help: { type: "boolean" },
    } });
    if (values.help) {
      process.stdout.write(usage);
      return 0;
    }
    const cachedPlans = new Map();
    let infeasible = false;
    const reports = readRecords(values).map((record) => {
      const { aql, ltpd, populationSize, alpha = DEFAULT_ACCEPTANCE_ALPHA, beta = DEFAULT_ACCEPTANCE_BETA } = record.settings;
      const resolved = { ...record, settings: { aql, ltpd, populationSize, alpha, beta } };
      // Rows can share a policy while retaining separate line numbers in the report.
      const key = JSON.stringify([aql, ltpd, populationSize, alpha, beta]);
      let result = cachedPlans.get(key);
      if (result === undefined) {
        result = solve(resolved, values.max);
        if (cachedPlans.size === maxCachedPlans) cachedPlans.delete(cachedPlans.keys().next().value);
        cachedPlans.set(key, result);
      }
      infeasible ||= result.plan === null;
      return summary(resolved, result);
    });
    console.log(reports.join("\n\n"));
    return infeasible ? 1 : 0;
  } catch (error) {
    console.error(`countpower: ${error.message}`);
    return 2;
  }
}
