import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const header = "Inspection Lot,Received Qty (pcs),AQL,LTPD,Alpha,Beta, RECEIVING  DOCK , Check (S/PC) ";
const datedHeader = `${header}, Receipt Date `;
const setupHeader = `${datedHeader}, Setup (min/lot) `;

function runDaily(t, input, extension = "csv", extra = []) {
  const dir = mkdtempSync(join(tmpdir(), "countpower-daily-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "erp-receipts.csv");
  const report = join(dir, `staffing.${extension}`);
  writeFileSync(source, input);
  const { error, status, stdout, stderr } = spawnSync(process.execPath, [
    cli, "acceptance", "--input", source, "--max", "3", "--daily-dock-summary", report, ...extra,
  ], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", LANG: "C" } });
  assert.ifError(error);
  return { source, report, status, stdout, stderr };
}

test("daily dock CSV sorts days and docks and counts work for ready lots only", (t) => {
  const input = [
    `\uFEFF${setupHeader}`,
    'L-041,40,0,.95,,,"Dock A, Lane 1",360,2026-12-08,',
    "L-800,800,.005,.02,,,Dock B,34,2026-12-07,120",
    'L-040,40,0,.95,,," Dock A, Lane 1 ","1,250",12/7/2026,5.5',
    "",
    'L-008,8,.3,.6,.15,.30,"Dock A, Lane 1",600.5,2026-12-07,12',
    'L-801,800,.005,.02,,,"Dock A, Lane 1",34,2026-12-07,60',
    "",
  ].join("\r\n");
  const { report, status, stdout, stderr } = runDaily(t, input);
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "3 lots ready. 2 lots on hold. Sample 5 pcs from ready lots.",
    `Daily dock summary written to ${JSON.stringify(report)}.`,
  ]);

  // Either 40-piece lot needs one draw: the consumer risk is 2/40 and the
  // producer risk is zero. The 8-piece lot needs three draws, accepting up
  // to one defect. Its risks are 6/56 and 16/56 by counting triples.
  // Dock A on Dec 7 needs (1,250 + 3 × 600.5) / 3,600 = 0.8476... check
  // hours and (5.5 + 12) / 60 = 0.2916... setup hours.
  assert.equal(readFileSync(report, "utf8"), [
    "\uFEFFReceipt Date,Receiving Dock,Sample (pcs),Check Time (hours),Setup Time (hours),Lots on Hold",
    '2026-12-07,"Dock A, Lane 1",4,0.85,0.29,1',
    "2026-12-07,Dock B,0,0.00,0.00,1",
    '2026-12-08,"Dock A, Lane 1",1,0.10,0.00,0',
    "",
  ].join("\r\n"));
});

test("daily dock Markdown puts run details above the table and setup can be omitted", (t) => {
  const { report, status, stderr } = runDaily(t, `${datedHeader}\nL-040,40,0,.95,,,Dock | A,720,2026-12-07\n`, "md");
  assert.equal(status, 0, stderr);
  const markdown = readFileSync(report, "utf8");
  assert.match(markdown, /^# Daily receiving dock summary\n\n1 lot ready\. 0 lots on hold\. Sample 1 pcs from ready lots\./);
  assert.match(markdown, /erp-receipts\.csv.*Tool version `\d+\.\d+\.\d+`/);
  assert.match(markdown, /Sample cap of 3 pcs per lot\. Check and setup times are in person-hours for ready lots\./);
  assert.match(markdown, /^\| 2026-12-07 \| Dock &#124; A \| 1 \| 0\.20 \| 0\.00 \| 0 \|$/m);
});

test("invalid daily dock inputs identify the file and cell and leave no report", (t) => {
  const inputs = [
    [`${header}\n`, /line 1, column 9.*Add.*Receipt Date/i],
    [`${setupHeader}\n\nL-040,40,0,.95,,,Dock A,720,2026-02-29,12\n`, /line 3, column 9.*YYYY-MM-DD/i],
    [`${setupHeader}\nL-040,40,0,.95,,,Dock A,720,2026-12-07,-4\n`, /line 2, column 10.*nonnegative.*minutes/i],
    [`${setupHeader}\nL-040,40,0,.95,,,Dock A,720,2026-12-07,"12,50"\n`, /line 2, column 10.*1,250/i],
  ];
  for (const [input, message] of inputs) {
    const { source, report, status, stdout, stderr } = runDaily(t, input);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(source)));
    assert.match(stderr, message);
    assert.equal(existsSync(report), false);
  }
});

test("day-first receipt dates identify the cell and recommend year-first dates", (t) => {
  const input = [
    datedHeader,
    "L-001,40,0,.95,,,Dock A,360,7/12/2026",
    "L-002,40,0,.95,,,Dock A,360,13/1/2026",
    "",
  ].join("\n");
  const { source, report, status, stderr } = runDaily(t, input);
  assert.equal(status, 2, stderr);
  assert.ok(stderr.includes(JSON.stringify(source)));
  assert.match(stderr, /line 3, column 9 \(Receipt Date\).*Convert day-first exports to YYYY-MM-DD/);
  assert.equal(existsSync(report), false);
});

test("daily staffing uses the explicit date order from the depot export", (t) => {
  const input = [
    datedHeader,
    "L-001,40,0,.95,,,Bay 2,360,07/12/2026",
    "L-002,40,0,.95,,,Bay 2,360,08/12/2026",
    "",
  ].join("\n");
  const { report, status, stderr } = runDaily(t, input, "csv", ["--date-order", "day-first"]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(readFileSync(report, "utf8").trimEnd().split("\r\n").slice(1), [
    "2026-12-07,Bay 2,1,0.10,0.00,0",
    "2026-12-08,Bay 2,1,0.10,0.00,0",
  ]);
});

test("daily staffing prefers Receipt Date to conflicting date aliases", (t) => {
  const input = [
    `\uFEFF${header},Receiving Date,Date,Receipt Date,Setup (min/lot)`,
    'L-040,40,0,.95,,,"Bay A – West, Lane 1",720,08/12/2026,09/12/2026,07/12/2026,',
  ].join("\r\n");
  const { report, status, stderr } = runDaily(t, input, "csv", ["--date-order", "day-first"]);
  assert.equal(status, 0, stderr);
  assert.equal(readFileSync(report, "utf8").split("\r\n")[1], '2026-12-07,"Bay A – West, Lane 1",1,0.20,0.00,0');
});

test("daily staffing reads the receipt date alias only when the exact header is absent", (t) => {
  const args = ["--date-order", "month-first"];
  const aliased = runDaily(t, [
    `${header},Receiving Date,Date`,
    "L-040,40,0,.95,,,Bay A,720,02/29/2024,06/07/2024",
  ].join("\n"), "csv", args);
  assert.equal(aliased.status, 0, aliased.stderr);
  assert.match(readFileSync(aliased.report, "utf8"), /2024-02-29,Bay A,1,0\.20,0\.00,0/);

  const blank = runDaily(t, [
    `${header},Receipt Date,Receiving Date`,
    "L-040,40,0,.95,,,Bay A,720,,02/29/2024",
  ].join("\n"), "csv", args);
  assert.equal(blank.status, 2, blank.stderr);
  assert.equal(blank.stdout, "");
  assert.match(blank.stderr, /line 2, column 9 \(Receipt Date\).*valid month-first date/);
  assert.equal(existsSync(blank.report), false);
});

test("explicit daily date order rejects impossible dates and local decimal commas", (t) => {
  for (const [row, error] of [
    ["L-040,40,0,.95,,,Bay A,720,29/02/2026,5", /line 2, column 9 \(Receipt Date\).*valid day-first date/],
    ['L-040,40,0,.95,,,Bay A,720,07/12/2026,"12,50"', /line 2, column 10.*Invalid thousands grouping/],
  ]) {
    const result = runDaily(t, `${setupHeader}\r\n${row}`, "csv", ["--date-order", "day-first"]);
    assert.equal(result.status, 2, result.stderr);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, error);
    assert.equal(existsSync(result.report), false);
  }
});
