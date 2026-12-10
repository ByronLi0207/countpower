const requiredHeaders = ["aql", "ltpd"];
const planFields = { aql: "aql", ltpd: "ltpd", alpha: "alpha", beta: "beta", lot_size: "populationSize" };
const headerAliases = new Map([
  ["lot_id", "lot_id"], ["lot_size", "lot_size"],
  ["producer_risk", "alpha"], ["consumer_risk", "beta"],
]);
const groupedNumber = /^[+-]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;

const csvHeaders = [
  "status", "part", "lot_id", "input_line", "lot_size", "sample_size", "acceptance_number",
  "aql_defective_count", "producer_risk", "ltpd_defective_count", "consumer_risk",
];

function readRecord(text, cursor, csvError, headers = []) {
  const blank = /[^\S\r\n]*(?:\r\n|[\r\n]|$)/y;
  blank.lastIndex = cursor.position;
  while (cursor.position < text.length && blank.test(text)) {
    cursor.position = blank.lastIndex;
    ++cursor.line;
  }
  if (cursor.position === text.length) return null;

  const line = cursor.line;
  // Match at the next field. Only quoted fields can span physical lines.
  const field = /(?:[ \t]*"((?:[^"]|"")*)"[ \t]*|([^",\r\n]*))(?=,|[\r\n]|$)/y;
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
    if (text[cursor.position] === ",") {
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

export function parseAcceptanceCsv(text, source = "CSV") {
  function csvError(line, column, message, header) {
    const label = header === "lot_id" || Object.hasOwn(planFields, header) ? ` (${header})` : "";
    return new Error(`${source} line ${line}, column ${column}${label}: ${message}`);
  }
  text = text.replace(/^\uFEFF/, "");
  const cursor = { position: 0, line: 1 };
  const headerRecord = readRecord(text, cursor, csvError);
  if (!headerRecord) throw csvError(1, 1, "Expected a header row. Add aql and ltpd column names.");

  const headers = headerRecord.fields.map(({ value }) => {
    const header = value.trim().toLowerCase();
    return headerAliases.get(header.replace(/[^\S\r\n]+/g, "_")) ?? header;
  });
  const headerColumns = new Map();
  for (const [index, header] of headers.entries()) {
    const { line } = headerRecord.fields[index];
    if (header === "") throw csvError(line, index + 1, "Header is empty. Name or remove this column.");
    if (headerColumns.has(header)) {
      throw csvError(line, index + 1, `Duplicate header. Keep either this column or column ${headerColumns.get(header)} for ${JSON.stringify(header)}.`, header);
    }
    headerColumns.set(header, index + 1);
  }

  const columns = {};
  for (const [header, name] of Object.entries(planFields)) {
    if (headerColumns.has(header)) columns[name] = headerColumns.get(header);
    else if (requiredHeaders.includes(header)) {
      const message = `Add the missing required column "${header}".`;
      if (source !== "CSV") throw csvError(headerRecord.endLine, headers.length + 1, message, header);
      throw new Error(`${source} line ${headerRecord.line}: ${message}`);
    }
  }

  const partColumn = headerColumns.get("part");
  const lotIdColumn = headerColumns.get("lot_id");
  const records = [];
  for (let row = readRecord(text, cursor, csvError, headers); row; row = readRecord(text, cursor, csvError, headers)) {
    const { line, endLine, fields } = row;
    if (fields.length < headers.length) {
      throw csvError(endLine, fields.length + 1,
        "Field is missing. Add the cell, leaving it empty if optional.", headers[fields.length]);
    }
    if (fields.length > headers.length) {
      throw csvError(fields[headers.length].line, headers.length + 1,
        "Unexpected field. Quote values that contain commas or remove the extra field.");
    }
    const settings = {};
    let fieldLines;
    for (const [name, column] of Object.entries(columns)) {
      const cell = fields[column - 1];
      let value = cell.value.trim();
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
    const record = { line, columns, settings };
    if (partColumn !== undefined) record.part = fields[partColumn - 1].value;
    if (lotIdColumn !== undefined) record.lotId = fields[lotIdColumn - 1].value;
    if (fieldLines) record.fieldLines = fieldLines;
    records.push(record);
  }
  if (records.length === 0) {
    throw csvError(headerRecord.endLine + 1, 1, "Expected at least one plan row. Add a row with AQL and LTPD values.");
  }
  return records;
}

function escapeCell(value) {
  const text = String(value ?? "");
  return /[,"\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export function serializeAcceptanceCsv(reports) {
  const rows = [csvHeaders.join(",")];
  for (const { record, result } of reports) {
    const { populationSize, aqlDefectiveCount, ltpdDefectiveCount, plan } = result;
    const cells = [
      plan === null ? "infeasible" : "met", record.part, record.lotId, record.line ?? 1,
      populationSize, plan?.sampleSize, plan?.acceptanceNumber,
      aqlDefectiveCount, plan?.producerRisk, ltpdDefectiveCount, plan?.consumerRisk,
    ];
    rows.push(cells.map(escapeCell).join(","));
  }
  return rows.join("\r\n") + "\r\n";
}
