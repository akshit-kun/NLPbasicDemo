// 3D physical wire mesh generation, handles, and visual snapping indicators for Three.js.

import * as THREE from "three";
import { getWireWorldCoordinates, defaultWireColor } from "./connections.js";

/**
 * Computes an obstacle-aware 3D wire curve that clears component bodies,
 * especially protected clearance zones around LEDs, resistors, and buttons.
 * @param {THREE.Vector3} p1 Start endpoint (at terminal socket)
 * @param {THREE.Vector3} p2 End endpoint (at terminal socket)
 * @param {object} wire Wire descriptor
 * @param {Array<object>} scene Scene objects
 * @param {object} [options={}] Options
 * @returns {THREE.CubicBezierCurve3}
 */
export function computeObstacleAwareWirePath(p1, p2, wire, scene = [], options = {}) {
  const p1Vec = p1 instanceof THREE.Vector3 ? p1.clone() : new THREE.Vector3(...p1);
  const p2Vec = p2 instanceof THREE.Vector3 ? p2.clone() : new THREE.Vector3(...p2);

  const dx = p2Vec.x - p1Vec.x;
  const dy = p2Vec.y - p1Vec.y;
  const distXY = Math.hypot(dx, dy);

  // Scaled natural arch height (between 8mm and 36mm)
  let archHeight = Math.min(0.036, Math.max(0.008, distXY * 0.30));

  // Determine terminal / component types at each end
  const fromObj = Array.isArray(scene) ? scene.find(o => o.id === wire?.from?.objectId) : null;
  const toObj = Array.isArray(scene) ? scene.find(o => o.id === wire?.to?.objectId) : null;
  const fromTerm = (wire?.from?.terminal || "").toLowerCase();
  const toTerm = (wire?.to?.terminal || "").toLowerCase();

  const isFromLed = fromObj?.type === "led" && (fromTerm === "anode" || fromTerm === "cathode");
  const isToLed = toObj?.type === "led" && (toTerm === "anode" || toTerm === "cathode");

  const zTakeoff1 = isFromLed ? 0.0035 : 0.0090;
  const zTakeoff2 = isToLed ? 0.0035 : 0.0090;

  // Initial control points: start with gentle upward takeoff
  let c1 = new THREE.Vector3(
    p1Vec.x + dx * 0.15,
    p1Vec.y + dy * 0.15,
    p1Vec.z + zTakeoff1 + archHeight
  );
  let c2 = new THREE.Vector3(
    p2Vec.x - dx * 0.15,
    p2Vec.y - dy * 0.15,
    p2Vec.z + zTakeoff2 + archHeight
  );

  // Protected visual clearance zone around the LED body (7.5mm radius = 15mm clear zone)
  const led = Array.isArray(scene) ? scene.find(o => o.type === "led") : null;
  if (led) {
    const ledX = led.position ? led.position[0] : 0;
    const ledY = led.position ? led.position[1] : 0.00381;
    const clearanceRadius = 0.0075;

    const connectsToLed = isFromLed || isToLed;

    if (connectsToLed) {
      // Wire connecting to LED anode or row 15: route smoothly around the outer left (-X) side
      if (fromTerm === "anode" || toTerm === "anode" || fromTerm === "b15" || toTerm === "b15" || fromTerm === "a15") {
        const detourX = ledX - 0.0070; // 7mm left of center (LED radius 2.5mm -> 4.5mm clearance)
        const midY = (p1Vec.y + p2Vec.y) / 2;
        c1.x = Math.min(c1.x, detourX);
        c2.x = Math.min(c2.x, detourX);
        c1.y = midY + 0.0015;
        c2.y = midY - 0.0015;
        c1.z = Math.max(c1.z, p1Vec.z + zTakeoff1 + 0.003);
        c2.z = Math.max(c2.z, p2Vec.z + zTakeoff2 + 0.003);
      }
      // Wire connecting to LED cathode or row 16: route smoothly around the outer right (+X) side
      else if (fromTerm === "cathode" || toTerm === "cathode" || fromTerm === "b16" || toTerm === "b16" || fromTerm === "a16") {
        const detourX = ledX + 0.0070; // 7mm right of center (LED radius 2.5mm -> 4.5mm clearance)
        const midY = (p1Vec.y + p2Vec.y) / 2;
        c1.x = Math.max(c1.x, detourX);
        c2.x = Math.max(c2.x, detourX);
        c1.y = midY - 0.0015;
        c2.y = midY + 0.0015;
        c1.z = Math.max(c1.z, p1Vec.z + zTakeoff1 + 0.003);
        c2.z = Math.max(c2.z, p2Vec.z + zTakeoff2 + 0.003);
      }
    } else {
      // General wire: check distance from LED center to the 2D line segment
      const lenSq = dx * dx + dy * dy;
      if (lenSq > 1e-8) {
        let t = Math.max(0, Math.min(1, ((ledX - p1Vec.x) * dx + (ledY - p1Vec.y) * dy) / lenSq));
        const projX = p1Vec.x + t * dx;
        const projY = p1Vec.y + t * dy;
        const dist = Math.hypot(ledX - projX, ledY - projY);

        if (dist < clearanceRadius) {
          // Push control points outward away from LED center
          let normX = -(p2Vec.y - p1Vec.y);
          let normY = p2Vec.x - p1Vec.x;
          const normLen = Math.hypot(normX, normY) || 1;
          normX /= normLen;
          normY /= normLen;

          // Choose direction pointing away from LED
          const toObsX = ledX - projX;
          const toObsY = ledY - projY;
          if (normX * toObsX + normY * toObsY > 0) {
            normX = -normX;
            normY = -normY;
          }

          const pushDist = (clearanceRadius - dist) + 0.0035;
          c1.x += normX * pushDist;
          c1.y += normY * pushDist;
          c2.x += normX * pushDist;
          c2.y += normY * pushDist;
        }
      }
    }
  }

  // Multi-wire layering: give extra elevation to ground and return wires
  if (toTerm.includes("gnd") || fromTerm.includes("gnd")) {
    c1.z += 0.005;
    c2.z += 0.005;
  }

  // Outside perimeter routing around breadboard
  if (wire?.routing === "outside" || options?.routing === "outside") {
    const bb = Array.isArray(scene) ? scene.find(o => o.type === "breadboard") : null;
    if (bb) {
      const bbY = bb.position ? bb.position[1] : 0;
      const bbHalfD = (bb.size ? bb.size[1] : 0.054) / 2;
      const detourY = bbY - bbHalfD - 0.014;
      c1.y = detourY;
      c2.y = detourY;
      c1.z += 0.007;
      c2.z += 0.007;
    }
  }

  // Enforce minimum height above breadboard surface to avoid sagging into plastic
  const breadboard = Array.isArray(scene) ? scene.find(o => o.type === "breadboard") : null;
  if (breadboard) {
    const bbTopZ = (breadboard.position ? breadboard.position[2] : 0) + 0.0045;
    const minCableZ = bbTopZ + 0.002;
    if (c1.z < minCableZ) c1.z = minCableZ;
    if (c2.z < minCableZ) c2.z = minCableZ;
  }

  // Ensure c1.z > p1Vec.z and c2.z > p2Vec.z for arch assertions
  if (c1.z <= p1Vec.z) c1.z = p1Vec.z + 0.005;
  if (c2.z <= p2Vec.z) c2.z = p2Vec.z + 0.005;

  return new THREE.CubicBezierCurve3(p1Vec, c1, c2, p2Vec);
}

/**
 * Creates an authentic, prominent 3D Dupont jumper wire with compact connector housings,
 * strain relief sections, contact pin tips, handles, and an obstacle-aware insulated cable arch.
 * @param {object} wire Wire or connection descriptor: { id, from, to, color }
 * @param {Array<object>} scene Scene objects list
 * @param {object} [options={}] Options { isSelected, wireRadius }
 * @returns {THREE.Group | null} Wire mesh group or null if endpoints cannot be resolved
 */
export function createWireMesh(wire, scene, options = {}) {
  if (!wire || !scene) return null;

  const endpoints = getWireWorldCoordinates(wire, scene);
  if (!endpoints || !endpoints.from || !endpoints.to) return null;

  const p1 = new THREE.Vector3(...endpoints.from);
  const p2 = new THREE.Vector3(...endpoints.to);

  const curve = computeObstacleAwareWirePath(p1, p2, wire, scene, options);
  const wireRadius = options.wireRadius || 0.00095; // ~1.9 mm outer diameter flexible insulated jumper wire
  const tubeGeometry = new THREE.TubeGeometry(curve, 44, wireRadius, 10, false);

  const isSelected = Boolean(options.isSelected);
  const wireColor = wire.color ||
    (wire.from?.terminal && wire.to?.terminal
      ? defaultWireColor(wire.from.terminal, wire.to.terminal)
      : "#3b82f6");

  const wireMaterial = new THREE.MeshStandardMaterial({
    color: isSelected ? "#38bdf8" : wireColor,
    roughness: 0.28,
    metalness: 0.12,
    emissive: isSelected ? "#0284c7" : wireColor,
    emissiveIntensity: isSelected ? 0.45 : 0.18
  });

  const wireMesh = new THREE.Mesh(tubeGeometry, wireMaterial);
  wireMesh.castShadow = true;
  wireMesh.userData = {
    objectId: wire.id,
    connectionId: wire.id,
    type: "wire-body"
  };

  const group = new THREE.Group();
  group.name = `wire_${wire.id}`;
  group.userData = {
    objectId: wire.id,
    connectionId: wire.id,
    type: "wire"
  };
  group.add(wireMesh);

  // Identify endpoint target component types for connector customization
  const fromObj = Array.isArray(scene) ? scene.find(o => o.id === wire?.from?.objectId) : null;
  const toObj = Array.isArray(scene) ? scene.find(o => o.id === wire?.to?.objectId) : null;
  const fromTerm = (wire?.from?.terminal || "").toLowerCase();
  const toTerm = (wire?.to?.terminal || "").toLowerCase();

  const isFromLed = fromObj?.type === "led" && (fromTerm === "anode" || fromTerm === "cathode");
  const isToLed = toObj?.type === "led" && (toTerm === "anode" || toTerm === "cathode");

  // Helper to build realistic compact Dupont connector boot assembly for an endpoint handle
  const buildConnectorBoot = (handleKey, pos, isSel, isLedTerminal) => {
    const handleGroup = new THREE.Group();
    handleGroup.name = `handle_${handleKey}_${wire.id}`;
    handleGroup.position.copy(pos);
    handleGroup.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };

    if (isLedTerminal) {
      // Slim terminal sleeve at base of LED lead (stays completely below the LED lens!)
      // 1. Slim crimp sleeve (1.3mm outer diameter, 2.4mm tall)
      const sleeveGeo = new THREE.CylinderGeometry(0.00065, 0.00065, 0.0024, 10);
      sleeveGeo.rotateX(Math.PI / 2);
      const sleeveMat = new THREE.MeshStandardMaterial({
        color: isSel ? "#38bdf8" : "#334155",
        roughness: 0.4,
        metalness: 0.3
      });
      const sleeveMesh = new THREE.Mesh(sleeveGeo, sleeveMat);
      sleeveMesh.position.set(0, 0, 0.0012);
      sleeveMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(sleeveMesh);

      // 2. Small strain collar
      const collarGeo = new THREE.CylinderGeometry(0.0005, 0.00065, 0.0008, 10);
      collarGeo.rotateX(Math.PI / 2);
      const collarMat = new THREE.MeshStandardMaterial({
        color: isSel ? "#7dd3fc" : "#475569",
        roughness: 0.35,
        metalness: 0.2
      });
      const collarMesh = new THREE.Mesh(collarGeo, collarMat);
      collarMesh.position.set(0, 0, 0.0028);
      collarMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(collarMesh);

      // 3. Metallic contact pin tip extending down into breadboard socket
      const pinTipGeo = new THREE.CylinderGeometry(0.0003, 0.0003, 0.0025, 8);
      pinTipGeo.rotateX(Math.PI / 2);
      const pinTipMat = new THREE.MeshStandardMaterial({
        color: "#e2e8f0",
        metalness: 0.9,
        roughness: 0.2
      });
      const pinTipMesh = new THREE.Mesh(pinTipGeo, pinTipMat);
      pinTipMesh.position.set(0, 0, -0.00125);
      pinTipMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(pinTipMesh);

      // 4. Slim top collar ring
      const topRingGeo = new THREE.CylinderGeometry(0.00055, 0.00055, 0.0004, 10);
      topRingGeo.rotateX(Math.PI / 2);
      const topRingMesh = new THREE.Mesh(topRingGeo, collarMat);
      topRingMesh.position.set(0, 0, 0.0032);
      topRingMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(topRingMesh);

      // 5. Invisible Raycast Hitbox
      const hitGeo = new THREE.SphereGeometry(0.007, 12, 8);
      const hitMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(0, 0, 0.002);
      hitMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(hitMesh);
    } else {
      // Standard Male Dupont Jumper Connector
      // 1. Compact rectangular Dupont housing (2.1mm x 2.1mm x 7.5mm tall)
      const bootGeo = new THREE.BoxGeometry(0.0021, 0.0021, 0.0075);
      const bootMat = new THREE.MeshStandardMaterial({
        color: isSel ? "#38bdf8" : "#1e293b",
        roughness: 0.45,
        metalness: 0.15
      });
      const bootMesh = new THREE.Mesh(bootGeo, bootMat);
      bootMesh.position.set(0, 0, 0.00375); // Centers housing from z=0 to z=0.0075m
      bootMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(bootMesh);

      // 2. Small strain relief collar section where cable emerges
      const collarGeo = new THREE.CylinderGeometry(0.0011, 0.0013, 0.0015, 12);
      collarGeo.rotateX(Math.PI / 2);
      const collarMat = new THREE.MeshStandardMaterial({
        color: isSel ? "#7dd3fc" : "#334155",
        roughness: 0.35,
        metalness: 0.25
      });
      const collarMesh = new THREE.Mesh(collarGeo, collarMat);
      collarMesh.position.set(0, 0, 0.00825);
      collarMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(collarMesh);

      // 3. Metallic pin contact tip inserted into terminal socket
      const pinTipGeo = new THREE.CylinderGeometry(0.0003, 0.0003, 0.0028, 8);
      pinTipGeo.rotateX(Math.PI / 2);
      const pinTipMat = new THREE.MeshStandardMaterial({
        color: "#e2e8f0",
        metalness: 0.9,
        roughness: 0.2
      });
      const pinTipMesh = new THREE.Mesh(pinTipGeo, pinTipMat);
      pinTipMesh.position.set(0, 0, -0.0014);
      pinTipMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(pinTipMesh);

      // 4. Slim top cap ring
      const topCapGeo = new THREE.CylinderGeometry(0.00075, 0.00075, 0.0005, 10);
      topCapGeo.rotateX(Math.PI / 2);
      const topCapMesh = new THREE.Mesh(topCapGeo, collarMat);
      topCapMesh.position.set(0, 0, 0.00925);
      topCapMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(topCapMesh);

      // 5. Invisible Raycast Hitbox (transparent, zero opacity, non-interfering)
      const hitGeo = new THREE.SphereGeometry(0.008, 12, 8);
      const hitMat = new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false
      });
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.set(0, 0, 0.0045);
      hitMesh.userData = { objectId: wire.id, handle: handleKey, type: "wire-handle" };
      handleGroup.add(hitMesh);
    }

    return handleGroup;
  };

  const handleFrom = buildConnectorBoot("from", p1, isSelected, isFromLed);
  group.add(handleFrom);

  const handleTo = buildConnectorBoot("to", p2, isSelected, isToLed);
  group.add(handleTo);

  return group;
}

/**
 * Creates visual indicators for candidate pin anchors across components.
 * @param {Array<object>} pins Pin descriptors from getAllComponentPins
 * @returns {THREE.Group}
 */
export function createPinMarkersLayer(pins) {
  const layer = new THREE.Group();
  layer.name = "pin_markers_layer";
  if (!Array.isArray(pins) || pins.length === 0) return layer;

  const ringGeo = new THREE.RingGeometry(0.0012, 0.0024, 16);

  const colorMap = {
    power: "#ef4444",
    ground: "#10b981",
    digital: "#3b82f6",
    analog: "#f59e0b",
    gpio: "#3b82f6",
    passive: "#8b5cf6",
    anode: "#ef4444",
    cathode: "#10b981"
  };

  for (const pin of pins) {
    const color = colorMap[pin.category] || "#06b6d4";
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
      depthTest: false
    });

    const marker = new THREE.Mesh(ringGeo, mat);
    marker.position.set(pin.worldPosition[0], pin.worldPosition[1], pin.worldPosition[2] + 0.0005);
    marker.renderOrder = 998;
    marker.userData = {
      type: "pin-marker",
      objectId: pin.objectId,
      terminal: pin.terminal,
      pinName: pin.pinName
    };
    layer.add(marker);
  }

  return layer;
}

/**
 * Creates a glowing snap highlight indicator mesh at a target pin position.
 * @param {[number, number, number]} position World coordinates
 * @param {string} [color="#06b6d4"]
 * @returns {THREE.Group}
 */
export function createSnapIndicatorMesh(position, color = "#06b6d4") {
  const group = new THREE.Group();
  group.name = "snap_indicator";
  if (!position) return group;

  // Outer glowing torus ring
  const torusGeo = new THREE.TorusGeometry(0.0035, 0.0008, 12, 24);
  const torusMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });
  const torus = new THREE.Mesh(torusGeo, torusMat);
  torus.position.set(position[0], position[1], position[2] + 0.001);
  torus.renderOrder = 999;
  group.add(torus);

  // Inner pulsing beacon point
  const sphereGeo = new THREE.SphereGeometry(0.0015, 12, 10);
  const sphereMat = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });
  const sphere = new THREE.Mesh(sphereGeo, sphereMat);
  sphere.position.set(position[0], position[1], position[2] + 0.002);
  sphere.renderOrder = 1000;
  group.add(sphere);

  return group;
}

/**
 * Creates a dual-ring glowing snap highlight for two breadboard holes (e.g. LED seating).
 * @param {[number, number, number]} pos1 World position of hole 1
 * @param {[number, number, number]} pos2 World position of hole 2
 * @param {string} [color="#06b6d4"]
 * @returns {THREE.Group}
 */
export function createDualSnapIndicatorMesh(pos1, pos2, color = "#06b6d4") {
  const group = new THREE.Group();
  group.name = "dual_snap_indicator";
  if (!pos1 || !pos2) return group;

  const ringGeo = new THREE.TorusGeometry(0.0026, 0.0006, 12, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });

  const ring1 = new THREE.Mesh(ringGeo, ringMat);
  ring1.position.set(pos1[0], pos1[1], pos1[2] + 0.001);
  ring1.renderOrder = 999;
  group.add(ring1);

  const ring2 = new THREE.Mesh(ringGeo, ringMat);
  ring2.position.set(pos2[0], pos2[1], pos2[2] + 0.001);
  ring2.renderOrder = 999;
  group.add(ring2);

  const lineGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(pos1[0], pos1[1], pos1[2] + 0.0015),
    new THREE.Vector3(pos2[0], pos2[1], pos2[2] + 0.0015)
  ]);
  const lineMat = new THREE.LineBasicMaterial({ color: "#38bdf8", depthTest: false, transparent: true, opacity: 0.9 });
  const bridgeLine = new THREE.Line(lineGeo, lineMat);
  bridgeLine.renderOrder = 1000;
  group.add(bridgeLine);

  return group;
}

/**
 * Creates a glowing hover highlight mesh at a target pin world position.
 * @param {[number, number, number]} position World coordinates [x, y, z]
 * @param {string} [color="#38bdf8"] Highlight color (cyan default)
 * @returns {THREE.Group}
 */
export function createPinHoverIndicator(position, color = "#38bdf8") {
  const group = new THREE.Group();
  group.name = "pin_hover_indicator";
  group.userData = { type: "pin-hover-indicator" };
  if (!position) return group;

  group.position.set(position[0], position[1], position[2]);

  // Glowing hover torus ring
  const ringGeo = new THREE.TorusGeometry(0.0024, 0.0005, 12, 24);
  const ringMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.95
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.set(0, 0, 0.001);
  ring.renderOrder = 999;
  group.add(ring);

  // Soft hover halo
  const haloGeo = new THREE.CircleGeometry(0.0022, 16);
  const haloMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.35,
    side: THREE.DoubleSide
  });
  const halo = new THREE.Mesh(haloGeo, haloMat);
  halo.position.set(0, 0, 0.0009);
  halo.renderOrder = 998;
  group.add(halo);

  return group;
}

/**
 * Creates a prominent glowing selection halo at a selected pin world position.
 * @param {[number, number, number]} position World coordinates [x, y, z]
 * @param {string} [color="#f59e0b"] Selection color (amber default)
 * @returns {THREE.Group}
 */
export function createPinSelectionIndicator(position, color = "#f59e0b") {
  const group = new THREE.Group();
  group.name = "pin_selection_indicator";
  group.userData = { type: "pin-selection-indicator" };
  if (!position) return group;

  group.position.set(position[0], position[1], position[2]);

  // Outer primary selection ring
  const torusGeo = new THREE.TorusGeometry(0.0032, 0.0007, 12, 24);
  const torusMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.98
  });
  const torus = new THREE.Mesh(torusGeo, torusMat);
  torus.position.set(0, 0, 0.0012);
  torus.renderOrder = 1000;
  group.add(torus);

  // Inner beacon point
  const beaconGeo = new THREE.SphereGeometry(0.0012, 12, 10);
  const beaconMat = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    depthTest: false,
    transparent: true,
    opacity: 0.98
  });
  const beacon = new THREE.Mesh(beaconGeo, beaconMat);
  beacon.position.set(0, 0, 0.002);
  beacon.renderOrder = 1001;
  group.add(beacon);

  // Concentric outer aura ring
  const auraGeo = new THREE.RingGeometry(0.0036, 0.0044, 20);
  const auraMat = new THREE.MeshBasicMaterial({
    color,
    depthTest: false,
    transparent: true,
    opacity: 0.6,
    side: THREE.DoubleSide
  });
  const aura = new THREE.Mesh(auraGeo, auraMat);
  aura.position.set(0, 0, 0.001);
  aura.renderOrder = 999;
  group.add(aura);

  return group;
}

/**
 * Creates 3D billboard labels placed near their physical pin coordinates.
 * @param {Array<object>} pins Pin descriptors from getAllComponentPins
 * @param {object} [options={}]
 * @returns {THREE.Group}
 */
export function createPinLabelsLayer(pins, options = {}) {
  const group = new THREE.Group();
  group.name = "pin_labels_layer";
  group.userData = { type: "pin-labels-layer" };
  group.visible = options.showLabels !== false;
  if (!Array.isArray(pins) || pins.length === 0) return group;

  const hasCanvas = typeof document !== "undefined" && typeof document.createElement === "function";

  const categoryColors = {
    power: "#ef4444",
    ground: "#10b981",
    digital: "#38bdf8",
    analog: "#f59e0b",
    gpio: "#38bdf8",
    passive: "#a855f7",
    anode: "#ef4444",
    cathode: "#10b981"
  };

  for (const pin of pins) {
    if (pin.componentType === "breadboard") {
      // Solderless breadboard has silk-screen row/column markings textured directly onto its top surface.
      // We skip individual billboard sprites for breadboard holes to prevent 400+ overlapping overlays.
      continue;
    }
    const catColor = categoryColors[pin.category] || "#38bdf8";

    // Position label slightly offset in Y (inward towards board) and slightly raised in Z
    const yOffset = (pin.worldPosition[1] >= 0) ? -0.0045 : 0.0045;
    const posX = pin.worldPosition[0];
    const posY = pin.worldPosition[1] + yOffset;
    const posZ = pin.worldPosition[2] + 0.0035;

    if (hasCanvas) {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 112;
        canvas.height = 40;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          // Dark background pill
          ctx.fillStyle = "rgba(15, 23, 42, 0.92)";
          ctx.strokeStyle = catColor;
          ctx.lineWidth = 3.5;
          if (typeof ctx.roundRect === "function") {
            ctx.beginPath();
            ctx.roundRect(3, 3, 106, 34, 7);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(3, 3, 106, 34);
            ctx.strokeRect(3, 3, 106, 34);
          }

          // Pin text
          ctx.fillStyle = "#ffffff";
          ctx.font = "bold 20px 'Segoe UI', system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(pin.terminal, 56, 20);

          const texture = new THREE.CanvasTexture(canvas);
          texture.minFilter = THREE.LinearFilter;
          const material = new THREE.SpriteMaterial({
            map: texture,
            depthTest: false,
            transparent: true
          });
          const sprite = new THREE.Sprite(material);
          sprite.scale.set(0.0085, 0.003, 1);
          sprite.position.set(posX, posY, posZ);
          sprite.renderOrder = 1000;
          sprite.userData = {
            type: "component-pin",
            objectId: pin.objectId,
            terminal: pin.terminal,
            pinName: pin.pinName,
            category: pin.category
          };
          group.add(sprite);
          continue;
        }
      } catch (_) {}
    }

    // Fallback for non-canvas environments (e.g. Node tests)
    const fallbackGeo = new THREE.PlaneGeometry(0.006, 0.0025);
    const fallbackMat = new THREE.MeshBasicMaterial({ color: catColor, side: THREE.DoubleSide });
    const fallbackMesh = new THREE.Mesh(fallbackGeo, fallbackMat);
    fallbackMesh.position.set(posX, posY, posZ);
    fallbackMesh.userData = {
      type: "component-pin",
      objectId: pin.objectId,
      terminal: pin.terminal,
      pinName: pin.pinName
    };
    group.add(fallbackMesh);
  }

  return group;
}

/**
 * Dispose of all geometries and materials in a Three.js object tree to prevent memory leaks.
 * @param {THREE.Object3D} root
 */
export function disposeHierarchy(root) {
  if (!root) return;
  root.traverse(node => {
    if (node.geometry) {
      node.geometry.dispose();
    }
    if (node.material) {
      if (Array.isArray(node.material)) {
        node.material.forEach(m => m?.dispose());
      } else {
        node.material.dispose();
      }
    }
  });
}

/**
 * Builds a Group containing 3D meshes for all valid connections/wires in the scene.
 * @param {Array<object>} connections
 * @param {Array<object>} scene
 * @param {object} [options={}]
 * @returns {THREE.Group}
 */
export function createWiresGroup(connections, scene, options = {}) {
  const group = new THREE.Group();
  group.name = "wires_layer";
  if (!Array.isArray(connections) || !Array.isArray(scene)) return group;

  for (const conn of connections) {
    const isSelected = options.selectedId === conn.id;
    const wireMesh = createWireMesh(conn, scene, { ...options, isSelected });
    if (wireMesh) {
      group.add(wireMesh);
    }
  }

  return group;
}
