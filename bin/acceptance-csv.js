const requiredHeaders = ["aql", "ltpd"];
const planFields = { aql: "aql", ltpd: "ltpd", alpha: "alpha", beta: "beta", lot_size: "populationSize" };

function csvError(line, column, message, header) {
  const label = Object.hasOwn(planFields, header) ? ` (${header})` : "";
  return new Error(`CSV line ${line}, column ${column}${label}: ${message}`);
}

function readFields(record, line, headers = []) {
  // The sticky match starts at the next CSV field and must end before a comma or at the end of the line.
  const field = /[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^",]*))(?=,|$)/y;
  const fields = [];
  while (true) {
    const match = field.exec(record);
    if (!match) {
      throw csvError(line, fields.length + 1, "Invalid quoting. Close quoted fields on the same line.", headers[fields.length]);
    }
    fields.push((match[1]?.replaceAll('""', '"') ?? match[2]).trim());
    if (field.lastIndex === record.length) return fields;
    ++field.lastIndex;
  }
}

export function parseAcceptanceCsv(text) {
  const lines = text.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/);
  const headerIndex = lines.findIndex((line) => line.trim() !== "");
  if (headerIndex === -1) throw csvError(1, 1, "Expected a header row.");

  const headerLine = headerIndex + 1;
  const headers = readFields(lines[headerIndex], headerLine).map((value) => value.toLowerCase());
  const headerColumns = new Map();
  for (const [index, header] of headers.entries()) {
    if (header === "") throw csvError(headerLine, index + 1, "Header is empty.");
    if (headerColumns.has(header)) throw csvError(headerLine, index + 1, "Duplicate header.", header);
    headerColumns.set(header, index + 1);
  }

  const columns = {};
  for (const [header, name] of Object.entries(planFields)) {
    if (headerColumns.has(header)) columns[name] = headerColumns.get(header);
    else if (requiredHeaders.includes(header)) throw csvError(headerLine, header, "Required header is missing.");
  }

  const records = [];
  for (let i = headerIndex + 1; i < lines.length; ++i) {
    if (lines[i].trim() === "") continue;
    const line = i + 1;
    const fields = readFields(lines[i], line, headers);
    if (fields.length < headers.length) {
      throw csvError(line, fields.length + 1, "Field is missing.", headers[fields.length]);
    }
    if (fields.length > headers.length) {
      throw csvError(line, headers.length + 1, "Unexpected field. Quote values that contain commas.");
    }
    const settings = {};
    for (const [name, column] of Object.entries(columns)) {
      const value = fields[column - 1];
      if (value !== "" || requiredHeaders.includes(name)) settings[name] = value;
    }
    records.push({ line, columns, settings });
  }
  if (records.length === 0) throw csvError(headerLine + 1, 1, "Expected at least one plan row.");
  return records;
}
