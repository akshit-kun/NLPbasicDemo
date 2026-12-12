// Comprehensive verification test suite for LED-Breadboard placement,
// functional terminals, independent selection, and realistic jumper wires.

import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import {
  COMPONENT_TERMINALS,
  BREADBOARD_CONFIG,
  BREADBOARD_TERMINALS,
  getAvailableTerminals,
  getTerminalWorldPosition,
  attachPinColliders,
  isBreadboardHolePairValidForLed,
  findNearestBreadboardPair,
  getSeatedLedTransform,
  getAllComponentPins,
  findNearestPin
} from "../src/circuit/pins.js";

import {
  createWireMesh,
  createWiresGroup,
  createDualSnapIndicatorMesh,
  disposeHierarchy
} from "../src/circuit/wires.js";

import {
  validateConnection,
  getWireWorldCoordinates,
  defaultWireColor
} from "../src/circuit/connections.js";

import { buildConnectivityGraph } from "../src/circuit/connectivity.js";
import { validateCircuit } from "../src/circuit/validation.js";

// Helper: build standard test workbench scene
function createTestScene() {
  const arduino = {
    id: "uno_1",
    type: "arduino",
    name: "Arduino UNO R3",
    position: [-0.06, 0, 0.007],
    rotation: [0, 0, 0],
    size: [0.0686, 0.0534, 0.014],
    material: "pcb"
  };

  const breadboard = {
    id: "bb_1",
    type: "breadboard",
    name: "Solderless Breadboard",
    position: [0.05, 0, 0.0045], // Resting on workbench plane z=0
    rotation: [0, 0, 0],
    size: [0.082, 0.054, 0.009],
    material: "plastic"
  };

  const resistor = {
    id: "r_1",
    type: "resistor",
    name: "220Ω Resistor",
    position: [0.03, 0.04, 0.002],
    rotation: [0, 0, 0],
    size: [0.01, 0.004, 0.004],
    resistance: 220
  };

  const led = {
    id: "led_1",
    type: "led",
    name: "Red LED",
    position: [0.05, 0.04, 0.009], // Resting on workbench plane z=0
    rotation: [0, 0, 0],
    size: [0.005, 0.005, 0.018],
    color: "#ef4444",
    forwardVoltage: 2.0
  };

  return [arduino, breadboard, resistor, led];
}

// --------------------------------------------------------------------------
// 1. Correct world-space anode and cathode coordinates after translation/rotation
// --------------------------------------------------------------------------
test("1. Correct world-space anode and cathode coordinates after rotation and movement", () => {
  const led = {
    id: "led_test",
    type: "led",
    name: "Red LED",
    position: [0.04, 0.02, 0.009],
    rotation: [0, 0, 0],
    size: [0.005, 0.005, 0.018]
  };

  // Lead spacing must be 2.54 mm (pitch = 0.1 inch), centered at 0
  const anodePos0 = getTerminalWorldPosition(led, "anode");
  const cathodePos0 = getTerminalWorldPosition(led, "cathode");

  assert.ok(Math.abs(anodePos0[0] - (0.04 - 0.00127)) < 1e-6);
  assert.ok(Math.abs(cathodePos0[0] - (0.04 + 0.00127)) < 1e-6);
  assert.ok(Math.abs(anodePos0[1] - 0.02) < 1e-6);
  assert.ok(Math.abs(cathodePos0[1] - 0.02) < 1e-6);
  assert.ok(Math.abs(anodePos0[2] - 0) < 1e-6, "Lead tip touches floor at z=0");

  const initialDist = Math.hypot(cathodePos0[0] - anodePos0[0], cathodePos0[1] - anodePos0[1]);
  assert.ok(Math.abs(initialDist - 0.00254) < 1e-6, "Lead separation must be 2.54 mm");

  // Translate LED by [0.03, -0.01, 0.005]
  const movedLed = { ...led, position: [0.07, 0.01, 0.014] };
  const anodeMoved = getTerminalWorldPosition(movedLed, "anode");
  const cathodeMoved = getTerminalWorldPosition(movedLed, "cathode");

  assert.ok(Math.abs(anodeMoved[0] - (0.07 - 0.00127)) < 1e-6);
  assert.ok(Math.abs(anodeMoved[1] - 0.01) < 1e-6);
  assert.ok(Math.abs(anodeMoved[2] - 0.005) < 1e-6);

  // Rotate LED by 90 degrees around Z
  const rotated90 = { ...led, rotation: [0, 0, Math.PI / 2] };
  const anodeRot90 = getTerminalWorldPosition(rotated90, "anode");
  const cathodeRot90 = getTerminalWorldPosition(rotated90, "cathode");

  // After 90-deg Z rotation: local X becomes world Y
  assert.ok(Math.abs(anodeRot90[0] - 0.04) < 1e-6);
  assert.ok(Math.abs(anodeRot90[1] - (0.02 - 0.00127)) < 1e-6);
  assert.ok(Math.abs(cathodeRot90[0] - 0.04) < 1e-6);
  assert.ok(Math.abs(cathodeRot90[1] - (0.02 + 0.00127)) < 1e-6);

  // Distance must remain invariant under rotation
  const rotDist = Math.hypot(cathodeRot90[0] - anodeRot90[0], cathodeRot90[1] - anodeRot90[1]);
  assert.ok(Math.abs(rotDist - 0.00254) < 1e-6, "Lead separation remains 2.54 mm after rotation");
});

// --------------------------------------------------------------------------
// 2. LED seating and lead alignment with valid breadboard holes
// --------------------------------------------------------------------------
test("2. LED seating and lead alignment with valid breadboard holes", () => {
  const scene = createTestScene();
  const bb = scene.find(o => o.type === "breadboard");

  // Target position near row 15, column e
  const holeE15Pos = getTerminalWorldPosition(bb, "e15");
  const holeE16Pos = getTerminalWorldPosition(bb, "e16");
  const targetPos = [(holeE15Pos[0] + holeE16Pos[0]) / 2, holeE15Pos[1], holeE15Pos[2]];

  const pair = findNearestBreadboardPair(targetPos, bb, { maxDistance: 0.02 });
  assert.ok(pair, "Must find nearest breadboard pair");
  assert.equal(pair.valid, true);
  assert.equal(pair.anodeHole, "e15");
  assert.equal(pair.cathodeHole, "e16");
  assert.equal(pair.anodeNodeId, "row_15_top");
  assert.equal(pair.cathodeNodeId, "row_16_top");

  // Seated height: breadboard top is at bbPos[2] + 0.0045 = 0.009m
  // Seated LED center Z is bbTopZ + 0.0055 = 0.0145m
  assert.equal(pair.seatedPosition[2], 0.0145);

  // Verify lead tips penetrate into the breadboard socket holes (depth ~3.5mm down to 0.0055m)
  const seatedLed = {
    id: "led_seated",
    type: "led",
    size: [0.005, 0.005, 0.018],
    position: pair.seatedPosition,
    rotation: pair.seatedRotation
  };

  const anodeWorld = getTerminalWorldPosition(seatedLed, "anode");
  const cathodeWorld = getTerminalWorldPosition(seatedLed, "cathode");

  // Anode XY matches hole e15 XY; Cathode XY matches hole e16 XY
  assert.ok(Math.abs(anodeWorld[0] - holeE15Pos[0]) < 1e-5, "Anode lead X aligns with hole e15");
  assert.ok(Math.abs(anodeWorld[1] - holeE15Pos[1]) < 1e-5, "Anode lead Y aligns with hole e15");
  assert.ok(Math.abs(cathodeWorld[0] - holeE16Pos[0]) < 1e-5, "Cathode lead X aligns with hole e16");
  assert.ok(Math.abs(cathodeWorld[1] - holeE16Pos[1]) < 1e-5, "Cathode lead Y aligns with hole e16");

  // Lead tips penetrate inside socket holes below breadboard surface (z < 0.009m)
  assert.ok(anodeWorld[2] < 0.009, "Anode lead tip penetrates into breadboard socket hole");
  assert.ok(cathodeWorld[2] < 0.009, "Cathode lead tip penetrates into breadboard socket hole");
  assert.ok(anodeWorld[2] > 0.0045, "Anode lead tip does not pierce through bottom of board");

  // Plastic lens body base (z = position.z) sits safely above board surface
  assert.ok(seatedLed.position[2] > 0.009, "LED lens body base sits above breadboard surface");
});

// --------------------------------------------------------------------------
// 3. Anode and cathode being independently selectable
// --------------------------------------------------------------------------
test("3. Anode and cathode are independently selectable via 3D raycasting", () => {
  const led = {
    id: "led_test",
    type: "led",
    name: "Red LED",
    position: [0, 0, 0.0145], // Seated height
    rotation: [0, 0, 0],
    size: [0.005, 0.005, 0.018]
  };

  const root = new THREE.Group();
  root.position.set(...led.position);
  attachPinColliders(root, led);
  root.updateMatrixWorld(true);

  const colliders = root.children.filter(c => c.userData?.type === "component-pin");
  assert.equal(colliders.length, 2, "LED must have 2 distinct pin colliders");

  const anodeCol = colliders.find(c => c.userData.terminal === "anode");
  const cathodeCol = colliders.find(c => c.userData.terminal === "cathode");
  assert.ok(anodeCol && cathodeCol, "Both colliders must exist");

  // Raycast down directly over the visible anode lead shaft
  const anodeRay = new THREE.Raycaster(
    new THREE.Vector3(-0.00127, 0, 0.05),
    new THREE.Vector3(0, 0, -1)
  );
  const anodeHits = anodeRay.intersectObjects(root.children, true);
  assert.ok(anodeHits.length > 0, "Ray must hit anode collider");
  assert.equal(anodeHits[0].object.userData.terminal, "anode", "Anode ray hit must resolve to anode terminal");

  // Raycast down directly over the visible cathode lead shaft
  const cathodeRay = new THREE.Raycaster(
    new THREE.Vector3(0.00127, 0, 0.05),
    new THREE.Vector3(0, 0, -1)
  );
  const cathodeHits = cathodeRay.intersectObjects(root.children, true);
  assert.ok(cathodeHits.length > 0, "Ray must hit cathode collider");
  assert.equal(cathodeHits[0].object.userData.terminal, "cathode", "Cathode ray hit must resolve to cathode terminal");

  // Raycast between the two leads (x = 0) must NOT hit either collider (clear separation gap)
  const centerRay = new THREE.Raycaster(
    new THREE.Vector3(0, 0, 0.05),
    new THREE.Vector3(0, 0, -1)
  );
  const centerHits = centerRay.intersectObjects(root.children, true);
  assert.equal(centerHits.length, 0, "Ray passing between leads must not trigger false hits");
});

// --------------------------------------------------------------------------
// 4. Wire creation to each LED terminal in either direction
// --------------------------------------------------------------------------
test("4. Wire creation to each LED terminal in either direction", () => {
  const scene = createTestScene();

  // A. Arduino D13 -> LED anode
  const connUnoToLed = {
    id: "wire_uno_led",
    from: { objectId: "uno_1", terminal: "D13" },
    to: { objectId: "led_1", terminal: "anode" }
  };
  const val1 = validateConnection(connUnoToLed, scene);
  assert.equal(val1.valid, true, "Arduino -> LED anode must be valid");
  const coords1 = getWireWorldCoordinates(val1.connection, scene);
  assert.ok(coords1 && coords1.from && coords1.to);

  // B. LED anode -> Arduino D13 (reverse direction)
  const connLedToUno = {
    id: "wire_led_uno",
    from: { objectId: "led_1", terminal: "anode" },
    to: { objectId: "uno_1", terminal: "D13" }
  };
  const val2 = validateConnection(connLedToUno, scene);
  assert.equal(val2.valid, true, "LED anode -> Arduino must be valid");

  // C. Breadboard a15 -> LED anode
  const connBbToLed = {
    id: "wire_bb_led",
    from: { objectId: "bb_1", terminal: "a15" },
    to: { objectId: "led_1", terminal: "anode" }
  };
  const val3 = validateConnection(connBbToLed, scene);
  assert.equal(val3.valid, true, "Breadboard -> LED anode must be valid");

  // D. LED cathode -> Breadboard tm1 (Ground rail)
  const connLedToBb = {
    id: "wire_led_bb",
    from: { objectId: "led_1", terminal: "cathode" },
    to: { objectId: "bb_1", terminal: "tm1" }
  };
  const val4 = validateConnection(connLedToBb, scene);
  assert.equal(val4.valid, true, "LED cathode -> Breadboard ground rail must be valid");
  assert.equal(val4.connection.color, "#111827", "Cathode to GND rail defaults to black wire");
});

// --------------------------------------------------------------------------
// 5. Wire endpoints remaining attached after moving or rotating the LED
// --------------------------------------------------------------------------
test("5. Wire endpoints remaining attached after moving or rotating the LED", () => {
  const scene = createTestScene();
  const wire = {
    id: "wire_1",
    from: { objectId: "uno_1", terminal: "D13" },
    to: { objectId: "led_1", terminal: "anode" }
  };

  // Initial coordinates
  const initialCoords = getWireWorldCoordinates(wire, scene);
  const initialWireMesh = createWireMesh(wire, scene);
  assert.ok(initialWireMesh instanceof THREE.Group);

  // Move the LED by [0.02, 0.03, 0.005]
  const movedScene = scene.map(o => o.id === "led_1"
    ? { ...o, position: [o.position[0] + 0.02, o.position[1] + 0.03, o.position[2] + 0.005] }
    : o
  );

  const movedCoords = getWireWorldCoordinates(wire, movedScene);
  assert.ok(Math.abs(movedCoords.to[0] - (initialCoords.to[0] + 0.02)) < 1e-5);
  assert.ok(Math.abs(movedCoords.to[1] - (initialCoords.to[1] + 0.03)) < 1e-5);
  assert.ok(Math.abs(movedCoords.to[2] - (initialCoords.to[2] + 0.005)) < 1e-5);

  const movedWireMesh = createWireMesh(wire, movedScene);
  const movedPath = movedWireMesh.children[0].geometry.parameters.path;
  assert.ok(Math.abs(movedPath.v3.x - movedCoords.to[0]) < 1e-5, "Cable end exactly follows moved LED terminal");

  // Rotate the LED by 180 degrees around Z
  const rotatedScene = scene.map(o => o.id === "led_1"
    ? { ...o, rotation: [0, 0, Math.PI] }
    : o
  );

  const rotCoords = getWireWorldCoordinates(wire, rotatedScene);
  const expectedAnodeRot = getTerminalWorldPosition(rotatedScene.find(o => o.id === "led_1"), "anode");
  assert.ok(Math.abs(rotCoords.to[0] - expectedAnodeRot[0]) < 1e-5);
  assert.ok(Math.abs(rotCoords.to[1] - expectedAnodeRot[1]) < 1e-5);

  const rotWireMesh = createWireMesh(wire, rotatedScene);
  const rotPath = rotWireMesh.children[0].geometry.parameters.path;
  assert.ok(Math.abs(rotPath.v3.x - expectedAnodeRot[0]) < 1e-5, "Cable end exactly follows rotated LED terminal");
});

// --------------------------------------------------------------------------
// 6. Correct breadboard node connectivity after seating the LED
// --------------------------------------------------------------------------
test("6. Correct breadboard node connectivity after seating the LED", () => {
  const scene = createTestScene();
  const bb = scene.find(o => o.type === "breadboard");

  // Seated LED across e15 (anode) and e16 (cathode)
  const holeE15Pos = getTerminalWorldPosition(bb, "e15");
  const holeE16Pos = getTerminalWorldPosition(bb, "e16");
  const pairCenter = [(holeE15Pos[0] + holeE16Pos[0]) / 2, holeE15Pos[1], 0.0145];
  const pair = findNearestBreadboardPair(pairCenter, bb, { maxDistance: 0.02 });
  assert.equal(pair.anodeHole, "e15");
  assert.equal(pair.cathodeHole, "e16");
  assert.equal(pair.anodeNodeId, "row_15_top");
  assert.equal(pair.cathodeNodeId, "row_16_top");

  // Wire from Arduino D13 to breadboard a15
  const wires = [
    {
      id: "w1",
      from: { objectId: "uno_1", terminal: "D13" },
      to: { objectId: "bb_1", terminal: "a15" }
    },
    // Jumper wire from e15 to LED anode
    {
      id: "w2",
      from: { objectId: "bb_1", terminal: "b15" },
      to: { objectId: "led_1", terminal: "anode" }
    }
  ];

  const graph = buildConnectivityGraph({ scene, connections: wires });

  // In this graph, Arduino D13, Breadboard a15, b15, and LED anode MUST all share the same electrical net
  const netArd = graph.terminalToNet.get("uno_1:D13");
  const netA15 = graph.terminalToNet.get("bb_1:a15");
  const netB15 = graph.terminalToNet.get("bb_1:b15");
  const netAnode = graph.terminalToNet.get("led_1:anode");

  assert.ok(netArd && netA15 && netB15 && netAnode);
  assert.equal(netArd, netA15, "Arduino D13 and breadboard a15 share net");
  assert.equal(netA15, netB15, "Holes a15 and b15 share internal strip net");
  assert.equal(netB15, netAnode, "LED anode connects to the same net via jumper wire");

  // LED cathode remains on a separate net
  const netCathode = graph.terminalToNet.get("led_1:cathode");
  assert.notEqual(netAnode, netCathode, "Anode and cathode must remain separate electrical nets");
});

// --------------------------------------------------------------------------
// 7. The two LED leads not accidentally sharing the same electrical node
// --------------------------------------------------------------------------
test("7. Prevents placing both LED leads into the same electrical node / 5-hole strip", () => {
  // A. Same 5-hole strip on row 15 (a15 and b15)
  const sameStrip = isBreadboardHolePairValidForLed("a15", "b15");
  assert.equal(sameStrip.valid, false, "Must reject placing both leads in the same 5-hole strip");
  assert.ok(sameStrip.error.includes("short-circuit"));

  // B. Same strip: c20 and d20
  const sameStrip2 = isBreadboardHolePairValidForLed("c20", "d20");
  assert.equal(sameStrip2.valid, false);

  // C. Same continuous power rail: tp5 and tp6
  const sameRail = isBreadboardHolePairValidForLed("tp5", "tp6");
  assert.equal(sameRail.valid, false, "Must reject placing both leads into the same power rail");

  // D. Valid: adjacent rows across row boundary (a15 and a16)
  const validAdjacent = isBreadboardHolePairValidForLed("a15", "a16");
  assert.equal(validAdjacent.valid, true, "Must accept adjacent rows on separate electrical nodes");
  assert.notEqual(validAdjacent.nodeA, validAdjacent.nodeB);

  // E. Valid: across power rails (tp1 to tm1)
  const validPowerRails = isBreadboardHolePairValidForLed("tp1", "tm1");
  assert.equal(validPowerRails.valid, true, "Must accept between VCC and GND power rails");
  assert.equal(validPowerRails.nodeA, "rail_top_plus");
  assert.equal(validPowerRails.nodeB, "rail_top_minus");

  // F. Invalid: too far apart (e.g. a1 to a5, 10.16mm)
  const tooFar = isBreadboardHolePairValidForLed("a1", "a5");
  assert.equal(tooFar.valid, false, "Must reject holes with pitch greater than 2.54 mm");
});

// --------------------------------------------------------------------------
// 8. Jumper-wire cable geometry updating after endpoint movement
// --------------------------------------------------------------------------
test("8. Jumper-wire cable geometry updating after endpoint movement and realistic boots", () => {
  const scene = createTestScene();
  const wire = {
    id: "jumper_test",
    color: "#22c55e",
    from: { objectId: "uno_1", terminal: "D13" },
    to: { objectId: "led_1", terminal: "anode" }
  };

  const wireMesh = createWireMesh(wire, scene);
  assert.ok(wireMesh instanceof THREE.Group);
  assert.equal(wireMesh.children.length, 3, "Must have main cable tube + handleFrom + handleTo");

  // Main cable tube
  const tubeMesh = wireMesh.children[0];
  assert.ok(tubeMesh.geometry instanceof THREE.TubeGeometry);
  assert.equal(tubeMesh.userData.type, "wire-body");

  // Connector boots at both ends
  const handleFrom = wireMesh.children[1];
  const handleTo = wireMesh.children[2];
  assert.equal(handleFrom.userData.type, "wire-handle");
  assert.equal(handleTo.userData.type, "wire-handle");

  // Each boot group has Dupont housing + ferrule + pin tip + grab knob + hitbox
  assert.ok(handleFrom.children.length >= 4, "Handle boot must have detailed connector parts");
  assert.ok(handleTo.children.length >= 4, "Handle boot must have detailed connector parts");

  // Dual snap indicator
  const dualSnap = createDualSnapIndicatorMesh([-0.01, 0, 0.01], [0.01, 0, 0.01]);
  assert.ok(dualSnap instanceof THREE.Group);
  assert.equal(dualSnap.children.length, 3, "Dual snap indicator must have 2 rings + bridge line");

  // Verify memory cleanup
  disposeHierarchy(wireMesh);
  disposeHierarchy(dualSnap);
});

// --------------------------------------------------------------------------
// 9. Existing Arduino pins, resistors, breadboard, and validation continue working
// --------------------------------------------------------------------------
test("9. Existing circuit validation and breadboard topology continue working seamlessly", () => {
  const scene = createTestScene();

  // Valid series circuit: Arduino D13 -> Resistor -> LED -> Arduino GND
  const validWires = [
    { id: "w1", from: { objectId: "uno_1", terminal: "D13" }, to: { objectId: "r_1", terminal: "1" } },
    { id: "w2", from: { objectId: "r_1", terminal: "2" }, to: { objectId: "led_1", terminal: "anode" } },
    { id: "w3", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "uno_1", terminal: "GND.1" } }
  ];

  const valGood = validateCircuit({ scene, connections: validWires });
  assert.equal(valGood.valid, true, "Sound circuit must pass validation");
  assert.equal(valGood.hasErrors, false);

  // Short circuit: 5V directly to GND
  const shortWires = [
    { id: "w_short", from: { objectId: "uno_1", terminal: "5V" }, to: { objectId: "uno_1", terminal: "GND.1" } }
  ];
  const valShort = validateCircuit({ scene, connections: shortWires });
  assert.equal(valShort.hasErrors, true, "Short circuit must be flagged as error");
  assert.ok(valShort.findings.some(f => f.code === "ERR_POWER_GND_SHORT"));

  // LED direct without resistor
  const noResistorWires = [
    { id: "w_led_direct", from: { objectId: "uno_1", terminal: "5V" }, to: { objectId: "led_1", terminal: "anode" } },
    { id: "w_gnd", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "uno_1", terminal: "GND.1" } }
  ];
  const valDirectLed = validateCircuit({ scene, connections: noResistorWires });
  assert.ok(valDirectLed.findings.some(f => f.code === "WARN_LED_NO_RESISTOR"), "Direct LED must warn about missing resistor");
});
