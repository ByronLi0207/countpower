import { closeSync, openSync, unlinkSync, writeFileSync } from "node:fs";
import { ENGINE_VERSION } from "../site/power.js";
import { escapeCell } from "./acceptance-csv.js";

const headers = [
  "Inspection Lot", "PO Number", "Supplier Batch", "Receiving Dock", "Spec Revision", "Part", "Receipt Date",
  "Received Qty (pcs)", "AQL (fraction)", "LTPD (fraction)", "Producer Risk Limit (fraction)",
  "Consumer Risk Limit (fraction)", "Sample Cap (pcs)", "Status", "Random Sample (pcs)",
  "Accept At Most (defective pcs)", "Reject At Least (defective pcs)", "Minimum Sample (pcs)",
  "Extra Sample Above Cap (pcs)", "Search Limit (pcs)", "Action",
];

function sourceVersion() {
  return ENGINE_VERSION;
}

function markdownRow(cells) {
  const escaped = cells.map((value) => String(value ?? "")
    .replace(/[&<>\\|[\]*_`~]/g, (char) => `&#${char.charCodeAt(0)};`)
    .replace(/\r\n|[\r\n]/g, "<br>"));
  return `| ${escaped.join(" | ")} |`;
}

export function writeAcceptanceHandoff(path, reports, cap) {
  const version = sourceVersion();
  let ready = 0;
  let total = 0;
  const rows = reports.map(({ record, result, expanded }) => {
    const [poNumber, supplierBatch, receivingDock, specRevision, receiptDate] = record.handoff;
    const { aql, ltpd, alpha, beta } = record.settings;
    const { populationSize, plan } = result;
    const minimum = expanded.plan?.sampleSize;
    let action;
    if (plan !== null) {
      ++ready;
      total += plan.sampleSize;
      action = "Draw a random sample without replacement. Apply the accept or reject count shown.";
    } else if (minimum !== undefined) {
      action = "Hold for quality supervisor approval to increase the sample cap.";
    } else {
      action = `Hold for quality supervisor review. No plan found through ${expanded.maxSampleSize} pcs.`;
    }
    return [
      record.lotId, poNumber, supplierBatch, receivingDock, specRevision, record.part, receiptDate,
      populationSize, aql, ltpd, alpha, beta, cap, plan === null ? "Hold" : "Ready", plan?.sampleSize,
      plan?.acceptanceNumber, plan === null ? undefined : plan.acceptanceNumber + 1,
      minimum, minimum === undefined ? undefined : Math.max(0, minimum - cap), expanded.maxSampleSize, action,
    ];
  });
  const hold = reports.length - ready;
  const readyText = `${ready} ${ready === 1 ? "lot" : "lots"} ready.`;
  const holdText = `${hold} ${hold === 1 ? "lot" : "lots"} on hold.`;
  const conclusion = `${readyText} ${holdText} Sample ${total} pcs from ready lots.`;
  const contents = path.toLowerCase().endsWith(".md")
    ? ["# Incoming inspection sheet", "", conclusion, "", `Tool version \`${version}\``, "",
        markdownRow(headers), markdownRow(headers.map(() => "---")), ...rows.map(markdownRow), ""].join("\n")
    : "\uFEFF" + [[...headers, "Tool Version"], ...rows.map((row) => [...row, version])]
        .map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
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
