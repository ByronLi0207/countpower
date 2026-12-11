import { ENGINE_VERSION } from "./power.js";

const SCHEMA_VERSION = 1;
const designHeaders = [
  "model", "direction", "population_size", "null_value", "alternative_value", "nominal_alpha",
  "target_power", "max_sample_size", "sample_size", "critical_count",
  "comparison", "attained_alpha", "power", "meets_target",
];
const fullTableHeaders = [
  "first_meeting",
  "attained_alpha_rounded_endpoint", "power_rounded_endpoint", "selected_design",
  "engine_version", "csv_schema_version",
];

function serializeCsv(settings, { rows, firstMeeting, bestPower }, selectedOnly, selectedRow) {
  const selected = selectedRow ?? firstMeeting ?? bestPower;
  const candidates = selectedOnly ? [selected] : rows;
  const rejectionComparison = settings.direction === "greater" ? ">=" : "<=";
  const finiteLot = settings.model === "hypergeometric";
  const exportedSettings = [
    settings.model, settings.direction, finiteLot ? Number(settings.populationSize) : "",
    finiteLot ? Number(settings.nullValue) : settings.nullValue,
    finiteLot ? Number(settings.alternativeValue) : settings.alternativeValue,
    settings.alpha, settings.targetPower, Number(settings.maxSampleSize),
  ].map((value) => typeof value === "string" ? value.trim() : value);
  const data = candidates.map((row) => {
    if (typeof row.achievedAlphaBelowNominal !== "boolean") {
      throw new TypeError("CSV export requires the exact attained-alpha comparison.");
    }
    const fields = [
      ...exportedSettings,
      row.sampleSize, row.criticalCount ?? "", row.criticalCount === null ? "" : rejectionComparison,
      row.achievedAlpha, row.power, row.meetsTarget,
    ];
    if (!selectedOnly) {
      fields.push(
        row.sampleSize === firstMeeting?.sampleSize,
        Boolean(row.achievedAlphaRoundedToEndpoint), Boolean(row.powerRoundedToEndpoint),
        row.sampleSize === selected.sampleSize, ENGINE_VERSION, SCHEMA_VERSION,
      );
    }
    fields.push(row.achievedAlphaBelowNominal ? "below" : "equal");
    return fields;
  });
  const headers = [...designHeaders, ...(selectedOnly ? [] : fullTableHeaders), "attained_alpha_comparison"];
  return [headers, ...data].map((row) => row.join(",")).join("\r\n") + "\r\n";
}

export function serializeDesignCsv(settings, design) {
  return serializeCsv(settings, design, false);
}

export function serializeSelectedDesignCsv(settings, design, selectedRow) {
  return serializeCsv(settings, design, true, selectedRow);
}
