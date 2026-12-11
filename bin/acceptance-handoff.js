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
  { key: "status", label: "Status", markdown: true },
  { key: "sample", label: "Random Sample", unit: "pcs", markdown: true },
  { key: "accept", label: "Accept At Most", unit: "defective pcs", markdown: true },
  { key: "reject", label: "Reject At Least", unit: "defective pcs", markdown: true },
  { key: "minimum", label: "Minimum Sample", unit: "pcs", markdown: true },
  { key: "aboveCap", label: "Extra Sample Above Cap", unit: "pcs", markdown: true },
  { key: "sampleCap", label: "Sample Cap", unit: "pcs" },
  { key: "producerRisk", label: "Producer Risk At AQL", unit: "fraction" },
  { key: "consumerRisk", label: "Consumer Risk At LTPD", unit: "fraction" },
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

function inspectionSheet(path, reports, cap, conclusion, signoff = false) {
  const rows = reports.map(({ record, result, expanded }) => {
    const [inspectionInstruction, poNumber, supplierBatch, receivingDock, specRevision, receiptDate] = record.handoff;
    const { aql, ltpd, alpha, beta } = record.settings;
    const { populationSize, plan } = result;
    const held = plan === null;
    const minimum = held ? expanded.plan?.sampleSize : undefined;
    return {
      lotId: record.lotId, inspectionInstruction, poNumber, supplierBatch, receivingDock,
      specRevision, part: record.part, receiptDate, populationSize, aql, ltpd, alpha, beta,
      status: held ? "Hold" : "Ready",
      sample: plan?.sampleSize, accept: plan?.acceptanceNumber, reject: held ? undefined : plan.acceptanceNumber + 1,
      minimum, aboveCap: minimum === undefined ? undefined : minimum - cap,
      sampleCap: cap,
      producerRisk: plan?.producerRisk, consumerRisk: plan?.consumerRisk,
    };
  });
  const markdown = path.toLowerCase().endsWith(".md");
  const hasValue = ({ key }) => rows.some((row) => String(row[key] ?? "").trim() !== "");
  let selected;
  if (signoff) selected = columns.filter(({ key }) => key !== "reject");
  else if (markdown) {
    selected = columns.filter((column) => column.markdown && (column.key !== "inspectionInstruction" || hasValue(column)));
  } else selected = columns.filter(hasValue);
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
  return { path, label: signoff ? "Sign-off CSV" : "Inspection sheet", contents };
}

function receivingDockSummary(path, reports, cap, source, conclusion) {
  const docks = new Map();
  for (const { record, result } of reports) {
    if (!docks.has(record.dock)) docks.set(record.dock, { sample: 0, seconds: 0, hold: 0 });
    const dock = docks.get(record.dock);
    if (result.plan === null) {
      ++dock.hold;
    } else {
      const count = result.plan.sampleSize;
      dock.sample += count;
      dock.seconds += count * record.checkSeconds;
    }
  }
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
  return { path, label: "Dock summary", contents };
}

function dailyDockSummary(path, reports, cap, source, conclusion) {
  const days = new Map();
  for (const { record, result: { plan } } of reports) {
    const { receiptDay, dock, checkSeconds, setupMinutes } = record;
    if (!days.has(receiptDay)) days.set(receiptDay, new Map());
    const docks = days.get(receiptDay);
    if (!docks.has(dock)) docks.set(dock, { sample: 0, checkSeconds: 0, setupMinutes: 0, hold: 0 });
    const totals = docks.get(dock);
    if (plan === null) {
      ++totals.hold;
    } else {
      totals.sample += plan.sampleSize;
      totals.checkSeconds += plan.sampleSize * checkSeconds;
      totals.setupMinutes += setupMinutes;
    }
  }

  const headers = ["Receipt Date", "Receiving Dock", "Sample (pcs)", "Check Time (hours)", "Setup Time (hours)", "Lots on Hold"];
  const cells = [];
  for (const date of [...days.keys()].sort()) {
    const docks = days.get(date);
    for (const dock of [...docks.keys()].sort()) {
      const { sample, checkSeconds, setupMinutes, hold } = docks.get(dock);
      cells.push([date, dock, sample, (checkSeconds / 3600).toFixed(2), (setupMinutes / 60).toFixed(2), hold]);
    }
  }

  const sourceName = source === "-" ? "standard input" : markdownText(JSON.stringify(source));
  const contents = path.toLowerCase().endsWith(".md")
    ? [
        "# Daily receiving dock summary", "", conclusion, "",
        `Input ${sourceName}. Tool version \`${ENGINE_VERSION}\`.`,
        `Sample cap of ${cap} pcs per lot. Check and setup times are in person-hours for ready lots.`,
        "Check time uses seconds per piece. Blank setup minutes count as zero.",
        "", markdownRow(headers), markdownRow(headers.map(() => "---")), ...cells.map(markdownRow), "",
      ].join("\n")
    : reportCsv(headers, cells);
  return { path, label: "Daily dock summary", contents };
}

const heldHeaders = ["Inspection Lot", "Part", "Spec Revision"];
const readyHeaders = [...heldHeaders, "Inspection Instruction", "Random Sample", "Accept At Most", "Reject At Least"];

function dockWorkOrders(path, reports, cap, source, conclusion) {
  const { receiptDateHeader } = reports[0].record;
  const dated = receiptDateHeader !== undefined;
  const grouping = dated ? `Grouped by date from column ${JSON.stringify(receiptDateHeader)}.` : undefined;
  const groups = new Map();
  for (const { record, result: { plan } } of reports) {
    const heading = dated ? `${record.receiptDay} - ${record.dock}` : record.dock;
    if (!groups.has(heading)) groups.set(heading, { ready: [], held: [] });
    const { ready, held } = groups.get(heading);
    const [instruction, , , , revision] = record.handoff;
    const keys = [record.lotId, record.part, revision];
    if (plan === null) held.push(keys);
    else ready.push([...keys, instruction, plan.sampleSize, plan.acceptanceNumber, plan.acceptanceNumber + 1]);
  }

  const sourceName = source === "-" ? "standard input" : markdownText(JSON.stringify(source));
  const lines = [
    "# Dock work orders", "", conclusion, "", `Input ${sourceName}. Tool version \`${ENGINE_VERSION}\`.`,
    ...(grouping === undefined ? [] : [markdownText(grouping)]),
    `Sample cap of ${cap} pcs per lot. Sample and defect counts are in pieces.`,
    "Draw a random sample without replacement from each ready lot. Apply the decision counts to the defective pieces found.",
    "Send held lots to a quality supervisor.", "",
  ];
  const headings = [...groups.keys()];
  if (dated) headings.sort(new Intl.Collator("en", { numeric: true }).compare);
  for (const heading of headings) {
    const { ready, held } = groups.get(heading);
    const title = heading.split("#").map(markdownText).join("&#35;");
    lines.push(`## ${title}`, "");
    if (ready.length) {
      lines.push(markdownRow(readyHeaders), markdownRow(readyHeaders.map(() => "---")), ready.map(markdownRow).join("\n"), "");
    }
    if (held.length) {
      lines.push("### Lots on hold", "", markdownRow(heldHeaders), markdownRow(heldHeaders.map(() => "---")),
        held.map(markdownRow).join("\n"), "");
    }
  }
  return { path, label: "Dock work orders", contents: lines.join("\n"), grouping };
}

function reportCsv(headers, cells) {
  return "\uFEFF" + [headers, ...cells].map((row) => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
}

export function writeAcceptanceReports(destinations, reports, cap, source) {
  let ready = 0;
  let sample = 0;
  for (const { result: { plan } } of reports) {
    if (plan === null) continue;
    ++ready;
    sample += plan.sampleSize;
  }
  const hold = reports.length - ready;
  const conclusion = reportConclusion(ready, hold, sample);
  const files = [];
  if (destinations.handoff !== undefined) files.push(inspectionSheet(destinations.handoff, reports, cap, conclusion));
  const dockPath = destinations["dock-summary"];
  if (dockPath !== undefined) files.push(receivingDockSummary(dockPath, reports, cap, source, conclusion));
  if (destinations.signoff !== undefined) files.push(inspectionSheet(destinations.signoff, reports, cap, conclusion, true));
  const dailyPath = destinations["daily-dock-summary"];
  if (dailyPath !== undefined) files.push(dailyDockSummary(dailyPath, reports, cap, source, conclusion));
  const workOrdersPath = destinations["dock-work-orders"];
  if (workOrdersPath !== undefined) files.push(dockWorkOrders(workOrdersPath, reports, cap, source, conclusion));

  const created = [];
  for (const { path, label, contents } of files) {
    try {
      const file = openSync(path, "wx");
      created.push(path);
      try {
        writeFileSync(file, contents, "utf8");
      } finally {
        closeSync(file);
      }
    } catch (error) {
      const remaining = [];
      for (const createdPath of created) {
        try {
          unlinkSync(createdPath);
        } catch (cleanupError) {
          if (cleanupError.code !== "ENOENT") remaining.push(JSON.stringify(createdPath));
        }
      }
      const action = error.code === "EEXIST" ? "Choose a new file name."
        : "Check that the parent folder exists, is writable, and has enough space.";
      const cleanup = remaining.length ? ` Remove the files from this run before retrying: ${remaining.join(", ")}.` : "";
      throw new Error(`Could not write ${label.toLowerCase()} ${JSON.stringify(path)}. ${action}${cleanup}`);
    }
  }
  console.log(conclusion);
  for (const { path, label, grouping } of files) {
    if (grouping !== undefined) console.log(grouping);
    console.log(`${label} written to ${JSON.stringify(path)}.`);
  }
  return hold === 0 ? 0 : 1;
}
