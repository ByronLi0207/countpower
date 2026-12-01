const svgNamespace = "http://www.w3.org/2000/svg";

function chartElement(name, attributes, label) {
  const element = document.createElementNS(svgNamespace, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  if (label !== undefined) element.textContent = label;
  return element;
}

export function renderPowerChart(chart, { title, rows, firstMeeting, selected, verdict, target, targetLabel, max }) {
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
    chartElement("title", { id: "chart-title" }, title),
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
    drawText(left - 6, position + 3.5, tick * 100 + "%", "end");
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
