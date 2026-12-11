import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const header = "Inspection Lot,Received Qty (pcs),AQL,LTPD,Alpha,Beta";
const smallLot = "L-008,8,.3,.6,.15,.30";

function files(t, input, extension = "csv") {
  const dir = mkdtempSync(join(tmpdir(), "countpower-handoff-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "erp-receipts.csv");
  const sheet = join(dir, `inspection.${extension}`);
  writeFileSync(source, input);
  return { source, sheet };
}

function handoff({ source, sheet }, ...options) {
  const result = spawnSync(process.execPath, [cli, "acceptance", "--input", source, "--handoff", sheet, ...options], {
    encoding: "utf8", env: { ...process.env, LC_ALL: "C", LANG: "C" },
  });
  assert.ifError(result.error);
  return result;
}

function dockSummary({ source, sheet }, ...options) {
  const result = spawnSync(process.execPath, [cli, "acceptance", "--input", source, "--dock-summary", sheet, ...options], {
    encoding: "utf8", env: { ...process.env, LC_ALL: "C", LANG: "C" },
  });
  assert.ifError(result.error);
  return result;
}

test("the CSV sheet preserves lot metadata and reports the run's sample cap", (t) => {
  const input = [
    "\uFEFF  INSPECTION lot , PO  Number , Supplier Batch ,Receiving Dock,Spec Version,SKU,Receipt Date, received qty (pcs) ,AQL,LTPD,Producer Risk Limit,Consumer Risk Limit, Inspection Instruction ",
    '000001,000102,"SUP, ""A""",Dock 1,Rév C,BR-01,2026-11-03,"1,250",0,.95,,," WI-318 §2, Shore A 65–75 "',
    "  ",
    "L-008,PO-0103,SUP-9,Dock 2,Rev D,BR-03,11/4/2026,8,.3,.6,.15,.30,",
    'L-016,PO-0104,SUP-10,Dock 3,Rev E,BR-04,11/5/2026,"6,000",0,.0001,,,',
    "",
  ].join("\r\n");
  const paths = files(t, input);
  const { status, stdout, stderr } = handoff(paths, "--max", "2");
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  assert.deepEqual(stdout.trimEnd().split("\n"), [
    "1 lot ready. 2 lots on hold. Sample 1 pcs from ready lots.",
    `Inspection sheet written to ${JSON.stringify(paths.sheet)}.`,
  ]);

  const csv = readFileSync(paths.sheet, "utf8");
  assert.equal(csv[0], "\uFEFF");
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines.length, 5);
  const [head, ready, overCap, exhausted, end] = lines;
  assert.equal(end, "");
  assert.doesNotMatch(csv.replaceAll("\r\n", ""), /[\r\n]/);
  assert.equal(head, [
    "Inspection Lot", "Inspection Instruction", "PO Number", "Supplier Batch", "Receiving Dock", "Spec Revision", "Part", "Receipt Date",
    "Received Qty (pcs)", "AQL (fraction)", "LTPD (fraction)", "Producer Risk Limit (fraction)",
    "Consumer Risk Limit (fraction)", "Status", "Random Sample (pcs)",
    "Accept At Most (defective pcs)", "Reject At Least (defective pcs)", "Minimum Sample (pcs)",
    "Extra Sample Above Cap (pcs)", "Sample Cap (pcs)", "Producer Risk At AQL (fraction)", "Consumer Risk At LTPD (fraction)",
  ].join(","));
  const lastComma = ready.lastIndexOf(",");
  assert.equal(ready.slice(0, lastComma), '000001," WI-318 §2, Shore A 65–75 ",000102,"SUP, ""A""",Dock 1,Rév C,BR-01,2026-11-03,1250,0,.95,0.05,0.10,Ready,1,0,1,,,2,0');
  // A single draw accepts the lot only if it selects one of the 62 nondefective pieces at LTPD.
  assert.ok(Math.abs(Number(ready.slice(lastComma + 1)) - 62 / 1250) < 1e-12);
  assert.equal(overCap, "L-008,,PO-0103,SUP-9,Dock 2,Rev D,BR-03,11/4/2026,8,.3,.6,.15,.30,Hold,,,,3,1,2,,");
  // With one defective piece at LTPD, even sampling 5,000 leaves a 1,000/6,000 chance of accepting.
  assert.equal(exhausted, "L-016,,PO-0104,SUP-10,Dock 3,Rev E,BR-04,11/5/2026,6000,0,.0001,0.05,0.10,Hold,,,,,,2,,");
});

test("the finite-lot cutoff agrees with hand counts of equally likely samples", (t) => {
  const paths = files(t, `${header},Inspection Instruction\n${smallLot},\n`);
  const { status, stderr } = handoff(paths);
  assert.equal(status, 0, stderr);

  // At n=1, accepting only zero defects rejects 2/8 draws at AQL. At n=2, that rule rejects 13/28.
  // At n=2, accepting one defect instead accepts 18/28 at LTPD. Larger cutoffs only increase that risk.
  // Of 56 triples, 6 contain both AQL defects. At LTPD, 1 triple has no defects and 15 have one.
  assert.ok(6 / 56 < 0.15 && 16 / 56 < 0.30);
  const [columns, cells] = readFileSync(paths.sheet, "utf8").slice(1).split("\r\n").map((line) => line.split(","));
  const report = Object.fromEntries(columns.map((name, index) => [name, cells[index]]));
  assert.equal(report.Status, "Ready");
  assert.equal(report["Sample Cap (pcs)"], "5000");
  assert.equal(report["Random Sample (pcs)"], "3");
  assert.equal(report["Accept At Most (defective pcs)"], "1");
  assert.equal(report["Reject At Least (defective pcs)"], "2");
  assert.ok(Math.abs(Number(report["Producer Risk At AQL (fraction)"]) - 6 / 56) < 1e-12);
  assert.ok(Math.abs(Number(report["Consumer Risk At LTPD (fraction)"]) - 16 / 56) < 1e-12);
  for (const name of ["PO Number", "Inspection Instruction", "Minimum Sample (pcs)", "Extra Sample Above Cap (pcs)"]) {
    assert.ok(!columns.includes(name), `${name} has no value in this export`);
  }
});

test("the inspection sheet accepts Lot Number as the lot identifier", (t) => {
  const input = `\uFEFF${header.replace("Inspection Lot", "Lot Number")}\r\n000008,8,.3,.6,.15,.30\r\n`;
  const paths = files(t, input);
  const { status, stderr } = handoff(paths);
  assert.equal(status, 0, stderr);

  const [columns, cells] = readFileSync(paths.sheet, "utf8").slice(1).split("\r\n").map((line) => line.split(","));
  const report = Object.fromEntries(columns.map((name, index) => [name, cells[index]]));
  assert.equal(report["Inspection Lot"], "000008");
  assert.equal(report["Random Sample (pcs)"], "3");
});

test("the CSV sheet only includes decision columns with a value in the run", (t) => {
  const paths = files(t, `${header}\n${smallLot}\n`);
  const { status, stderr } = handoff(paths, "--max", "2");
  assert.equal(status, 1, stderr);
  const [columns, cells] = readFileSync(paths.sheet, "utf8").slice(1).split("\r\n").map((line) => line.split(","));
  const report = Object.fromEntries(columns.map((name, index) => [name, cells[index]]));
  assert.equal(report["Minimum Sample (pcs)"], "3");
  assert.equal(report["Extra Sample Above Cap (pcs)"], "1");
  for (const name of [
    "Random Sample (pcs)", "Accept At Most (defective pcs)", "Reject At Least (defective pcs)",
    "Producer Risk At AQL (fraction)", "Consumer Risk At LTPD (fraction)",
  ]) {
    assert.ok(!columns.includes(name), `${name} has no value in this export`);
  }
});

test("sign-off retains the same CSV columns for ready, mixed and held lots", (t) => {
  const exportHeader = " Receipt Line , PO Number , SKU, Spec Revision, RECEIVED  QUANTITY [ea] ,AQL,LTPD,Alpha,Beta";
  const readyRow = '000125,000023,0080,Rév A,"1,250",0,.95,,';
  const heldRow = "000126,000024,0081,Rev B,8,.3,.6,.15,.30";
  const headers = [
    "Inspection Lot", "Inspection Instruction", "PO Number", "Supplier Batch", "Receiving Dock", "Spec Revision", "Part", "Receipt Date",
    "Received Qty (pcs)", "AQL (fraction)", "LTPD (fraction)", "Producer Risk Limit (fraction)", "Consumer Risk Limit (fraction)",
    "Status", "Random Sample (pcs)", "Accept At Most (defective pcs)", "Minimum Sample (pcs)", "Extra Sample Above Cap (pcs)",
    "Sample Cap (pcs)", "Producer Risk At AQL (fraction)", "Consumer Risk At LTPD (fraction)",
  ];
  const makeSignoff = (input, expectedStatus, conclusion) => {
    const { source, sheet } = files(t, `\uFEFF${exportHeader}\r\n\r\n${input}\r\n`);
    const { status, stdout, stderr } = spawnSync(process.execPath, [
      cli, "acceptance", "--input", source, "--max", "2", "--signoff", sheet,
    ], { encoding: "utf8", env: { ...process.env, LC_ALL: "C", LANG: "C" } });
    assert.equal(status, expectedStatus, stderr);
    assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [conclusion, `Sign-off CSV written to ${JSON.stringify(sheet)}.`]);
    const [actualHeader, ...rows] = readFileSync(sheet, "utf8").split("\r\n");
    assert.equal(actualHeader, `\uFEFF${headers.join(",")}`);
    assert.equal(rows.pop(), "");
    return rows.map((row) => {
      const cells = row.split(",");
      assert.equal(cells.length, headers.length);
      return Object.fromEntries(headers.map((name, index) => [name, cells[index]]));
    });
  };

  const [ready] = makeSignoff(readyRow, 0, "1 lot ready. 0 lots on hold. Sample 1 pcs from ready lots.");
  const [mixedReady, mixedHeld] = makeSignoff(`${readyRow}\r\n${heldRow}`, 1, "1 lot ready. 1 lot on hold. Sample 1 pcs from ready lots.");
  const [held] = makeSignoff(heldRow, 1, "0 lots ready. 1 lot on hold. Sample 0 pcs from ready lots.");
  assert.deepEqual(mixedReady, ready);
  assert.deepEqual(mixedHeld, held);
  assert.equal(ready["Inspection Lot"], "000125");
  assert.equal(ready["PO Number"], "000023");
  assert.equal(ready.Part, "0080");
  assert.equal(ready["Spec Revision"], "Rév A");
  assert.equal(ready["Received Qty (pcs)"], "1250");
  assert.equal(ready["Minimum Sample (pcs)"], "");
  assert.equal(ready["Extra Sample Above Cap (pcs)"], "");
  assert.equal(ready["Random Sample (pcs)"], "1");
  assert.equal(ready["Accept At Most (defective pcs)"], "0");
  // The lot has 1,188 defective pieces at LTPD. Only a draw of one of the other 62 accepts it.
  assert.ok(Math.abs(Number(ready["Consumer Risk At LTPD (fraction)"]) - 62 / 1250) < 1e-12);
  assert.equal(held["Sample Cap (pcs)"], "2");
  assert.equal(held["Random Sample (pcs)"], "");
  assert.equal(held["Minimum Sample (pcs)"], "3");
  assert.equal(held["Extra Sample Above Cap (pcs)"], "1");
});

test("sign-off requires a new CSV path for each report", (t) => {
  const { source, sheet } = files(t, `${header}\n${smallLot}\n`);
  for (const [options, message] of [
    [["--signoff", `${sheet}.md`], /ending in \.csv/],
    [["--handoff", sheet, "--signoff", sheet], /Choose different paths for --handoff and --signoff/],
  ]) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [cli, "acceptance", "--input", source, ...options], { encoding: "utf8" });
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, message);
    assert.equal(existsSync(sheet), false);
    assert.equal(existsSync(`${sheet}.md`), false);
  }
});

test("the Markdown sheet gives decisions and keeps export text inside its cells", (t) => {
  const input = `${header},Spec Revision,Inspection Instruction\r\n${smallLot},"[Rev | A] <Label>","WI-318 §2, Shore A\r\n65–75"\r\n`;
  const paths = files(t, input, "md");
  const { status, stderr } = handoff(paths, "--max", "3");
  assert.equal(status, 0, stderr);
  const markdown = readFileSync(paths.sheet, "utf8");
  assert.match(markdown, /^# Incoming inspection sheet\n\n1 lot ready\./);
  assert.match(markdown, /^Tool version `[\d.]+`$/m);
  const [notes, table] = markdown.split("\n| Inspection Lot");
  assert.match(notes, /sample cap: 3 pcs per lot/i);
  assert.match(notes, /sample and defect counts are in pieces/i);
  assert.match(notes, /draw a random sample without replacement/i);
  assert.match(notes, /blank minimum.*no plan/i);
  assert.equal(table.split("\n")[0], " | Inspection Instruction | Spec Revision | Status | Random Sample | Accept At Most | Reject At Least | Minimum Sample | Extra Sample Above Cap |");
  assert.match(markdown, /^\| L-008 \| WI-318 §2, Shore A<br>65–75 \| &#91;Rev &#124; A&#93; &#60;Label&#62; \| Ready \| 3 \| 1 \| 2 \|  \|  \|$/m);
});

test("the Markdown sheet leaves an unused instruction column out", (t) => {
  const paths = files(t, `${header},Spec Revision,Inspection Instruction\n${smallLot},Rev D,\n`, "md");
  const { status, stderr } = handoff(paths, "--max", "2");
  assert.equal(status, 1, stderr);
  const markdown = readFileSync(paths.sheet, "utf8");
  const headerLine = markdown.split("\n").find((line) => line.startsWith("| Inspection Lot"));
  assert.equal(headerLine, "| Inspection Lot | Spec Revision | Status | Random Sample | Accept At Most | Reject At Least | Minimum Sample | Extra Sample Above Cap |");
  assert.match(markdown, /^\| L-008 \| Rev D \| Hold \|  \|  \|  \| 3 \| 1 \|$/m);
});

test("bad handoff input identifies the file, cell, and correction without writing a sheet", (t) => {
  const invalid = [
    [`${header}\n${smallLot}\n\n ,8,.3,.6,.15,.30\n`, /line 4, column 1 \(Inspection Lot\).*Enter the lot ID/i],
    [`${header}\nL-008,,.3,.6,.15,.30\n`, /line 2, column 2 \(Received Qty \(pcs\)\).*Enter the lot size/i],
    [`${header},lot_id\n`, /line 1, column 7 \(lot_id\).*duplicate header.*keep/i],
    [`${header}\nL-008,"12,50",.3,.6,.15,.30\n`, /line 2, column 2 .*invalid thousands grouping.*1,250/i],
  ];
  for (const [input, message] of invalid) {
    const paths = files(t, input);
    const { status, stdout, stderr } = handoff(paths, "--max", "3");
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(paths.source)));
    assert.match(stderr, message);
    assert.equal(existsSync(paths.sheet), false);
  }
});

test("receiving reports reject duplicate lot IDs before writing", async (t) => {
  const input = [
    `${header},Receiving Dock,Check (s/pc),Receipt Date,Part,Spec Revision,Inspection Instruction`,
    `${smallLot},Dock A,30,2026-12-07,BR-08,Rev A,"Check with gauge\r\nRecord result"`,
    "",
    ` ${smallLot},Dock A,30,2026-12-07,BR-08,Rev A,WI-101`,
  ].join("\r\n");
  for (const [flag, extension] of [
    ["--handoff", "csv"], ["--dock-summary", "csv"], ["--signoff", "csv"],
    ["--daily-dock-summary", "csv"], ["--dock-work-orders", "md"],
  ]) {
    await t.test(flag, (t) => {
      const { source, sheet } = files(t, input, extension);
      const { error, status, stdout, stderr } = spawnSync(process.execPath, [
        cli, "acceptance", "--input", source, flag, sheet, "--max", "3",
      ], { encoding: "utf8" });
      assert.ifError(error);
      assert.equal(status, 2, stderr);
      assert.equal(stdout, "");
      assert.ok(stderr.includes(JSON.stringify(source)));
      assert.match(stderr, /line 5, column 1 \(Inspection Lot\).*Duplicate lot ID "L-008".*line 2, column 1.*Keep one row per inspection lot/i);
      assert.equal(existsSync(sheet), false);
    });
  }
});

test("writing a handoff to the source path leaves the original CSV intact", (t) => {
  const input = `${header}\n${smallLot}\n`;
  const { source } = files(t, input);
  const { status, stdout, stderr } = handoff({ source, sheet: source }, "--max", "3");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.ok(stderr.includes(JSON.stringify(source)));
  assert.match(stderr, /Choose a new file name/);
  assert.equal(readFileSync(source, "utf8"), input);
});

const dockHeader = `${header}, RECEIVING  DOCK , Check (S/PC) `;
const dockInput = [
  `\uFEFF${dockHeader}`,
  `${smallLot},"Dock A, lane 1",600.5`,
  "",
  'L-040,40,0,.95,,,"Dock A, lane 1","1,250"',
  'L-800,800,.005,.02,,,Dock B,34',
  'L-801,800,.005,.02,,,"Dock A, lane 1",34',
].join("\r\n");

test("dock CSV totals ready samples and direct hours while counting held lots by dock", (t) => {
  const paths = files(t, dockInput);
  const { status, stdout, stderr } = dockSummary(paths, "--max", "3");
  assert.equal(status, 1, stderr);
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "2 lots ready. 2 lots on hold. Sample 4 pcs from ready lots.",
    `Dock summary written to ${JSON.stringify(paths.sheet)}.`,
  ]);

  // L-008 takes 3 pieces by the hand count above. One draw from L-040
  // meets both risks: it cannot reject a defect-free lot, and accepts 2/40 at LTPD.
  // Only these draws contribute to the hours: (3 * 600.5 + 1250) / 3600 = 0.847638...
  assert.equal(readFileSync(paths.sheet, "utf8"), [
    "\uFEFFReceiving Dock,Sample (pcs),Direct Check Time (hours),Lots on Hold",
    '"Dock A, lane 1",4,0.85,1',
    "Dock B,0,0.00,1",
    "",
  ].join("\r\n"));
});

test("dock summary groups names with leading and trailing whitespace", (t) => {
  const paths = files(t, [
    `\uFEFF${dockHeader}`,
    "L1,480,0.01,0.05,,,Dock A,10",
    "L2,480,0.01,0.05,,,Dock A ,10",
    "L3,480,0.01,0.05,,, Dock A,10",
  ].join("\r\n"));
  const { status, stderr } = dockSummary(paths, "--max", "180");
  assert.equal(status, 0, stderr);
  assert.equal(readFileSync(paths.sheet, "utf8"), [
    "\uFEFFReceiving Dock,Sample (pcs),Direct Check Time (hours),Lots on Hold",
    "Dock A,294,0.82,0",
    "",
  ].join("\r\n"));
});

test("dock Markdown gives run details once above the four-column table", (t) => {
  const paths = files(t, `${dockHeader}\n${smallLot},Dock | A,12\n`, "md");
  const { status, stderr } = dockSummary(paths, "--max", "3");
  assert.equal(status, 0, stderr);
  const [notes, table] = readFileSync(paths.sheet, "utf8").split("\n| Receiving Dock");
  assert.match(notes, /1 lot ready\. 0 lots on hold\. Sample 3 pcs from ready lots\./);
  assert.match(notes, /erp-receipts\.csv/);
  assert.match(notes, /Tool version `\d+\.\d+\.\d+`/);
  assert.match(notes, /Sample cap of 3 pcs per lot/);
  assert.match(table, /^ \| Sample \(pcs\) \| Direct Check Time \(hours\) \| Lots on Hold \|\n/);
  assert.match(table, /^\| Dock &#124; A \| 3 \| 0\.01 \| 0 \|$/m);
});

test("one run writes both reports for the same lots and sample cap", (t) => {
  const paths = files(t, dockInput);
  const docks = `${paths.sheet}.md`;
  const { status, stdout, stderr } = handoff(paths, "--max", "3", "--dock-summary", docks);
  assert.equal(status, 1, stderr);
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "2 lots ready. 2 lots on hold. Sample 4 pcs from ready lots.",
    `Inspection sheet written to ${JSON.stringify(paths.sheet)}.`,
    `Dock summary written to ${JSON.stringify(docks)}.`,
  ]);
  const csv = readFileSync(paths.sheet, "utf8");
  assert.match(csv, /^\uFEFFInspection Lot,Receiving Dock,.+Sample Cap \(pcs\),Producer Risk At AQL \(fraction\),Consumer Risk At LTPD \(fraction\)\r\n/);
  assert.match(csv, /^L-008,"Dock A, lane 1",.+,Ready,3,1,2,,,3,/m);
  assert.match(csv, /^L-800,Dock B,.+,Hold,,,,296,293,3,,\r$/m);
  const markdown = readFileSync(docks, "utf8");
  assert.match(markdown, /Sample cap of 3 pcs per lot/);
  assert.match(markdown, /^\| Dock A, lane 1 \| 4 \| 0\.85 \| 1 \|$/m);
  assert.match(markdown, /^\| Dock B \| 0 \| 0\.00 \| 1 \|$/m);
});

test("the combined export succeeds when all lots are ready", (t) => {
  const paths = files(t, `${dockHeader}\n${smallLot},Dock A,12\n`, "md");
  const docks = `${paths.sheet}.csv`;
  const { status, stdout, stderr } = dockSummary({ ...paths, sheet: docks }, "--handoff", paths.sheet, "--max", "3");
  assert.equal(status, 0, stderr);
  assert.deepEqual(stdout.trimEnd().split(/\r?\n/), [
    "1 lot ready. 0 lots on hold. Sample 3 pcs from ready lots.",
    `Inspection sheet written to ${JSON.stringify(paths.sheet)}.`,
    `Dock summary written to ${JSON.stringify(docks)}.`,
  ]);
  assert.match(readFileSync(paths.sheet, "utf8"), /^# Incoming inspection sheet/);
  assert.match(readFileSync(docks, "utf8"), /\r\nDock A,3,0\.01,0\r\n$/);
});

test("a failed second report leaves the input and existing files intact", (t) => {
  const paths = files(t, dockInput);
  const existing = `${paths.sheet}.md`;
  writeFileSync(existing, "Prior dock summary");
  for (const dockPath of [existing, paths.source, join(`${paths.sheet}-missing`, "docks.md")]) {
    const { status, stdout, stderr } = handoff(paths, "--max", "3", "--dock-summary", dockPath);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(dockPath)));
    assert.equal(existsSync(paths.sheet), false);
  }
  assert.equal(readFileSync(paths.source, "utf8"), dockInput);
  assert.equal(readFileSync(existing, "utf8"), "Prior dock summary");
});

test("the combined export validates both report paths and the dock columns before writing", (t) => {
  const paths = files(t, `${header}\n${smallLot}\n`);
  const alias = `${dirname(paths.sheet)}${sep}.${sep}${basename(paths.sheet)}`;
  const docks = `${paths.sheet}.md`;
  for (const [dockPath, message] of [
    [alias, /Choose different paths for --handoff and --dock-summary/],
    [`${docks}.txt`, /Give --dock-summary a new file path ending in .csv or .md/],
    [docks, /line 1, column 7.*Add the missing required columns "Receiving Dock", "Check \(s\/pc\)"/],
  ]) {
    const { status, stdout, stderr } = handoff(paths, "--max", "3", "--dock-summary", dockPath);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.match(stderr, message);
    assert.equal(existsSync(paths.sheet), false);
    assert.equal(existsSync(dockPath), false);
  }
});

test("bad dock input identifies the file, cell, and correction without writing a report", (t) => {
  for (const [input, message] of [
    [`${header},Receiving Dock\n`, /line 1, column 8.*Add.*Check \(s\/pc\)/i],
    [`${dockHeader}\n${smallLot}, ,10\n`, /line 2, column 7 \(Receiving Dock\).*Enter the dock/i],
    [`${dockHeader}\n\n${smallLot},Dock A,"12,50"\n`, /line 3, column 8 \(Check \(s\/pc\)\).*1,250/i],
    [`${dockHeader}\n${smallLot},Dock A,-5\n`, /line 2, column 8 \(Check \(s\/pc\)\).*Enter a nonnegative/i],
    [`${dockHeader}\n${smallLot},Dock A,\n`, /line 2, column 8 \(Check \(s\/pc\)\).*Enter a nonnegative/i],
  ]) {
    const paths = files(t, input);
    const { status, stdout, stderr } = dockSummary(paths);
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(paths.source)));
    assert.match(stderr, message);
    assert.equal(existsSync(paths.sheet), false);
  }
});

test("report exports require a batch input and their own CSV or Markdown output path", (t) => {
  const paths = files(t, dockInput);
  const invalidPath = `${paths.sheet}.txt`;
  for (const [flag, exportReport] of [["--handoff", handoff], ["--dock-summary", dockSummary]]) {
    const noInput = spawnSync(process.execPath, [cli, "acceptance", flag, paths.sheet], { encoding: "utf8" });
    for (const [result, message] of [
      [noInput, new RegExp(`Use ${flag} with --input`)],
      [exportReport(paths, "--csv"), /instead of --csv or --details/],
      [exportReport({ ...paths, sheet: invalidPath }), /path ending in \.csv or \.md/],
    ]) {
      assert.equal(result.status, 2);
      assert.equal(result.stdout, "");
      assert.match(result.stderr, message);
    }
  }

  assert.equal(existsSync(paths.sheet), false);
  assert.equal(existsSync(invalidPath), false);
});
