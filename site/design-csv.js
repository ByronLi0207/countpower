import { ENGINE_VERSION } from "./power.js";

const SCHEMA_VERSION = 1;
const headers = [
  "model", "direction", "population_size", "null_value", "alternative_value", "nominal_alpha",
  "target_power", "max_sample_size", "sample_size", "critical_count",
  "comparison", "attained_alpha", "power", "meets_target", "first_meeting",
  "attained_alpha_rounded_endpoint", "power_rounded_endpoint", "selected_design",
  "engine_version", "csv_schema_version", "attained_alpha_comparison",
];

export function serializeDesignCsv(settings, { rows, firstMeeting, bestPower }) {
  const selected = firstMeeting ?? bestPower;
  const rejectionComparison = settings.direction === "greater" ? ">=" : "<=";
  const data = rows.map((row) => {
    if (typeof row.achievedAlphaBelowNominal !== "boolean") {
      throw new TypeError("CSV export requires the exact attained-alpha comparison.");
    }
    return [
      settings.model, settings.direction, settings.populationSize ?? "", settings.nullValue,
      settings.alternativeValue, settings.alpha, settings.targetPower, settings.maxSampleSize,
      row.sampleSize, row.criticalCount ?? "", row.criticalCount === null ? "" : rejectionComparison,
      row.achievedAlpha, row.power, row.meetsTarget, row.sampleSize === firstMeeting?.sampleSize,
      Boolean(row.achievedAlphaRoundedToEndpoint), Boolean(row.powerRoundedToEndpoint),
      row.sampleSize === selected.sampleSize, ENGINE_VERSION, SCHEMA_VERSION,
      row.achievedAlphaBelowNominal ? "below" : "equal",
    ];
  });
  return [headers, ...data].map((row) => row.join(",")).join("\r\n") + "\r\n";
}
