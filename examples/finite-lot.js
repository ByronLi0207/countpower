import { analyzeDesign } from "../site/power.js";

const design = analyzeDesign({
  model: "hypergeometric",
  direction: "greater",
  populationSize: 120,
  nullValue: 12,
  alternativeValue: 24,
  alpha: "0.05",
  targetPower: "0.80",
  maxSampleSize: 120,
});

const { sampleSize, criticalCount, achievedAlpha, power } = design.firstMeeting;
console.log("Finite-lot inspection: 120 items, null boundary 12 defective, alternative 24 defective");
console.log("Requested alpha: 0.05 | Target power: 0.80");
console.log(`Minimum sample size: ${sampleSize}`);
console.log(`Reject when the sample contains at least ${criticalCount} defective items.`);
console.log(`Attained alpha at 12 defects: ${achievedAlpha.toFixed(6)} | Power at 24 defects: ${power.toFixed(6)}`);
