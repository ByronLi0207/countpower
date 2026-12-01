import { analyzeDesign } from "../site/power.js";
import { serializeDesignCsv } from "../site/design-csv.js";

const settings = {
  model: "hypergeometric",
  direction: "greater",
  populationSize: 120,
  nullValue: 12,
  alternativeValue: 24,
  alpha: "0.05",
  targetPower: "0.80",
  maxSampleSize: 120,
};

const args = process.argv.slice(2);
const csv = args.length === 1 && args[0] === "--csv";
if (args.length !== 0 && !csv) {
  console.error("Usage: node examples/finite-lot.js [--csv]");
  process.exitCode = 2;
} else {
  const design = analyzeDesign(settings, { includeAlphaComparison: csv });
  if (csv) {
    process.stdout.write(serializeDesignCsv(settings, design));
  } else {
    const { sampleSize, criticalCount, achievedAlpha, power } = design.firstMeeting;
    console.log("Finite-lot inspection: 120 items, null boundary 12 defective, alternative 24 defective");
    console.log("Requested alpha: 0.05 | Target power: 0.80");
    console.log(`Minimum sample size: ${sampleSize}`);
    console.log(`Reject when the sample contains at least ${criticalCount} defective items.`);
    console.log(`Attained alpha at 12 defects: ${achievedAlpha.toFixed(6)} | Power at 24 defects: ${power.toFixed(6)}`);
  }
}
