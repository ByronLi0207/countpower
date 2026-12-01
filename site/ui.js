import { MAX_POPULATION_SIZE, MAX_SAMPLE_SIZE } from "./power.js";
import { serializeDesignCsv } from "./design-csv.js";
import { BINOMIAL_PRESET, FINITE_LOT_PRESET } from "./design-presets.js";
import { parseDesignSettings, stringifyDesignSettings } from "./design-settings.js";

const field = (id) => document.getElementById(id);
const MAX_DESIGN_FILE_BYTES = 16 * 1024;
const form = field("design-form");
const populationSize = field("population-size");
const sampleMaximum = field("sample-maximum");
const useLimitButton = field("use-limit");
const useExampleButton = field("use-example");
const openDesignButton = field("open-design");
const chart = field("power-chart");
const errorMessage = field("form-error");
const downloadButton = field("download-csv");
const saveButton = field("save-design");
const designFileInput = field("design-file");
const designFileError = field("design-file-error");
const auditJump = field("show-audit-row");
const auditFrame = field("audit-table-frame");
const auditOverflow = field("audit-overflow");
const auditVerdict = field("audit-selected-verdict");
const resultStatus = field("result-status");
const calculationStatus = field("calculation-status");
const calculateButton = field("run-design");
const calculateLabel = field("calculate-label");
const idleCalculateLabel = calculateLabel.textContent;
const staleNote = field("stale-note");
const auditStaleNote = field("audit-stale-note");
const staleMessage = staleNote.textContent;
const percentFormats = Array.from({ length: 9 }, (_, index) => new Intl.NumberFormat("en", {
  style: "percent", maximumFractionDigits: index + 2,
}));
const requestedPercentFormat = percentFormats.at(-1);
const svgNamespace = "http://www.w3.org/2000/svg";
let currentDesign = null;
let currentSettingsKey = null;
let activeWorker = null;
let pendingSettingsKey = null;
let activeDesignFile = null;
let inspectionPreset = true;
let sampleMaximumEdited = false;

const selectedRow = ({ firstMeeting, bestPower }) => firstMeeting ?? bestPower;
const targetVerdict = ({ meetsTarget }) => meetsTarget ? "Target met" : "Target not met";
const selectedPreset = () => form.elements.model.value === "hypergeometric" ? FINITE_LOT_PRESET : BINOMIAL_PRESET;

function designFields(model) {
  const kind = model === "hypergeometric" ? "count" : "probability";
  return {
    ...(model === "hypergeometric" ? { populationSize: field("population-size") } : {}),
    nullValue: field("null-" + kind),
    alternativeValue: field("alternative-" + kind),
    alpha: field("alpha"),
    targetPower: field("target-power"),
    maxSampleSize: field("sample-maximum"),
  };
}

function updateModelFields() {
  const finite = form.elements.model.value === "hypergeometric";
  field("finite-fields").hidden = !finite;
  field("binomial-fields").hidden = finite;
  field("model-hint").textContent = finite
    ? "Draw uniformly from a fixed lot without replacement."
    : "Count successes across independent trials with a fixed probability.";
}

function applyDesignSettings(settings) {
  form.elements.model.value = settings.model;
  form.elements.direction.value = settings.direction;
  for (const [name, input] of Object.entries(designFields(settings.model))) {
    input.value = String(settings[name]);
  }
  updateModelFields();
}

function setInspectionPreset(active) {
  inspectionPreset = active;
  field("whole-lot-hint").textContent = (active
    ? "The inspection example uses defective-item counts for the whole lot."
    : "Enter success counts for the whole lot.") + " K₁ is the count used to calculate power.";
}

function sampleLimit() {
  if (form.elements.model.value === "binomial") return MAX_SAMPLE_SIZE;
  const value = populationSize.value.trim();
  const population = Number(value);
  if (!/^\d+$/.test(value) || population < 1 || population > MAX_POPULATION_SIZE) return null;
  return Math.min(population, MAX_SAMPLE_SIZE);
}

function updateSampleLimit() {
  const limit = sampleLimit();
  const hint = field("maximum-hint");
  const message = limit === null ? "Enter a valid population size to see the limit."
    : "The current limit is " + limit + (limit === 1 ? " draw." : " draws.");
  if (hint.textContent !== message) hint.textContent = message;
  useLimitButton.disabled = limit === null;
  if (limit !== null && !sampleMaximumEdited) {
    sampleMaximum.value = Math.min(selectedPreset().maxSampleSize, limit);
  }
}

function clearError() {
  errorMessage.hidden = true;
  const invalid = form.querySelector('[aria-invalid="true"]');
  invalid?.removeAttribute("aria-invalid");
  invalid?.removeAttribute("aria-errormessage");
}

function updateSaveAvailability() {
  saveButton.disabled = downloadButton.disabled || activeDesignFile !== null || !calculationStatus.hidden;
}

function clearDesignFileRead() {
  activeDesignFile = null;
  designFileError.hidden = true;
  updateSaveAvailability();
}

function showDesignFileError(reason) {
  clearDesignFileRead();
  designFileError.textContent = "Could not open the design file. " + reason;
  designFileError.hidden = false;
}

function showPreviousResults(message) {
  staleNote.textContent = auditStaleNote.textContent = message;
  staleNote.hidden = auditStaleNote.hidden = !currentDesign;
  downloadButton.disabled = true;
  updateSaveAvailability();
  auditJump.hidden = true;
}

function enableCurrentResultActions() {
  staleNote.hidden = auditStaleNote.hidden = true;
  downloadButton.disabled = false;
  updateSaveAvailability();
  auditJump.hidden = false;
}

function setCalculationPending(pending) {
  calculationStatus.hidden = !pending;
  calculateButton.setAttribute("aria-disabled", String(pending));
  calculateLabel.textContent = pending ? calculationStatus.textContent : idleCalculateLabel;
  updateSaveAvailability();
}

function stopCalculation() {
  activeWorker?.terminate();
  activeWorker = null;
  pendingSettingsKey = null;
  setCalculationPending(false);
}

function markStale() {
  clearError();
  clearDesignFileRead();
  stopCalculation();
  showPreviousResults(staleMessage);
  if (!currentDesign) {
    field("result-placeholder").textContent = "Calculate the design to see results.";
    field("result-placeholder").hidden = false;
  }
  resultStatus.textContent = staleMessage;
}

function loadExample() {
  const preset = selectedPreset();
  applyDesignSettings(preset);
  setInspectionPreset(preset.model === "hypergeometric");
  sampleMaximumEdited = false;
  updateSampleLimit();
  runDesign();
}

async function openDesignFile() {
  const [file] = designFileInput.files;
  if (!file) return;
  designFileInput.value = "";
  if (file.size > MAX_DESIGN_FILE_BYTES) {
    showDesignFileError("Choose a JSON file 16 KiB or smaller.");
    return;
  }
  activeDesignFile = file;
  designFileError.hidden = true;
  updateSaveAvailability();

  let settings;
  try {
    const text = await file.text();
    if (activeDesignFile !== file) return;
    settings = parseDesignSettings(text);
  } catch (error) {
    if (activeDesignFile !== file) return;
    showDesignFileError(error instanceof SyntaxError ? "Invalid JSON." : error.message);
    return;
  }

  applyDesignSettings(settings);
  setInspectionPreset(false);
  sampleMaximumEdited = true;
  updateSampleLimit();
  runDesign();
}

function percent(value, roundedToEndpoint, threshold, belowThreshold) {
  if (roundedToEndpoint) return value === 1 ? "≈100%" : "≈0%";
  const label = percentFormats[0].format(value);
  if (value === 0 || value === 1) return label;
  const limit = Number(threshold);
  if (label === "0%" && (threshold === undefined || (belowThreshold && limit >= 0.0001))) {
    return "<0.01%";
  }
  if (label === "100%" && (threshold === undefined || (!belowThreshold && limit <= 0.9999))) {
    return ">99.99%";
  }
  if (threshold === undefined) return label;

  const thresholdLabel = requestedPercentFormat.format(limit);
  const thresholdPercent = Number.parseFloat(thresholdLabel);
  for (const format of percentFormats) {
    const candidate = format.format(value);
    if (candidate === "0%" || candidate === "100%") continue;
    if ((Number.parseFloat(candidate) < thresholdPercent) === belowThreshold) return candidate;
  }
  return (belowThreshold ? "<" : "≥") + thresholdLabel;
}

function powerPercent(row, settings) {
  return percent(row.power, row.powerRoundedToEndpoint, settings.targetPower, !row.meetsTarget);
}

function alphaPercent(row, settings) {
  if (!row.achievedAlphaBelowNominal) return requestedPercentFormat.format(Number(settings.alpha));
  return percent(row.achievedAlpha, row.achievedAlphaRoundedToEndpoint, settings.alpha, true);
}

function rejectionEvent(criticalCount, direction) {
  if (criticalCount === null) return "No rejection";
  const comparison = direction === "greater" ? "≥" : "≤";
  return "X " + comparison + " " + criticalCount;
}

function chartElement(name, attributes, label) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (label !== undefined) element.textContent = label;
  return element;
}

function renderChart() {
  if (!currentDesign) return;

  const { rows, firstMeeting, settings } = currentDesign;
  const selected = selectedRow(currentDesign);
  const verdict = targetVerdict(selected);
  const target = Number(settings.targetPower);
  const targetLabel = requestedPercentFormat.format(target);
  const max = settings.maxSampleSize;
  const width = Math.max(216, chart.clientWidth);
  const height = 242;
  const left = 39;
  const top = 12;
  const bottom = height - 39;
  const right = width - 13;
  const x = (n) => max === 1 ? (left + right) / 2 : left + (right - left) * (n - 1) / (max - 1);
  const y = (probability) => bottom - (bottom - top) * probability;
  const svg = chartElement("svg", {
    viewBox: "0 0 " + width + " " + height,
    role: "img",
    "aria-labelledby": "chart-title",
    "aria-describedby": "chart-description",
  });
  const selection = firstMeeting
    ? "The first sample size to reach the " + targetLabel + " target is " + selected.sampleSize + ". "
    : "No sample reaches the " + targetLabel + " target through sample size " + max
      + ". Highest power occurs at sample size " + selected.sampleSize + ". ";
  svg.append(
    chartElement("title", { id: "chart-title" }, field("chart-heading").textContent),
    chartElement("desc", { id: "chart-description" }, selection
      + "The marker reports the exact decision. " + verdict + ". Values are listed in the audit table.")
  );

  const drawLine = (x1, y1, x2, y2, className) => {
    svg.append(chartElement("line", { x1, y1, x2, y2, class: className }));
  };
  const drawText = (xPosition, yPosition, text, anchor) => {
    svg.append(chartElement("text", { x: xPosition, y: yPosition, "text-anchor": anchor }, text));
  };

  const points = rows.map((row) => [x(row.sampleSize), y(row.power)]);
  const path = points.map(([pointX, pointY]) => pointX + "," + pointY).join(" ");
  const baseline = points.at(-1)[0] + "," + bottom + " " + points[0][0] + "," + bottom;
  svg.append(chartElement("polygon", { points: path + " " + baseline, class: "chart-area" }));

  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    const position = y(tick);
    drawLine(left, position, right, position, "chart-grid");
    drawText(left - 6, position + 3.5, percent(tick), "end");
  }

  const divisions = Math.min(max - 1, width < 400 ? 3 : 5);
  const sampleTicks = max === 1 ? [1] : Array.from({ length: divisions + 1 },
    (_, index) => 1 + Math.round(index * (max - 1) / divisions));
  for (const tick of sampleTicks) drawText(x(tick), bottom + 17, String(tick), "middle");
  drawText((left + right) / 2, height - 3, "Sample size", "middle");

  drawLine(left, y(target), right, y(target), "chart-target");
  svg.append(chartElement("polyline", { points: path, class: "chart-power" }));
  const markerX = x(selected.sampleSize);
  const markerY = y(selected.power);
  drawLine(markerX, markerY, markerX, bottom, "chart-marker-guide");
  svg.append(chartElement("circle", {
    cx: markerX, cy: markerY, r: 5, class: "chart-marker",
    "data-sample-size": selected.sampleSize,
  }));
  const labelX = Math.max(left + 67, Math.min(markerX, right - 67));
  const labelY = markerY < top + 18 ? markerY + 17 : markerY - 10;
  svg.append(chartElement("text", {
    x: labelX, y: labelY, "text-anchor": "middle", class: "chart-marker-label",
  }, "n = " + selected.sampleSize + " · " + verdict));
  chart.replaceChildren(svg);
}

function renderAudit() {
  const { rows, firstMeeting, settings } = currentDesign;
  const selected = selectedRow(currentDesign);
  const tableRows = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement("tr");
    const isSelected = row.sampleSize === selected.sampleSize;
    tr.id = "audit-row-" + row.sampleSize;
    if (isSelected) {
      tr.classList.add("selected-design");
      if (firstMeeting) tr.classList.add("first-meeting");
      tr.tabIndex = -1;
      tr.setAttribute("aria-describedby", auditVerdict.id);
    }
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = row.sampleSize;
    if (isSelected) {
      th.setAttribute("aria-label", row.sampleSize + ", selected design");
      const label = document.createElement("span");
      label.className = "audit-selection";
      label.textContent = "Selected";
      th.append(label);
    }
    tr.append(th);
    const cells = [
      rejectionEvent(row.criticalCount, settings.direction),
      alphaPercent(row, settings),
      powerPercent(row, settings),
      row.meetsTarget ? "Yes" : "No"
    ];
    for (const value of cells) {
      const td = document.createElement("td");
      if (value === "Yes") td.className = "met-target";
      td.textContent = value;
      tr.append(td);
    }
    tableRows.append(tr);
  }
  field("audit-body").replaceChildren(tableRows);
  auditVerdict.textContent = "n = " + selected.sampleSize + " · " + targetVerdict(selected);
  auditFrame.hidden = false;
  auditFrame.scrollTop = auditFrame.scrollLeft = 0;
  field("probability-note").hidden = false;
  field("audit-caption").textContent = rows.length + (rows.length === 1 ? " candidate checked." : " candidates checked.")
    + (firstMeeting
      ? " The first sample size meeting the target is marked Selected."
      : " No candidate met the target. The earliest sample size with the highest power is marked Selected.");
}

function renderResults(inspectionExample) {
  const { firstMeeting, settings } = currentDesign;
  const selected = selectedRow(currentDesign);
  const targetLabel = requestedPercentFormat.format(Number(settings.targetPower));
  const rejection = rejectionEvent(selected.criticalCount, settings.direction);
  const powerLabel = powerPercent(selected, settings);
  const finite = settings.model === "hypergeometric";
  const parameter = finite ? "K" : "p";
  const nullComparison = settings.direction === "greater" ? "≤" : "≥";
  const nullValue = finite ? Number(settings.nullValue) : settings.nullValue;
  const alternativeValue = finite ? Number(settings.alternativeValue) : settings.alternativeValue;
  field("result-model").textContent = finite ? "Finite population" : "Binomial";
  field("minimum-sample-size").textContent = firstMeeting?.sampleSize ?? "None";
  field("sample-caption").textContent = firstMeeting ? "First to reach " + targetLabel : "Through n = " + settings.maxSampleSize;
  field("power-label").textContent = firstMeeting ? "Power" : "Highest power";
  field("achieved-power").textContent = powerLabel;
  field("power-caption").textContent = firstMeeting ? "Target " + targetLabel : "n = " + selected.sampleSize + " · target " + targetLabel;
  field("attained-alpha").textContent = alphaPercent(selected, settings);
  field("alpha-caption").textContent = "Nominal " + requestedPercentFormat.format(Number(settings.alpha));
  field("reject-rule").textContent = selected.criticalCount === null
    ? "At n = " + selected.sampleSize + ", no outcome can reject H₀ at the specified α."
    : "At n = " + selected.sampleSize + ", reject H₀ when " + rejection
      + (inspectionExample ? ", where X counts defective items in the sample." : ", where X is the observed success count.");
  field("result-null").textContent = "H₀: " + parameter + " " + nullComparison + " " + nullValue;
  field("result-alternative").textContent = parameter + " = " + alternativeValue;
  const countMeaning = inspectionExample ? "defective items" : "successes";
  const parameterMeaning = finite
    ? "K counts " + countMeaning + " in the whole lot (N = " + settings.populationSize + ")."
    : "p is the common success probability.";
  field("hypothesis-note").textContent = parameterMeaning
    + " Attained α is calculated at the null boundary and power at the planning alternative.";
  field("inspection-context").hidden = !inspectionExample;
  resultStatus.textContent = firstMeeting
    ? "Minimum sample size " + firstMeeting.sampleSize + ", with power " + powerLabel + "."
    : "No sample size through " + settings.maxSampleSize + " reaches the " + targetLabel
      + " target. Highest power occurs at sample size " + selected.sampleSize + ".";
  field("result-content").hidden = false;
  field("result-placeholder").hidden = true;
  enableCurrentResultActions();
  field("design-data").textContent = JSON.stringify(currentDesign);
  renderChart();
  renderAudit();
}

function showCalculationError(error, inputs, matchesCurrent) {
  resultStatus.textContent = "";
  if (matchesCurrent) enableCurrentResultActions();
  else showPreviousResults(staleMessage);
  if (!currentDesign) {
    const placeholder = field("result-placeholder");
    placeholder.textContent = error.field ? "Check the design settings and try again." : error.message;
    placeholder.hidden = false;
    if (!error.field) return;
  }
  errorMessage.textContent = error.message + (matchesCurrent ? " The previous result still matches these inputs." : "");
  errorMessage.hidden = false;
  const input = inputs[error.field];
  if (input) {
    input.setAttribute("aria-invalid", "true");
    input.setAttribute("aria-errormessage", "form-error");
    input.focus();
  }
}

function runDesign() {
  clearDesignFileRead();
  const model = form.elements.model.value;
  const inputs = designFields(model);
  const settings = {
    model,
    direction: form.elements.direction.value,
    ...Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.value.trim()])),
  };
  const inspectionExample = inspectionPreset;
  const settingsKey = JSON.stringify([settings, inspectionExample]);
  if (settingsKey === pendingSettingsKey) return;

  const matchesCurrent = settingsKey === currentSettingsKey;
  clearError();
  stopCalculation();
  if (matchesCurrent) enableCurrentResultActions();
  else showPreviousResults("Showing previous results while the design is calculated.");
  field("result-placeholder").hidden = true;
  setCalculationPending(true);
  resultStatus.textContent = calculationStatus.textContent;
  const workerError = {
    message: currentDesign
      ? "The calculation could not start or finish. Try again."
      : "CountPower could not start its calculation worker. Reload the page or try a current browser.",
  };
  try {
    const worker = new Worker(new URL("./design-worker.js", import.meta.url), { type: "module" });
    activeWorker = worker;
    pendingSettingsKey = settingsKey;
    worker.onmessage = ({ data: { result, error } }) => {
      if (activeWorker !== worker) return;
      stopCalculation();
      if (error) {
        showCalculationError(error, inputs, matchesCurrent);
        return;
      }
      settings.maxSampleSize = Number(settings.maxSampleSize);
      settings.populationSize = model === "hypergeometric" ? Number(settings.populationSize) : null;
      currentDesign = { settings, ...result };
      currentSettingsKey = settingsKey;
      renderResults(inspectionExample);
    };
    worker.onerror = () => {
      if (activeWorker !== worker) return;
      stopCalculation();
      showCalculationError(workerError, inputs, matchesCurrent);
    };
    worker.postMessage(settings);
  } catch {
    stopCalculation();
    showCalculationError(workerError, inputs, matchesCurrent);
  }
}

function downloadFile(contents, type, filename) {
  const url = URL.createObjectURL(new Blob([contents], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  runDesign();
});
form.addEventListener("input", (event) => {
  const input = event.target;
  if (input.name === "model") updateModelFields();
  if (inspectionPreset && (input.name === "model" || input.name === "direction"
    || input === populationSize || input.id === "null-count" || input.id === "alternative-count")) {
    setInspectionPreset(false);
  }
  if (input === sampleMaximum) sampleMaximumEdited = true;
  if (input.name === "model" || input === populationSize) updateSampleLimit();
  markStale();
});
useLimitButton.addEventListener("click", () => {
  sampleMaximumEdited = true;
  const limit = String(sampleLimit());
  if (sampleMaximum.value === limit) return;
  sampleMaximum.value = limit;
  markStale();
});
useExampleButton.addEventListener("click", loadExample);
openDesignButton.addEventListener("click", () => designFileInput.click());
designFileInput.addEventListener("change", openDesignFile);
downloadButton.addEventListener("click", () => {
  const csv = serializeDesignCsv(currentDesign.settings, currentDesign);
  downloadFile(csv, "text/csv;charset=utf-8", "countpower-design.csv");
});
saveButton.addEventListener("click", () => {
  if (saveButton.disabled) return;
  const json = stringifyDesignSettings(currentDesign.settings);
  downloadFile(json, "application/json", "countpower-design.json");
});
auditJump.addEventListener("click", () => {
  const row = field("audit-row-" + selectedRow(currentDesign).sampleSize);
  row.focus({ preventScroll: true });
  row.scrollIntoView({ block: "center", inline: "nearest" });
});

let chartWidth;
new ResizeObserver(([entry]) => {
  const nextWidth = Math.round(entry.contentRect.width);
  if (nextWidth && nextWidth !== chartWidth) {
    chartWidth = nextWidth;
    renderChart();
  }
}).observe(chart);

const auditResize = new ResizeObserver(() => {
  const overflowing = auditFrame.scrollWidth > auditFrame.clientWidth;
  auditOverflow.hidden = !overflowing;
  if (overflowing) auditFrame.setAttribute("aria-describedby", "audit-overflow-note");
  else auditFrame.removeAttribute("aria-describedby");
});
auditResize.observe(auditFrame);
auditResize.observe(auditFrame.querySelector("table"));
applyDesignSettings(BINOMIAL_PRESET);
applyDesignSettings(FINITE_LOT_PRESET);
updateSampleLimit();
runDesign();
field("startup-status").hidden = true;
useExampleButton.disabled = openDesignButton.disabled = calculateButton.disabled = false;
