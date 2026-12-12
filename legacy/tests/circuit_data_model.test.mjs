// Automated test suite for Phase 1: Circuit Data Model
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  ARDUINO_UNO_PINS,
  normalizeArduinoPin,
  normalizeTerminalName,
  getAvailableTerminals,
  rotateEulerXYZ,
  getTerminalWorldPosition
} from "../src/circuit/pins.js";

import {
  parseResistance,
  formatResistance,
  getLedForwardVoltage,
  initializeElectricalProperties
} from "../src/circuit/properties.js";

import {
  validateConnection,
  pruneDanglingConnections,
  removeConnectionsForObject,
  resolveComponentReference,
  getFirstFreeTerminal,
  defaultWireColor,
  getConnectionWorldCoordinates
} from "../src/circuit/connections.js";

// Helper to make test scene objects
function makeTestObject(type, options = {}) {
  const defaults = {
    arduino: { name: "Arduino UNO R3", size: [0.0686, 0.0534, 0.014], material: "pcb" },
    resistor: { name: "Resistor", size: [0.01, 0.004, 0.004], material: "metal" },
    led: { name: "LED", size: [0.006, 0.006, 0.006], material: "plastic" }
  };
  const p = defaults[type] || defaults.resistor;
  return {
    id: options.id || `${type}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    name: options.name || p.name,
    position: options.position || [0, 0, 0],
    rotation: options.rotation || [0, 0, 0],
    size: options.size || p.size,
    material: options.material || p.material,
    color: options.color || "#94a3b8"
  };
}

// 1. Arduino Uno Pin Model Tests
test("Arduino Uno pin model includes all standard pins with verified attributes", () => {
  const expectedPins = [
    "D0", "D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8", "D9", "D10", "D11", "D12", "D13",
    "A0", "A1", "A2", "A3", "A4", "A5",
    "5V", "3V3", "GND.1", "GND.2", "GND.3", "VIN", "RESET", "AREF"
  ];

  for (const pinId of expectedPins) {
    const pin = ARDUINO_UNO_PINS[pinId];
    assert.ok(pin, `Pin ${pinId} must exist in ARDUINO_UNO_PINS`);
    assert.equal(pin.id, pinId);
    assert.equal(pin.localPosition.length, 3);
    assert.ok(Number.isFinite(pin.localPosition[0]));
    assert.ok(Number.isFinite(pin.localPosition[1]));
    assert.ok(Number.isFinite(pin.localPosition[2]));
  }

  // Verify the 160-mil (4.02 mm) gap between D7 and D8
  const d7 = ARDUINO_UNO_PINS.D7.localPosition;
  const d8 = ARDUINO_UNO_PINS.D8.localPosition;
  const gap = d7[0] - d8[0];
  assert.ok(Math.abs(gap - 0.00368) < 0.0005, `Gap between D8 and D7 should reflect the 160-mil offset (${gap})`);
});

test("Normalizes natural-language pin phrases accurately", () => {
  assert.equal(normalizeArduinoPin("pin 13"), "D13");
  assert.equal(normalizeArduinoPin("digital 13"), "D13");
  assert.equal(normalizeArduinoPin("d13"), "D13");
  assert.equal(normalizeArduinoPin("13"), "D13");
  assert.equal(normalizeArduinoPin("pin A0"), "A0");
  assert.equal(normalizeArduinoPin("analog 3"), "A3");
  assert.equal(normalizeArduinoPin("5v"), "5V");
  assert.equal(normalizeArduinoPin("3.3v"), "3V3");
  assert.equal(normalizeArduinoPin("ground"), "GND.1");
  assert.equal(normalizeArduinoPin("gnd"), "GND.1");
  assert.equal(normalizeArduinoPin("reset"), "RESET");
  assert.equal(normalizeArduinoPin("aref"), "AREF");
  assert.equal(normalizeArduinoPin("pin 99"), null);
});

// 2. Component Terminals and Normalization
test("Component terminal definitions and normalization", () => {
  assert.equal(normalizeTerminalName("resistor", "terminal 1"), "1");
  assert.equal(normalizeTerminalName("resistor", "t1"), "1");
  assert.equal(normalizeTerminalName("resistor", "left"), "1");
  assert.equal(normalizeTerminalName("resistor", "one terminal"), "1");
  assert.equal(normalizeTerminalName("resistor", "other terminal"), "2");
  assert.equal(normalizeTerminalName("resistor", "second"), "2");

  assert.equal(normalizeTerminalName("led", "anode"), "anode");
  assert.equal(normalizeTerminalName("led", "positive"), "anode");
  assert.equal(normalizeTerminalName("led", "+"), "anode");
  assert.equal(normalizeTerminalName("led", "long lead"), "anode");
  assert.equal(normalizeTerminalName("led", "cathode"), "cathode");
  assert.equal(normalizeTerminalName("led", "neg"), "cathode");
  assert.equal(normalizeTerminalName("led", "-"), "cathode");
  assert.equal(normalizeTerminalName("led", "short lead"), "cathode");
});

// 3. World Coordinate Calculations & Transforms
test("Terminal world positions update accurately across translations and Euler rotations", () => {
  const arduino = makeTestObject("arduino", { position: [0.1, -0.2, 0.05] });
  const pin13Pos = getTerminalWorldPosition(arduino, "D13");
  assert.ok(pin13Pos);

  const localD13 = ARDUINO_UNO_PINS.D13.localPosition;
  assert.ok(Math.abs(pin13Pos[0] - (0.1 + localD13[0])) < 1e-6);
  assert.ok(Math.abs(pin13Pos[1] - (-0.2 + localD13[1])) < 1e-6);
  assert.ok(Math.abs(pin13Pos[2] - (0.05 + localD13[2])) < 1e-6);

  // Rotate Arduino 90 degrees around Z axis (rz = Math.PI / 2)
  const rotatedArduino = makeTestObject("arduino", {
    position: [0, 0, 0],
    rotation: [0, 0, Math.PI / 2]
  });
  const rotD13 = getTerminalWorldPosition(rotatedArduino, "D13");
  // [x, y, z] rotated 90 deg around Z becomes [-y, x, z]
  assert.ok(Math.abs(rotD13[0] - (-localD13[1])) < 1e-5);
  assert.ok(Math.abs(rotD13[1] - localD13[0]) < 1e-5);
  assert.ok(Math.abs(rotD13[2] - localD13[2]) < 1e-5);
});

// 4. Electrical Properties Parsing
test("Electrical properties parsing and assignment", () => {
  assert.deepEqual(parseResistance("220 ohm"), { resistance: 220, formatted: "220 Ω" });
  assert.deepEqual(parseResistance("220-ohm"), { resistance: 220, formatted: "220 Ω" });
  assert.deepEqual(parseResistance("220Ω"), { resistance: 220, formatted: "220 Ω" });
  assert.deepEqual(parseResistance("10k"), { resistance: 10000, formatted: "10 kΩ" });
  assert.deepEqual(parseResistance("4k7"), { resistance: 4700, formatted: "4.7 kΩ" });
  assert.deepEqual(parseResistance("1M"), { resistance: 1000000, formatted: "1 MΩ" });
  assert.equal(parseResistance("invalid text"), null);

  assert.equal(getLedForwardVoltage("red"), 2.0);
  assert.equal(getLedForwardVoltage("blue"), 3.0);
  assert.equal(getLedForwardVoltage("green"), 2.2);

  const resistor = makeTestObject("resistor");
  const initializedResistor = initializeElectricalProperties(resistor, "10k ohm");
  assert.equal(initializedResistor.resistance, 10000);
  assert.equal(initializedResistor.value, "10 kΩ");

  const led = makeTestObject("led", { color: "#22c55e" });
  const initializedLed = initializeElectricalProperties(led);
  assert.equal(initializedLed.forwardVoltage, 2.2);
});

// 5. Connection Validation & Integrity Tests
test("Validates proper connections and assigns intuitive wire colors", () => {
  const arduino = makeTestObject("arduino", { id: "uno" });
  const resistor = makeTestObject("resistor", { id: "r1" });
  const scene = [arduino, resistor];

  const result = validateConnection(
    { from: { objectId: "uno", terminal: "D13" }, to: { objectId: "r1", terminal: "1" } },
    scene
  );

  assert.ok(result.valid);
  assert.ok(result.connection);
  assert.equal(result.connection.from.objectId, "uno");
  assert.equal(result.connection.from.terminal, "D13");
  assert.equal(result.connection.to.objectId, "r1");
  assert.equal(result.connection.to.terminal, "1");
  assert.equal(result.connection.color, "#eab308"); // Yellow for D13
});

test("Rejects nonexistent components, invalid pins, duplicate connections, and self-loops", () => {
  const arduino = makeTestObject("arduino", { id: "uno" });
  const resistor = makeTestObject("resistor", { id: "r1" });
  const scene = [arduino, resistor];

  // Missing component
  const missing = validateConnection(
    { from: { objectId: "uno", terminal: "D13" }, to: { objectId: "nonexistent", terminal: "1" } },
    scene
  );
  assert.equal(missing.valid, false);
  assert.match(missing.error, /not found/);

  // Invalid pin
  const invalidPin = validateConnection(
    { from: { objectId: "uno", terminal: "PIN_99" }, to: { objectId: "r1", terminal: "1" } },
    scene
  );
  assert.equal(invalidPin.valid, false);
  assert.match(invalidPin.error, /Invalid terminal/);

  // Self connection
  const selfConn = validateConnection(
    { from: { objectId: "r1", terminal: "1" }, to: { objectId: "r1", terminal: "1" } },
    scene
  );
  assert.equal(selfConn.valid, false);
  assert.match(selfConn.error, /Cannot connect a terminal to itself/);

  // Duplicate connection (reverse direction test)
  const existing = [
    { id: "c1", from: { objectId: "uno", terminal: "D13" }, to: { objectId: "r1", terminal: "1" } }
  ];
  const duplicate = validateConnection(
    { from: { objectId: "r1", terminal: "1" }, to: { objectId: "uno", terminal: "D13" } },
    scene,
    existing
  );
  assert.equal(duplicate.valid, false);
  assert.match(duplicate.error, /already connected/);
});

// 6. Ambiguity Resolution & Selection-Aware References
test("Resolves components from natural language queries and flags ambiguous references", () => {
  const uno = makeTestObject("arduino", { id: "uno_1", name: "Arduino UNO R3" });
  const r1 = makeTestObject("resistor", { id: "r1", name: "Resistor 1" });
  const r2 = makeTestObject("resistor", { id: "r2", name: "Resistor 2" });
  const led = makeTestObject("led", { id: "led_1", name: "Status LED" });
  const scene = [uno, r1, r2, led];

  // Explicit type with single instance in scene
  const unoRes = resolveComponentReference("connect to the board", scene);
  assert.ok(unoRes.ok);
  assert.equal(unoRes.object.id, "uno_1");

  const ledRes = resolveComponentReference("the led", scene);
  assert.ok(ledRes.ok);
  assert.equal(ledRes.object.id, "led_1");

  // Ambiguous: multiple resistors without selection
  const ambigRes = resolveComponentReference("connect to the resistor", scene, null);
  assert.equal(ambigRes.ok, false);
  assert.match(ambigRes.error, /Multiple resistors found/);

  // Disambiguation via active selection
  const selectedRes = resolveComponentReference("the resistor", scene, "r2");
  assert.ok(selectedRes.ok);
  assert.equal(selectedRes.object.id, "r2");

  // Disambiguation via pronoun ("it")
  const pronounRes = resolveComponentReference("connect it", scene, "r1");
  assert.ok(pronounRes.ok);
  assert.equal(pronounRes.object.id, "r1");

  // Disambiguation via numbered name ("resistor 1")
  const numRes = resolveComponentReference("resistor 1", scene);
  assert.ok(numRes.ok);
  assert.equal(numRes.object.id, "r1");
});

// 7. Pruning Dangling Connections
test("Prunes connections when components are removed", () => {
  const connections = [
    { id: "c1", from: { objectId: "uno", terminal: "D13" }, to: { objectId: "r1", terminal: "1" } },
    { id: "c2", from: { objectId: "r1", terminal: "2" }, to: { objectId: "led", terminal: "anode" } }
  ];
  const sceneAfterR1Delete = [
    makeTestObject("arduino", { id: "uno" }),
    makeTestObject("led", { id: "led" })
  ];

  const pruned = pruneDanglingConnections(connections, sceneAfterR1Delete);
  assert.equal(pruned.length, 0); // Both c1 and c2 depended on r1
});

