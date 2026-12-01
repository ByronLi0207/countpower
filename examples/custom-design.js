import { readFileSync } from "node:fs";
import { serializeDesignCsv } from "../site/design-csv.js";
import { analyzeDesign } from "../site/power.js";

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error("Usage: node examples/custom-design.js <settings.json>");
  process.exitCode = 2;
} else {
  const [settingsFile] = args;
  try {
    const settings = JSON.parse(readFileSync(settingsFile, "utf8"));
    if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
      throw new TypeError("The settings file must contain a JSON object.");
    }
    const design = analyzeDesign(settings, { includeAlphaComparison: true });
    process.stdout.write(serializeDesignCsv(settings, design));
  } catch (error) {
    const message = error instanceof SyntaxError ? `Invalid JSON in ${settingsFile}` : "Could not export design";
    console.error(`${message}: ${error.message}`);
    process.exitCode = 1;
  }
}
