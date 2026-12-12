// Higher-level spatial reasoning for the room: where the walls are, how to lay groups out,
// what "cozy" or "somewhere to sit" means in terms of concrete objects.
import { CAD_CATALOG } from "./catalog.js";
import { halfExtents, facingYaw, transformWithChildren, descendantsOf, findSpotOnFloor, worldSurfaces, footprint, distanceBetween } from "./spatial.js";

// The room is a 6 m × 5 m floor area centred on the origin (drawn as an outline in the viewport).
export const ROOM = { minX: -3, maxX: 3, minY: -2.5, maxY: 2.5 };

const has = (state, type) => state.objects.find((o) => o.type === type);
const lc = (o) => o.name;
const SEATS = ["chair", "office_chair", "stool", "sofa", "armchair"];

// ---------------------------------------------------------------------------------------
// Spots in the room

export function spotPlacement(state, obj, spot) {
  const [hx, hy] = halfExtents(obj, 0);
  const center = [0, 0];
  const pad = 0.02;
  let pos;
  let yaw = obj.rotation || 0;
  const faceIn = (p) => facingYaw(p, center);
  if (spot === "center") {
    pos = [0, 0];
  } else if (spot.startsWith("wall")) {
    const side = spot.split("-")[1] || "back";
    if (side === "back") { yaw = 0; const [, ry] = halfExtents(obj, yaw); pos = [obj.position[0] || 0, ROOM.maxY - ry - pad]; }
    if (side === "left") { yaw = -Math.PI / 2; const [rx] = halfExtents(obj, yaw); pos = [ROOM.minX + rx + pad, obj.position[1] || 0]; }
    if (side === "right") { yaw = Math.PI / 2; const [rx] = halfExtents(obj, yaw); pos = [ROOM.maxX - rx - pad, obj.position[1] || 0]; }
    // seats and storage stand with their back to the wall; flat things just touch it
    if (!(SEATS.includes(obj.type) || ["bed", "bookshelf", "cabinet", "wardrobe", "tv_stand", "desk", "sofa", "nightstand"].includes(obj.type))) yaw = obj.rotation || 0;
  } else {
    // a corner: the named one, else the first free one
    const corners = { "back-left": [-1, 1], "back-right": [1, 1], "front-left": [-1, -1], "front-right": [1, -1] };
    const wanted = spot.replace("corner-", "");
    const order = corners[wanted] ? [wanted] : ["back-left", "back-right", "front-left", "front-right"];
    for (const name of order) {
      const [sx, sy] = corners[name];
      const r = Math.max(hx, hy);
      const p = [sx > 0 ? ROOM.maxX - r - pad : ROOM.minX + r + pad, sy > 0 ? ROOM.maxY - r - pad : ROOM.minY + r + pad];
      const blocked = state.objects.some((o) => o.id !== obj.id && !o.support && !CAD_CATALOG[o.type]?.flat && Math.hypot(o.position[0] - p[0], o.position[1] - p[1]) < r + Math.max(...halfExtents(o)));
      if (!blocked || order.length === 1) { pos = p; break; }
    }
    pos = pos || [ROOM.minX + hx + pad, ROOM.maxY - hy - pad];
    if (SEATS.includes(obj.type) || obj.type === "floor_lamp") yaw = faceIn(pos);
  }
  const p = findSpotOnFloor(state.objects, { ...obj, rotation: yaw }, pos, yaw, 0.02);
  return { position: [p[0], p[1], 0], rotation: yaw };
}

// ---------------------------------------------------------------------------------------
// Arrangements of a group

export function arrange(state, objs, kind) {
  const n = objs.length;
  if (!n) return [];
  const cx = objs.reduce((s, o) => s + o.position[0], 0) / n;
  const cy = objs.reduce((s, o) => s + o.position[1], 0) / n;
  const width = Math.max(...objs.map((o) => Math.max(o.size[0], o.size[1])));
  const small = Math.max(...objs.map((o) => o.size[2])) < 0.5;
  const gap = small ? 0.03 : 0.15;
  const shared = objs.every((o) => o.support && objs[0].support && o.support.id === objs[0].support.id);
  const z = shared ? objs[0].position[2] : 0;
  const out = [];
  if (kind === "stack") {
    const base = objs[0];
    let zTop = base.position[2] + base.size[2];
    out.push({ obj: base, position: base.position, rotation: base.rotation, support: base.support });
    for (let i = 1; i < n; i++) {
      out.push({ obj: objs[i], position: [base.position[0], base.position[1], zTop], rotation: base.rotation, support: { id: objs[i - 1].id, surface: 0 }, stackOn: objs[i - 1] });
      zTop += objs[i].size[2];
    }
    return out;
  }
  if (kind === "row") {
    const step = width + gap;
    objs.forEach((o, i) => out.push({ obj: o, position: [cx + (i - (n - 1) / 2) * step, cy, z], rotation: o.rotation || 0 }));
  } else if (kind === "grid") {
    const cols = Math.ceil(Math.sqrt(n));
    const step = width + gap;
    const rows = Math.ceil(n / cols);
    objs.forEach((o, i) => out.push({ obj: o, position: [cx + ((i % cols) - (cols - 1) / 2) * step, cy - (Math.floor(i / cols) - (rows - 1) / 2) * step, z], rotation: o.rotation || 0 }));
  } else if (kind === "circle") {
    const radius = Math.max(width * 0.9, (n * (width + gap)) / (2 * Math.PI));
    objs.forEach((o, i) => {
      const a = (i / n) * Math.PI * 2 - Math.PI / 2;
      const p = [cx + Math.cos(a) * radius, cy + Math.sin(a) * radius, z];
      out.push({ obj: o, position: p, rotation: SEATS.includes(o.type) ? facingYaw(p, [cx, cy]) : o.rotation || 0 });
    });
  } else if (kind === "spread" || kind === "gather") {
    const k = kind === "spread" ? 1.6 : 0.6;
    objs.forEach((o) => {
      let dx = (o.position[0] - cx) * k, dy = (o.position[1] - cy) * k;
      if (kind === "spread" && Math.hypot(dx, dy) < 1e-3) dx = 0.01;
      out.push({ obj: o, position: [cx + dx, cy + dy, o.position[2]], rotation: o.rotation || 0 });
    });
    if (kind === "gather") {
      // never closer than touching
      for (let pass = 0; pass < 20; pass++) {
        let moved = false;
        for (let i = 0; i < out.length; i++) for (let j = i + 1; j < out.length; j++) {
          const a = out[i], b = out[j];
          const min = (Math.max(...halfExtents(a.obj)) + Math.max(...halfExtents(b.obj))) * 0.95;
          const d = Math.hypot(a.position[0] - b.position[0], a.position[1] - b.position[1]);
          if (d < min) {
            const ux = d ? (b.position[0] - a.position[0]) / d : 1, uy = d ? (b.position[1] - a.position[1]) / d : 0;
            const push = (min - d) / 2;
            a.position = [a.position[0] - ux * push, a.position[1] - uy * push, a.position[2]];
            b.position = [b.position[0] + ux * push, b.position[1] + uy * push, b.position[2]];
            moved = true;
          }
        }
        if (!moved) break;
      }
    }
  }
  return out;
}

export function applyArrangement(state, placed) {
  for (const p of placed) {
    if (p.stackOn) { p.obj.support = null; transformWithChildren(state.objects, p.obj, p.position, p.rotation); p.obj.support = p.support; continue; }
    const keepSupport = p.obj.support;
    transformWithChildren(state.objects, p.obj, p.position, p.rotation);
    p.obj.support = keepSupport;
  }
}

// ---------------------------------------------------------------------------------------
// Needs and scenes → plain commands the engine already understands

const SURFACE_PRIORITY = ["coffee_table", "nightstand", "desk", "table", "tv_stand", "cabinet", "bookshelf"];
function bestSurface(state) {
  for (const t of SURFACE_PRIORITY) { const o = has(state, t); if (o) return o; }
  return null;
}

export function planNeed(state, need, ctx = {}) {
  const sofa = has(state, "sofa") || has(state, "armchair");
  const surface = bestSurface(state);
  switch (need) {
    case "seat": {
      const desk = has(state, "desk");
      if (desk && !has(state, "office_chair")) return { why: "a desk needs a chair", commands: [`add an office chair in front of ${lc(desk)} facing it`] };
      const table = has(state, "table") || has(state, "coffee_table");
      if (table && state.objects.some((o) => o.type === "chair")) return { why: "more seats at the table", commands: ["add another chair"] };
      if (table && table.type === "table") return { why: "chairs go around a table", commands: [`add 2 chairs around ${lc(table)}`] };
      if (sofa) return { why: "an armchair to go with the sofa", commands: [`add an armchair facing ${lc(sofa)}`] };
      return { why: "a sofa seats the most people", commands: ["add a sofa"] };
    }
    case "read":
      return { why: surface ? `a book on ${surface.name}` : "a book", commands: [surface ? `put a book on ${lc(surface)}` : sofa ? `put a book on ${lc(sofa)}` : "add a book"] };
    case "drink":
      return { why: "a mug of coffee", commands: [surface ? `put a mug on ${lc(surface)}` : "add a mug"] };
    case "light": {
      const desk = has(state, "desk");
      if (desk && !state.objects.some((o) => o.type === "desk_lamp" && o.support?.id === desk.id)) return { why: "a lamp for the desk", commands: [`put a lamp on the left side of ${lc(desk)}`] };
      const anchor = sofa || has(state, "bed") || has(state, "armchair");
      return { why: "a floor lamp", commands: [anchor ? `add a floor lamp next to ${lc(anchor)}` : "add a floor lamp in the corner"] };
    }
    case "storage":
      return { why: "storage against the wall", commands: [has(state, "bookshelf") ? "add a cabinet against the wall" : "add a bookshelf against the wall"] };
    case "sleep":
      return { why: "a bed", commands: ["add a bed against the wall"] };
    case "work":
      return { scene: "office" };
    case "green":
      return { why: "a plant", commands: [sofa ? `add a plant next to ${lc(sofa)}` : "add a plant in the corner"] };
    case "decor":
      return { why: "some decoration", commands: surface ? [`put a vase on ${lc(surface)}`, `put a photo frame on ${lc(surface)}`] : ["add a plant in the corner", "add a vase"] };
    case "watch": {
      const stand = has(state, "tv_stand");
      const cmds = stand ? [`put a tv on ${lc(stand)}`] : [sofa ? `add a tv stand facing ${lc(sofa)}` : "add a tv stand against the wall", "put a tv on the tv stand"];
      return { why: "a TV", commands: cmds };
    }
    case "eat":
      return { scene: "dining" };
    default:
      return null;
  }
}

export function planScene(state, scene, opts = {}) {
  const c = [];
  const sofa = has(state, "sofa");
  switch (scene) {
    case "cozy": {
      const seat = sofa || has(state, "armchair");
      if (!seat) c.push("add a sofa");
      const S = seat ? lc(seat) : "the sofa";
      if (!has(state, "coffee_table")) c.push(`add a coffee table in front of ${S}`);
      if (!has(state, "rug")) c.push("put a rug under the coffee table");
      if (!has(state, "floor_lamp")) c.push(`add a floor lamp to the right of ${S}`);
      if (!has(state, "plant")) c.push(`add a plant to the left of ${S}`);
      if (!has(state, "armchair") && seat?.type !== "armchair") c.push("add an armchair facing the coffee table");
      if (!has(state, "candle")) c.push("put a candle on the coffee table");
      if (!has(state, "book")) c.push("put a book on the coffee table");
      return { title: "Making it cozy", commands: c };
    }
    case "office": {
      const desk = has(state, "desk");
      if (!desk) c.push("add a desk against the back wall");
      const D = desk ? lc(desk) : "the desk";
      if (!has(state, "office_chair")) c.push(`add an office chair in front of ${D} facing it`);
      if (!has(state, "monitor")) c.push(`put a monitor on ${D}`);
      if (!has(state, "keyboard")) c.push("put a keyboard 3 cm in front of the monitor");
      if (!has(state, "mouse")) c.push("put a mouse to the right of the keyboard");
      if (!has(state, "desk_lamp")) c.push(`put a lamp on the left side of ${D}`);
      if (!has(state, "mug")) c.push(`put a mug on the right side of ${D}`);
      if (!has(state, "bookshelf")) c.push(`add a bookshelf to the right of ${D}`);
      if (!has(state, "plant")) c.push(`add a plant to the left of ${D}`);
      return { title: "Setting up a home office", commands: c };
    }
    case "reading": {
      c.push("add an armchair in the corner");
      c.push("add a floor lamp next to the armchair");
      c.push("add a nightstand next to the armchair");
      c.push("put a book on the nightstand");
      c.push("put a mug on the nightstand");
      if (!has(state, "bookshelf")) c.push("add a bookshelf against the wall");
      if (!has(state, "rug")) c.push("put a rug under the armchair");
      return { title: "Making a reading corner", commands: c };
    }
    case "bedroom": {
      if (!has(state, "bed")) c.push("add a bed against the back wall");
      c.push("add a nightstand to the left of the bed");
      c.push("add a nightstand to the right of the bed");
      c.push("put a lamp on the first nightstand");
      c.push("put a lamp on the second nightstand");
      if (!has(state, "rug")) c.push("put a rug under the bed");
      if (!has(state, "wardrobe")) c.push("add a wardrobe against the right wall");
      return { title: "Setting up a bedroom", commands: c };
    }
    case "living": {
      if (!sofa) c.push("add a sofa");
      c.push("add a coffee table in front of the sofa");
      c.push("add a tv stand facing the sofa");
      c.push("put a tv on the tv stand");
      if (!has(state, "rug")) c.push("put a rug under the coffee table");
      if (!has(state, "floor_lamp")) c.push("add a floor lamp to the right of the sofa");
      if (!has(state, "plant")) c.push("add a plant to the left of the sofa");
      return { title: "Setting up a living room", commands: c };
    }
    case "dining": {
      const n = Math.max(1, Math.min(12, Math.round(opts.count || 4)));
      const width = n <= 4 ? 1.2 : n <= 6 ? 1.8 : n <= 8 ? 2.2 : 2.8;
      const table = has(state, "table");
      if (!table) c.push(`add a table ${width} m wide`);
      c.push(`add ${n} chairs around the table`);
      c.push("put a bowl in the middle of the table");
      if (n <= 8) c.push(`put ${n} plates on the table`);
      return { title: `Setting up dining for ${n}`, commands: c };
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------
// Yes/no questions about the room

export function answerYesNo(state, obj, rel, landmark) {
  const objs = state.objects;
  if (!rel) return { yes: true, text: `${obj.name} is here.` };
  const L = landmark;
  const type = rel.type;
  const chainHas = (o, id) => { let cur = o; for (let i = 0; i < 20 && cur?.support; i++) { if (cur.support.id === id) return true; cur = objs.find((x) => x.id === cur.support.id); } return false; };
  if (type === "on" || type === "in" || type.endsWith("_on")) {
    const yes = chainHas(obj, L.id);
    const parent = obj.support ? objs.find((o) => o.id === obj.support.id) : null;
    return { yes, text: yes ? `Yes — ${obj.name} is resting on ${parent?.name || L.name}${parent && parent.id !== L.id ? `, which is on ${L.name}` : ""}.` : `No — ${obj.name} is ${parent ? `on ${parent.name}` : "on the floor"}.` };
  }
  if (type === "under") {
    const f = footprint(L);
    const yes = obj.position[0] > f.minX && obj.position[0] < f.maxX && obj.position[1] > f.minY && obj.position[1] < f.maxY && obj.position[2] + obj.size[2] <= L.position[2] + L.size[2];
    return { yes, text: yes ? `Yes — ${obj.name} is under ${L.name}.` : `No — ${obj.name} isn't under ${L.name}.` };
  }
  const d = distanceBetween(obj, L).edge;
  const dx = obj.position[0] - L.position[0], dy = obj.position[1] - L.position[1];
  const checks = { next: d < 0.4, near: d < 1, left: dx < 0 && Math.abs(dx) > Math.abs(dy) * 0.5, right: dx > 0 && Math.abs(dx) > Math.abs(dy) * 0.5, front: dy < 0, behind: dy > 0, facing: Math.abs(Math.atan2(Math.sin(facingYaw(obj.position, L.position) - (obj.rotation || 0)), Math.cos(facingYaw(obj.position, L.position) - (obj.rotation || 0)))) < 0.4 };
  const yes = checks[type] ?? d < 0.5;
  return { yes, text: `${yes ? "Yes" : "No"} — ${obj.name} is ${Math.round(d * 100)} cm from ${L.name}${type === "facing" ? (yes ? " and faces it" : " but doesn't face it") : ""}.` };
}

export function familyOf(state, id) {
  return new Set([id, ...descendantsOf(state.objects, id).map((d) => d.id)]);
}

export { worldSurfaces };
