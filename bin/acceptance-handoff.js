import { closeSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { ENGINE_VERSION } from "../site/power.js";
import { escapeCell } from "./acceptance-csv.js";

const columns = [
  { key: "lotId", label: "Inspection Lot", markdown: true },
  { key: "inspectionInstruction", label: "Inspection Instruction", markdown: true },
  { key: "poNumber", label: "PO Number" },
  { key: "supplierBatch", label: "Supplier Batch" },
  { key: "receivingDock", label: "Receiving Dock" },
  { key: "specRevision", label: "Spec Revision", markdown: true },
  { key: "part", label: "Part" },
  { key: "receiptDate", label: "Receipt Date" },
  { key: "populationSize", label: "Received Qty", unit: "pcs" },
  { key: "aql", label: "AQL", unit: "fraction" },
  { key: "ltpd", label: "LTPD", unit: "fraction" },
  { key: "alpha", label: "Producer Risk Limit", unit: "fraction" },
  { key: "beta", label: "Consumer Risk Limit", unit: "fraction" },
  { key: "cap", label: "Sample Cap", unit: "pcs" },
  { key: "status", label: "Status", markdown: true },
  { key: "sample", label: "Random Sample", unit: "pcs", markdown: true },
  { key: "accept", label: "Accept At Most", unit: "defective pcs", markdown: true },
  { key: "reject", label: "Reject At Least", unit: "defective pcs", markdown: true },
  { key: "minimum", label: "Minimum Sample", unit: "pcs", markdown: true },
  { key: "aboveCap", label: "Extra Sample Above Cap", unit: "pcs", markdown: true },
  { key: "searchLimit", label: "Search Limit", unit: "pcs" },
  { key: "version", label: "Tool Version" },
];

function markdownText(value) {
  return String(value ?? "")
    .replace(/[&<>\\|[\]*_`~]/g, (char) => `&#${char.charCodeAt(0)};`)
    .replace(/\r\n|[\r\n]/g, "<br>");
}

function markdownRow(cells) {
  return `| ${cells.map(markdownText).join(" | ")} |`;
}

function reportConclusion(ready, hold, sample) {
  const readyText = `${ready} ${ready === 1 ? "lot" : "lots"} ready.`;
  const holdText = `${hold} ${hold === 1 ? "lot" : "lots"} on hold.`;
  return `${readyText} ${holdText} Sample ${sample} pcs from ready lots.`;
}

export function writeAcceptanceHandoff(path, reports, cap) {
  let ready = 0;
  let total = 0;
  const rows = reports.map(({ record, result, expanded }) => {
    const [inspectionInstruction, poNumber, supplierBatch, receivingDock, specRevision, receiptDate] = record.handoff;
    const { aql, ltpd, alpha, beta } = record.settings;
    const { populationSize, plan } = result;
    const held = plan === null;
    const minimum = held ? expanded.plan?.sampleSize : undefined;
    if (!held) {
      ++ready;
      total += plan.sampleSize;
    }
    return {
      lotId: record.lotId, inspectionInstruction, poNumber, supplierBatch, receivingDock,
      specRevision, part: record.part, receiptDate, populationSize, aql, ltpd, alpha, beta, cap,
      status: held ? "Hold" : "Ready",
      sample: plan?.sampleSize, accept: plan?.acceptanceNumber, reject: held ? undefined : plan.acceptanceNumber + 1,
      minimum, aboveCap: minimum === undefined ? undefined : minimum - cap,
      searchLimit: expanded.maxSampleSize, version: ENGINE_VERSION,
    };
  });
  const hold = reports.length - ready;
  const conclusion = reportConclusion(ready, hold, total);
  const markdown = path.toLowerCase().endsWith(".md");
  const hasValue = ({ key }) => rows.some((row) => String(row[key] ?? "").trim() !== "");
  const selected = markdown
    ? columns.filter((column) => column.markdown && (column.key !== "inspectionInstruction" || hasValue(column)))
    : columns.filter(hasValue);
  const headers = selected.map(({ label, unit }) => markdown || !unit ? label : `${label} (${unit})`);
  const cells = rows.map((row) => selected.map(({ key }) => row[key]));
  const contents = markdown
    ? [
        "# Incoming inspection sheet", "", conclusion, "", `Tool version \`${ENGINE_VERSION}\``, "",
        `Sample cap: ${cap} pcs per lot. Sample and defect counts are in pieces.`,
        "For ready lots, draw a random sample without replacement and apply the accept or reject count.",
        "Send held lots to a quality supervisor. A minimum above the cap needs approval.",
        "A blank minimum for a held lot means no plan met both risk limits through 5,000 pieces or the lot size, whichever is smaller.",
        "", markdownRow(headers), markdownRow(headers.map(() => "---")), ...cells.map(markdownRow), "",
      ].join("\n")
    : reportCsv(headers, cells);
  writeReport(path, "Inspection sheet", contents, conclusion);
  return hold === 0 ? 0 : 1;
}

export function writeDockSummary(path, reports, cap, source) {
  const docks = new Map();
  let hold = 0;
  let sample = 0;
  for (const { record, result } of reports) {
    if (!docks.has(record.dock)) docks.set(record.dock, { sample: 0, seconds: 0, hold: 0 });
    const dock = docks.get(record.dock);
    if (result.plan === null) {
      ++hold;
      ++dock.hold;
    } else {
      const count = result.plan.sampleSize;
      sample += count;
      dock.sample += count;
      dock.seconds += count * record.checkSeconds;
    }
  }
  const conclusion = reportConclusion(reports.length - hold, hold, sample);
  const headers = ["Receiving Dock", "Sample (pcs)", "Direct Check Time (hours)", "Lots on Hold"];
  const cells = Array.from(docks, ([name, totals]) => [name, totals.sample, (totals.seconds / 3600).toFixed(2), totals.hold]);
  const sourceName = source === "-" ? "standard input" : markdownText(JSON.stringify(source));
  const contents = path.toLowerCase().endsWith(".md")
    ? [
        "# Receiving dock summary", "", conclusion, "", `Input ${sourceName}. Tool version \`${ENGINE_VERSION}\`.`,
        `Sample cap of ${cap} pcs per lot. Direct check time uses the sample size and seconds per piece for ready lots.`,
        "", markdownRow(headers), markdownRow(headers.map(() => "---")), ...cells.map(markdownRow), "",
      ].join("\n")
    : reportCsv(headers, cells);
  writeReport(path, "Dock summary", contents, conclusion);
  return hold === 0 ? 0 : 1;
}

function reportCsv(headers, cells) {
  return "\uFEFF" + [headers, ...cells].map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

function writeReport(path, label, contents, conclusion) {
  let file;
  try {
    file = openSync(path, "wx");
    try {
      writeFileSync(file, contents, "utf8");
    } finally {
      closeSync(file);
    }
  } catch (error) {
    if (file !== undefined) {
      try {
        unlinkSync(path);
      } catch {
        throw new Error(`Could not finish ${label.toLowerCase()} ${JSON.stringify(path)}. Remove the incomplete file and retry.`);
      }
    }
    const action = error.code === "EEXIST" ? "Choose a new file name."
      : "Check that the parent folder exists, is writable, and has enough space.";
    throw new Error(`Could not write ${label.toLowerCase()} ${JSON.stringify(path)}. ${action}`);
  }
  console.log(conclusion);
  console.log(`${label} written to ${JSON.stringify(path)}.`);
}
