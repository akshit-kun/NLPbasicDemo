// Physical layout + netlist for the electronics bench.
//
// The logical design (which LED goes to which pin through which resistor) is turned into a
// concrete breadboard build every time it changes: an Arduino Uno, a breadboard with real
// 2.54 mm pitch strips, parts with their legs in specific holes, and jumper wires. The netlist
// used by the simulator is then derived from that physical build — the same way electricity
// would flow on a real bench (breadboard strips connect holes a–e and f–j of each row).
//
// Units in this file: millimetres. The renderer converts to metres.

import { UNO_HEADERS } from "./parts.js";

export const PITCH = 2.54;
export const BB = { height: 8.5, width: 54.6, margin: 4.2 };
export const UNO = { w: 68.58, d: 53.34, pcb: 1.6, standoff: 2.2, headerH: 8.5 };
export const COLS = { a: 13.97, b: 11.43, c: 8.89, d: 6.35, e: 3.81, f: -3.81, g: -6.35, h: -8.89, i: -11.43, j: -13.97 };
export const RAILS = { farPlus: 18.42, farMinus: 20.96, nearPlus: -18.42, nearMinus: -20.96 };
const FAR = new Set(["a", "b", "c", "d", "e"]);

const SIGNAL_COLORS = ["#f97316", "#facc15", "#22c55e", "#3b82f6", "#a855f7", "#14b8a6", "#ec4899", "#e5e7eb", "#84cc16", "#06b6d4", "#f59e0b", "#8b5cf6"];

export function unoPinLocal(pin) {
  const p = pin === "GND" ? "GND" : pin;
  for (const [header, list] of Object.entries(UNO_HEADERS)) {
    const hit = list.find((h) => h.pin === p);
    if (hit) return [hit.x - UNO.w / 2, header === "digital" ? 50.8 - UNO.d / 2 : 2.54 - UNO.d / 2, header];
  }
  return null;
}

export function unoHeaderTopZ() { return UNO.standoff + UNO.pcb + UNO.headerH; }

// Rows each block occupies on the breadboard (including a spacer row).
const BLOCK_ROWS = { led: 3, resistor: 3, button: 4, pot: 4, buzzer: 5 };

export function rowsNeeded(blocks) {
  return blocks.reduce((n, b) => n + (BLOCK_ROWS[b.kind] || 3), 0) + 4;
}

/**
 * @param design { parts, blocks }
 * @returns layout { arduino, breadboard, parts, wires, holes, nets, elements, warnings }
 */
export function buildLayout(design) {
  const parts = new Map(design.parts.map((p) => [p.id, p]));
  const blocks = design.blocks.filter((b) => b.kind);
  const needed = rowsNeeded(blocks);
  const rows = needed <= 30 ? 30 : needed <= 46 ? 46 : 63;
  const bbLength = rows * PITCH + BB.margin * 2;
  const rowX = (r) => (r - (rows + 1) / 2) * PITCH;

  // Order blocks along the board by the x-position of their Arduino pin so wires don't cross.
  const pinX = (b) => { const l = b.pin ? unoPinLocal(b.pin === "5V" ? "5V" : b.pin) : null; return l ? l[0] + (l[2] === "digital" ? 0 : 200) : 999; };
  const ordered = [...blocks].sort((a, b) => pinX(a) - pinX(b) || a.order - b.order);

  const layout = {
    rows, bbLength,
    breadboard: { position: [0, 0, 0], length: bbLength, width: BB.width, height: BB.height, rows },
    arduino: { position: [0, 0, 0] },
    parts: {}, wires: [], holes: {}, warnings: [],
  };
  const top = BB.height;
  const hole = (row, col) => {
    const y = COLS[col] ?? RAILS[col];
    return [rowX(row), y, top];
  };

  // Union–find over electrical nodes.
  const parent = new Map();
  const find = (a) => { if (!parent.has(a)) parent.set(a, a); let r = a; while (parent.get(r) !== r) r = parent.get(r); parent.set(a, r); return r; };
  const union = (a, b) => parent.set(find(a), find(b));
  const holeNode = (row, col) => (col in RAILS ? `rail:${col}` : `strip:${row}:${FAR.has(col) ? "T" : "B"}`);
  const pinNode = (pin) => (pin === "GND" || pin === "GND2" || pin === "GND3" ? "pin:GND" : `pin:${pin}`);
  const elements = [];
  let colorIndex = 0;

  const usedRails = new Set();
  const addWire = (from, to, color, label, nodes) => {
    layout.wires.push({ id: `w${layout.wires.length + 1}`, from, to, color, label, nodes });
    union(nodes[0], nodes[1]);
  };
  const legs = (partId, list) => list.map(([name, row, col]) => ({ name, row, col, at: hole(row, col), node: holeNode(row, col) }));

  // ---- place blocks
  let row = 3;
  const pinWires = []; // filled after the Arduino position is known
  for (const b of ordered) {
    const R = row;
    if (b.kind === "led" || b.kind === "resistor") {
      const res = b.resistor && !b.noResistor ? parts.get(b.resistor) : null;
      const led = b.led ? parts.get(b.led) : null;
      if (res) {
        layout.parts[res.id] = { kind: "resistor", legs: legs(res.id, [["1", R, "f"], ["2", R, "e"]]), axis: "y", center: [rowX(R), 0, top] };
        elements.push({ type: "resistor", id: res.id, a: holeNode(R, "f"), b: holeNode(R, "e"), ohms: res.attrs.value });
      }
      if (led) {
        layout.parts[led.id] = { kind: "led", legs: legs(led.id, [["anode", R, "c"], ["cathode", R + 1, "c"]]), axis: "x", center: [(rowX(R) + rowX(R + 1)) / 2, COLS.c, top] };
        elements.push({ type: "led", id: led.id, a: holeNode(R, "c"), k: holeNode(R + 1, "c"), color: led.attrs.color, reversed: Boolean(led.attrs.reversed) });
        // cathode row -> far ground rail
        addWire(hole(R + 1, "a"), hole(R + 1, "farMinus"), "#1f2937", "GND", [holeNode(R + 1, "a"), "rail:farMinus"]);
        usedRails.add("farMinus");
      }
      if (b.pin) {
        // with a resistor the signal enters the near half; without one it goes straight to the LED row
        const col = res ? "i" : "d";
        pinWires.push({ pin: b.pin, row: R, col, block: b });
      }
      if (led && !res && b.pin) layout.warnings.push({ code: "NO_RESISTOR", part: led.id, text: `${led.name} has no current-limiting resistor` });
      row += BLOCK_ROWS[b.kind];
      continue;
    }
    if (b.kind === "button") {
      const sw = parts.get(b.part);
      layout.parts[sw.id] = { kind: "button", legs: legs(sw.id, [["1a", R, "e"], ["1b", R, "f"], ["2a", R + 2, "e"], ["2b", R + 2, "f"]]), center: [rowX(R + 1), 0, top] };
      // the two legs of each side are bonded inside the switch
      union(holeNode(R, "e"), holeNode(R, "f"));
      union(holeNode(R + 2, "e"), holeNode(R + 2, "f"));
      elements.push({ type: "button", id: sw.id, a: holeNode(R, "f"), b: holeNode(R + 2, "f") });
      addWire(hole(R + 2, "j"), hole(R + 2, "nearMinus"), "#1f2937", "GND", [holeNode(R + 2, "j"), "rail:nearMinus"]);
      usedRails.add("nearMinus");
      if (b.pin) pinWires.push({ pin: b.pin, row: R, col: "i", block: b });
      row += BLOCK_ROWS.button;
      continue;
    }
    if (b.kind === "pot") {
      const pot = parts.get(b.part);
      layout.parts[pot.id] = { kind: "pot", legs: legs(pot.id, [["1", R, "g"], ["wiper", R + 1, "g"], ["3", R + 2, "g"]]), center: [rowX(R + 1), COLS.g - 1, top] };
      elements.push({ type: "pot", id: pot.id, a: holeNode(R, "g"), w: holeNode(R + 1, "g"), b: holeNode(R + 2, "g"), ohms: pot.attrs.value || 10000 });
      addWire(hole(R, "j"), hole(R, "nearPlus"), "#dc2626", "5V", [holeNode(R, "j"), "rail:nearPlus"]);
      addWire(hole(R + 2, "j"), hole(R + 2, "nearMinus"), "#1f2937", "GND", [holeNode(R + 2, "j"), "rail:nearMinus"]);
      usedRails.add("nearPlus"); usedRails.add("nearMinus");
      if (b.pin) pinWires.push({ pin: b.pin, row: R + 1, col: "i", block: b });
      row += BLOCK_ROWS.pot;
      continue;
    }
    if (b.kind === "buzzer") {
      const bz = parts.get(b.part);
      layout.parts[bz.id] = { kind: "buzzer", legs: legs(bz.id, [["+", R, "c"], ["-", R + 3, "c"]]), center: [(rowX(R) + rowX(R + 3)) / 2, COLS.c, top] };
      elements.push({ type: "buzzer", id: bz.id, a: holeNode(R, "c"), b: holeNode(R + 3, "c") });
      addWire(hole(R + 3, "a"), hole(R + 3, "farMinus"), "#1f2937", "GND", [holeNode(R + 3, "a"), "rail:farMinus"]);
      usedRails.add("farMinus");
      if (b.pin) pinWires.push({ pin: b.pin, row: R, col: "d", block: b });
      row += BLOCK_ROWS.buzzer;
      continue;
    }
  }

  // ---- Arduino position: centred under the channels it drives
  const ardY = -(BB.width / 2 + 16 + UNO.d / 2);
  const digitalTargets = pinWires.filter((w) => unoPinLocal(w.pin)?.[2] === "digital");
  let ardX = 0;
  if (digitalTargets.length) {
    const meanHole = digitalTargets.reduce((s, w) => s + rowX(w.row), 0) / digitalTargets.length;
    const meanPin = digitalTargets.reduce((s, w) => s + unoPinLocal(w.pin)[0], 0) / digitalTargets.length;
    ardX = meanHole - meanPin;
  }
  ardX = Math.max(-bbLength / 2 + UNO.w / 2 - 6, Math.min(bbLength / 2 - UNO.w / 2 + 6, ardX));
  layout.arduino.position = [ardX, ardY, 0];
  const pinWorld = (pin) => {
    const l = unoPinLocal(pin);
    return [ardX + l[0], ardY + l[1], unoHeaderTopZ()];
  };

  // ---- signal wires from the Arduino
  for (const w of pinWires) {
    const color = w.pin === "5V" ? "#dc2626" : SIGNAL_COLORS[colorIndex++ % SIGNAL_COLORS.length];
    addWire(pinWorld(w.pin), hole(w.row, w.col), color, w.pin, [pinNode(w.pin), holeNode(w.row, w.col)]);
    w.block.wireColor = color;
  }

  // ---- power: ground rails (and 5V rail) back to the Arduino
  if (usedRails.has("nearMinus") || usedRails.has("farMinus")) {
    addWire(pinWorld("GND"), hole(1, "nearMinus"), "#1f2937", "GND", ["pin:GND", "rail:nearMinus"]);
    if (usedRails.has("farMinus")) addWire(hole(rows, "nearMinus"), hole(rows, "farMinus"), "#1f2937", "GND bridge", ["rail:nearMinus", "rail:farMinus"]);
  }
  if (usedRails.has("nearPlus")) addWire(pinWorld("5V"), hole(2, "nearPlus"), "#dc2626", "5V", ["pin:5V", "rail:nearPlus"]);

  // ---- canonical nets
  const nets = new Map();
  const allNodes = new Set([...parent.keys()]);
  for (const e of elements) for (const k of ["a", "b", "k", "w"]) if (e[k]) allNodes.add(e[k]);
  for (const n of allNodes) {
    const r = find(n);
    if (!nets.has(r)) nets.set(r, []);
    nets.get(r).push(n);
  }
  const netOf = (node) => find(node);
  layout.elements = elements.map((e) => ({ ...e, a: e.a && netOf(e.a), b: e.b && netOf(e.b), k: e.k && netOf(e.k), w: e.w && netOf(e.w) }));
  layout.netOf = Object.fromEntries([...allNodes].map((n) => [n, netOf(n)]));
  layout.pinNet = (pin) => netOf(pinNode(pin));
  layout.nets = [...nets.entries()].map(([id, members]) => ({ id, members }));
  layout.pinWorld = pinWorld;
  layout.blockOrder = ordered.map((b) => b.id);

  // ---- hover support: which hole is under a point, and what shares its net
  const members = new Map(); // net -> { legs, pins, wires }
  const bucket = (net) => { if (!members.has(net)) members.set(net, { legs: [], pins: new Set(), wires: [] }); return members.get(net); };
  for (const [pid, p] of Object.entries(layout.parts)) for (const l of p.legs) bucket(netOf(l.node)).legs.push({ partId: pid, leg: l.name, row: l.row, col: l.col });
  for (const w of layout.wires) for (const n of w.nodes) {
    const b = bucket(netOf(n));
    if (n.startsWith("pin:")) b.pins.add(n.slice(4));
    if (!b.wires.includes(w)) b.wires.push(w);
  }
  layout.netMembers = (net) => members.get(net) || { legs: [], pins: new Set(), wires: [] };
  layout.rowX = rowX;
  // x/y in breadboard millimetres (breadboard centred at the origin)
  layout.holeAt = (x, y) => {
    const row = Math.round(x / PITCH + (rows + 1) / 2);
    if (row < 1 || row > rows) return null;
    let best = null;
    for (const [col, cy] of [...Object.entries(COLS), ...Object.entries(RAILS)]) {
      const d = Math.abs(y - cy);
      if (d < 1.3 && (!best || d < best.d)) best = { col, d };
    }
    if (!best) return null;
    if (best.col in RAILS && row % 6 === 0) return null;
    const node = holeNode(row, best.col);
    return { row, col: best.col, node, net: netOf(node), rail: best.col in RAILS, x: rowX(row), y: COLS[best.col] ?? RAILS[best.col] };
  };
  return layout;
}
