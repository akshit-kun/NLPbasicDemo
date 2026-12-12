// Procedural 3D models for the CAD room. Each builder receives the object's exact size
// [w, d, h] (metres) and returns a Group whose origin is the centre of the bottom face, front
// facing -Y. Models are built at size (not scaled) so legs and boards keep real thicknesses.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { woodTexture, fabricTexture, screenTexture, keyboardTexture, clockTexture, pictureTexture, rugTexture } from "./textures.js";

const matCache = new Map();
export function material(kind, color) {
  const key = `${kind}|${color}`;
  if (matCache.has(key)) return matCache.get(key);
  const c = new THREE.Color(color);
  let m;
  switch (kind) {
    case "wood": m = new THREE.MeshStandardMaterial({ color: c, map: woodTexture(), roughness: 0.58, metalness: 0.02 }); break;
    case "fabric": case "velvet": m = new THREE.MeshStandardMaterial({ color: c, map: fabricTexture(), roughness: 0.95 }); break;
    case "leather": m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.45 }); break;
    case "metal": case "steel": case "iron": case "aluminium": case "aluminum": case "chrome": case "gold": case "brass": case "copper":
      m = new THREE.MeshStandardMaterial({ color: c, roughness: kind === "chrome" ? 0.12 : 0.32, metalness: 0.9 }); break;
    case "glass": m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.45, clearcoat: 1 }); break;
    case "ceramic": case "marble": m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.28, clearcoat: 0.6, clearcoatRoughness: 0.2 }); break;
    case "rubber": m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.85 }); break;
    case "screen": m = new THREE.MeshStandardMaterial({ color: "#ffffff", map: color === "laptop" ? screenTexture("laptop") : color === "monitor" ? screenTexture("monitor") : screenTexture("tv"), emissive: "#ffffff", emissiveMap: color === "laptop" ? screenTexture("laptop") : color === "monitor" ? screenTexture("monitor") : screenTexture("tv"), emissiveIntensity: 0.55, roughness: 0.2 }); break;
    case "glow": m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 2.2, roughness: 0.6 }); break;
    case "paper": m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.9 }); break;
    default: m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: 0.05 });
  }
  matCache.set(key, m);
  return m;
}

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
// Box with its bottom at z.
function box(g, w, d, h, x, y, z, mat, r = 0) {
  const geo = r > 0 ? new RoundedBoxGeometry(w, d, h, 3, Math.min(r, w / 2, d / 2, h / 2)) : new THREE.BoxGeometry(w, d, h);
  const m = mesh(geo, mat, x, y, z + h / 2);
  g.add(m);
  return m;
}
// Vertical cylinder with its bottom at z.
function cyl(g, rt, rb, h, x, y, z, mat, seg = 24) {
  const geo = new THREE.CylinderGeometry(rt, rb, h, seg);
  geo.rotateX(Math.PI / 2);
  const m = mesh(geo, mat, x, y, z + h / 2);
  g.add(m);
  return m;
}
function lathe(g, pts, mat, x = 0, y = 0, z = 0, seg = 40) {
  const geo = new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  geo.rotateX(Math.PI / 2);
  const m = mesh(geo, mat, x, y, z);
  g.add(m);
  return m;
}
function sphere(g, r, x, y, z, mat, sx = 1, sy = 1, sz = 1) {
  const m = mesh(new THREE.SphereGeometry(r, 32, 20), mat, x, y, z);
  m.scale.set(sx, sy, sz);
  g.add(m);
  return m;
}

const legsAt = (w, d, inset) => [[-w / 2 + inset, -d / 2 + inset], [w / 2 - inset, -d / 2 + inset], [-w / 2 + inset, d / 2 - inset], [w / 2 - inset, d / 2 - inset]];

// ---------------------------------------------------------------------------------------

const B = {};

B.table = (g, [w, d, h], C) => {
  const t = Math.min(0.045, h * 0.06);
  box(g, w, d, t, 0, 0, h - t, C, 0.008);
  const leg = Math.min(0.06, w * 0.06);
  for (const [x, y] of legsAt(w, d, leg * 1.2)) cyl(g, leg * 0.45, leg * 0.32, h - t, x, y, 0, C, 16);
  box(g, w - leg * 3, 0.02, 0.08, 0, -d / 2 + leg * 1.2, h - t - 0.08, C);
  box(g, w - leg * 3, 0.02, 0.08, 0, d / 2 - leg * 1.2, h - t - 0.08, C);
};

B.coffee_table = (g, [w, d, h], C) => {
  const t = 0.035;
  box(g, w, d, t, 0, 0, h - t, C, 0.01);
  box(g, w * 0.9, d * 0.85, 0.02, 0, 0, h * 0.22, C, 0.004);
  for (const [x, y] of legsAt(w, d, 0.04)) box(g, 0.04, 0.04, h - t, x, y, 0, C, 0.006);
};

B.desk = (g, [w, d, h], C) => {
  const t = 0.035;
  box(g, w, d, t, 0, 0, h - t, C, 0.006);
  const cw = Math.min(0.42, w * 0.32);
  const cab = box(g, cw, d * 0.92, h - t, -w / 2 + cw / 2 + 0.01, 0, 0, C, 0.004);
  void cab;
  const dark = material("metal", "#b8bec7");
  for (let i = 0; i < 3; i++) {
    const zz = (h - t) * (0.12 + i * 0.3);
    box(g, cw * 0.92, 0.006, (h - t) * 0.26, -w / 2 + cw / 2 + 0.01, -d * 0.46 - 0.003, zz, C);
    box(g, cw * 0.35, 0.012, 0.012, -w / 2 + cw / 2 + 0.01, -d * 0.46 - 0.012, zz + (h - t) * 0.2, dark, 0.004);
  }
  box(g, 0.04, d * 0.9, h - t, w / 2 - 0.03, 0, 0, C);
  box(g, w - cw - 0.06, 0.018, (h - t) * 0.45, (cw + 0.02) / 2 - 0.0, d * 0.42, (h - t) * 0.5, C);
};

B.chair = (g, [w, d, h], C) => {
  const seatZ = h * 0.5;
  const t = 0.035;
  box(g, w, d * 0.88, t, 0, -d * 0.06, seatZ - t, C, 0.01);
  const leg = 0.032;
  for (const [x, y] of legsAt(w, d * 0.88, leg)) box(g, leg, leg, seatZ - t, x, y - d * 0.06, 0, C, 0.004);
  // back posts and slats at +Y
  for (const x of [-w / 2 + leg, w / 2 - leg]) box(g, leg, leg, h - seatZ, x, d / 2 - leg * 1.2, seatZ - t, C, 0.004);
  for (let i = 0; i < 3; i++) box(g, w - leg * 2, 0.018, 0.06, 0, d / 2 - leg * 1.2, seatZ + (h - seatZ) * (0.35 + i * 0.22), C, 0.004);
  box(g, w, 0.03, 0.05, 0, d / 2 - leg * 1.2, h - 0.05, C, 0.008);
};

B.office_chair = (g, [w, d, h], C) => {
  const metal = material("metal", "#9ca3af");
  const black = material("plastic", "#111827");
  const seatZ = h * 0.44;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const len = w * 0.46;
    const arm = mesh(new THREE.BoxGeometry(len, 0.035, 0.03), black);
    arm.position.set(Math.cos(a) * len / 2, Math.sin(a) * len / 2, 0.07);
    arm.rotation.z = a;
    g.add(arm);
    sphere(g, 0.025, Math.cos(a) * len, Math.sin(a) * len, 0.025, black);
  }
  cyl(g, 0.022, 0.022, seatZ - 0.1, 0, 0, 0.08, metal);
  box(g, w * 0.9, d * 0.78, 0.08, 0, -d * 0.06, seatZ - 0.08, C, 0.035);
  const back = box(g, w * 0.82, 0.07, h - seatZ - 0.08, 0, d * 0.4, seatZ + 0.06, C, 0.035);
  back.rotation.x = -0.12;
  for (const s of [-1, 1]) {
    box(g, 0.03, 0.03, 0.2, s * w * 0.42, -d * 0.05, seatZ - 0.02, black);
    box(g, 0.06, d * 0.4, 0.025, s * w * 0.42, -d * 0.05, seatZ + 0.18, black, 0.01);
  }
};

B.stool = (g, [w, d, h], C) => {
  cyl(g, w / 2, w / 2, 0.04, 0, 0, h - 0.04, C, 32);
  for (const [x, y] of legsAt(w * 0.8, d * 0.8, 0.02)) {
    const leg = cyl(g, 0.015, 0.02, h - 0.04, x, y, 0, C, 12);
    leg.rotation.y = x * 0.25; leg.rotation.x = -y * 0.25;
  }
  const ring = mesh(new THREE.TorusGeometry(w * 0.33, 0.008, 8, 32), C, 0, 0, h * 0.32);
  g.add(ring);
};

B.sofa = (g, [w, d, h], C) => {
  const legs = material("wood", "#3b2a1d");
  for (const [x, y] of legsAt(w, d, 0.06)) cyl(g, 0.02, 0.015, 0.08, x, y, 0, legs, 12);
  box(g, w, d, h * 0.35, 0, 0, 0.08, C, 0.04);
  const arm = 0.16;
  const seats = w > 1.5 ? 3 : 2;
  const sw = (w - arm * 2) / seats;
  for (let i = 0; i < seats; i++) box(g, sw - 0.012, d * 0.68, 0.14, -w / 2 + arm + sw * (i + 0.5), -d * 0.12, 0.08 + h * 0.35, C, 0.05);
  box(g, w - arm * 2, d * 0.24, h - 0.08 - h * 0.35, 0, d / 2 - d * 0.12, 0.08 + h * 0.35, C, 0.06);
  for (const s of [-1, 1]) box(g, arm, d, h * 0.68 - 0.08, s * (w / 2 - arm / 2), 0, 0.08, C, 0.06);
  for (let i = 0; i < seats; i++) {
    const p = box(g, sw * 0.5, 0.12, 0.3, -w / 2 + arm + sw * (i + 0.5), d * 0.18, 0.08 + h * 0.35 + 0.12, C, 0.05);
    p.rotation.x = -0.25;
  }
};

B.armchair = (g, [w, d, h], C) => {
  B.sofa(g, [w, d, h], C);
};

B.bed = (g, [w, d, h], C) => {
  const frame = material("wood", "#7c5a3c");
  box(g, w, d, 0.3, 0, 0, 0.06, frame, 0.02);
  for (const [x, y] of legsAt(w, d, 0.05)) box(g, 0.06, 0.06, 0.06, x, y, 0, frame);
  box(g, w * 0.97, d * 0.95, 0.2, 0, -d * 0.02, 0.35, material("fabric", "#f5f5f4"), 0.06);
  box(g, w * 0.99, d * 0.62, 0.035, 0, -d * 0.18, 0.52, C, 0.03);
  box(g, w, 0.08, h - 0.06, 0, d / 2 - 0.04, 0.06, frame, 0.02);
  for (const s of w > 1.2 ? [-1, 1] : [0]) box(g, w * (w > 1.2 ? 0.38 : 0.7), 0.3, 0.12, s * w * 0.23, d / 2 - 0.3, 0.55, material("fabric", "#ffffff"), 0.05);
};

B.bookshelf = (g, [w, d, h], C, obj, entry) => {
  const t = 0.022;
  box(g, t, d, h, -w / 2 + t / 2, 0, 0, C);
  box(g, t, d, h, w / 2 - t / 2, 0, 0, C);
  box(g, w, 0.008, h, 0, d / 2 - 0.004, 0, C);
  for (const s of entry.surfaces) {
    const z = h * s.z - (s.z < 1 ? t : t);
    box(g, w - (s.z < 1 ? t * 2 : 0), d, t, 0, 0, Math.max(0, z), C);
  }
};

B.cabinet = (g, [w, d, h], C) => {
  box(g, w, d, h - 0.06, 0, 0, 0.06, C, 0.008);
  box(g, w * 0.96, d * 0.9, 0.06, 0, 0, 0, material("wood", "#4b3a2b"));
  const handle = material("metal", "#c9ced6");
  const drawers = 3;
  for (let i = 0; i < drawers; i++) {
    const zz = 0.06 + ((h - 0.06) / drawers) * i;
    box(g, w * 0.94, 0.006, (h - 0.06) / drawers - 0.012, 0, -d / 2 - 0.003, zz + 0.006, C, 0.002);
    box(g, w * 0.25, 0.015, 0.014, 0, -d / 2 - 0.012, zz + (h - 0.06) / drawers / 2, handle, 0.005);
  }
};

B.nightstand = (g, [w, d, h], C) => {
  for (const [x, y] of legsAt(w, d, 0.025)) box(g, 0.025, 0.025, h * 0.25, x, y, 0, C);
  box(g, w, d, h * 0.75, 0, 0, h * 0.25, C, 0.01);
  box(g, w * 0.9, 0.006, h * 0.3, 0, -d / 2 - 0.003, h * 0.6, C, 0.002);
  sphere(g, 0.012, 0, -d / 2 - 0.012, h * 0.75, material("metal", "#d4a537"));
};

B.tv_stand = (g, [w, d, h], C) => {
  box(g, w, d, h - 0.05, 0, 0, 0.05, C, 0.01);
  for (const [x, y] of legsAt(w, d, 0.04)) cyl(g, 0.015, 0.015, 0.05, x, y, 0, material("metal", "#9aa3ad"));
  for (const s of [-1, 1]) box(g, w * 0.46, 0.006, h * 0.7, s * w * 0.24, -d / 2 - 0.003, 0.08, material("wood", "#2a2a2a"), 0.003);
};

B.wardrobe = (g, [w, d, h], C) => {
  box(g, w, d, h, 0, 0, 0, C, 0.01);
  const handle = material("metal", "#9aa3ad");
  for (const s of [-1, 1]) {
    box(g, w / 2 - 0.01, 0.008, h - 0.04, s * w / 4, -d / 2 - 0.004, 0.02, C, 0.003);
    box(g, 0.015, 0.02, 0.3, s * 0.03, -d / 2 - 0.016, h * 0.45, handle, 0.006);
  }
};

B.floor_lamp = (g, [w, d, h], C, obj, entry, ctx) => {
  const metal = material("metal", "#2b2b2b");
  cyl(g, w * 0.38, w * 0.42, 0.03, 0, 0, 0, metal, 32);
  cyl(g, 0.012, 0.012, h - 0.3, 0, 0, 0.03, metal);
  const shade = lathe(g, [[w * 0.5, 0], [w * 0.36, 0.32]], new THREE.MeshStandardMaterial({ color: C.color, emissive: new THREE.Color("#ffd9a0"), emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 0.9, transparent: true, opacity: 0.95 }), 0, 0, h - 0.34);
  shade.castShadow = false;
  sphere(g, 0.04, 0, 0, h - 0.2, material("glow", "#fff1d0"));
  ctx.light = { pos: [0, 0, h - 0.2], color: "#ffd9a0", intensity: 1.4, distance: 4 };
};

B.desk_lamp = (g, [w, d, h], C, obj, entry, ctx) => {
  cyl(g, w * 0.48, w * 0.5, 0.02, 0, d * 0.1, 0, C, 32);
  const a1 = cyl(g, 0.008, 0.008, h * 0.55, 0, d * 0.1, 0.02, C);
  a1.rotation.x = 0.35; a1.position.y -= 0.04;
  const a2 = mesh(new THREE.CylinderGeometry(0.008, 0.008, h * 0.42, 12), C);
  a2.position.set(0, -d * 0.12, h * 0.7);
  a2.rotation.x = 1.1;
  g.add(a2);
  const head = lathe(g, [[0.001, 0.09], [0.03, 0.08], [0.06, 0]], new THREE.MeshStandardMaterial({ color: C.color, roughness: 0.4, metalness: 0.5, side: THREE.DoubleSide }), 0, -d * 0.35, h * 0.72);
  head.rotation.x = Math.PI + 0.5;
  sphere(g, 0.02, 0, -d * 0.36, h * 0.66, material("glow", "#fff4d6"));
  ctx.light = { pos: [0, -d * 0.36, h * 0.62], color: "#fff1d0", intensity: 0.8, distance: 1.6 };
};

B.tv = (g, [w, d, h], C) => {
  const black = material("plastic", "#0b0b0c");
  const screenH = h * 0.86;
  box(g, w, 0.045, screenH, 0, 0, h - screenH, black, 0.01);
  const scr = mesh(new THREE.PlaneGeometry(w * 0.96, screenH * 0.93), material("screen", "tv"));
  scr.rotation.x = Math.PI / 2; scr.position.set(0, -0.0235, h - screenH / 2);
  g.add(scr);
  box(g, 0.08, 0.05, h - screenH + 0.05, 0, 0.01, 0, black);
  box(g, w * 0.4, d * 0.9, 0.012, 0, 0, 0, black, 0.004);
};

B.monitor = (g, [w, d, h], C) => {
  const black = material("plastic", C.color.getHexString() ? `#${C.color.getHexString()}` : "#1b1d22");
  const sh = h * 0.72;
  box(g, w, 0.025, sh, 0, 0, h - sh, black, 0.006);
  const scr = mesh(new THREE.PlaneGeometry(w * 0.95, sh * 0.9), material("screen", "monitor"));
  scr.rotation.x = Math.PI / 2; scr.position.set(0, -0.0131, h - sh / 2);
  g.add(scr);
  box(g, 0.04, 0.03, h - sh + 0.04, 0, 0.03, 0.01, black);
  box(g, w * 0.36, d * 0.85, 0.012, 0, 0.02, 0, black, 0.004);
};

B.laptop = (g, [w, d, h], C) => {
  const t = 0.016;
  box(g, w, d, t, 0, 0, 0, C, 0.004);
  const kb = mesh(new THREE.PlaneGeometry(w * 0.86, d * 0.42), new THREE.MeshStandardMaterial({ map: keyboardTexture(), roughness: 0.6 }));
  kb.position.set(0, d * 0.08, t + 0.0005);
  g.add(kb);
  box(g, w * 0.3, d * 0.2, 0.0005, 0, -d * 0.3, t, material("plastic", "#9aa0a8"));
  const lid = new THREE.Group();
  lid.position.set(0, d / 2, t);
  lid.rotation.x = -0.32;
  box(lid, w, 0.008, Math.min(h, d) * 0.95, 0, 0, 0, C, 0.003);
  const scr = mesh(new THREE.PlaneGeometry(w * 0.9, Math.min(h, d) * 0.82), material("screen", "laptop"));
  scr.rotation.x = Math.PI / 2; scr.position.set(0, -0.0045, Math.min(h, d) * 0.48);
  lid.add(scr);
  g.add(lid);
};

B.keyboard = (g, [w, d, h], C) => {
  box(g, w, d, h * 0.6, 0, 0, 0, C, 0.004);
  const k = mesh(new THREE.PlaneGeometry(w * 0.96, d * 0.9), new THREE.MeshStandardMaterial({ map: keyboardTexture(), roughness: 0.6 }));
  k.position.set(0, 0, h * 0.6 + 0.0006);
  g.add(k);
};

B.mouse = (g, [w, d, h], C) => sphere(g, 0.5, 0, 0, 0, C, w, d, h * 2);

B.book = (g, [w, d, h], C) => {
  const pages = material("paper", "#f5f0e1");
  box(g, w, d, h, 0, 0, 0, C, 0.002);
  box(g, w - 0.006, d - 0.004, h - 0.006, 0.003, 0, 0.003, pages);
  box(g, 0.004, d * 0.6, 0.0015, -w / 2 + 0.015, 0, h, material("paper", "#e7c66b"));
};

B.mug = (g, [w, d, h], C) => {
  const r = Math.min(d, w * 0.75) / 2;
  lathe(g, [[0.0, 0], [r * 0.92, 0], [r, 0.006], [r, h], [r * 0.9, h], [r * 0.9, 0.008], [0, 0.008]], C, -(w - 2 * r) / 2 + 0.0, 0, 0);
  const handle = mesh(new THREE.TorusGeometry(h * 0.27, Math.max(0.006, r * 0.14), 12, 24, Math.PI), C);
  handle.rotation.set(Math.PI / 2, 0, -Math.PI / 2);
  handle.position.set(r - (w - 2 * r) / 2, 0, h * 0.5);
  g.add(handle);
  const coffee = mesh(new THREE.CircleGeometry(r * 0.88, 24), material("default", "#3b2416"), -(w - 2 * r) / 2, 0, h * 0.82);
  g.add(coffee);
};

B.plate = (g, [w, d, h], C) => lathe(g, [[0, 0], [w * 0.3, 0], [w * 0.36, h * 0.4], [w / 2, h], [w * 0.48, h], [w * 0.34, h * 0.55], [0, h * 0.5]], C);
B.bowl = (g, [w, d, h], C) => lathe(g, [[0, 0], [w * 0.22, 0], [w * 0.42, h * 0.5], [w / 2, h], [w * 0.47, h], [w * 0.38, h * 0.5], [0, h * 0.12]], C);
B.bottle = (g, [w, d, h], C) => {
  const r = w / 2;
  lathe(g, [[0, 0], [r, 0], [r, h * 0.62], [r * 0.35, h * 0.82], [r * 0.32, h * 0.95], [0, h * 0.95]], material("glass", `#${C.color.getHexString()}`));
  cyl(g, r * 0.36, r * 0.36, h * 0.06, 0, 0, h * 0.94, material("plastic", "#e5e7eb"));
  cyl(g, r * 1.002, r * 1.002, h * 0.22, 0, 0, h * 0.25, material("paper", "#fef3c7"));
};
B.vase = (g, [w, d, h], C) => {
  const r = w / 2;
  lathe(g, [[0, 0], [r * 0.6, 0], [r, h * 0.35], [r * 0.55, h * 0.75], [r * 0.45, h * 0.62 + 0.0], [r * 0.6, h * 0.62], [0, h * 0.62]], C);
  const stem = material("default", "#3f7d3a");
  const colors = ["#f43f5e", "#facc15", "#f472b6", "#fb923c", "#e11d48"];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const s = cyl(g, 0.003, 0.003, h * 0.5, Math.cos(a) * r * 0.25, Math.sin(a) * r * 0.25, h * 0.6, stem, 6);
    s.rotation.x = Math.sin(a) * 0.25; s.rotation.y = -Math.cos(a) * 0.25;
    sphere(g, r * 0.32, Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, h * 1.02, material("default", colors[i]));
  }
};
B.plant = (g, [w, d, h], C) => {
  const r = w / 2;
  lathe(g, [[0, 0], [r * 0.62, 0], [r * 0.82, h * 0.36], [r * 0.86, h * 0.38], [0, h * 0.38]], C);
  cyl(g, r * 0.78, r * 0.78, 0.01, 0, 0, h * 0.35, material("default", "#3b2a1a"));
  const leaf = material("default", "#2f7d32");
  const leaf2 = material("default", "#4caf50");
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + i;
    const rr = r * (0.25 + (i % 3) * 0.2);
    sphere(g, r * 0.32, Math.cos(a) * rr, Math.sin(a) * rr, h * (0.55 + (i % 4) * 0.1), i % 2 ? leaf : leaf2, 1.4, 0.7, 0.6);
  }
};
B.rug = (g, [w, d, h], C) => {
  const m = new THREE.MeshStandardMaterial({ map: rugTexture(`#${C.color.getHexString()}`), roughness: 1 });
  const r = box(g, w, d, h, 0, 0, 0, m);
  r.castShadow = false;
};
B.box = (g, [w, d, h], C) => {
  const t = 0.006;
  box(g, w, d, t, 0, 0, 0, C);
  box(g, w, t, h, 0, -d / 2 + t / 2, 0, C); box(g, w, t, h, 0, d / 2 - t / 2, 0, C);
  box(g, t, d, h, -w / 2 + t / 2, 0, 0, C); box(g, t, d, h, w / 2 - t / 2, 0, 0, C);
  box(g, w * 0.3, 0.001, 0.03, 0, -d / 2 - 0.001, h * 0.7, material("paper", "#8b6b3d"));
};
B.ball = (g, [w, d, h], C) => {
  sphere(g, w / 2, 0, 0, h / 2, C);
  const line = material("rubber", "#1f2937");
  const t1 = mesh(new THREE.TorusGeometry(w / 2 * 1.002, w * 0.008, 8, 48), line, 0, 0, h / 2); g.add(t1);
  const t2 = mesh(new THREE.TorusGeometry(w / 2 * 1.002, w * 0.008, 8, 48), line, 0, 0, h / 2); t2.rotation.x = Math.PI / 2; g.add(t2);
};
B.phone = (g, [w, d, h], C) => {
  box(g, w, d, h, 0, 0, 0, C, 0.004);
  const s = mesh(new THREE.PlaneGeometry(w * 0.9, d * 0.92), material("screen", "laptop"), 0, 0, h + 0.0004);
  g.add(s);
};
B.clock = (g, [w, d, h], C) => {
  cyl(g, w / 2, w / 2, d * 0.6, 0, 0, 0, C, 40).rotation.x = Math.PI / 2;
  g.children[g.children.length - 1].position.set(0, 0, h / 2);
  const face = mesh(new THREE.CircleGeometry(w * 0.44, 40), new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.4 }));
  face.rotation.x = Math.PI / 2; face.position.set(0, -d * 0.31, h / 2);
  g.add(face);
};
B.frame = (g, [w, d, h], C) => {
  const f = new THREE.Group();
  box(f, w, 0.02, h, 0, 0, 0, C, 0.004);
  const pic = mesh(new THREE.PlaneGeometry(w * 0.8, h * 0.82), new THREE.MeshStandardMaterial({ map: pictureTexture(), roughness: 0.5 }));
  pic.rotation.x = Math.PI / 2; pic.position.set(0, -0.0105, h / 2);
  f.add(pic);
  f.rotation.x = 0.18; f.position.y = -0.01;
  g.add(f);
  box(g, 0.02, d * 0.6, h * 0.6, 0, d * 0.2, 0, C);
};
B.candle = (g, [w, d, h], C, obj, entry, ctx) => {
  cyl(g, w / 2, w / 2, h * 0.82, 0, 0, 0, C, 24);
  cyl(g, 0.001, 0.001, h * 0.05, 0, 0, h * 0.82, material("default", "#222"));
  const flame = mesh(new THREE.ConeGeometry(w * 0.12, h * 0.14, 12), material("glow", "#ffb347"), 0, 0, h * 0.93);
  flame.rotation.x = Math.PI / 2;
  flame.userData.flicker = true;
  g.add(flame);
  ctx.light = { pos: [0, 0, h * 0.95], color: "#ffb347", intensity: 0.5, distance: 1.2, flicker: true };
};
B.apple = (g, [w, d, h], C) => {
  sphere(g, w / 2, 0, 0, h * 0.45, C, 1, 1, 0.92);
  cyl(g, 0.002, 0.003, h * 0.2, 0, 0, h * 0.82, material("wood", "#5b3a1a"), 6);
  sphere(g, w * 0.12, w * 0.08, 0, h * 0.96, material("default", "#3f8f2f"), 1.6, 0.6, 0.3);
};
B.pen = (g, [w, d, h], C) => {
  const body = cyl(g, h / 2, h / 2, w * 0.85, 0, 0, 0, C, 12);
  body.rotation.y = Math.PI / 2; body.position.set(-w * 0.07, 0, h / 2);
  const tip = mesh(new THREE.ConeGeometry(h / 2, w * 0.15, 12), material("metal", "#cbd5e1"), w * 0.425, 0, h / 2);
  tip.rotation.z = -Math.PI / 2;
  g.add(tip);
};
B.cube = (g, [w, d, h], C) => box(g, w, d, h, 0, 0, 0, C, Math.min(w, d, h) * 0.04);
B.cylinder = (g, [w, d, h], C) => { const m = cyl(g, w / 2, w / 2, h, 0, 0, 0, C, 48); m.scale.y = d / w; };
B.sphere = (g, [w, d, h], C) => sphere(g, 0.5, 0, 0, h / 2, C, w, d, h);
B.cone = (g, [w, d, h], C) => { const m = mesh(new THREE.ConeGeometry(w / 2, h, 48), C, 0, 0, h / 2); m.rotation.x = Math.PI / 2; m.scale.z = d / w; g.add(m); };

/**
 * Build a CAD object. Returns { group, light } where light is an optional point-light spec.
 */
export function buildCadObject(obj, entry) {
  const g = new THREE.Group();
  const C = material(obj.material || entry.material, obj.color || entry.color);
  const ctx = {};
  const fn = B[obj.type] || B.cube;
  fn(g, obj.size, C, obj, entry, ctx);
  g.traverse((n) => { if (n.isMesh) n.userData.objectId = obj.id; });
  return { group: g, light: ctx.light || null };
}
