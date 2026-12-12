import test from "node:test";
import assert from "node:assert/strict";
import {
  buildConnectivityGraph,
  getTerminalNetId,
  getNetTerminals,
  areTerminalsConductivelyConnected,
  getConnectedComponents,
  getUnconnectedTerminals,
  findPathThroughComponents
} from "../src/circuit/connectivity.js";

// Helper to make test objects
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

test("1. Arduino D13 wired to breadboard a15 produces one shared electrical net", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const wire = {
    id: "wire_1",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "bb_1", terminal: "a15" }
  };

  const graph = buildConnectivityGraph({ scene: [ard, bb, wire] });

  const d13Net = getTerminalNetId(graph, "ard_1", "D13");
  const a15Net = getTerminalNetId(graph, "bb_1", "a15");

  assert.ok(d13Net, "Arduino D13 must belong to a net");
  assert.ok(a15Net, "Breadboard a15 must belong to a net");
  assert.equal(d13Net, a15Net, "Arduino D13 and Breadboard a15 must share the same electrical net");
  assert.ok(areTerminalsConductivelyConnected(graph, "ard_1", "D13", "bb_1", "a15"));
});

test("2. Breadboard a15, b15, c15, d15, and e15 share a net", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const graph = buildConnectivityGraph({ scene: [bb] });

  const a15Net = getTerminalNetId(graph, "bb_1", "a15");
  const b15Net = getTerminalNetId(graph, "bb_1", "b15");
  const c15Net = getTerminalNetId(graph, "bb_1", "c15");
  const d15Net = getTerminalNetId(graph, "bb_1", "d15");
  const e15Net = getTerminalNetId(graph, "bb_1", "e15");

  assert.ok(a15Net);
  assert.equal(a15Net, b15Net);
  assert.equal(a15Net, c15Net);
  assert.equal(a15Net, d15Net);
  assert.equal(a15Net, e15Net);
});

test("3. Breadboard f15 remains isolated from e15 across central trench without a wire", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const graph = buildConnectivityGraph({ scene: [bb] });

  const e15Net = getTerminalNetId(graph, "bb_1", "e15");
  const f15Net = getTerminalNetId(graph, "bb_1", "f15");

  assert.notEqual(e15Net, f15Net, "Trench must isolate row 15 top (a-e) from bottom (f-j)");
  assert.equal(areTerminalsConductivelyConnected(graph, "bb_1", "e15", "bb_1", "f15"), false);
});

test("4. A jumper wire across the trench merges top and bottom rows into one net", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const bridgeWire = {
    id: "wire_bridge",
    type: "wire",
    from: { objectId: "bb_1", terminal: "e15" },
    to: { objectId: "bb_1", terminal: "f15" }
  };

  const graph = buildConnectivityGraph({ scene: [bb, bridgeWire] });

  const e15Net = getTerminalNetId(graph, "bb_1", "e15");
  const f15Net = getTerminalNetId(graph, "bb_1", "f15");
  const a15Net = getTerminalNetId(graph, "bb_1", "a15");
  const j15Net = getTerminalNetId(graph, "bb_1", "j15");

  assert.equal(e15Net, f15Net, "Bridge wire must merge top and bottom nodes");
  assert.equal(a15Net, j15Net, "All holes a15..j15 must now be on the same net");
  assert.ok(areTerminalsConductivelyConnected(graph, "bb_1", "a15", "bb_1", "j15"));
});

test("5. Breadboard power rails remain distinct from terminal strips and opposite rails unless connected", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const graph = buildConnectivityGraph({ scene: [bb] });

  const topPlusNet = getTerminalNetId(graph, "bb_1", "tp1");
  const topMinusNet = getTerminalNetId(graph, "bb_1", "tm1");
  const botPlusNet = getTerminalNetId(graph, "bb_1", "bp1");
  const botMinusNet = getTerminalNetId(graph, "bb_1", "bm1");
  const stripNet = getTerminalNetId(graph, "bb_1", "a1");

  assert.notEqual(topPlusNet, topMinusNet, "Top + and Top - must be distinct");
  assert.notEqual(topPlusNet, botPlusNet, "Top + and Bottom + must be distinct without a jumper");
  assert.notEqual(topPlusNet, stripNet, "Power rail must be isolated from row strip");
  assert.notEqual(topMinusNet, botMinusNet, "Top - and Bottom - must be distinct without a jumper");
});

test("6. Separate breadboards do not share nodes accidentally", () => {
  const bb1 = makeObj("bb_1", "breadboard", "Breadboard 1");
  const bb2 = makeObj("bb_2", "breadboard", "Breadboard 2");

  const graph = buildConnectivityGraph({ scene: [bb1, bb2] });

  const bb1_a15Net = getTerminalNetId(graph, "bb_1", "a15");
  const bb2_a15Net = getTerminalNetId(graph, "bb_2", "a15");

  assert.notEqual(bb1_a15Net, bb2_a15Net, "Different breadboards must have isolated nets");
  assert.equal(areTerminalsConductivelyConnected(graph, "bb_1", "a15", "bb_2", "a15"), false);
});

test("7. A resistor between two nets does NOT merge those nets into one", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const res = makeObj("res_1", "resistor", "Resistor");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");

  // Wire 1: Arduino 5V -> Resistor 1
  // Wire 2: Resistor 2 -> Breadboard a10
  const wire1 = {
    id: "w1",
    type: "wire",
    from: { objectId: "ard_1", terminal: "5V" },
    to: { objectId: "res_1", terminal: "1" }
  };
  const wire2 = {
    id: "w2",
    type: "wire",
    from: { objectId: "res_1", terminal: "2" },
    to: { objectId: "bb_1", terminal: "a10" }
  };

  const graph = buildConnectivityGraph({ scene: [ard, res, bb, wire1, wire2] });

  const net5V = getTerminalNetId(graph, "ard_1", "5V");
  const netRes1 = getTerminalNetId(graph, "res_1", "1");
  const netRes2 = getTerminalNetId(graph, "res_1", "2");
  const netBbA10 = getTerminalNetId(graph, "bb_1", "a10");

  assert.equal(net5V, netRes1, "Arduino 5V and Resistor 1 must share supply net");
  assert.equal(netRes2, netBbA10, "Resistor 2 and Breadboard a10 must share a net");
  assert.notEqual(netRes1, netRes2, "Resistor terminals 1 and 2 must remain separate electrical nets");
  assert.equal(areTerminalsConductivelyConnected(graph, "ard_1", "5V", "bb_1", "a10"), false, "Resistor must not act as a 0-ohm wire");
});

test("8. An LED between two nets does NOT merge those nets into one", () => {
  const led = makeObj("led_1", "led", "LED");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");

  // Anode into row 20, Cathode into row 21
  const wire1 = {
    id: "w1",
    type: "wire",
    from: { objectId: "led_1", terminal: "anode" },
    to: { objectId: "bb_1", terminal: "a20" }
  };
  const wire2 = {
    id: "w2",
    type: "wire",
    from: { objectId: "led_1", terminal: "cathode" },
    to: { objectId: "bb_1", terminal: "a21" }
  };

  const graph = buildConnectivityGraph({ scene: [led, bb, wire1, wire2] });

  const anodeNet = getTerminalNetId(graph, "led_1", "anode");
  const cathodeNet = getTerminalNetId(graph, "led_1", "cathode");

  assert.notEqual(anodeNet, cathodeNet, "LED anode and cathode must belong to separate nets");
  assert.equal(areTerminalsConductivelyConnected(graph, "led_1", "anode", "led_1", "cathode"), false);
});

test("9. Multiple components attached to one shared breadboard node are represented correctly", () => {
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const res = makeObj("res_1", "resistor", "Resistor");
  const led = makeObj("led_1", "led", "LED");

  // Both Resistor 2 and LED Anode plug into row 15 (Resistor into a15, LED into b15)
  const wireRes = {
    id: "w_res",
    type: "wire",
    from: { objectId: "res_1", terminal: "2" },
    to: { objectId: "bb_1", terminal: "a15" }
  };
  const wireLed = {
    id: "w_led",
    type: "wire",
    from: { objectId: "led_1", terminal: "anode" },
    to: { objectId: "bb_1", terminal: "b15" }
  };

  const graph = buildConnectivityGraph({ scene: [bb, res, led, wireRes, wireLed] });

  const res2Net = getTerminalNetId(graph, "res_1", "2");
  const ledAnodeNet = getTerminalNetId(graph, "led_1", "anode");

  assert.equal(res2Net, ledAnodeNet, "Resistor 2 and LED anode must share the row 15 electrical net");
  assert.ok(areTerminalsConductivelyConnected(graph, "res_1", "2", "led_1", "anode"));
});

test("10. Moving or rotating components does not change logical connectivity", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO", { position: [0.1, 0.2, 0.05], rotation: [0, 0, Math.PI / 4] });
  const bb = makeObj("bb_1", "breadboard", "Breadboard", { position: [-0.3, 0.4, 0.02], rotation: [0, 0, Math.PI / 2] });
  const wire = {
    id: "w_ard_bb",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "bb_1", terminal: "a15" }
  };

  const graph = buildConnectivityGraph({ scene: [ard, bb, wire] });
  assert.ok(areTerminalsConductivelyConnected(graph, "ard_1", "D13", "bb_1", "a15"));
});

test("11. Building the graph does not mutate the original project or scene", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const wire = {
    id: "wire_1",
    type: "wire",
    from: { objectId: "ard_1", terminal: "D13" },
    to: { objectId: "bb_1", terminal: "a15" }
  };

  const originalScene = [ard, bb, wire];
  const originalSnapshot = JSON.stringify(originalScene);

  buildConnectivityGraph({ scene: originalScene });

  const postSnapshot = JSON.stringify(originalScene);
  assert.equal(originalSnapshot, postSnapshot, "Original scene must remain completely unchanged");
});

test("12. Graph generation is deterministic across repeated calls", () => {
  const ard = makeObj("ard_1", "arduino", "Arduino UNO");
  const bb = makeObj("bb_1", "breadboard", "Breadboard");
  const res = makeObj("res_1", "resistor", "Resistor");
  const led = makeObj("led_1", "led", "LED");

  const wires = [
    { id: "w1", type: "wire", from: { objectId: "ard_1", terminal: "D13" }, to: { objectId: "bb_1", terminal: "a15" } },
    { id: "w2", type: "wire", from: { objectId: "bb_1", terminal: "b15" }, to: { objectId: "res_1", terminal: "1" } },
    { id: "w3", type: "wire", from: { objectId: "res_1", terminal: "2" }, to: { objectId: "led_1", terminal: "anode" } },
    { id: "w4", type: "wire", from: { objectId: "led_1", terminal: "cathode" }, to: { objectId: "ard_1", terminal: "GND.1" } }
  ];

  const g1 = buildConnectivityGraph({ scene: [ard, bb, res, led, ...wires] });
  const g2 = buildConnectivityGraph({ scene: [ard, bb, res, led, ...wires] });

  const nets1 = Array.from(g1.nets.keys()).sort();
  const nets2 = Array.from(g2.nets.keys()).sort();

  assert.deepEqual(nets1, nets2, "Net IDs must be identical across runs");

  for (const netId of nets1) {
    const t1 = g1.nets.get(netId).terminalKeys.sort();
    const t2 = g2.nets.get(netId).terminalKeys.sort();
    assert.deepEqual(t1, t2, `Terminals for net ${netId} must match exactly`);
  }
});

