import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  isPlacementOverlapping,
  findAvailableWorkbenchPlacement
} from "../src/circuit/placement.js";
import {
  COMPONENT_TERMINALS,
  getAvailableTerminals,
  getTerminalWorldPosition,
  attachPinColliders
} from "../src/circuit/pins.js";

test("isPlacementOverlapping correctly detects bounding box collisions and clearances", () => {
  const arduinoSize = [0.0686, 0.0534, 0.014];
  const breadboardSize = [0.082, 0.054, 0.009];

  // At the same center position (0, 0), they must collide
  assert.equal(
    isPlacementOverlapping([0, 0], arduinoSize, [0, 0, 0], [0, 0], breadboardSize, [0, 0, 0], 0.016),
    true,
    "Identical positions must overlap"
  );

  // Partial overlap
  assert.equal(
    isPlacementOverlapping([0, 0], arduinoSize, [0, 0, 0], [0.04, 0], breadboardSize, [0, 0, 0], 0.016),
    true,
    "Partial overlap must be detected"
  );

  // Well separated (> half widths + gap: 0.0343 + 0.041 + 0.016 = 0.0913m)
  assert.equal(
    isPlacementOverlapping([0, 0], arduinoSize, [0, 0, 0], [0.10, 0], breadboardSize, [0, 0, 0], 0.016),
    false,
    "Separated components with clear margin must not overlap"
  );
});

test("findAvailableWorkbenchPlacement places consecutive components without overlapping", () => {
  const components = [
    { type: "arduino", size: [0.0686, 0.0534, 0.014], name: "Arduino Uno" },
    { type: "breadboard", size: [0.082, 0.054, 0.009], name: "Breadboard" },
    { type: "resistor", size: [0.01, 0.004, 0.004], name: "Resistor" },
    { type: "led", size: [0.005, 0.005, 0.018], name: "LED" },
    { type: "mcu", size: [0.012, 0.012, 0.004], name: "MCU" },
    { type: "pcb", size: [0.1, 0.06, 0.0016], name: "PCB" }
  ];

  const placedScene = [];
  const anchor = [0, 0];

  for (const c of components) {
    const pos = findAvailableWorkbenchPlacement(anchor, c.size, placedScene, true);
    assert.ok(Array.isArray(pos) && pos.length === 3, "Position must be 3D [x, y, z]");
    // Target Z must rest on floor (z = height / 2)
    assert.equal(pos[2], c.size[2] / 2, `Component ${c.type} must rest on floor with z = h/2`);

    // Verify no collision with any already placed component
    for (const prev of placedScene) {
      const overlaps = isPlacementOverlapping(
        pos, c.size, [0, 0, 0],
        prev.position, prev.size, prev.rotation || [0, 0, 0],
        0.016
      );
      assert.equal(overlaps, false, `New component ${c.type} must not overlap previous ${prev.type}`);
    }

    placedScene.push({
      id: `obj_${c.type}`,
      type: c.type,
      name: c.name,
      size: c.size,
      position: pos,
      rotation: [0, 0, 0]
    });
  }

  assert.equal(placedScene.length, 6, "All 6 components must be placed");
});

test("LED physical dimensions, upright orientation, and lead terminal coordinates", () => {
  const ledObj = {
    id: "led_test",
    type: "led",
    name: "LED Red",
    size: [0.005, 0.005, 0.018],
    position: [0.05, 0.02, 0.009], // Resting on workbench floor z=0
    rotation: [0, 0, 0]
  };

  const terms = getAvailableTerminals(ledObj);
  assert.equal(terms.length, 2, "LED must have exactly 2 terminals");

  const anode = terms.find(t => t.id === "anode");
  const cathode = terms.find(t => t.id === "cathode");
  assert.ok(anode && cathode, "LED must have anode and cathode");

  // Lead spacing should be 2.54 mm (0.1 in), i.e. +/- 1.27 mm
  assert.equal(anode.localPosition[0], -0.00127, "Anode lead local X must be -1.27 mm");
  assert.equal(cathode.localPosition[0], 0.00127, "Cathode lead local X must be +1.27 mm");

  // Leads point downward to -halfHeight (-0.009m)
  assert.equal(anode.localPosition[2], -0.009, "Anode lead bottom must touch floor at local Z = -halfHeight");
  assert.equal(cathode.localPosition[2], -0.009, "Cathode lead bottom must touch floor at local Z = -halfHeight");

  // In world space (object placed at z = 0.009), lead tips touch workbench surface at z = 0
  const anodeWorld = getTerminalWorldPosition(ledObj, "anode");
  const cathodeWorld = getTerminalWorldPosition(ledObj, "cathode");

  assert.ok(Math.abs(anodeWorld[2] - 0) < 1e-6, "Anode lead tip in world space must touch workbench floor z=0");
  assert.ok(Math.abs(cathodeWorld[2] - 0) < 1e-6, "Cathode lead tip in world space must touch workbench floor z=0");

  assert.ok(Math.abs(anodeWorld[0] - (0.05 - 0.00127)) < 1e-6, "Anode lead world X matches position offset");
  assert.ok(Math.abs(cathodeWorld[0] - (0.05 + 0.00127)) < 1e-6, "Cathode lead world X matches position offset");
});

test("LED colliders attach to physical lead terminals and raycast hits leads", () => {
  const ledObj = {
    id: "led_test",
    type: "led",
    name: "LED Red",
    size: [0.005, 0.005, 0.018],
    position: [0, 0, 0.009],
    rotation: [0, 0, 0]
  };

  const root = new THREE.Group();
  root.position.set(...ledObj.position);
  attachPinColliders(root, ledObj);
  root.updateMatrixWorld(true);

  const colliders = root.children.filter(c => c.userData?.type === "component-pin");
  assert.equal(colliders.length, 2, "LED must have 2 pin colliders");

  const anodeCol = colliders.find(c => c.userData.terminal === "anode");
  const cathodeCol = colliders.find(c => c.userData.terminal === "cathode");
  assert.ok(anodeCol && cathodeCol, "Colliders for anode and cathode must exist");

  assert.equal(anodeCol.position.x, -0.00127);
  assert.equal(anodeCol.position.z, -0.009);

  // Raycast down directly onto anode collider
  const rayOrigin = new THREE.Vector3(-0.00127, 0, 0.05);
  const rayDir = new THREE.Vector3(0, 0, -1);
  const raycaster = new THREE.Raycaster(rayOrigin, rayDir);

  const hits = raycaster.intersectObjects(root.children, true);
  assert.ok(hits.length > 0, "Raycast must intersect LED pin collider");
  assert.equal(hits[0].object.userData.terminal, "anode");
});
