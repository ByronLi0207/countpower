import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const source = "receipts.csv";
const sheet = "work orders.md";
const headers = [
  "Inspection Lot", "Received Quantity [EA]", "AQL", "LTPD", "Producer Risk Limit", "Consumer Risk Limit",
  "Receiving Dock", "SKU", "Spec Version", "Inspection Instruction",
];

function workOrders(t, input, output = sheet, options = []) {
  const cwd = mkdtempSync(join(tmpdir(), "countpower-floor-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  writeFileSync(join(cwd, source), input);
  const result = spawnSync(process.execPath, [
    cli, "acceptance", "--input", source, "--max", "3", "--dock-work-orders", output, ...options,
  ], { cwd, encoding: "utf8", env: { ...process.env, LC_ALL: "C", LANG: "C" } });
  assert.ifError(result.error);
  return { ...result, path: join(cwd, output) };
}

test("dock work orders group ready rows and flag held lots for supervisor review", (t) => {
  const input = [
    `\uFEFF ${headers.join(" , ").toUpperCase()} `,
    'L-040,40,0,.95,,,Dock B,PL-4,Rev C,"WI-70, gauge"',
    '000008,8,.3,.6,.15,.30,"Dock A | 1 ##",000042,"Rev [D]","Check | use gauge\r\nRecord <label>"',
    "",
    'L-800,800,.005,.02,,," Dock A | 1 ## ",BR-800,Rev E,WI-800',
    '001250,"1,250",0,.95,,,"Dock A | 1 ##",001001,Rev F,WI-55',
    "L-801,800,.005,.02,,,Dock C,BR-801,Rev E,WI-801",
  ].join("\r\n");
  const { status, stdout, stderr, path } = workOrders(t, input);
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "3 lots ready. 2 lots on hold. Sample 5 pcs from ready lots.",
    `Dock work orders written to ${JSON.stringify(sheet)}.`,
  ]);

  const [intro, dockB, dockA, dockC] = readFileSync(path, "utf8").split(/^## /m);
  assert.match(intro, /^# Dock work orders\n\n3 lots ready\./);
  assert.match(intro, /Input "receipts\.csv"\. Tool version `\d+\.\d+\.\d+`/);
  assert.match(intro, /Sample cap of 3 pcs per lot\. Sample and defect counts are in pieces\./);
  assert.match(intro, /Draw a random sample without replacement/);
  assert.match(intro, /Send held lots to a quality supervisor/);

  const [readyA, heldA] = dockA.split(/^### Lots on hold$/m);
  assert.match(readyA, /^Dock A &#124; 1 &#35;&#35;\n/);
  assert.match(readyA, /^\| Inspection Lot \| Part \| Spec Revision \| Inspection Instruction \| Random Sample \| Accept At Most \| Reject At Least \|$/m);
  // With 8 pieces, a sample of 1 or 2 rejects too often at AQL when the cutoff is 0,
  // while any larger cutoff accepts at least 18/28 at LTPD. In a sample of 3,
  // rejecting at 2 defects rejects 6/56 at AQL and accepts 16/56 at LTPD.
  assert.match(readyA, /^\| 000008 \| 000042 \| Rev &#91;D&#93; \| Check &#124; use gauge<br>Record &#60;label&#62; \| 3 \| 1 \| 2 \|$/m);
  // A single draw accepts 62/1250 at LTPD and never rejects a defect-free lot at AQL.
  assert.match(readyA, /^\| 001250 \| 001001 \| Rev F \| WI-55 \| 1 \| 0 \| 1 \|$/m);
  assert.doesNotMatch(readyA, /L-800|L-040/);
  assert.match(heldA, /^\| L-800 \| BR-800 \| Rev E \|$/m);

  assert.match(dockB, /^Dock B\n/);
  assert.match(dockB, /^\| L-040 \| PL-4 \| Rev C \| WI-70, gauge \| 1 \| 0 \| 1 \|$/m);
  assert.doesNotMatch(dockB, /000008|Lots on hold/);
  assert.match(dockC, /^Dock C\n\n### Lots on hold\n/);
  assert.match(dockC, /^\| L-801 \| BR-801 \| Rev E \|$/m);
  assert.doesNotMatch(dockC, /Random Sample|WI-801/);
});

test("dated work orders sort shifts and keep ready and held lots under the right dock", (t) => {
  const input = [
    `\uFEFF${headers.join(",")}, RECEIVING  DATE `,
    "L-LATER,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,12/8/2026",
    "L-OTHER,800,.005,.02,,,Dock B,BR-800,Rev E,WI-800,2026/12/7",
    "000010,10,0,.5,,,Dock A,000042,04,WI-104,12-7-2026",
    "L-HOLD-2,800,.005,.02,,,Dock A,BR-800,Rev E,WI-800,2026-12-07",
    "",
    '001250,"1,250",0,.95,,,Dock A,001001,05,WI-55, 12/7/2026 ',
    "L-HOLD-1,800,.005,.02,,,Dock A,BR-801,Rev D,WI-801,2026/12/7",
  ].join("\r\n");
  const { status, stdout, stderr, path } = workOrders(t, input, sheet, ["--date-order", "month-first"]);
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "3 lots ready. 3 lots on hold. Sample 5 pcs from ready lots.",
    'Grouped by date from column "RECEIVING  DATE".',
    `Dock work orders written to ${JSON.stringify(sheet)}.`,
  ]);

  const sections = readFileSync(path, "utf8").split(/^## /m).slice(1);
  assert.deepEqual(sections.map((section) => section.split("\n")[0]), [
    "2026-12-07 - Dock A", "2026-12-07 - Dock B", "2026-12-08 - Dock A",
  ]);
  const [ready, held] = sections[0].split(/^### Lots on hold$/m);
  // At LTPD, 5 of 10 pieces are good. Accepting only with zero defects gives
  // risk 10/45 for two draws and 10/120 for three. Three is the first sample
  // at or below the 0.10 limit, and the AQL lot has no defects to reject on.
  assert.deepEqual(ready.match(/^\| \d.*$/gm), [
    "| 000010 | 000042 | 04 | WI-104 | 3 | 0 | 1 |",
    "| 001250 | 001001 | 05 | WI-55 | 1 | 0 | 1 |",
  ]);
  assert.deepEqual(held.match(/^\| L-.*$/gm), [
    "| L-HOLD-2 | BR-800 | Rev E |",
    "| L-HOLD-1 | BR-801 | Rev D |",
  ]);
  assert.match(sections[1], /^2026-12-07 - Dock B\n\n### Lots on hold\n/);
  assert.deepEqual(sections[1].match(/^\| L-.*$/gm), ["| L-OTHER | BR-800 | Rev E |"]);
  assert.doesNotMatch(sections[2], /Lots on hold/);
  assert.deepEqual(sections[2].match(/^\| L-.*$/gm), ["| L-LATER | PL-4 | Rev C | WI-70 | 1 | 0 | 1 |"]);
});

test("dated work orders identify a missing or invalid date before writing", (t) => {
  for (const date of [" ", "2026-02-29", "12/32/2026"]) {
    const input = `${headers.join(",")},Receipt Date\n\nL-040,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,${date}\n`;
    const { status, stdout, stderr, path } = workOrders(t, input);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(source)));
    assert.match(stderr, /line 3, column 11 \(Receipt Date\).*Enter a valid date as YYYY-MM-DD/);
    assert.equal(existsSync(path), false);
  }
});

test("dated work orders sort numbered docks naturally within each date", (t) => {
  const input = [
    `${headers.join(",")},Receipt Date`,
    "L-001,40,0,.95,,,Dock 2,PL-4,Rev C,WI-70,2026-12-08",
    "L-002,40,0,.95,,,Dock 10,PL-4,Rev C,WI-70,2026-12-07",
    "L-003,40,0,.95,,,Dock 9,PL-4,Rev C,WI-70,2026-12-07",
  ].join("\n");
  const { status, stderr, path } = workOrders(t, input);
  assert.equal(status, 0, stderr);
  assert.deepEqual(readFileSync(path, "utf8").match(/^## .+$/gm), [
    "## 2026-12-07 - Dock 9", "## 2026-12-07 - Dock 10", "## 2026-12-08 - Dock 2",
  ]);
});

test("work orders use Date to group receipts when Receipt Date is absent", (t) => {
  const input = [
    `\uFEFF${headers.join(",")}, DATE `,
    "L-001,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,12/18/2026",
    "L-002,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,2026-12-07",
  ].join("\r\n");
  const { status, stdout, stderr, path } = workOrders(t, input);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Grouped by date from column "DATE"\.$/m);
  const [intro, firstDay, secondDay] = readFileSync(path, "utf8").split(/^## /m);
  assert.match(intro, /^Grouped by date from column "DATE"\.$/m);
  assert.match(firstDay, /^2026-12-07 - Dock A\n/);
  assert.match(firstDay, /^\| L-002 \|/m);
  assert.match(secondDay, /^2026-12-18 - Dock A\n/);
  assert.match(secondDay, /^\| L-001 \|/m);
});

test("work orders identify an invalid Date cell before writing", (t) => {
  const input = `${headers.join(",")},Date\n\nL-040,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,2026-02-29\n`;
  const { status, stdout, stderr, path } = workOrders(t, input);
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.ok(stderr.includes(JSON.stringify(source)));
  assert.match(stderr, /line 3, column 11 \(Date\).*Enter a valid date as YYYY-MM-DD/);
  assert.equal(existsSync(path), false);
});

test("work orders report the receipt date header and ignore a generic Date column", (t) => {
  for (const header of ["Receipt Date", "Receiving Date"]) {
    const input = [
      `${headers.join(",")},Date,${header}`,
      "L-001,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,10/12/2026,2026-12-07",
    ].join("\n");
    const { status, stdout, stderr, path } = workOrders(t, input);
    assert.equal(status, 0, stderr);
    const grouping = `Grouped by date from column "${header}".`;
    const markdown = readFileSync(path, "utf8");
    assert.ok(stdout.trimEnd().split(/\r?\n/).includes(grouping));
    assert.ok(markdown.split("\n").includes(grouping));
    assert.deepEqual(markdown.match(/^## .+$/gm), ["## 2026-12-07 - Dock A"]);
  }
});

test("work orders reject ambiguous dates even when a later row is day-first", (t) => {
  for (const [header, dates] of [
    ["Date", ["10/12/2026"]],
    ["Date", ["10/12/2026", "13/12/2026"]],
    ["Receiving Date", ["10-12-2026"]],
  ]) {
    const input = [
      `${headers.join(",")},${header}`,
      ...dates.map((date, index) => `L-${index},40,0,.95,,,Dock A,PL-4,Rev C,WI-70,${date}`),
    ].join("\n");
    const { status, stdout, stderr, path } = workOrders(t, input);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(`${JSON.stringify(source)}, CSV line 2, column 11 (${header})`));
    assert.match(stderr, /Ambiguous date.*Use --date-order month-first or --date-order day-first.*YYYY-MM-DD/);
    assert.equal(existsSync(path), false);
  }
});

test("work orders ask for day-first order before reading a day-first date", (t) => {
  const input = `${headers.join(",")},Date\nL-040,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,13/12/2026\n`;
  const { status, stdout, stderr, path } = workOrders(t, input);
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /"receipts\.csv", CSV line 2, column 11 \(Date\).*13\/12\/2026.*--date-order day-first.*YYYY-MM-DD/);
  assert.equal(existsSync(path), false);
});

test("work orders apply explicit day-first order without changing year-first dates", (t) => {
  const input = [
    `${headers.join(",")},Date`,
    "L-001,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,10/12/2026",
    "L-002,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,13/12/2026",
    "L-003,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,2026-12-08",
  ].join("\n");
  const { status, stderr, path } = workOrders(t, input, sheet, ["--date-order", "day-first"]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(readFileSync(path, "utf8").match(/^## .+$/gm), [
    "## 2026-12-08 - Dock A", "## 2026-12-10 - Dock A", "## 2026-12-13 - Dock A",
  ]);
});

test("work orders reject dates that conflict with the selected order", (t) => {
  const input = `${headers.join(",")},Receipt Date\nL-040,40,0,.95,,,Dock A,PL-4,Rev C,WI-70,12/13/2026\n`;
  const { status, stdout, stderr, path } = workOrders(t, input, sheet, ["--date-order", "day-first"]);
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /"receipts\.csv", CSV line 2, column 11 \(Receipt Date\).*day-first.*YYYY-MM-DD/);
  assert.equal(existsSync(path), false);
});

test("work orders reject an invalid date-order option", (t) => {
  const { status, stderr, path } = workOrders(t, headers.join(","), sheet, ["--date-order", "auto"]);
  assert.equal(status, 2, stderr);
  assert.match(stderr, /Use --date-order month-first or --date-order day-first/);
  assert.equal(existsSync(path), false);
});

test("dock work orders reject incomplete floor information before writing", (t) => {
  const columns = ["L-008", "8", ".3", ".6", ".15", ".30", "Dock A", "BR-08", "Rev A", "WI-104"];
  for (const [index, message] of [
    [6, /line 3, column 7 \(Receiving Dock\).*Enter/i],
    [7, /line 3, column 8 \(Part\).*Enter/i],
    [8, /line 3, column 9 \(Spec Revision\).*Enter/i],
    [9, /line 3, column 10 \(Inspection Instruction\).*Enter/i],
  ]) {
    const cells = columns.with(index, " ");
    const { status, stdout, stderr, path } = workOrders(t, [headers.join(","), "", cells.join(",")].join("\n"));
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(source)));
    assert.match(stderr, message);
    assert.equal(existsSync(path), false);
  }
});

test("dock work orders require a Markdown path", (t) => {
  const { status, stdout, stderr, path } = workOrders(t, headers.join(","), "work orders.csv");
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /--dock-work-orders.*path.*\.md/);
  assert.equal(existsSync(path), false);
});
