import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { FreeFlyController } from "../src/camera/freeFlyControls.js";

// Mock minimal DOM element for headless testing
function createMockDomElement() {
  const listeners = {};
  return {
    addEventListener(event, fn) {
      listeners[event] = listeners[event] || [];
      listeners[event].push(fn);
    },
    removeEventListener(event, fn) {
      if (listeners[event]) {
        listeners[event] = listeners[event].filter(cb => cb !== fn);
      }
    },
    setPointerCapture() {},
    releasePointerCapture() {},
    _trigger(event, data) {
      (listeners[event] || []).forEach(fn => fn(data));
    }
  };
}

function createMockOrbitControls(camera) {
  return {
    camera,
    enabled: true,
    target: new THREE.Vector3(0, 0, 0),
    update() {},
    dispose() {}
  };
}

test("FreeFlyController initializes orientation angles and extracts yaw/pitch correctly", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.up.set(0, 0, 1);
  camera.position.set(0, -2, 1);
  camera.lookAt(0, 0, 0); // Looking towards +Y and down slightly towards origin

  const dom = createMockDomElement();
  const orbit = createMockOrbitControls(camera);
  const controller = new FreeFlyController(camera, dom, orbit, { isEcad: true, initialMode: "orbit" });

  assert.equal(controller.mode, "orbit");
  assert.equal(orbit.enabled, true);

  // Check pitch and yaw
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  assert(Math.abs(Math.sin(controller.pitch) - dir.z) < 1e-4);

  // Forward vector is strictly horizontal (Z component = 0)
  const fwd = controller.getHorizontalForward();
  assert.equal(fwd.z, 0);
  assert(Math.abs(fwd.length() - 1.0) < 1e-4);

  // Right vector is perpendicular to forward on XY plane
  const right = controller.getHorizontalRight();
  assert.equal(right.z, 0);
  assert(Math.abs(right.length() - 1.0) < 1e-4);
  assert(Math.abs(fwd.dot(right)) < 1e-4);

  controller.dispose();
});

test("Diagonal movement is normalized and does not exceed straight flight speed", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.up.set(0, 0, 1);
  camera.position.set(0, 0, 0);

  const dom = createMockDomElement();
  const orbit = createMockOrbitControls(camera);
  const controller = new FreeFlyController(camera, dom, orbit, { speedEcad: 1.0, isEcad: true, initialMode: "free", maxDelta: null });

  // 1. Move straight forward (W only) for 1 second
  controller.keys.forward = true;
  controller.update(1.0);
  const straightDist = camera.position.length();
  assert(Math.abs(straightDist - 1.0) < 1e-3, `Expected 1.0m, got ${straightDist}`);

  // Reset position
  camera.position.set(0, 0, 0);
  controller.resetKeys();

  // 2. Move diagonally (W + D) for 1 second
  controller.keys.forward = true;
  controller.keys.right = true;
  controller.update(1.0);
  const diagonalDist = camera.position.length();

  // Diagonal speed MUST equal straight speed (not 1.414x faster!)
  assert(
    Math.abs(diagonalDist - 1.0) < 1e-3,
    `Diagonal movement was ${diagonalDist}m, expected exactly 1.0m (not faster than straight)`
  );

  controller.dispose();
});

test("Right-mouse look updates camera pitch and yaw without gimbal lock", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.up.set(0, 0, 1);
  camera.position.set(0, 0, 0);
  camera.lookAt(0, 1, 0); // Looking along +Y

  const dom = createMockDomElement();
  const orbit = createMockOrbitControls(camera);
  const controller = new FreeFlyController(camera, dom, orbit, { lookSensitivity: 0.01, initialMode: "orbit" });

  const initialDir = new THREE.Vector3();
  camera.getWorldDirection(initialDir);

  // Apply look delta (turn right and look up)
  controller.applyLookDelta(20, -10);

  const newDir = new THREE.Vector3();
  camera.getWorldDirection(newDir);

  // Camera direction must have updated
  assert.notDeepEqual(newDir, initialDir);
  assert(newDir.x > 0, "Yaw should rotate towards +X when turning right");
  assert(newDir.z > 0, "Pitch should look up when deltaY < 0");

  // Pitch is clamped to prevent flipping upside down
  controller.applyLookDelta(0, -10000);
  assert(controller.pitch <= (Math.PI / 2) - 0.02);

  controller.applyLookDelta(0, 20000);
  assert(controller.pitch >= -(Math.PI / 2) + 0.02);

  controller.dispose();
});

test("Mode toggle disables OrbitControls in free mode and re-enables in orbit mode", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  const dom = createMockDomElement();
  const orbit = createMockOrbitControls(camera);
  const controller = new FreeFlyController(camera, dom, orbit, { initialMode: "orbit" });

  assert.equal(controller.mode, "orbit");
  assert.equal(orbit.enabled, true);

  // Switch to free-fly
  controller.setMode("free");
  assert.equal(controller.mode, "free");
  assert.equal(orbit.enabled, false);

  // Switch back to orbit
  controller.setMode("orbit");
  assert.equal(controller.mode, "orbit");
  assert.equal(orbit.enabled, true);

  controller.dispose();
});

test("Smooth navigation animation glides to target without instant teleport jumps", () => {
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
  camera.position.set(0, 0, 1);
  const dom = createMockDomElement();
  const orbit = createMockOrbitControls(camera);
  const controller = new FreeFlyController(camera, dom, orbit, { initialMode: "free", maxDelta: null });

  const startPos = camera.position.clone();
  const targetPos = new THREE.Vector3(2, 3, 0.5);
  const targetLook = new THREE.Vector3(2, 3, 0);

  controller.animateTo(targetPos, targetLook, 0.4);
  assert.equal(controller.animating, true);

  // Advance halfway
  controller.update(0.2);
  assert.equal(controller.animating, true);
  assert(camera.position.x > startPos.x && camera.position.x < targetPos.x);

  // Complete animation
  controller.update(0.3);
  assert.equal(controller.animating, false);
  assert(camera.position.distanceTo(targetPos) < 1e-4);

  controller.dispose();
});
