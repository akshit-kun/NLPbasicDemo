import test from "node:test";
import assert from "node:assert/strict";

import {
  createCircuitSimulation,
  stepSimulation,
  solveCircuit,
  setArduinoPin,
  setBlinkTiming,
  setResistorValue,
  pauseSimulation,
  resumeSimulation,
  resetSimulation,
  getSimulationSummary
} from "../src/circuit/simulation.js";

import { planCircuit } from "../src/circuit/planner.js";

// Helper to make test scene objects
function makeObj(id, type, name, extra = {}) {
  return {
    id,
    type,
    name: name || `${type}_${id}`,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    size: type === "arduino" ? [0.0686, 0.0534, 0.014] :
          type === "breadboard" ? [0.082, 0.054, 0.009] :
          type === "resistor" ? [0.01, 0.004, 0.004] :
          type === "led" ? [0.005, 0.005, 0.018] : [0.01, 0.01, 0.01],
    ...extra
  };
}

// -----------------------------------------------------------------------------
// 1. Standard Blinking LED Circuit: Initial Operating Point & Ohm's Law
// -----------------------------------------------------------------------------
test("1. Standard blinking circuit calculates accurate forward current and voltages (D13 HIGH)", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  assert.equal(plan.valid, true);

  const project = {
    scene: plan.components,
    connections: plan.connections
  };

  const sim = createCircuitSimulation(project, plan);

  assert.equal(sim.pin, "D13");
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.delayMs, 1000);
  assert.equal(sim.hasShortCircuit, false);

  const led = plan.components.find(c => c.type === "led");
  const ledState = sim.ledStates[led.id];

  assert.ok(ledState, "LED state must be evaluated");
  assert.equal(ledState.isLit, true, "LED should be lit when D13 is HIGH");
  assert.equal(ledState.status, "NORMAL");
  assert.equal(ledState.isReverseBiased, false);
  assert.equal(ledState.isDisconnected, false);
  assert.equal(ledState.isShorted, false);
  assert.equal(ledState.hasMissingResistor, false);
  assert.equal(ledState.seriesResistanceOhms, 220);

  // Red LED Vf = 2.0 V, V_pin = 5.0 V, R = 220 Ω
  // I = (5.0 - 2.0) / 220 = 3.0 / 220 ≈ 13.636 mA
  assert.equal(ledState.voltageDrop, 2.0);
  assert.ok(Math.abs(ledState.currentMa - 13.64) < 0.05, `Expected ~13.64 mA, got ${ledState.currentMa}`);
  assert.ok(ledState.brightness > 0.6 && ledState.brightness < 0.75);

  // Verify associated resistor
  const res = plan.components.find(c => c.type === "resistor");
  const resState = sim.resistorStates[res.id];
  assert.ok(resState, "Resistor state must be evaluated");
  assert.equal(resState.resistance, 220);
  assert.ok(Math.abs(resState.currentMa - 13.64) < 0.05);
  assert.ok(Math.abs(resState.voltageDrop - 3.0) < 0.05); // V_R = 3.0 V
  assert.ok(Math.abs(resState.powerMilliwatts - 40.91) < 0.2); // P = I^2 * R ≈ 40.9 mW
});

// -----------------------------------------------------------------------------
// 2. Microcontroller Clock & Timing Stepping
// -----------------------------------------------------------------------------
test("2. stepSimulation advances clock and alternates LED state based on blink delay", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const sim = createCircuitSimulation({ scene: plan.components, connections: plan.connections }, plan);
  const ledId = plan.components.find(c => c.type === "led").id;

  // Initial t = 0: HIGH, Lit
  assert.equal(sim.timeMs, 0);
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);

  // Step to t = 500ms (half-way through HIGH cycle): still HIGH, Lit
  stepSimulation(sim, 500);
  assert.equal(sim.timeMs, 500);
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);
  assert.ok(sim.ledStates[ledId].currentMa > 13.0);

  // Step to t = 1000ms: cycle reaches delayMs, flips to LOW, Unlit
  stepSimulation(sim, 500);
  assert.equal(sim.timeMs, 1000);
  assert.equal(sim.pinStates.D13, "LOW");
  assert.equal(sim.ledStates[ledId].isLit, false);
  assert.equal(sim.ledStates[ledId].currentMa, 0);
  assert.equal(sim.ledStates[ledId].status, "OFF");

  // Step to t = 1800ms: still in LOW phase (1000ms to 2000ms)
  stepSimulation(sim, 800);
  assert.equal(sim.timeMs, 1800);
  assert.equal(sim.pinStates.D13, "LOW");
  assert.equal(sim.ledStates[ledId].isLit, false);

  // Step to t = 2000ms: completes cycle (2 * 1000ms), flips back to HIGH, Lit
  stepSimulation(sim, 200);
  assert.equal(sim.timeMs, 2000);
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);
  assert.ok(sim.ledStates[ledId].currentMa > 13.0);
});

// -----------------------------------------------------------------------------
// 3. Configurable Blink Timing
// -----------------------------------------------------------------------------
test("3. Configurable blink timing alters toggling period (e.g. 250 ms fast blink)", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const sim = createCircuitSimulation({ scene: plan.components, connections: plan.connections }, plan);
  const ledId = plan.components.find(c => c.type === "led").id;

  // Change blink timing to 250ms
  setBlinkTiming(sim, 250);
  assert.equal(sim.delayMs, 250);

  // At t = 200ms: HIGH
  stepSimulation(sim, 200);
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);

  // At t = 260ms: LOW (exceeded 250ms)
  stepSimulation(sim, 60);
  assert.equal(sim.pinStates.D13, "LOW");
  assert.equal(sim.ledStates[ledId].isLit, false);

  // At t = 510ms: HIGH (exceeded 500ms cycle)
  stepSimulation(sim, 250);
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);
});

// -----------------------------------------------------------------------------
// 4. Changing Resistor Values & Recalculating Current
// -----------------------------------------------------------------------------
test("4. Changing resistor value updates loop resistance and recalculates current", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const sim = createCircuitSimulation({ scene: plan.components, connections: plan.connections }, plan);
  const ledId = plan.components.find(c => c.type === "led").id;
  const resId = plan.components.find(c => c.type === "resistor").id;

  // 1. Initial 220 Ω -> 13.64 mA
  assert.ok(Math.abs(sim.ledStates[ledId].currentMa - 13.64) < 0.05);

  // 2. Change to 330 Ω -> I = (5.0 - 2.0) / 330 = 3.0 / 330 ≈ 9.09 mA
  setResistorValue(sim, resId, 330);
  assert.equal(sim.ledStates[ledId].seriesResistanceOhms, 330);
  assert.ok(Math.abs(sim.ledStates[ledId].currentMa - 9.09) < 0.05, `Expected ~9.09 mA, got ${sim.ledStates[ledId].currentMa}`);
  assert.equal(sim.resistorStates[resId].resistance, 330);
  assert.ok(Math.abs(sim.resistorStates[resId].currentMa - 9.09) < 0.05);

  // 3. Change to 1000 Ω (1 kΩ) -> I = 3.0 / 1000 = 3.00 mA
  setResistorValue(sim, resId, "1k");
  assert.equal(sim.ledStates[ledId].seriesResistanceOhms, 1000);
  assert.ok(Math.abs(sim.ledStates[ledId].currentMa - 3.00) < 0.05);
  assert.equal(sim.ledStates[ledId].isLit, true);

  // 4. Change to 100 Ω -> I = 3.0 / 100 = 30.00 mA -> triggers OVERCURRENT warning (>30 mA)
  setResistorValue(sim, resId, 100);
  assert.equal(sim.ledStates[ledId].seriesResistanceOhms, 100);
  assert.ok(Math.abs(sim.ledStates[ledId].currentMa - 30.00) < 0.05);
  assert.equal(sim.ledStates[ledId].isOvercurrent, true);
  assert.equal(sim.ledStates[ledId].status, "OVERCURRENT");
});

// -----------------------------------------------------------------------------
// 5. Polarity Detection: Reversed LED
// -----------------------------------------------------------------------------
test("5. Reversed LED polarity is detected, diode blocks conduction (0 mA, unlit)", () => {
  const ard = makeObj("ard_1", "arduino");
  const bb = makeObj("bb_1", "breadboard");
  // Resistor between c10 and c15
  const res = makeObj("res_1", "resistor", "220Ω Resistor", {
    resistance: 220,
    seated: { breadboardId: "bb_1", holeA: "c10", holeB: "c15" }
  });
  // Reversed LED: Anode in e16 (connected to GND), Cathode in e15 (connected to D13 via resistor)
  const led = makeObj("led_1", "led", "Red LED", {
    color: "#ef4444",
    forwardVoltage: 2.0,
    seated: { breadboardId: "bb_1", anodeHole: "e16", cathodeHole: "e15" }
  });
  // Wires: D13 -> a10; a16 -> GND.1
  const w1 = { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "D13" }, to: { objectId: "bb_1", terminal: "a10" } };
  const w2 = { id: "w2", type: "wire", from: { objectId: "bb_1", terminal: "a16" }, to: { objectId: "ard_1", terminal: "GND.1" } };

  const sim = createCircuitSimulation({ scene: [ard, bb, res, led], connections: [w1, w2] });
  const ledState = sim.ledStates[led.id];

  assert.ok(ledState);
  assert.equal(ledState.isLit, false, "Reversed LED must NOT illuminate");
  assert.equal(ledState.currentMa, 0, "Current must be 0 mA");
  assert.equal(ledState.isReverseBiased, true, "Must flag reverse biased");
  assert.equal(ledState.status, "REVERSED");
  assert.ok(ledState.diagnostics.some(d => d.code === "WARN_SIM_REVERSED_POLARITY"));
});

// -----------------------------------------------------------------------------
// 6. Disconnected Circuit & Open Loops
// -----------------------------------------------------------------------------
test("6. Disconnected circuit or open loop results in 0 mA and DISCONNECTED status", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  // Remove the ground jumper wire to create an open circuit
  const brokenConnections = [plan.connections[0]]; // Only keep D13 wire

  const sim = createCircuitSimulation({ scene: plan.components, connections: brokenConnections }, plan);
  const ledId = plan.components.find(c => c.type === "led").id;
  const ledState = sim.ledStates[ledId];

  assert.ok(ledState);
  assert.equal(ledState.isLit, false);
  assert.equal(ledState.currentMa, 0);
  assert.equal(ledState.isDisconnected, true);
  assert.equal(ledState.status, "DISCONNECTED");
});

// -----------------------------------------------------------------------------
// 7. Shorted LED Detection (Anode and Cathode on Same Net)
// -----------------------------------------------------------------------------
test("7. LED with both leads on the same breadboard row is detected as SHORTED", () => {
  const ard = makeObj("ard_1", "arduino");
  const bb = makeObj("bb_1", "breadboard");
  // Seated LED with both leads in row 15 (e.g. d15 and e15)
  const led = makeObj("led_1", "led", "Red LED", {
    seated: { breadboardId: "bb_1", anodeHole: "d15", cathodeHole: "e15" }
  });
  const w1 = { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "D13" }, to: { objectId: "bb_1", terminal: "a15" } };
  const w2 = { id: "w2", type: "wire", from: { objectId: "bb_1", terminal: "b15" }, to: { objectId: "ard_1", terminal: "GND.1" } };

  const sim = createCircuitSimulation({ scene: [ard, bb, led], connections: [w1, w2] });
  const ledState = sim.ledStates[led.id];

  assert.ok(ledState);
  assert.equal(ledState.isLit, false);
  assert.equal(ledState.isShorted, true);
  assert.equal(ledState.status, "SHORTED");
});

// -----------------------------------------------------------------------------
// 8. Missing Current-Limiting Resistor & Overcurrent
// -----------------------------------------------------------------------------
test("8. Direct connection of LED without current-limiting resistor flags OVERCURRENT", () => {
  const ard = makeObj("ard_1", "arduino");
  const bb = makeObj("bb_1", "breadboard");
  // LED seated in e15 and e16
  const led = makeObj("led_1", "led", "Red LED", {
    forwardVoltage: 2.0,
    seated: { breadboardId: "bb_1", anodeHole: "e15", cathodeHole: "e16" }
  });
  // Direct wires without resistor: D13 -> a15 (anode), a16 -> GND.1 (cathode)
  const w1 = { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "D13" }, to: { objectId: "bb_1", terminal: "a15" } };
  const w2 = { id: "w2", type: "wire", from: { objectId: "bb_1", terminal: "a16" }, to: { objectId: "ard_1", terminal: "GND.1" } };

  const sim = createCircuitSimulation({ scene: [ard, bb, led], connections: [w1, w2] });
  const ledState = sim.ledStates[led.id];

  assert.ok(ledState);
  assert.equal(ledState.seriesResistanceOhms, 0);
  assert.equal(ledState.hasMissingResistor, true);
  assert.equal(ledState.isOvercurrent, true);
  assert.equal(ledState.status, "OVERCURRENT");
  assert.ok(ledState.currentMa > 100, `Expected clamped overcurrent > 100 mA, got ${ledState.currentMa} mA`);
  assert.ok(ledState.diagnostics.some(d => d.code === "ERR_SIM_MISSING_RESISTOR"));
});

// -----------------------------------------------------------------------------
// 9. Direct Power-to-Ground Short Circuit
// -----------------------------------------------------------------------------
test("9. Direct 5V to GND short trips virtual breaker and halts simulation", () => {
  const ard = makeObj("ard_1", "arduino");
  // Direct short wire between 5V and GND.1
  const shortWire = { id: "w_short", type: "wire", from: { objectId: "ard_1", terminal: "5V" }, to: { objectId: "ard_1", terminal: "GND.1" } };

  const sim = createCircuitSimulation({ scene: [ard], connections: [shortWire] });

  assert.equal(sim.hasShortCircuit, true);
  assert.equal(sim.powerGndShort, true);
  assert.equal(sim.summary.status, "SHORT_CIRCUIT_TRIPPED");
  assert.ok(sim.diagnostics.some(d => d.code === "ERR_SIM_POWER_GND_SHORT"));
});

// -----------------------------------------------------------------------------
// 10. Manual Pin Control & State Overrides
// -----------------------------------------------------------------------------
test("10. Manual pin control (setArduinoPin) overrides clock and updates circuit immediately", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const sim = createCircuitSimulation({ scene: plan.components, connections: plan.connections }, plan);
  const ledId = plan.components.find(c => c.type === "led").id;

  // Force LOW manually
  setArduinoPin(sim, "D13", "LOW");
  assert.equal(sim.pinStates.D13, "LOW");
  assert.equal(sim.ledStates[ledId].isLit, false);
  assert.equal(sim.ledStates[ledId].currentMa, 0);

  // Force HIGH manually
  setArduinoPin(sim, "D13", "HIGH");
  assert.equal(sim.pinStates.D13, "HIGH");
  assert.equal(sim.ledStates[ledId].isLit, true);
  assert.ok(sim.ledStates[ledId].currentMa > 13.0);
});

// -----------------------------------------------------------------------------
// 11. Simulation Control: Pause, Resume, Reset, and Summary
// -----------------------------------------------------------------------------
test("11. Simulation control functions (pause, resume, reset, getSimulationSummary)", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const sim = createCircuitSimulation({ scene: plan.components, connections: plan.connections }, plan);

  // Pause simulation clock
  pauseSimulation(sim);
  assert.equal(sim.isRunning, false);
  stepSimulation(sim, 1500); // Clock should not advance
  assert.equal(sim.timeMs, 0);

  // Resume simulation clock
  resumeSimulation(sim);
  assert.equal(sim.isRunning, true);
  stepSimulation(sim, 500);
  assert.equal(sim.timeMs, 500);

  // Reset simulation
  resetSimulation(sim);
  assert.equal(sim.timeMs, 0);
  assert.equal(sim.pinStates.D13, "HIGH");

  // Summary object structure
  const summary = getSimulationSummary(sim);
  assert.equal(summary.pin, "D13");
  assert.equal(summary.pinState, "HIGH");
  assert.equal(summary.activeLeds, 1);
  assert.equal(summary.litLeds, 1);
  assert.ok(summary.totalCurrentMa > 13.0);
  assert.equal(summary.leds.length, 1);
  assert.equal(summary.resistors.length, 1);
});

// -----------------------------------------------------------------------------
// 12. Constant DC Supply Rail Operation
// -----------------------------------------------------------------------------
test("12. LED circuit wired to constant 5V rail remains continuously illuminated", () => {
  const ard = makeObj("ard_1", "arduino");
  const bb = makeObj("bb_1", "breadboard");
  const res = makeObj("res_1", "resistor", "220Ω Resistor", {
    resistance: 220,
    seated: { breadboardId: "bb_1", holeA: "c10", holeB: "c15" }
  });
  const led = makeObj("led_1", "led", "Red LED", {
    forwardVoltage: 2.0,
    seated: { breadboardId: "bb_1", anodeHole: "e15", cathodeHole: "e16" }
  });
  // Connect 5V (constant supply) -> a10, and a16 -> GND.1
  const w1 = { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "5V" }, to: { objectId: "bb_1", terminal: "a10" } };
  const w2 = { id: "w2", type: "wire", from: { objectId: "bb_1", terminal: "a16" }, to: { objectId: "ard_1", terminal: "GND.1" } };

  const sim = createCircuitSimulation({ scene: [ard, bb, res, led], connections: [w1, w2] });

  assert.equal(sim.ledStates[led.id].isLit, true);
  assert.ok(sim.ledStates[led.id].currentMa > 13.0);

  // Step 2000 ms: since it's connected to fixed 5V, it stays ON continuously
  stepSimulation(sim, 2000);
  assert.equal(sim.ledStates[led.id].isLit, true);
  assert.ok(sim.ledStates[led.id].currentMa > 13.0);
});

