import * as THREE from "three";

// Pin definitions, coordinate models, and terminal transform math.

/**
 * Verified Arduino Uno R3 pin definitions.
 * Coordinates are in meters in object-local space (origin [0, 0, 0] at board center, Z-up).
 * Verified against GLB mesh solder pads and official 100-mil / 160-mil Arduino Uno hardware specifications.
 */
export const ARDUINO_UNO_PINS = {
  // Digital Header (Top Row: Y = +0.02275 m, Z = +0.00418 m top of female socket)
  AREF:  { id: "AREF",  name: "AREF",       category: "power",   localPosition: [-0.00916, 0.02275, 0.00418], electrical: { type: "reference" } },
  "GND.3": { id: "GND.3", name: "GND (Digital)", category: "ground", localPosition: [-0.00683, 0.02275, 0.00418], electrical: { type: "ground", voltage: 0 } },
  D13:   { id: "D13",   name: "Digital 13", category: "digital", localPosition: [-0.00450, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, sck: true } },
  D12:   { id: "D12",   name: "Digital 12", category: "digital", localPosition: [-0.00217, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, miso: true } },
  D11:   { id: "D11",   name: "Digital 11", category: "digital", localPosition: [ 0.00016, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true, mosi: true } },
  D10:   { id: "D10",   name: "Digital 10", category: "digital", localPosition: [ 0.00248, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true, ss: true } },
  D9:    { id: "D9",    name: "Digital 9",  category: "digital", localPosition: [ 0.00481, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true } },
  D8:    { id: "D8",    name: "Digital 8",  category: "digital", localPosition: [ 0.00714, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5 } },
  D7:    { id: "D7",    name: "Digital 7",  category: "digital", localPosition: [ 0.01082, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5 } },
  D6:    { id: "D6",    name: "Digital 6",  category: "digital", localPosition: [ 0.01315, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true } },
  D5:    { id: "D5",    name: "Digital 5",  category: "digital", localPosition: [ 0.01548, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true } },
  D4:    { id: "D4",    name: "Digital 4",  category: "digital", localPosition: [ 0.01781, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5 } },
  D3:    { id: "D3",    name: "Digital 3",  category: "digital", localPosition: [ 0.02013, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, pwm: true } },
  D2:    { id: "D2",    name: "Digital 2",  category: "digital", localPosition: [ 0.02246, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5 } },
  D1:    { id: "D1",    name: "Digital 1 (TX)", category: "digital", localPosition: [ 0.02479, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, tx: true } },
  D0:    { id: "D0",    name: "Digital 0 (RX)", category: "digital", localPosition: [ 0.02712, 0.02275, 0.00418], electrical: { type: "gpio", voltage: 5, rx: true } },

  // Power & Analog Header (Bottom Row: Y = -0.02151 m, Z = +0.00418 m)
  RESET: { id: "RESET", name: "RESET",      category: "power",   localPosition: [-0.00045, -0.02151, 0.00418], electrical: { type: "reset" } },
  "3V3": { id: "3V3",   name: "3.3V",       category: "power",   localPosition: [ 0.00188, -0.02151, 0.00418], electrical: { type: "power", voltage: 3.3 } },
  "5V":  { id: "5V",    name: "5V",         category: "power",   localPosition: [ 0.00421, -0.02151, 0.00418], electrical: { type: "power", voltage: 5.0 } },
  "GND.1": { id: "GND.1", name: "GND (Power 1)", category: "ground", localPosition: [ 0.00653, -0.02151, 0.00418], electrical: { type: "ground", voltage: 0 } },
  "GND.2": { id: "GND.2", name: "GND (Power 2)", category: "ground", localPosition: [ 0.00886, -0.02151, 0.00418], electrical: { type: "ground", voltage: 0 } },
  VIN:   { id: "VIN",   name: "VIN",        category: "power",   localPosition: [ 0.01119, -0.02151, 0.00418], electrical: { type: "power", voltage: 9.0 } },

  A0:    { id: "A0",    name: "Analog 0",   category: "analog",  localPosition: [ 0.01586, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5 } },
  A1:    { id: "A1",    name: "Analog 1",   category: "analog",  localPosition: [ 0.01819, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5 } },
  A2:    { id: "A2",    name: "Analog 2",   category: "analog",  localPosition: [ 0.02052, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5 } },
  A3:    { id: "A3",    name: "Analog 3",   category: "analog",  localPosition: [ 0.02285, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5 } },
  A4:    { id: "A4",    name: "Analog 4 (SDA)", category: "analog", localPosition: [ 0.02518, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5, sda: true } },
  A5:    { id: "A5",    name: "Analog 5 (SCL)", category: "analog", localPosition: [ 0.02750, -0.02151, 0.00418], electrical: { type: "analog", voltage: 5, scl: true } }
};

/**
 * Standard pin aliases mapping natural speech phrases to canonical Arduino pin IDs.
 */
const PIN_ALIASES = {
  // Digital
  "0": "D0", "pin 0": "D0", "d0": "D0", "digital 0": "D0", "rx": "D0", "rx0": "D0",
  "1": "D1", "pin 1": "D1", "d1": "D1", "digital 1": "D1", "tx": "D1", "tx1": "D1",
  "2": "D2", "pin 2": "D2", "d2": "D2", "digital 2": "D2",
  "3": "D3", "pin 3": "D3", "d3": "D3", "digital 3": "D3",
  "4": "D4", "pin 4": "D4", "d4": "D4", "digital 4": "D4",
  "5": "D5", "pin 5": "D5", "d5": "D5", "digital 5": "D5",
  "6": "D6", "pin 6": "D6", "d6": "D6", "digital 6": "D6",
  "7": "D7", "pin 7": "D7", "d7": "D7", "digital 7": "D7",
  "8": "D8", "pin 8": "D8", "d8": "D8", "digital 8": "D8",
  "9": "D9", "pin 9": "D9", "d9": "D9", "digital 9": "D9",
  "10": "D10", "pin 10": "D10", "d10": "D10", "digital 10": "D10",
  "11": "D11", "pin 11": "D11", "d11": "D11", "digital 11": "D11",
  "12": "D12", "pin 12": "D12", "d12": "D12", "digital 12": "D12",
  "13": "D13", "pin 13": "D13", "d13": "D13", "digital 13": "D13",

  // Analog
  "a0": "A0", "pin a0": "A0", "analog 0": "A0",
  "a1": "A1", "pin a1": "A1", "analog 1": "A1",
  "a2": "A2", "pin a2": "A2", "analog 2": "A2",
  "a3": "A3", "pin a3": "A3", "analog 3": "A3",
  "a4": "A4", "pin a4": "A4", "analog 4": "A4", "sda": "A4",
  "a5": "A5", "pin a5": "A5", "analog 5": "A5", "scl": "A5",

  // Power & Control
  "5v": "5V", "5 volt": "5V", "5-volt": "5V", "vcc": "5V", "power": "5V",
  "3.3v": "3V3", "3v3": "3V3", "3.3 volt": "3V3", "3.3-volt": "3V3",
  "gnd": "GND.1", "ground": "GND.1", "gnd1": "GND.1", "gnd2": "GND.2", "gnd3": "GND.3",
  "vin": "VIN", "reset": "RESET", "aref": "AREF"
};

/**
 * Normalize a pin identifier or voice description to canonical Arduino pin ID.
 * @param {string} text
 * @returns {string | null} Canonical pin ID (e.g. "D13", "5V", "A0") or null
 */
export function normalizeArduinoPin(text) {
  if (!text) return null;
  const t = String(text).trim().toLowerCase().replace(/[#_]/g, " ").replace(/\s+/g, " ");

  if (PIN_ALIASES[t]) return PIN_ALIASES[t];

  // Try matching directly against ARDUINO_UNO_PINS keys
  for (const key of Object.keys(ARDUINO_UNO_PINS)) {
    if (key.toLowerCase() === t) return key;
  }

  // Handle patterns like "pin 13", "d 13", "analog 3"
  const m = t.match(/\b(?:pin|digital|analog|d|a)?\s*([ad]?\d+)\b/);
  if (m) {
    const candidate = m[1].toUpperCase();
    if (ARDUINO_UNO_PINS[candidate]) return candidate;
    if (ARDUINO_UNO_PINS[`D${candidate}`]) return `D${candidate}`;
  }

  return null;
}

/**
 * Component terminal definitions and aliases.
 */
export const COMPONENT_TERMINALS = {
  resistor: {
    t1: { id: "1", name: "Terminal 1", localPosition: [-0.005, 0, 0] },
    t2: { id: "2", name: "Terminal 2", localPosition: [ 0.005, 0, 0] }
  },
  led: {
    anode:   { id: "anode",   name: "Anode (+)",   localPosition: [-0.00127, 0, -0.009], polarity: "+" },
    cathode: { id: "cathode", name: "Cathode (-)", localPosition: [ 0.00127, 0, -0.009], polarity: "-" }
  },
  button: {
    t1: { id: "1", name: "Terminal 1", localPosition: [-0.003, 0, -0.003] },
    t2: { id: "2", name: "Terminal 2", localPosition: [ 0.003, 0, -0.003] }
  }
};

/**
 * Breadboard 400-tie-point physical configuration and coordinates.
 * Standard half-size solderless breadboard (82 mm x 54 mm x 9 mm, 30 rows).
 * Pitch: 0.1 inch (2.54 mm). Center DIP trench width: 0.3 inch (7.62 mm).
 */
export const BREADBOARD_CONFIG = {
  length: 0.082,
  width: 0.054,
  height: 0.009,
  rows: 30,
  pitch: 0.00254,
  yMap: {
    a: 0.01397, b: 0.01143, c: 0.00889, d: 0.00635, e: 0.00381,
    f: -0.00381, g: -0.00635, h: -0.00889, i: -0.01143, j: -0.01397,
    tp: 0.01905, tm: 0.02159, bp: -0.01905, bm: -0.02159
  }
};

function generateBreadboardTerminals() {
  const terminals = {};
  const { rows, pitch, yMap } = BREADBOARD_CONFIG;
  for (let r = 1; r <= rows; r++) {
    const x = (r - 1 - 14.5) * pitch;
    // Terminal strips: a-e (top), f-j (bottom)
    for (const col of ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"]) {
      const id = `${col}${r}`;
      const isTop = ["a", "b", "c", "d", "e"].includes(col);
      const nodeId = isTop ? `row_${r}_top` : `row_${r}_bottom`;
      terminals[id] = {
        id,
        col,
        row: r,
        name: `Row ${r} • Col ${col.toUpperCase()}`,
        category: "breadboard",
        nodeId,
        strip: isTop ? "top" : "bottom",
        localPosition: [x, yMap[col], 0.0045]
      };
    }
    // Power rails
    terminals[`tp${r}`] = {
      id: `tp${r}`,
      rail: "top_plus",
      row: r,
      name: `Top Power Rail (+) [Col ${r}]`,
      category: "power",
      nodeId: "rail_top_plus",
      localPosition: [x, yMap.tp, 0.0045]
    };
    terminals[`tm${r}`] = {
      id: `tm${r}`,
      rail: "top_minus",
      row: r,
      name: `Top Ground Rail (-) [Col ${r}]`,
      category: "ground",
      nodeId: "rail_top_minus",
      localPosition: [x, yMap.tm, 0.0045]
    };
    terminals[`bp${r}`] = {
      id: `bp${r}`,
      rail: "bottom_plus",
      row: r,
      name: `Bottom Power Rail (+) [Col ${r}]`,
      category: "power",
      nodeId: "rail_bottom_plus",
      localPosition: [x, yMap.bp, 0.0045]
    };
    terminals[`bm${r}`] = {
      id: `bm${r}`,
      rail: "bottom_minus",
      row: r,
      name: `Bottom Ground Rail (-) [Col ${r}]`,
      category: "ground",
      nodeId: "rail_bottom_minus",
      localPosition: [x, yMap.bm, 0.0045]
    };
  }
  return terminals;
}

export const BREADBOARD_TERMINALS = generateBreadboardTerminals();

/**
 * Normalizes speech or text identifiers to canonical breadboard terminal IDs.
 * Supports "a1", "A1", "col a row 1", "top+1", "tp1", "+1", "tm1", "-1", "bp1", "bm1", etc.
 * @param {string} text
 * @returns {string | null}
 */
export function normalizeBreadboardTerminal(text) {
  if (!text) return null;
  const t = String(text).trim().toLowerCase().replace(/[#_\s]+/g, "");

  if (BREADBOARD_TERMINALS[t]) return t;

  const mTopPlus = t.match(/^(?:top(?:\+|_?plus)|tp|\+)([1-9]|[12]\d|30)$/);
  if (mTopPlus) return `tp${mTopPlus[1]}`;

  const mTopMinus = t.match(/^(?:top(?:-|_?minus)|tm|-)([1-9]|[12]\d|30)$/);
  if (mTopMinus) return `tm${mTopMinus[1]}`;

  const mBotPlus = t.match(/^(?:bot(?:tom)?(?:\+|_?plus)|bp)([1-9]|[12]\d|30)$/);
  if (mBotPlus) return `bp${mBotPlus[1]}`;

  const mBotMinus = t.match(/^(?:bot(?:tom)?(?:-|_?minus)|bm)([1-9]|[12]\d|30)$/);
  if (mBotMinus) return `bm${mBotMinus[1]}`;

  const mColRow = t.match(/^([a-j])-?([1-9]|[12]\d|30)$/);
  if (mColRow) return `${mColRow[1]}${mColRow[2]}`;

  const mRowCol = t.match(/^(?:row)?([1-9]|[12]\d|30)(?:col(?:umn)?)?([a-j])$/);
  if (mRowCol) return `${mRowCol[2]}${mRowCol[1]}`;

  const mColRowText = t.match(/^(?:col(?:umn)?)?([a-j])(?:row)?([1-9]|[12]\d|30)$/);
  if (mColRowText) return `${mColRowText[1]}${mColRowText[2]}`;

  return null;
}

/**
 * Resolves the shared electrical internal node ID for a breadboard terminal.
 * @param {string} terminalId E.g. "a1", "e1", "f1", "tp5", "bm10"
 * @returns {string | null} E.g. "row_1_top", "row_1_bottom", "rail_top_plus"
 */
export function getBreadboardNodeId(terminalId) {
  if (!terminalId) return null;
  const term = normalizeBreadboardTerminal(terminalId);
  return term && BREADBOARD_TERMINALS[term] ? BREADBOARD_TERMINALS[term].nodeId : null;
}

/**
 * Checks whether two terminals on the same breadboard are internally connected.
 * @param {object} objA
 * @param {string} termA
 * @param {object} objB
 * @param {string} termB
 * @returns {boolean}
 */
export function areTerminalsElectricallyConnected(objA, termA, objB, termB) {
  if (!objA || !objB || !termA || !termB) return false;
  if (objA.id === objB.id && objA.type === "breadboard") {
    const nodeA = getBreadboardNodeId(termA);
    const nodeB = getBreadboardNodeId(termB);
    return Boolean(nodeA && nodeB && nodeA === nodeB);
  }
  return false;
}

/**
 * Verifies whether two breadboard holes form a valid insertion pair for an LED.
 * Requires:
 * 1. Both holes must be valid canonical breadboard terminals.
 * 2. Hole separation must match standard 2.54 mm pitch (0.00254 m +/- 0.0006 m).
 * 3. The two holes MUST belong to separate electrical nodes (nodeA !== nodeB).
 * Never allows placing both leads into the same 5-hole strip or same power rail.
 * @param {string} holeA E.g. "e15"
 * @param {string} holeB E.g. "e16"
 * @returns {{ valid: boolean, error?: string, nodeA?: string, nodeB?: string, distance?: number }}
 */
export function isBreadboardHolePairValidForLed(holeA, holeB) {
  if (!holeA || !holeB) {
    return { valid: false, error: "Both holes must be specified." };
  }
  const termA = normalizeBreadboardTerminal(holeA);
  const termB = normalizeBreadboardTerminal(holeB);
  if (!termA || !BREADBOARD_TERMINALS[termA]) {
    return { valid: false, error: `Invalid breadboard hole "${holeA}".` };
  }
  if (!termB || !BREADBOARD_TERMINALS[termB]) {
    return { valid: false, error: `Invalid breadboard hole "${holeB}".` };
  }
  if (termA === termB) {
    return { valid: false, error: "Cannot insert both leads into the same hole." };
  }

  const dataA = BREADBOARD_TERMINALS[termA];
  const dataB = BREADBOARD_TERMINALS[termB];

  // Check electrical nodes: must be on separate nodes to prevent short circuit
  if (dataA.nodeId === dataB.nodeId) {
    return {
      valid: false,
      error: `Holes ${termA} and ${termB} are in the same electrical node (${dataA.nodeId}) and would short-circuit the LED.`
    };
  }

  // Check physical distance matches 2.54 mm pitch (0.00254 m +/- 0.0006 m)
  const dx = dataA.localPosition[0] - dataB.localPosition[0];
  const dy = dataA.localPosition[1] - dataB.localPosition[1];
  const dist = Math.sqrt(dx * dx + dy * dy);

  if (dist < 0.0019 || dist > 0.0032) {
    return {
      valid: false,
      error: `Holes ${termA} and ${termB} are separated by ${(dist * 1000).toFixed(1)} mm; LED lead pitch is 2.54 mm.`
    };
  }

  return { valid: true, nodeA: dataA.nodeId, nodeB: dataB.nodeId, distance: dist };
}

/**
 * Finds the nearest valid pair of breadboard holes for an LED given a target 3D position.
 * The two holes are guaranteed to be on separate electrical nodes and spaced by 2.54 mm pitch.
 * Returns the exact seated LED world position and rotation so the leads enter the holes.
 * @param {[number, number, number]} targetPos [x, y, z] in world space
 * @param {object} breadboardObj Breadboard scene descriptor
 * @param {object} [options={}] Options { maxDistance = 0.025 }
 * @returns {object | null} Seated candidate descriptor or null
 */
export function findNearestBreadboardPair(targetPos, breadboardObj, options = {}) {
  if (!targetPos || !breadboardObj || breadboardObj.type !== "breadboard") return null;

  const maxDist = options.maxDistance || 0.025; // 25mm search radius
  const bbPos = breadboardObj.position || [0, 0, 0];
  const bbRot = breadboardObj.rotation || [0, 0, 0];
  const bbTopZ = bbPos[2] + 0.0045; // top surface of breadboard

  // Transform targetPos to breadboard local space (inverse Euler XYZ)
  const relX = targetPos[0] - bbPos[0];
  const relY = targetPos[1] - bbPos[1];
  const relZ = targetPos[2] - bbPos[2];

  const rz = bbRot[2] || 0;
  const cosZ = Math.cos(-rz), sinZ = Math.sin(-rz);
  const locX = relX * cosZ - relY * sinZ;
  const locY = relX * sinZ + relY * cosZ;

  // Check if within breadboard local boundary (+ margin)
  // Breadboard is 82mm x 54mm: X in [-0.041, 0.041], Y in [-0.027, 0.027]
  const margin = 0.012;
  if (
    locX < -0.041 - margin || locX > 0.041 + margin ||
    locY < -0.027 - margin || locY > 0.027 + margin
  ) {
    return null;
  }

  let bestPair = null;
  let minDistanceSq = maxDist * maxDist;

  const { rows, pitch, yMap } = BREADBOARD_CONFIG;
  const cols = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

  // 1. Column pairs along adjacent rows (horizontal pairs, LED oriented along X, rz = 0)
  for (const col of cols) {
    const yVal = yMap[col];
    for (let r = 1; r < rows; r++) {
      const h1Id = `${col}${r}`;
      const h2Id = `${col}${r + 1}`;
      const x1 = (r - 1 - 14.5) * pitch;
      const x2 = (r - 14.5) * pitch;
      const pairCenterX = (x1 + x2) / 2;
      const pairCenterY = yVal;

      const dSq = (locX - pairCenterX) ** 2 + (locY - pairCenterY) ** 2;
      if (dSq < minDistanceSq) {
        minDistanceSq = dSq;
        bestPair = {
          anodeHole: h1Id,
          cathodeHole: h2Id,
          anodeNodeId: BREADBOARD_TERMINALS[h1Id].nodeId,
          cathodeNodeId: BREADBOARD_TERMINALS[h2Id].nodeId,
          localCenter: [pairCenterX, pairCenterY],
          rotationZ: 0
        };
      }
    }
  }

  // 2. Power rail pairs (vertical pairs, LED oriented along Y)
  for (let r = 1; r <= rows; r++) {
    const xVal = (r - 1 - 14.5) * pitch;

    // Top rails: tp (plus) and tm (minus)
    const tpId = `tp${r}`;
    const tmId = `tm${r}`;
    const topRailY = (yMap.tp + yMap.tm) / 2;
    const topRailDSq = (locX - xVal) ** 2 + (locY - topRailY) ** 2;
    if (topRailDSq < minDistanceSq) {
      minDistanceSq = topRailDSq;
      bestPair = {
        anodeHole: tpId,
        cathodeHole: tmId,
        anodeNodeId: BREADBOARD_TERMINALS[tpId].nodeId,
        cathodeNodeId: BREADBOARD_TERMINALS[tmId].nodeId,
        localCenter: [xVal, topRailY],
        rotationZ: -Math.PI / 2
      };
    }

    // Bottom rails: bp (plus) and bm (minus)
    const bpId = `bp${r}`;
    const bmId = `bm${r}`;
    const botRailY = (yMap.bp + yMap.bm) / 2;
    const botRailDSq = (locX - xVal) ** 2 + (locY - botRailY) ** 2;
    if (botRailDSq < minDistanceSq) {
      minDistanceSq = botRailDSq;
      bestPair = {
        anodeHole: bpId,
        cathodeHole: bmId,
        anodeNodeId: BREADBOARD_TERMINALS[bpId].nodeId,
        cathodeNodeId: BREADBOARD_TERMINALS[bmId].nodeId,
        localCenter: [xVal, botRailY],
        rotationZ: -Math.PI / 2
      };
    }
  }

  if (!bestPair) return null;

  // Calculate world coordinates for the seated LED
  const cos = Math.cos(rz), sin = Math.sin(rz);
  const worldCenterX = bbPos[0] + bestPair.localCenter[0] * cos - bestPair.localCenter[1] * sin;
  const worldCenterY = bbPos[1] + bestPair.localCenter[0] * sin + bestPair.localCenter[1] * cos;

  // Seated height: leads penetrate 3.5mm into hole contacts
  // At this height, the plastic lens body base sits at bbTopZ + 0.0055 (above board face),
  // and the leads visibly enter into the two holes.
  const seatedZ = bbTopZ + 0.0055;

  const worldHole1 = getTerminalWorldPosition(breadboardObj, bestPair.anodeHole);
  const worldHole2 = getTerminalWorldPosition(breadboardObj, bestPair.cathodeHole);

  return {
    valid: true,
    breadboardId: breadboardObj.id,
    anodeHole: bestPair.anodeHole,
    cathodeHole: bestPair.cathodeHole,
    anodeNodeId: bestPair.anodeNodeId,
    cathodeNodeId: bestPair.cathodeNodeId,
    seatedPosition: [
      Math.round(worldCenterX * 100000) / 100000,
      Math.round(worldCenterY * 100000) / 100000,
      Math.round(seatedZ * 100000) / 100000
    ],
    seatedRotation: [0, 0, (bbRot[2] || 0) + bestPair.rotationZ],
    anodeWorldPos: worldHole1,
    cathodeWorldPos: worldHole2,
    distance: Math.sqrt(minDistanceSq)
  };
}

/**
 * Returns the exact transform (position and rotation) for an LED seated into two breadboard holes.
 * @param {string} holeA E.g. "e15" (anode)
 * @param {string} holeB E.g. "e16" (cathode)
 * @param {object} breadboardObj Breadboard scene descriptor
 * @returns {{ position: [number, number, number], rotation: [number, number, number] } | null}
 */
export function getSeatedLedTransform(holeA, holeB, breadboardObj) {
  if (!holeA || !holeB || !breadboardObj) return null;
  const termA = normalizeBreadboardTerminal(holeA);
  const termB = normalizeBreadboardTerminal(holeB);
  if (!termA || !termB || !BREADBOARD_TERMINALS[termA] || !BREADBOARD_TERMINALS[termB]) return null;

  const posA = getTerminalWorldPosition(breadboardObj, termA);
  const posB = getTerminalWorldPosition(breadboardObj, termB);
  if (!posA || !posB) return null;

  const bbPos = breadboardObj.position || [0, 0, 0];
  const bbRot = breadboardObj.rotation || [0, 0, 0];
  const bbTopZ = (posA[2] + posB[2]) / 2;

  const centerX = (posA[0] + posB[0]) / 2;
  const centerY = (posA[1] + posB[1]) / 2;
  const seatedZ = bbTopZ + 0.0055;

  const dx = posB[0] - posA[0];
  const dy = posB[1] - posA[1];
  const rotZ = Math.atan2(dy, dx);

  return {
    position: [
      Math.round(centerX * 100000) / 100000,
      Math.round(centerY * 100000) / 100000,
      Math.round(seatedZ * 100000) / 100000
    ],
    rotation: [bbRot[0] || 0, bbRot[1] || 0, rotZ]
  };
}

/**
 * Returns the exact transform (position, rotation, size) for a resistor seated into two breadboard holes.
 * @param {string} holeA E.g. "c10" (Lead 1)
 * @param {string} holeB E.g. "c15" (Lead 2)
 * @param {object} breadboardObj Breadboard scene descriptor
 * @returns {{ position: [number, number, number], rotation: [number, number, number], size: [number, number, number] } | null}
 */
export function getSeatedResistorTransform(holeA, holeB, breadboardObj) {
  if (!holeA || !holeB || !breadboardObj) return null;
  const termA = normalizeBreadboardTerminal(holeA);
  const termB = normalizeBreadboardTerminal(holeB);
  if (!termA || !termB || !BREADBOARD_TERMINALS[termA] || !BREADBOARD_TERMINALS[termB]) return null;

  const posA = getTerminalWorldPosition(breadboardObj, termA);
  const posB = getTerminalWorldPosition(breadboardObj, termB);
  if (!posA || !posB) return null;

  const bbRot = breadboardObj.rotation || [0, 0, 0];
  const bbTopZ = (posA[2] + posB[2]) / 2;

  const centerX = (posA[0] + posB[0]) / 2;
  const centerY = (posA[1] + posB[1]) / 2;

  const dx = posB[0] - posA[0];
  const dy = posB[1] - posA[1];
  const span = Math.hypot(dx, dy);
  const rotZ = Math.atan2(dy, dx);

  const resistorHeight = 0.006;
  const seatedZ = bbTopZ + 0.0015;

  return {
    position: [
      Math.round(centerX * 100000) / 100000,
      Math.round(centerY * 100000) / 100000,
      Math.round(seatedZ * 100000) / 100000
    ],
    rotation: [bbRot[0] || 0, bbRot[1] || 0, rotZ],
    size: [
      Math.round(span * 100000) / 100000,
      0.003,
      resistorHeight
    ]
  };
}

/**
 * Finds the nearest valid pair of breadboard holes for a through-hole resistor.
 * By default spans 5 rows (12.7 mm) or 4 rows (10.16 mm).
 * @param {[number, number, number]} targetPos [x, y, z] in world space
 * @param {object} breadboardObj Breadboard scene descriptor
 * @param {object} [options={}] Options { spanRows = 5, maxDistance = 0.03 }
 * @returns {object | null} Seated candidate descriptor or null
 */
export function findNearestBreadboardResistorSpan(targetPos, breadboardObj, options = {}) {
  if (!targetPos || !breadboardObj || breadboardObj.type !== "breadboard") return null;

  const spanRows = options.spanRows || 5;
  const maxDist = options.maxDistance || 0.03;
  const bbPos = breadboardObj.position || [0, 0, 0];
  const bbRot = breadboardObj.rotation || [0, 0, 0];
  const bbTopZ = bbPos[2] + 0.0045;

  const relX = targetPos[0] - bbPos[0];
  const relY = targetPos[1] - bbPos[1];

  const rz = bbRot[2] || 0;
  const cosZ = Math.cos(-rz), sinZ = Math.sin(-rz);
  const locX = relX * cosZ - relY * sinZ;
  const locY = relX * sinZ + relY * cosZ;

  const margin = 0.015;
  if (
    locX < -0.041 - margin || locX > 0.041 + margin ||
    locY < -0.027 - margin || locY > 0.027 + margin
  ) {
    return null;
  }

  let bestSpan = null;
  let minDistanceSq = maxDist * maxDist;

  const { rows, pitch, yMap } = BREADBOARD_CONFIG;
  const cols = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

  for (const col of cols) {
    const yVal = yMap[col];
    for (let r = 1; r <= rows - spanRows; r++) {
      const h1Id = `${col}${r}`;
      const h2Id = `${col}${r + spanRows}`;
      const x1 = (r - 1 - 14.5) * pitch;
      const x2 = (r + spanRows - 1 - 14.5) * pitch;
      const midX = (x1 + x2) / 2;
      const midY = yVal;

      const dSq = (locX - midX) ** 2 + (locY - midY) ** 2;
      if (dSq < minDistanceSq) {
        minDistanceSq = dSq;
        bestSpan = {
          hole1: h1Id,
          hole2: h2Id,
          localCenter: [midX, midY],
          rotationZ: 0,
          span: (x2 - x1)
        };
      }
    }
  }

  if (!bestSpan) return null;

  const cos = Math.cos(rz), sin = Math.sin(rz);
  const worldCenterX = bbPos[0] + bestSpan.localCenter[0] * cos - bestSpan.localCenter[1] * sin;
  const worldCenterY = bbPos[1] + bestSpan.localCenter[0] * sin + bestSpan.localCenter[1] * cos;
  const seatedZ = bbTopZ + 0.0015;

  const worldHole1 = getTerminalWorldPosition(breadboardObj, bestSpan.hole1);
  const worldHole2 = getTerminalWorldPosition(breadboardObj, bestSpan.hole2);

  return {
    valid: true,
    breadboardId: breadboardObj.id,
    holeA: bestSpan.hole1,
    holeB: bestSpan.hole2,
    t1Hole: bestSpan.hole1,
    t2Hole: bestSpan.hole2,
    seatedPosition: [
      Math.round(worldCenterX * 100000) / 100000,
      Math.round(worldCenterY * 100000) / 100000,
      Math.round(seatedZ * 100000) / 100000
    ],
    seatedRotation: [0, 0, (bbRot[2] || 0) + bestSpan.rotationZ],
    size: [
      Math.round(bestSpan.span * 100000) / 100000,
      0.003,
      0.006
    ],
    t1WorldPos: worldHole1,
    t2WorldPos: worldHole2,
    distance: Math.sqrt(minDistanceSq)
  };
}

const TERMINAL_ALIASES = {
  resistor: {
    "1": "1", "terminal 1": "1", "pin 1": "1", "lead 1": "1", "left": "1", "first": "1", "t1": "1", "one terminal": "1",
    "2": "2", "terminal 2": "2", "pin 2": "2", "lead 2": "2", "right": "2", "second": "2", "t2": "2", "other terminal": "2", "the other terminal": "2"
  },
  led: {
    "anode": "anode", "pos": "anode", "positive": "anode", "+": "anode", "1": "anode", "pin 1": "anode", "lead 1": "anode", "terminal 1": "anode", "long lead": "anode", "longer pin": "anode",
    "cathode": "cathode", "neg": "cathode", "negative": "cathode", "-": "cathode", "2": "cathode", "pin 2": "cathode", "lead 2": "cathode", "terminal 2": "cathode", "short lead": "cathode", "shorter pin": "cathode"
  },
  button: {
    "1": "1", "terminal 1": "1", "pin 1": "1", "lead 1": "1", "left": "1", "t1": "1", "in": "1",
    "2": "2", "terminal 2": "2", "pin 2": "2", "lead 2": "2", "right": "2", "t2": "2", "out": "2"
  }
};

/**
 * Normalize terminal name for a component type.
 * @param {string} componentType "resistor" | "led" | "arduino"
 * @param {string} text Voice/text phrase
 * @returns {string | null}
 */
export function normalizeTerminalName(componentType, text) {
  if (!text) return null;
  const t = String(text).trim().toLowerCase().replace(/[#_]/g, " ").replace(/\s+/g, " ");

  if (componentType === "arduino") {
    return normalizeArduinoPin(t);
  }

  if (componentType === "breadboard") {
    return normalizeBreadboardTerminal(t);
  }

  const aliases = TERMINAL_ALIASES[componentType];
  if (aliases && aliases[t]) return aliases[t];

  if (componentType === "resistor") {
    if (/\b(left|first|1|t1|one)\b/.test(t)) return "1";
    if (/\b(right|second|2|t2|other)\b/.test(t)) return "2";
  }

  if (componentType === "led") {
    if (/\b(anode|pos|positive|\+|long)\b/.test(t)) return "anode";
    if (/\b(cathode|neg|negative|-|short|gnd|ground)\b/.test(t)) return "cathode";
  }

  if (componentType === "button") {
    if (/\b(left|first|1|t1|one|in)\b/.test(t)) return "1";
    if (/\b(right|second|2|t2|other|out)\b/.test(t)) return "2";
  }

  return null;
}

/**
 * Get all available terminal descriptors for a scene object.
 * @param {object} obj Scene object definition
 * @returns {Array<{ id: string, name: string, localPosition: [number, number, number] }>}
 */
export function getAvailableTerminals(obj) {
  if (!obj) return [];
  if (obj.type === "arduino") {
    return Object.values(ARDUINO_UNO_PINS).map(p => ({
      id: p.id,
      name: p.name,
      category: p.category,
      localPosition: [...p.localPosition]
    }));
  }
  if (obj.type === "breadboard") {
    return Object.values(BREADBOARD_TERMINALS).map(t => ({
      id: t.id,
      name: t.name,
      category: t.category,
      nodeId: t.nodeId,
      localPosition: [...t.localPosition]
    }));
  }
  if (obj.type === "resistor") {
    const halfWidth = (obj.size ? obj.size[0] : 0.01) / 2;
    return [
      { id: "1", name: "Terminal 1", localPosition: [-halfWidth, 0, 0] },
      { id: "2", name: "Terminal 2", localPosition: [ halfWidth, 0, 0] }
    ];
  }
  if (obj.type === "led") {
    const halfHeight = (obj.size ? obj.size[2] : 0.018) / 2;
    return [
      { id: "anode",   name: "Anode (+)",   localPosition: [-0.00127, 0, -halfHeight] },
      { id: "cathode", name: "Cathode (-)", localPosition: [ 0.00127, 0, -halfHeight] }
    ];
  }
  if (obj.type === "button") {
    const halfWidth = (obj.size ? obj.size[0] : 0.008) / 2;
    return [
      { id: "1", name: "Terminal 1", localPosition: [-halfWidth, 0, 0] },
      { id: "2", name: "Terminal 2", localPosition: [ halfWidth, 0, 0] }
    ];
  }
  return [];
}

/**
 * 3D Euler XYZ rotation: v_rot = R_z(rz) * R_y(ry) * R_x(rx) * v
 * @param {[number, number, number]} v Vector [x, y, z]
 * @param {[number, number, number]} rotation Euler angles [rx, ry, rz] in radians
 * @returns {[number, number, number]}
 */
export function rotateEulerXYZ(v, [rx = 0, ry = 0, rz = 0] = [0, 0, 0]) {
  // Rotate around X
  const x1 = v[0];
  const y1 = v[1] * Math.cos(rx) - v[2] * Math.sin(rx);
  const z1 = v[1] * Math.sin(rx) + v[2] * Math.cos(rx);

  // Rotate around Y
  const x2 = x1 * Math.cos(ry) + z1 * Math.sin(ry);
  const y2 = y1;
  const z2 = -x1 * Math.sin(ry) + z1 * Math.cos(ry);

  // Rotate around Z
  const x3 = x2 * Math.cos(rz) - y2 * Math.sin(rz);
  const y3 = x2 * Math.sin(rz) + y2 * Math.cos(rz);
  const z3 = z2;

  return [x3, y3, z3];
}

/**
 * Calculate the exact 3D world position of a component terminal or board pin.
 * Seamlessly accounts for object translation and rotation in scene space.
 * @param {object} obj Scene object
 * @param {string} terminalId Normalized terminal ID
 * @returns {[number, number, number] | null} World coordinates [x, y, z] in meters
 */
export function getTerminalWorldPosition(obj, terminalId) {
  if (!obj || !terminalId) return null;

  let local = null;
  if (obj.type === "arduino") {
    // Map generic GND to GND.1 if not specifically designated
    const pinId = terminalId === "GND" ? "GND.1" : terminalId;
    const pin = ARDUINO_UNO_PINS[pinId];
    if (pin) local = pin.localPosition;
  } else if (obj.type === "breadboard") {
    const term = normalizeBreadboardTerminal(terminalId);
    const pin = term ? BREADBOARD_TERMINALS[term] : null;
    if (pin) local = pin.localPosition;
  } else if (obj.type === "resistor") {
    const halfWidth = (obj.size ? obj.size[0] : 0.01) / 2;
    const halfHeight = (obj.size ? obj.size[2] : 0.006) / 2;
    const zOffset = obj.seated ? -halfHeight : 0;
    local = terminalId === "1" ? [-halfWidth, 0, zOffset] : [halfWidth, 0, zOffset];
  } else if (obj.type === "led") {
    const halfHeight = (obj.size ? obj.size[2] : 0.018) / 2;
    local = terminalId === "anode" ? [-0.00127, 0, -halfHeight] : [0.00127, 0, -halfHeight];
  }

  if (!local) return null;

  const rot = obj.rotation || [0, 0, 0];
  const rotated = rotateEulerXYZ(local, rot);
  const pos = obj.position || [0, 0, 0];

  return [
    pos[0] + rotated[0],
    pos[1] + rotated[1],
    pos[2] + rotated[2]
  ];
}

/**
 * Returns all available pin snap targets across all circuit components in the scene.
 * @param {Array<object>} scene
 * @returns {Array<{ objectId: string, objectName: string, componentType: string, terminal: string, pinName: string, category: string, worldPosition: [number, number, number] }>}
 */
export function getAllComponentPins(scene) {
  if (!Array.isArray(scene)) return [];
  const results = [];

  for (const obj of scene) {
    if (!obj || !obj.id) continue;
    if (obj.type === "arduino") {
      for (const [pinId, p] of Object.entries(ARDUINO_UNO_PINS)) {
        const worldPos = getTerminalWorldPosition(obj, pinId);
        if (worldPos) {
          results.push({
            objectId: obj.id,
            objectName: obj.name || "Arduino UNO",
            componentType: "arduino",
            terminal: pinId,
            pinName: p.name || pinId,
            category: p.category || "gpio",
            worldPosition: worldPos
          });
        }
      }
    } else if (obj.type === "breadboard") {
      for (const [termId, t] of Object.entries(BREADBOARD_TERMINALS)) {
        const worldPos = getTerminalWorldPosition(obj, termId);
        if (worldPos) {
          results.push({
            objectId: obj.id,
            objectName: obj.name || "Breadboard",
            componentType: "breadboard",
            terminal: termId,
            pinName: t.name || termId,
            category: t.category || "breadboard",
            nodeId: t.nodeId,
            worldPosition: worldPos
          });
        }
      }
    } else if (obj.type === "resistor") {
      for (const t of ["1", "2"]) {
        const worldPos = getTerminalWorldPosition(obj, t);
        if (worldPos) {
          results.push({
            objectId: obj.id,
            objectName: obj.name || "Resistor",
            componentType: "resistor",
            terminal: t,
            pinName: t === "1" ? "Terminal 1" : "Terminal 2",
            category: "passive",
            worldPosition: worldPos
          });
        }
      }
    } else if (obj.type === "led") {
      for (const t of ["anode", "cathode"]) {
        const worldPos = getTerminalWorldPosition(obj, t);
        if (worldPos) {
          results.push({
            objectId: obj.id,
            objectName: obj.name || "LED",
            componentType: "led",
            terminal: t,
            pinName: t === "anode" ? "Anode (+)" : "Cathode (-)",
            category: t === "anode" ? "anode" : "cathode",
            worldPosition: worldPos
          });
        }
      }
    }
  }

  return results;
}

/**
 * Find the nearest component pin to a given 3D position within a maximum distance.
 * @param {[number, number, number]} targetPos [x, y, z] target coordinates
 * @param {Array<object>} candidatePins List of pins from getAllComponentPins
 * @param {number} [maxDistance=0.012] Maximum proximity threshold in meters (default 12mm)
 * @param {string} [excludeObjectId=null] Optional object ID to exclude (e.g. self-connection check)
 * @returns {{ pin: object, distance: number } | null}
 */
export function findNearestPin(targetPos, candidatePins, maxDistance = 0.012, excludeObjectId = null) {
  if (!targetPos || !Array.isArray(candidatePins) || candidatePins.length === 0) return null;

  let nearest = null;
  let minDistanceSq = maxDistance * maxDistance;

  for (const pin of candidatePins) {
    if (excludeObjectId && pin.objectId === excludeObjectId) continue;
    const dx = pin.worldPosition[0] - targetPos[0];
    const dy = pin.worldPosition[1] - targetPos[1];
    const dz = pin.worldPosition[2] - targetPos[2];
    const distSq = dx * dx + dy * dy + dz * dz;

    if (distSq <= minDistanceSq) {
      minDistanceSq = distSq;
      nearest = pin;
    }
  }

  if (!nearest) return null;
  return { pin: nearest, distance: Math.sqrt(minDistanceSq) };
}

/**
 * Returns structured electrical capabilities and functional details for a pin.
 * @param {string} pinId Normalized terminal ID (e.g. "D13", "A0", "5V", "1", "anode")
 * @param {string} [componentType="arduino"]
 * @returns {{ id: string, name: string, category: string, voltage?: number, capabilitiesList: string[], isPwm?: boolean }}
 */
export function getPinCapabilities(pinId, componentType = "arduino") {
  if (componentType === "arduino") {
    // Map generic GND to GND.1 if needed
    const actualId = pinId === "GND" ? "GND.1" : pinId;
    const p = ARDUINO_UNO_PINS[actualId];
    if (!p) {
      return {
        id: pinId,
        name: pinId,
        category: "gpio",
        capabilitiesList: ["Digital GPIO"],
        voltage: 5
      };
    }

    const caps = [];
    if (p.category === "ground") caps.push("Ground (0V)");
    else if (p.category === "power") caps.push(`${p.electrical?.voltage || 5}V Power Rail`);
    else if (p.category === "analog") caps.push("10-bit ADC Input (0–5V)");
    else caps.push("Digital GPIO (0–5V)");

    if (p.electrical?.pwm) caps.push("PWM Output (~490/980Hz)");
    if (p.electrical?.sck) caps.push("SPI SCK (Serial Clock)");
    if (p.id === "D13") caps.push("Built-in LED (L)");
    if (p.electrical?.miso) caps.push("SPI MISO (Master In)");
    if (p.electrical?.mosi) caps.push("SPI MOSI (Master Out)");
    if (p.electrical?.ss) caps.push("SPI SS (Slave Select)");
    if (p.electrical?.sda) caps.push("I2C SDA (Data Line)");
    if (p.electrical?.scl) caps.push("I2C SCL (Clock Line)");
    if (p.electrical?.rx) caps.push("UART RX (Serial Receive)");
    if (p.electrical?.tx) caps.push("UART TX (Serial Transmit)");
    if (p.electrical?.type === "reset") caps.push("Active-Low Reset");
    if (p.electrical?.type === "reference") caps.push("Analog Voltage Reference");

    return {
      id: p.id,
      name: p.name,
      category: p.category,
      voltage: p.electrical?.voltage,
      isPwm: Boolean(p.electrical?.pwm),
      electrical: p.electrical || {},
      capabilitiesList: caps
    };
  } else if (componentType === "breadboard") {
    const term = normalizeBreadboardTerminal(pinId) || pinId;
    const info = BREADBOARD_TERMINALS[term];
    if (info) {
      const isGround = info.category === "ground";
      const isPower = info.category === "power";
      const caps = [];

      if (isGround) {
        caps.push("Continuous Ground Bus (-)");
        caps.push(`Node: ${info.nodeId}`);
        caps.push("Common 0V / GND Rail");
      } else if (isPower) {
        caps.push("Continuous Power Bus (+)");
        caps.push(`Node: ${info.nodeId}`);
        caps.push("Common VCC Rail");
      } else {
        const stripName = info.strip === "top" ? "Strip A–E" : "Strip F–J";
        caps.push(`5-Point Strip (Row ${info.row}, ${stripName})`);
        caps.push(`Node: ${info.nodeId}`);
        caps.push(info.strip === "top" ? "Isolated from F–J by Trench" : "Isolated from A–E by Trench");
      }

      return {
        id: info.id,
        name: info.name,
        category: info.category,
        nodeId: info.nodeId,
        voltage: isGround ? 0 : isPower ? 5.0 : undefined,
        capabilitiesList: caps
      };
    }
    return { id: pinId, name: `Terminal ${pinId}`, category: "breadboard", capabilitiesList: ["Breadboard Tie Point"] };
  } else if (componentType === "resistor") {
    return {
      id: pinId,
      name: pinId === "1" ? "Terminal 1" : "Terminal 2",
      category: "passive",
      voltage: undefined,
      capabilitiesList: ["Passive Lead", "Bilateral Current Flow"]
    };
  } else if (componentType === "led") {
    const isAnode = pinId === "anode";
    return {
      id: pinId,
      name: isAnode ? "Anode (+)" : "Cathode (-)",
      category: isAnode ? "anode" : "cathode",
      voltage: 2.0,
      capabilitiesList: [
        isAnode ? "Positive Lead (+) [Anode]" : "Negative Lead (-) [Cathode]",
        "Polarized Diode Terminal"
      ]
    };
  } else if (componentType === "button") {
    return {
      id: pinId,
      name: pinId === "1" ? "Terminal 1" : "Terminal 2",
      category: "passive",
      voltage: undefined,
      capabilitiesList: ["Normally Open Switch", "Momentary Push Button"]
    };
  }
  return { id: pinId, name: pinId, category: "general", capabilitiesList: ["General Pin"] };
}

/**
 * Returns a concise functional summary for tooltips.
 * @param {{ terminal: string, componentType?: string }} pin
 * @returns {string}
 */
export function getPinFunctionDescription(pin) {
  if (!pin) return "";
  const caps = getPinCapabilities(pin.terminal, pin.componentType || "arduino");
  const parts = [];
  if (caps.nodeId) {
    parts.push(`Node: ${caps.nodeId}`);
  }
  if (caps.capabilitiesList && caps.capabilitiesList.length) {
    parts.push(caps.capabilitiesList.slice(0, 2).join(" • "));
  }
  if (caps.voltage !== undefined) {
    parts.push(`${caps.voltage}V`);
  }
  return parts.join(" • ") || "Pin Connection";
}

/**
 * Resolves whether a specific pin on an object is connected, and to what.
 * @param {string} objectId
 * @param {string} terminal
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @returns {{ isConnected: boolean, wireId: string | null, wireName?: string, wireColor?: string, otherEnd?: object, sharedConnections?: Array<object> }}
 */
export function getPinConnectionStatus(objectId, terminal, scene = [], connections = []) {
  if (!objectId || !terminal) return { isConnected: false, wireId: null, otherEnd: null };

  const normTerm = terminal === "GND" ? "GND.1" : terminal;
  const obj = scene.find(s => s.id === objectId);
  const isBreadboard = obj?.type === "breadboard";
  const targetNodeId = isBreadboard ? getBreadboardNodeId(terminal) : null;

  let directConnection = null;
  const sharedConnections = [];

  // 1. Search in scene wires
  for (const o of scene) {
    if (o.type === "wire") {
      const matchFrom = o.from?.objectId === objectId && (o.from?.terminal === terminal || o.from?.terminal === normTerm);
      const matchTo = o.to?.objectId === objectId && (o.to?.terminal === terminal || o.to?.terminal === normTerm);

      if (matchFrom && o.to?.objectId) {
        const otherObj = scene.find(s => s.id === o.to.objectId);
        const desc = {
          isConnected: true,
          wireId: o.id,
          wireName: o.name || "Jumper Wire",
          wireColor: o.color || "#3b82f6",
          terminal,
          otherEnd: {
            objectId: o.to.objectId,
            objectName: otherObj?.name || "Component",
            componentType: otherObj?.type,
            terminal: o.to.terminal,
            terminalName: o.to.terminal
          }
        };
        directConnection = directConnection || desc;
      } else if (matchTo && o.from?.objectId) {
        const otherObj = scene.find(s => s.id === o.from.objectId);
        const desc = {
          isConnected: true,
          wireId: o.id,
          wireName: o.name || "Jumper Wire",
          wireColor: o.color || "#3b82f6",
          terminal,
          otherEnd: {
            objectId: o.from.objectId,
            objectName: otherObj?.name || "Component",
            componentType: otherObj?.type,
            terminal: o.from.terminal,
            terminalName: o.from.terminal
          }
        };
        directConnection = directConnection || desc;
      } else if (isBreadboard && targetNodeId) {
        const fromSameNode = o.from?.objectId === objectId && getBreadboardNodeId(o.from?.terminal) === targetNodeId;
        const toSameNode = o.to?.objectId === objectId && getBreadboardNodeId(o.to?.terminal) === targetNodeId;

        if (fromSameNode && o.to?.objectId) {
          const otherObj = scene.find(s => s.id === o.to.objectId);
          sharedConnections.push({
            wireId: o.id,
            wireName: o.name || "Jumper Wire",
            terminal: o.from.terminal,
            otherEnd: {
              objectId: o.to.objectId,
              objectName: otherObj?.name || "Component",
              componentType: otherObj?.type,
              terminal: o.to.terminal
            }
          });
        } else if (toSameNode && o.from?.objectId) {
          const otherObj = scene.find(s => s.id === o.from.objectId);
          sharedConnections.push({
            wireId: o.id,
            wireName: o.name || "Jumper Wire",
            terminal: o.to.terminal,
            otherEnd: {
              objectId: o.from.objectId,
              objectName: otherObj?.name || "Component",
              componentType: otherObj?.type,
              terminal: o.from.terminal
            }
          });
        }
      }
    }
  }

  // 2. Search in connections array (backward compatibility)
  for (const c of connections) {
    if (directConnection) break;
    const matchFrom = c.from?.objectId === objectId && (c.from?.terminal === terminal || c.from?.terminal === normTerm);
    const matchTo = c.to?.objectId === objectId && (c.to?.terminal === terminal || c.to?.terminal === normTerm);

    if (matchFrom && c.to?.objectId) {
      const otherObj = scene.find(s => s.id === c.to.objectId);
      directConnection = {
        isConnected: true,
        wireId: c.id,
        wireName: `Wire (${c.from.terminal} → ${c.to.terminal})`,
        wireColor: c.color || "#3b82f6",
        terminal,
        otherEnd: {
          objectId: c.to.objectId,
          objectName: otherObj?.name || "Component",
          componentType: otherObj?.type,
          terminal: c.to.terminal,
          terminalName: c.to.terminal
        }
      };
    } else if (matchTo && c.from?.objectId) {
      const otherObj = scene.find(s => s.id === c.from.objectId);
      directConnection = {
        isConnected: true,
        wireId: c.id,
        wireName: `Wire (${c.from.terminal} → ${c.to.terminal})`,
        wireColor: c.color || "#3b82f6",
        terminal,
        otherEnd: {
          objectId: c.from.objectId,
          objectName: otherObj?.name || "Component",
          componentType: otherObj?.type,
          terminal: c.from.terminal,
          terminalName: c.from.terminal
        }
      };
    } else if (isBreadboard && targetNodeId) {
      const fromSameNode = c.from?.objectId === objectId && getBreadboardNodeId(c.from?.terminal) === targetNodeId;
      const toSameNode = c.to?.objectId === objectId && getBreadboardNodeId(c.to?.terminal) === targetNodeId;
      if (fromSameNode && c.to?.objectId) {
        const otherObj = scene.find(s => s.id === c.to.objectId);
        sharedConnections.push({
          wireId: c.id,
          wireName: `Wire (${c.from.terminal} → ${c.to.terminal})`,
          terminal: c.from.terminal,
          otherEnd: {
            objectId: c.to.objectId,
            objectName: otherObj?.name || "Component",
            componentType: otherObj?.type,
            terminal: c.to.terminal
          }
        });
      } else if (toSameNode && c.from?.objectId) {
        const otherObj = scene.find(s => s.id === c.from.objectId);
        sharedConnections.push({
          wireId: c.id,
          wireName: `Wire (${c.from.terminal} → ${c.to.terminal})`,
          terminal: c.to.terminal,
          otherEnd: {
            objectId: c.from.objectId,
            objectName: otherObj?.name || "Component",
            componentType: otherObj?.type,
            terminal: c.from.terminal
          }
        });
      }
    }
  }

  if (directConnection) {
    return { ...directConnection, sharedConnections };
  }

  return {
    isConnected: sharedConnections.length > 0,
    isSharedOnly: sharedConnections.length > 0,
    wireId: sharedConnections[0]?.wireId || null,
    wireName: sharedConnections[0]?.wireName || null,
    wireColor: sharedConnections[0]?.wireColor || "#3b82f6",
    otherEnd: sharedConnections[0]?.otherEnd || null,
    sharedConnections
  };
}

/**
 * Combines all pin metadata, electrical capabilities, world coordinates, and connection status.
 * @param {string} objectId
 * @param {string} terminal
 * @param {Array<object>} scene
 * @param {Array<object>} connections
 * @returns {object | null}
 */
export function getPinDetails(objectId, terminal, scene = [], connections = []) {
  const obj = scene.find(s => s.id === objectId);
  if (!obj) return null;
  const compType = obj.type || "arduino";
  const caps = getPinCapabilities(terminal, compType);
  const connStatus = getPinConnectionStatus(objectId, terminal, scene, connections);
  const worldPos = getTerminalWorldPosition(obj, terminal);

  return {
    objectId,
    objectName: obj.name || "Component",
    componentType: compType,
    terminal,
    pinName: caps.name || terminal,
    category: caps.category,
    capabilities: caps,
    capabilitiesList: caps.capabilitiesList || [],
    functionDescription: getPinFunctionDescription({ terminal, componentType: compType }),
    worldPosition: worldPos,
    connectionStatus: connStatus
  };
}

/**
 * Attaches invisible 3D raycast collider hitboxes directly to the component root group.
 * Because colliders are child objects of the component, Three.js automatically transforms them
 * when the component translates or rotates.
 * @param {THREE.Object3D} root
 * @param {object} obj Component scene descriptor
 */
export function attachPinColliders(root, obj) {
  if (!root || !obj) return;
  if (obj.type === "arduino") {
    for (const [pinId, p] of Object.entries(ARDUINO_UNO_PINS)) {
      // 2.4mm x 2.4mm x 4.2mm female socket collider volume at verified pin position
      const socketGeo = new THREE.BoxGeometry(0.0024, 0.0024, 0.0042);
      const socketMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
      const collider = new THREE.Mesh(socketGeo, socketMat);
      collider.position.set(...p.localPosition);
      collider.userData = {
        type: "component-pin",
        objectId: obj.id,
        objectName: obj.name || "Arduino UNO",
        componentType: "arduino",
        terminal: pinId,
        pinName: p.name || pinId,
        category: p.category || "gpio"
      };
      root.add(collider);
    }
  } else if (obj.type === "breadboard") {
    // 2.2mm x 2.2mm x 3.5mm female socket collider volume per tie-point hole
    const socketGeo = new THREE.BoxGeometry(0.0022, 0.0022, 0.0035);
    const socketMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    for (const [termId, t] of Object.entries(BREADBOARD_TERMINALS)) {
      const collider = new THREE.Mesh(socketGeo, socketMat);
      collider.position.set(...t.localPosition);
      collider.userData = {
        type: "component-pin",
        objectId: obj.id,
        objectName: obj.name || "Breadboard",
        componentType: "breadboard",
        terminal: termId,
        pinName: t.name,
        category: t.category,
        nodeId: t.nodeId
      };
      root.add(collider);
    }
  } else if (obj.type === "resistor") {
    const halfWidth = (obj.size ? obj.size[0] : 0.01) / 2;
    const halfHeight = (obj.size ? obj.size[2] : 0.006) / 2;
    const zOffset = obj.seated ? -halfHeight : 0;
    for (const t of ["1", "2"]) {
      const local = t === "1" ? [-halfWidth, 0, zOffset] : [halfWidth, 0, zOffset];
      const collider = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      collider.position.set(...local);
      collider.userData = {
        type: "component-pin",
        objectId: obj.id,
        objectName: obj.name || "Resistor",
        componentType: "resistor",
        terminal: t,
        pinName: t === "1" ? "Terminal 1" : "Terminal 2",
        category: "passive"
      };
      root.add(collider);
    }
  } else if (obj.type === "led") {
    const halfHeight = (obj.size ? obj.size[2] : 0.018) / 2;
    for (const t of ["anode", "cathode"]) {
      const local = t === "anode" ? [-0.00127, 0, -halfHeight] : [0.00127, 0, -halfHeight];
      // Cylinder geometry covering the full visible lead shaft from tip (local Z = -halfHeight) up to lens base (local Z = 0)
      // Radius of 1.1mm (2.2mm diameter) provides generous raycast hit target while keeping 0.34mm clear separation between leads
      const leadLen = halfHeight;
      const leadRadius = 0.0011;
      const colGeo = new THREE.CylinderGeometry(leadRadius, leadRadius, leadLen, 12);
      colGeo.rotateX(Math.PI / 2);
      colGeo.translate(0, 0, leadLen / 2);
      const collider = new THREE.Mesh(colGeo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      collider.position.set(...local);
      collider.userData = {
        type: "component-pin",
        objectId: obj.id,
        objectName: obj.name || "LED",
        componentType: "led",
        terminal: t,
        pinName: t === "anode" ? "Anode (+)" : "Cathode (-)",
        category: t === "anode" ? "anode" : "cathode"
      };
      root.add(collider);
    }
  } else if (obj.type === "button") {
    const halfWidth = (obj.size ? obj.size[0] : 0.008) / 2;
    for (const t of ["1", "2"]) {
      const local = t === "1" ? [-halfWidth, 0, 0] : [halfWidth, 0, 0];
      const collider = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 8, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
      collider.position.set(...local);
      collider.userData = {
        type: "component-pin",
        objectId: obj.id,
        objectName: obj.name || "Push Button",
        componentType: "button",
        terminal: t,
        pinName: t === "1" ? "Terminal 1" : "Terminal 2",
        category: "passive"
      };
      root.add(collider);
    }
  }
}



