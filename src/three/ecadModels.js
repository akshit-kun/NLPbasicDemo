// Procedural electronics models. Geometry is authored in millimetres and every builder returns a
// group already scaled to metres (×0.001) so it drops straight into the scene.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { UNO_HEADERS, resistorBands, LED_COLORS } from "../ecad/parts.js";
import { UNO, BB, COLS, RAILS, PITCH, unoPinLocal } from "../ecad/layout.js";
import { unoSilkscreen, breadboardTexture, glowSprite } from "./textures.js";

const MM = 0.001;
const mats = new Map();
function M(key, make) { if (!mats.has(key)) mats.set(key, make()); return mats.get(key); }
const std = (color, roughness = 0.5, metalness = 0) => M(`s${color}${roughness}${metalness}`, () => new THREE.MeshStandardMaterial({ color, roughness, metalness }));
const TIN = () => std("#d7dade", 0.25, 0.95);
const GOLD = () => std("#e8c35a", 0.28, 1);
const BLACK = () => std("#151515", 0.55);

function add(g, geo, mat, x = 0, y = 0, z = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = shadow;
  m.receiveShadow = true;
  g.add(m);
  return m;
}
function boxAt(g, w, d, h, x, y, z0, mat, r = 0) {
  const geo = r ? new RoundedBoxGeometry(w, d, h, 2, r) : new THREE.BoxGeometry(w, d, h);
  return add(g, geo, mat, x, y, z0 + h / 2);
}
function cylZ(g, r, h, x, y, z0, mat, seg = 20, rTop = r) {
  const geo = new THREE.CylinderGeometry(rTop, r, h, seg);
  geo.rotateX(Math.PI / 2);
  return add(g, geo, mat, x, y, z0 + h / 2);
}
function tube(g, points, radius, mat, seg = 32) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "centripetal", 0.2);
  return add(g, new THREE.TubeGeometry(curve, seg, radius, 8, false), mat);
}
function polyLead(g, points, radius = 0.25) {
  for (let i = 0; i < points.length - 1; i++) {
    const a = new THREE.Vector3(...points[i]);
    const b = new THREE.Vector3(...points[i + 1]);
    const len = a.distanceTo(b);
    if (len < 1e-6) continue;
    const geo = new THREE.CylinderGeometry(radius, radius, len, 8);
    const m = add(g, geo, TIN(), (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  }
}
function finish(g, id) {
  g.scale.setScalar(MM);
  g.traverse((n) => { if (n.isMesh) n.userData.objectId = id; });
  return g;
}

// ---------------------------------------------------------------------------------------
// Arduino Uno

function headerMesh(g, n, x0, y, z0) {
  const len = n * PITCH;
  const top = M(`hdr${n}`, () => {
    const c = document.createElement("canvas");
    c.width = 64 * n; c.height = 64;
    const x = c.getContext("2d");
    x.fillStyle = "#1a1a1a"; x.fillRect(0, 0, c.width, 64);
    for (let i = 0; i < n; i++) { x.fillStyle = "#050505"; x.fillRect(i * 64 + 20, 20, 24, 24); x.fillStyle = "#3a3a3a"; x.fillRect(i * 64 + 20, 20, 24, 3); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.6 });
  });
  const side = BLACK();
  const m = new THREE.Mesh(new THREE.BoxGeometry(len, 2.54, UNO.headerH), [side, side, side, side, top, side]);
  m.position.set(x0 + len / 2 - PITCH / 2, y, z0 + UNO.headerH / 2);
  m.castShadow = true; m.receiveShadow = true;
  g.add(m);
}

export function buildArduino(id) {
  const g = new THREE.Group();
  const W = UNO.w, D = UNO.d;
  const zPcb = UNO.standoff;
  const zTop = zPcb + UNO.pcb;
  // board outline with the characteristic chamfer
  const s = new THREE.Shape();
  const r = 1.2;
  s.moveTo(-W / 2 + r, -D / 2);
  s.lineTo(W / 2 - 2.5, -D / 2);
  s.lineTo(W / 2, -D / 2 + 2.5);
  s.lineTo(W / 2, D / 2 - 6);
  s.lineTo(W / 2 - 2.5, D / 2 - 3.5);
  s.lineTo(W / 2 - 2.5, D / 2);
  s.lineTo(-W / 2 + r, D / 2);
  s.quadraticCurveTo(-W / 2, D / 2, -W / 2, D / 2 - r);
  s.lineTo(-W / 2, -D / 2 + r);
  s.quadraticCurveTo(-W / 2, -D / 2, -W / 2 + r, -D / 2);
  const pcbGeo = new THREE.ExtrudeGeometry(s, { depth: UNO.pcb, bevelEnabled: false, curveSegments: 6 });
  add(g, pcbGeo, M("pcb", () => new THREE.MeshStandardMaterial({ color: "#0b7d88", roughness: 0.42, metalness: 0.05 })), 0, 0, zPcb);
  // silkscreen
  const silk = add(g, new THREE.PlaneGeometry(W, D), M("silk", () => new THREE.MeshStandardMaterial({ map: unoSilkscreen(UNO_HEADERS.digital, UNO_HEADERS.power, UNO_HEADERS.analog, W, D), transparent: true, roughness: 0.5, depthWrite: false })), 0, 0, zTop + 0.02, false);
  silk.receiveShadow = true;
  // standoffs
  for (const [x, y] of [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]]) cylZ(g, 1.6, zPcb, x - W / 2, y - D / 2, 0, std("#c9b27a", 0.4, 0.6), 12);
  const X = (mm) => mm - W / 2, Y = (mm) => mm - D / 2;
  // USB-B and power jack
  boxAt(g, 16, 12, 10.9, X(1.8), Y(37.8), zTop, std("#c7ccd3", 0.22, 1), 0.4);
  boxAt(g, 2, 8, 6, X(-6.1), Y(37.8), zTop + 2.2, std("#2a2a2a", 0.6));
  boxAt(g, 14.2, 9, 11, X(5.3), Y(7.8), zTop, std("#121212", 0.55), 0.6);
  cylZ(g, 3, 1, X(-1.85), Y(7.8), zTop + 5.5, std("#050505"), 20).rotation.y = Math.PI / 2;
  // ATmega328P in its socket
  boxAt(g, 37.5, 10, 3, X(46), Y(15.6), zTop, std("#1c1c1c", 0.6));
  boxAt(g, 35.6, 7.4, 3.3, X(46), Y(15.6), zTop + 3, std("#202124", 0.45), 0.3);
  for (let i = 0; i < 14; i++) for (const sy of [-1, 1]) boxAt(g, 0.5, 1.4, 2.2, X(46 - 16.5 + i * PITCH), Y(15.6) + sy * 4.4, zTop + 3.2, TIN());
  add(g, new THREE.CylinderGeometry(0.9, 0.9, 0.1, 16).rotateX(Math.PI / 2), std("#2f2f2f"), X(29.5), Y(15.6), zTop + 6.35, false);
  // USB chip, regulator, crystal, caps
  boxAt(g, 5, 5, 0.9, X(20), Y(37), zTop, std("#222", 0.4));
  boxAt(g, 6.5, 3.5, 1.6, X(9), Y(19), zTop, std("#1e1e1e", 0.5));
  boxAt(g, 3.3, 2, 1.4, X(9), Y(22.5), zTop, TIN());
  boxAt(g, 11, 4.6, 3.6, X(30), Y(24.8), zTop, std("#d0d4da", 0.2, 1), 1.6);
  for (const [x, y] of [[17.5, 9.2], [23.8, 9.2]]) {
    cylZ(g, 3.15, 7.6, X(x), Y(y), zTop, std("#1f2937", 0.35), 24);
    cylZ(g, 3.1, 0.2, X(x), Y(y), zTop + 7.6, std("#b0b6bd", 0.3, 0.9), 24);
  }
  // reset button
  boxAt(g, 6, 6, 1.6, X(6.5), Y(48.5), zTop, std("#c7ccd3", 0.25, 1));
  cylZ(g, 1.7, 1.1, X(6.5), Y(48.5), zTop + 1.6, std("#7a1f1f", 0.5), 16);
  // ICSP header
  boxAt(g, 5.08, 7.62, 2.5, X(64), Y(27.9), zTop, BLACK());
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) boxAt(g, 0.64, 0.64, 6, X(62.73 + j * PITCH), Y(25.36 + i * PITCH), zTop + 2.5, GOLD());
  // status LEDs (named so the viewport can light them)
  const ledMat = (c) => new THREE.MeshStandardMaterial({ color: c, emissive: new THREE.Color(c), emissiveIntensity: 0, roughness: 0.3 });
  const L = add(g, new THREE.BoxGeometry(1.6, 0.8, 0.6), ledMat("#ff9a1a"), X(26), Y(43.7), zTop + 0.3); L.name = "LED_L";
  const ON = add(g, new THREE.BoxGeometry(1.6, 0.8, 0.6), ledMat("#22ff66"), X(60), Y(40.5), zTop + 0.3); ON.name = "LED_ON";
  add(g, new THREE.BoxGeometry(1.6, 0.8, 0.6), ledMat("#ffe14a"), X(26), Y(40.2), zTop + 0.3);
  add(g, new THREE.BoxGeometry(1.6, 0.8, 0.6), ledMat("#ffe14a"), X(26), Y(38.2), zTop + 0.3);
  // female headers
  headerMesh(g, 10, X(21.3), Y(50.8), zTop);
  headerMesh(g, 8, X(48.22), Y(50.8), zTop);
  headerMesh(g, 8, X(27.94), Y(2.54), zTop);
  headerMesh(g, 6, X(50.8), Y(2.54), zTop);
  return finish(g, id);
}

export function unoPinWorld(pin) { return unoPinLocal(pin); }

// ---------------------------------------------------------------------------------------
// Breadboard

export function buildBreadboard(id, rows, length) {
  const g = new THREE.Group();
  const body = boxAt(g, length, BB.width, BB.height - 0.05, 0, 0, 0, std("#d9d4c9", 0.8), 0.9);
  body.castShadow = true;
  const top = add(g, new THREE.PlaneGeometry(length - 0.6, BB.width - 0.6), new THREE.MeshStandardMaterial({ map: breadboardTexture(rows, length - 0.6, BB.width - 0.6, COLS, RAILS, PITCH), color: "#e9e5dc", roughness: 0.78 }), 0, 0, BB.height + 0.01, false);
  top.receiveShadow = true;
  boxAt(g, length - 1, 2.0, 0.4, 0, 0, BB.height - 0.38, std("#bdb6a8", 0.9));
  return finish(g, id);
}

// ---------------------------------------------------------------------------------------
// Parts — positioned from their leg holes (layout coordinates in mm)

const HOLE_DEPTH = 2.5;

export function buildResistor(id, part, ohms) {
  const g = new THREE.Group();
  const [a, b] = part.legs.map((l) => l.at);
  const top = a[2];
  const bodyZ = top + 3.2;
  const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], 0).normalize();
  const half = 3.15;
  const e1 = [mid[0] - dir.x * half, mid[1] - dir.y * half, bodyZ];
  const e2 = [mid[0] + dir.x * half, mid[1] + dir.y * half, bodyZ];
  polyLead(g, [[a[0], a[1], top - HOLE_DEPTH], [a[0], a[1], bodyZ - 0.6], [a[0] + dir.x * 0.6, a[1] + dir.y * 0.6, bodyZ], e1]);
  polyLead(g, [[b[0], b[1], top - HOLE_DEPTH], [b[0], b[1], bodyZ - 0.6], [b[0] - dir.x * 0.6, b[1] - dir.y * 0.6, bodyZ], e2]);
  const body = new THREE.Group();
  const pts = [[0.3, -3.15], [1.25, -3.1], [1.3, -2.4], [1.05, -1.7], [1.05, 1.7], [1.3, 2.4], [1.25, 3.1], [0.3, 3.15]].map(([r, y]) => new THREE.Vector2(r, y));
  const bodyMesh = add(body, new THREE.LatheGeometry(pts, 24), std("#dcc59b", 0.55));
  void bodyMesh;
  const bands = resistorBands(ohms);
  const bandPos = [-2.3, -1.2, -0.2, 1.9];
  bands.forEach((c, i) => {
    const r = i === 0 ? 1.33 : 1.08;
    const m = add(body, new THREE.CylinderGeometry(r, r, i === 0 ? 0.6 : 0.55, 24), std(c, 0.45, i === 3 ? 0.7 : 0));
    m.position.y = bandPos[i];
  });
  body.position.set(mid[0], mid[1], bodyZ);
  body.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  g.add(body);
  return finish(g, id);
}

export function buildLed(id, part, color, reversed) {
  const g = new THREE.Group();
  const [an, ka] = part.legs.map((l) => l.at);
  const top = an[2];
  const base = top + 4.5;
  const cx = (an[0] + ka[0]) / 2, cy = (an[1] + ka[1]) / 2;
  polyLead(g, [[an[0], an[1], top - HOLE_DEPTH], [an[0], an[1], base + 0.6]], 0.22);
  polyLead(g, [[ka[0], ka[1], top - HOLE_DEPTH], [ka[0], ka[1], base + 0.6]], 0.22);
  const spec = LED_COLORS[color] || LED_COLORS.red;
  const epoxy = new THREE.MeshPhysicalMaterial({
    color: spec.body, roughness: 0.12, metalness: 0, transmission: 0, transparent: true, opacity: 0.82,
    emissive: new THREE.Color(spec.hex), emissiveIntensity: 0, clearcoat: 1,
  });
  const flange = cylZ(g, 2.9, 1.0, cx, cy, base, epoxy, 32);
  void flange;
  cylZ(g, 2.5, 4.6, cx, cy, base + 1, epoxy, 32);
  const dome = add(g, new THREE.SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2), epoxy, cx, cy, base + 5.6);
  void dome;
  // die + anvil inside
  boxAt(g, 0.5, 0.5, 2.2, cx + (reversed ? 0.5 : -0.5), cy, base + 1.2, TIN());
  boxAt(g, 1.1, 0.5, 2.6, cx + (reversed ? -0.5 : 0.5), cy, base + 1.2, TIN());
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite(), color: spec.hex, blending: THREE.AdditiveBlending, transparent: true, opacity: 0, depthWrite: false }));
  glow.position.set(cx, cy, base + 5);
  glow.scale.set(18, 18, 1);
  g.add(glow);
  const light = new THREE.PointLight(spec.hex, 0, 0.07, 2);
  light.position.set(cx, cy, base + 6);
  g.add(light);
  g.userData.led = { epoxy, glow, light, hex: spec.hex };
  const out = finish(g, id);
  return out;
}

export function buildButton(id, part, pressed = false) {
  const g = new THREE.Group();
  const pts = part.legs.map((l) => l.at);
  const top = pts[0][2];
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  for (const p of pts) polyLead(g, [[p[0], p[1], top - HOLE_DEPTH], [p[0], p[1], top + 0.8], [p[0] + Math.sign(cx - p[0]) * 1.2, p[1] + Math.sign(cy - p[1]) * 0.8, top + 0.8]], 0.3);
  boxAt(g, 6.2, 7.4, 3.4, cx, cy, top + 0.4, std("#1b1b1b", 0.6));
  boxAt(g, 6.0, 7.2, 0.25, cx, cy, top + 3.8, std("#c6cbd2", 0.25, 1));
  const cap = cylZ(g, 1.8, 1.8, cx, cy, top + 4.05, std("#2563eb", 0.45), 24);
  cap.name = "cap";
  g.userData.button = { cap, rest: cap.position.z };
  if (pressed) cap.position.z -= 0.7;
  return finish(g, id);
}

export function buildBuzzer(id, part) {
  const g = new THREE.Group();
  const [a, b] = part.legs.map((l) => l.at);
  const top = a[2];
  const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
  for (const p of [a, b]) polyLead(g, [[p[0], p[1], top - HOLE_DEPTH], [p[0], p[1], top + 1]], 0.3);
  cylZ(g, 6, 9, cx, cy, top + 0.6, std("#111111", 0.5), 40);
  cylZ(g, 1.1, 0.3, cx, cy, top + 9.6, std("#000"), 16);
  boxAt(g, 1.6, 0.35, 0.05, a[0], a[1] + 3.2, top + 9.6, std("#f8fafc"));
  boxAt(g, 0.35, 1.6, 0.05, a[0], a[1] + 3.2, top + 9.6, std("#f8fafc"));
  const rings = [];
  for (let i = 0; i < 3; i++) {
    const ring = add(g, new THREE.TorusGeometry(7, 0.25, 6, 48), new THREE.MeshBasicMaterial({ color: "#fbbf24", transparent: true, opacity: 0 }), cx, cy, top + 10, false);
    rings.push(ring);
  }
  g.userData.buzzer = { rings };
  return finish(g, id);
}

export function buildPot(id, part, position = 0.5) {
  const g = new THREE.Group();
  const pts = part.legs.map((l) => l.at);
  const top = pts[0][2];
  const cx = pts.reduce((s, p) => s + p[0], 0) / 3;
  const cy = pts[0][1] - 2.4;
  for (const p of pts) polyLead(g, [[p[0], p[1], top - HOLE_DEPTH], [p[0], p[1], top + 1.2]], 0.3);
  boxAt(g, 9.6, 9.6, 4.6, cx, cy, top + 0.8, std("#1d4ed8", 0.45), 0.5);
  const rotor = new THREE.Group();
  rotor.position.set(cx, cy, top + 5.4);
  add(rotor, new THREE.CylinderGeometry(3.4, 3.6, 1.6, 32).rotateX(Math.PI / 2), std("#f1f5f9", 0.4), 0, 0, 0.8);
  add(rotor, new THREE.BoxGeometry(5, 0.8, 0.5), std("#94a3b8", 0.4), 0, 0, 1.7);
  add(rotor, new THREE.BoxGeometry(0.8, 5, 0.5), std("#94a3b8", 0.4), 0, 0, 1.7);
  rotor.rotation.z = (0.5 - position) * Math.PI * 1.5;
  g.add(rotor);
  g.userData.pot = { rotor };
  return finish(g, id);
}

// ---------------------------------------------------------------------------------------
// Jumper wires

export function buildWires(wires) {
  const g = new THREE.Group();
  for (const w of wires) {
    const [a, b] = [w.from, w.to];
    const dist = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const lift = Math.min(18, 2.5 + dist * 0.16);
    const zTop = Math.max(a[2], b[2]) + lift;
    const mat = std(w.color, 0.42);
    const pts = [
      [a[0], a[1], a[2] + 0.6],
      [a[0], a[1], a[2] + Math.min(3, lift * 0.4)],
      [a[0] + (b[0] - a[0]) * 0.15, a[1] + (b[1] - a[1]) * 0.15, zTop - lift * 0.15],
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, zTop],
      [a[0] + (b[0] - a[0]) * 0.85, a[1] + (b[1] - a[1]) * 0.85, zTop - lift * 0.15],
      [b[0], b[1], b[2] + Math.min(3, lift * 0.4)],
      [b[0], b[1], b[2] + 0.6],
    ];
    const t = tube(g, pts, 0.62, mat, Math.max(24, Math.round(dist / 1.5)));
    t.userData.wireId = w.id;
    for (const p of [a, b]) {
      cylZ(g, 0.32, 3.2, p[0], p[1], p[2] - 2.6, TIN(), 8);
      cylZ(g, 0.66, 0.9, p[0], p[1], p[2] + 0.2, mat, 10);
    }
  }
  g.scale.setScalar(MM);
  return g;
}
