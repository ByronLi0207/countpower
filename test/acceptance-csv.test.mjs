import assert from "node:assert/strict";
import test from "node:test";
import { parseAcceptanceCsv } from "../bin/acceptance-csv.js";

test("acceptance CSV handles spreadsheet formatting and retains physical line numbers", () => {
  const text = [
    "\uFEFF",
    'Supplier item, Notes, "LOT_SIZE" , BETA,Aql,LTPD,ALPHA',
    '"Valve, 3""","hold, inspect dock 3',
    "",
    'verify label ""A""", "1,200", 0.10,0.015,0.06,0.05',
    "  ",
    "Seal,release,,0.10,0.02,0.08,0.05",
    "",
  ].join("\r\n");
  const columns = { aql: 5, ltpd: 6, alpha: 7, beta: 4, populationSize: 3 };
  assert.deepEqual(parseAcceptanceCsv(text), [
    {
      line: 3, columns,
      settings: { aql: "0.015", ltpd: "0.06", alpha: "0.05", beta: "0.10", populationSize: "1200" },
      fieldLines: { aql: 5, ltpd: 5, alpha: 5, beta: 5, populationSize: 5 },
    },
    { line: 7, columns, settings: { aql: "0.02", ltpd: "0.08", alpha: "0.05", beta: "0.10" } },
  ]);
});

test("acceptance CSV recognizes spreadsheet risk headers and nonbreaking spaces in lot headers", () => {
  const [record] = parseAcceptanceCsv([
    "Part,Lot\u00a0ID,Lot\u00a0Size,AQL,LTPD,Producer Risk,Consumer Risk",
    "Bolt,000243,1200,.01,.05,.01,.05",
  ].join("\n"));
  assert.equal(record.lotId, "000243");
  assert.deepEqual(record.columns, { aql: 4, ltpd: 5, alpha: 6, beta: 7, populationSize: 3 });
  assert.deepEqual(record.settings, { aql: ".01", ltpd: ".05", alpha: ".01", beta: ".05", populationSize: "1200" });
});

test("acceptance CSV rejects different headers that map to the same column", () => {
  for (const [headers, name] of [
    ["alpha,Producer Risk", "alpha"],
    ["consumer_risk,beta", "beta"],
    ["lot_size,Lot Size", "lot_size"],
    ["Lot ID,Lot\u00a0ID", "lot_id"],
  ]) {
    assert.throws(
      () => parseAcceptanceCsv(`aql,ltpd,${headers}`, "input.csv"),
      new RegExp(`input\\.csv line 1, column 4 \\(${name}\\):.*duplicate.*keep.*column 3`, "i"),
    );
  }
});

test("acceptance CSV identifies missing and ambiguous headers", () => {
  assert.throws(() => parseAcceptanceCsv("aql,alpha,beta"), /CSV line 1:.*add.*missing.*"ltpd"/i);
  assert.throws(() => parseAcceptanceCsv("aql,ltpd,alpha,,beta"), /CSV line 1, column 4:.*empty/i);
  assert.throws(() => parseAcceptanceCsv("aql,ltpd,alpha,beta,AQL"), /CSV line 1, column 5 \(aql\):.*duplicate/i);
});

test("acceptance CSV lists all missing required headers for each report", () => {
  for (const [options, required] of [
    [{}, ['"aql"', '"ltpd"']],
    [{ handoff: true }, ['"aql"', '"ltpd"', '"Inspection Lot"', '"Received Qty (pcs)"']],
    [{ handoff: true, dockSummary: true }, [
      '"aql"', '"ltpd"', '"Inspection Lot"', '"Received Qty (pcs)"', '"Receiving Dock"', '"Check (s/pc)"',
    ]],
  ]) {
    const names = required.join(", ");
    assert.throws(() => parseAcceptanceCsv("Part\nSeal", "lots.csv", options), {
      message: `lots.csv line 1, column 2: Add the missing required columns ${names}.`,
    });
    assert.throws(() => parseAcceptanceCsv("", "lots.csv", options), {
      message: `lots.csv line 1, column 1: Expected a header row. Add the required columns ${names}.`,
    });
  }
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
