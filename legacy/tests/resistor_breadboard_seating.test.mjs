// Resistor Breadboard Physical Seating, Transform, Connectivity, and Natural-Language Tests
import test from "node:test";
import assert from "node:assert/strict";

import {
  getSeatedResistorTransform,
  findNearestBreadboardResistorSpan,
  getTerminalWorldPosition,
  getSeatedLedTransform,
  BREADBOARD_TERMINALS
} from "../src/circuit/pins.js";

import { planCircuit } from "../src/circuit/planner.js";
import { buildConnectivityGraph, formatTerminalKey } from "../src/circuit/connectivity.js";
import { validateCircuit } from "../src/circuit/validation.js";
import {
  isModificationCommand,
  planComponentMovement,
  planWireRouting,
  planCircuitModification
} from "../src/circuit/modificationPlanner.js";

const mockBreadboard = {
  id: "breadboard_1",
  type: "breadboard",
  name: "Half-Size Breadboard",
  position: [0.05, 0, 0],
  rotation: [0, 0, 0],
  size: [0.082, 0.054, 0.009]
};

// -----------------------------------------------------------------------------
// 1. Resistor Seated Transform Computation
// -----------------------------------------------------------------------------
test("1. getSeatedResistorTransform computes exact position, rotation, and 5-row span", () => {
  const transform = getSeatedResistorTransform("c10", "c15", mockBreadboard);
  assert.ok(transform, "Transform must be computed");

  const posC10 = getTerminalWorldPosition(mockBreadboard, "c10");
  const posC15 = getTerminalWorldPosition(mockBreadboard, "c15");

  // Center X and Y must be exactly halfway between c10 and c15
  const expectedCenterX = (posC10[0] + posC15[0]) / 2;
  const expectedCenterY = (posC10[1] + posC15[1]) / 2;
  assert.equal(Math.abs(transform.position[0] - expectedCenterX) < 0.0001, true);
  assert.equal(Math.abs(transform.position[1] - expectedCenterY) < 0.0001, true);

  // Span must be 5 pitch intervals = 5 * 0.00254 = 0.0127m
  assert.equal(Math.abs(transform.size[0] - 0.0127) < 0.0001, true);

  // Body must be elevated above breadboard face
  const bbTopZ = posC10[2];
  assert.ok(transform.position[2] > bbTopZ, "Resistor center Z must be above breadboard face");
});

// -----------------------------------------------------------------------------
// 2. Resistor Lead World Alignment with Breadboard Holes
// -----------------------------------------------------------------------------
test("2. Resistor lead tips align with breadboard holes c10 and c15 with 0 deviation", () => {
  const transform = getSeatedResistorTransform("c10", "c15", mockBreadboard);
  const resistorObj = {
    id: "resistor_1",
    type: "resistor",
    seated: { breadboardId: mockBreadboard.id, holeA: "c10", holeB: "c15" },
    position: transform.position,
    rotation: transform.rotation,
    size: transform.size
  };

  const lead1Pos = getTerminalWorldPosition(resistorObj, "1");
  const lead2Pos = getTerminalWorldPosition(resistorObj, "2");
  const hole1Pos = getTerminalWorldPosition(mockBreadboard, "c10");
  const hole2Pos = getTerminalWorldPosition(mockBreadboard, "c15");

  // Horizontal lead alignment deviation must be 0
  const dev1X = Math.abs(lead1Pos[0] - hole1Pos[0]);
  const dev1Y = Math.abs(lead1Pos[1] - hole1Pos[1]);
  const dev2X = Math.abs(lead2Pos[0] - hole2Pos[0]);
  const dev2Y = Math.abs(lead2Pos[1] - hole2Pos[1]);

  assert.ok(dev1X < 0.00005, `Lead 1 X deviation ${dev1X} must be negligible`);
  assert.ok(dev1Y < 0.00005, `Lead 1 Y deviation ${dev1Y} must be negligible`);
  assert.ok(dev2X < 0.00005, `Lead 2 X deviation ${dev2X} must be negligible`);
  assert.ok(dev2Y < 0.00005, `Lead 2 Y deviation ${dev2Y} must be negligible`);

  // Vertical lead tips must penetrate below breadboard top surface into socket
  assert.ok(lead1Pos[2] < hole1Pos[2] + 0.0001, "Lead 1 tip must penetrate into hole");
  assert.ok(lead2Pos[2] < hole2Pos[2] + 0.0001, "Lead 2 tip must penetrate into hole");
});

// -----------------------------------------------------------------------------
// 3. Resistor and LED Lateral Clearance (No Collisions)
// -----------------------------------------------------------------------------
test("3. Resistor on Column C and LED on Column E maintain 5.08mm clearance without overlap", () => {
  const resTransform = getSeatedResistorTransform("c10", "c15", mockBreadboard);
  const ledTransform = getSeatedLedTransform("e15", "e16", mockBreadboard);

  // Distance between Column C and Column E is 2 * 2.54mm = 5.08mm
  const deltaY = Math.abs(resTransform.position[1] - ledTransform.position[1]);
  assert.equal(Math.abs(deltaY - 0.00508) < 0.0001, true);

  // Clearance is positive: no collision between resistor body (radius 1.25mm) and LED lens (radius 2.5mm)
  const margin = deltaY - (0.00125 + 0.0025);
  assert.ok(margin > 0.001, `Clear visual clearance margin: ${(margin * 1000).toFixed(2)}mm`);
});

// -----------------------------------------------------------------------------
// 4. Electrical Graph Connectivity and Series Validation
// -----------------------------------------------------------------------------
test("4. 2-wire planned blinking circuit establishes series loop through breadboard rows", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  assert.equal(plan.connections.length, 2, "Must have exactly 2 jumper wires");

  const graph = buildConnectivityGraph({ scene: plan.components, connections: plan.connections });

  // Terminal keys
  const d13Key = formatTerminalKey("arduino_uno_1", "D13", "arduino");
  const gndKey = formatTerminalKey("arduino_uno_1", "GND.1", "arduino");
  const res1Key = formatTerminalKey("resistor_220_1", "1", "resistor");
  const res2Key = formatTerminalKey("resistor_220_1", "2", "resistor");
  const ledAnodeKey = formatTerminalKey("led_red_1", "anode", "led");
  const ledCathKey = formatTerminalKey("led_red_1", "cathode", "led");

  // D13 connects to BB a10 which shares net with Resistor Lead 1 (c10)
  assert.equal(graph.terminalToNet.get(d13Key), graph.terminalToNet.get(res1Key), "D13 must share net with Resistor Lead 1");

  // Resistor Lead 2 (c15) shares net with LED Anode (e15) through Row 15 internal strip
  assert.equal(graph.terminalToNet.get(res2Key), graph.terminalToNet.get(ledAnodeKey), "Resistor Lead 2 must share Row 15 net with LED Anode");

  // LED Cathode (e16) shares net with BB a16 which connects via wire to Arduino GND.1
  assert.equal(graph.terminalToNet.get(ledCathKey), graph.terminalToNet.get(gndKey), "LED Cathode must share Row 16 net with Arduino GND");

  // Resistor Lead 1 and Lead 2 are separate nets (no internal short)
  assert.notEqual(graph.terminalToNet.get(res1Key), graph.terminalToNet.get(res2Key), "Resistor terminals must not be shorted");

  // LED Anode and Cathode are separate nets (no internal short)
  assert.notEqual(graph.terminalToNet.get(ledAnodeKey), graph.terminalToNet.get(ledCathKey), "LED terminals must not be shorted");

  // Electrical validation passes with 0 errors and 0 warnings
  const validation = validateCircuit({ scene: plan.components, connections: plan.connections }, { profile: "circuit" });
  assert.equal(validation.hasErrors, false);
  assert.equal(validation.hasWarnings, false);
});

// -----------------------------------------------------------------------------
// 5. Natural-Language Follow-Up Commands
// -----------------------------------------------------------------------------
test("5. Natural-language follow-ups: move resistor, move LED, route ground wire", () => {
  const plan = planCircuit("Build a blinking LED circuit.");
  const scene = [...plan.components, ...plan.connections.map(c => ({ ...c, type: "wire" }))];

  // A. "Move the resistor to row 20."
  assert.equal(isModificationCommand("Move the resistor to row 20."), true);
  const m1 = planCircuitModification("Move the resistor to row 20.", scene);
  assert.equal(m1.valid, true);
  assert.equal(m1.type, "move_resistor");
  assert.equal(m1.holeA, "c20");
  assert.equal(m1.holeB, "c25");

  // B. "Move the LED to rows 21 and 22."
  assert.equal(isModificationCommand("Move the LED to rows 21 and 22."), true);
  const m2 = planCircuitModification("Move the LED to rows 21 and 22.", scene);
  assert.equal(m2.valid, true);
  assert.equal(m2.type, "move_led");
  assert.equal(m2.anodeHole, "e21");
  assert.equal(m2.cathodeHole, "e22");

  // C. "Move the resistor closer to the LED."
  const m3 = planCircuitModification("Move the resistor closer to the LED.", scene);
  assert.equal(m3.valid, true);
  assert.equal(m3.type, "move_resistor");
  assert.equal(m3.holeA, "d10");
  assert.equal(m3.holeB, "d15");

  // D. "Route the ground wire around the outside of the breadboard."
  assert.equal(isModificationCommand("Route the ground wire around the outside of the breadboard."), true);
  const m4 = planCircuitModification("Route the ground wire around the outside of the breadboard.", scene);
  assert.equal(m4.valid, true);
  assert.equal(m4.type, "route_wire");
  assert.equal(m4.wireId, "wire_bb_gnd");
  assert.equal(m4.routing, "outside");

  // E. Reject same-row short circuit
  const m5 = planCircuitModification("Move the resistor to rows 15 and 15.", scene);
  assert.equal(m5.valid, false);
  assert.ok(m5.error.includes("short-circuit"));

  // F. Reject out-of-bounds row
  const m6 = planCircuitModification("Move the resistor to row 45.", scene);
  assert.equal(m6.valid, false);
  assert.ok(m6.error.includes("between 1 and 30"));
});

