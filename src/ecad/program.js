// Behaviour tasks -> (1) a real Arduino sketch and (2) a virtual Arduino that runs the same
// logic in the browser. Both use non-blocking millis() scheduling so any number of behaviours
// (blinking, fading, buttons, knobs, buzzers) run side by side.
//
// Task kinds:
//   pattern       { outputs:[blockId], steps:[{levels:[0|1...], ms}], speedPot? }
//   steady        { outputs:[blockId], level:1 }
//   fade          { outputs:[blockId], periodMs, alternate }
//   potBrightness { pot:blockId, outputs:[blockId] }
//   beep          { output:blockId, freq, onMs, offMs }   (onMs 0 = continuous tone)
//   button        { button:blockId, mode:"toggle"|"hold", controls:[taskId] }

import { pinCode, formatOhms, LED_COLORS } from "./parts.js";

export function blockInfo(design) {
  const parts = new Map(design.parts.map((p) => [p.id, p]));
  const info = new Map();
  for (const b of design.blocks) {
    const main = parts.get(b.led || b.part || b.resistor);
    const res = b.resistor ? parts.get(b.resistor) : null;
    const name = main ? main.name : b.id;
    info.set(b.id, { block: b, pin: b.pin, name, main, resistor: res, macro: `${name.replace(/[^A-Za-z0-9]/g, "").toUpperCase()}_PIN` });
  }
  return info;
}

function isConnected(info, id) { const i = info.get(id); return Boolean(i && i.pin && i.pin !== "5V"); }

export function describeTask(task, info) {
  const names = (ids) => ids.map((id) => info.get(id)?.name).filter(Boolean).join(", ");
  switch (task.kind) {
    case "pattern": return `${names(task.outputs)}: ${task.label || "pattern"}${task.cycles ? ` (${task.cycles} times, then off)` : ""}${task.speedPot ? " (speed from " + info.get(task.speedPot)?.name + ")" : ""}`;
    case "steady": return `${names(task.outputs)}: ${task.level ? "on" : "off"}`;
    case "glow": return `${names(task.outputs)}: soft glow at ${Math.round((task.duty / 255) * 100)}% brightness`;
    case "fade": return `${names(task.outputs)}: ${task.alternate ? "cross-fade" : "breathing fade"} (${task.periodMs} ms)`;
    case "potBrightness": return `${info.get(task.pot)?.name} sets brightness of ${names(task.outputs)}`;
    case "beep": return `${info.get(task.output)?.name}: ${task.onMs ? `beep ${task.freq} Hz` : `tone ${task.freq} Hz`}`;
    case "button": return `${info.get(task.button)?.name} ${task.mode === "toggle" ? "toggles" : "enables while held"}: ${task.controls.length} behaviour(s)`;
    default: return task.kind;
  }
}

// ---------------------------------------------------------------------------------------
// Code generation

export function generateSketch(design) {
  const info = blockInfo(design);
  const tasks = design.tasks || [];
  const lines = [];
  const L = (s = "") => lines.push(s);
  const gated = new Map(); // taskId -> button task
  for (const t of tasks) if (t.kind === "button") for (const c of t.controls) gated.set(c, t);

  // Header comment
  L("/*");
  L(" * CADVoice — generated Arduino sketch");
  L(" * Board: Arduino Uno (ATmega328P, 5 V)");
  L(" *");
  L(" * Wiring:");
  const connected = design.blocks.filter((b) => b.pin);
  if (!connected.length) L(" *   (nothing connected yet)");
  for (const b of connected) {
    const i = info.get(b.id);
    if (b.kind === "led") L(` *   ${i.name} (${i.main.attrs.color}) anode <- ${b.pin}${i.resistor && !b.noResistor ? ` via ${i.resistor.name} ${formatOhms(i.resistor.attrs.value)}` : " (no resistor!)"}, cathode -> GND`);
    else if (b.kind === "resistor") L(` *   ${i.name} ${formatOhms(i.main.attrs.value)} <- ${b.pin} (other end open)`);
    else if (b.kind === "button") L(` *   ${i.name} between ${b.pin} and GND (internal pull-up, pressed = LOW)`);
    else if (b.kind === "pot") L(` *   ${i.name} wiper -> ${b.pin}, ends to 5V and GND`);
    else if (b.kind === "buzzer") L(` *   ${i.name} (+) <- ${b.pin}, (-) -> GND`);
  }
  L(" *");
  L(" * Behaviour:");
  if (!tasks.length) L(" *   (none yet — try \"make the LED blink\")");
  for (const t of tasks) L(` *   - ${describeTask(t, info)}`);
  L(" */");
  L("");

  // Pin constants
  if (connected.length) L("// ---------------- Pin map ----------------");
  for (const b of connected) {
    if (b.pin === "5V") continue;
    const i = info.get(b.id);
    L(`const uint8_t ${i.macro.padEnd(12)} = ${pinCode(b.pin)};${b.kind === "led" ? `  // ${i.main.attrs.color} LED` : ""}`);
  }
  if (connected.length) L("");

  const setup = [];
  const loop = [];
  const fns = [];
  for (const b of connected) {
    if (b.pin === "5V") continue;
    const i = info.get(b.id);
    if (b.kind === "led" || b.kind === "resistor" || b.kind === "buzzer") setup.push(`pinMode(${i.macro}, OUTPUT);`);
    if (b.kind === "button") setup.push(`pinMode(${i.macro}, INPUT_PULLUP);`);
  }

  tasks.forEach((t, n) => {
    const P = `T${n + 1}`;
    const p = `t${n + 1}`;
    const gate = gated.get(t.id);
    const outputs = (t.outputs || []).filter((id) => isConnected(info, id));
    const pins = outputs.map((id) => info.get(id).macro);
    fns.push(`// ---------------- Task ${n + 1}: ${describeTask(t, info)} ----------------`);
    if (gate) fns.push(`bool ${p}Enabled = ${gate.mode === "toggle" ? "false" : "false"};  // controlled by ${info.get(gate.button)?.name}`);
    if (t.kind === "pattern") {
      fns.push(`const uint8_t ${P}_PINS[] = { ${pins.join(", ")} };`);
      fns.push(`const uint8_t ${P}_STEPS[][${Math.max(1, pins.length)}] = {`);
      for (const s of t.steps) fns.push(`  { ${outputs.map((id) => (s.levels[t.outputs.indexOf(id)] ? "HIGH" : "LOW")).join(", ")} },`);
      fns.push("};");
      fns.push(`const unsigned long ${P}_MS[] = { ${t.steps.map((s) => s.ms).join(", ")} };`);
      fns.push(`const uint8_t ${P}_COUNT = ${t.steps.length};`);
      fns.push(`uint8_t ${p}Step = 0;`);
      if (t.cycles) fns.push(`uint16_t ${p}Cycles = 0;  // stops after ${t.cycles} cycles`);
      fns.push(`unsigned long ${p}Last = 0;`);
      fns.push("");
      fns.push(`void ${p}Apply() {`);
      fns.push(`  for (uint8_t i = 0; i < sizeof(${P}_PINS); i++) digitalWrite(${P}_PINS[i], ${P}_STEPS[${p}Step][i]);`);
      fns.push("}");
      fns.push("");
      fns.push(`void ${p}Update(unsigned long now) {`);
      if (gate) fns.push(`  if (!${p}Enabled) return;`);
      if (t.speedPot && isConnected(info, t.speedPot)) {
        fns.push(`  // ${info.get(t.speedPot).name} scales the timing from 0.2x to 3x`);
        fns.push(`  float scale = map(analogRead(${info.get(t.speedPot).macro}), 0, 1023, 20, 300) / 100.0;`);
        fns.push(`  if (now - ${p}Last >= (unsigned long)(${P}_MS[${p}Step] * scale)) {`);
      } else fns.push(`  if (now - ${p}Last >= ${P}_MS[${p}Step]) {`);
      fns.push(`    ${p}Last = now;`);
      if (t.cycles) fns.push(`    if (${p}Cycles >= ${t.cycles}) return;`);
      fns.push(`    ${p}Step = (${p}Step + 1) % ${P}_COUNT;`);
      if (t.cycles) fns.push(`    if (${p}Step == 0 && ++${p}Cycles >= ${t.cycles}) { for (uint8_t i = 0; i < sizeof(${P}_PINS); i++) digitalWrite(${P}_PINS[i], LOW); return; }`);
      fns.push(`    ${p}Apply();`);
      fns.push("  }");
      fns.push("}");
      if (!gate) setup.push(`${p}Apply();`);
      loop.push(`${p}Update(now);`);
    } else if (t.kind === "glow") {
      fns.push(`void ${p}Apply(bool on) {`);
      for (const m of pins) fns.push(`  analogWrite(${m}, on ? ${t.duty} : 0);  // ${Math.round((t.duty / 255) * 100)}% brightness`);
      fns.push("}");
      if (!gate) setup.push(`${p}Apply(true);`);
    } else if (t.kind === "steady") {
      fns.push(`void ${p}Apply(bool on) {`);
      for (const m of pins) fns.push(`  digitalWrite(${m}, on ? ${t.level ? "HIGH" : "LOW"} : LOW);`);
      fns.push("}");
      if (!gate) setup.push(`${p}Apply(true);`);
    } else if (t.kind === "fade") {
      fns.push(`const unsigned long ${P}_PERIOD = ${t.periodMs};`);
      fns.push("");
      fns.push(`void ${p}Update(unsigned long now) {`);
      if (gate) fns.push(`  if (!${p}Enabled) return;`);
      fns.push(`  unsigned long t = now % ${P}_PERIOD;`);
      fns.push(`  unsigned long half = ${P}_PERIOD / 2;`);
      fns.push(`  int level = t < half ? map(t, 0, half, 0, 255) : map(t, half, ${P}_PERIOD, 255, 0);`);
      pins.forEach((m, k) => fns.push(`  analogWrite(${m}, ${t.alternate && k % 2 ? "255 - level" : "level"});`));
      fns.push("}");
      loop.push(`${p}Update(now);`);
    } else if (t.kind === "potBrightness") {
      const pot = info.get(t.pot);
      fns.push(`void ${p}Update() {`);
      if (gate) fns.push(`  if (!${p}Enabled) return;`);
      fns.push(`  int level = analogRead(${pot.macro}) / 4;  // 0..1023 -> 0..255`);
      for (const m of pins) fns.push(`  analogWrite(${m}, level);`);
      fns.push("}");
      loop.push(`${p}Update();`);
    } else if (t.kind === "beep") {
      const bz = info.get(t.output);
      if (t.onMs) {
        fns.push(`unsigned long ${p}Last = 0;`);
        fns.push(`bool ${p}Sounding = false;`);
        fns.push("");
        fns.push(`void ${p}Update(unsigned long now) {`);
        if (gate) fns.push(`  if (!${p}Enabled) return;`);
        fns.push(`  unsigned long wait = ${p}Sounding ? ${t.onMs} : ${t.offMs};`);
        fns.push(`  if (now - ${p}Last >= wait) {`);
        fns.push(`    ${p}Last = now;`);
        fns.push(`    ${p}Sounding = !${p}Sounding;`);
        fns.push(`    if (${p}Sounding) tone(${bz.macro}, ${t.freq}); else noTone(${bz.macro});`);
        fns.push("  }");
        fns.push("}");
        loop.push(`${p}Update(now);`);
      } else {
        fns.push(`void ${p}Apply(bool on) {`);
        fns.push(`  if (on) tone(${bz.macro}, ${t.freq}); else noTone(${bz.macro});`);
        fns.push("}");
        if (!gate) setup.push(`${p}Apply(true);`);
      }
    } else if (t.kind === "button") {
      const btn = info.get(t.button);
      const targets = t.controls.map((cid) => tasks.findIndex((x) => x.id === cid)).filter((k) => k >= 0);
      fns.push(`int ${p}Reading = HIGH;`);
      fns.push(`int ${p}State = HIGH;`);
      fns.push(`unsigned long ${p}Changed = 0;`);
      fns.push("");
      fns.push(`void ${p}Set(bool on) {`);
      for (const k of targets) {
        const tt = tasks[k];
        const q = `t${k + 1}`;
        const Q = `T${k + 1}`;
        fns.push(`  ${q}Enabled = on;`);
        if (tt.kind === "pattern") fns.push(`  if (on) { ${q}Step = 0;${tt.cycles ? ` ${q}Cycles = 0;` : ""} ${q}Last = millis(); ${q}Apply(); } else { for (uint8_t i = 0; i < sizeof(${Q}_PINS); i++) digitalWrite(${Q}_PINS[i], LOW); }`);
        else if (tt.kind === "steady" || tt.kind === "glow") fns.push(`  ${q}Apply(on);`);
        else if (tt.kind === "beep" && !tt.onMs) fns.push(`  ${q}Apply(on);`);
        else if (tt.kind === "beep") fns.push(`  if (on) { ${q}Last = millis(); ${q}Sounding = true; tone(${info.get(tt.output).macro}, ${tt.freq}); } else noTone(${info.get(tt.output).macro});`);
        else if (tt.kind === "fade" || tt.kind === "potBrightness") for (const id of tt.outputs.filter((x) => isConnected(info, x))) fns.push(`  if (!on) analogWrite(${info.get(id).macro}, 0);`);
      }
      fns.push("}");
      fns.push("");
      fns.push(`void ${p}Update(unsigned long now) {`);
      fns.push(`  int reading = digitalRead(${btn.macro});`);
      fns.push(`  if (reading != ${p}Reading) { ${p}Changed = now; ${p}Reading = reading; }`);
      fns.push(`  if (now - ${p}Changed > 25 && reading != ${p}State) {  // debounced edge`);
      fns.push(`    ${p}State = reading;`);
      if (t.mode === "toggle") {
        fns.push(`    if (${p}State == LOW) {`);
        fns.push(`      static bool on = false;`);
        fns.push(`      on = !on;`);
        fns.push(`      ${p}Set(on);`);
        fns.push("    }");
      } else fns.push(`    ${p}Set(${p}State == LOW);  // on while held`);
      fns.push("  }");
      fns.push("}");
      loop.unshift(`${p}Update(now);`);
    }
    fns.push("");
  });

  lines.push(...fns);
  L("void setup() {");
  if (!setup.length) L("  // nothing to set up yet");
  for (const s of setup) L(`  ${s}`);
  L("}");
  L("");
  L("void loop() {");
  if (loop.length) L("  unsigned long now = millis();");
  for (const s of loop) L(`  ${s}`);
  if (!loop.length) L("  // static outputs only");
  L("}");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------------------
// Virtual Arduino: executes the same task semantics in JavaScript.

export class VirtualArduino {
  constructor(design) {
    this.design = design;
    this.info = blockInfo(design);
    this.reset();
  }

  reset() {
    this.now = 0;
    this.pins = {}; // pin -> { mode, level, pwm, tone }
    this.state = {};
    const tasks = this.design.tasks || [];
    this.gatedBy = new Map();
    for (const t of tasks) if (t.kind === "button") for (const c of t.controls) this.gatedBy.set(c, t.id);
    for (const b of this.design.blocks) {
      if (!b.pin || b.pin === "5V") continue;
      if (b.kind === "button") this.pins[b.pin] = { mode: "INPUT_PULLUP", level: 1 };
      else if (b.kind === "pot") this.pins[b.pin] = { mode: "INPUT", level: 0 };
      else this.pins[b.pin] = { mode: "OUTPUT", level: 0, pwm: null, tone: null };
    }
    for (const t of tasks) {
      const s = { enabled: !this.gatedBy.has(t.id), step: 0, last: 0, cycles: 0, sounding: false, reading: 1, stable: 1, changed: 0, toggled: false };
      this.state[t.id] = s;
      if (s.enabled) this.applyTask(t, true);
    }
  }

  pinOf(blockId) { const i = this.info.get(blockId); return i && i.pin && i.pin !== "5V" ? i.pin : null; }
  write(blockId, level) { const p = this.pinOf(blockId); if (p && this.pins[p]) { this.pins[p].level = level ? 1 : 0; this.pins[p].pwm = null; } }
  pwm(blockId, value) { const p = this.pinOf(blockId); if (p && this.pins[p]) { this.pins[p].pwm = Math.max(0, Math.min(255, Math.round(value))); this.pins[p].level = this.pins[p].pwm > 0 ? 1 : 0; } }
  tone(blockId, freq) { const p = this.pinOf(blockId); if (p && this.pins[p]) { this.pins[p].tone = freq; this.pins[p].level = freq ? 1 : 0; } }

  applyTask(t, on) {
    const s = this.state[t.id];
    if (t.kind === "pattern") {
      if (on) { s.step = 0; s.cycles = 0; s.last = this.now; t.outputs.forEach((id, k) => this.write(id, t.steps[0].levels[k])); }
      else t.outputs.forEach((id) => this.write(id, 0));
    } else if (t.kind === "steady") t.outputs.forEach((id) => this.write(id, on ? t.level : 0));
    else if (t.kind === "glow") t.outputs.forEach((id) => this.pwm(id, on ? t.duty : 0));
    else if (t.kind === "beep") { if (!t.onMs) this.tone(t.output, on ? t.freq : 0); else if (!on) this.tone(t.output, 0); else { s.last = this.now; s.sounding = true; this.tone(t.output, t.freq); } }
    else if ((t.kind === "fade" || t.kind === "potBrightness") && !on) t.outputs.forEach((id) => this.pwm(id, 0));
  }

  // inputs: { digital(pin)->0|1, analog(pin)->0..1023 }
  step(dtMs, inputs) {
    this.now += dtMs;
    const now = this.now;
    const tasks = this.design.tasks || [];
    // buttons first (as in the generated loop)
    for (const t of tasks) {
      if (t.kind !== "button") continue;
      const s = this.state[t.id];
      const pin = this.pinOf(t.button);
      if (!pin) continue;
      const reading = inputs.digital(pin);
      if (reading !== s.reading) { s.changed = now; s.reading = reading; }
      if (now - s.changed > 25 && reading !== s.stable) {
        s.stable = reading;
        let on = null;
        if (t.mode === "toggle") { if (s.stable === 0) { s.toggled = !s.toggled; on = s.toggled; } }
        else on = s.stable === 0;
        if (on !== null) for (const cid of t.controls) {
          const tt = tasks.find((x) => x.id === cid);
          if (!tt) continue;
          this.state[cid].enabled = on;
          this.applyTask(tt, on);
        }
      }
    }
    for (const t of tasks) {
      const s = this.state[t.id];
      if (!s.enabled) continue;
      if (t.kind === "pattern") {
        let scale = 1;
        if (t.speedPot && this.pinOf(t.speedPot)) scale = (20 + (inputs.analog(this.pinOf(t.speedPot)) / 1023) * 280) / 100;
        let guard = 0;
        while (!(t.cycles && s.cycles >= t.cycles) && now - s.last >= t.steps[s.step].ms * scale && guard++ < 64) {
          s.last += Math.max(1, t.steps[s.step].ms * scale);
          if (now - s.last > 5000) s.last = now;
          s.step = (s.step + 1) % t.steps.length;
          if (t.cycles && s.step === 0 && ++s.cycles >= t.cycles) { t.outputs.forEach((id) => this.write(id, 0)); break; }
          t.outputs.forEach((id, k) => this.write(id, t.steps[s.step].levels[k]));
        }
      } else if (t.kind === "fade") {
        const tt = now % t.periodMs;
        const half = t.periodMs / 2;
        const level = tt < half ? (tt / half) * 255 : 255 - ((tt - half) / half) * 255;
        t.outputs.forEach((id, k) => this.pwm(id, t.alternate && k % 2 ? 255 - level : level));
      } else if (t.kind === "potBrightness") {
        const pin = this.pinOf(t.pot);
        const level = pin ? inputs.analog(pin) / 4 : 0;
        t.outputs.forEach((id) => this.pwm(id, level));
      } else if (t.kind === "beep" && t.onMs) {
        const wait = s.sounding ? t.onMs : t.offMs;
        if (now - s.last >= wait) { s.last = now; s.sounding = !s.sounding; this.tone(t.output, s.sounding ? t.freq : 0); }
      }
    }
  }

  // Pin drive table for the circuit solver.
  drive() {
    const out = {};
    for (const [pin, p] of Object.entries(this.pins)) out[pin] = { mode: p.mode, level: p.level, pwm: p.pwm, tone: p.tone };
    return out;
  }
}

export function ledColorHex(color) { return LED_COLORS[color]?.hex || "#ff3b30"; }
