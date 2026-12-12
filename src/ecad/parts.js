// ECAD part library: names people use for each part, default attributes, and electrical
// models. Physical geometry (leg spacing, hole positions) lives in layout.js / geometry.js.

export const ECAD_PARTS = {
  arduino: {
    label: "Arduino Uno", prefix: "U", singleton: true,
    names: ["arduino", "arduino uno", "uno", "arduino board", "microcontroller", "micro controller", "mcu", "controller", "board", "arduino nano", "arduino mega", "nano", "mega"],
  },
  breadboard: {
    label: "Breadboard", prefix: "BB", singleton: true,
    names: ["breadboard", "bread board", "protoboard", "proto board", "solderless board"],
  },
  led: {
    label: "LED", prefix: "LED",
    names: ["led", "l e d", "light emitting diode", "light", "bulb", "diode", "indicator", "lamp"],
    defaults: { color: "red" },
  },
  resistor: {
    label: "Resistor", prefix: "R",
    names: ["resistor", "resister", "resistance", "res"],
    defaults: { value: 220 },
  },
  button: {
    label: "Push button", prefix: "SW",
    names: ["button", "push button", "pushbutton", "push-button", "switch", "tactile switch", "tact switch", "key"],
  },
  buzzer: {
    label: "Piezo buzzer", prefix: "BZ",
    names: ["buzzer", "piezo", "piezo buzzer", "beeper", "speaker", "alarm"],
  },
  potentiometer: {
    label: "Potentiometer", prefix: "POT",
    names: ["potentiometer", "pot", "knob", "trimmer", "trimpot", "dial", "variable resistor", "rotary knob"],
    defaults: { value: 10000 },
  },
};

// LED colours with typical forward voltage and the glow colour used in the viewport.
export const LED_COLORS = {
  red: { vf: 2.0, hex: "#ff2a1a", body: "#ff5a4a" },
  green: { vf: 2.2, hex: "#22ff55", body: "#4ade80" },
  yellow: { vf: 2.1, hex: "#ffd21a", body: "#facc15" },
  orange: { vf: 2.05, hex: "#ff8a1a", body: "#fb923c" },
  blue: { vf: 3.0, hex: "#2a7bff", body: "#60a5fa" },
  white: { vf: 3.0, hex: "#f4f7ff", body: "#f8fafc" },
  purple: { vf: 3.1, hex: "#b44bff", body: "#c084fc" },
  pink: { vf: 3.0, hex: "#ff4fb0", body: "#f9a8d4" },
};

// Uno pins in physical order along each header, left to right when viewed from above with
// the USB jack on the left. x positions are mm from the board's left edge (USB side).
export const UNO_HEADERS = {
  digital: [
    { pin: "SCL", x: 21.3 }, { pin: "SDA", x: 23.84 }, { pin: "AREF", x: 26.38 }, { pin: "GND", x: 28.92 },
    { pin: "D13", x: 31.46 }, { pin: "D12", x: 34.0 }, { pin: "D11", x: 36.54 }, { pin: "D10", x: 39.08 },
    { pin: "D9", x: 41.62 }, { pin: "D8", x: 44.16 },
    { pin: "D7", x: 48.22 }, { pin: "D6", x: 50.76 }, { pin: "D5", x: 53.3 }, { pin: "D4", x: 55.84 },
    { pin: "D3", x: 58.38 }, { pin: "D2", x: 60.92 }, { pin: "D1", x: 63.46 }, { pin: "D0", x: 66.0 },
  ],
  power: [
    { pin: "NC", x: 27.94 }, { pin: "IOREF", x: 30.48 }, { pin: "RESET", x: 33.02 }, { pin: "3V3", x: 35.56 },
    { pin: "5V", x: 38.1 }, { pin: "GND2", x: 40.64 }, { pin: "GND3", x: 43.18 }, { pin: "VIN", x: 45.72 },
  ],
  analog: [
    { pin: "A0", x: 50.8 }, { pin: "A1", x: 53.34 }, { pin: "A2", x: 55.88 }, { pin: "A3", x: 58.42 },
    { pin: "A4", x: 60.96 }, { pin: "A5", x: 63.5 },
  ],
};

export const PWM_PINS = ["D3", "D5", "D6", "D9", "D10", "D11"];
export const DIGITAL_PINS = ["D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13"];
export const ANALOG_PINS = ["A0", "A1", "A2", "A3", "A4", "A5"];

// Canonical pin name from what a person typed: "13", "pin 13", "d13", "a0", "5v", "ground".
export function canonicalPin(raw) {
  if (raw == null) return null;
  const t = String(raw).toLowerCase().replace(/\s+/g, "").replace(/^pin/, "").replace(/^digital/, "d").replace(/^analog/, "a");
  if (/^d?\d{1,2}$/.test(t)) {
    const n = Number(t.replace("d", ""));
    return n >= 0 && n <= 13 ? `D${n}` : null;
  }
  if (/^a[0-5]$/.test(t)) return t.toUpperCase();
  if (["5v", "5volt", "5volts", "vcc", "power", "positive", "+"].includes(t)) return "5V";
  if (["3v3", "3.3v", "3.3volt", "3.3volts"].includes(t)) return "3V3";
  if (["gnd", "ground", "negative", "-", "0v"].includes(t)) return "GND";
  return null;
}

export function pinNumber(pin) {
  if (/^D\d+$/.test(pin)) return Number(pin.slice(1));
  return pin;
}

// Code-level identifier for a pin: 13 or A0.
export function pinCode(pin) {
  return /^D\d+$/.test(pin) ? String(Number(pin.slice(1))) : pin;
}

// Standard resistor colour code bands (4-band, 5% gold tolerance).
const BAND_COLORS = ["#111111", "#7a4a1c", "#d62828", "#f77f00", "#f6d42a", "#2a9d3a", "#2563eb", "#7c3aed", "#8d99ae", "#f8f9fa"];
export function resistorBands(ohms) {
  const value = Math.max(1, Math.round(ohms));
  const digits = String(value);
  let first = Number(digits[0]);
  let second = digits.length > 1 ? Number(digits[1]) : 0;
  let multiplier = Math.max(0, digits.length - 2);
  if (digits.length === 1) { second = first; first = 0; multiplier = 0; }
  return [BAND_COLORS[first], BAND_COLORS[second], BAND_COLORS[Math.min(9, multiplier)], "#cfa13a"];
}

export function formatOhms(ohms) {
  if (ohms >= 1e6) return `${trim(ohms / 1e6)} MΩ`;
  if (ohms >= 1e3) return `${trim(ohms / 1e3)} kΩ`;
  return `${trim(ohms)} Ω`;
}
function trim(n) { return Number(n.toFixed(2)).toString(); }
