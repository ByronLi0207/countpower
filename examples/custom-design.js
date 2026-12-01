import { readFileSync } from "node:fs";
import { serializeDesignCsv } from "../site/design-csv.js";
import { parseDesignSettings } from "../site/design-settings.js";
import { analyzeDesign } from "../site/power.js";

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error("Usage: node examples/custom-design.js <settings.json>");
  process.exitCode = 2;
} else {
  const [settingsFile] = args;
  try {
    const settings = parseDesignSettings(readFileSync(settingsFile, "utf8"));
    const design = analyzeDesign(settings, { includeAlphaComparison: true });
    process.stdout.write(serializeDesignCsv(settings, design));
  } catch (error) {
    const message = error instanceof SyntaxError
      ? "Invalid JSON in the settings file."
      : `Could not export design: ${error.message}`;
    console.error(message);
    process.exitCode = 1;
  }
}
