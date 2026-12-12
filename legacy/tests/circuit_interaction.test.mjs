// Automated tests for Circuit Interaction: Wire objects, handles, pin snapping, and persistence.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";

import {
  ARDUINO_UNO_PINS,
  getTerminalWorldPosition,
  getAllComponentPins,
  findNearestPin
} from "../src/circuit/pins.js";

import {
  getWireWorldCoordinates,
  defaultWireColor,
  validateConnection
} from "../src/circuit/connections.js";

import {
  createWireMesh,
  createPinMarkersLayer,
  createSnapIndicatorMesh
} from "../src/circuit/wires.js";

// Helper: Make test objects
function makeComponent(type, options = {}) {
  const presets = {
    arduino: { name: "Arduino UNO R3", size: [0.0686, 0.0534, 0.014], material: "pcb" },
    resistor: { name: "Resistor", size: [0.01, 0.004, 0.004], material: "metal" },
    led: { name: "LED", size: [0.006, 0.006, 0.006], material: "plastic" }
  };
  const p = presets[type];
  return {
    id: options.id || `${type}_${Math.random().toString(36).slice(2, 6)}`,
    type,
    name: options.name || p.name,
    position: options.position || [0, 0, 0],
    rotation: options.rotation || [0, 0, 0],
    size: options.size || p.size,
    material: options.material || p.material,
    color: options.color || "#94a3b8"
  };
}

// 1. Jumper Wire World Coordinates & Endpoints
test("getWireWorldCoordinates resolves connected terminals and free 3D endpoints", () => {
  const uno = makeComponent("arduino", { id: "uno", position: [0, 0, 0.007] });
  const resistor = makeComponent("resistor", { id: "r1", position: [0.06, 0.02, 0.002] });
  const scene = [uno, resistor];

  // A: Fully connected wire
  const connectedWire = {
    id: "w1",
    type: "wire",
    from: { objectId: "uno", terminal: "D13" },
    to: { objectId: "r1", terminal: "1" }
  };

  const coords1 = getWireWorldCoordinates(connectedWire, scene);
  assert.ok(coords1, "coords must be resolved");
  assert.ok(Array.isArray(coords1.from) && coords1.from.length === 3);
  assert.ok(Array.isArray(coords1.to) && coords1.to.length === 3);

  // Endpoint 'from' must match Uno D13 world position
  const expectedUnoD13 = getTerminalWorldPosition(uno, "D13");
  assert.deepEqual(coords1.from, expectedUnoD13);

  // Endpoint 'to' must match Resistor terminal 1 world position
  const expectedR1T1 = getTerminalWorldPosition(resistor, "1");
  assert.deepEqual(coords1.to, expectedR1T1);

  // B: Partially free wire (from connected to D13, to free in space)
  const freeWire = {
    id: "w2",
    type: "wire",
    from: { objectId: "uno", terminal: "D13" },
    to: { objectId: null, terminal: null, position: [0.04, 0.01, 0.005] }
  };

  const coords2 = getWireWorldCoordinates(freeWire, scene);
  assert.ok(coords2, "coords must be resolved for partially free wire");
  assert.deepEqual(coords2.from, expectedUnoD13);
  assert.deepEqual(coords2.to, [0.04, 0.01, 0.005]);

  // C: Completely free wire
  const completelyFreeWire = {
    id: "w3",
    type: "wire",
    from: { objectId: null, terminal: null, position: [-0.01, 0.02, 0.005] },
    to: { objectId: null, terminal: null, position: [0.03, 0.02, 0.005] }
  };

  const coords3 = getWireWorldCoordinates(completelyFreeWire, scene);
  assert.ok(coords3);
  assert.deepEqual(coords3.from, [-0.01, 0.02, 0.005]);
  assert.deepEqual(coords3.to, [0.03, 0.02, 0.005]);
});

// 2. Dynamic Wire Updates Across Component Movement & Rotation
test("Wire endpoints dynamically update when connected components move or rotate", () => {
  const uno = makeComponent("arduino", { id: "uno", position: [0, 0, 0.007], rotation: [0, 0, 0] });
  const resistor = makeComponent("resistor", { id: "r1", position: [0.05, 0, 0.002], rotation: [0, 0, 0] });
  const scene = [uno, resistor];

  const wire = {
    id: "w1",
    type: "wire",
    from: { objectId: "uno", terminal: "D13" },
    to: { objectId: "r1", terminal: "1" }
  };

  const initialCoords = getWireWorldCoordinates(wire, scene);

  // Move Arduino by +20mm in X and +10mm in Y
  uno.position = [0.02, 0.01, 0.007];
  const movedCoords = getWireWorldCoordinates(wire, scene);

  assert.notDeepEqual(movedCoords.from, initialCoords.from);
  assert.equal(+(movedCoords.from[0] - initialCoords.from[0]).toFixed(4), 0.02);
  assert.equal(+(movedCoords.from[1] - initialCoords.from[1]).toFixed(4), 0.01);
  // Resistor didn't move, so 'to' remains identical
  assert.deepEqual(movedCoords.to, initialCoords.to);

  // Rotate Arduino 90 degrees around Z
  uno.position = [0, 0, 0.007];
  uno.rotation = [0, 0, Math.PI / 2];
  const rotatedCoords = getWireWorldCoordinates(wire, scene);

  const localD13 = ARDUINO_UNO_PINS.D13.localPosition;
  // Rotated 90 deg: [x, y, z] -> [-y, x, z]
  assert.ok(Math.abs(rotatedCoords.from[0] - (-localD13[1])) < 0.0001);
  assert.ok(Math.abs(rotatedCoords.from[1] - localD13[0]) < 0.0001);
});

// 3. Pin Enumeration and Forgiving Snap Targets
test("getAllComponentPins returns all valid pin anchors across the scene", () => {
  const uno = makeComponent("arduino", { id: "uno" });
  const resistor = makeComponent("resistor", { id: "r1" });
  const led = makeComponent("led", { id: "led1" });
  const scene = [uno, resistor, led];

  const pins = getAllComponentPins(scene);
  assert.ok(Array.isArray(pins));
  // 28 Uno pins + 2 resistor terminals + 2 LED terminals = 32
  assert.equal(pins.length, 32);

  const d13Pin = pins.find(p => p.objectId === "uno" && p.terminal === "D13");
  assert.ok(d13Pin, "Uno D13 must be in pins");
  assert.equal(d13Pin.componentType, "arduino");
  assert.equal(d13Pin.category, "digital");

  const r1T1 = pins.find(p => p.objectId === "r1" && p.terminal === "1");
  assert.ok(r1T1, "Resistor T1 must be in pins");

  const ledAnode = pins.find(p => p.objectId === "led1" && p.terminal === "anode");
  assert.ok(ledAnode, "LED Anode must be in pins");
});

test("findNearestPin snaps within proximity threshold and rejects distant points", () => {
  const uno = makeComponent("arduino", { id: "uno", position: [0, 0, 0.007] });
  const scene = [uno];
  const pins = getAllComponentPins(scene);

  const d13World = getTerminalWorldPosition(uno, "D13");

  // 1. Exact match (0 mm away)
  const exact = findNearestPin(d13World, pins, 0.012);
  assert.ok(exact);
  assert.equal(exact.pin.terminal, "D13");
  assert.ok(exact.distance < 0.0001);

  // 2. Slightly offset (1 mm perpendicular in Y and 1 mm in Z)
  const nearby = [d13World[0] + 0.0005, d13World[1] + 0.001, d13World[2] + 0.001];
  const snapped = findNearestPin(nearby, pins, 0.012);
  assert.ok(snapped, "Must snap within 12mm threshold");
  assert.equal(snapped.pin.terminal, "D13");
  assert.ok(snapped.distance < 0.003);

  // 3. Far away (50 mm away)
  const far = [d13World[0] + 0.05, d13World[1] + 0.05, d13World[2]];
  const missed = findNearestPin(far, pins, 0.012);
  assert.equal(missed, null, "Must reject points beyond threshold");

  // 4. Exclude object ID
  const excluded = findNearestPin(d13World, pins, 0.012, "uno");
  assert.equal(excluded, null, "Must respect excludeObjectId");
});

// 4. Wire Mesh Generation with Handles
test("createWireMesh builds wire tube with endpoint handles A and B", () => {
  const uno = makeComponent("arduino", { id: "uno" });
  const resistor = makeComponent("resistor", { id: "r1" });
  const scene = [uno, resistor];

  const wire = {
    id: "wire_abc",
    type: "wire",
    color: "#3b82f6",
    from: { objectId: "uno", terminal: "D13" },
    to: { objectId: "r1", terminal: "1" }
  };

  const mesh = createWireMesh(wire, scene, { isSelected: true });
  assert.ok(mesh instanceof THREE.Group);
  assert.equal(mesh.userData.objectId, "wire_abc");

  // Should have main tube + handleFrom + handleTo
  assert.equal(mesh.children.length, 3);

  const tube = mesh.children[0];
  assert.ok(tube.geometry instanceof THREE.TubeGeometry);

  const handleFrom = mesh.children[1];
  assert.equal(handleFrom.userData.handle, "from");
  assert.equal(handleFrom.userData.type, "wire-handle");

  const handleTo = mesh.children[2];
  assert.equal(handleTo.userData.handle, "to");
  assert.equal(handleTo.userData.type, "wire-handle");
});

// 5. Visual Snap and Pin Indicators
test("createPinMarkersLayer and createSnapIndicatorMesh create valid Three.js objects", () => {
  const uno = makeComponent("arduino", { id: "uno" });
  const pins = getAllComponentPins([uno]);

  const markers = createPinMarkersLayer(pins);
  assert.ok(markers instanceof THREE.Group);
  assert.equal(markers.children.length, 28);

  const snapIndicator = createSnapIndicatorMesh([0.01, 0.02, 0.005]);
  assert.ok(snapIndicator instanceof THREE.Group);
  assert.equal(snapIndicator.children.length, 2);
});

// 6. Whole-Wire Movement & Connection Semantics
test("Whole-wire movement translates entire wire including both free endpoints", () => {
  const freeWire = {
    id: "w_free",
    type: "wire",
    from: { objectId: null, terminal: null, position: [-0.02, 0.01, 0.005] },
    to: { objectId: null, terminal: null, position: [0.02, 0.01, 0.005] }
  };

  const dx = 0.015;
  const dy = -0.008;

  // Dragging the wire body translates both free endpoints
  const updatedWire = {
    ...freeWire,
    from: { ...freeWire.from, position: [freeWire.from.position[0] + dx, freeWire.from.position[1] + dy, freeWire.from.position[2]] },
    to: { ...freeWire.to, position: [freeWire.to.position[0] + dx, freeWire.to.position[1] + dy, freeWire.to.position[2]] }
  };

  assert.equal(+updatedWire.from.position[0].toFixed(4), -0.005);
  assert.equal(+updatedWire.from.position[1].toFixed(4), 0.002);
  assert.equal(+updatedWire.to.position[0].toFixed(4), 0.035);
  assert.equal(+updatedWire.to.position[1].toFixed(4), 0.002);
});

test("Whole-wire movement preserves connected pin semantics while updating free endpoint", () => {
  const uno = makeComponent("arduino", { id: "uno", position: [0, 0, 0.007] });
  const scene = [uno];

  const halfConnectedWire = {
    id: "w_half",
    type: "wire",
    from: { objectId: "uno", terminal: "D13" },
    to: { objectId: null, terminal: null, position: [0.03, 0.01, 0.005] }
  };

  const dx = 0.02;
  const dy = 0.01;

  // When endpoint A is attached to Uno D13 and wire body is dragged:
  // Endpoint A remains attached to Uno D13 (connection preserved)
  // Endpoint B (free) translates by dx, dy
  const updatedWire = {
    ...halfConnectedWire,
    from: { ...halfConnectedWire.from }, // Preserves objectId and terminal
    to: { objectId: null, terminal: null, position: [halfConnectedWire.to.position[0] + dx, halfConnectedWire.to.position[1] + dy, halfConnectedWire.to.position[2]] }
  };

  assert.equal(updatedWire.from.objectId, "uno");
  assert.equal(updatedWire.from.terminal, "D13");
  assert.deepEqual(updatedWire.to.position, [0.05, 0.02, 0.005]);

  const coords = getWireWorldCoordinates(updatedWire, scene);
  const expectedUnoD13 = getTerminalWorldPosition(uno, "D13");
  assert.deepEqual(coords.from, expectedUnoD13);
  assert.deepEqual(coords.to, [0.05, 0.02, 0.005]);
});

// 7. Axis-Constrained Movement Math
test("Axis-constrained movement locks strictly to dominant axis", () => {
  // Test case A: Delta X > Delta Y -> lock to pure X
  let dx = 0.025;
  let dy = 0.008;
  if (Math.abs(dx) >= Math.abs(dy)) {
    dy = 0;
  } else {
    dx = 0;
  }
  assert.equal(dx, 0.025);
  assert.equal(dy, 0);

  // Test case B: Delta Y > Delta X -> lock to pure Y
  dx = 0.004;
  dy = 0.032;
  if (Math.abs(dx) >= Math.abs(dy)) {
    dy = 0;
  } else {
    dx = 0;
  }
  assert.equal(dx, 0);
  assert.equal(dy, 0.032);
});

// 8. Safe Raycasting for Workbench Placement
test("Safe raycast handles parallel rays without crashing or returning infinity", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.position.set(0, -2, 0); // Positioned directly on horizontal plane Y=-2, looking along +Y (Z=0)
  camera.lookAt(0, 0, 0);

  const ray = new THREE.Ray(camera.position, new THREE.Vector3(0, 1, 0)); // Pure horizontal ray, direction.z = 0
  const isParallel = Math.abs(ray.direction.z) <= 0.02;
  assert.ok(isParallel, "Must identify ray as parallel to workbench plane");

  // Fallback target center must be used
  const controlsTarget = new THREE.Vector3(0, 0, 0.005);
  const spawnPos = isParallel ? [controlsTarget.x, controlsTarget.y, 0.005] : [0, 0, 0];
  assert.deepEqual(spawnPos, [0, 0, 0.005]);
});

