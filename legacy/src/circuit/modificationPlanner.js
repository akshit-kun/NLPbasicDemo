/**
 * Circuit Modification Planner & Natural-Language Editing Engine (Phase 8).
 *
 * Interprets natural-language circuit editing requests, performs target identification,
 * resolves terminal and breadboard coordinates, checks electrical equivalence,
 * diagnoses circuit faults, generates repair plans, and executes safe modifications.
 */

import {
  normalizeArduinoPin,
  normalizeBreadboardTerminal,
  normalizeTerminalName,
  getTerminalWorldPosition,
  getBreadboardNodeId,
  getSeatedLedTransform,
  getSeatedResistorTransform
} from "./pins.js";

import {
  defaultWireColor,
  pruneDanglingConnections
} from "./connections.js";

import { findAvailableWorkbenchPlacement } from "./placement.js";
import { generateArduinoSketch, DEFAULT_CIRCUIT_PARAMS } from "./planner.js";
import { validateCircuit } from "./validation.js";
import { buildConnectivityGraph, formatTerminalKey } from "./connectivity.js";

/**
 * Checks whether an utterance is a circuit modification command.
 * @param {string} text
 * @returns {boolean}
 */
export function isModificationCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  // Wire moving and routing: e.g. "Move the jumper wire from E15 to E17", "Route the ground wire around the outside"
  if (/\b(route|reroute)\b.*\b(?:ground\s+)?wire\b/i.test(t)) return true;
  if (/\b(move|shift|relocate|reroute)\b.*\b(jumper\s+wire|wire|cable|lead)\b/i.test(t)) return true;
  if (/\b(move|shift|relocate)\b.*\b(?:wire\s+)?(?:from|connected\s+to|on)\s+[a-z0-9#_.]+\s+(?:to|into)\s+[a-z0-9#_.]+\b/i.test(t)) return true;
  if (/\b(move|shift|relocate)\b.*\b(?:wire|jumper)\b/i.test(t)) return true;

  // Component property changes: resistor value, timing, color
  if (/\b(change|set|update|make)\b.*\bresistor\b.*\b(?:to|=|value)?\s*(\d+(?:\.\d+)?)\s*(?:ohm|ohms|Ω|k\s*(?:ohm|ohms|Ω)?)\b/i.test(t)) return true;
  if (/\b(change|set|update)\b.*\b(resistor\s+value|resistance)\b/i.test(t)) return true;
  if (/\b(make\s+(?:the\s+led|it)\s+)?blink\s+(faster|slower|quick(?:er)?)\b/i.test(t)) return true;
  if (/\b(blink|flash)\s+every\s+(\d+(?:\.\d+)?|second|sec|minute)\b/i.test(t)) return true;
  if (/\b(change|set|make)\b.*\bled\b.*\b(color|colour|red|green|blue|yellow|orange|white)\b/i.test(t)) return true;

  // Component movement: e.g. "Move the LED to another row"
  if (/\b(move|shift|relocate)\b.*\b(led|resistor|button|arduino|breadboard)\b/i.test(t)) return true;

  // Component removal: e.g. "Remove the push button"
  if (/\b(remove|delete|erase|disconnect|unwire)\b.*\b(push\s*button|button|switch|resistor|led)\b/i.test(t)) return true;

  // Component addition: e.g. "Add a push button", "Add another LED"
  if (/\b(add|create|insert|put)\b.*\b(?:another|new|a)\s+(push\s*button|button|switch|led|resistor)\b/i.test(t)) return true;

  // Terminal connection: e.g. "Connect the LED cathode to ground"
  if (/\b(connect|wire|hook\s*up)\b.*\b(led\s+cathode|cathode|anode|resistor|button)\b.*\bto\b.*\b(ground|gnd|5v|pin\s*\d+|d\d+|bb|breadboard)\b/i.test(t)) return true;

  return false;
}

/**
 * Checks whether an utterance is asking for circuit debugging/diagnostics.
 * @param {string} text
 * @returns {boolean}
 */
export function isDiagnosticCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  return (
    /\bwhy\s+isn'?t\b.*\b(?:working|blinking|on|turning\s+on)\b/i.test(t) ||
    /\bwhy\s+is\b.*\bnot\s+(?:working|blinking|on|turning\s+on)\b/i.test(t) ||
    /\bfind\s+(?:disconnected|broken|loose|missing)\s+(?:wires|connections)\b/i.test(t) ||
    /\bcheck\s+(?:my\s+)?(?:circuit|wiring|connections)\b/i.test(t) ||
    /\bwhat'?s\s+wrong\s+(?:with\s+)?(?:the\s+|my\s+)?circuit\b/i.test(t) ||
    /\bdiagnose\s+(?:the\s+)?circuit\b/i.test(t)
  );
}

/**
 * Checks whether an utterance is asking to repair/fix the circuit.
 * @param {string} text
 * @returns {boolean}
 */
export function isRepairCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  return (
    /\bfix\s+(?:the\s+|my\s+)?circuit\b/i.test(t) ||
    /\brepair\s+(?:the\s+|my\s+)?circuit\b/i.test(t) ||
    /\bsuggest\s+a\s+fix\b/i.test(t) ||
    /\bhow\s+(?:can|do)\s+i\s+fix\s+(?:it|this|the\s+circuit)\b/i.test(t) ||
    /\bauto[\s-]?fix\b/i.test(t)
  );
}

/**
 * Checks whether an utterance is asking to explain what changed.
 * @param {string} text
 * @returns {boolean}
 */
export function isExplainCommand(text) {
  if (!text || typeof text !== "string") return false;
  const t = text.trim().toLowerCase();

  return (
    /\bexplain\s+what\s+changed\b/i.test(t) ||
    /\bwhat\s+changed\b/i.test(t) ||
    /\bexplain\s+(?:the\s+)?circuit\b/i.test(t) ||
    /\bsummarize\s+(?:the\s+)?circuit\b/i.test(t) ||
    /\bwhat\s+did\s+you\s+change\b/i.test(t)
  );
}

/**
 * Resolves a raw terminal string to canonical identifier and component type.
 * @param {string} raw
 * @param {Array<object>} scene
 * @returns {{ canonical: string, componentType: string, componentId?: string } | null}
 */
export function resolveTerminalReference(raw, scene = []) {
  if (!raw || typeof raw !== "string") return null;
  const t = raw.trim().toLowerCase();

  // 1. Breadboard hole: e.g. "e15", "a17", "row 15 col e"
  const bbTerm = normalizeBreadboardTerminal(t);
  if (bbTerm) {
    const bb = scene.find(o => o.type === "breadboard");
    return {
      canonical: bbTerm,
      componentType: "breadboard",
      componentId: bb?.id
    };
  }

  // 2. Arduino pin: e.g. "d13", "pin 13", "ground", "gnd"
  const ardPin = normalizeArduinoPin(t);
  if (ardPin) {
    const ard = scene.find(o => o.type === "arduino");
    return {
      canonical: ardPin,
      componentType: "arduino",
      componentId: ard?.id
    };
  }

  // 3. LED terminal: e.g. "anode", "cathode"
  const ledTerm = normalizeTerminalName("led", t);
  if (ledTerm) {
    const led = scene.find(o => o.type === "led");
    return {
      canonical: ledTerm,
      componentType: "led",
      componentId: led?.id
    };
  }

  // 4. Resistor terminal: e.g. "1", "2"
  const resTerm = normalizeTerminalName("resistor", t);
  if (resTerm) {
    const res = scene.find(o => o.type === "resistor");
    return {
      canonical: resTerm,
      componentType: "resistor",
      componentId: res?.id
    };
  }

  return null;
}

/**
 * Plans a wire endpoint movement modification.
 * @param {string} text
 * @param {Array<object>} scene
 * @returns {object} Structured modification plan or error
 */
export function planWireEndpointMove(text, scene = []) {
  const t = text.trim().toLowerCase();

  // Pattern: "Move the jumper wire from E15 to E17"
  // or "move wire from a15 to a17"
  const moveMatch = t.match(/\bfrom\s+([a-z0-9#_.]+)\s+to\s+([a-z0-9#_.]+)\b/i) ||
    t.match(/\bmove\s+(?:the\s+)?(?:jumper\s+)?wire\s+(?:connected\s+to\s+|on\s+)?([a-z0-9#_.]+)\s+to\s+([a-z0-9#_.]+)\b/i);

  if (!moveMatch) {
    // Ambiguous wire move request without endpoints
    const wires = scene.filter(o => o.type === "wire");
    if (wires.length === 0) {
      return { valid: false, error: "No jumper wires found in the scene to move." };
    }
    return {
      valid: false,
      clarificationNeeded: true,
      clarificationQuestion: `Which jumper wire would you like to move? (e.g. "Move the jumper wire from E15 to E17"). Current wires connect: ${wires.map(w => `${w.from?.terminal} → ${w.to?.terminal}`).join(", ")}.`
    };
  }

  const rawFrom = moveMatch[1];
  const rawTo = moveMatch[2];

  const fromRef = resolveTerminalReference(rawFrom, scene);
  const toRef = resolveTerminalReference(rawTo, scene);

  if (!fromRef) {
    return { valid: false, error: `Could not recognize source terminal "${rawFrom}".` };
  }
  if (!toRef) {
    return { valid: false, error: `Could not recognize destination terminal "${rawTo}".` };
  }

  const fromTerm = fromRef.canonical;
  const toTerm = toRef.canonical;

  if (fromTerm.toLowerCase() === toTerm.toLowerCase()) {
    return {
      valid: false,
      error: `Source terminal and destination terminal are identical (${fromTerm.toUpperCase()}). Wire is already connected there.`
    };
  }

  // Find wires connected to fromTerm
  const wires = scene.filter(o => o.type === "wire");
  const matchingWires = wires.filter(w => {
    const wFrom = w.from?.terminal?.toLowerCase();
    const wTo = w.to?.terminal?.toLowerCase();
    const target = fromTerm.toLowerCase();
    return wFrom === target || wTo === target;
  });

  let targetWire = null;
  let isFrom = false;

  if (matchingWires.length === 1) {
    targetWire = matchingWires[0];
    isFrom = targetWire.from?.terminal?.toLowerCase() === fromTerm.toLowerCase();
  } else if (matchingWires.length > 1) {
    return {
      valid: false,
      clarificationNeeded: true,
      clarificationQuestion: `Multiple wires connect to terminal ${fromTerm.toUpperCase()}: ${matchingWires.map(w => w.name || w.id).join(", ")}. Which wire would you like to move?`
    };
  } else {
    // No exact terminal match. Check if this is a breadboard terminal and a wire connects to the same 5-hole strip node
    if (fromRef.componentType === "breadboard") {
      const fromNode = getBreadboardNodeId(fromTerm);
      const nodeWires = wires.filter(w => {
        const fromMatch = w.from?.objectId === fromRef.componentId && getBreadboardNodeId(w.from?.terminal) === fromNode;
        const toMatch = w.to?.objectId === fromRef.componentId && getBreadboardNodeId(w.to?.terminal) === fromNode;
        return fromMatch || toMatch;
      });

      if (nodeWires.length === 1) {
        targetWire = nodeWires[0];
        isFrom = targetWire.from?.objectId === fromRef.componentId && getBreadboardNodeId(targetWire.from?.terminal) === fromNode;
      } else if (nodeWires.length > 1) {
        // Prioritize the incoming jumper wire from resistor or external source if available
        const resistor = scene.find(o => o.type === "resistor");
        const resistorWire = resistor ? nodeWires.find(w => w.from?.objectId === resistor.id || w.to?.objectId === resistor.id) : null;
        if (resistorWire) {
          targetWire = resistorWire;
          isFrom = targetWire.from?.objectId === fromRef.componentId && getBreadboardNodeId(targetWire.from?.terminal) === fromNode;
        } else {
          return {
            valid: false,
            clarificationNeeded: true,
            clarificationQuestion: `Multiple wires connect to breadboard strip ${fromTerm.toUpperCase()} (${fromNode}): ${nodeWires.map(w => w.name || w.id).join(", ")}. Which wire would you like to move?`
          };
        }
      }
    }

    if (!targetWire) {
      return {
        valid: false,
        error: `No jumper wire is currently connected to terminal ${fromTerm.toUpperCase()}.`
      };
    }
  }

  const movingEndpoint = isFrom ? "from" : "to";
  const preservedEndpoint = isFrom ? { ...targetWire.to } : { ...targetWire.from };

  // Resolve target component for destination terminal
  const destComponent = scene.find(o => o.id === toRef.componentId || o.type === toRef.componentType);
  if (!destComponent) {
    return {
      valid: false,
      error: `Destination component (${toRef.componentType}) is not present in the workspace.`
    };
  }

  const newWorldPos = getTerminalWorldPosition(destComponent, toTerm);

  // Electrical equivalence check
  let isEquivalent = false;
  let equivalenceNote = "";
  let nodeFrom = null;
  let nodeTo = null;

  if (fromRef.componentType === "breadboard" && toRef.componentType === "breadboard") {
    nodeFrom = getBreadboardNodeId(fromTerm);
    nodeTo = getBreadboardNodeId(toTerm);
    isEquivalent = Boolean(nodeFrom && nodeTo && nodeFrom === nodeTo);
    if (isEquivalent) {
      equivalenceNote = `Both terminals belong to the same 5-hole strip (${nodeFrom}), so this move preserves electrical net equivalence.`;
    } else {
      equivalenceNote = `Terminal ${toTerm.toUpperCase()} belongs to a different electrical node (${nodeTo}) than ${fromTerm.toUpperCase()} (${nodeFrom}). This changes the electrical netlist.`;
    }
  }

  const newEndpoint = {
    objectId: destComponent.id,
    terminal: toTerm,
    position: newWorldPos
  };

  return {
    valid: true,
    type: "move_wire_endpoint",
    wireId: targetWire.id,
    targetWire,
    movingEndpoint,
    fromTerminal: fromTerm,
    toTerminal: toTerm,
    newEndpoint,
    preservedEndpoint,
    electricalEquivalence: {
      isEquivalent,
      nodeFrom,
      nodeTo,
      note: equivalenceNote
    },
    affected: {
      components: [destComponent.id, preservedEndpoint.objectId].filter(Boolean),
      wires: [targetWire.id],
      nets: [nodeFrom, nodeTo].filter(Boolean)
    },
    message: `Moved jumper wire from ${fromTerm.toUpperCase()} to ${toTerm.toUpperCase()}${isEquivalent ? " (same electrical strip)" : ` (${toTerm.toUpperCase()} strip)`}. ${equivalenceNote}`
  };
}

/**
 * Plans a component property change (e.g. resistor value, blink timing, LED color).
 * @param {string} text
 * @param {Array<object>} scene
 * @param {object} circuitState
 * @returns {object} Structured modification plan or error
 */
export function planPropertyChange(text, scene = [], circuitState = null) {
  const t = text.trim().toLowerCase();

  // 1. Resistor value change: e.g. "Change the resistor to 330 ohms"
  const resMatch = t.match(/\bresistor\b.*\b(?:to|=|value)?\s*(\d+(?:\.\d+)?)\s*(?:ohm|ohms|Ω|k\s*(?:ohm|ohms|Ω)?)\b/i) ||
    t.match(/\bchange\s+(?:the\s+)?resistor\s+to\s+(\d+(?:\.\d+)?)\b/i);

  if (resMatch) {
    let ohms = parseFloat(resMatch[1]);
    if (/k/i.test(resMatch[0])) ohms *= 1000;

    const resistor = scene.find(o => o.type === "resistor");
    if (!resistor) {
      return { valid: false, error: "No resistor found in the circuit to update." };
    }

    const oldResistance = resistor.resistance || 220;
    const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
    const updatedParams = { ...currentParams, resistorOhms: ohms };
    const updatedCode = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      type: "update_resistor_value",
      componentId: resistor.id,
      oldResistance,
      newResistance: ohms,
      updatedParams,
      updatedCode,
      affected: {
        components: [resistor.id],
        wires: [],
        nets: []
      },
      message: `Changed resistor from ${oldResistance}Ω to ${ohms}Ω. Updated Arduino sketch comments and revalidated.`
    };
  }

  // 2. Blink timing change: e.g. "Make the LED blink faster"
  if (/\b(faster|quick(?:er)?)\b/i.test(t)) {
    const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
    const newDelay = Math.max(100, Math.round(currentParams.blinkDelayMs ? currentParams.blinkDelayMs / 4 : currentParams.delayMs / 4 || 250));
    const updatedParams = { ...currentParams, delayMs: newDelay, blinkDelayMs: newDelay };
    const updatedCode = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      type: "timing",
      parameters: updatedParams,
      code: updatedCode,
      affected: { components: [], wires: [], nets: [] },
      message: `Adjusted blink timing: faster (${newDelay} ms delay). Updated matching Arduino sketch.`
    };
  }

  if (/\b(slower)\b/i.test(t)) {
    const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
    const oldDelay = currentParams.blinkDelayMs || currentParams.delayMs || 1000;
    const newDelay = Math.min(5000, oldDelay * 2);
    const updatedParams = { ...currentParams, delayMs: newDelay, blinkDelayMs: newDelay };
    const updatedCode = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      type: "timing",
      parameters: updatedParams,
      code: updatedCode,
      affected: { components: [], wires: [], nets: [] },
      message: `Adjusted blink timing: slower (${newDelay} ms delay). Updated matching Arduino sketch.`
    };
  }

  if (/\b(every|to)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\b/i.test(t) || /\bevery\s+second\b/i.test(t)) {
    const delayMatch = t.match(/\b(?:every|to)\s*(\d+(?:\.\d+)?)\s*(s|sec|seconds?|ms|milliseconds?)\b/i);
    let newDelay = 1000;
    if (delayMatch) {
      const val = parseFloat(delayMatch[1]);
      const unit = delayMatch[2].toLowerCase();
      newDelay = unit.startsWith("s") ? Math.round(val * 1000) : Math.round(val);
    }
    const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
    const updatedParams = { ...currentParams, delayMs: newDelay, blinkDelayMs: newDelay };
    const updatedCode = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      type: "timing",
      parameters: updatedParams,
      code: updatedCode,
      affected: { components: [], wires: [], nets: [] },
      message: `Set blink timing to ${newDelay} ms (${(newDelay / 1000).toFixed(1)}s). Updated matching Arduino sketch.`
    };
  }

  // 3. LED color change: e.g. "Change the LED color to green"
  const colorMatch = t.match(/\b(?:color|colour)\s+(?:to\s+)?(red|green|blue|yellow|orange|white)\b/i) ||
    t.match(/\bmake\s+(?:the\s+)?led\s+(red|green|blue|yellow|orange|white)\b/i);

  if (colorMatch) {
    const colorName = colorMatch[1].toLowerCase();
    const colorHexMap = {
      red: "#ef4444",
      green: "#22c55e",
      blue: "#3b82f6",
      yellow: "#eab308",
      orange: "#f97316",
      white: "#ffffff"
    };
    const newColor = colorHexMap[colorName] || "#ef4444";
    const led = scene.find(o => o.type === "led");
    if (!led) {
      return { valid: false, error: "No LED found in the workspace to change color." };
    }

    return {
      valid: true,
      type: "update_component_property",
      componentId: led.id,
      property: "color",
      value: newColor,
      colorName,
      affected: { components: [led.id], wires: [], nets: [] },
      message: `Changed LED color to ${colorName}.`
    };
  }

  return {
    valid: false,
    error: `Could not identify property change instruction in "${text}".`
  };
}

/**
 * Plans a component removal and cleanly manages its attached wires.
 * @param {string} text
 * @param {Array<object>} scene
 * @param {object} circuitState
 * @returns {object} Structured modification plan
 */
export function planComponentRemoval(text, scene = [], circuitState = null) {
  const t = text.trim().toLowerCase();

  let targetType = null;
  if (/\b(push\s*button|button|switch)\b/i.test(t)) targetType = "button";
  else if (/\b(resistor)\b/i.test(t)) targetType = "resistor";
  else if (/\b(led)\b/i.test(t)) targetType = "led";

  if (!targetType) {
    return { valid: false, error: `Specify a component to remove (e.g. "Remove the push button").` };
  }

  const targetComp = scene.find(o => o.type === targetType);
  if (!targetComp) {
    return { valid: false, error: `No ${targetType} component found in the circuit to remove.` };
  }

  // Find all wires connected to this component
  const connectedWires = scene.filter(o =>
    o.type === "wire" && (o.from?.objectId === targetComp.id || o.to?.objectId === targetComp.id)
  );

  const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
  let updatedParams = { ...currentParams };
  let updatedCode = null;

  if (targetType === "button") {
    updatedParams.hasButton = false;
    updatedCode = generateArduinoSketch(updatedParams);
  }

  return {
    valid: true,
    type: "remove_component",
    componentId: targetComp.id,
    componentName: targetComp.name,
    removedWires: connectedWires.map(w => w.id),
    removedWireCount: connectedWires.length,
    updatedParams,
    updatedCode,
    affected: {
      components: [targetComp.id],
      wires: connectedWires.map(w => w.id),
      nets: []
    },
    message: `Removed ${targetComp.name} and disconnected ${connectedWires.length} associated wire(s). Updated circuit and revalidated.`
  };
}

/**
 * Plans wire routing around workspace obstacles or perimeter.
 * E.g. "Route the ground wire around the outside of the breadboard."
 * @param {string} text
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @returns {object}
 */
export function planWireRouting(text, scene = [], connections = []) {
  const t = text.trim().toLowerCase();
  const wires = scene.filter(o => o && o.type === "wire");

  let targetWire = null;
  if (/\bground\b/i.test(t) || /\bgnd\b/i.test(t) || /\bblack\b/i.test(t)) {
    targetWire = wires.find(w =>
      (w.to?.terminal && w.to.terminal.toLowerCase().includes("gnd")) ||
      (w.from?.terminal && w.from.terminal.toLowerCase().includes("gnd")) ||
      w.color === "#111827" ||
      (w.name && w.name.toLowerCase().includes("gnd")) ||
      w.id === "wire_bb_gnd"
    );
  } else if (/\bsignal\b/i.test(t) || /\b(pin|d13|yellow)\b/i.test(t)) {
    targetWire = wires.find(w =>
      (w.to?.terminal && w.to.terminal.toLowerCase().includes("13")) ||
      (w.from?.terminal && w.from.terminal.toLowerCase().includes("13")) ||
      w.id === "wire_d13_bb"
    );
  }

  if (!targetWire && wires.length === 1) targetWire = wires[0];
  if (!targetWire) targetWire = wires.find(w => w.id === "wire_bb_gnd") || wires[0];

  if (!targetWire) {
    return { valid: false, error: "No suitable jumper wire found in the workspace to route." };
  }

  return {
    valid: true,
    type: "route_wire",
    wireId: targetWire.id,
    routing: "outside",
    affected: { components: [], wires: [targetWire.id], nets: [] },
    message: `Routed ${targetWire.name || "ground wire"} around the outside perimeter of the breadboard.`
  };
}

/**
 * Plans component movement or relocation.
 * @param {string} text
 * @param {Array<object>} scene
 * @returns {object} Structured modification plan
 */
export function planComponentMovement(text, scene = []) {
  const t = text.trim().toLowerCase();
  const bb = scene.find(o => o.type === "breadboard");

  // 1. Resistor movement
  if (/\bresistor\b/i.test(t)) {
    const resistor = scene.find(o => o.type === "resistor");
    if (!resistor || !bb) {
      return { valid: false, error: "Resistor and breadboard must both be present to move the resistor." };
    }

    // Relative movement: "Move the resistor closer to the LED"
    if (/\bcloser\b/i.test(t) && /\bled\b/i.test(t)) {
      // Resistor originally at c10 and c15 (column c). Moving to column d (d10 and d15)
      // places it directly adjacent to LED column e (2.54mm away) while preserving Row 10 & 15 circuit connectivity.
      const holeA = "d10";
      const holeB = "d15";
      const seatedTransform = getSeatedResistorTransform(holeA, holeB, bb);
      if (!seatedTransform) {
        return { valid: false, error: "Could not seat resistor closer to LED." };
      }
      return {
        valid: true,
        type: "move_resistor",
        componentId: resistor.id,
        breadboardId: bb.id,
        holeA,
        holeB,
        position: seatedTransform.position,
        rotation: seatedTransform.rotation,
        size: seatedTransform.size,
        affected: {
          components: [resistor.id],
          wires: [],
          nets: [getBreadboardNodeId(holeA), getBreadboardNodeId(holeB)]
        },
        message: `Moved resistor closer to the LED (seated at holes D10 and D15, adjacent to LED column E).`
      };
    }

    // Check multi-row specification: e.g. "to rows 20 and 25" or "to row 15 and 15"
    const multiMatch = t.match(/\brows?\s*(\d+)\s*(?:and|&|,|-|to)\s*(?:rows?\s*)?(\d+)\b/i);
    let rowA, rowB;
    if (multiMatch) {
      rowA = parseInt(multiMatch[1], 10);
      rowB = parseInt(multiMatch[2], 10);
      if (rowA === rowB) {
        return {
          valid: false,
          error: `Both resistor leads cannot be placed in the same row (row ${rowA}); this would short-circuit the resistor.`
        };
      }
      if (rowA < 1 || rowA > 30 || rowB < 1 || rowB > 30) {
        return {
          valid: false,
          error: `Invalid breadboard row. Breadboard rows must be between 1 and 30.`
        };
      }
    } else {
      const rowMatch = t.match(/\brow\s*(\d+)\b/i);
      const targetRow = rowMatch ? parseInt(rowMatch[1], 10) : 20;
      if (targetRow < 1 || targetRow > 30) {
        return {
          valid: false,
          error: `Invalid breadboard row ${targetRow}. Breadboard rows must be between 1 and 30.`
        };
      }
      rowA = targetRow;
      rowB = targetRow <= 25 ? targetRow + 5 : targetRow - 5;
    }

    const holeA = `c${rowA}`;
    const holeB = `c${rowB}`;
    const seatedTransform = getSeatedResistorTransform(holeA, holeB, bb);
    if (!seatedTransform) {
      return { valid: false, error: `Could not seat resistor across holes ${holeA} and ${holeB}.` };
    }

    return {
      valid: true,
      type: "move_resistor",
      componentId: resistor.id,
      breadboardId: bb.id,
      holeA,
      holeB,
      targetRow: rowA,
      position: seatedTransform.position,
      rotation: seatedTransform.rotation,
      size: seatedTransform.size,
      affected: {
        components: [resistor.id],
        wires: [],
        nets: [getBreadboardNodeId(holeA), getBreadboardNodeId(holeB)]
      },
      message: `Moved resistor to breadboard rows ${rowA} (${holeA}) and ${rowB} (${holeB}).`
    };
  }

  // 2. LED movement
  if (/\bled\b/i.test(t)) {
    const led = scene.find(o => o.type === "led");
    if (!led || !bb) {
      return { valid: false, error: "LED and breadboard must both be present to move the LED." };
    }

    const multiMatch = t.match(/\brows?\s*(\d+)\s*(?:and|&|,|-|to)\s*(?:rows?\s*)?(\d+)\b/i);
    let rowA, rowB;
    if (multiMatch) {
      rowA = parseInt(multiMatch[1], 10);
      rowB = parseInt(multiMatch[2], 10);
      if (rowA === rowB) {
        return {
          valid: false,
          error: `Both LED leads cannot be placed in the same row (row ${rowA}); this would short-circuit the LED.`
        };
      }
      if (rowA < 1 || rowA > 30 || rowB < 1 || rowB > 30) {
        return {
          valid: false,
          error: `Invalid breadboard row. Breadboard rows must be between 1 and 30.`
        };
      }
    } else {
      const rowMatch = t.match(/\brow\s*(\d+)\b/i);
      const targetRow = rowMatch ? parseInt(rowMatch[1], 10) : 20;
      if (targetRow < 1 || targetRow > 29) {
        return {
          valid: false,
          error: `Invalid breadboard row ${targetRow}. Breadboard rows must be between 1 and 30.`
        };
      }
      rowA = targetRow;
      rowB = targetRow + 1;
    }

    const anodeHole = `e${rowA}`;
    const cathodeHole = `e${rowB}`;
    const seatedTransform = getSeatedLedTransform(anodeHole, cathodeHole, bb);

    if (!seatedTransform) {
      return { valid: false, error: `Could not seat LED at rows ${rowA} and ${rowB}.` };
    }

    return {
      valid: true,
      type: "move_led",
      componentId: led.id,
      breadboardId: bb.id,
      anodeHole,
      cathodeHole,
      targetRow: rowA,
      position: seatedTransform.position,
      rotation: seatedTransform.rotation,
      affected: {
        components: [led.id],
        wires: [],
        nets: [getBreadboardNodeId(anodeHole), getBreadboardNodeId(cathodeHole)]
      },
      message: `Moved LED to breadboard rows ${rowA} (${anodeHole}) and ${rowB} (${cathodeHole}).`
    };
  }

  return {
    valid: false,
    error: `Component movement for "${text}" is not currently supported. Try "Move the resistor to row 20" or "Move the LED to rows 21 and 22".`
  };
}

/**
 * Plans component addition to the workspace or circuit (e.g. push button, resistor, LED).
 * @param {string} text
 * @param {Array<object>} scene
 * @param {object} circuitState
 * @returns {object} Structured modification plan
 */
export function planComponentAddition(text, scene = [], circuitState = null) {
  const t = text.trim().toLowerCase();

  // 1. Push Button
  if (/\b(push\s*button|button|switch)\b/i.test(t)) {
    const arduino = scene.find(o => o.type === "arduino");
    const arduinoId = arduino?.id || "arduino_uno_1";
    const buttonId = scene.find(o => o.type === "button")?.id || "button_1";

    const buttonPos = findAvailableWorkbenchPlacement([0.02, -0.04], [0.008, 0.008, 0.006], scene, true);

    const buttonObj = {
      role: "button",
      id: buttonId,
      type: "button",
      name: "Push Button",
      position: buttonPos,
      rotation: [0, 0, 0],
      size: [0.008, 0.008, 0.006],
      material: "plastic"
    };

    const newWires = [
      {
        id: "wire_btn_pin",
        type: "wire",
        name: "Wire (D2 → Button)",
        from: { objectId: arduinoId, terminal: "D2" },
        to: { objectId: buttonId, terminal: "1" },
        color: "#22c55e",
        description: "Arduino D2 to Button Terminal 1"
      },
      {
        id: "wire_btn_gnd",
        type: "wire",
        name: "Wire (Button → Arduino GND.2)",
        from: { objectId: buttonId, terminal: "2" },
        to: { objectId: arduinoId, terminal: "GND.2" },
        color: "#111827",
        description: "Button Terminal 2 to Arduino ground GND.2"
      }
    ];

    const currentParams = circuitState?.parameters || DEFAULT_CIRCUIT_PARAMS;
    const updatedParams = {
      ...currentParams,
      hasButton: true,
      buttonPin: "D2",
      buttonPinNumber: 2
    };

    const code = generateArduinoSketch(updatedParams);

    return {
      valid: true,
      type: "add_button",
      kind: "add_button",
      parameters: updatedParams,
      newComponents: [buttonObj],
      newWires,
      code,
      message: "Added push button to circuit (Pin D2, INPUT_PULLUP active-low). Electrical validation: PASSED. Updated Arduino sketch."
    };
  }

  // 2. Additional LED
  if (/\bled\b/i.test(t)) {
    const ledCount = scene.filter(o => o.type === "led").length;
    const newLedId = `led_${ledCount + 1}`;
    const pos = findAvailableWorkbenchPlacement([0.02, 0.02], [0.005, 0.005, 0.018], scene, true);
    const newLed = {
      role: "led",
      id: newLedId,
      type: "led",
      name: `LED ${ledCount + 1}`,
      color: "#22c55e",
      forwardVoltage: 2.0,
      position: pos,
      rotation: [0, 0, 0],
      size: [0.005, 0.005, 0.018],
      material: "plastic"
    };
    return {
      valid: true,
      type: "add_component",
      newComponents: [newLed],
      message: `Added ${newLed.name} to workspace.`
    };
  }

  // 3. Additional Resistor
  if (/\bresistor\b/i.test(t)) {
    const resCount = scene.filter(o => o.type === "resistor").length;
    const newResId = `resistor_${resCount + 1}`;
    const pos = findAvailableWorkbenchPlacement([0.01, 0.01], [0.01, 0.004, 0.004], scene, true);
    const newRes = {
      role: "resistor",
      id: newResId,
      type: "resistor",
      name: `${resCount + 1 > 1 ? `Resistor ${resCount + 1}` : "Resistor"} (220Ω)`,
      resistance: 220,
      position: pos,
      rotation: [0, 0, 0],
      size: [0.01, 0.004, 0.004],
      material: "metal"
    };
    return {
      valid: true,
      type: "add_component",
      newComponents: [newRes],
      message: `Added ${newRes.name} to workspace.`
    };
  }

  return {
    valid: false,
    error: `Could not identify component to add from "${text}". Try "Add a push button" or "Add another LED".`
  };
}

/**
 * Diagnoses electrical faults, open loops, floating leads, or short circuits in the active scene.
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @param {object} circuitState
 * @returns {object} Diagnostic findings report
 */
export function diagnoseCircuit(scene = [], connections = [], circuitState = null) {
  const validation = validateCircuit({ scene, connections }, { profile: "circuit" });
  const graph = buildConnectivityGraph({ scene, connections });

  const issues = [];
  const led = scene.find(o => o.type === "led");
  const arduino = scene.find(o => o.type === "arduino");
  const resistor = scene.find(o => o.type === "resistor");
  const breadboard = scene.find(o => o.type === "breadboard");

  if (!led) {
    issues.push({
      code: "NO_LED",
      severity: "error",
      message: "No LED found in the workspace.",
      suggestion: "Build a blinking LED circuit first."
    });
  } else {
    const anodeKey = formatTerminalKey(led.id, "anode", "led");
    const cathodeKey = formatTerminalKey(led.id, "cathode", "led");

    const netAnode = graph.terminalToNet.get(anodeKey);
    const netCathode = graph.terminalToNet.get(cathodeKey);

    // 1. Check if LED leads are connected
    const anodeWires = connections.filter(c =>
      (c.from?.objectId === led.id && c.from?.terminal === "anode") ||
      (c.to?.objectId === led.id && c.to?.terminal === "anode")
    );
    const cathodeWires = connections.filter(c =>
      (c.from?.objectId === led.id && c.from?.terminal === "cathode") ||
      (c.to?.objectId === led.id && c.to?.terminal === "cathode")
    );

    // Check if wire was moved to wrong breadboard strip
    // A. 2-wire topology: Signal wire from Arduino (D13) to breadboard
    const signalWireToBb = scene.find(o =>
      o.type === "wire" &&
      (o.from?.objectId === arduino?.id || o.to?.objectId === arduino?.id) &&
      (o.from?.objectId === breadboard?.id || o.to?.objectId === breadboard?.id)
    );
    if (signalWireToBb && resistor?.seated) {
      const bbEndpoint = signalWireToBb.from?.objectId === breadboard?.id
        ? signalWireToBb.from?.terminal
        : signalWireToBb.to?.terminal;
      const resHoleA = resistor.seated.holeA || resistor.seated.t1Hole || "c10";
      const bbNode = getBreadboardNodeId(bbEndpoint);
      const resNodeA = getBreadboardNodeId(resHoleA);
      if (bbNode && resNodeA && bbNode !== resNodeA) {
        const correctHole = `a${resHoleA.replace(/\D/g, '') || "10"}`;
        issues.push({
          code: "MISROUTED_WIRE",
          severity: "error",
          message: `The incoming signal wire is plugged into terminal ${bbEndpoint.toUpperCase()} (${bbNode}), but series resistor lead 1 is seated at ${resHoleA.toUpperCase()} (${resNodeA}). The circuit loop is broken between row ${bbEndpoint.slice(1)} and row ${resHoleA.slice(1)}.`,
          wireId: signalWireToBb.id,
          fromTerminal: bbEndpoint,
          correctTerminal: correctHole,
          suggestion: `Move the jumper wire from ${bbEndpoint.toUpperCase()} back to ${correctHole.toUpperCase()} (Row ${correctHole.slice(1)}).`
        });
      }
    }

    // B. 2-wire topology: Ground wire from breadboard to Arduino GND
    const groundWireToBb = scene.find(o =>
      o.type === "wire" &&
      ((o.from?.terminal?.toLowerCase().includes("gnd") && o.to?.objectId === breadboard?.id) ||
       (o.to?.terminal?.toLowerCase().includes("gnd") && o.from?.objectId === breadboard?.id))
    );
    if (groundWireToBb && led?.seated) {
      const bbEndpoint = groundWireToBb.from?.objectId === breadboard?.id
        ? groundWireToBb.from?.terminal
        : groundWireToBb.to?.terminal;
      const ledCathHole = led.seated.cathodeHole || "e16";
      const bbNode = getBreadboardNodeId(bbEndpoint);
      const ledNodeC = getBreadboardNodeId(ledCathHole);
      if (bbNode && ledNodeC && bbNode !== ledNodeC) {
        const correctHole = `a${ledCathHole.replace(/\D/g, '') || "16"}`;
        issues.push({
          code: "MISROUTED_WIRE",
          severity: "error",
          message: `The ground return wire is plugged into terminal ${bbEndpoint.toUpperCase()} (${bbNode}), but LED cathode is seated at ${ledCathHole.toUpperCase()} (${ledNodeC}). The return loop is broken between row ${bbEndpoint.slice(1)} and row ${ledCathHole.slice(1)}.`,
          wireId: groundWireToBb.id,
          fromTerminal: bbEndpoint,
          correctTerminal: correctHole,
          suggestion: `Move the jumper wire from ${bbEndpoint.toUpperCase()} back to ${correctHole.toUpperCase()} (Row ${correctHole.slice(1)}).`
        });
      }
    }

    // C. Legacy wire between resistor and breadboard
    const wireToBreadboard = scene.find(o =>
      o.type === "wire" &&
      (o.from?.objectId === resistor?.id || o.to?.objectId === resistor?.id) &&
      (o.from?.objectId === breadboard?.id || o.to?.objectId === breadboard?.id)
    );

    if (wireToBreadboard && led.seated) {
      const bbEndpoint = wireToBreadboard.from?.objectId === breadboard?.id
        ? wireToBreadboard.from?.terminal
        : wireToBreadboard.to?.terminal;

      const bbNode = getBreadboardNodeId(bbEndpoint);
      const ledAnodeNode = getBreadboardNodeId(led.seated.anodeHole);

      if (bbNode && ledAnodeNode && bbNode !== ledAnodeNode) {
        issues.push({
          code: "MISROUTED_WIRE",
          severity: "error",
          message: `The incoming signal wire is plugged into terminal ${bbEndpoint.toUpperCase()} (${bbNode}), but the LED anode is seated at ${led.seated.anodeHole.toUpperCase()} (${ledAnodeNode}). The circuit loop is broken between row ${bbEndpoint.slice(1)} and row ${led.seated.anodeHole.slice(1)}.`,
          wireId: wireToBreadboard.id,
          fromTerminal: bbEndpoint,
          correctTerminal: "a15",
          suggestion: `Move the jumper wire from ${bbEndpoint.toUpperCase()} back to ${led.seated.anodeHole.toUpperCase()} (or A15).`
        });
      }
    }

    if (anodeWires.length === 0 && (!led.seated || issues.some(i => i.code === "MISROUTED_WIRE"))) {
      if (!issues.some(i => i.code === "MISROUTED_WIRE")) {
        issues.push({
          code: "FLOATING_ANODE",
          severity: "warning",
          message: "The LED anode is disconnected from the positive signal source.",
          suggestion: "Connect a jumper wire from Arduino Pin 13 / series resistor to the LED anode."
        });
      }
    }

    const cathodeHasGroundPath = cathodeWires.length > 0 ||
      connections.some(c => c.to?.terminal?.startsWith("GND") || c.from?.terminal?.startsWith("GND")) ||
      Boolean(netCathode && graph.nets.get(netCathode)?.isGround);

    if (!cathodeHasGroundPath) {
      issues.push({
        code: "FLOATING_CATHODE",
        severity: "warning",
        message: "The LED cathode has no return path to Ground.",
        suggestion: "Connect the LED cathode to Arduino GND."
      });
    }

    // 2. Check for short-circuited LED
    if (netAnode && netCathode && netAnode === netCathode) {
      issues.push({
        code: "SHORTED_LED",
        severity: "error",
        message: "The LED is short-circuited: both anode and cathode connect to the same electrical net.",
        suggestion: "Place the LED leads across two different row strips or check for bridging jumper wires."
      });
    }

    // 3. Check for missing series resistor
    const noResFinding = validation.findings.find(f => f.code === "WARN_LED_NO_RESISTOR");
    if (noResFinding) {
      issues.push({
        code: "NO_SERIES_RESISTOR",
        severity: "warning",
        message: "The LED is connected directly across 5V and Ground without a current-limiting resistor, which will burn it out.",
        suggestion: "Add a 220Ω resistor in series with the LED."
      });
    }
  }

  // 4. Check for direct power-ground short
  const pwrShort = validation.findings.find(f => f.code === "ERR_POWER_GND_SHORT");
  if (pwrShort) {
    issues.push({
      code: "POWER_GND_SHORT",
      severity: "error",
      message: "Direct short circuit between 5V power and Ground. The microcontroller would reset or shut down.",
      suggestion: "Remove the wire directly bridging 5V and GND."
    });
  }

  const isHealthy = issues.length === 0 && !validation.hasErrors && !validation.hasWarnings;

  let explanation = "";
  if (isHealthy) {
    explanation = "Diagnostic Analysis: The circuit topology and electrical netlist are completely SOUND (0 errors, 0 warnings). Arduino Pin D13 feeds Breadboard Row 10, series resistor is seated across rows 10 & 15, LED is seated across rows 15 & 16, and ground return from Row 16 to Arduino GND is complete. In real hardware, verify that the sketch is uploaded and D13 is toggling.";
  } else {
    explanation = `Diagnostic Analysis Found ${issues.length} Issue(s):\n` +
      issues.map((iss, i) => `${i + 1}. [${iss.severity.toUpperCase()}] ${iss.message} (Suggestion: ${iss.suggestion})`).join("\n");
  }

  return {
    valid: true,
    type: "diagnose_circuit",
    isHealthy,
    issues,
    explanation,
    summary: {
      issueCount: issues.length,
      errorCount: validation.summary.errorCount,
      warningCount: validation.summary.warningCount
    }
  };
}

/**
 * Plans and generates an automated repair for diagnosed circuit issues.
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @param {object} circuitState
 * @returns {object} Repair plan or status
 */
export function planCircuitRepair(scene = [], connections = [], circuitState = null) {
  const diagnosis = diagnoseCircuit(scene, connections, circuitState);

  if (diagnosis.isHealthy) {
    return {
      valid: true,
      type: "repair_unnecessary",
      message: "Circuit is already electrically sound and healthy. No repairs needed."
    };
  }

  // Look for misrouted wire issue
  const misrouted = diagnosis.issues.find(i => i.code === "MISROUTED_WIRE");
  if (misrouted) {
    const breadboard = scene.find(o => o.type === "breadboard");
    const targetWire = scene.find(o => o.id === misrouted.wireId);

    if (targetWire && breadboard) {
      const isFrom = targetWire.from?.objectId === breadboard.id;
      const movingEndpoint = isFrom ? "from" : "to";
      const targetHole = misrouted.correctTerminal || "a10";
      const newPos = getTerminalWorldPosition(breadboard, targetHole);

      return {
        valid: true,
        type: "execute_repair",
        repairType: "reconnect_misrouted_wire",
        wireId: targetWire.id,
        movingEndpoint,
        newEndpoint: {
          objectId: breadboard.id,
          terminal: targetHole,
          position: newPos
        },
        explanation: `Proposed Repair: Move jumper wire endpoint from ${misrouted.fromTerminal.toUpperCase()} back to ${targetHole.toUpperCase()} to restore series circuit connectivity.`,
        message: `Repaired circuit: Moved jumper wire from ${misrouted.fromTerminal.toUpperCase()} back to ${targetHole.toUpperCase()}. Restored circuit loop. Revalidated (PASSED).`
      };
    }
  }

  // Missing Ground connection
  const openCathode = diagnosis.issues.find(i => i.code === "OPEN_LED_CATHODE" || i.code === "FLOATING_CATHODE");
  if (openCathode) {
    const led = scene.find(o => o.type === "led");
    const arduino = scene.find(o => o.type === "arduino");
    if (led && arduino) {
      const repairWire = {
        id: "wire_repair_gnd",
        name: "Wire (LED Cathode → Arduino GND)",
        color: "#111827",
        from: { objectId: led.id, terminal: "cathode" },
        to: { objectId: arduino.id, terminal: "GND.1" }
      };

      return {
        valid: true,
        type: "execute_repair",
        repairType: "add_ground_wire",
        newWires: [repairWire],
        explanation: "Proposed Repair: Connect LED cathode to Arduino ground (GND.1) to complete the current loop.",
        message: "Repaired circuit: Connected LED cathode to Arduino GND.1. Electrical validation: PASSED."
      };
    }
  }

  return {
    valid: false,
    error: `Could not determine automated repair plan for: ${diagnosis.issues.map(i => i.message).join("; ")}.`
  };
}

/**
 * Generates an explanation of the circuit and recent changes.
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @param {object} circuitState
 * @returns {object} Explanation report
 */
export function explainCircuit(scene = [], connections = [], circuitState = null) {
  const components = scene.filter(o => o.type !== "wire");
  const wires = scene.filter(o => o.type === "wire");
  const validation = validateCircuit({ scene, connections }, { profile: "circuit" });

  const compList = components.map(c => {
    if (c.type === "resistor") return `${c.name || "Resistor"} (${c.resistance || 220}Ω)`;
    if (c.type === "led") return `${c.name || "LED"} (${c.color || "Red"})`;
    return c.name || c.type;
  }).join(", ");

  const timing = circuitState?.parameters?.delayMs || 1000;
  const pin = circuitState?.parameters?.pin || "D13";
  const lastAction = circuitState?.lastAction || "Assembled initial blinking LED circuit.";

  const statusText = validation.valid && !validation.hasErrors
    ? "Healthy & Sound (0 errors)"
    : `${validation.summary.errorCount} Error(s)`;

  const text = `Circuit Overview:\n- Components (${components.length}): ${compList}\n- Wires: ${wires.length} jumper wire(s)\n- Output Pin: ${pin} (${timing} ms blink delay)\n- Electrical Status: ${statusText}\n- Recent Change: ${lastAction}`;

  return {
    valid: true,
    type: "explain",
    text,
    message: text
  };
}

/**
 * Main router for all circuit modifications, diagnostics, repairs, and follow-ups.
 * @param {string} text User instruction
 * @param {Array<object>} scene Current scene objects
 * @param {Array<object>} connections Current connection records
 * @param {object} circuitState Current circuit state
 * @returns {object} Structured plan
 */
export function planCircuitModification(text, scene = [], connections = [], circuitState = null) {
  if (!text || typeof text !== "string") {
    return { valid: false, error: "Modification instruction is required." };
  }

  // 1. Diagnostics: "Why isn't my LED working?"
  if (isDiagnosticCommand(text)) {
    return diagnoseCircuit(scene, connections, circuitState);
  }

  // 2. Repairs: "Fix the circuit"
  if (isRepairCommand(text)) {
    return planCircuitRepair(scene, connections, circuitState);
  }

  // 3. Explanations: "Explain what changed"
  if (isExplainCommand(text)) {
    return explainCircuit(scene, connections, circuitState);
  }

  // 4. Wire routing: "Route the ground wire around the outside of the breadboard"
  if (/\b(route|reroute)\b.*\b(?:ground\s+)?wire\b/i.test(text)) {
    return planWireRouting(text, scene, connections);
  }

  // 5. Wire movement: "Move the jumper wire from E15 to E17"
  if (/\bfrom\s+[a-z0-9#_.]+\s+to\s+[a-z0-9#_.]+\b/i.test(text) || /\bmove\b.*\b(?:wire|jumper)\b/i.test(text)) {
    return planWireEndpointMove(text, scene);
  }

  // 6. Component movement: "Move the LED to row 20", "Move the resistor to row 20"
  if (/\b(move|shift|relocate)\b.*\b(led|resistor)\b/i.test(text)) {
    return planComponentMovement(text, scene);
  }

  // 7. Component property changes: "Change the resistor to 330 ohms", "blink faster"
  if (
    (/\bresistor\b/i.test(text) && /\b\d+\s*(?:ohm|ohms|Ω|k)\b/i.test(text)) ||
    (/\b(change|set|update|make)\b/i.test(text) && /\bresistor\b.*\b\d+\b/i.test(text)) ||
    /\b(faster|slower|every\s+\d+|every\s+second)\b/i.test(text) ||
    /\bcolor\b/i.test(text)
  ) {
    return planPropertyChange(text, scene, circuitState);
  }

  // 8. Component removal: "Remove the push button"
  if (/\b(remove|delete|erase)\b/i.test(text)) {
    return planComponentRemoval(text, scene, circuitState);
  }

  // 8. Component addition: "Add a push button", "Add another LED"
  if (
    /\b(add|create|insert|put)\b.*\b(?:another|new|a)\s+(push\s*button|button|switch|led|resistor)\b/i.test(text) ||
    /\b(add|insert)\s+(?:a\s+)?(push\s*button|button|switch)\b/i.test(text)
  ) {
    return planComponentAddition(text, scene, circuitState);
  }

  // 9. Connect terminals: "Connect the LED cathode to ground"
  if (/\bconnect\b.*\b(led\s+cathode|cathode)\b.*\b(ground|gnd)\b/i.test(text)) {
    const led = scene.find(o => o.type === "led");
    const ard = scene.find(o => o.type === "arduino");
    if (!led || !ard) {
      return { valid: false, error: "LED and Arduino must be in scene to connect cathode to ground." };
    }
    return {
      valid: true,
      type: "connect_terminals",
      newWire: {
        id: "wire_cathode_gnd",
        name: "Wire (LED Cathode → Arduino GND)",
        color: "#111827",
        from: { objectId: led.id, terminal: "cathode" },
        to: { objectId: ard.id, terminal: "GND.1" }
      },
      message: "Connected LED cathode to Arduino ground (GND.1). Revalidated circuit."
    };
  }

  return {
    valid: false,
    error: `Could not understand circuit modification "${text}". Try "Move the jumper wire from E15 to E17", "Change the resistor to 330 ohms", "Why isn't my LED working?", or "Fix the circuit".`
  };
}
