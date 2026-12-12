import test from "node:test";
import assert from "node:assert/strict";

import {
  isModificationCommand,
  isDiagnosticCommand,
  isRepairCommand,
  isExplainCommand,
  planWireEndpointMove,
  planPropertyChange,
  planComponentRemoval,
  planComponentAddition,
  planComponentMovement,
  diagnoseCircuit,
  planCircuitRepair,
  explainCircuit,
  planCircuitModification
} from "../src/circuit/modificationPlanner.js";

import { planCircuit } from "../src/circuit/planner.js";
import { validateCircuit } from "../src/circuit/validation.js";
import { interpretCommand } from "../src/nlp.js";

function mockMakeObject(type, props = {}) {
  return {
    id: props.id || `${type}_${Math.random().toString(36).slice(2, 7)}`,
    type,
    name: props.name || type,
    position: props.position || [0, 0, 0],
    rotation: props.rotation || [0, 0, 0],
    size: props.size || [0.01, 0.01, 0.01],
    ...props
  };
}

// Helper to construct a standard built blinking LED scene
function createStandardBlinkingScene() {
  const plan = planCircuit("Build a blinking LED circuit.");
  const scene = [];
  const existingMap = new Map();

  for (const comp of plan.components) {
    const obj = mockMakeObject(comp.type, comp);
    scene.push(obj);
    existingMap.set(comp.role || comp.type, obj.id);
  }

  for (const conn of plan.connections) {
    const fromId = conn.from.objectId || existingMap.get(conn.from.componentRole);
    const toId = conn.to.objectId || existingMap.get(conn.to.componentRole);
    const wire = mockMakeObject("wire", {
      id: conn.id,
      name: conn.name,
      color: conn.color,
      from: { objectId: fromId, terminal: conn.from.terminal },
      to: { objectId: toId, terminal: conn.to.terminal }
    });
    scene.push(wire);
  }

  const connections = scene.filter(o => o.type === "wire").map(w => ({
    id: w.id,
    from: w.from,
    to: w.to,
    color: w.color
  }));

  const circuitState = {
    plan,
    parameters: { ...plan.parameters },
    components: plan.components,
    wires: connections.map(c => c.id)
  };

  return { scene, connections, circuitState, plan };
}

// -----------------------------------------------------------------------------
// 1. Command Classification
// -----------------------------------------------------------------------------
test("1. Natural-language classification for circuit modification, diagnostics, repairs, and explanations", () => {
  // Modification commands
  assert.equal(isModificationCommand("Move the jumper wire from E15 to E17."), true);
  assert.equal(isModificationCommand("move wire from a15 to a17"), true);
  assert.equal(isModificationCommand("Change the resistor to 330 ohms."), true);
  assert.equal(isModificationCommand("make the led blink faster"), true);
  assert.equal(isModificationCommand("blink slower"), true);
  assert.equal(isModificationCommand("blink every second"), true);
  assert.equal(isModificationCommand("Remove the push button."), true);
  assert.equal(isModificationCommand("Add a push button."), true);
  assert.equal(isModificationCommand("Connect the LED cathode to ground."), true);
  assert.equal(isModificationCommand("Move the LED to row 20."), true);

  // Diagnostics commands
  assert.equal(isDiagnosticCommand("Why isn't my LED working?"), true);
  assert.equal(isDiagnosticCommand("why is the led not blinking"), true);
  assert.equal(isDiagnosticCommand("Find disconnected wires."), true);
  assert.equal(isDiagnosticCommand("Check my circuit."), true);
  assert.equal(isDiagnosticCommand("What's wrong with my circuit?"), true);

  // Repair commands
  assert.equal(isRepairCommand("Fix the circuit."), true);
  assert.equal(isRepairCommand("Repair my circuit."), true);
  assert.equal(isRepairCommand("Suggest a fix."), true);
  assert.equal(isRepairCommand("How can I fix it?"), true);

  // Explain commands
  assert.equal(isExplainCommand("Explain what changed."), true);
  assert.equal(isExplainCommand("What changed?"), true);
  assert.equal(isExplainCommand("Explain the circuit."), true);

  // Non-modification commands
  assert.equal(isModificationCommand("create a table"), false);
  assert.equal(isModificationCommand("undo"), false);
  assert.equal(isDiagnosticCommand("undo"), false);
});

// -----------------------------------------------------------------------------
// 2. Wire Endpoint Movement & Electrical Equivalence
// -----------------------------------------------------------------------------
test("2. Wire endpoint movement, target resolution, and electrical equivalence check", () => {
  const { scene } = createStandardBlinkingScene();

  // Test moving from A10 to A12 (different electrical nodes: broken loop)
  const planDiff = planWireEndpointMove("Move the jumper wire from A10 to A12.", scene);
  assert.equal(planDiff.valid, true);
  assert.equal(planDiff.type, "move_wire_endpoint");
  assert.equal(planDiff.toTerminal, "a12");
  assert.equal(planDiff.movingEndpoint, "to");
  assert.equal(planDiff.electricalEquivalence.isEquivalent, false, "A10 and A12 are on different 5-hole strips");
  assert.ok(planDiff.electricalEquivalence.note.includes("different electrical node"));

  // Preserved endpoint must remain unchanged
  assert.equal(planDiff.preservedEndpoint.terminal, "D13", "Opposite endpoint (Arduino D13) must stay intact");

  // Test moving within same 5-hole strip (a10 to e10) -> electrically equivalent!
  const planSame = planWireEndpointMove("Move the jumper wire from a10 to e10.", scene);
  assert.equal(planSame.valid, true);
  assert.equal(planSame.electricalEquivalence.isEquivalent, true, "A10 and E10 are on the same 5-hole strip");
  assert.ok(planSame.electricalEquivalence.note.includes("same 5-hole strip"));

  // Ambiguity check: requesting to move wire without specifying endpoints when multiple wires exist
  const planAmbiguous = planWireEndpointMove("Move the jumper wire.", scene);
  assert.equal(planAmbiguous.valid, false);
  assert.equal(planAmbiguous.clarificationNeeded, true);
  assert.ok(planAmbiguous.clarificationQuestion.includes("Which jumper wire"));
});

// -----------------------------------------------------------------------------
// 3. Resistor Value and Blink Timing Modifications
// -----------------------------------------------------------------------------
test("3. Resistor property updates and blink timing modifications update parameters and Arduino sketch", () => {
  const { scene, circuitState } = createStandardBlinkingScene();

  // Resistor update to 330 ohms
  const resPlan = planPropertyChange("Change the resistor to 330 ohms.", scene, circuitState);
  assert.equal(resPlan.valid, true);
  assert.equal(resPlan.type, "update_resistor_value");
  assert.equal(resPlan.newResistance, 330);
  assert.equal(resPlan.updatedParams.resistorOhms, 330);
  assert.ok(resPlan.updatedCode.includes("330 ohm") || resPlan.updatedCode.includes("330Ω"));

  // Blink timing: "Make it blink faster"
  const fastPlan = planPropertyChange("Make it blink faster.", scene, circuitState);
  assert.equal(fastPlan.valid, true);
  assert.equal(fastPlan.type, "timing");
  assert.equal(fastPlan.parameters.delayMs, 250);
  assert.ok(fastPlan.code.includes("BLINK_DELAY = 250") || fastPlan.code.includes("delay(250)"));

  // Blink timing: "blink slower"
  const slowPlan = planPropertyChange("Make it blink slower.", scene, circuitState);
  assert.equal(slowPlan.valid, true);
  assert.equal(slowPlan.type, "timing");
  assert.equal(slowPlan.parameters.delayMs, 2000);
});

// -----------------------------------------------------------------------------
// 4. Component Addition & Safe Component Removal
// -----------------------------------------------------------------------------
test("4. Component addition (push button) and safe component removal without dangling wires", () => {
  const { scene, circuitState } = createStandardBlinkingScene();

  // Add push button
  const addBtnPlan = planComponentAddition("Add a push button.", scene, circuitState);
  assert.equal(addBtnPlan.valid, true);
  assert.equal(addBtnPlan.type, "add_button");
  assert.equal(addBtnPlan.newComponents.length, 1);
  assert.equal(addBtnPlan.newComponents[0].type, "button");
  assert.equal(addBtnPlan.newWires.length, 2);
  assert.equal(addBtnPlan.newWires[0].from.terminal, "D2");
  assert.equal(addBtnPlan.newWires[1].to.terminal, "GND.2");
  assert.ok(addBtnPlan.code.includes("INPUT_PULLUP"));

  // Simulate added button in scene
  const sceneWithButton = [
    ...scene,
    ...addBtnPlan.newComponents,
    ...addBtnPlan.newWires
  ];

  // Remove push button
  const removePlan = planComponentRemoval("Remove the push button.", sceneWithButton, circuitState);
  assert.equal(removePlan.valid, true);
  assert.equal(removePlan.type, "remove_component");
  assert.equal(removePlan.removedWires.length, 2, "Must disconnect both associated wires");
  assert.ok(removePlan.removedWires.includes("wire_btn_pin"));
  assert.ok(removePlan.removedWires.includes("wire_btn_gnd"));
});

// -----------------------------------------------------------------------------
// 5. Circuit Diagnostics & Fault Detection
// -----------------------------------------------------------------------------
test("5. Circuit diagnostics identifies healthy circuit, misrouted wires, and broken loops", () => {
  const { scene, connections, circuitState } = createStandardBlinkingScene();

  // 1. Healthy initial circuit
  const healthyDiag = diagnoseCircuit(scene, connections, circuitState);
  assert.equal(healthyDiag.valid, true);
  assert.equal(healthyDiag.isHealthy, true);
  assert.equal(healthyDiag.issues.length, 0);
  assert.ok(healthyDiag.explanation.includes("SOUND"));

  // 2. Misrouted wire: simulate signal wire moved from A10 to A12
  const modifiedScene = scene.map(o => {
    if (o.id === "wire_d13_bb") {
      return {
        ...o,
        to: { ...o.to, terminal: "a12" }
      };
    }
    return o;
  });
  const modifiedConns = connections.map(c => {
    if (c.id === "wire_d13_bb") {
      return { ...c, to: { ...c.to, terminal: "a12" } };
    }
    return c;
  });

  const faultyDiag = diagnoseCircuit(modifiedScene, modifiedConns, circuitState);
  assert.equal(faultyDiag.valid, true);
  assert.equal(faultyDiag.isHealthy, false);
  const misrouted = faultyDiag.issues.find(i => i.code === "MISROUTED_WIRE");
  assert.ok(misrouted, "Must detect MISROUTED_WIRE fault");
  assert.ok(misrouted.message.includes("A12"));
  assert.ok(misrouted.message.includes("10"));

  // 3. Automated repair plan proposes moving wire back
  const repairPlan = planCircuitRepair(modifiedScene, modifiedConns, circuitState);
  assert.equal(repairPlan.valid, true);
  assert.equal(repairPlan.type, "execute_repair");
  assert.equal(repairPlan.repairType, "reconnect_misrouted_wire");
  assert.equal(repairPlan.wireId, "wire_d13_bb");
  assert.equal(repairPlan.newEndpoint.terminal, "a10");
});

// -----------------------------------------------------------------------------
// 6. Acceptance Flow: Step-by-Step Natural-Language Execution
// -----------------------------------------------------------------------------
test("6. Complete acceptance flow end-to-end natural-language routing", () => {
  let scene = [];
  let connections = [];
  let circuitState = null;

  // Step 1: "Build a blinking LED circuit."
  const r1 = interpretCommand("Build a blinking LED circuit.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r1.kind, "build_circuit");
  assert.equal(r1.plan.intent, "build_blinking_led");
  assert.equal(r1.plan.components.length, 4);

  // Apply build
  const { scene: builtScene, connections: builtConns, circuitState: builtState } = createStandardBlinkingScene();
  scene = builtScene;
  connections = builtConns;
  circuitState = builtState;

  // Step 2: "Make it blink faster."
  const r2 = interpretCommand("Make it blink faster.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r2.kind, "modify_circuit");
  assert.equal(r2.modification.type, "timing");
  assert.equal(r2.modification.parameters.delayMs, 250);

  // Step 3: "Change the resistor to 330 ohms."
  const r3 = interpretCommand("Change the resistor to 330 ohms.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r3.kind, "modify_circuit");
  assert.equal(r3.modification.type, "update_resistor_value");
  assert.equal(r3.modification.newResistance, 330);

  // Step 4: "Move the jumper wire from A10 to A12."
  const r4 = interpretCommand("Move the jumper wire from A10 to A12.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r4.kind, "modify_circuit");
  assert.equal(r4.modification.type, "move_wire_endpoint");
  assert.equal(r4.modification.toTerminal, "a12");
  assert.equal(r4.modification.electricalEquivalence.isEquivalent, false);

  // Apply wire move to scene
  scene = scene.map(o => {
    if (o.id === r4.modification.wireId) {
      return {
        ...o,
        to: { ...r4.modification.newEndpoint }
      };
    }
    return o;
  });
  connections = connections.map(c => {
    if (c.id === r4.modification.wireId) {
      return { ...c, to: { ...r4.modification.newEndpoint } };
    }
    return c;
  });

  // Step 5: "Add a push button."
  const r5 = interpretCommand("Add a push button.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r5.kind, "modify_circuit");
  assert.equal(r5.modification.type, "add_button");
  assert.equal(r5.modification.newComponents.length, 1);
  assert.equal(r5.modification.newWires.length, 2);

  // Step 6: "Why isn't my LED working?"
  const r6 = interpretCommand("Why isn't my LED working?", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r6.kind, "diagnose_circuit");
  assert.equal(r6.diagnosis.isHealthy, false);
  const misrouted = r6.diagnosis.issues.find(i => i.code === "MISROUTED_WIRE");
  assert.ok(misrouted, "Diagnostics must identify that the wire was misrouted to A12 instead of A10");
  assert.ok(r6.message.includes("A12"));

  // Step 7: "Undo that."
  const r7 = interpretCommand("Undo that.", scene, mockMakeObject, { circuitState, connections });
  assert.equal(r7.kind, "undo");
  assert.ok(r7.message.includes("Undid"));
});
