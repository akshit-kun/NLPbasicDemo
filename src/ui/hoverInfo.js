// Builds the floating info card for whatever is under the cursor.
import { CAD_CATALOG } from "../cad/catalog.js";
import { COLS, RAILS, PITCH, unoPinLocal, unoHeaderTopZ } from "../ecad/layout.js";
import { UNO_HEADERS, formatOhms } from "../ecad/parts.js";

const MM = 0.001;
const cm = (m) => `${Math.round(m * 1000) / 10} cm`;
const volts = (v) => (v == null ? "—" : `${v.toFixed(2)} V`);
const RAIL_NAMES = { farPlus: "+ rail (far side)", farMinus: "− rail (far side)", nearPlus: "+ rail (near side)", nearMinus: "− rail (near side)" };
const LEG_NAMES = { anode: "anode (+)", cathode: "cathode (−)", "1": "lead 1", "2": "lead 2", wiper: "wiper", "3": "lead 3", "+": "(+)", "-": "(−)", "1a": "leg", "1b": "leg", "2a": "leg", "2b": "leg" };

function describeNet(net, app, layout, sim) {
  const parts = new Map(app.ecad.parts.map((p) => [p.id, p]));
  const m = layout.netMembers(net);
  const lines = [];
  const legs = m.legs.map((l) => `${parts.get(l.partId)?.name || "?"} ${LEG_NAMES[l.leg] || l.leg}`);
  const pins = [...m.pins].map((p) => (p === "GND" ? "Arduino GND" : `Arduino ${p}`));
  const gnd = layout.pinNet("GND");
  if (net === gnd) lines.push(["Net", "Ground (0 V)"]);
  else if (net === layout.pinNet("5V")) lines.push(["Net", "5 V supply"]);
  const all = [...pins, ...legs];
  lines.push(["Connected", all.length ? all.join(", ") : "nothing — empty strip"]);
  const v = sim?.snap?.voltages?.[net];
  if (net !== gnd) lines.push(["Voltage", sim?.running || v ? volts(v ?? 0) : "run the simulation to measure"]);
  return { lines, empty: !all.length };
}

export function hoverInfo(hover, app, layout, sim) {
  if (!hover) return null;
  if (hover.dragging) {
    const obj = app.cad.objects.find((o) => o.id === hover.id);
    const target = hover.dropOn && app.cad.objects.find((o) => o.id === hover.dropOn);
    return { title: obj?.name || "", sub: target ? `Release to rest on ${target.name}` : "Release to place on the floor", lines: [], accent: true };
  }
  if (app.mode === "cad") {
    const o = app.cad.objects.find((x) => x.id === hover.id);
    if (!o) return null;
    const parent = o.support ? app.cad.objects.find((p) => p.id === o.support.id) : null;
    const kids = app.cad.objects.filter((k) => k.support?.id === o.id);
    const lines = [
      ["Size", `${Math.round(o.size[0] * 100)} × ${Math.round(o.size[1] * 100)} × ${Math.round(o.size[2] * 100)} cm`],
      ["Sits", parent ? `on ${parent.name} · ${cm(o.position[2])} · gap 0.0 cm` : o.position[2] > 0.001 ? `floating ${cm(o.position[2])} up` : "on the floor"],
    ];
    if (kids.length) lines.push(["Holding", kids.map((k) => k.name).join(", ")]);
    return { title: o.name, sub: `${CAD_CATALOG[o.type]?.label} · ${o.material}`, lines, hint: o.id === app.selection ? "drag to move · double-click to focus" : "click to select · double-click to focus" };
  }

  // ---- circuit
  const parts = new Map(app.ecad.parts.map((p) => [p.id, p]));
  const report = sim?.report?.();
  if (hover.wireId || hover.id === "wires") {
    const w = layout.wires.find((x) => x.id === hover.wireId);
    if (!w) return null;
    const end = (n) => (n.startsWith("pin:") ? `Arduino ${n.slice(4)}` : n.startsWith("rail:") ? RAIL_NAMES[n.slice(5)] : `row ${n.split(":")[1]} (${n.endsWith("T") ? "a–e" : "f–j"})`);
    const net = layout.netOf[w.nodes[0]] || layout.pinNet(w.nodes[0].replace("pin:", ""));
    return { title: `Jumper · ${w.label}`, sub: `${end(w.nodes[0])} → ${end(w.nodes[1])}`, lines: describeNet(net, app, layout, sim).lines, swatch: w.color };
  }
  const p = parts.get(hover.id);
  if (!p) return null;
  if (p.type === "breadboard") {
    const x = hover.point[0] / MM - layout.breadboard.position[0];
    const y = hover.point[1] / MM - layout.breadboard.position[1];
    const h = layout.holeAt(x, y);
    if (!h) return { title: "Breadboard", sub: `${layout.rows} rows · 2 power rails each side`, lines: [["Tip", "point at a hole to see what it connects to"]] };
    const rect = h.rail
      ? { x0: layout.rowX(1) - 1.3, x1: layout.rowX(layout.rows) + 1.3, y0: h.y - 1.1, y1: h.y + 1.1 }
      : COLS[h.col] > 0 ? { x0: h.x - 1.15, x1: h.x + 1.15, y0: COLS.e - 1.2, y1: COLS.a + 1.2 } : { x0: h.x - 1.15, x1: h.x + 1.15, y0: COLS.j - 1.2, y1: COLS.f + 1.2 };
    const net = describeNet(h.net, app, layout, sim);
    return {
      title: h.rail ? RAIL_NAMES[h.col] : `Hole ${h.row}${h.col}`,
      sub: h.rail ? "the whole rail is one conductor" : `strip ${h.row} ${COLS[h.col] > 0 ? "a–e" : "f–j"} · 5 holes joined`,
      lines: net.lines,
      strip: rect,
      hole: [h.x, h.y],
      dim: net.empty,
    };
  }
  if (p.type === "arduino") {
    const ax = layout.arduino.position;
    const lx = hover.point[0] / MM - ax[0];
    const ly = hover.point[1] / MM - ax[1];
    let best = null;
    for (const list of Object.values(UNO_HEADERS)) for (const h of list) {
      const l = unoPinLocal(h.pin);
      const d = Math.hypot(lx - l[0], ly - l[1]);
      if (d < 1.6 && (!best || d < best.d)) best = { pin: h.pin, d };
    }
    if (best && hover.point[2] / MM > unoHeaderTopZ() - 3) {
      const pin = best.pin.replace(/^GND\d$/, "GND");
      const live = report?.pins.find((x) => x.pin === pin);
      const block = app.ecad.blocks.find((b) => b.pin === pin);
      const owner = block ? parts.get(block.led || block.part || block.resistor) : null;
      const lines = [["Drives", owner ? owner.name : pin === "GND" ? "ground return" : pin === "5V" ? "5 V supply" : "nothing (free)"]];
      if (live) lines.push(["State", `${live.mode} · ${live.tone ? `♪ ${live.tone} Hz` : live.pwm != null ? `PWM ${Math.round((live.pwm / 255) * 100)}%` : live.level ? "HIGH" : "LOW"}`], ["Voltage", volts(live.volts)]);
      return { title: `Pin ${pin}`, sub: /^D(3|5|6|9|10|11)$/.test(pin) ? "digital · PWM capable (~)" : /^A/.test(pin) ? "analog input" : /^D/.test(pin) ? "digital I/O" : "power", lines };
    }
    const used = app.ecad.blocks.filter((b) => b.pin).map((b) => b.pin);
    return { title: "Arduino Uno", sub: "ATmega328P · 16 MHz · 5 V logic", lines: [["Pins in use", used.length ? used.join(", ") : "none yet"]], hint: "point at a header pin for details" };
  }
  const block = app.ecad.blocks.find((b) => b.led === p.id || b.resistor === p.id || b.part === p.id);
  const lines = [];
  if (p.type === "led") lines.push(["Colour", `${p.attrs.color}${p.attrs.reversed ? " · inserted backwards" : ""}`]);
  if (p.type === "resistor" || p.type === "potentiometer") lines.push(["Value", formatOhms(p.attrs.value)]);
  lines.push(["Pin", block?.pin || "not connected"]);
  const led = report?.leds.find((l) => l.id === p.id);
  if (led) lines.push(["Current", `${(led.current * 1000).toFixed(1)} mA${led.burnt ? " · burned out" : led.on ? " · lit" : " · off"}`], ["Across", volts(led.vd)]);
  if (p.type === "resistor" && block?.led) {
    const l = report?.leds.find((x) => x.id === block.led);
    if (l) lines.push(["Current", `${(l.current * 1000).toFixed(1)} mA (series with ${parts.get(block.led)?.name})`]);
  }
  return { title: p.name, sub: p.label, lines, hint: p.type === "button" ? "press and hold to push it" : "click to select" };
}
