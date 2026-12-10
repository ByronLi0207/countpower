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

test("acceptance CSV identifies missing and ambiguous headers", () => {
  assert.throws(() => parseAcceptanceCsv("aql,alpha,beta"), /CSV line 1, column ltpd:.*missing/i);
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
