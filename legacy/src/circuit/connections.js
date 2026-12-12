// Persistent electrical connections data model, validation, and reference resolution.

import {
  ARDUINO_UNO_PINS,
  normalizeArduinoPin,
  normalizeTerminalName,
  getAvailableTerminals,
  getTerminalWorldPosition,
  normalizeBreadboardTerminal,
  getBreadboardNodeId,
  areTerminalsElectricallyConnected
} from "./pins.js";

export { areTerminalsElectricallyConnected, getBreadboardNodeId };

function uid(prefix = "conn") {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}_${Date.now().toString(36)}`;
}

/**
 * Resolve wire color based on connection endpoints.
 * Ground -> Black, Power -> Red, Signal/GPIO -> Blue/Green/Yellow.
 */
export function defaultWireColor(fromTerminal = "", toTerminal = "") {
  const norm = `${fromTerminal} ${toTerminal}`.toUpperCase();
  if (
    norm.includes("GND") ||
    norm.includes("GROUND") ||
    (norm.includes("CATHODE") && norm.includes("GND")) ||
    /\b(?:TM\d+|BM\d+)\b/.test(norm)
  ) {
    return "#111827"; // Black
  }
  if (
    norm.includes("5V") ||
    norm.includes("3V3") ||
    norm.includes("VIN") ||
    norm.includes("POWER") ||
    /\b(?:TP\d+|BP\d+)\b/.test(norm)
  ) {
    return "#ef4444"; // Red
  }
  if (norm.includes("D13") || norm.includes("SCK")) {
    return "#eab308"; // Yellow
  }
  if (norm.includes("ANODE") || norm.includes("LED")) {
    return "#22c55e"; // Green
  }
  return "#3b82f6"; // Blue standard signal
}

/**
 * Check if a terminal identifier is valid on a specific scene object.
 * @param {object} obj Scene object
 * @param {string} terminalId Normalized terminal ID
 * @returns {boolean}
 */
export function isValidTerminal(obj, terminalId) {
  if (!obj || !terminalId) return false;
  if (obj.type === "arduino") {
    const pin = normalizeArduinoPin(terminalId);
    return Boolean(pin && ARDUINO_UNO_PINS[pin]);
  }
  if (obj.type === "breadboard") {
    return Boolean(normalizeBreadboardTerminal(terminalId));
  }
  if (obj.type === "resistor") {
    return terminalId === "1" || terminalId === "2";
  }
  if (obj.type === "led") {
    return terminalId === "anode" || terminalId === "cathode";
  }
  if (obj.type === "button") {
    return terminalId === "1" || terminalId === "2";
  }
  return false;
}

/**
 * Validate a connection descriptor against the scene and existing connections.
 * @param {object} conn Connection object: { from: { objectId, terminal }, to: { objectId, terminal } }
 * @param {Array<object>} scene List of scene objects
 * @param {Array<object>} [existingConnections=[]] List of current connections
 * @returns {{ valid: boolean, error?: string, connection?: object }}
 */
export function validateConnection(conn, scene, existingConnections = []) {
  if (!conn || !conn.from || !conn.to) {
    return { valid: false, error: "Connection must define 'from' and 'to' endpoints." };
  }

  const fromObj = scene.find(o => o.id === conn.from.objectId);
  if (!fromObj) {
    return { valid: false, error: `Component with ID "${conn.from.objectId}" was not found in the scene.` };
  }

  const toObj = scene.find(o => o.id === conn.to.objectId);
  if (!toObj) {
    return { valid: false, error: `Component with ID "${conn.to.objectId}" was not found in the scene.` };
  }

  // Prevent connecting an object terminal directly to itself
  if (fromObj.id === toObj.id) {
    if (conn.from.terminal === conn.to.terminal) {
      return { valid: false, error: "Cannot connect a terminal to itself." };
    }
    // If on the same breadboard, check if they share the same internal node
    if (fromObj.type === "breadboard") {
      const nodeFrom = getBreadboardNodeId(conn.from.terminal);
      const nodeTo = getBreadboardNodeId(conn.to.terminal);
      if (nodeFrom && nodeTo && nodeFrom === nodeTo) {
        return {
          valid: false,
          error: `Holes ${conn.from.terminal} and ${conn.to.terminal} are already internally connected on node "${nodeFrom}".`
        };
      }
    }
  }

  // Validate terminals exist
  if (!isValidTerminal(fromObj, conn.from.terminal)) {
    return {
      valid: false,
      error: `Invalid terminal "${conn.from.terminal}" for ${fromObj.name} (${fromObj.type}).`
    };
  }

  if (!isValidTerminal(toObj, conn.to.terminal)) {
    return {
      valid: false,
      error: `Invalid terminal "${conn.to.terminal}" for ${toObj.name} (${toObj.type}).`
    };
  }

  // Check for duplicate connections (undirected: exact terminal-to-terminal match)
  const isDuplicate = existingConnections.some(c =>
    (c.from.objectId === conn.from.objectId && c.from.terminal === conn.from.terminal &&
     c.to.objectId === conn.to.objectId && c.to.terminal === conn.to.terminal) ||
    (c.from.objectId === conn.to.objectId && c.from.terminal === conn.to.terminal &&
     c.to.objectId === conn.from.objectId && c.to.terminal === conn.from.terminal)
  );

  if (isDuplicate) {
    return { valid: false, error: "These terminals are already connected with a wire." };
  }

  const validConnection = {
    id: conn.id || uid("conn"),
    from: { objectId: fromObj.id, terminal: conn.from.terminal },
    to: { objectId: toObj.id, terminal: conn.to.terminal },
    color: conn.color || defaultWireColor(conn.from.terminal, conn.to.terminal)
  };

  return { valid: true, connection: validConnection };
}

/**
 * Remove any connections that reference deleted or nonexistent scene objects.
 * @param {Array<object>} connections
 * @param {Array<object>} scene
 * @returns {Array<object>} Cleaned connections
 */
export function pruneDanglingConnections(connections, scene) {
  if (!Array.isArray(connections) || !Array.isArray(scene)) return [];
  const validIds = new Set(scene.map(o => o.id));
  return connections.filter(c =>
    c && c.from && c.to &&
    validIds.has(c.from.objectId) &&
    validIds.has(c.to.objectId)
  );
}

/**
 * Remove connections associated with a specific object ID.
 * @param {Array<object>} connections
 * @param {string} objectId
 * @returns {Array<object>}
 */
export function removeConnectionsForObject(connections, objectId) {
  if (!Array.isArray(connections) || !objectId) return [];
  return connections.filter(c => c.from.objectId !== objectId && c.to.objectId !== objectId);
}

/**
 * Find the next available/unconnected terminal on a two-terminal component.
 * @param {object} obj Component object (resistor or led)
 * @param {Array<object>} connections Current connections
 * @returns {string | null}
 */
export function getFirstFreeTerminal(obj, connections = []) {
  if (!obj) return null;
  const available = getAvailableTerminals(obj);
  if (!available.length) return null;

  for (const term of available) {
    const isUsed = connections.some(c =>
      (c.from.objectId === obj.id && c.from.terminal === term.id) ||
      (c.to.objectId === obj.id && c.to.terminal === term.id)
    );
    if (!isUsed) return term.id;
  }

  // If all terminals are already occupied, default to the first one
  return available[0].id;
}

/**
 * Resolve an object reference from natural text with ambiguity detection.
 * Supports:
 * - "the arduino", "the board", "arduino 1"
 * - "the resistor", "resistor 2", "the 220 ohm resistor"
 * - "the led", "red led"
 * - "it", "that", "this", "selected" (resolves selectedId)
 * @param {string} text
 * @param {Array<object>} scene
 * @param {string | null} selectedId
 * @returns {{ ok: boolean, object?: object, error?: string }}
 */
export function resolveComponentReference(text, scene, selectedId = null) {
  if (!text || !scene.length) {
    return { ok: false, error: "The workspace contains no components." };
  }

  const t = text.trim().toLowerCase();

  // 1. Check pronouns / selection
  if (/\b(it|that|this|selected|the selected one|the selected object|the selected board|the selected component)\b/i.test(t)) {
    const sel = scene.find(o => o.id === selectedId);
    if (sel) return { ok: true, object: sel };
  }

  // 2. Exact name match (longest first)
  const byName = [...scene].sort((a, b) => b.name.length - a.name.length);
  const exactMatch = byName.find(o => t.includes(o.name.toLowerCase()));
  if (exactMatch) return { ok: true, object: exactMatch };

  // 3. Match by type ("resistor", "led", "arduino", "breadboard", "pcb")
  const types = ["arduino", "breadboard", "resistor", "led", "mcu", "pcb"];
  const matchedType = types.find(type => new RegExp(`\\b${type}s?\\b`, "i").test(t)) ||
    (/\bboard\b/i.test(t) ? (scene.some(o => o.type === "breadboard") && !scene.some(o => o.type === "arduino") ? "breadboard" : "arduino") : null);

  if (matchedType) {
    const candidates = scene.filter(o => o.type === matchedType);
    if (candidates.length === 0) {
      return { ok: false, error: `No ${matchedType} found in the scene.` };
    }
    if (candidates.length === 1) {
      return { ok: true, object: candidates[0] };
    }

    // Multiple candidates exist: check if one is selected
    if (selectedId) {
      const selCandidate = candidates.find(o => o.id === selectedId);
      if (selCandidate) return { ok: true, object: selCandidate };
    }

    // Check for ordinal / number (e.g. "resistor 1", "first resistor", "second led")
    const numMatch = t.match(/\b(?:resistor|led|arduino|board)\s*(\d+)\b/i) || t.match(/\b(\d+)(?:st|nd|rd|th)?\s*(?:resistor|led|arduino|board)\b/i);
    if (numMatch) {
      const idx = Number(numMatch[1]) - 1;
      if (candidates[idx]) return { ok: true, object: candidates[idx] };
    }

    return {
      ok: false,
      error: `Multiple ${matchedType}s found (${candidates.map(c => `"${c.name}"`).join(", ")}). Please specify which one (e.g., "${candidates[0].name}") or select it first.`
    };
  }

  return { ok: false, error: `Could not identify an electronic component in "${text}".` };
}

/**
 * Get world coordinates for both endpoints of a connection or wire.
 * Supports both terminal references and free 3D positions.
 * @param {object} wire
 * @param {Array<object>} scene
 * @returns {{ from: [number, number, number], to: [number, number, number] } | null}
 */
export function getWireWorldCoordinates(wire, scene) {
  if (!wire || !Array.isArray(scene)) return null;

  let fromPos = null;
  let toPos = null;

  if (wire.from?.objectId && wire.from?.terminal) {
    const fromObj = scene.find(o => o.id === wire.from.objectId);
    if (fromObj) fromPos = getTerminalWorldPosition(fromObj, wire.from.terminal);
  }
  if (!fromPos && Array.isArray(wire.from?.position)) {
    fromPos = wire.from.position;
  }

  if (wire.to?.objectId && wire.to?.terminal) {
    const toObj = scene.find(o => o.id === wire.to.objectId);
    if (toObj) toPos = getTerminalWorldPosition(toObj, wire.to.terminal);
  }
  if (!toPos && Array.isArray(wire.to?.position)) {
    toPos = wire.to.position;
  }

  if (!fromPos || !toPos) return null;
  return { from: fromPos, to: toPos };
}

/**
 * Get world coordinates for both endpoints of a connection.
 * @param {object} connection
 * @param {Array<object>} scene
 * @returns {{ from: [number, number, number], to: [number, number, number] } | null}
 */
export function getConnectionWorldCoordinates(connection, scene) {
  return getWireWorldCoordinates(connection, scene);
}


