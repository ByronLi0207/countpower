import { analyzeDesign } from "../site/power.js";
import { serializeDesignCsv } from "../site/design-csv.js";
import { FINITE_LOT_PRESET } from "../site/design-presets.js";

const args = process.argv.slice(2);
const csv = args.length === 1 && args[0] === "--csv";
if (args.length !== 0 && !csv) {
  console.error("Usage: node examples/finite-lot.js [--csv]");
  process.exitCode = 2;
} else {
  const design = analyzeDesign(FINITE_LOT_PRESET, { includeAlphaComparison: csv });
  if (csv) {
    process.stdout.write(serializeDesignCsv(FINITE_LOT_PRESET, design));
  } else {
    const { populationSize, nullValue, alternativeValue, alpha, targetPower } = FINITE_LOT_PRESET;
    const { sampleSize, criticalCount, achievedAlpha, power } = design.firstMeeting;
    console.log(`Finite-lot inspection: ${populationSize} items, null boundary ${nullValue} defective, alternative ${alternativeValue} defective`);
    console.log(`Requested alpha: ${alpha} | Target power: ${targetPower}`);
    console.log(`Minimum sample size: ${sampleSize}`);
    console.log(`Reject when the sample contains at least ${criticalCount} defective items.`);
    console.log(`Attained alpha at ${nullValue} defects: ${achievedAlpha.toFixed(6)} | Power at ${alternativeValue} defects: ${power.toFixed(6)}`);
  }
}
