import test from "node:test";
import assert from "node:assert/strict";

import {
  isCircuitBuildCommand,
  isCircuitModifyCommand,
  planCircuit,
  modifyCircuitPlan,
  generateArduinoSketch,
  DEFAULT_CIRCUIT_PARAMS
} from "../src/circuit/planner.js";

import { validateCircuit } from "../src/circuit/validation.js";
import { interpretCommand } from "../src/nlp.js";

// Helper: create mock object generator
function mockMakeObject(type, props = {}) {
  return {
    id: props.id || `${type}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    name: props.name || type,
    position: props.position || [0, 0, 0],
    rotation: props.rotation || [0, 0, 0],
    size: props.size || [0.01, 0.01, 0.01],
    ...props
  };
}

// -----------------------------------------------------------------------------
// 1. Command Detection and Natural-Language Classification
// -----------------------------------------------------------------------------
test("1. Natural-language circuit build and modify command detection", () => {
  // Build commands
  assert.equal(isCircuitBuildCommand("Build a blinking LED circuit."), true);
  assert.equal(isCircuitBuildCommand("make a blinking led"), true);
  assert.equal(isCircuitBuildCommand("create a blinking led circuit"), true);
  assert.equal(isCircuitBuildCommand("wire an led to blink"), true);
  assert.equal(isCircuitBuildCommand("design a simple led circuit"), true);

  // Non-circuit commands must NOT trigger circuit build
  assert.equal(isCircuitBuildCommand("create an led"), false);
  assert.equal(isCircuitBuildCommand("add an arduino"), false);
  assert.equal(isCircuitBuildCommand("create a 120 cm table"), false);
  assert.equal(isCircuitBuildCommand("make the chair red"), false);
  assert.equal(isCircuitBuildCommand("undo"), false);

  // Modify commands
  assert.equal(isCircuitModifyCommand("blink faster"), true);
  assert.equal(isCircuitModifyCommand("make it blink faster"), true);
  assert.equal(isCircuitModifyCommand("blink slower"), true);
  assert.equal(isCircuitModifyCommand("blink every second"), true);
  assert.equal(isCircuitModifyCommand("blink every 500 ms"), true);
  assert.equal(isCircuitModifyCommand("add a push button"), true);
  assert.equal(isCircuitModifyCommand("connect a push button"), true);
});

// -----------------------------------------------------------------------------
// 2. Structured Circuit Plan Generation for Blinking LED
// -----------------------------------------------------------------------------
test("2. planCircuit generates complete structured circuit plan for 'Build a blinking LED circuit.'", () => {
  const plan = planCircuit("Build a blinking LED circuit.");

  assert.equal(plan.valid, true);
  assert.equal(plan.intent, "build_blinking_led");
  assert.equal(plan.template, "blinking_led");

  // Component requirements
  assert.equal(plan.components.length, 4, "Must specify Arduino, breadboard, resistor, and LED");
  const compTypes = plan.components.map(c => c.type);
  assert.ok(compTypes.includes("arduino"), "Must include Arduino");
  assert.ok(compTypes.includes("breadboard"), "Must include breadboard");
  assert.ok(compTypes.includes("resistor"), "Must include resistor");
  assert.ok(compTypes.includes("led"), "Must include LED");

  // Electrical parameters
  assert.equal(plan.parameters.pin, "D13");
  assert.equal(plan.parameters.pinNumber, 13);
  assert.equal(plan.parameters.delayMs, 1000);
  assert.equal(plan.parameters.resistorOhms, 220);

  // Seated Resistor definition
  const res = plan.components.find(c => c.type === "resistor");
  assert.ok(res.seated, "Resistor must have seated breadboard descriptor");
  assert.equal(res.seated.holeA, "c10");
  assert.equal(res.seated.holeB, "c15");

  // Seated LED definition
  const led = plan.components.find(c => c.type === "led");
  assert.ok(led.seated, "LED must have seated breadboard descriptor");
  assert.equal(led.seated.anodeHole, "e15");
  assert.equal(led.seated.cathodeHole, "e16");

  // Wire connections: exactly 2 jumper wires establishing a verified closed loop via breadboard physical insertion
  // (1) Arduino D13 -> Breadboard a10 (wire_d13_bb)
  // (2) Breadboard a16 -> Arduino GND.1 (wire_bb_gnd)
  // Both passive components (Resistor and LED) are seated directly into breadboard holes.
  assert.equal(plan.connections.length, 2, "Must have exactly 2 jumper wire connections");

  // W1: D13 -> Breadboard a10
  assert.equal(plan.connections[0].from.terminal, "D13");
  assert.equal(plan.connections[0].to.terminal, "a10");

  // W2: Breadboard a16 -> Arduino GND.1
  assert.equal(plan.connections[1].from.terminal, "a16");
  assert.equal(plan.connections[1].to.terminal, "GND.1");

  // Arduino firmware sketch matches plan
  assert.ok(plan.code.includes("const int LED_PIN = 13;"));
  assert.ok(plan.code.includes("const int BLINK_DELAY = 1000;"));
  assert.ok(plan.code.includes("pinMode(LED_PIN, OUTPUT);"));
  assert.ok(plan.code.includes("digitalWrite(LED_PIN, HIGH);"));
  assert.ok(plan.code.includes("digitalWrite(LED_PIN, LOW);"));
});

// -----------------------------------------------------------------------------
// 3. Electrical Validation of the Planned Circuit
// -----------------------------------------------------------------------------
test("3. Planned blinking LED circuit passes electrical validation with 0 errors and 0 warnings", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  assert.equal(plan.valid, true);

  // Build scene and wires as main.jsx would assemble them
  const scene = [
    ...plan.components,
    ...plan.connections.map(c => ({
      id: c.id,
      type: "wire",
      name: c.name,
      color: c.color,
      from: c.from,
      to: c.to
    }))
  ];

  const validation = validateCircuit({ scene }, { profile: "circuit" });
  assert.equal(validation.valid, true, "Planned circuit must be 100% valid");
  assert.equal(validation.hasErrors, false, "Must have 0 errors");
  assert.equal(validation.summary.errorCount, 0);
  assert.equal(validation.summary.warningCount, 0, "Must have 0 warnings (resistor protects LED)");
  assert.ok(validation.findings.some(f => f.code === "INFO_CIRCUIT_OK"));
});

// -----------------------------------------------------------------------------
// 4. Custom Parameter Extraction (Pin, Timing, Resistor Value)
// -----------------------------------------------------------------------------
test("4. Custom parameters (pin, delay, resistor) are parsed and propagated to code & wires", () => {
  const plan = planCircuit("Build a blinking LED circuit on pin 9 with 500 ms delay and 330 ohm resistor");

  assert.equal(plan.valid, true);
  assert.equal(plan.parameters.pin, "D9");
  assert.equal(plan.parameters.pinNumber, 9);
  assert.equal(plan.parameters.delayMs, 500);
  assert.equal(plan.parameters.resistorOhms, 330);

  // Wire 1 must connect D9 (not D13)
  assert.equal(plan.connections[0].from.terminal, "D9");

  // Code must specify pin 9 and 500ms delay
  assert.ok(plan.code.includes("const int LED_PIN = 9;"));
  assert.ok(plan.code.includes("const int BLINK_DELAY = 500;"));
  assert.ok(plan.code.includes("330Ω"));
});

// -----------------------------------------------------------------------------
// 5. Rejection and Clarification of Unsupported or Ambiguous Requests
// -----------------------------------------------------------------------------
test("5. Rejects unsupported circuits and requests clarification for ambiguous inputs", () => {
  // Unsupported circuits
  const unsupported1 = planCircuit("Build a quantum processor circuit");
  assert.equal(unsupported1.valid, false);
  assert.equal(unsupported1.unsupported, true);
  assert.ok(unsupported1.error.includes("quantum"));

  const unsupported2 = planCircuit("Build an FM radio transmitter");
  assert.equal(unsupported2.valid, false);
  assert.equal(unsupported2.unsupported, true);
  assert.ok(unsupported2.error.includes("radio"));

  // Ambiguous inputs
  const ambiguous = planCircuit("Build a circuit");
  assert.equal(ambiguous.valid, false);
  assert.equal(ambiguous.clarificationNeeded, true);
  assert.ok(ambiguous.error.includes("specify the circuit type"));
});

// -----------------------------------------------------------------------------
// 6. Component Reuse Behavior
// -----------------------------------------------------------------------------
test("6. Reuses existing Arduino and breadboard instances from the scene", () => {
  const existingScene = [
    {
      id: "my_custom_uno",
      type: "arduino",
      name: "Existing Uno",
      position: [-0.05, 0.01, 0.007],
      size: [0.0686, 0.0534, 0.014]
    },
    {
      id: "my_custom_bb",
      type: "breadboard",
      name: "Existing Breadboard",
      position: [0.06, 0.02, 0.0045],
      size: [0.082, 0.054, 0.009]
    }
  ];

  const plan = planCircuit("Build a blinking LED circuit.", existingScene);
  assert.equal(plan.valid, true);

  const ardComp = plan.components.find(c => c.type === "arduino");
  const bbComp = plan.components.find(c => c.type === "breadboard");

  assert.equal(ardComp.id, "my_custom_uno", "Must reuse existing Arduino ID");
  assert.equal(ardComp.reused, true);
  assert.equal(bbComp.id, "my_custom_bb", "Must reuse existing Breadboard ID");
  assert.equal(bbComp.reused, true);

  // Wire endpoints must link to the reused component IDs
  assert.equal(plan.connections[0].from.objectId, "my_custom_uno");
  assert.equal(plan.connections[0].to.objectId, "my_custom_bb");
  assert.equal(plan.connections[1].from.objectId, "my_custom_bb");
  assert.equal(plan.connections[1].to.objectId, "my_custom_uno");
});

// -----------------------------------------------------------------------------
// 7. Conversational Follow-Up: "Make it blink faster"
// -----------------------------------------------------------------------------
test("7. Conversational edit: 'Make it blink faster' reduces delay and updates sketch", () => {
  const initialPlan = planCircuit("Build a blinking LED circuit.");
  const circuitState = {
    plan: initialPlan,
    parameters: { ...initialPlan.parameters }
  };

  const mod = modifyCircuitPlan("Make it blink faster", initialPlan.components, circuitState);
  assert.equal(mod.valid, true);
  assert.equal(mod.kind, "timing");
  assert.ok(mod.parameters.delayMs < 1000, "Delay must be faster than 1000ms");
  assert.equal(mod.parameters.delayMs, 250);
  assert.ok(mod.code.includes("const int BLINK_DELAY = 250;"));
  assert.ok(mod.message.includes("faster"));
});

// -----------------------------------------------------------------------------
// 8. Conversational Follow-Up: "Make it blink every second"
// -----------------------------------------------------------------------------
test("8. Conversational edit: 'Make it blink every second' updates delay to 1000ms", () => {
  const circuitState = {
    parameters: { pin: "D13", pinNumber: 13, delayMs: 250, resistorOhms: 220 }
  };

  const mod = modifyCircuitPlan("Make it blink every second", [], circuitState);
  assert.equal(mod.valid, true);
  assert.equal(mod.kind, "timing");
  assert.equal(mod.parameters.delayMs, 1000);
  assert.ok(mod.code.includes("const int BLINK_DELAY = 1000;"));
});

// -----------------------------------------------------------------------------
// 9. Conversational Follow-Up: "Add a push button"
// -----------------------------------------------------------------------------
test("9. Conversational edit: 'Add a push button' adds button, wiring, and input logic", () => {
  const initialPlan = planCircuit("Build a blinking LED circuit.");
  const circuitState = {
    plan: initialPlan,
    parameters: { ...initialPlan.parameters }
  };

  const mod = modifyCircuitPlan("Add a push button", initialPlan.components, circuitState);
  assert.equal(mod.valid, true);
  assert.equal(mod.kind, "add_button");
  assert.equal(mod.parameters.hasButton, true);
  assert.equal(mod.parameters.buttonPin, "D2");

  // New components and wires
  assert.equal(mod.newComponents.length, 1);
  assert.equal(mod.newComponents[0].type, "button");
  assert.equal(mod.newWires.length, 2);

  // Wires connect Arduino D2 to Button 1, and Button 2 to Arduino GND.2
  const wirePin = mod.newWires.find(w => w.from.terminal === "D2");
  const wireGnd = mod.newWires.find(w => w.to.terminal === "GND.2");
  assert.ok(wirePin, "Must wire D2 to button");
  assert.ok(wireGnd, "Must wire button to GND.2");

  // Code includes button initialization and read
  assert.ok(mod.code.includes("const int BUTTON_PIN = 2;"));
  assert.ok(mod.code.includes("pinMode(BUTTON_PIN, INPUT_PULLUP);"));
  assert.ok(mod.code.includes("digitalRead(BUTTON_PIN)"));

  // Full circuit with button must validate
  const fullScene = [
    ...initialPlan.components,
    ...mod.newComponents,
    ...initialPlan.connections.map(c => ({ id: c.id, type: "wire", from: c.from, to: c.to })),
    ...mod.newWires.map(w => ({ id: w.id, type: "wire", from: w.from, to: w.to }))
  ];

  const val = validateCircuit({ scene: fullScene }, { profile: "circuit" });
  assert.equal(val.valid, true);
  assert.equal(val.hasErrors, false);
});

// -----------------------------------------------------------------------------
// 10. End-to-End NLP Integration in interpretCommand
// -----------------------------------------------------------------------------
test("10. interpretCommand routes natural-language circuit builder instructions", () => {
  // 1. Initial build
  const r1 = interpretCommand("Build a blinking LED circuit.", [], mockMakeObject);
  assert.equal(r1.kind, "build_circuit");
  assert.ok(r1.plan);
  assert.equal(r1.plan.parameters.pin, "D13");

  // 2. Follow-up modification: faster
  const r2 = interpretCommand("Make it blink faster.", [], mockMakeObject, {
    circuitState: { parameters: r1.plan.parameters }
  });
  assert.equal(r2.kind, "modify_circuit");
  assert.equal(r2.modification.parameters.delayMs, 250);

  // 3. Follow-up modification: add push button
  const r3 = interpretCommand("Add a push button.", r1.plan.components, mockMakeObject, {
    circuitState: { parameters: r1.plan.parameters }
  });
  assert.equal(r3.kind, "modify_circuit");
  assert.equal(r3.modification.kind, "add_button");

  // 4. Non-circuit commands still work normally
  const rTable = interpretCommand("Create a wooden table 120 cm wide", [], mockMakeObject);
  assert.equal(rTable.kind, "create");
  assert.equal(rTable.object.type, "table");
});

