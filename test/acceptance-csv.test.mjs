import assert from "node:assert/strict";
import test from "node:test";
import { parseAcceptanceCsv } from "../bin/acceptance-csv.js";

test("acceptance CSV handles spreadsheet formatting and retains physical line numbers", () => {
  const text = [
    "\uFEFF",
    'Supplier item, "LOT_SIZE" , BETA,Aql,LTPD,ALPHA',
    '"Valve, 3""", "1,200", 0.10,0.015,0.06,0.05',
    "  ",
    "Seal,,0.10,0.02,0.08,0.05",
    "",
  ].join("\r\n");
  const columns = { aql: 4, ltpd: 5, alpha: 6, beta: 3, populationSize: 2 };
  assert.deepEqual(parseAcceptanceCsv(text), [
    {
      line: 3, columns,
      settings: { aql: "0.015", ltpd: "0.06", alpha: "0.05", beta: "0.10", populationSize: "1,200" },
    },
    { line: 5, columns, settings: { aql: "0.02", ltpd: "0.08", alpha: "0.05", beta: "0.10" } },
  ]);
});

test("acceptance CSV permits risk and lot_size columns to be omitted", () => {
  assert.deepEqual(parseAcceptanceCsv("aql,ltpd\n0.02,0.08"), [{
    line: 2,
    columns: { aql: 1, ltpd: 2 },
    settings: { aql: "0.02", ltpd: "0.08" },
  }]);
});

test("acceptance CSV recognizes a spreadsheet lot size header", () => {
  const [record] = parseAcceptanceCsv('Part, Lot Size ,AQL,LTPD\r\nBolt,"1,200",.01,.05');
  assert.equal(record.columns.populationSize, 2);
  assert.equal(record.settings.populationSize, "1,200");
  assert.throws(() => parseAcceptanceCsv("aql,ltpd,lot_size,Lot Size"), /column 4 \(lot_size\):.*duplicate/i);
});

test("acceptance CSV uses spreadsheet producer and consumer risk headers", () => {
  const [record] = parseAcceptanceCsv([
    "Part,Lot ID,Lot Size,AQL,LTPD,Producer Risk,Consumer Risk",
    "Bolt,000243,1200,.01,.05,.01,.05",
  ].join("\n"));
  assert.deepEqual(record.columns, { aql: 4, ltpd: 5, alpha: 6, beta: 7, populationSize: 3 });
  assert.deepEqual(record.settings, { aql: ".01", ltpd: ".05", alpha: ".01", beta: ".05", populationSize: "1200" });
});

test("acceptance CSV rejects risk headers that map to the same limit", () => {
  assert.throws(
    () => parseAcceptanceCsv("AQL,LTPD,alpha,Producer Risk\n.01,.05,.03,.01", "risks.csv"),
    /risks\.csv line 1, column 4 \(alpha\):.*duplicate.*keep.*column 3/i,
  );
  assert.throws(
    () => parseAcceptanceCsv("AQL,LTPD,consumer_risk,beta\n.01,.05,.05,.10", "risks.csv"),
    /risks\.csv line 1, column 4 \(beta\):.*duplicate.*keep.*column 3/i,
  );
});

test("acceptance CSV recognizes nonbreaking spaces in spreadsheet lot headers", () => {
  const [record] = parseAcceptanceCsv([
    "Part,Lot\u00a0ID,Lot\u00a0Size,AQL,LTPD",
    "Housing seal,000243,240,.005,.03",
  ].join("\n"));
  assert.equal(record.lotId, "000243");
  assert.equal(record.columns.populationSize, 3);
  assert.equal(record.settings.populationSize, "240");
  assert.throws(
    () => parseAcceptanceCsv("AQL,LTPD,Lot ID,Lot\u00a0ID\n.005,.03,000243,000244", "erp.csv"),
    /erp\.csv line 1, column 4 \(lot_id\):.*duplicate.*keep.*column 3/i,
  );
});

test("acceptance CSV handles quoted spreadsheet notes with line breaks", () => {
  const records = parseAcceptanceCsv([
    "\uFEFFPart,Notes,lot_size,aql,ltpd",
    'Bolt,"hold, inspect dock 3',
    "",
    'verify label ""A""","1,200",.01,.05',
    "",
    'Seal,"release",,.02,.08',
  ].join("\r\n"));
  assert.deepEqual(records.map(({ line, settings }) => [line, settings]), [
    [2, { aql: ".01", ltpd: ".05", populationSize: "1,200" }],
    [6, { aql: ".02", ltpd: ".08" }],
  ]);
  assert.deepEqual(records[0].fieldLines, { aql: 4, ltpd: 4, populationSize: 4 });
});

test("acceptance CSV locates a required blank cell after a multiline field", () => {
  assert.throws(
    () => parseAcceptanceCsv('Notes,aql,ltpd\r\n"dock 3\r\nhold",,.05'),
    /CSV line 3, column 2 \(aql\):.*enter.*decimal/i,
  );
});

test("acceptance CSV identifies missing and ambiguous headers", () => {
  assert.throws(() => parseAcceptanceCsv("aql,alpha,beta"), /CSV line 1:.*add.*missing.*"ltpd"/i);
  assert.throws(() => parseAcceptanceCsv("aql,ltpd,alpha,,beta"), /CSV line 1, column 4:.*empty/i);
  assert.throws(() => parseAcceptanceCsv("aql,ltpd,alpha,beta,AQL"), /CSV line 1, column 5 \(aql\):.*duplicate/i);
});

test("acceptance CSV locates malformed fields and incomplete rows", () => {
  const header = "lot_size,aql,ltpd,alpha,beta\r\n\r\n";
  const problems = [
    ['"1,200,0.02,0.06,0.05,0.10', /CSV line 3, column 1 \(lot_size\):.*quot/i],
    ['"1200"extra,0.02,0.06,0.05,0.10', /CSV line 3, column 1 \(lot_size\):.*quot/i],
    ["1200,0.02,0.06,0.05", /CSV line 3, column 5 \(beta\):.*missing/i],
    ["1,200,0.02,0.06,0.05,0.10", /CSV line 3, column 6:.*quote.*commas/i],
    ["", /CSV line 2, column 1:.*plan row/i],
  ];
  for (const [row, message] of problems) {
    assert.throws(() => parseAcceptanceCsv(header + row), message);
  }
});
