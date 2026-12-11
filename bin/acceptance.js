import { isUtf8 } from "node:buffer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import {
  DEFAULT_ACCEPTANCE_ALPHA, DEFAULT_ACCEPTANCE_BETA, MAX_ACCEPTANCE_SAMPLE_SIZE, planAcceptanceSampling,
} from "../site/power.js";
import { parseAcceptanceCsv, qualityFraction, serializeAcceptanceCsv } from "./acceptance-csv.js";
import { writeAcceptanceReports } from "./acceptance-handoff.js";

const usage = `Usage:
  countpower acceptance --input <file.csv|file.tsv|-> [--tsv] [--percent] [--received-qty] [--max <n>] [--csv] [--details]
  countpower acceptance --input <file.csv> [--max <n>] --handoff <file.csv|file.md>
  countpower acceptance --input <file.csv> [--max <n>] --dock-summary <file.csv|file.md>
  countpower acceptance --input <file.csv> [--max <n>] --handoff <file.csv|file.md> --dock-summary <file.csv|file.md>
  countpower acceptance --input <file.csv> [--max <n>] --signoff <file.csv>
  countpower acceptance --input <file.csv> [--max <n>] --daily-dock-summary <file.csv|file.md> [--date-order <month-first|day-first>]
  countpower acceptance --input <file.csv> [--max <n>] --dock-work-orders <file.md> [--date-order <month-first|day-first>]
  countpower acceptance --aql <p> --ltpd <p> [--percent] [--alpha <p>] [--beta <p>] [--size <N>] [--max <n>] [--csv] [--details]

CSV headers: required aql and ltpd, optional alpha, beta, and lot_size (Lot Size).
Omitted risks or blank CSV risk cells use alpha ${DEFAULT_ACCEPTANCE_ALPHA} and beta ${DEFAULT_ACCEPTANCE_BETA}.
Use --input - to read CSV from standard input. Quote CSV fields that contain commas.
Use --tsv for tab-separated UTF-8 input. --csv writes comma-separated output.
A blank lot_size or omitted --size uses the binomial model.
If a CSV row gives a Quantity, use Lot Size for the number of pieces in the lot.
Use --received-qty to read Received Qty when Lot Size is absent.
For AQL and LTPD, use fractions (0.01), a percent suffix (1%), or --percent
for bare percentages (1). AQL % and LTPD % are fallback CSV percentage headers.
Enter risk flags as decimal fractions, such as 0.05 for 5%. CSV risk cells also
accept a percent suffix. Producer Risk % and Consumer Risk % are fallback CSV
headers for bare percentages.
Finite lots use floor(N * AQL)
and ceil(N * LTPD) as the numbers of defective items at the two risk limits.
The maximum sample size defaults to ${MAX_ACCEPTANCE_SAMPLE_SIZE}. Use --max to set a lower limit.
For a finite lot, the search also stops at the lot size.
Use --csv for one result row per plan specification, with optional part and
lot_id (Lot ID or Lot Number) values from the input CSV and the input line number.
The CSV also keeps any Supplier, PO, and PO Number columns from the input.
Use --details to show the inputs and acceptance probabilities (on standard
error when combined with --csv).
Use --handoff to write a new inspection sheet for finite lots and check held
lots for a larger plan. Include Inspection Lot (or Lot ID or Lot Number) and
Received Qty (pcs) or Lot Size.
The handoff CSV includes the sample cap and calculated risks for ready lots.
Use --dock-summary for sample pieces, direct check hours, and held lots by dock.
Include the handoff columns above plus Receiving Dock and Check (s/pc).
Use both flags with different paths to write both reports from one plan.
Use --signoff for a CSV with the same columns in every run.
Use --daily-dock-summary to group check hours, setup hours, and held lots by
Receipt Date and Receiving Dock. Setup (min/lot) is optional.
Year-last dates default to month-first in a daily summary. Set --date-order
to day-first for a day-first export.
Use --dock-work-orders for a Markdown sheet grouped by Receipt Date and
Receiving Dock. It also accepts Receiving Date, or Date if neither receipt
date header is present. The output names the column used. Omit the date column
to group by dock alone. Use YYYY-MM-DD or set --date-order for day-first or
ambiguous dates with the year last.
Include Part, Spec Revision, and Inspection Instruction for each lot.
Exit status 1 means at least one plan was infeasible within the search limit.
Exit status 2 means an input error.
`;

const requiredFields = ["aql", "ltpd"];
const flags = { populationSize: "size", maxSampleSize: "max" };
const maxCachedPlans = 1024;
const reportExtensions = {
  handoff: "csv|md", "dock-summary": "csv|md", signoff: "csv", "daily-dock-summary": "csv|md", "dock-work-orders": "md",
};

function decodeTable(bytes, source, format) {
  const contents = bytes.toString("utf8");
  if (isUtf8(bytes)) return contents;

  // Find the first replacement added by decoding, skipping literal U+FFFD.
  const replacement = Buffer.from("\uFFFD");
  let offset = 0;
  for (const character of contents) {
    const size = Buffer.byteLength(character);
    if (character === "\uFFFD" && !bytes.subarray(offset, offset + size).equals(replacement)) break;
    offset += size;
  }
  const lines = bytes.toString("utf8", 0, offset).replace(/^\uFEFF/, "").split(/\r\n|[\r\n]/);
  const column = [...lines.at(-1)].length + 1;
  throw new Error(`${source} line ${lines.length}, text column ${column}: Invalid UTF-8. Save the ${format} as UTF-8 and retry.`);
}

function readRecords(values, source, format) {
  if (values.input === undefined) {
    if (values.tsv) throw new Error("Use --tsv with --input.");
    if (values["received-qty"]) throw new Error("Use --received-qty with --input.");
    for (const field of requiredFields) {
      if (values[field] === undefined) throw new Error(`--${field} is required.`);
    }
    const { alpha, beta, size: populationSize } = values;
    const settings = { alpha, beta, populationSize };
    for (const field of requiredFields) {
      settings[field] = qualityFraction(values[field], field, values.percent,
        (message) => new Error(`--${field}: ${message}`));
    }
    return [{ settings }];
  }
  if ([...requiredFields, "alpha", "beta", "size"].some((field) => values[field] !== undefined)) {
    throw new Error(`Use --input with a ${format} file or enter the plan parameters as flags.`);
  }
  let bytes;
  try {
    bytes = readFileSync(values.input === "-" ? 0 : values.input);
  } catch (error) {
    if (values.input === "-") throw new Error(`Could not read standard input. Pipe in ${format} text or pass a file to --input.`);
    const action = error.code === "EISDIR" ? `Pass the path to a ${format} file.` : "Check that the file exists and is readable.";
    throw new Error(`Could not read ${format} file ${JSON.stringify(values.input)}. ${action}`);
  }
  const dockSummary = values["dock-summary"] !== undefined;
  const signoff = values.signoff !== undefined;
  const dailyDockSummary = values["daily-dock-summary"] !== undefined;
  const dockWorkOrders = values["dock-work-orders"] !== undefined;
  return parseAcceptanceCsv(decodeTable(bytes, source, format), source, {
    handoff: values.handoff !== undefined || dockSummary || signoff || dailyDockSummary || dockWorkOrders,
    dockSummary, signoff, dailyDockSummary, dockWorkOrders, dateOrder: values["date-order"],
    percent: values.percent, receivedQty: values["received-qty"], tsv: values.tsv,
  });
}

function solve(record, maxSampleSize, source) {
  try {
    return planAcceptanceSampling({ ...record.settings, maxSampleSize });
  } catch (error) {
    const field = error.field;
    const column = record.columns?.[field];
    if (column !== undefined) {
      const header = field === "populationSize" ? "lot_size" : field;
      const line = record.fieldLines?.[field] ?? record.line;
      throw new Error(`${source} line ${line}, column ${column} (${header}): ${error.message}`);
    }
    if (field) throw new Error(`--${flags[field] ?? field}: ${error.message}`);
    throw error;
  }
}

function formatProbability(value, limit = 1, roundedToEndpoint = false) {
  if (roundedToEndpoint) return value === 0 ? "positive but rounds to 0" : "just below 1";
  const rounded = Number(value.toPrecision(8));
  return String(rounded === 1 || rounded > limit ? value : rounded);
}

function formatPercent(value, digits, riskLimit) {
  const percentage = 100 * value;
  const rounded = Number(percentage.toPrecision(digits));
  const limit = riskLimit === undefined ? 100 : Number(`${riskLimit.trim()}e2`);
  if (rounded < 100 && rounded <= limit) return `${rounded}%`;
  // The exact risk check already established this bound, even if scaling
  // the floating-point probability to a percentage rounds above it.
  return percentage <= limit ? `${percentage}%` : `at most ${limit}%`;
}

function riskPoint({ defectiveCount, defectiveFraction }, populationSize) {
  const percent = formatPercent(defectiveFraction, 3);
  return populationSize === null ? `${percent} defective` : `${defectiveCount}/${populationSize} defective, ${percent}`;
}

function summary({ line, settings }, { populationSize, maxSampleSize, plan }, details, format) {
  const finiteLot = populationSize !== null;
  const source = line === undefined ? "" : ` (${format} line ${line})`;
  const lines = [];
  if (plan === null) {
    lines.push(`No plan up to sample size ${maxSampleSize} meets both risk limits${source}.`);
  } else {
    const { sampleSize, acceptanceNumber, producerRisk, consumerRisk, oc } = plan;
    const sample = sampleSize === 1 ? "Sample 1 item." : `Sample ${sampleSize} items.`;
    const rule = acceptanceNumber === 0 ? "Accept the lot only if none of the sampled items are defective."
      : `Accept the lot if at most ${acceptanceNumber} sampled items are defective.`;
    lines.push(
      `Plan meets both risk limits${source}.`,
      `${sample} ${rule}`,
      `Risk of rejecting at AQL (${riskPoint(oc[0], populationSize)}): ${formatPercent(producerRisk, 8, settings.alpha)}.`,
      `Risk of accepting at LTPD (${riskPoint(oc.at(-1), populationSize)}): ${formatPercent(consumerRisk, 8, settings.beta)}.`,
    );
  }
  if (!details) {
    lines.push(plan === null ? "Use --details for inputs." : "Use --details for inputs and acceptance probabilities.");
    return lines.join("\n");
  }

  lines.push(`Model: ${finiteLot ? "hypergeometric" : "binomial"}`);
  if (finiteLot) lines.push(`Lot size: ${populationSize}`);
  const { aql, ltpd, alpha, beta } = settings;
  lines.push(`AQL ${aql}, LTPD ${ltpd}, alpha ${alpha}, beta ${beta}`);
  if (plan === null) return lines.join("\n");
  lines.push(`point,defective_fraction,${finiteLot ? "defective_count," : ""}acceptance_probability`);
  for (const row of plan.oc) {
    const fields = [row.point, formatProbability(row.defectiveFraction)];
    if (finiteLot) fields.push(row.defectiveCount);
    const limit = row.point === "LTPD" ? Number(beta) : 1;
    fields.push(formatProbability(row.acceptanceProbability, limit, row.acceptanceProbabilityRoundedToEndpoint));
    lines.push(fields.join(","));
  }
  return lines.join("\n");
}

export function runAcceptance(args) {
  try {
    const { values, tokens } = parseArgs({ args, tokens: true, options: {
      aql: { type: "string" }, ltpd: { type: "string" },
      alpha: { type: "string" }, beta: { type: "string" },
      size: { type: "string" }, max: { type: "string" },
      input: { type: "string" }, csv: { type: "boolean" }, details: { type: "boolean" }, help: { type: "boolean" },
      percent: { type: "boolean" }, "received-qty": { type: "boolean" }, tsv: { type: "boolean" },
      handoff: { type: "string" },
      "dock-summary": { type: "string" },
      signoff: { type: "string" },
      "daily-dock-summary": { type: "string" },
      "dock-work-orders": { type: "string" },
      "date-order": { type: "string" },
    } });
    if (values.help) {
      process.stdout.write(usage);
      return 0;
    }
    const seen = new Set();
    for (const token of tokens) {
      if (token.kind !== "option" || token.value === undefined) continue;
      if (seen.has(token.name)) throw new Error(`Pass --${token.name} only once.`);
      seen.add(token.name);
    }
    const dateOrder = values["date-order"];
    if (dateOrder !== undefined) {
      if (values["dock-work-orders"] === undefined && values["daily-dock-summary"] === undefined) {
        throw new Error("Use --date-order with --dock-work-orders or --daily-dock-summary.");
      }
      if (dateOrder !== "month-first" && dateOrder !== "day-first") {
        throw new Error("Use --date-order month-first or --date-order day-first.");
      }
    }
    const destinations = {};
    const usedPaths = new Map();
    for (const [flag, extensions] of Object.entries(reportExtensions)) {
      const path = values[flag];
      if (path === undefined) continue;
      if (values.input === undefined) throw new Error(`Use --${flag} with --input and a finite-lot CSV.`);
      if (values.csv || values.details) throw new Error(`Use --${flag} on its own instead of --csv or --details.`);
      if (!(new RegExp(`\\.(?:${extensions})$`, "i")).test(path)) {
        const endings = extensions.split("|").map((extension) => `.${extension}`).join(" or ");
        throw new Error(`Give --${flag} a new file path ending in ${endings}.`);
      }
      const absolute = resolve(path);
      const otherFlag = usedPaths.get(absolute);
      if (otherFlag !== undefined) throw new Error(`Choose different paths for --${otherFlag} and --${flag}.`);
      usedPaths.set(absolute, flag);
      destinations[flag] = path;
    }
    const format = values.tsv ? "TSV" : "CSV";
    let tableSource = format;
    if (values.input !== undefined) {
      const source = values.input === "-" ? "standard input" : JSON.stringify(values.input);
      tableSource = `${source}, ${format}`;
    }
    const cachedPlans = new Map();
    const showMinimum = values.handoff !== undefined || values.signoff !== undefined;
    const reports = readRecords(values, tableSource, format).map((record) => {
      const { aql, ltpd, populationSize, alpha = DEFAULT_ACCEPTANCE_ALPHA, beta = DEFAULT_ACCEPTANCE_BETA } = record.settings;
      const resolved = { ...record, settings: { aql, ltpd, populationSize, alpha, beta } };
      // Rows can share a policy while retaining separate line numbers in the report.
      const key = JSON.stringify([aql, ltpd, populationSize, alpha, beta]);
      let plans = cachedPlans.get(key);
      if (plans === undefined) {
        const result = solve(resolved, values.max, tableSource);
        const fullLimit = Math.min(result.populationSize ?? MAX_ACCEPTANCE_SAMPLE_SIZE, MAX_ACCEPTANCE_SAMPLE_SIZE);
        const expanded = showMinimum && result.plan === null && result.maxSampleSize < fullLimit
          ? solve(resolved, undefined, tableSource) : result;
        plans = { result, expanded };
        if (cachedPlans.size === maxCachedPlans) cachedPlans.delete(cachedPlans.keys().next().value);
        cachedPlans.set(key, plans);
      }
      return { record: resolved, ...plans };
    });
    const inputColumns = reports.find(({ record }) => record.inputColumns)?.record.inputColumns;
    if (inputColumns) {
      const sources = Object.entries(inputColumns).map(([name, header]) => `${name}=${JSON.stringify(header)}`);
      const note = `Input columns used: ${sources.join(", ")}.`;
      if (values.csv || usedPaths.size > 0) console.error(note);
      else console.log(note);
    }
    if (usedPaths.size > 0) {
      return writeAcceptanceReports(destinations, reports, Number(values.max ?? MAX_ACCEPTANCE_SAMPLE_SIZE), values.input);
    }
    if (values.csv) process.stdout.write(serializeAcceptanceCsv(reports));
    if (!values.csv || values.details) {
      const text = reports.map(({ record, result }) => summary(record, result, values.details, format)).join("\n\n");
      if (values.csv) console.error(text);
      else console.log(text);
    }
    return reports.some(({ result }) => result.plan === null) ? 1 : 0;
  } catch (error) {
    console.error(`countpower: ${error.message}`);
    return 2;
  }
}
