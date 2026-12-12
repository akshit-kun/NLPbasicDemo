// Automated test suite for Phase 2: Physical 3D Placement and Wires
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import { createWireMesh, createWiresGroup, disposeHierarchy } from "../src/circuit/wires.js";
import { getTerminalWorldPosition, ARDUINO_UNO_PINS } from "../src/circuit/pins.js";
import { pruneDanglingConnections } from "../src/circuit/connections.js";

function makeScene() {
  const arduino = {
    id: "uno-1",
    type: "arduino",
    name: "Arduino UNO R3",
    position: [0, 0, 0.007],
    rotation: [0, 0, 0],
    size: [0.0686, 0.0534, 0.014],
    material: "pcb",
    color: "#176b4d"
  };

  const resistor = {
    id: "r-1",
    type: "resistor",
    name: "220 Ohm Resistor",
    position: [0.06, 0.02, 0.002], // Placed neatly to the right of Arduino
    rotation: [0, 0, 0],
    size: [0.01, 0.004, 0.004],
    material: "metal",
    color: "#c0a080",
    resistance: 220,
    value: "220 Ω"
  };

  const led = {
    id: "led-1",
    type: "led",
    name: "Red LED",
    position: [0.08, 0.02, 0.003], // Beside resistor
    rotation: [0, 0, 0],
    size: [0.006, 0.006, 0.006],
    material: "plastic",
    color: "#ef4444",
    forwardVoltage: 2.0
  };

  return [arduino, resistor, led];
}

test("createWireMesh builds a 3D wire with TubeGeometry and terminal boots", () => {
  const scene = makeScene();
  const conn = {
    id: "c1",
    from: { objectId: "uno-1", terminal: "D13" },
    to: { objectId: "r-1", terminal: "1" }
  };

  const wireGroup = createWireMesh(conn, scene);
  assert.ok(wireGroup instanceof THREE.Group, "wireGroup must be a THREE.Group");
  assert.equal(wireGroup.userData.connectionId, "c1");

  // Should have main tube mesh + 2 terminal boots
  assert.equal(wireGroup.children.length, 3);

  const mainTube = wireGroup.children[0];
  assert.ok(mainTube.geometry instanceof THREE.TubeGeometry);
  assert.ok(mainTube.material instanceof THREE.MeshStandardMaterial);
});

test("Wire endpoints accurately match component terminal world coordinates", () => {
  const scene = makeScene();
  const uno = scene[0];
  const resistor = scene[1];

  const conn = {
    id: "c1",
    from: { objectId: "uno-1", terminal: "D13" },
    to: { objectId: "r-1", terminal: "1" }
  };

  const wireGroup = createWireMesh(conn, scene);
  const tube = wireGroup.children[0];
  const path = tube.geometry.parameters.path; // CubicBezierCurve3

  const expectedStart = getTerminalWorldPosition(uno, "D13");
  const expectedEnd = getTerminalWorldPosition(resistor, "1");

  // Path v0 (start) and v3 (end)
  assert.ok(Math.abs(path.v0.x - expectedStart[0]) < 1e-5);
  assert.ok(Math.abs(path.v0.y - expectedStart[1]) < 1e-5);
  assert.ok(Math.abs(path.v0.z - expectedStart[2]) < 1e-5);

  assert.ok(Math.abs(path.v3.x - expectedEnd[0]) < 1e-5);
  assert.ok(Math.abs(path.v3.y - expectedEnd[1]) < 1e-5);
  assert.ok(Math.abs(path.v3.z - expectedEnd[2]) < 1e-5);

  // Arch should lift in +Z direction
  assert.ok(path.v1.z > path.v0.z, "Wire arch control point 1 must lift above start");
  assert.ok(path.v2.z > path.v3.z, "Wire arch control point 2 must lift above end");
});

test("Wires follow components dynamically when translated or rotated", () => {
  const scene = makeScene();
  const conn = {
    id: "c1",
    from: { objectId: "uno-1", terminal: "D13" },
    to: { objectId: "r-1", terminal: "1" }
  };

  // Initial wire
  const initialWire = createWireMesh(conn, scene);
  const initialStart = initialWire.children[0].geometry.parameters.path.v0;

  // Move Arduino by [0.1, -0.05, 0.02]
  const movedScene = scene.map(o => o.id === "uno-1" ? { ...o, position: [o.position[0] + 0.1, o.position[1] - 0.05, o.position[2] + 0.02] } : o);
  const movedWire = createWireMesh(conn, movedScene);
  const movedStart = movedWire.children[0].geometry.parameters.path.v0;

  assert.ok(Math.abs(movedStart.x - (initialStart.x + 0.1)) < 1e-5);
  assert.ok(Math.abs(movedStart.y - (initialStart.y - 0.05)) < 1e-5);
  assert.ok(Math.abs(movedStart.z - (initialStart.z + 0.02)) < 1e-5);

  // Rotate Arduino by 90 degrees around Z
  const rotatedScene = scene.map(o => o.id === "uno-1" ? { ...o, rotation: [0, 0, Math.PI / 2] } : o);
  const rotatedWire = createWireMesh(conn, rotatedScene);
  const rotatedStart = rotatedWire.children[0].geometry.parameters.path.v0;

  const expectedRotated = getTerminalWorldPosition(rotatedScene[0], "D13");
  assert.ok(Math.abs(rotatedStart.x - expectedRotated[0]) < 1e-5);
  assert.ok(Math.abs(rotatedStart.y - expectedRotated[1]) < 1e-5);
  assert.ok(Math.abs(rotatedStart.z - expectedRotated[2]) < 1e-5);
});

test("createWiresGroup renders multiple wires with correct colors and skips invalid connections", () => {
  const scene = makeScene();
  const connections = [
    { id: "c1", from: { objectId: "uno-1", terminal: "D13" }, to: { objectId: "r-1", terminal: "1" }, color: "#eab308" },
    { id: "c2", from: { objectId: "r-1", terminal: "2" }, to: { objectId: "led-1", terminal: "anode" }, color: "#22c55e" },
    { id: "c3", from: { objectId: "led-1", terminal: "cathode" }, to: { objectId: "uno-1", terminal: "GND.3" }, color: "#111827" },
    { id: "c_bad", from: { objectId: "uno-1", terminal: "PIN_999" }, to: { objectId: "r-1", terminal: "1" } } // Invalid
  ];

  const wiresLayer = createWiresGroup(connections, scene);
  // Valid connections: 3 (the invalid one should be skipped)
  assert.equal(wiresLayer.children.length, 3);

  // Check color assignment
  const tubeMat1 = wiresLayer.children[0].children[0].material;
  assert.equal(tubeMat1.color.getHexString().toLowerCase(), "eab308");

  const tubeMat3 = wiresLayer.children[2].children[0].material;
  assert.equal(tubeMat3.color.getHexString().toLowerCase(), "111827");
});

test("disposeHierarchy cleans up geometries and materials without throwing", () => {
  const scene = makeScene();
  const conn = {
    id: "c1",
    from: { objectId: "uno-1", terminal: "D13" },
    to: { objectId: "r-1", terminal: "1" }
  };

  const wireGroup = createWireMesh(conn, scene);
  assert.doesNotThrow(() => {
    disposeHierarchy(wireGroup);
  });
});

test("Realistic placement: External components do not collide with Arduino PCB", () => {
  const scene = makeScene();
  const [uno, resistor, led] = scene;

  // Arduino bounding box on ground plane:
  const unoMinX = uno.position[0] - uno.size[0] / 2;
  const unoMaxX = uno.position[0] + uno.size[0] / 2;

  const resistorMinX = resistor.position[0] - resistor.size[0] / 2;

  // Resistor is placed strictly outside Arduino PCB
  assert.ok(resistorMinX > unoMaxX, `Resistor (${resistorMinX}) must be placed outside Arduino edge (${unoMaxX})`);
});

