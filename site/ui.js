import { analyzeDesign, MAX_SAMPLE_SIZE } from "./power.js";

const field = (id) => document.getElementById(id);
const form = field("design-form");
const chart = field("power-chart");
const errorMessage = field("form-error");
const downloadButton = field("download-csv");
const auditJump = field("show-audit-row");
const percentFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 2 });
const requestedPercentFormat = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 10 });
const svgNamespace = "http://www.w3.org/2000/svg";
let currentDesign = null;

function designFields(model) {
  const kind = model === "hypergeometric" ? "count" : "probability";
  return {
    populationSize: field("population-size"),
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
  field("maximum-hint").textContent = finite
    ? "Search from 1 to this limit, up to " + MAX_SAMPLE_SIZE + " or the population size."
    : "Search from 1 to this limit, up to " + MAX_SAMPLE_SIZE + ".";
}

function clearError() {
  errorMessage.hidden = true;
  const invalid = form.querySelector('[aria-invalid="true"]');
  invalid?.removeAttribute("aria-invalid");
  invalid?.removeAttribute("aria-errormessage");
}

function markStale() {
  clearError();
  field("stale-note").hidden = !currentDesign;
  downloadButton.disabled = true;
  auditJump.hidden = true;
}

function loadExample() {
  let inputValues;
  if (form.elements.model.value === "hypergeometric") {
    inputValues = { "population-size": "120", "null-count": "12", "alternative-count": "24" };
  } else {
    inputValues = { "null-probability": "0.20", "alternative-probability": "0.40" };
  }
  Object.assign(inputValues, { alpha: "0.05", "target-power": "0.80", "sample-maximum": "120" });
  for (const [id, value] of Object.entries(inputValues)) field(id).value = value;
  form.elements.direction.value = "greater";
  runDesign();
}

function percent(value, roundedToEndpoint) {
  if (roundedToEndpoint) return value === 1 ? "≈100%" : "≈0%";
  const label = percentFormat.format(value);
  if (value > 0 && label === "0%") return "<0.01%";
  if (value < 1 && label === "100%") return ">99.99%";
  return label;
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
    "aria-labelledby": "chart-title chart-description"
  });
  svg.append(
    chartElement("title", { id: "chart-title" }, "Exact power by sample size"),
    chartElement("desc", { id: "chart-description" }, firstMeeting
      ? "The curve first reaches the " + targetLabel + " target at sample size " + firstMeeting.sampleSize + ". Values are listed in the audit table."
      : "No sample reaches the " + targetLabel + " target through sample size " + max + ". Values are listed in the audit table.")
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
  if (firstMeeting) {
    const markerX = x(firstMeeting.sampleSize);
    const markerY = y(firstMeeting.power);
    drawLine(markerX, markerY, markerX, bottom, "chart-marker-guide");
    svg.append(chartElement("circle", { cx: markerX, cy: markerY, r: 5, class: "chart-marker" }));
  } else if (max === 1) {
    svg.append(chartElement("circle", { cx: points[0][0], cy: points[0][1], r: 4, class: "chart-marker" }));
  }
  chart.replaceChildren(svg);
}

function renderAudit() {
  const { rows, firstMeeting, settings } = currentDesign;
  const tableRows = document.createDocumentFragment();
  for (const row of rows) {
    const tr = document.createElement("tr");
    tr.id = "audit-row-" + row.sampleSize;
    if (row === firstMeeting) {
      tr.className = "first-meeting";
      tr.tabIndex = -1;
    }
    const th = document.createElement("th");
    th.scope = "row";
    th.textContent = row.sampleSize;
    tr.append(th);
    const cells = [
      rejectionEvent(row.criticalCount, settings.direction),
      percent(row.achievedAlpha, row.achievedAlphaRoundedToEndpoint),
      percent(row.power, row.powerRoundedToEndpoint),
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
  field("audit-table-frame").hidden = false;
  field("audit-table-frame").scrollTop = 0;
  field("probability-note").hidden = false;
  field("audit-caption").textContent = rows.length + (rows.length === 1 ? " candidate checked." : " candidates checked.")
    + (firstMeeting ? " The first meeting the target is highlighted." : " No candidate met the target.");
}

function renderResults() {
  const { bestPower, firstMeeting, settings } = currentDesign;
  const selected = firstMeeting ?? bestPower;
  const targetLabel = requestedPercentFormat.format(Number(settings.targetPower));
  const rejection = rejectionEvent(selected.criticalCount, settings.direction);
  const powerLabel = percent(selected.power, selected.powerRoundedToEndpoint);
  const inspectionExample = settings.model === "hypergeometric" && settings.direction === "greater"
    && settings.populationSize === 120 && Number(settings.nullValue) === 12
    && Number(settings.alternativeValue) === 24;
  field("result-model").textContent = settings.model === "hypergeometric" ? "Finite population" : "Binomial";
  field("minimum-sample-size").textContent = firstMeeting?.sampleSize ?? "None";
  field("sample-caption").textContent = firstMeeting ? "First to reach " + targetLabel : "Through n = " + settings.maxSampleSize;
  field("power-label").textContent = firstMeeting ? "Power" : "Highest power";
  field("achieved-power").textContent = powerLabel;
  field("power-caption").textContent = firstMeeting ? "Target " + targetLabel : "n = " + selected.sampleSize + " · target " + targetLabel;
  field("attained-alpha").textContent = percent(selected.achievedAlpha, selected.achievedAlphaRoundedToEndpoint);
  field("alpha-caption").textContent = "Nominal " + requestedPercentFormat.format(Number(settings.alpha));
  field("reject-rule").textContent = selected.criticalCount === null
    ? "At n = " + selected.sampleSize + ", no outcome can reject H₀ at the specified α."
    : "At n = " + selected.sampleSize + ", reject H₀ when " + rejection
      + (inspectionExample ? ", where X counts defective items in the sample." : ", where X is the observed success count.");
  field("inspection-context").hidden = !inspectionExample;
  field("result-status").textContent = firstMeeting
    ? "Minimum sample size " + firstMeeting.sampleSize + ", with power " + powerLabel + "."
    : "No sample size through " + settings.maxSampleSize + " reaches the " + targetLabel
      + " target. Highest power occurs at sample size " + selected.sampleSize + ".";
  field("result-content").hidden = false;
  field("result-placeholder").hidden = true;
  field("stale-note").hidden = true;
  downloadButton.disabled = false;
  auditJump.hidden = !firstMeeting;
  field("design-data").textContent = JSON.stringify(currentDesign);
  renderChart();
  renderAudit();
}

function runDesign() {
  clearError();
  const model = form.elements.model.value;
  const inputs = designFields(model);
  const settings = {
    model,
    direction: form.elements.direction.value,
    ...Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.value.trim()])),
  };
  let result;
  try {
    result = analyzeDesign(settings);
  } catch (error) {
    if (!error.field) throw error;
    errorMessage.textContent = error.message;
    errorMessage.hidden = false;
    const input = inputs[error.field];
    if (input) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-errormessage", "form-error");
      input.focus();
    }
    if (!currentDesign) field("result-placeholder").textContent = "Check the design settings and try again.";
    return;
  }
  settings.maxSampleSize = Number(settings.maxSampleSize);
  settings.populationSize = model === "hypergeometric" ? Number(settings.populationSize) : null;
  currentDesign = { settings, ...result };
  renderResults();
}

function downloadCsv() {
  const { rows, settings, firstMeeting } = currentDesign;
  const headers = [
    "model", "direction", "population_size", "null_value", "alternative_value", "nominal_alpha",
    "target_power", "max_sample_size", "sample_size", "critical_count",
    "comparison", "attained_alpha", "power", "meets_target", "first_meeting",
    "attained_alpha_rounded_endpoint", "power_rounded_endpoint"
  ];
  const data = rows.map((row) => [
    settings.model, settings.direction, settings.populationSize || "", settings.nullValue,
    settings.alternativeValue, settings.alpha, settings.targetPower, settings.maxSampleSize,
    row.sampleSize, row.criticalCount ?? "", row.criticalCount === null ? "" : (settings.direction === "greater" ? ">=" : "<="),
    row.achievedAlpha, row.power, row.meetsTarget, row.sampleSize === firstMeeting?.sampleSize,
    Boolean(row.achievedAlphaRoundedToEndpoint), Boolean(row.powerRoundedToEndpoint)
  ]);
  const csv = [headers, ...data].map((row) => row.join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "countpower-design.csv";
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
  if (event.target.name === "model") updateModelFields();
  markStale();
});
field("use-example").addEventListener("click", loadExample);
downloadButton.addEventListener("click", downloadCsv);
auditJump.addEventListener("click", () => {
  const row = field("audit-row-" + currentDesign.firstMeeting.sampleSize);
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
runDesign();
