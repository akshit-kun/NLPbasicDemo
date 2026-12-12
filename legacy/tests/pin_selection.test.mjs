import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  ARDUINO_UNO_PINS,
  getPinCapabilities,
  getPinFunctionDescription,
  getPinConnectionStatus,
  getPinDetails,
  getAllComponentPins,
  getTerminalWorldPosition,
  attachPinColliders
} from "../src/circuit/pins.js";
import {
  createPinHoverIndicator,
  createPinSelectionIndicator,
  createPinLabelsLayer
} from "../src/circuit/wires.js";

test("getPinCapabilities resolves capabilities for Arduino, Resistor, and LED pins", () => {
  // Arduino D13
  const d13 = getPinCapabilities("D13", "arduino");
  assert.equal(d13.id, "D13");
  assert.equal(d13.category, "digital");
  assert.equal(d13.voltage, 5.0);
  assert.ok(d13.capabilitiesList.some(c => c.includes("SCK")), "D13 should mention SPI SCK");
  assert.ok(d13.capabilitiesList.some(c => c.includes("Built-in LED")), "D13 should mention Built-in LED");

  // Arduino D11 (PWM, MOSI)
  const d11 = getPinCapabilities("D11", "arduino");
  assert.equal(d11.category, "digital");
  assert.ok(d11.capabilitiesList.some(c => c.includes("PWM")), "D11 should support PWM");
  assert.ok(d11.capabilitiesList.some(c => c.includes("MOSI")), "D11 should support MOSI");

  // Arduino A4 (ADC, SDA)
  const a4 = getPinCapabilities("A4", "arduino");
  assert.equal(a4.category, "analog");
  assert.equal(a4.voltage, 5.0);
  assert.ok(a4.capabilitiesList.some(c => c.includes("SDA")), "A4 should support I2C SDA");

  // Arduino 5V and GND
  const p5v = getPinCapabilities("5V", "arduino");
  assert.equal(p5v.category, "power");
  assert.equal(p5v.voltage, 5.0);

  const gnd = getPinCapabilities("GND.1", "arduino");
  assert.equal(gnd.category, "ground");
  assert.equal(gnd.voltage, 0.0);

  // LED Anode and Cathode
  const anode = getPinCapabilities("anode", "led");
  assert.equal(anode.category, "anode");
  assert.equal(anode.voltage, 2.0);
  assert.ok(anode.capabilitiesList.some(c => c.includes("Anode")));

  const cathode = getPinCapabilities("cathode", "led");
  assert.equal(cathode.category, "cathode");
  assert.ok(cathode.capabilitiesList.some(c => c.includes("Cathode")));

  // Resistor Terminals
  const rT1 = getPinCapabilities("t1", "resistor");
  assert.equal(rT1.category, "passive");
  assert.ok(rT1.capabilitiesList.some(c => c.includes("Bilateral")));
});

test("getPinFunctionDescription returns formatted summary for tooltips", () => {
  const d13Desc = getPinFunctionDescription({ terminal: "D13", componentType: "arduino" });
  assert.ok(d13Desc.includes("5V"), "D13 description should include 5V");
  assert.ok(d13Desc.length > 5, "D13 description should not be empty");

  const a0Desc = getPinFunctionDescription({ terminal: "A0", componentType: "arduino" });
  assert.ok(a0Desc.includes("Analog") || a0Desc.includes("ADC"), "A0 description should mention Analog/ADC");

  const ledDesc = getPinFunctionDescription({ terminal: "anode", componentType: "led" });
  assert.ok(ledDesc.includes("Anode") || ledDesc.includes("Lead"), "LED anode description should mention Anode");
});

test("getPinConnectionStatus resolves wire connectivity correctly", () => {
  const arduino = { id: "ard_1", name: "Arduino Uno", type: "arduino", position: [0, 0, 0] };
  const resistor = { id: "res_1", name: "Resistor 220", type: "resistor", position: [0.05, 0, 0] };

  const wire1 = {
    id: "wire_1",
    name: "Wire (D13 → t1)",
    type: "wire",
    color: "#3b82f6",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "res_1", terminal: "t1" }
  };

  const scene = [arduino, resistor, wire1];
  const connections = [
    { id: "wire_1", from: wire1.from, to: wire1.to, color: wire1.color }
  ];

  // Connected pin on Arduino
  const d13Status = getPinConnectionStatus("ard_1", "D13", scene, connections);
  assert.equal(d13Status.isConnected, true);
  assert.equal(d13Status.wireId, "wire_1");
  assert.equal(d13Status.otherEnd.objectId, "res_1");
  assert.equal(d13Status.otherEnd.terminal, "t1");

  // Connected pin on Resistor
  const t1Status = getPinConnectionStatus("res_1", "t1", scene, connections);
  assert.equal(t1Status.isConnected, true);
  assert.equal(t1Status.wireId, "wire_1");
  assert.equal(t1Status.otherEnd.objectId, "ard_1");
  assert.equal(t1Status.otherEnd.terminal, "D13");

  // Unconnected pin on Arduino
  const d12Status = getPinConnectionStatus("ard_1", "D12", scene, connections);
  assert.equal(d12Status.isConnected, false);
  assert.equal(d12Status.wireId, null);
  assert.equal(d12Status.otherEnd, null);

  // Unconnected pin on Resistor
  const t2Status = getPinConnectionStatus("res_1", "t2", scene, connections);
  assert.equal(t2Status.isConnected, false);
});

test("getPinDetails returns unified pin descriptor with electrical properties and world coordinates", () => {
  const arduino = {
    id: "ard_1",
    name: "Arduino Uno",
    type: "arduino",
    position: [0.02, 0.03, 0.005],
    rotation: [0, 0, 0]
  };
  const scene = [arduino];
  const connections = [];

  const details = getPinDetails("ard_1", "D13", scene, connections);
  assert.ok(details, "Details should be returned for valid pin");
  assert.equal(details.objectId, "ard_1");
  assert.equal(details.objectName, "Arduino Uno");
  assert.equal(details.terminal, "D13");
  assert.equal(details.category, "digital");
  assert.equal(details.connectionStatus.isConnected, false);
  assert.ok(Array.isArray(details.worldPosition));
  assert.equal(details.worldPosition.length, 3);

  // Check world coordinate offset
  const localD13 = ARDUINO_UNO_PINS.D13;
  assert.ok(Math.abs(details.worldPosition[0] - (0.02 + localD13.localPosition[0])) < 0.0001);
  assert.ok(Math.abs(details.worldPosition[1] - (0.03 + localD13.localPosition[1])) < 0.0001);

  // Non-existent pin returns null
  const nullDetails = getPinDetails("ard_nonexistent", "D13", scene, connections);
  assert.equal(nullDetails, null);
});

test("createPinHoverIndicator generates 3D hover ring and halo", () => {
  const pos = [0.01, 0.02, 0.005];
  const hoverGroup = createPinHoverIndicator(pos, "#38bdf8");

  assert.ok(hoverGroup instanceof THREE.Group);
  assert.equal(hoverGroup.userData.type, "pin-hover-indicator");
  assert.ok(hoverGroup.children.length >= 2, "Should have inner ring and outer halo");
  assert.equal(hoverGroup.position.x, 0.01);
  assert.equal(hoverGroup.position.y, 0.02);
  assert.equal(hoverGroup.position.z, 0.005);
});

test("createPinSelectionIndicator generates prominent selection indicator", () => {
  const pos = [-0.015, 0.022, 0.006];
  const selGroup = createPinSelectionIndicator(pos, "#f59e0b");

  assert.ok(selGroup instanceof THREE.Group);
  assert.equal(selGroup.userData.type, "pin-selection-indicator");
  assert.ok(selGroup.children.length >= 2, "Should contain beacon and outer aura ring");
  assert.equal(selGroup.position.x, -0.015);
  assert.equal(selGroup.position.y, 0.022);
  assert.equal(selGroup.position.z, 0.006);
});

test("createPinLabelsLayer generates visible labels for all pins when enabled", () => {
  const arduino = {
    id: "ard_1",
    name: "Arduino Uno",
    type: "arduino",
    position: [0, 0, 0],
    rotation: [0, 0, 0]
  };
  const pins = getAllComponentPins([arduino]);
  assert.equal(pins.length, 28, "Arduino Uno should have 28 pins");

  // Create labels layer
  const labelsLayer = createPinLabelsLayer(pins, { showLabels: true });
  assert.ok(labelsLayer instanceof THREE.Group);
  assert.equal(labelsLayer.userData.type, "pin-labels-layer");
  assert.equal(labelsLayer.children.length, 28, "Layer should contain 28 pin label objects");
  assert.equal(labelsLayer.visible, true);

  // Check child label attributes
  const firstChild = labelsLayer.children[0];
  assert.ok(firstChild.userData.type === "component-pin" || firstChild.userData.type === "pin-label");
  assert.ok(firstChild.userData.terminal);
  assert.equal(firstChild.userData.objectId, "ard_1");

  // Toggle visibility off
  const hiddenLayer = createPinLabelsLayer(pins, { showLabels: false });
  assert.equal(hiddenLayer.visible, false);
});

test("attachPinColliders adds accurate 3D collider hitboxes to Arduino, Resistor, and LED", () => {
  // Arduino Uno
  const ardRoot = new THREE.Group();
  const ardObj = { id: "ard_1", name: "Arduino Uno", type: "arduino", position: [0, 0, 0] };
  attachPinColliders(ardRoot, ardObj);

  const pinColliders = ardRoot.children.filter(c => c.userData?.type === "component-pin");
  assert.equal(pinColliders.length, 28, "Arduino should have 28 pin colliders");

  const d13Collider = pinColliders.find(c => c.userData.terminal === "D13");
  assert.ok(d13Collider, "D13 collider must exist");
  assert.equal(d13Collider.userData.objectId, "ard_1");
  assert.equal(d13Collider.userData.pinName, "Digital 13");
  assert.equal(d13Collider.userData.category, "digital");

  // Resistor
  const resRoot = new THREE.Group();
  const resObj = { id: "res_1", name: "Resistor", type: "resistor", size: [0.015, 0.003, 0.003], position: [0, 0, 0] };
  attachPinColliders(resRoot, resObj);
  const resColliders = resRoot.children.filter(c => c.userData?.type === "component-pin");
  assert.equal(resColliders.length, 2, "Resistor should have 2 terminal colliders");
  assert.ok(resColliders.some(c => c.userData.terminal === "1"));
  assert.ok(resColliders.some(c => c.userData.terminal === "2"));

  // LED
  const ledRoot = new THREE.Group();
  const ledObj = { id: "led_1", name: "LED Red", type: "led", size: [0.005, 0.005, 0.008], position: [0, 0, 0] };
  attachPinColliders(ledRoot, ledObj);
  const ledColliders = ledRoot.children.filter(c => c.userData?.type === "component-pin");
  assert.equal(ledColliders.length, 2, "LED should have anode and cathode colliders");
  assert.ok(ledColliders.some(c => c.userData.terminal === "anode"));
  assert.ok(ledColliders.some(c => c.userData.terminal === "cathode"));
});

test("Pin colliders accurately intersect raycast and transform with board movement", () => {
  const ardRoot = new THREE.Group();
  const ardObj = { id: "ard_1", name: "Arduino Uno", type: "arduino", position: [0.05, 0.03, 0.005] };
  ardRoot.position.set(...ardObj.position);
  attachPinColliders(ardRoot, ardObj);
  ardRoot.updateMatrixWorld(true);

  // Cast ray straight down towards D13 pin
  const d13Local = ARDUINO_UNO_PINS.D13.localPosition;
  const targetWorld = new THREE.Vector3(
    ardObj.position[0] + d13Local[0],
    ardObj.position[1] + d13Local[1],
    ardObj.position[2] + d13Local[2]
  );

  const rayOrigin = new THREE.Vector3(targetWorld.x, targetWorld.y, targetWorld.z + 0.05);
  const rayDir = new THREE.Vector3(0, 0, -1);
  const raycaster = new THREE.Raycaster(rayOrigin, rayDir);

  const intersects = raycaster.intersectObjects(ardRoot.children, true);
  assert.ok(intersects.length > 0, "Raycast must intersect pin collider");

  const hit = intersects[0];
  assert.equal(hit.object.userData.type, "component-pin");
  assert.equal(hit.object.userData.terminal, "D13");
  assert.equal(hit.object.userData.objectId, "ard_1");
});

