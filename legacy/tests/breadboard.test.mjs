import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  BREADBOARD_CONFIG,
  BREADBOARD_TERMINALS,
  normalizeBreadboardTerminal,
  getBreadboardNodeId,
  areTerminalsElectricallyConnected,
  getTerminalWorldPosition,
  getAllComponentPins,
  findNearestPin,
  getPinCapabilities,
  getPinDetails,
  getPinConnectionStatus,
  attachPinColliders
} from "../src/circuit/pins.js";
import {
  validateConnection,
  getWireWorldCoordinates,
  defaultWireColor
} from "../src/circuit/connections.js";

test("Breadboard 400 layout dimensions, pitch, and terminal count", () => {
  assert.equal(BREADBOARD_CONFIG.rows, 30, "Breadboard must have 30 rows");
  assert.equal(BREADBOARD_CONFIG.pitch, 0.00254, "Breadboard pitch must be 0.1 inch (2.54 mm)");

  const terminalKeys = Object.keys(BREADBOARD_TERMINALS);
  assert.equal(terminalKeys.length, 420, "Breadboard must define all 420 tie points (300 strip + 120 rail)");

  // Verify pitch between adjacent rows
  const a1 = BREADBOARD_TERMINALS["a1"];
  const a2 = BREADBOARD_TERMINALS["a2"];
  const rowDistance = Math.abs(a2.localPosition[0] - a1.localPosition[0]);
  assert.ok(Math.abs(rowDistance - 0.00254) < 1e-6, "Pitch between row 1 and row 2 must be 2.54 mm");

  // Verify pitch between adjacent columns in strip
  const b1 = BREADBOARD_TERMINALS["b1"];
  const colDistance = Math.abs(a1.localPosition[1] - b1.localPosition[1]);
  assert.ok(Math.abs(colDistance - 0.00254) < 1e-6, "Pitch between col A and col B must be 2.54 mm");

  // Verify central DIP isolation trench width (0.3 inch = 7.62 mm between col E and col F)
  const e1 = BREADBOARD_TERMINALS["e1"];
  const f1 = BREADBOARD_TERMINALS["f1"];
  const trenchSpan = Math.abs(e1.localPosition[1] - f1.localPosition[1]);
  assert.ok(Math.abs(trenchSpan - 0.00762) < 1e-6, "DIP trench span must be exactly 0.3 inch (7.62 mm)");

  // Top surface height
  assert.equal(a1.localPosition[2], 0.0045, "Terminal sockets must be on the top face at z = 4.5 mm");
});

test("Normalizes natural-language and alphanumeric breadboard terminal identifiers", () => {
  assert.equal(normalizeBreadboardTerminal("a1"), "a1");
  assert.equal(normalizeBreadboardTerminal("A1"), "a1");
  assert.equal(normalizeBreadboardTerminal("a-1"), "a1");
  assert.equal(normalizeBreadboardTerminal("row 1 col a"), "a1");
  assert.equal(normalizeBreadboardTerminal("col c row 15"), "c15");
  assert.equal(normalizeBreadboardTerminal("j30"), "j30");

  // Power rails
  assert.equal(normalizeBreadboardTerminal("tp1"), "tp1");
  assert.equal(normalizeBreadboardTerminal("top+1"), "tp1");
  assert.equal(normalizeBreadboardTerminal("top plus 5"), "tp5");
  assert.equal(normalizeBreadboardTerminal("+10"), "tp10");

  assert.equal(normalizeBreadboardTerminal("tm1"), "tm1");
  assert.equal(normalizeBreadboardTerminal("top-1"), "tm1");
  assert.equal(normalizeBreadboardTerminal("top minus 5"), "tm5");
  assert.equal(normalizeBreadboardTerminal("-10"), "tm10");

  assert.equal(normalizeBreadboardTerminal("bp1"), "bp1");
  assert.equal(normalizeBreadboardTerminal("bottom+1"), "bp1");
  assert.equal(normalizeBreadboardTerminal("bottom plus 20"), "bp20");

  assert.equal(normalizeBreadboardTerminal("bm1"), "bm1");
  assert.equal(normalizeBreadboardTerminal("bottom-1"), "bm1");
  assert.equal(normalizeBreadboardTerminal("bottom minus 30"), "bm30");

  // Invalid IDs
  assert.equal(normalizeBreadboardTerminal("k1"), null);
  assert.equal(normalizeBreadboardTerminal("a31"), null);
  assert.equal(normalizeBreadboardTerminal("xyz"), null);
});

test("5-hole strip sharing and central trench isolation", () => {
  const bb = { id: "bb_1", type: "breadboard", name: "Breadboard" };

  // All 5 holes on Top Strip Row 1 share node 'row_1_top'
  assert.equal(getBreadboardNodeId("a1"), "row_1_top");
  assert.equal(getBreadboardNodeId("b1"), "row_1_top");
  assert.equal(getBreadboardNodeId("c1"), "row_1_top");
  assert.equal(getBreadboardNodeId("d1"), "row_1_top");
  assert.equal(getBreadboardNodeId("e1"), "row_1_top");

  // Holes in the same 5-hole group are electrically connected
  assert.equal(areTerminalsElectricallyConnected(bb, "a1", bb, "e1"), true);
  assert.equal(areTerminalsElectricallyConnected(bb, "b1", bb, "d1"), true);

  // Bottom Strip Row 1 has separate node 'row_1_bottom'
  assert.equal(getBreadboardNodeId("f1"), "row_1_bottom");
  assert.equal(getBreadboardNodeId("g1"), "row_1_bottom");
  assert.equal(getBreadboardNodeId("h1"), "row_1_bottom");
  assert.equal(getBreadboardNodeId("i1"), "row_1_bottom");
  assert.equal(getBreadboardNodeId("j1"), "row_1_bottom");
  assert.equal(areTerminalsElectricallyConnected(bb, "f1", bb, "j1"), true);

  // Trench Isolation: e1 (top) and f1 (bottom) are electrically isolated
  assert.equal(areTerminalsElectricallyConnected(bb, "e1", bb, "f1"), false);
  assert.equal(areTerminalsElectricallyConnected(bb, "a1", bb, "j1"), false);

  // Row Isolation: Row 1 is isolated from Row 2
  assert.equal(areTerminalsElectricallyConnected(bb, "a1", bb, "a2"), false);
  assert.equal(areTerminalsElectricallyConnected(bb, "e1", bb, "e2"), false);
});

test("Power rail continuity and electrical isolation", () => {
  const bb = { id: "bb_1", type: "breadboard", name: "Breadboard" };

  // Top positive rail runs continuously from column 1 to 30
  assert.equal(getBreadboardNodeId("tp1"), "rail_top_plus");
  assert.equal(getBreadboardNodeId("tp30"), "rail_top_plus");
  assert.equal(areTerminalsElectricallyConnected(bb, "tp1", bb, "tp30"), true);
  assert.equal(areTerminalsElectricallyConnected(bb, "tp5", bb, "tp25"), true);

  // Top negative rail runs continuously from column 1 to 30
  assert.equal(getBreadboardNodeId("tm1"), "rail_top_minus");
  assert.equal(getBreadboardNodeId("tm30"), "rail_top_minus");
  assert.equal(areTerminalsElectricallyConnected(bb, "tm1", bb, "tm30"), true);

  // Top power rail is isolated from top ground rail
  assert.equal(areTerminalsElectricallyConnected(bb, "tp1", bb, "tm1"), false);

  // Bottom positive and negative rails are continuous
  assert.equal(getBreadboardNodeId("bp1"), "rail_bottom_plus");
  assert.equal(getBreadboardNodeId("bp30"), "rail_bottom_plus");
  assert.equal(areTerminalsElectricallyConnected(bb, "bp1", bb, "bp30"), true);

  assert.equal(getBreadboardNodeId("bm1"), "rail_bottom_minus");
  assert.equal(getBreadboardNodeId("bm30"), "rail_bottom_minus");
  assert.equal(areTerminalsElectricallyConnected(bb, "bm1", bb, "bm30"), true);

  // Top rails and bottom rails are independent until jumpered
  assert.equal(areTerminalsElectricallyConnected(bb, "tp1", bb, "bp1"), false);
  assert.equal(areTerminalsElectricallyConnected(bb, "tm1", bb, "bm1"), false);

  // Terminal strips are isolated from power rails
  assert.equal(areTerminalsElectricallyConnected(bb, "a1", bb, "tp1"), false);
});

test("Connection validation detects internal self-loops and allows shared breadboard node junctions", () => {
  const arduino = { id: "uno", type: "arduino", name: "Arduino Uno", position: [0, 0, 0] };
  const bb = { id: "bb_1", type: "breadboard", name: "Breadboard", position: [0.08, 0, 0] };
  const resistor = { id: "r1", type: "resistor", name: "Resistor", position: [0.15, 0, 0] };
  const scene = [arduino, bb, resistor];

  // 1. Connecting two holes on the SAME internal node of a breadboard is rejected as redundant
  const internalShort = validateConnection(
    { from: { objectId: bb.id, terminal: "a1" }, to: { objectId: bb.id, terminal: "b1" } },
    scene
  );
  assert.equal(internalShort.valid, false, "Connecting two holes in the same 5-hole group must be rejected");
  assert.match(internalShort.error, /already internally connected/);

  // 2. Connecting across the trench on the same breadboard (a jumper wire) is valid
  const jumperTrench = validateConnection(
    { from: { objectId: bb.id, terminal: "e1" }, to: { objectId: bb.id, terminal: "f1" } },
    scene
  );
  assert.equal(jumperTrench.valid, true, "Jumping across central trench must be valid");

  // 3. Jumper from a row to power rail is valid
  const jumperRail = validateConnection(
    { from: { objectId: bb.id, terminal: "a1" }, to: { objectId: bb.id, terminal: "tp1" } },
    scene
  );
  assert.equal(jumperRail.valid, true, "Jumping from terminal row to power rail must be valid");

  // 4. Shared junction: Wire 1 connects Arduino D13 to breadboard hole a1
  const wire1 = validateConnection(
    { from: { objectId: arduino.id, terminal: "D13" }, to: { objectId: bb.id, terminal: "a1" } },
    scene
  );
  assert.equal(wire1.valid, true);

  // Wire 2 connects Resistor terminal 1 to breadboard hole b1 (SAME node row_1_top)
  // This must be accepted as a shared electrical junction, not rejected as duplicate!
  const existingConns = [wire1.connection];
  const wire2 = validateConnection(
    { from: { objectId: bb.id, terminal: "b1" }, to: { objectId: resistor.id, terminal: "1" } },
    scene,
    existingConns
  );
  assert.equal(wire2.valid, true, "Plugging another component into the same breadboard node must be permitted as a shared junction");
});

test("Default wire color recognizes breadboard power and ground rails", () => {
  // Top / bottom plus rail defaults to red wire
  assert.equal(defaultWireColor("tp1", "D13"), "#ef4444");
  assert.equal(defaultWireColor("bp15", "1"), "#ef4444");

  // Top / bottom ground rail defaults to black wire
  assert.equal(defaultWireColor("tm1", "D13"), "#111827");
  assert.equal(defaultWireColor("bm20", "cathode"), "#111827");

  // Standard strip holes default to signal color
  assert.equal(defaultWireColor("a1", "D13"), "#eab308"); // yellow for D13
  assert.equal(defaultWireColor("a1", "b2"), "#3b82f6"); // blue default
});

test("Breadboard terminal world coordinates transform with board translation and rotation", () => {
  const bb = {
    id: "bb_1",
    type: "breadboard",
    name: "Breadboard",
    position: [0.1, 0.05, 0.0045],
    rotation: [0, 0, Math.PI / 2] // rotated 90 degrees around Z
  };

  const a1Local = BREADBOARD_TERMINALS["a1"].localPosition; // [-0.03683, 0.01397, 0.0045]
  const a1World = getTerminalWorldPosition(bb, "a1");
  assert.ok(a1World, "Must resolve world position");

  // Local [-0.03683, 0.01397, 0.0045] rotated 90 deg around Z:
  // x' = -0.01397, y' = -0.03683, z' = 0.0045
  // World = [0.1 - 0.01397, 0.05 - 0.03683, 0.0045 + 0.0045] = [0.08603, 0.01317, 0.009]
  assert.ok(Math.abs(a1World[0] - (0.1 - a1Local[1])) < 1e-4);
  assert.ok(Math.abs(a1World[1] - (0.05 + a1Local[0])) < 1e-4);
  assert.ok(Math.abs(a1World[2] - 0.009) < 1e-4);
});

test("Wires connected to breadboard dynamically follow board movement and rotation", () => {
  const bb = {
    id: "bb_1",
    type: "breadboard",
    name: "Breadboard",
    position: [0, 0, 0],
    rotation: [0, 0, 0]
  };
  const resistor = {
    id: "r1",
    type: "resistor",
    name: "Resistor",
    position: [0.05, 0, 0],
    rotation: [0, 0, 0]
  };
  const wire = {
    id: "w1",
    type: "wire",
    from: { objectId: bb.id, terminal: "a1" },
    to: { objectId: resistor.id, terminal: "1" }
  };
  const scene = [bb, resistor, wire];

  // Initial endpoint coordinates
  const coords1 = getWireWorldCoordinates(wire, scene);
  assert.ok(coords1);
  assert.ok(Math.abs(coords1.from[0] - BREADBOARD_TERMINALS["a1"].localPosition[0]) < 1e-4);

  // Move breadboard by +50mm in X and +20mm in Y
  bb.position = [0.05, 0.02, 0];
  const coords2 = getWireWorldCoordinates(wire, scene);
  assert.ok(Math.abs(coords2.from[0] - (coords1.from[0] + 0.05)) < 1e-4);
  assert.ok(Math.abs(coords2.from[1] - (coords1.from[1] + 0.02)) < 1e-4);
});

test("Breadboard pin colliders and raycast intersection", () => {
  const root = new THREE.Group();
  const bb = { id: "bb_1", type: "breadboard", name: "Breadboard", position: [0, 0, 0], rotation: [0, 0, 0] };
  attachPinColliders(root, bb);

  // Check collider count: must equal all 420 tie points
  assert.equal(root.children.length, 420, "Root must contain 420 pin colliders");

  root.updateMatrixWorld(true);

  // Raycast down from above hole a1
  const a1Local = BREADBOARD_TERMINALS["a1"].localPosition;
  const raycaster = new THREE.Raycaster();
  raycaster.set(new THREE.Vector3(a1Local[0], a1Local[1], 0.05), new THREE.Vector3(0, 0, -1));

  const hits = raycaster.intersectObjects(root.children, true);
  assert.ok(hits.length > 0, "Raycast must intersect pin collider at a1");
  assert.equal(hits[0].object.userData.terminal, "a1");
  assert.equal(hits[0].object.userData.nodeId, "row_1_top");
});

test("Proximity search snaps cleanly to breadboard holes", () => {
  const scene = [
    { id: "bb_1", type: "breadboard", name: "Breadboard", position: [0, 0, 0], rotation: [0, 0, 0] }
  ];
  const allPins = getAllComponentPins(scene);
  assert.equal(allPins.length, 420);

  // Target positioned 0.8mm away from hole a1
  const a1Pos = BREADBOARD_TERMINALS["a1"].localPosition;
  const target = [a1Pos[0] + 0.0008, a1Pos[1], a1Pos[2]];
  const snapped = findNearestPin(target, allPins, 0.012);

  assert.ok(snapped);
  assert.equal(snapped.pin.terminal, "a1");
  assert.ok(snapped.distance < 0.001);
});

test("Pin connection status reports direct wire and shared node connections", () => {
  const bb = { id: "bb_1", type: "breadboard", name: "Breadboard", position: [0, 0, 0] };
  const arduino = { id: "uno", type: "arduino", name: "Arduino Uno", position: [-0.08, 0, 0] };
  const wire = {
    id: "wire_d13_a1",
    type: "wire",
    name: "Wire (D13 → a1)",
    from: { objectId: arduino.id, terminal: "D13" },
    to: { objectId: bb.id, terminal: "a1" }
  };
  const scene = [bb, arduino, wire];

  // Hole a1 has direct wire connection
  const statusA1 = getPinConnectionStatus(bb.id, "a1", scene);
  assert.equal(statusA1.isConnected, true);
  assert.equal(statusA1.wireId, "wire_d13_a1");
  assert.equal(statusA1.otherEnd.objectId, "uno");
  assert.equal(statusA1.otherEnd.terminal, "D13");

  // Hole b1 has NO direct wire, but shares node row_1_top with a1
  const statusB1 = getPinConnectionStatus(bb.id, "b1", scene);
  assert.equal(statusB1.isConnected, true, "b1 must report shared connectivity");
  assert.equal(statusB1.isSharedOnly, true);
  assert.ok(statusB1.sharedConnections.length > 0);
  assert.equal(statusB1.sharedConnections[0].terminal, "a1");
  assert.equal(statusB1.sharedConnections[0].otherEnd.objectId, "uno");

  // Hole c2 (row 2) has no connections
  const statusC2 = getPinConnectionStatus(bb.id, "c2", scene);
  assert.equal(statusC2.isConnected, false);
});

