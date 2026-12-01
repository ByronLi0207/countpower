import { readFileSync } from "node:fs";
import { serializeDesignCsv } from "../site/design-csv.js";
import { parseDesignSettings } from "../site/design-settings.js";
import { analyzeDesign } from "../site/power.js";

function readErrorMessage(code) {
  switch (code) {
    case "ENOENT":
      return "Settings file not found (ENOENT). Check the path.";
    case "EACCES":
    case "EPERM":
      return `Permission denied while reading the settings file (${code}).`;
    case "EISDIR":
      return "The settings path points to a directory (EISDIR). Supply a JSON file.";
    default:
      return "Could not read the settings file. Check that it is a readable file.";
  }
}

function exportDesign(settingsFile) {
  let source;
  try {
    source = readFileSync(settingsFile, "utf8");
  } catch (error) {
    console.error(readErrorMessage(error.code));
    return 1;
  }

  try {
    const settings = parseDesignSettings(source);
    const design = analyzeDesign(settings, { includeAlphaComparison: true });
    process.stdout.write(serializeDesignCsv(settings, design));
    return 0;
  } catch (error) {
    const message = error instanceof SyntaxError
      ? "Invalid JSON in the settings file."
      : `Could not export design: ${error.message}`;
    console.error(message);
    return 1;
  }
}

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error("Usage: node examples/custom-design.js <settings.json>");
  process.exitCode = 2;
} else {
  process.exitCode = exportDesign(args[0]);
}
