import { percentToFraction } from "./percent.js";

const requiredHeaders = ["aql", "ltpd"];
const planFields = { aql: "aql", ltpd: "ltpd", alpha: "alpha", beta: "beta", lot_size: "populationSize" };
const headerAliases = new Map([
  ["lot_id", "lot_id"], ["lot_number", "lot_id"], ["lot_size", "lot_size"],
  ["producer_risk", "alpha"], ["consumer_risk", "beta"],
]);
const quantityHeaders = new Set(["quantity", "qty", "received_quantity", "received_qty", "received_qty_(pcs)", "lot_size_(pcs)"]);
const percentAliases = new Map([
  ["aql_%", "aql"], ["ltpd_%", "ltpd"], ["producer_risk_%", "alpha"], ["consumer_risk_%", "beta"],
]);
const receivingMetadata = new Set(["supplier", "po", "po_number"]);
const handoffAliases = new Map([
  ["inspection_lot", "lot_id"], ["received_qty_(pcs)", "lot_size"], ["lot_size_(pcs)", "lot_size"],
  ["inspection_instruction", "inspection_instruction"],
  ["part_number", "part"], ["sku", "part"], ["po_number", "po_number"],
  ["supplier_batch", "supplier_batch"], ["receiving_dock", "receiving_dock"],
  ["spec_revision", "spec_revision"], ["spec_version", "spec_revision"],
  ["receipt_date", "receipt_date"], ["receiving_date", "receipt_date"],
  ["producer_risk_limit", "alpha"], ["consumer_risk_limit", "beta"],
]);
const receivingAliases = new Map([
  ["receipt_line", "lot_id"], ["receipt_line_number", "lot_id"],
  ["received_quantity_[ea]", "lot_size"], ["received_quantity_(ea)", "lot_size"],
]);
const handoffFields = [
  "inspection_instruction", "po_number", "supplier_batch", "receiving_dock", "spec_revision", "receipt_date",
];
const groupedNumber = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;
const decimalNumber = /^\+?(?:\d+(?:\.\d+)?|\.\d+)$/;

export function qualityFraction(value, name, percent, error) {
  const text = value.trim();
  if (!percent && !text.endsWith("%")) return value;

  const fraction = percentToFraction(text, error);
  if (fraction === "1" && name === "aql") {
    throw error("Enter an AQL below 100% and an LTPD greater than AQL.");
  }
  return fraction;
}

const csvHeaders = [
  "status", "part", "lot_id", "input_line", "lot_size", "sample_size", "acceptance_number",
  "aql_defective_count", "producer_risk", "ltpd_defective_count", "consumer_risk",
];

function readRecord(text, cursor, csvError, { delimiter, blank, field }, headers = []) {
  blank.lastIndex = cursor.position;
  while (cursor.position < text.length && blank.test(text)) {
    cursor.position = blank.lastIndex;
    ++cursor.line;
  }
  if (cursor.position === text.length) return null;

  const line = cursor.line;
  // Match at the next field. Only quoted fields can span physical lines.
  field.lastIndex = cursor.position;
  const fields = [];
  while (true) {
    const match = field.exec(text);
    if (!match) {
      throw csvError(cursor.line, fields.length + 1,
        "Invalid quoting. Quote the whole field and double any quotes inside it.", headers[fields.length]);
    }
    const [, quoted, unquoted] = match;
    fields.push({ value: quoted?.replaceAll('""', '"') ?? unquoted, line: cursor.line });
    cursor.line += quoted?.match(/\r\n|[\r\n]/g)?.length ?? 0;
    cursor.position = field.lastIndex;
    if (text[cursor.position] === delimiter) {
      ++field.lastIndex;
      continue;
    }
    const endLine = cursor.line;
    if (cursor.position < text.length) {
      cursor.position += text.startsWith("\r\n", cursor.position) ? 2 : 1;
      ++cursor.line;
    }
    return { line, endLine, fields };
  }
}

function receiptDay(value, order = "month-first") {
  const yearFirst = /^(\d{4})([-/])(\d{1,2})\2(\d{1,2})$/.exec(value);
  const yearLast = /^(\d{1,2})([-/])(\d{1,2})\2(\d{4})$/.exec(value);
  if (!yearFirst && !yearLast) return;
  const [year, first, second] = yearFirst
    ? [yearFirst[1], yearFirst[3], yearFirst[4]]
    : [yearLast[4], yearLast[1], yearLast[3]];
  if (year === "0000") return;
  const [month, day] = yearLast && order === "day-first" ? [second, first] : [first, second];
  const iso = `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}`;
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isFinite(date.getTime()) && date.toISOString().startsWith(`${iso}T`)) return iso;
}

function reportReceiptDay(value, order, error) {
  const day = receiptDay(value, order);
  if (order !== undefined) {
    if (day !== undefined) return day;
    const format = order === "day-first" ? "D/M/YYYY" : "M/D/YYYY";
    throw error(`Enter a valid ${order} date as ${format}, or use YYYY-MM-DD.`);
  }

  const dayFirst = receiptDay(value, "day-first");
  if (dayFirst !== undefined && dayFirst !== day) {
    const correction = day === undefined
      ? `Date ${JSON.stringify(value)} is day-first. Use --date-order day-first to read this column.`
      : `Ambiguous date ${JSON.stringify(value)}. Use --date-order month-first or --date-order day-first to match the column.`;
    throw error(`${correction} You can also convert dates to YYYY-MM-DD.`);
  }
  if (day === undefined) throw error("Enter a valid date as YYYY-MM-DD, YYYY/M/D, or M/D/YYYY.");
  return day;
}

export function parseAcceptanceCsv(text, source = "CSV", {
  handoff = false, dockSummary = false, signoff = false, dailyDockSummary = false, dockWorkOrders = false, dateOrder,
  percent = false, receivedQty = false, tsv = false,
} = {}) {
  function csvError(line, column, message, header) {
    const label = header && (handoff || header === "lot_id" || Object.hasOwn(planFields, header)) ? ` (${header})` : "";
    return new Error(`${source} line ${line}, column ${column}${label}: ${message}`);
  }
  function readTime(cell, column, header, correction) {
    const text = cell.value.trim();
    if (text.includes(",") && !groupedNumber.test(text)) {
      throw csvError(cell.line, column, "Invalid thousands grouping. Use no commas or group digits as in 1,250.", header);
    }
    const value = text.replaceAll(",", "");
    const number = Number(value);
    if (!decimalNumber.test(value) || number > Number.MAX_SAFE_INTEGER) {
      throw csvError(cell.line, column, correction, header);
    }
    return number;
  }
  const strictReceivingAliases = signoff || dailyDockSummary || dockWorkOrders;
  const checkTimeRequired = dockSummary || dailyDockSummary;
  const dockRequired = checkTimeRequired || dockWorkOrders;
  const requiredColumns = requiredHeaders.map((header) => [header, header]);
  if (handoff) requiredColumns.push(["lot_id", "Inspection Lot"], ["lot_size", "Received Qty (pcs)"]);
  if (dockRequired) requiredColumns.push(["receiving_dock", "Receiving Dock"]);
  if (checkTimeRequired) requiredColumns.push(["check_seconds", "Check (s/pc)"]);
  if (dailyDockSummary) requiredColumns.push(["receipt_date", "Receipt Date"]);
  const workOrderColumns = [["part", "Part"], ["spec_revision", "Spec Revision"], ["inspection_instruction", "Inspection Instruction"]];
  if (dockWorkOrders) requiredColumns.push(...workOrderColumns);
  text = text.replace(/^\uFEFF/, "");
  const cursor = { position: 0, line: 1 };
  const delimiter = tsv ? "\t" : ",";
  const padding = tsv ? " " : " \t";
  const format = {
    delimiter,
    // In TSV, a line containing tabs represents fields even when all are empty.
    blank: tsv ? /[^\S\t\r\n]*(?:\r\n|[\r\n]|$)/y : /[^\S\r\n]*(?:\r\n|[\r\n]|$)/y,
    field: new RegExp(
      String.raw`(?:[${padding}]*"((?:[^"]|"")*)"[${padding}]*|([^"${delimiter}\r\n]*))(?=${delimiter}|[\r\n]|$)`, "y",
    ),
  };
  const headerRecord = readRecord(text, cursor, csvError, format);
  if (!headerRecord) {
    const names = requiredColumns.map(([, name]) => JSON.stringify(name)).join(", ");
    throw csvError(1, 1, `Expected a header row. Add the required columns ${names}.`);
  }

  const quantityColumns = [];
  const fallbackAliases = new Map();
  const inputHeaders = headerRecord.fields.map(({ value }) => value.trim());
  const normalizedHeaders = inputHeaders.map((header) => header.toLowerCase()
    .replace(/[^\S\r\n]+/g, "_").replace(/^(aql|ltpd|producer_risk|consumer_risk)%$/, "$1_%"));
  const compareQuantityAliases = strictReceivingAliases && receivedQty && normalizedHeaders.includes("received_qty")
    && !normalizedHeaders.some((header) => (handoffAliases.get(header) ?? headerAliases.get(header)) === "lot_size");
  const explicitLotId = normalizedHeaders.includes("lot_id") || normalizedHeaders.includes("inspection_lot");
  // In legacy reports, Lot Number still takes precedence over Receipt Line.
  const lotNumberIsFallback = !handoff || (!strictReceivingAliases && explicitLotId);
  const headers = normalizedHeaders.map((normalized, index) => {
    const header = inputHeaders[index].toLowerCase();
    if (!handoff && quantityHeaders.has(normalized)) quantityColumns.push(index + 1);
    if (!handoff && receivingMetadata.has(normalized)) return normalized;
    if (checkTimeRequired && normalized === "check_(s/pc)") return "check_seconds";
    if (dailyDockSummary && normalized === "setup_(min/lot)") return "setup_minutes";
    const dateAlias = dailyDockSummary && normalized === "receiving_date" ? "receipt_date" : undefined;
    const exportAlias = receivedQty && normalized === "received_qty" ? "lot_size"
      : normalized === "item" ? "part" : percentAliases.get(normalized) ?? dateAlias;
    if (exportAlias !== undefined || (lotNumberIsFallback && normalized === "lot_number")) {
      fallbackAliases.set(index, exportAlias ?? "lot_id");
      return header;
    }
    const alias = receivingAliases.get(normalized);
    if (alias !== undefined) {
      if (strictReceivingAliases && !(compareQuantityAliases && alias === "lot_size")) return alias;
      if (handoff) fallbackAliases.set(index, alias);
    }
    return (handoff ? handoffAliases.get(normalized) : undefined) ?? headerAliases.get(normalized) ?? header;
  });
  // Use export aliases only when an established header is absent.
  if (fallbackAliases.size > 0) {
    const primaryHeaders = new Set(headers);
    for (const [index, alias] of fallbackAliases) {
      if (!primaryHeaders.has(alias)) headers[index] = alias;
    }
  }
  const headerColumns = new Map();
  for (const [index, header] of headers.entries()) {
    const { line } = headerRecord.fields[index];
    if (header === "") throw csvError(line, index + 1, "Header is empty. Name or remove this column.");
    if (headerColumns.has(header)) {
      throw csvError(line, index + 1, `Duplicate header. Keep either this column or column ${headerColumns.get(header)} for ${JSON.stringify(header)}.`, header);
    }
    headerColumns.set(header, index + 1);
  }

  const missing = requiredColumns.filter(([header]) => !headerColumns.has(header));
  if (missing.length) {
    const names = missing.map(([, name]) => JSON.stringify(name)).join(", ");
    const plural = missing.length === 1 ? "" : "s";
    const message = `Add the missing required column${plural} ${names}.`;
    if (source === "CSV" && !handoff && !dockSummary) throw new Error(`${source} line ${headerRecord.line}: ${message}`);
    const [header] = missing[0];
    const label = missing.length === 1 && requiredHeaders.includes(header) ? header : undefined;
    throw csvError(headerRecord.endLine, headers.length + 1, message, label);
  }
  if (receivedQty && !headerColumns.has("lot_size")) {
    const quantityCandidates = normalizedHeaders.flatMap((header, index) => {
      const hasUnit = /^(?:received_(?:qty|quantity)|lot_size)_?(?:\(|\[)/.test(header);
      return quantityHeaders.has(header) || hasUnit ? [index] : [];
    });
    const index = quantityCandidates.length === 1 ? quantityCandidates[0] : headers.length;
    const correction = index < headers.length
      ? `If ${JSON.stringify(inputHeaders[index])} contains the total pieces, rename it to`
      : "Rename the column containing the total pieces to";
    throw csvError(headerRecord.fields[index]?.line ?? headerRecord.endLine, index + 1,
      `${correction} "Received Qty" or "Lot Size". Omit --received-qty for independent trials.`);
  }

  const columns = {};
  for (const [header, name] of Object.entries(planFields)) {
    if (headerColumns.has(header)) columns[name] = headerColumns.get(header);
  }
  const partColumn = headerColumns.get("part");
  const lotIdColumn = headerColumns.get("lot_id");
  const percentFields = new Set(Object.entries(columns).filter(([name, column]) =>
    percentAliases.get(normalizedHeaders[column - 1]) === name).map(([name]) => name));
  const reportColumns = percent || receivedQty || percentFields.size > 0 || normalizedHeaders[partColumn - 1] === "item"
    || (lotNumberIsFallback && normalizedHeaders.includes("lot_number"));
  const inputColumns = Object.fromEntries([
    ["AQL", columns.aql], ["LTPD", columns.ltpd], ["alpha", columns.alpha], ["beta", columns.beta],
    ["lot size", columns.populationSize], ["part", partColumn], ["lot ID", lotIdColumn],
  ].filter(([, column]) => column !== undefined).map(([name, column]) => [name, inputHeaders[column - 1]]));
  const metadataColumns = handoff ? [] : normalizedHeaders
    .map((header, index) => receivingMetadata.has(header) ? index : -1)
    .filter((index) => index >= 0);
  const handoffColumns = handoffFields.map((field) => headerColumns.get(field));
  const dockColumn = headerColumns.get("receiving_dock");
  const checkColumn = headerColumns.get("check_seconds");
  const receiptDateColumn = headerColumns.get("receipt_date");
  const dateColumn = receiptDateColumn ?? (dockWorkOrders ? headerColumns.get("date") : undefined);
  const dateHeader = dateColumn === undefined ? undefined : headerRecord.fields[dateColumn - 1].value.trim();
  const setupColumn = headerColumns.get("setup_minutes");
  const records = [];
  const lotIdLines = new Map();
  for (let row = readRecord(text, cursor, csvError, format, headers); row;
    row = readRecord(text, cursor, csvError, format, headers)) {
    const { line, endLine, fields } = row;
    if (fields.length < headers.length) {
      throw csvError(endLine, fields.length + 1,
        "Field is missing. Add the cell, leaving it empty if optional.", headers[fields.length]);
    }
    if (fields.length > headers.length) {
      throw csvError(fields[headers.length].line, headers.length + 1,
        `Unexpected field. Quote values that contain ${tsv ? "tabs" : "commas"} or remove the extra field.`);
    }
    const settings = {};
    let fieldLines;
    let usesPercentSuffix = false;
    for (const [name, column] of Object.entries(columns)) {
      const cell = fields[column - 1];
      let value = cell.value.trim();
      if (requiredHeaders.includes(name)) {
        usesPercentSuffix ||= value.endsWith("%");
        value = qualityFraction(value, name, percent || percentFields.has(name), (message) =>
          csvError(cell.line, column, message, headers[column - 1]));
      } else if ((name === "alpha" || name === "beta") && value !== "" &&
          (percentFields.has(name) || value.endsWith("%"))) {
        usesPercentSuffix ||= value.endsWith("%");
        value = percentToFraction(value, (message) => csvError(cell.line, column, message, headers[column - 1]));
      }
      if (value.includes(",")) {
        if (!groupedNumber.test(value)) {
          throw csvError(cell.line, column, "Invalid thousands grouping. Use no grouping commas or group digits as in 1,250. Use a decimal point for fractions.", headers[column - 1]);
        }
        value = value.replaceAll(",", "").replace(/^\+/, "");
        if (name === "populationSize") value = value.replace(/\.0+$/, "");
      }
      if (value !== "") settings[name] = value;
      else if (requiredHeaders.includes(name)) {
        throw csvError(cell.line, column, "Enter a decimal fraction from 0 to 1.", name);
      }
      if (cell.line !== line) {
        fieldLines ??= {};
        fieldLines[name] = cell.line;
      }
    }
    if (settings.populationSize === undefined) {
      const column = quantityColumns.find((number) => fields[number - 1].value.trim() !== "");
      if (column !== undefined) {
        const quantity = JSON.stringify(inputHeaders[column - 1]);
        const correction = columns.populationSize === undefined
          ? 'If it gives the lot size in pieces, rename the column to "Lot Size".'
            + (normalizedHeaders[column - 1] === "received_qty" ? " You can also use --received-qty." : "")
          : `Enter the lot size in pieces in ${JSON.stringify(inputHeaders[columns.populationSize - 1])} (column ${columns.populationSize}).`;
        throw csvError(fields[column - 1].line, column, `${quantity} has a value but the lot size is missing. `
          + `${correction} Clear the quantity cell to plan for independent trials.`);
      }
    }
    const record = { line, columns, settings };
    if (partColumn !== undefined) record.part = fields[partColumn - 1].value;
    if (lotIdColumn !== undefined) record.lotId = fields[lotIdColumn - 1].value;
    if (reportColumns || usesPercentSuffix) record.inputColumns = inputColumns;
    if (metadataColumns.length > 0) {
      record.receivingMetadata = Object.fromEntries(metadataColumns.map((index) => [inputHeaders[index], fields[index].value]));
    }
    if (handoff) {
      const lotId = record.lotId.trim();
      for (const [column, value, header, message] of [
        [lotIdColumn, lotId, "Inspection Lot", "Enter the lot ID."],
        [columns.populationSize, settings.populationSize, "Received Qty (pcs)", "Enter the lot size in whole pieces."],
      ]) {
        if (!value) throw csvError(fields[column - 1].line, column, message, header);
      }
      const lotIdLine = fields[lotIdColumn - 1].line;
      const firstLine = lotIdLines.get(lotId);
      if (firstLine !== undefined) {
        const header = headerRecord.fields[lotIdColumn - 1].value.trim();
        throw csvError(lotIdLine, lotIdColumn,
          `Duplicate lot ID ${JSON.stringify(lotId)}. It first appears on line ${firstLine}, column ${lotIdColumn}. `
          + "Keep one row per inspection lot by removing the duplicate row or correcting its lot ID.", header);
      }
      lotIdLines.set(lotId, lotIdLine);
      record.handoff = handoffColumns.map((column) => column === undefined ? "" : fields[column - 1].value);
    }
    if (dockRequired) {
      const dock = fields[dockColumn - 1];
      const dockName = dock.value.trim();
      if (!dockName) throw csvError(dock.line, dockColumn, "Enter the dock name.", "Receiving Dock");
      record.dock = dockName;
    }
    if (checkTimeRequired) {
      record.checkSeconds = readTime(fields[checkColumn - 1], checkColumn, "Check (s/pc)",
        "Enter a nonnegative number of seconds per piece, such as 28 or 28.5.");
    }
    if (dailyDockSummary || (dockWorkOrders && dateColumn !== undefined)) {
      const date = fields[dateColumn - 1];
      const value = date.value.trim();
      if (dockWorkOrders || dateOrder !== undefined) {
        record.receiptDay = reportReceiptDay(value, dateOrder,
          (message) => csvError(date.line, dateColumn, message, dateHeader));
        if (dockWorkOrders) record.receiptDateHeader = dateHeader;
      } else {
        record.receiptDay = receiptDay(value);
      }
      if (record.receiptDay === undefined) {
        throw csvError(date.line, dateColumn, "Enter a valid date as YYYY-MM-DD, YYYY/M/D, or M/D/YYYY. "
          + "Convert day-first exports to YYYY-MM-DD.", "Receipt Date");
      }
    }
    if (dailyDockSummary) {
      const setup = fields[setupColumn - 1];
      record.setupMinutes = setup?.value.trim() ? readTime(setup, setupColumn, "Setup (min/lot)",
        "Enter a nonnegative number of setup minutes per lot, such as 5 or 5.5.") : 0;
    }
    if (dockWorkOrders) {
      for (const [header, label] of workOrderColumns) {
        const column = headerColumns.get(header);
        const cell = fields[column - 1];
        if (!cell.value.trim()) throw csvError(cell.line, column, `Enter a value for ${label}.`, label);
      }
    }
    if (fieldLines) record.fieldLines = fieldLines;
    records.push(record);
  }
  if (records.length === 0) {
    throw csvError(headerRecord.endLine + 1, 1, "Expected at least one plan row. Add a row with AQL and LTPD values.");
  }
  return records;
}

export function escapeCell(value) {
  const text = String(value ?? "");
  return /[,"\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function serializeAcceptanceCsv(reports) {
  const metadataHeaders = Object.keys(reports[0]?.record.receivingMetadata ?? {});
  const rows = [[...csvHeaders, ...metadataHeaders].map(escapeCell).join(",")];
  for (const { record, result } of reports) {
    const { populationSize, aqlDefectiveCount, ltpdDefectiveCount, plan } = result;
    const cells = [
      plan === null ? "infeasible" : "met", record.part, record.lotId, record.line ?? 1,
      populationSize, plan?.sampleSize, plan?.acceptanceNumber,
      aqlDefectiveCount, plan?.producerRisk, ltpdDefectiveCount, plan?.consumerRisk,
      ...metadataHeaders.map((header) => record.receivingMetadata?.[header]),
    ];
    rows.push(cells.map(escapeCell).join(","));
  }
  return rows.join("\r\n") + "\r\n";
}
