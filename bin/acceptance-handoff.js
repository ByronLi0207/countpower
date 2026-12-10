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

function markdownRow(cells) {
  const escaped = cells.map((value) => String(value ?? "")
    .replace(/[&<>\\|[\]*_`~]/g, (char) => `&#${char.charCodeAt(0)};`)
    .replace(/\r\n|[\r\n]/g, "<br>"));
  return `| ${escaped.join(" | ")} |`;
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
  const readyText = `${ready} ${ready === 1 ? "lot" : "lots"} ready.`;
  const holdText = `${hold} ${hold === 1 ? "lot" : "lots"} on hold.`;
  const conclusion = `${readyText} ${holdText} Sample ${total} pcs from ready lots.`;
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
    : "\uFEFF" + [headers, ...cells].map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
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
        throw new Error(`Could not finish inspection sheet ${JSON.stringify(path)}. Remove the incomplete file and retry.`);
      }
    }
    const action = error.code === "EEXIST" ? "Choose a new file name."
      : "Check that the parent folder exists, is writable, and has enough space.";
    throw new Error(`Could not write inspection sheet ${JSON.stringify(path)}. ${action}`);
  }
  console.log(conclusion);
  console.log(`Inspection sheet written to ${JSON.stringify(path)}.`);
  return hold === 0 ? 0 : 1;
}
