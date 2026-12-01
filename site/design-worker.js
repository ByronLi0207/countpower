import { analyzeDesign } from "./power.js";

self.addEventListener("message", ({ data: settings }) => {
  try {
    const result = analyzeDesign(settings, { includeAlphaComparison: true });
    self.postMessage({ result });
  } catch (error) {
    if (!error.field) throw error;
    self.postMessage({ error: { field: error.field, message: error.message } });
  }
});
