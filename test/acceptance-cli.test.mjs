import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../bin/countpower.js", import.meta.url));
const example = fileURLToPath(new URL("../examples/receiving-inspection.csv", import.meta.url));
const run = (...args) => spawnSync(process.execPath, [cli, "acceptance", ...args], {
  encoding: "utf8",
});

test("acceptance explains that date order applies to dock work orders", () => {
  const { status, stdout, stderr } = run("--input", example, "--date-order", "day-first");
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /Use --date-order with --dock-work-orders/);
});

test("the receiving specification prints an inspection rule and the attained risks", () => {
  const { status, stdout, stderr } = run("--input", example);
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Plan meets both risk limits \(CSV line 2\)\./);
  assert.match(stdout, /^Sample 128 items\. Accept the lot if at most 3 sampled items are defective\.$/m);
  assert.match(stdout, /^Risk of rejecting at AQL \(12\/1200 defective, 1%\): 3\.0981159%\.$/m);
  assert.match(stdout, /^Risk of accepting at LTPD \(60\/1200 defective, 5%\): 9\.9499582%\.$/m);
  assert.match(stdout, /Use --details for inputs and acceptance probabilities\./);
  assert.doesNotMatch(stdout, /acceptance_probability/);

  const detailed = run("--input", example, "--details");
  assert.equal(detailed.status, 0, detailed.stderr);
  assert.match(detailed.stdout, /^Lot size: 1200$/m);
  assert.match(detailed.stdout, /^Midpoint,0\.03,36,0\.45328509$/m);
});

test("finite-lot risk labels report the actual rounded defect counts", () => {
  const { status, stdout, stderr } = run("--size", "31", "--aql", "0.01", "--ltpd", "0.05");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^Sample 21 items\. Accept the lot only if none of the sampled items are defective\.$/m);
  assert.match(stdout, /^Risk of rejecting at AQL \(0\/31 defective, 0%\): 0%\.$/m);
  assert.match(stdout, /^Risk of accepting at LTPD \(2\/31 defective, 6\.45%\): 9\.6774194%\.$/m);
});

test("acceptance details keep displayed risks within their limits", () => {
  const consumer = run("--size", "6", "--aql", ".01", "--ltpd", ".1", "--beta", ".166666666667", "--details");
  assert.equal(consumer.status, 0, consumer.stderr);
  assert.match(consumer.stdout, /^Plan meets both risk limits\./);
  const consumerRisk = consumer.stdout.match(/Risk of accepting at LTPD .*: ([\d.]+)%\./);
  assert.ok(consumerRisk, consumer.stdout);
  assert.ok(Number(consumerRisk[1]) <= 16.6666666667, consumerRisk[0]);
  assert.ok(Math.abs(Number(consumerRisk[1]) - 100 / 6) < 1e-10, consumerRisk[0]);
  const ltpd = consumer.stdout.match(/^LTPD,[^\n]+,(\d+\.\d+)$/m);
  assert.ok(ltpd, consumer.stdout);
  assert.ok(Number(ltpd[1]) <= .166666666667, ltpd[0]);

  const producer = run("--size", "6", "--aql", ".2", "--ltpd", ".9", "--alpha", ".166666666667", "--details");
  assert.equal(producer.status, 0, producer.stderr);
  assert.match(producer.stdout, /^Plan meets both risk limits\./);
  const producerRisk = producer.stdout.match(/Risk of rejecting at AQL .*: ([\d.]+)%\./);
  assert.ok(producerRisk, producer.stdout);
  assert.ok(Number(producerRisk[1]) <= 16.6666666667, producerRisk[0]);
  assert.ok(Math.abs(Number(producerRisk[1]) - 100 / 6) < 1e-10, producerRisk[0]);
});

test("acceptance details distinguish near-certain acceptance from certainty", () => {
  const args = ["--ltpd", ".80", "--alpha", ".000000000001", "--details"];
  const near = run(...args, "--aql", ".000000000001");
  assert.equal(near.status, 0, near.stderr);
  assert.match(near.stdout, /^Risk of rejecting at AQL .*: 6e-22%\.$/m);
  assert.match(near.stdout, /^AQL,1e-12,just below 1$/m);

  const certain = run(...args, "--aql", "0");
  assert.equal(certain.status, 0, certain.stderr);
  assert.match(certain.stdout, /^AQL,0,1$/m);
});

test("the binomial plan can be entered directly and an insufficient cap exits with status 1", () => {
  const args = ["--aql", "0", "--ltpd", "0.5", "--alpha", "0.05", "--beta", "0.125"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^Plan meets both risk limits\./);
  assert.match(plan.stdout, /^Sample 3 items\. Accept the lot only if none of the sampled items are defective\.$/m);
  assert.match(plan.stdout, /^Risk of accepting at LTPD \(50% defective\): 12\.5%\.$/m);

  const noPlan = run(...args, "--max", "2");
  assert.equal(noPlan.status, 1, noPlan.stderr);
  assert.match(noPlan.stdout, /^No plan up to sample size 2 meets both risk limits\.$/m);

  const highRisk = run("--aql", "0", "--ltpd", "0.000000000001", "--beta", "0.999999999999", "--max", "1");
  assert.equal(highRisk.status, 0, highRisk.stderr);
  assert.match(highRisk.stdout, /^Risk of accepting at LTPD \(1e-10% defective\): 99\.9999999999%\.$/m);
});

test("acceptance flags default either risk independently", () => {
  const args = ["--aql", "0.01", "--ltpd", "0.05", "--details"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.match(plan.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
  assert.match(plan.stdout, /^Sample 132 items\. Accept the lot if at most 3 sampled items are defective\.$/m);

  const producerOverride = run(...args, "--alpha", "0.075");
  assert.equal(producerOverride.status, 0, producerOverride.stderr);
  assert.match(producerOverride.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.075, beta 0.10$/m);

  const consumerOverride = run(...args, "--beta", "0.15");
  assert.equal(consumerOverride.status, 0, consumerOverride.stderr);
  assert.match(consumerOverride.stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.15$/m);
});

test("acceptance explains how to enter a one-percent AQL", () => {
  const { status, stdout, stderr } = run("--aql", "1", "--ltpd", "0.05");
  assert.equal(status, 2, stderr);
  assert.equal(stdout, "");
  assert.match(stderr, /--aql: .*0\.01 for 1%/);
});

test("acceptance CSV defaults omitted risk columns and blank risk cells", () => {
  for (const input of ["aql,ltpd\n0.01,0.05\n", "aql,alpha,ltpd,beta\n0.01,,0.05,\n"]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath, [cli, "acceptance", "--input", "-", "--details"], { encoding: "utf8", input },
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /^AQL 0.01, LTPD 0.05, alpha 0.05, beta 0.10$/m);
  }
});

test("CSV validation locates a bad probability after a multiline note and writes no partial report", () => {
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-"], {
      encoding: "utf8", input: 'Notes,AQL,LTPD,Beta\r\nFirst order,.01,.05,.1\r\n\r\n"Vendor note\r\ncontinued",.01,.05,1\r\n',
    });
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 5, column 4 \(beta\): Consumer risk/);
  assert.equal(stderr.trim().split("\n").length, 1);
});

test("a repeated near-cap policy retains each line and the batch exit status", () => {
  const rows = Array(120).fill("500000,0.010,0.012");
  rows.push("500000,0.010,0.050");
  const { status, stdout, stderr, error } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-"], {
      encoding: "utf8", timeout: 8_000, input: `lot_size,aql,ltpd\n${rows.join("\n")}\n`,
    });
  assert.ifError(error);
  assert.equal(status, 1, stderr);
  assert.equal(stdout.match(/\(CSV line \d+\)\.$/gm)?.length, 121);
  assert.equal(stdout.match(/^No plan up to sample size 5000/gm)?.length, 120);
  assert.match(stdout, /^No plan up to sample size 5000 meets both risk limits \(CSV line 2\)\./);
  assert.match(stdout, /^Plan meets both risk limits \(CSV line 122\)\.\nSample 132 items\. Accept the lot if at most 3 sampled items are defective\.$/m);
});

test("acceptance reads the weekly label TSV and exports the same purchase-order plans as CSV", () => {
  const tsv = [
    "Part\tLot Number\tReceived Qty\tAQL %\tLTPD %\tPO Number\tSupplier",
    "Berry label, 170 g\t000240\t240\t0.65\t6.5%\t00080211\tSupplier 004",
    "Salad sleeve, 350 g\t000800\t800\t0.5\t2%\t00080213\tSupplier 008",
    "",
  ].join("\r\n");
  const csv = [
    "Part,Lot Number,Received Qty,AQL %,LTPD %,PO Number,Supplier",
    '"Berry label, 170 g",000240,240,0.65,6.5%,00080211,Supplier 004',
    '"Salad sleeve, 350 g",000800,800,0.5,2%,00080213,Supplier 008',
    "",
  ].join("\r\n");
  const args = ["--received-qty", "--max", "75"];
  const baseline = runInput(csv, ...args);
  const actual = runInput(tsv, "--tsv", ...args);
  assert.equal(baseline.status, 1, baseline.stderr);
  assert.equal(actual.status, 1, actual.stderr);
  assert.equal(actual.stdout, baseline.stdout);
  assert.equal(actual.stderr, baseline.stderr);
  assert.match(actual.stdout, /^met,"Berry label, 170 g",000240,2,240,53,1,1,0,16,[^,]+,00080211,Supplier 004$/m);
  assert.match(actual.stdout, /^infeasible,"Salad sleeve, 350 g",000800,3,800,,,4,,16,,00080213,Supplier 008$/m);
});

test("acceptance TSV preserves quoted tabs, physical lines and empty fields with exact headers", () => {
  const input = "\uFEFFPart\tItem\tSupplier\tLot Size\tReceived Qty\tAQL\tAQL %\tLTPD\talpha\tConsumer Risk %\r\n"
    + '\tignored\t"Label – North\tRow 1\r\n""Lot"""\t31\tignored\t.01\tignored\t.05\t\t';
  const { status, stdout, stderr } = runInput(input, "--tsv", "--received-qty");
  assert.equal(status, 0, stderr);
  assert.equal(stdout, `${csvHeader},Supplier\r\nmet,,,2,31,21,0,0,0,2,0.0967741935483871,"Label – North\tRow 1\r\n""Lot"""\r\n`);
  assert.match(stderr, /AQL="AQL", LTPD="LTPD", alpha="alpha", beta="Consumer Risk %", lot size="Lot Size", part="Part"/);
});

test("acceptance TSV locates decimal commas, competing aliases and empty tab rows", () => {
  for (const [input, error] of [
    ["\uFEFFAQL %\tLTPD %\tLot Size\r\n1\t5,0\t31\r\n",
      /TSV line 2, column 2 \(ltpd\):.*Use a decimal point/],
    ["AQL %\tAQL%\tLTPD %\r\n1\t0.5\t5\r\n",
      /TSV line 1, column 2 \(aql\): Duplicate header/],
    ["Lot Size\tAQL\tLTPD\r\n31\t.01\t.05\r\n\t\t",
      /TSV line 3, column 2 \(aql\): Enter a decimal fraction/],
    ["AQL\tLTPD\r\n.01\t.05\textra",
      /TSV line 2, column 3: Unexpected field.*Quote values that contain tabs/],
  ]) {
    const { status, stdout, stderr } = runInput(input, "--tsv");
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, error);
  }
});

test("acceptance TSV sign-off uses the same plan and row identifiers as CSV", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, "receipts.tsv");
  const output = join(dir, "signoff.csv");
  const csvInput = join(dir, "receipts.csv");
  const csvOutput = join(dir, "signoff-from-csv.csv");
  writeFileSync(input, "Inspection Lot\tPart\tLot Size\tAQL\tLTPD\tPO Number\r\n000031\tLabel, 170 g\t31\t.01\t.05\t000421\r\n");
  writeFileSync(csvInput, 'Inspection Lot,Part,Lot Size,AQL,LTPD,PO Number\r\n000031,"Label, 170 g",31,.01,.05,000421\r\n');
  const actual = run("--input", input, "--tsv", "--signoff", output);
  assert.equal(actual.status, 0, actual.stderr);
  assert.match(actual.stdout, /^1 lot ready\. 0 lots on hold\. Sample 21 pcs from ready lots\./);
  const fromCsv = run("--input", csvInput, "--signoff", csvOutput);
  assert.equal(fromCsv.status, 0, fromCsv.stderr);
  const signoff = readFileSync(output, "utf8");
  assert.equal(signoff, readFileSync(csvOutput, "utf8"));
  assert.match(signoff, /^000031,,000421,,,,"Label, 170 g",,31,\.01,\.05,0\.05,0\.10,Ready,21,0,/m);

  const noInput = run("--tsv", "--aql", ".01", "--ltpd", ".05");
  assert.equal(noInput.status, 2, noInput.stderr);
  assert.equal(noInput.stdout, "");
  assert.match(noInput.stderr, /Use --tsv with --input/);
});

test("an unreadable CSV names the path and how to correct it", () => {
  const missing = `${example}.missing`;
  const result = run("--input", missing);
  assert.equal(result.status, 2);
  assert.equal(result.stdout, "");
  assert.ok(result.stderr.includes(JSON.stringify(missing)));
  assert.match(result.stderr, /Check that the file exists and is readable/);

  const directory = fileURLToPath(new URL("../examples/", import.meta.url));
  const directoryResult = run("--input", directory);
  assert.equal(directoryResult.status, 2);
  assert.equal(directoryResult.stdout, "");
  assert.ok(directoryResult.stderr.includes(JSON.stringify(directory)));
  assert.match(directoryResult.stderr, /Pass the path to a CSV file/);
});

test("acceptance rejects repeated single-value options before planning", () => {
  const lots = fileURLToPath(new URL("../examples/receiving-lots.csv", import.meta.url));
  const direct = ["--aql", ".01", "--ltpd", ".05"];
  for (const [name, args] of [
    ["input", ["--input", lots, "--max", "150", "--csv", `--input=${example}`]],
    ["alpha", [...direct, "--alpha", ".01", "--alpha", ".05"]],
    ["beta", [...direct, "--beta", ".05", "--beta", ".10"]],
  ]) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 2, `--${name}`);
    assert.equal(stdout, "");
    assert.match(stderr, new RegExp(`Pass --${name} only once`));
  }
});

test("acceptance rejects malformed UTF-8 in files and standard input", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "legacy.csv");
  writeFileSync(path, Buffer.concat([
    Buffer.from("\uFEFFPart,Lot ID,Lot Size,AQL,LTPD\r\n\uFFFD Caf\u00E9,"),
    Buffer.from([0xc9]),
    Buffer.from("-012,240,.005,.03\r\n"),
  ]));
  const fromFile = run("--input", path, "--csv");
  const fromPipe = spawnSync(process.execPath, [cli, "acceptance", "--input", "-"], {
    encoding: "utf8", input: readFileSync(path),
  });
  for (const [result, source] of [[fromFile, JSON.stringify(path)], [fromPipe, "standard input"]]) {
    assert.equal(result.status, 2, source);
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.includes(source));
    assert.match(result.stderr, /line 2, text column 8: Invalid UTF-8\. Save the CSV as UTF-8/);
  }
});

const csvHeader = "status,part,lot_id,input_line,lot_size,sample_size,acceptance_number,"
  + "aql_defective_count,producer_risk,ltpd_defective_count,consumer_risk";

const runInput = (input, ...args) => spawnSync(
  process.execPath, [cli, "acceptance", "--input", "-", "--csv", ...args], { encoding: "utf8", input },
);

test("acceptance reads risk percentage points from the proofing policy export", () => {
  const result = runInput('Part,AQL,LTPD,Producer Risk %,Consumer Risk %\r\n"Navigation, e-book",1%,5%,2.5,7.5\r\n',
    "--csv", "--details");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^met,"Navigation, e-book",,2,,194,5,,0\.013991850708205357,,0\.0741384132000683\r?$/m);
  assert.match(result.stderr, /alpha="Producer Risk %", beta="Consumer Risk %"/);
  assert.match(result.stderr, /^AQL 0\.01, LTPD 0\.05, alpha 0\.025, beta 0\.075$/m);
});

test("acceptance keeps quoted UTF-8 parts and defaults blank percentage risk cells", () => {
  const input = '\uFEFFPart,AQL,LTPD,Producer Risk%,Consumer Risk%\r\n"Caf\u00e9, e-book",1%,5%," ",\r\n';
  const { status, stdout, stderr } = runInput(input, "--details");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^met,"Caf\u00e9, e-book",,2,,132,3,/m);
  assert.match(stderr, /alpha="Producer Risk%", beta="Consumer Risk%"/);
  assert.match(stderr, /^AQL 0\.01, LTPD 0\.05, alpha 0\.05, beta 0\.10$/m);
});

test("acceptance gives exact risk columns precedence over percentage aliases even when blank", () => {
  const input = "AQL,LTPD,Producer Risk %,Consumer Risk %,alpha,beta\r\n"
    + "1%,5%,invalid,invalid,.025,.075\r\n1%,5%,2.5,7.5,,";
  const { status, stdout, stderr } = runInput(input, "--details");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^met,,,2,,194,5,/m);
  assert.match(stdout, /^met,,,3,,132,3,/m);
  assert.match(stderr, /alpha="alpha", beta="beta"/);
  assert.match(stderr, /^AQL 0\.01, LTPD 0\.05, alpha \.025, beta \.075$/m);
  assert.match(stderr, /^AQL 0\.01, LTPD 0\.05, alpha 0\.05, beta 0\.10$/m);
});

test("acceptance locates competing percentage risk headers and invalid percentages", () => {
  const cases = [
    ["AQL,LTPD,Producer Risk%,Producer Risk %\n.01,.05,2.5,7.5",
      /CSV line 1, column 4 \(alpha\): Duplicate header\. Keep either this column or column 3/],
    ["AQL,LTPD,Producer Risk %,Consumer Risk %\n.01,.05,0,7.5",
      /CSV line 2, column 3 \(alpha\): Producer risk.*strictly between 0 and 1/],
    ["AQL,LTPD,Producer Risk %,Consumer Risk %\n.01,.05,2.5,100%",
      /CSV line 2, column 4 \(beta\): Consumer risk.*strictly between 0 and 1/],
    ['AQL,LTPD,Producer Risk %,Consumer Risk %\n.01,.05,2.5,"7,5"',
      /CSV line 2, column 4 \(beta\):.*Use a decimal point/],
    ["AQL,LTPD,alpha,beta\n.01,.05,0.00000000001%,.075",
      /CSV line 2, column 3 \(alpha\):.*at most 10 decimal places/],
  ];
  for (const [input, diagnostic] of cases) {
    const { status, stdout, stderr } = runInput(input);
    assert.equal(status, 2, stderr);
    assert.equal(stdout, "");
    assert.match(stderr, diagnostic);
  }
});

test("acceptance preserves risk units with --percent and accepts exact percentage precision", () => {
  const input = "AQL,LTPD,Lot Size,alpha,beta\n1,5,31,.025,0.0000000001000%";
  const { status, stdout, stderr } = runInput(input, "--percent", "--details");
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^met,,,2,31,30,0,0,0,2,0\r?$/m);
  assert.match(stderr, /^AQL 0\.01, LTPD 0\.05, alpha \.025, beta 0\.000000000001$/m);
});

test("acceptance reads percent quality levels and prefers exact quality headers", () => {
  const smallLot = "met,,,2,31,21,0,0,0,2,0.0967741935483871";
  const secondLot = "met,,,3,240,53,1,1,0,16,0.09427774043256792";
  const fractions = run("--size", "31", "--aql", "0.01", "--ltpd", "0.05", "--alpha", "0.05", "--csv");
  assert.equal(fractions.status, 0, fractions.stderr);
  for (const [aql, ltpd, ...options] of [["1.0", "5.0", "--percent"], ["1%", "0.05"], ["1%", "5.0", "--percent"]]) {
    const plan = run("--size", "31", "--aql", aql, "--ltpd", ltpd, "--alpha", "0.05", "--csv", ...options);
    assert.equal(plan.status, 0, plan.stderr);
    assert.equal(plan.stdout, fractions.stdout);
  }

  const exportRows = "1.0,5.0,31\n0.65,6.5%,240\n";
  const percentHeaders = runInput(`AQL %,LTPD %,Lot Size\n${exportRows}`);
  const percentFlag = runInput(`AQL,LTPD,Lot Size\n${exportRows}`, "--percent");
  for (const plan of [percentHeaders, percentFlag]) {
    assert.equal(plan.status, 0, plan.stderr);
    assert.equal(plan.stdout, [csvHeader, smallLot, secondLot, ""].join("\r\n"));
  }
  assert.match(percentHeaders.stderr, /^Input columns used: AQL="AQL %", LTPD="LTPD %", lot size="Lot Size"\.$/m);

  const exactHeaders = runInput("AQL %,AQL,LTPD %,LTPD,Lot Size\ninvalid,0.01,invalid,0.05,31\n");
  assert.equal(exactHeaders.status, 0, exactHeaders.stderr);
  assert.equal(exactHeaders.stdout, [csvHeader, smallLot, ""].join("\r\n"));

  const boundary = runInput("AQL %,LTPD %,Lot Size\n2.9,6.5,1000\n");
  assert.equal(boundary.status, 0, boundary.stderr);
  const fields = boundary.stdout.split("\r\n")[1].split(",");
  assert.equal(fields[7], "29");
  assert.equal(fields[9], "65");
});

test("acceptance reads compact percent headers with surrounding spaces", () => {
  const input = '" aQl% "," lTpD% ",Item,Lot Number,Received Qty\r\n\r\n0.8,7%,Ferrule,F-0180,180\r\n';
  const { status, stdout, stderr } = runInput(input, "--received-qty");
  assert.equal(status, 0, stderr);
  assert.equal(stdout, `${csvHeader}\r\nmet,Ferrule,F-0180,3,180,48,1,1,0,13,0.09308573529733202\r\n`);
  assert.match(stderr, /AQL="aQl%", LTPD="lTpD%"/);
});

test("acceptance rejects competing percent headers and keeps exact quality columns", () => {
  const input = "AQL%,AQL %,LTPD %,Received Qty\n0.8,1.4,7,180\n";
  const ambiguous = runInput(input, "--received-qty");
  assert.equal(ambiguous.status, 2, ambiguous.stdout);
  assert.equal(ambiguous.stdout, "");
  assert.match(ambiguous.stderr, /CSV line 1, column 2 \(aql\): Duplicate header\. Keep either this column or column 1/);

  const exact = runInput("AQL%,AQL %,AQL,LTPD %,LTPD,Received Qty\n0.8,1.4,.008,9,.07,180\n", "--received-qty");
  assert.equal(exact.status, 0, exact.stderr);
  assert.equal(exact.stdout, `${csvHeader}\r\nmet,,,2,180,48,1,1,0,13,0.09308573529733202\r\n`);
  assert.match(exact.stderr, /AQL="AQL", LTPD="LTPD"/);
});

test("acceptance asks for a percentage when a percent quality cell is blank", () => {
  const byHeader = runInput('Item,Lot Number,Received Qty,AQL %,LTPD %\r\n\r\nFerrule,F-0180,180," ",7\r\n', "--received-qty");
  const byFlag = runInput("Item,Lot Number,Received Qty,AQL,LTPD\r\n\r\nFerrule,F-0180,180,0.8,\r\n", "--received-qty", "--percent");
  for (const [result, location] of [
    [byHeader, /CSV line 3, column 4 \(aql\)/], [byFlag, /CSV line 3, column 5 \(ltpd\)/],
  ]) {
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, location);
    assert.match(result.stderr, /Enter a decimal percentage.*Use a decimal point/);
  }
});

test("acceptance explains how to repair a decimal comma in a percent cell", () => {
  const input = 'Item,Notes,Lot Number,Received Qty,AQL %,LTPD %\r\n'
    + 'Ferrule,"export from Lyon\r\nwith comma decimals",F-0180,180,"0,8",7\r\n';
  const { status, stdout, stderr } = runInput(input, "--received-qty");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 3, column 5 \(aql\):.*Use a decimal point/);
});

test("acceptance gives percentage units when AQL is 100 percent", () => {
  const byHeader = runInput("Item,Lot Number,Received Qty,AQL %,LTPD %\nFerrule,F-0180,180,100%,100\n", "--received-qty");
  const byFlag = run("--percent", "--aql", "100", "--ltpd", "100");
  for (const [result, location] of [[byHeader, /CSV line 2, column 4 \(aql\)/], [byFlag, /--aql/]]) {
    assert.equal(result.status, 2);
    assert.equal(result.stdout, "");
    assert.match(result.stderr, location);
    assert.match(result.stderr, /Enter an AQL below 100% and an LTPD greater than AQL/);
  }
});

test("acceptance --csv uses opted-in received quantity and keeps receiving identifiers", () => {
  const input = 'PO Number,Item,Lot Number,Received Qty,AQL,LTPD,Supplier,Notes\n'
    + '0001042,SEAL-8,000031,31,0.01,0.05,"Parts, ""West""",ignore this\n';
  const withoutFlag = runInput(input);
  assert.equal(withoutFlag.status, 2);
  assert.equal(withoutFlag.stdout, "");
  assert.match(withoutFlag.stderr, /Received Qty/);

  const plan = runInput(input, "--received-qty");
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout, `${csvHeader},PO Number,Supplier\r\n`
    + 'met,SEAL-8,000031,2,31,21,0,0,0,2,0.0967741935483871,0001042,"Parts, ""West"""\r\n');
  assert.match(plan.stderr,
    /^Input columns used: AQL="AQL", LTPD="LTPD", lot size="Received Qty", part="Item", lot ID="Lot Number"\.$/m);

  const exactHeaders = runInput("Item,Part,Lot Number,Lot ID,Received Qty,Lot Size,AQL,LTPD,PO\n"
    + "Ignore this,Seal,999999,000031,invalid,31,0.01,0.05,0001042\n", "--received-qty");
  assert.equal(exactHeaders.status, 0, exactHeaders.stderr);
  assert.equal(exactHeaders.stdout, `${csvHeader},PO\r\n`
    + "met,Seal,000031,2,31,21,0,0,0,2,0.0967741935483871,0001042\r\n");
  assert.match(exactHeaders.stderr, /^Input columns used: AQL="AQL", LTPD="LTPD", lot size="Lot Size", part="Part", lot ID="Lot ID"\.$/m);
});

test("acceptance --csv flags a quantity before planning without a lot size", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "lots.csv");

  writeFileSync(path, "Part Number,Lot Number,Quantity,AQL,LTPD\nSEAL-8,000200,200,.025,.05\n");
  const missingSize = run("--input", path, "--csv");
  assert.equal(missingSize.status, 2);
  assert.equal(missingSize.stdout, "");
  assert.ok(missingSize.stderr.includes(JSON.stringify(path)), missingSize.stderr);
  assert.match(missingSize.stderr, /CSV line 2, column 3:.*"Quantity".*rename.*"Lot Size"/i);

  writeFileSync(path, "Qty,Lot Size,AQL,LTPD\n1200,1200,.01,.05\n200,,.025,.05\n");
  const blankSize = run("--input", path, "--csv");
  assert.equal(blankSize.status, 2);
  assert.equal(blankSize.stdout, "");
  assert.match(blankSize.stderr, /CSV line 3, column 1:.*"Qty".*enter.*"Lot Size" \(column 2\)/i);

  writeFileSync(path, "Quantity,Lot Size,AQL,LTPD\n200,200,.025,.05\n,,.025,.05\n");
  const explicitSize = run("--input", path, "--csv");
  assert.equal(explicitSize.status, 0, explicitSize.stderr);
  assert.equal(explicitSize.stderr, "");
  assert.match(explicitSize.stdout, /^met,,,2,200,146,5,/m);
  assert.match(explicitSize.stdout, /^met,,,3,,492,18,/m);
});

test("acceptance --csv rejects differently spelled headers for the same receiving metadata", () => {
  const input = "PO Number,po_number,Item,Lot Number,Received Qty,AQL %,LTPD %\n"
    + "000704,000740,Washer,000125,50,2,10\n";
  const { status, stdout, stderr } = runInput(input, "--received-qty");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 1, column 2: Duplicate header\. Keep either this column or column 1/);
});

test("acceptance --csv reports the chosen lot ID source with only lot identifier headers", () => {
  const withExactHeader = runInput("Part,Lot Number,Lot ID,Lot Size,AQL,LTPD\n"
    + "Retainer,00011,QA-00008,40,.025,.10\n");
  assert.equal(withExactHeader.status, 0, withExactHeader.stderr);
  assert.match(withExactHeader.stdout, /^met,Retainer,QA-00008,2,40,27,/m);
  assert.match(withExactHeader.stderr, /lot ID="Lot ID"\.$/m);

  const aliasOnly = runInput("Part,Lot Number,Lot Size,AQL,LTPD\nRetainer,00011,40,.025,.10\n");
  assert.equal(aliasOnly.status, 0, aliasOnly.stderr);
  assert.match(aliasOnly.stdout, /^met,Retainer,00011,2,40,27,/m);
  assert.match(aliasOnly.stderr, /lot ID="Lot Number"\.$/m);
});

test("handoff prefers the explicit lot ID to Lot Number from an ERP export", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "receipts.csv");
  const destination = join(dir, "inspection.csv");
  writeFileSync(source, "Part,Lot Number,Lot ID,Lot Size,AQL,LTPD\n"
    + "Retainer,00011,QA-00008,40,.025,.10\n");

  const { status, stderr } = run("--input", source, "--handoff", destination);
  assert.equal(status, 0, stderr);
  assert.match(readFileSync(destination, "utf8"), /^QA-00008,Retainer,40,/m);
});

test("acceptance --csv preserves leading zeros from a Lot Number header", () => {
  const input = "\uFEFFPart,Lot Number,Lot Size,AQL,LTPD\r\nSeal,000200,200,.025,.05\r\n";
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-", "--csv"], { encoding: "utf8", input },
  );
  assert.equal(status, 0, stderr);
  assert.match(stdout, /^met,Seal,000200,2,200,146,5,/m);
});

test("handoff and dock summary accept receiving export aliases", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "receipts.csv");
  writeFileSync(source, "\uFEFFReceipt Line,Received Quantity [EA],Receiving Dock,Check (s/pc),AQL,LTPD,Alpha,Beta\r\n"
    + "000008,8,Dock A,120,.3,.6,.15,.30\r\n");

  for (const [flag, expectedRow] of [["handoff", /^000008,Dock A,8,/m], ["dock-summary", /^Dock A,3,0\.10,0$/m]]) {
    await t.test(`--${flag}`, () => {
      const destination = join(dir, `${flag}.csv`);
      const { status, stdout, stderr } = run("--input", source, `--${flag}`, destination);
      assert.equal(status, 0, stderr);
      assert.match(stdout, /1 lot ready\. 0 lots on hold\. Sample 3 pcs from ready lots\./);
      assert.match(readFileSync(destination, "utf8"), expectedRow);
    });
  }
});

test("legacy receiving reports prefer existing lot columns to export aliases", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  for (const [name, columns, values] of [
    ["both existing columns", "Receipt Line,Inspection Lot,Received Quantity [EA],Received Qty (pcs)", "PO-01,000008,16,8"],
    ["existing quantity column", "Receipt Line,Received Quantity [EA],Lot Size", "000008,16,8"],
    ["existing lot ID column", "Lot Number,Receipt Line,Received Quantity [EA]", "000008,PO-01,8"],
  ]) {
    await t.test(name, () => {
      const source = join(dir, `${name}.csv`);
      const sheet = join(dir, `${name}-inspection.csv`);
      const docks = join(dir, `${name}-docks.csv`);
      writeFileSync(source, `${columns},Receiving Dock,Check (s/pc),AQL,LTPD,Alpha,Beta\n`
        + `${values},Dock A,120,.3,.6,.15,.30\n`);

      const { status, stderr } = run("--input", source, "--handoff", sheet, "--dock-summary", docks);
      assert.equal(status, 0, stderr);
      assert.match(readFileSync(sheet, "utf8"), /^000008,Dock A,8,/m);
      assert.match(readFileSync(docks, "utf8"), /^Dock A,3,0\.10,0$/m);
    });
  }
});

test("acceptance --csv rejects conflicting lot ID headers", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "erp.csv");
  writeFileSync(path, "Part,lot_id,Lot ID,Lot Size,AQL,LTPD\nHousing seal,000243,000244,240,.005,.03\n");

  const { status, stdout, stderr } = run("--input", path, "--csv");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.ok(stderr.includes(JSON.stringify(path)), stderr);
  assert.match(stderr, /line 1, column 3 \(lot_id\): Duplicate header\. Keep either this column or column 2 for "lot_id"\./);
});

test("acceptance --csv keeps one row per lot and preserves leading zeros in lot IDs", () => {
  const input = [
    "\uFEFF",
    " Part , LoT ID , Lot Size , AQL , ltPD , Supplier Note ",
    '"Valve, size ""3""",000243,"1,200",.01,.05,First delivery',
    "  ",
    'Flange,RCV-015,"1,200",.01,.011,"Check labels',
    'at receiving"',
    ",,31,.01,.05,Repeat order",
    "",
  ].join("\r\n");
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-", "--max", "150", "--csv"],
    { encoding: "utf8", input },
  );
  assert.equal(status, 1, stderr);
  assert.equal(stderr, "");
  const lines = stdout.split("\r\n");
  assert.equal(lines.length, 5);
  assert.equal(lines[0], csvHeader);
  assert.match(lines[1], /^met,"Valve, size ""3""",000243,3,1200,128,3,12,[\d.]+,60,[\d.]+$/);
  assert.equal(lines[2], "infeasible,Flange,RCV-015,5,1200,,,12,,14,");
  assert.match(lines[3], /^met,,,7,31,21,0,0,0,2,[\d.]+$/);
  assert.equal(lines[4], "");
});

test("acceptance CSV reads standard thousands grouping without warnings", () => {
  const lotSizes = ["1,250", "12,480", "+1,250", "1,250.0"];
  const input = `lot_size,aql,ltpd\n${lotSizes.map((size) => `"${size}",.01,.05`).join("\n")}\n`;
  const { status, stdout, stderr } = spawnSync(
    process.execPath, [cli, "acceptance", "--input", "-", "--csv"], { encoding: "utf8", input },
  );
  assert.equal(status, 0, stderr);
  assert.equal(stderr, "");
  const rows = stdout.trimEnd().split("\r\n").slice(1);
  assert.deepEqual(rows.map((row) => row.split(",")[4]), ["1250", "12480", "1250", "1250"]);
});

test("acceptance CSV explains malformed thousands grouping and still requires a whole lot size", () => {
  for (const [size, message] of [
    ...["0,125", "01,250", "1,25", "12,34,567", "1,2500", "1250,000"].map((value) => [
      value, /Invalid thousands grouping\. Use no grouping commas or group digits as in 1,250\. Use a decimal point/,
    ]),
    ["1,250.5", /Lot size must be an integer/],
    ["1,250.0000000000000001", /Lot size must be an integer/],
    ["-1,250", /Lot size must be an integer/],
  ]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath, [cli, "acceptance", "--input", "-", "--csv"],
      { encoding: "utf8", input: `lot_size,aql,ltpd\n"${size}",.01,.05\n` },
    );
    assert.equal(status, 2, size);
    assert.equal(stdout, "");
    assert.match(stderr, /standard input, CSV line 2, column 1 \(lot_size\)/);
    assert.match(stderr, message);
  }
});

test("acceptance --csv can export a binomial plan from flags", () => {
  const args = ["--aql", "0", "--ltpd", "0.5", "--beta", "0.125", "--csv"];
  const plan = run(...args);
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout, `${csvHeader}\r\nmet,,,1,,3,0,,0,,0.125\r\n`);
  assert.equal(plan.stderr, "");

  const detailed = run(...args, "--details");
  assert.equal(detailed.status, 0, detailed.stderr);
  assert.equal(detailed.stdout, plan.stdout);
  assert.match(detailed.stderr, /point,defective_fraction,acceptance_probability/);
});

test("acceptance --csv locates missing and bad cells in the input file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "receiving.csv");
  const input = 'Part,Notes,lot_size,aql,ltpd\r\nBolt,First receipt,31,.01,.05\r\n\r\n'
    + 'Valve,"Inspect at dock 3\r\nHold for inspection",';
  for (const [row, message] of [
    ["31,,.05", /CSV line 5, column 4 \(aql\):.*enter.*decimal/i],
    ['"12,00",.01,.05', /CSV line 5, column 3 \(lot_size\): Invalid thousands grouping/],
  ]) {
    writeFileSync(path, input + row + "\r\n");
    const { status, stdout, stderr } = run("--input", path, "--csv");
    assert.equal(status, 2);
    assert.equal(stdout, "");
    assert.ok(stderr.includes(JSON.stringify(path)), stderr);
    assert.match(stderr, message);
  }
});

test("acceptance --csv risks agree with hand-counted finite-lot samples", () => {
  const { status, stdout, stderr } = run(
    "--size", "8", "--aql", "0.30", "--ltpd", "0.60", "--alpha", "0.15", "--beta", "0.30", "--csv",
  );
  assert.equal(status, 0, stderr);
  const [, row] = stdout.split("\r\n");
  const fields = row.split(",");
  assert.deepEqual(fields.slice(0, 8), ["met", "", "", "1", "8", "3", "1", "2"]);
  assert.equal(fields[9], "5");

  // Of the 56 triples, six contain both AQL defectives. At LTPD, one
  // triple has no defects and 5 * 3 have exactly one, so 16 are accepted.
  assert.ok(Math.abs(Number(fields[8]) - 6 / 56) < 1e-14, row);
  assert.ok(Math.abs(Number(fields[10]) - 16 / 56) < 1e-14, row);
});

test("acceptance identifies a missing received quantity header with --received-qty", () => {
  const input = "PO,Item,Lot Number,Received Qty (EA),AQL %,LTPD %\r\n"
    + "PO-8871,VALVE-40,000042,42,2.5,10\r\n";
  const { status, stdout, stderr } = runInput(input, "--received-qty");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 1, column 4: If "Received Qty \(EA\)" contains the total pieces, rename it to "Received Qty" or "Lot Size"/);
});

test("acceptance names the selected received quantity column when its cell is empty", () => {
  const input = "Item,Lot Number,Received Qty,Qty,AQL %,LTPD %\r\n"
    + "VALVE-40,000042,,42,2.5,10\r\n";
  const { status, stdout, stderr } = runInput(input, "--received-qty");
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 2, column 4: "Qty" has a value.*Enter the lot size in pieces in "Received Qty" \(column 3\)/);
});

test("acceptance sign-off rejects competing quantity aliases with --received-qty", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "countpower-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "receiving.csv");
  const destination = join(dir, "signoff.csv");
  writeFileSync(source, "Item,Lot Number,Received Qty,Received Quantity [EA],AQL %,LTPD %\r\n"
    + "VALVE-40,000042,42,84,2.5,10\r\n");

  const { status, stdout, stderr } = run("--input", source, "--received-qty", "--signoff", destination);
  assert.equal(status, 2);
  assert.equal(stdout, "");
  assert.match(stderr, /CSV line 1, column 4 \(lot_size\): Duplicate header\. Keep either this column or column 3 for "lot_size"/);
  assert.throws(() => readFileSync(destination), { code: "ENOENT" });
});
