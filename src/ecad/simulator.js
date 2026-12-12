// Real-time simulation: the virtual Arduino runs the behaviour tasks, and after every small
// time step the circuit solver works out the actual voltages and currents on the breadboard.
// LED brightness, buzzer sound and button/knob inputs all come from that solve.

import { VirtualArduino } from "./program.js";
import { solveCircuit } from "./solver.js";

const SUBSTEP = 5; // ms
const HISTORY_MS = 4000;

export class Simulator {
  constructor() {
    this.running = false;
    this.speed = 1;
    this.buttons = {};
    this.pots = {};
    this.burnt = {};
    this.overTime = {};
    this.time = 0;
    this.history = new Map();
    this.design = null;
  }

  load(design, layout, { keepTime = false } = {}) {
    this.design = design;
    this.layout = layout;
    this.vm = new VirtualArduino(design);
    if (!keepTime) this.time = 0;
    this.burnt = {};
    this.overTime = {};
    this.history = new Map();
    for (const p of design.parts) if (p.type === "potentiometer" && this.pots[p.id] == null) this.pots[p.id] = 0.5;
    this.blockByPart = new Map();
    for (const b of design.blocks) for (const k of ["led", "part", "resistor"]) if (b[k]) this.blockByPart.set(b[k], b);
    this.snap = this.solve();
    this.sample(true);
  }

  partBlock(id) { return this.blockByPart?.get(id); }

  solve() {
    if (!this.layout) return null;
    return solveCircuit(this.layout, this.vm.drive(), { buttons: this.buttonInputs(), pots: this.pots });
  }

  buttonInputs() { return { ...this.buttons }; }

  setButton(id, down) { this.buttons[id] = down; if (!this.running) { this.snap = this.solve(); } }
  setPot(id, v) { this.pots[id] = v; if (!this.running) this.snap = this.solve(); }

  inputs() {
    const snap = this.snap;
    return {
      digital: (pin) => (snap ? (snap.pinVoltage(pin) > 2.5 ? 1 : 0) : 1),
      analog: (pin) => (snap ? Math.max(0, Math.min(1023, Math.round((snap.pinVoltage(pin) / 5) * 1023))) : 0),
    };
  }

  advance(realMs) {
    if (!this.running || !this.vm) return;
    let remaining = Math.min(200, realMs) * this.speed;
    while (remaining > 0) {
      const dt = Math.min(SUBSTEP, remaining);
      remaining -= dt;
      this.vm.step(dt, this.inputs());
      this.time += dt;
      this.snap = this.solve();
      for (const [id, s] of Object.entries(this.snap?.leds || {})) {
        if (s.current > 0.045) this.overTime[id] = (this.overTime[id] || 0) + dt; else this.overTime[id] = Math.max(0, (this.overTime[id] || 0) - dt * 0.2);
        if (this.overTime[id] > 1500) this.burnt[id] = true;
      }
      this.sample();
    }
  }

  sample(force = false) {
    if (!this.vm) return;
    if (!force && this.lastSample != null && this.time - this.lastSample < 10) return;
    this.lastSample = this.time;
    for (const [pin, p] of Object.entries(this.vm.pins)) {
      let level = p.mode === "OUTPUT" ? (p.pwm != null ? p.pwm / 255 : p.level) : this.inputs()[pin.startsWith("A") ? "analog" : "digital"](pin);
      if (pin.startsWith("A") && p.mode !== "OUTPUT") level = level / 1023;
      if (!this.history.has(pin)) this.history.set(pin, []);
      const h = this.history.get(pin);
      h.push([this.time, level, Boolean(p.tone)]);
      while (h.length && h[0][0] < this.time - HISTORY_MS) h.shift();
    }
  }

  // Brightness 0..1 for each LED (15 mA ≈ full), scaled by PWM duty.
  visuals() {
    const leds = {};
    const buzzers = {};
    if (this.snap && this.vm) {
      for (const [id, s] of Object.entries(this.snap.leds)) {
        const b = this.partBlock(id);
        const pin = b?.pin && this.vm.pins[b.pin];
        const duty = pin && pin.pwm != null ? pin.pwm / 255 : 1;
        leds[id] = this.burnt[id] ? 0 : Math.min(1.4, (s.current / 0.015) * duty);
      }
      for (const [id] of Object.entries(this.snap.buzzers)) {
        const b = this.partBlock(id);
        const pin = b?.pin && this.vm.pins[b.pin];
        buzzers[id] = pin && pin.tone ? pin.tone : 0;
      }
    }
    return {
      leds, buzzers, buttons: { ...this.buttons }, pots: { ...this.pots }, burnt: { ...this.burnt },
      power: Boolean(this.design?.parts.some((p) => p.type === "arduino")),
      d13: Boolean(this.vm?.pins?.D13?.level),
    };
  }

  report() {
    if (!this.snap || !this.design) return null;
    const parts = new Map(this.design.parts.map((p) => [p.id, p]));
    const leds = Object.entries(this.snap.leds).map(([id, s]) => ({ id, name: parts.get(id)?.name, color: parts.get(id)?.attrs.color, current: s.current, vd: s.vd, on: s.on && !this.burnt[id], burnt: Boolean(this.burnt[id]) }));
    const pins = Object.entries(this.vm?.pins || {}).map(([pin, p]) => ({ pin, mode: p.mode, level: p.level, pwm: p.pwm, tone: p.tone, volts: this.snap.pinVoltage(pin), current: this.snap.pinCurrents?.[pin] ?? 0 }));
    pins.sort((a, b) => a.pin.localeCompare(b.pin, undefined, { numeric: true }));
    return { time: this.time, leds, pins, faults: [...this.snap.faults, ...Object.keys(this.burnt).map((id) => ({ code: "BURNT", text: `${parts.get(id)?.name} burned out from too much current — add a resistor!` }))] };
  }
}
