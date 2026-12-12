// DC circuit solver (modified nodal analysis with Norton sources).
//
// Arduino output pins are 5 V / 0 V sources with ~25 Ω output resistance, INPUT_PULLUP pins
// have a 35 kΩ pull-up, LEDs are piecewise-linear diodes (Vf + series resistance) solved
// iteratively until every diode's on/off state is self-consistent.

import { LED_COLORS } from "./parts.js";

const G_MIN = 1e-12;
const R_PIN = 25;
const R_PULLUP = 35000;
const R_LED = 12;
const R_BUZZER = 400;

function solveLinear(A, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    if (Math.abs(A[p][c]) < 1e-18) continue;
    if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; [b[p], b[c]] = [b[c], b[p]]; }
    for (let r = c + 1; r < n; r++) {
      const f = A[r][c] / A[c][c];
      if (!f) continue;
      for (let k = c; k < n; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  const x = new Array(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = b[r];
    for (let k = r + 1; k < n; k++) s -= A[r][k] * x[k];
    x[r] = Math.abs(A[r][r]) < 1e-18 ? 0 : s / A[r][r];
  }
  return x;
}

/**
 * @param layout  from buildLayout()
 * @param drive   { [pin]: { mode: "OUTPUT"|"INPUT"|"INPUT_PULLUP", level: 0|1 } }
 * @param inputs  { buttons: {partId: bool}, pots: {partId: 0..1} }
 * @returns { voltages, leds:{id:{current, on, vf}}, buzzers:{id:{current}}, pinVoltage(pin), sourceCurrent, faults[] }
 */
export function solveCircuit(layout, drive = {}, inputs = {}) {
  const gnd = layout.pinNet("GND");
  const nodes = new Set();
  for (const e of layout.elements) for (const k of ["a", "b", "k", "w"]) if (e[k]) nodes.add(e[k]);
  const pinNets = {};
  for (const pin of Object.keys(drive)) { pinNets[pin] = layout.pinNet(pin); nodes.add(pinNets[pin]); }
  const supply = { "5V": layout.pinNet("5V"), "3V3": layout.pinNet("3V3") };
  nodes.add(supply["5V"]); nodes.add(supply["3V3"]);
  nodes.delete(gnd);
  const list = [...nodes];
  const index = new Map(list.map((n, i) => [n, i]));
  const n = list.length;

  const ledState = new Map(layout.elements.filter((e) => e.type === "led").map((e) => [e.id, true]));
  let result = null;
  for (let iter = 0; iter < 25; iter++) {
    const G = Array.from({ length: n }, () => new Array(n).fill(0));
    const I = new Array(n).fill(0);
    const idx = (node) => (node === gnd || node == null ? -1 : index.get(node));
    const stampG = (a, b, g) => {
      const ia = idx(a), ib = idx(b);
      if (ia >= 0) G[ia][ia] += g;
      if (ib >= 0) G[ib][ib] += g;
      if (ia >= 0 && ib >= 0) { G[ia][ib] -= g; G[ib][ia] -= g; }
    };
    const stampSource = (node, volts, r) => { // Norton: volts behind r, to ground
      const i = idx(node);
      if (i < 0) return;
      G[i][i] += 1 / r;
      I[i] += volts / r;
    };
    for (let i = 0; i < n; i++) G[i][i] += G_MIN;
    stampSource(supply["5V"], 5, 0.05);
    stampSource(supply["3V3"], 3.3, 0.1);
    for (const [pin, d] of Object.entries(drive)) {
      const node = pinNets[pin];
      if (d.mode === "OUTPUT") stampSource(node, d.level ? 5 : 0, R_PIN);
      else if (d.mode === "INPUT_PULLUP") stampSource(node, 5, R_PULLUP);
    }
    for (const e of layout.elements) {
      if (e.type === "resistor") stampG(e.a, e.b, 1 / Math.max(0.1, e.ohms));
      else if (e.type === "button") stampG(e.a, e.b, inputs.buttons?.[e.id] ? 1e3 : 1e-9);
      else if (e.type === "pot") {
        const pos = Math.min(1, Math.max(0, inputs.pots?.[e.id] ?? 0.5));
        // position 1 = wiper at the 5 V end (fully up)
        stampG(e.a, e.w, 1 / Math.max(1, (1 - pos) * e.ohms));
        stampG(e.w, e.b, 1 / Math.max(1, pos * e.ohms));
      } else if (e.type === "buzzer") stampG(e.a, e.b, 1 / R_BUZZER);
      else if (e.type === "led") {
        const [an, ka] = e.reversed ? [e.k, e.a] : [e.a, e.k];
        const vf = LED_COLORS[e.color]?.vf ?? 2.0;
        if (ledState.get(e.id)) {
          const g = 1 / R_LED;
          stampG(an, ka, g);
          const ia = idx(an), ik = idx(ka);
          if (ia >= 0) I[ia] += g * vf;
          if (ik >= 0) I[ik] -= g * vf;
        } else stampG(an, ka, 1e-9);
      }
    }
    const x = solveLinear(G, I);
    const V = (node) => (node === gnd || node == null ? 0 : x[index.get(node)] ?? 0);
    let changed = false;
    const leds = {};
    for (const e of layout.elements.filter((el) => el.type === "led")) {
      const [an, ka] = e.reversed ? [e.k, e.a] : [e.a, e.k];
      const vf = LED_COLORS[e.color]?.vf ?? 2.0;
      const vd = V(an) - V(ka);
      const on = ledState.get(e.id);
      const current = on ? (vd - vf) / R_LED : 0;
      if (on && current < 0) { ledState.set(e.id, false); changed = true; }
      else if (!on && vd > vf + 1e-6) { ledState.set(e.id, true); changed = true; }
      leds[e.id] = { current: Math.max(0, current), on: on && current > 0, vd, vf };
    }
    result = { V, leds };
    if (!changed) break;
  }

  const { V, leds } = result;
  const buzzers = {};
  for (const e of layout.elements.filter((el) => el.type === "buzzer")) buzzers[e.id] = { current: Math.abs(V(e.a) - V(e.b)) / R_BUZZER, volts: V(e.a) - V(e.b) };
  const faults = [];
  const supplyCurrent = (5 - V(supply["5V"])) / 0.05;
  if (supplyCurrent > 0.5) faults.push({ code: "SHORT", text: `Short circuit: 5V is drawing ${(supplyCurrent).toFixed(1)} A` });
  const pinCurrents = {};
  for (const [pin, d] of Object.entries(drive)) {
    if (d.mode !== "OUTPUT") continue;
    const i = ((d.level ? 5 : 0) - V(pinNets[pin])) / R_PIN;
    pinCurrents[pin] = i;
    if (Math.abs(i) > 0.04) faults.push({ code: "PIN_OVERLOAD", pin, text: `Pin ${pin} is sourcing ${(Math.abs(i) * 1000).toFixed(0)} mA (limit 40 mA)` });
  }
  for (const [id, s] of Object.entries(leds)) if (s.current > 0.03) faults.push({ code: "LED_OVERCURRENT", part: id, text: `LED current ${(s.current * 1000).toFixed(0)} mA exceeds the 20 mA rating` });
  const voltages = {};
  for (const node of list) voltages[node] = V(node);
  return {
    voltages, leds, buzzers, faults, pinCurrents, supplyCurrent,
    pinVoltage: (pin) => V(layout.pinNet(pin)),
  };
}
