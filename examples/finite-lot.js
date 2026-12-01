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
console.log("Finite lot: N = 120, null count = 12, alternative count = 24");
console.log("Requested alpha: 0.05 | Target power: 0.80");
console.log(`Minimum sample size: ${sampleSize}`);
console.log(`Reject when the observed count is at least ${criticalCount}.`);
console.log(`Achieved alpha: ${achievedAlpha.toFixed(6)} | Power: ${power.toFixed(6)}`);
