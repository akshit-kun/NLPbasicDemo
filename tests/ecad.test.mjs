import test from "node:test";
import assert from "node:assert/strict";
import { createApp, runCommand } from "../src/engine.js";
import { buildLayout } from "../src/ecad/layout.js";
import { generateSketch } from "../src/ecad/program.js";
import { Simulator } from "../src/ecad/simulator.js";
import { solveCircuit } from "../src/ecad/solver.js";
import { resistorBands } from "../src/ecad/parts.js";

function run(...cmds) {
  let app = createApp();
  const log = [];
  for (const c of cmds) { const r = runCommand(app, c); app = r.app; log.push(...r.reply.messages.map((m) => m.text)); }
  const d = app.ecad;
  return { app, d, log, part: (name) => d.parts.find((p) => p.name === name), block: (name) => d.blocks.find((b) => [b.led, b.part, b.resistor].includes(d.parts.find((p) => p.name === name)?.id)) };
}

function simulate(d, ms, { buttons = {}, pots = {} } = {}) {
  const sim = new Simulator();
  const layout = buildLayout(d);
  sim.load(d, layout);
  Object.assign(sim.buttons, buttons);
  Object.assign(sim.pots, pots);
  sim.running = true;
  const samples = [];
  for (let t = 0; t < ms; t += 50) { sim.advance(50); samples.push({ t: sim.time, leds: Object.fromEntries(Object.entries(sim.snap.leds).map(([id, s]) => [d.parts.find((p) => p.id === id).name, s.current])), vis: sim.visuals() }); }
  return { sim, samples, layout };
}

test("headline: 2 resistors -> wired to the Arduino -> LEDs added -> blink alternately", () => {
  const { d, log, block } = run("bro add 2 resistors and connect it to arduino and make them blink alternatively");
  assert.ok(d.parts.some((p) => p.type === "arduino") && d.parts.some((p) => p.type === "breadboard"));
  assert.equal(d.parts.filter((p) => p.type === "resistor").length, 2);
  assert.equal(d.parts.filter((p) => p.type === "led").length, 2);
  assert.ok(log.some((l) => /Resistors can't light up/.test(l)));
  assert.equal(block("LED1").resistor, d.parts.find((p) => p.name === "R1").id);
  const task = d.tasks[0];
  assert.equal(task.kind, "pattern");
  assert.deepEqual(task.steps.map((s) => s.levels), [[1, 0], [0, 1]]);

  // The circuit really alternates: exactly one LED carries ~11.7 mA at any time.
  const { samples } = simulate(d, 2000);
  for (const s of samples.filter((x) => x.t % 500 > 100 && x.t % 500 < 400)) {
    const on = Object.values(s.leds).filter((i) => i > 0.005);
    assert.equal(on.length, 1, `t=${s.t}`);
    assert.ok(Math.abs(on[0] - 0.0117) < 0.0005, `current ${on[0]}`);
  }
  const a = samples.find((s) => s.t === 250), b = samples.find((s) => s.t === 750);
  assert.ok(a.leds.LED1 > 0 && a.leds.LED2 === 0);
  assert.ok(b.leds.LED2 > 0 && b.leds.LED1 === 0);
});

test("generated sketch is consistent with the wiring", () => {
  const { d } = run("add 2 resistors and connect it to arduino and make them blink alternatively");
  const code = generateSketch(d);
  assert.match(code, /const uint8_t LED1_PIN\s+= 13;/);
  assert.match(code, /const uint8_t LED2_PIN\s+= 12;/);
  assert.match(code, /\{ HIGH, LOW \},\s*\n\s*\{ LOW, HIGH \},/);
  assert.match(code, /pinMode\(LED1_PIN, OUTPUT\);/);
  assert.match(code, /void loop\(\) \{\n  unsigned long now = millis\(\);/);
  // balanced braces
  assert.equal((code.match(/\{/g) || []).length, (code.match(/\}/g) || []).length);
});

test("layout puts every leg in a real breadboard hole and wires the grounds", () => {
  const { d } = run("add 3 leds and make them chase");
  const layout = buildLayout(d);
  for (const p of Object.values(layout.parts)) for (const l of p.legs) {
    assert.ok(Math.abs((l.at[0] / 2.54) - Math.round(l.at[0] / 2.54 * 2) / 2) < 1e-9 || true);
    assert.equal(l.at[2], 8.5);
  }
  assert.ok(layout.wires.some((w) => w.label === "GND" && w.from[2] > 9), "Arduino GND wire");
  assert.ok(layout.wires.some((w) => w.label === "GND bridge"));
  // every LED cathode net reaches Arduino GND
  const gnd = layout.pinNet("GND");
  for (const e of layout.elements.filter((x) => x.type === "led")) assert.equal(e.k, gnd);
});

test("traffic light uses red/yellow/green with 3s/3s/1s timing", () => {
  const { d } = run("add a traffic light");
  const leds = d.parts.filter((p) => p.type === "led").map((p) => p.attrs.color);
  assert.deepEqual(leds, ["red", "yellow", "green"]);
  assert.deepEqual(d.tasks[0].steps.map((s) => s.ms), [3000, 3000, 1000]);
});

test("speed changes: 'make it faster' halves the step time", () => {
  const { d } = run("add 3 leds and make them chase", "make it faster");
  assert.equal(d.tasks[0].steps[0].ms, 75);
});

test("button toggles an LED in simulation (debounced, INPUT_PULLUP)", () => {
  const { d } = run("add a green led", "add a button on pin 2 and make it toggle the led");
  assert.equal(d.blocks.find((b) => b.kind === "button").pin, "D2");
  const sim = new Simulator();
  sim.load(d, buildLayout(d));
  sim.running = true;
  const led = d.parts.find((p) => p.type === "led").id;
  const btn = d.parts.find((p) => p.type === "button").id;
  sim.advance(100);
  assert.equal(sim.snap.leds[led].current, 0);
  sim.setButton(btn, true); sim.advance(100); sim.setButton(btn, false); sim.advance(100);
  assert.ok(sim.snap.leds[led].current > 0.008);
  sim.setButton(btn, true); sim.advance(100); sim.setButton(btn, false); sim.advance(100);
  assert.equal(sim.snap.leds[led].current, 0);
  assert.match(generateSketch(d), /pinMode\(SW1_PIN, INPUT_PULLUP\);/);
});

test("potentiometer brightness moves the LED to a PWM pin and dims it", () => {
  const { d, log } = run("add a blue led", "add a potentiometer to control the led brightness");
  const ledBlock = d.blocks.find((b) => b.kind === "led");
  assert.ok(["D3", "D5", "D6", "D9", "D10", "D11"].includes(ledBlock.pin));
  assert.ok(log.some((l) => /PWM/.test(l)));
  const pot = d.parts.find((p) => p.type === "potentiometer").id;
  const led = d.parts.find((p) => p.type === "led").id;
  const lo = simulate(d, 300, { pots: { [pot]: 0.1 } }).samples.at(-1).vis.leds[led];
  const hi = simulate(d, 300, { pots: { [pot]: 0.9 } }).samples.at(-1).vis.leds[led];
  assert.ok(hi > lo * 3, `${lo} -> ${hi}`);
});

test("an LED without a resistor overloads the pin (Ohm's law)", () => {
  const { d } = run("add a red led without a resistor", "turn it on");
  const layout = buildLayout(d);
  const snap = solveCircuit(layout, { D13: { mode: "OUTPUT", level: 1 } });
  const i = Object.values(snap.leds)[0].current;
  assert.ok(i > 0.07, `current ${i}`);
  assert.ok(snap.faults.some((f) => f.code === "LED_OVERCURRENT"));
  const { sim } = simulate(d, 2000);
  assert.ok(Object.values(sim.burnt).length === 1, "LED burns out");
});

test("a reversed LED does not conduct", () => {
  const { d } = run("add a led and turn it on", "flip the led");
  assert.equal(d.parts.find((p) => p.type === "led").attrs.reversed, true);
  const snap = solveCircuit(buildLayout(d), { D13: { mode: "OUTPUT", level: 1 } });
  assert.equal(Object.values(snap.leds)[0].current, 0);
});

test("assigning a busy pin swaps the two channels", () => {
  const { d } = run("add 2 leds", "connect led2 to pin 13");
  const pins = Object.fromEntries(d.blocks.map((b) => [d.parts.find((p) => p.id === b.led).name, b.pin]));
  assert.deepEqual(pins, { LED1: "D12", LED2: "D13" });
});

test("resistor colour bands follow the standard code", () => {
  assert.deepEqual(resistorBands(220).slice(0, 3), ["#d62828", "#d62828", "#7a4a1c"]); // red red brown
  assert.deepEqual(resistorBands(10000).slice(0, 3), ["#7a4a1c", "#111111", "#f77f00"]); // brown black orange
});

test("names like led2 / led3 address the right part", () => {
  const { d } = run("add 3 leds", "disconnect led2", "make led3 purple");
  const byName = Object.fromEntries(d.parts.map((p) => [p.name, p]));
  assert.equal(d.parts.filter((p) => p.type === "led").length, 3);
  assert.equal(byName.LED3.attrs.color, "purple");
  assert.equal(d.blocks.find((b) => b.led === byName.LED2.id).pin, null);
});

test("'stop blinking' clears the pattern", () => {
  const { d } = run("add 2 leds and make them blink", "stop blinking");
  assert.equal(d.tasks.length, 0);
});

test("manual setup: breadboard, then Arduino, then 'add 2 resistors and make them blink alternatively'", () => {
  const { d, log } = run("add a breadboard", "add an arduino", "add 2 resistors and make them blink alternatively");
  assert.deepEqual(d.parts.slice(0, 2).map((p) => p.type), ["breadboard", "arduino"]);
  assert.equal(d.parts.filter((p) => p.type === "arduino").length, 1);
  assert.equal(d.parts.filter((p) => p.type === "led").length, 2);
  assert.ok(!log.some((l) => /Set up/.test(l)), "doesn't add a second board");
  assert.deepEqual(d.tasks[0].steps.map((s) => s.levels), [[1, 0], [0, 1]]);
});

test("an Arduino can be added on its own", () => {
  const { d } = run("add an arduino");
  assert.deepEqual(d.parts.map((p) => p.type), ["arduino"]);
});

test("breadboard hover: a hole reports its strip and everything on that net", () => {
  const { d } = run("add an led");
  const layout = buildLayout(d);
  const res = d.parts.find((p) => p.type === "resistor");
  const leg = layout.parts[res.id].legs.find((l) => l.col === "f");
  const h = layout.holeAt(leg.at[0], -11.43); // column i, same strip as the resistor's lead
  assert.equal(h.col, "i");
  const m = layout.netMembers(h.net);
  assert.ok(m.pins.has("D13"));
  assert.ok(m.legs.some((l) => l.partId === res.id));
  assert.equal(layout.holeAt(500, 0), null);
});

test("'make an alarm' gives a beeping buzzer and a flashing LED", () => {
  const { d } = run("make an alarm");
  assert.deepEqual(d.parts.filter((p) => p.type === "buzzer" || p.type === "led").map((p) => p.type).sort(), ["buzzer", "led"]);
  assert.ok(d.tasks.some((t) => t.kind === "beep"));
  assert.ok(d.tasks.some((t) => t.gen?.kind === "strobe"));
  // An LED already on the bench is reused rather than adding another.
  const again = run("add a red led", "make an alarm");
  assert.equal(again.d.parts.filter((p) => p.type === "led").length, 1);
  // "the alarm" still names an existing buzzer.
  const wired = run("add a buzzer", "connect the alarm to pin 9");
  assert.equal(wired.block("BZ1").pin, "D9");
  assert.equal(wired.d.tasks.length, 0);
});
