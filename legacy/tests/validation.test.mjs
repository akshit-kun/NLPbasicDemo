import test from "node:test";
import assert from "node:assert/strict";
import { validateCircuit } from "../src/circuit/validation.js";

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

// ----------------------------------------------------
// STRUCTURAL VALIDATION TESTS
// ----------------------------------------------------
test("1. Unknown component references are reported as errors", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const wire = {
    id: "wire_bad",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "nonexistent_comp", terminal: "1" }
  };

  const res = validateCircuit({ scene: [ard, wire] });
  assert.equal(res.valid, false, "Circuit with missing component must be invalid");
  assert.equal(res.hasErrors, true);
  const err = res.findings.find(f => f.code === "ERR_MISSING_COMPONENT");
  assert.ok(err, "Must report ERR_MISSING_COMPONENT");
  assert.equal(err.severity, "error");
});

test("2. Invalid terminal references are reported as errors", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const res = makeObj("res_1", "resistor", "Resistor");
  const wire = {
    id: "wire_bad_term",
    type: "wire",
    from: { objectId: "ard_1", terminal: "PIN_999" }, // Invalid Arduino pin
    to: { objectId: "res_1", terminal: "1" }
  };

  const validation = validateCircuit({ scene: [ard, res, wire] });
  assert.equal(validation.valid, false);
  const err = validation.findings.find(f => f.code === "ERR_INVALID_TERMINAL");
  assert.ok(err, "Must report ERR_INVALID_TERMINAL for PIN_999");
  assert.equal(err.severity, "error");
});

test("3. Malformed wires without endpoints are reported as errors", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const wire = {
    id: "wire_malformed",
    type: "wire",
    from: null,
    to: null
  };

  const res = validateCircuit({ scene: [ard, wire] });
  assert.equal(res.valid, false);
  assert.ok(res.findings.some(f => f.code === "ERR_MALFORMED_WIRE"));
});

test("4. Existing valid wires produce no structural errors", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const wire = {
    id: "wire_valid",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "bb_1", terminal: "a15" }
  };

  const res = validateCircuit({ scene: [ard, bb, wire] }, { profile: "structural" });
  assert.equal(res.valid, true);
  assert.equal(res.hasErrors, false);
  assert.equal(res.summary.errorCount, 0);
});

test("5. Self-loop on same terminal and duplicate wires are detected", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const res = makeObj("res_1", "resistor", "Resistor");

  const selfWire = {
    id: "wire_self",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "ard_1", terminal: "D13" }
  };

  const dupWire1 = {
    id: "wire_dup1",
    type: "wire",
    from: { objectId: "ard_1", terminal: "5V" },
    to: { objectId: "res_1", terminal: "1" }
  };
  const dupWire2 = {
    id: "wire_dup2",
    type: "wire",
    from: { objectId: "res_1", terminal: "1" },
    to: { objectId: "ard_1", terminal: "5V" }
  };

  const validation = validateCircuit({ scene: [ard, res, selfWire, dupWire1, dupWire2] });
  assert.ok(validation.findings.some(f => f.code === "ERR_SELF_LOOP"));
  assert.ok(validation.findings.some(f => f.code === "ERR_DUPLICATE_WIRE"));
});

test("6. Breadboard same-strip jumper is detected as redundant self-loop without false missing-node errors", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  // a15 to c15 are already on row_15_top
  const redundantWire = {
    id: "wire_redundant",
    type: "wire",
    from: { objectId: "bb_1", terminal: "a15" },
    to: { objectId: "bb_1", terminal: "c15" }
  };

  const res = validateCircuit({ scene: [bb, redundantWire] });
  const selfLoop = res.findings.find(f => f.code === "ERR_SELF_LOOP");
  assert.ok(selfLoop, "Must identify same-strip breadboard wire as self-loop");
  assert.equal(res.findings.some(f => f.code === "ERR_INVALID_TERMINAL"), false);
});

// ----------------------------------------------------
// ELECTRICAL VALIDATION TESTS
// ----------------------------------------------------
test("7. Unconnected resistor findings are generated according to selected profile", () => {
  const res = makeObj("res_1", "resistor", "Resistor 220");

  // In "circuit" profile, unused resistor is reported as info
  const resCircuit = validateCircuit({ scene: [res] }, { profile: "circuit" });
  assert.equal(resCircuit.valid, true);
  assert.ok(resCircuit.findings.some(f => f.code === "WARN_UNCONNECTED_RESISTOR" && f.severity === "info"));

  // In "strict" profile, unused resistor is reported as warning
  const resStrict = validateCircuit({ scene: [res] }, { profile: "strict" });
  assert.ok(resStrict.findings.some(f => f.code === "WARN_UNCONNECTED_RESISTOR" && f.severity === "warning"));
});

test("8. Partially connected LEDs are reported as warnings", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const led = makeObj("led_1", "led", "LED Red");

  // Only anode connected to Arduino D13; cathode is floating
  const wire = {
    id: "w_anode",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "led_1", terminal: "anode" }
  };

  const res = validateCircuit({ scene: [ard, led, wire] });
  assert.equal(res.hasWarnings, true);
  const warn = res.findings.find(f => f.code === "WARN_PARTIAL_LED");
  assert.ok(warn, "Must report partially connected LED");
  assert.equal(warn.severity, "warning");
  assert.ok(warn.message.includes("cathode"));
});

test("9. LEDs with both terminals connected to the same net are flagged as suspicious", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const led = makeObj("led_1", "led", "LED Red");

  // Anode into a10, Cathode into b10 (same row 10 strip)
  const w1 = { id: "w1", type: "wire", from: { objectId: "led_1", terminal: "anode" }, to: { objectId: "bb_1", terminal: "a10" } };
  const w2 = { id: "w2", type: "wire", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "bb_1", terminal: "b10" } };

  const res = validateCircuit({ scene: [bb, led, w1, w2] });
  const shorted = res.findings.find(f => f.code === "WARN_SHORTED_LED");
  assert.ok(shorted, "Must flag shorted LED");
  assert.equal(shorted.severity, "warning");
});

test("10. A supported current-limiting resistor in series prevents the direct-supply LED warning", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const res = makeObj("res_1", "resistor", "Resistor 220");
  const led = makeObj("led_1", "led", "LED Red");

  // Correct circuit: Arduino 5V -> Resistor 1, Resistor 2 -> Breadboard a15, LED Anode -> Breadboard b15, LED Cathode -> Arduino GND
  const wires = [
    { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "5V" }, to: { objectId: "res_1", terminal: "1" } },
    { id: "w2", type: "wire", from: { objectId: "res_1", terminal: "2" }, to: { objectId: "bb_1", terminal: "a15" } },
    { id: "w3", type: "wire", from: { objectId: "bb_1", terminal: "b15" }, to: { objectId: "led_1", terminal: "anode" } },
    { id: "w4", type: "wire", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "ard_1", terminal: "GND.1" } }
  ];

  const validation = validateCircuit({ scene: [ard, bb, res, led, ...wires] });
  assert.equal(validation.valid, true, "Proper LED with series resistor must be valid");
  assert.equal(validation.findings.some(f => f.code === "WARN_LED_NO_RESISTOR"), false, "Must not flag LED when protected by series resistor");
});

test("11. Direct connection of LED across 5V and GND without resistor triggers WARN_LED_NO_RESISTOR", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const led = makeObj("led_1", "led", "LED Red");

  // Danger circuit: 5V directly to anode, GND directly to cathode
  const wires = [
    { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "5V" }, to: { objectId: "led_1", terminal: "anode" } },
    { id: "w2", type: "wire", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "ard_1", terminal: "GND.1" } }
  ];

  const res = validateCircuit({ scene: [ard, led, ...wires] });
  const noResWarn = res.findings.find(f => f.code === "WARN_LED_NO_RESISTOR");
  assert.ok(noResWarn, "Must warn about LED connected directly to supply without resistor");
  assert.equal(noResWarn.severity, "warning");
});

test("12. Direct short between Arduino 5V and GND triggers ERR_POWER_GND_SHORT", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const deadShortWire = {
    id: "w_short",
    type: "wire",
    from: { objectId: "ard_1", terminal: "5V" },
    to: { objectId: "ard_1", terminal: "GND.1" }
  };

  const res = validateCircuit({ scene: [ard, deadShortWire] });
  assert.equal(res.valid, false);
  const pwrGndShort = res.findings.find(f => f.code === "ERR_POWER_GND_SHORT");
  assert.ok(pwrGndShort, "Must detect direct power-to-ground short");
  assert.equal(pwrGndShort.severity, "error");
});

test("13. Unused Arduino pins do not generate false positive errors", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const res = validateCircuit({ scene: [ard] });
  assert.equal(res.valid, true, "Arduino with unused pins is valid");
  assert.equal(res.hasErrors, false);
  assert.equal(res.findings.filter(f => f.severity === "error").length, 0);
});

test("14. Breadboard power rails are not assumed to have power without explicit connection", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const graph = validateCircuit({ scene: [bb] }).graph;

  const topPlusNet = graph.nets.get(graph.terminalToNet.get("bb_1:tp1"));
  assert.equal(topPlusNet.isSupply, false, "Breadboard top plus rail must not be assumed to have power");

  const botMinusNet = graph.nets.get(graph.terminalToNet.get("bb_1:bm1"));
  assert.equal(botMinusNet.isGround, false, "Breadboard minus rail must not be assumed to be grounded");
});

test("15. Running validation does not mutate the circuit and produces consistent results", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const led = makeObj("led_1", "led", "LED");
  const wire = { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "D13" }, to: { objectId: "led_1", terminal: "anode" } };

  const circuit = { scene: [ard, led, wire] };
  const snapshotBefore = JSON.stringify(circuit);

  const r1 = validateCircuit(circuit);
  const r2 = validateCircuit(circuit);

  const snapshotAfter = JSON.stringify(circuit);
  assert.equal(snapshotBefore, snapshotAfter, "Validation must not mutate circuit");
  assert.equal(r1.valid, r2.valid);
  assert.equal(r1.findings.length, r2.findings.length);
  assert.deepEqual(r1.findings.map(f => f.code), r2.findings.map(f => f.code));
});

