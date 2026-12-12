// Circuit component electrical property parsing and defaults.

export const DEFAULT_RESISTANCE = 220; // 220 Ohm standard current-limiting resistor

export const LED_FORWARD_VOLTAGES = {
  red: 2.0,
  orange: 2.0,
  yellow: 2.1,
  green: 2.2,
  blue: 3.0,
  white: 3.0,
  purple: 3.1,
  default: 2.0
};

export const LED_MAX_CURRENT = 0.02; // 20 mA

/**
 * Parse an electrical value string into numerical resistance in Ohms.
 * Supports: "220 ohm", "220-ohm", "220Ω", "1k", "10k ohm", "4.7k", "4k7", "1M", etc.
 * @param {string} text
 * @returns {{ resistance: number, formatted: string } | null}
 */
export function parseResistance(text) {
  if (!text || typeof text !== "string") return null;
  const t = text.trim().toLowerCase();

  // Pattern: 4k7, 2r2, 1m5
  const metricInterspersed = t.match(/\b(\d+)([kmr])(\d+)?\b/i);
  if (metricInterspersed && metricInterspersed[2].toLowerCase() !== "m" || (metricInterspersed && metricInterspersed[3])) {
    const whole = Number(metricInterspersed[1]);
    const frac = metricInterspersed[3] ? Number(metricInterspersed[3]) / Math.pow(10, metricInterspersed[3].length) : 0;
    const multiplier = metricInterspersed[2].toLowerCase() === "k" ? 1e3 : metricInterspersed[2].toLowerCase() === "m" ? 1e6 : 1;
    const value = (whole + frac) * multiplier;
    if (Number.isFinite(value) && value > 0) {
      return { resistance: value, formatted: formatResistance(value) };
    }
  }

  // Standard pattern: "220 ohm", "220-ohm", "10k", "10 k", "4.7 kohm", "100Ω"
  const m = t.match(/(\d+(?:\.\d+)?)\s*([kkmg]?)(?:-| )?(?:ohms?|ohm|Ω|r)?\b/i);
  if (m) {
    const num = Number(m[1]);
    if (!Number.isFinite(num) || num <= 0) return null;
    const unit = (m[2] || "").toLowerCase();
    const multiplier = unit === "k" ? 1e3 : unit === "m" ? 1e6 : unit === "g" ? 1e9 : 1;
    const value = num * multiplier;
    return { resistance: value, formatted: formatResistance(value) };
  }

  return null;
}

/**
 * Format numerical resistance for display.
 * @param {number} ohms
 * @returns {string}
 */
export function formatResistance(ohms) {
  if (ohms >= 1e6) {
    const m = ohms / 1e6;
    return `${Number(m.toFixed(2))} MΩ`;
  }
  if (ohms >= 1e3) {
    const k = ohms / 1e3;
    return `${Number(k.toFixed(2))} kΩ`;
  }
  return `${Number(ohms.toFixed(1))} Ω`;
}

/**
 * Get forward voltage for an LED by color name.
 * @param {string} colorName
 * @returns {number}
 */
export function getLedForwardVoltage(colorName) {
  if (!colorName) return LED_FORWARD_VOLTAGES.default;
  const c = colorName.toLowerCase();
  for (const [name, vf] of Object.entries(LED_FORWARD_VOLTAGES)) {
    if (c.includes(name)) return vf;
  }
  return LED_FORWARD_VOLTAGES.default;
}

/**
 * Attach or update electrical properties on a scene component.
 * @param {object} obj Scene object
 * @param {string} [valueStr] Optional explicit value string (e.g. from NLP slot or input)
 * @returns {object} Object with updated electrical fields
 */
export function initializeElectricalProperties(obj, valueStr) {
  const result = { ...obj };
  if (obj.type === "resistor") {
    const parsed = parseResistance(valueStr || obj.value || `${DEFAULT_RESISTANCE} ohm`);
    const resistance = parsed ? parsed.resistance : DEFAULT_RESISTANCE;
    result.resistance = resistance;
    result.value = parsed ? parsed.formatted : `${DEFAULT_RESISTANCE} Ω`;
  } else if (obj.type === "led") {
    const color = obj.colorName || (obj.color === "#22c55e" ? "green" : obj.color === "#3b82f6" ? "blue" : "red");
    result.forwardVoltage = getLedForwardVoltage(color);
    result.maxCurrent = LED_MAX_CURRENT;
    result.value = `${result.forwardVoltage.toFixed(1)}V ${color.toUpperCase()} LED`;
  }
  return result;
}

