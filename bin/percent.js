export function percentToFraction(text, error) {
  const match = /^(?:(\d+)(?:\.(\d*))?|\.(\d+))\s*%?$/.exec(text);
  if (!match) {
    throw error("Enter a decimal percentage from 0 to 100. Use a decimal point, for example 0.65 or 6.5%.");
  }

  // Shift the decimal point as text to preserve exact probability inputs.
  const whole = (match[1] ?? "").replace(/^0+/, "").padStart(2, "0");
  const integer = whole.slice(0, -2) || "0";
  const fraction = (whole.slice(-2) + (match[2] ?? match[3] ?? "")).replace(/0+$/, "");
  if (integer !== "0" && (integer !== "1" || fraction !== "")) {
    throw error("Enter a decimal percentage from 0 to 100.");
  }
  if (fraction.length > 12) {
    throw error("Enter a percentage with at most 10 decimal places, excluding trailing zeros.");
  }
  return fraction ? `${integer}.${fraction}` : integer;
}
