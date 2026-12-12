// Procedural canvas textures. Generated once and cached.
import * as THREE from "three";

const cache = new Map();
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return c;
}
function toTexture(c, { repeat = [1, 1], srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}
function once(key, fn) {
  if (!cache.has(key)) cache.set(key, fn());
  return cache.get(key);
}
function rand(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// Light-grey grain that is multiplied by the material colour, so any wood colour works.
export function woodTexture() {
  return once("wood", () => {
    const c = canvas(512, 512);
    const g = c.getContext("2d");
    const r = rand(7);
    g.fillStyle = "#e9e9e9";
    g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 140; i++) {
      const y = r() * 512;
      const amp = 2 + r() * 6;
      const shade = 200 + Math.floor(r() * 45);
      g.strokeStyle = `rgba(${shade - 40},${shade - 45},${shade - 50},${0.15 + r() * 0.25})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      for (let x = 0; x <= 512; x += 8) g.lineTo(x, y + Math.sin(x / (30 + r() * 40) + i) * amp);
      g.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const x = r() * 512, y = r() * 512;
      const grd = g.createRadialGradient(x, y, 1, x, y, 10 + r() * 12);
      grd.addColorStop(0, "rgba(120,100,80,0.35)");
      grd.addColorStop(1, "rgba(120,100,80,0)");
      g.fillStyle = grd;
      g.beginPath(); g.ellipse(x, y, 22, 8, 0, 0, Math.PI * 2); g.fill();
    }
    return toTexture(c);
  });
}

export function fabricTexture() {
  return once("fabric", () => {
    const c = canvas(256, 256);
    const g = c.getContext("2d");
    g.fillStyle = "#e2e2e2";
    g.fillRect(0, 0, 256, 256);
    const r = rand(3);
    for (let y = 0; y < 256; y += 2) { g.fillStyle = `rgba(0,0,0,${0.03 + r() * 0.04})`; g.fillRect(0, y, 256, 1); }
    for (let x = 0; x < 256; x += 2) { g.fillStyle = `rgba(255,255,255,${0.03 + r() * 0.05})`; g.fillRect(x, 0, 1, 256); }
    return toTexture(c, { repeat: [4, 4] });
  });
}

export function floorTexture() {
  return once("floor", () => {
    const c = canvas(1024, 1024);
    const g = c.getContext("2d");
    const r = rand(11);
    const plankH = 1024 / 8;
    for (let row = 0; row < 8; row++) {
      let x = -r() * 400;
      while (x < 1024) {
        const len = 300 + r() * 400;
        const base = 168 + Math.floor(r() * 30);
        g.fillStyle = `rgb(${base + 18},${base - 8},${base - 42})`;
        g.fillRect(x, row * plankH, len, plankH);
        for (let k = 0; k < 18; k++) {
          g.strokeStyle = `rgba(90,60,30,${0.05 + r() * 0.1})`;
          g.lineWidth = 1 + r() * 2;
          const yy = row * plankH + r() * plankH;
          g.beginPath(); g.moveTo(x, yy); g.bezierCurveTo(x + len / 3, yy + (r() - 0.5) * 10, x + (2 * len) / 3, yy + (r() - 0.5) * 10, x + len, yy); g.stroke();
        }
        g.fillStyle = "rgba(60,40,20,0.55)";
        g.fillRect(x, row * plankH, 2, plankH);
        x += len;
      }
      g.fillStyle = "rgba(60,40,20,0.5)";
      g.fillRect(0, row * plankH, 1024, 2);
    }
    return toTexture(c, { repeat: [6, 6] });
  });
}

export function matTexture() {
  return once("mat", () => {
    const c = canvas(1024, 1024);
    const g = c.getContext("2d");
    g.fillStyle = "#0f3d24";
    g.fillRect(0, 0, 1024, 1024);
    const r = rand(5);
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.025})`; g.fillRect(r() * 1024, r() * 1024, 2, 2); }
    // 10 mm grid with 50 mm major lines (texture covers 200 mm)
    for (let i = 0; i <= 20; i++) {
      const p = (i / 20) * 1024;
      g.strokeStyle = i % 5 === 0 ? "rgba(220,255,220,0.32)" : "rgba(220,255,220,0.13)";
      g.lineWidth = i % 5 === 0 ? 2 : 1;
      g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 1024); g.stroke();
      g.beginPath(); g.moveTo(0, p); g.lineTo(1024, p); g.stroke();
    }
    return toTexture(c);
  });
}

export function screenTexture(kind = "tv") {
  return once(`screen-${kind}`, () => {
    const c = canvas(512, 320);
    const g = c.getContext("2d");
    const grd = g.createLinearGradient(0, 0, 512, 320);
    if (kind === "laptop") { grd.addColorStop(0, "#1e3a8a"); grd.addColorStop(1, "#7c3aed"); }
    else { grd.addColorStop(0, "#0ea5e9"); grd.addColorStop(0.55, "#1e40af"); grd.addColorStop(1, "#0f172a"); }
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 320);
    g.fillStyle = "rgba(255,255,255,0.12)";
    g.beginPath(); g.ellipse(380, 90, 160, 60, -0.3, 0, Math.PI * 2); g.fill();
    if (kind === "monitor" || kind === "laptop") {
      g.fillStyle = "rgba(255,255,255,0.85)";
      for (let i = 0; i < 6; i++) g.fillRect(40, 60 + i * 30, 120 + ((i * 53) % 200), 10);
      g.fillStyle = "rgba(255,255,255,0.2)";
      g.fillRect(0, 290, 512, 30);
    } else {
      g.fillStyle = "#e0f2fe";
      g.font = "bold 42px system-ui, sans-serif";
      g.fillText("CADVoice", 150, 175);
    }
    return toTexture(c);
  });
}

export function keyboardTexture() {
  return once("keys", () => {
    const c = canvas(512, 160);
    const g = c.getContext("2d");
    g.fillStyle = "#1f2228";
    g.fillRect(0, 0, 512, 160);
    for (let r = 0; r < 5; r++) for (let k = 0; k < 14; k++) {
      g.fillStyle = "#3a3f48";
      g.fillRect(8 + k * 35.5, 8 + r * 30, 31, 26);
    }
    g.fillStyle = "#3a3f48";
    g.fillRect(120, 128, 260, 26);
    return toTexture(c);
  });
}

export function clockTexture() {
  const c = canvas(256, 256);
  const g = c.getContext("2d");
  g.fillStyle = "#fafaf9"; g.beginPath(); g.arc(128, 128, 124, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#111"; g.lineWidth = 6; g.stroke();
  g.fillStyle = "#111"; g.font = "bold 26px system-ui"; g.textAlign = "center"; g.textBaseline = "middle";
  for (let i = 1; i <= 12; i++) { const a = (i / 12) * Math.PI * 2 - Math.PI / 2; g.fillText(String(i), 128 + Math.cos(a) * 96, 128 + Math.sin(a) * 96); }
  const now = new Date();
  const hand = (frac, len, w) => { const a = frac * Math.PI * 2 - Math.PI / 2; g.lineWidth = w; g.beginPath(); g.moveTo(128, 128); g.lineTo(128 + Math.cos(a) * len, 128 + Math.sin(a) * len); g.stroke(); };
  hand(((now.getHours() % 12) + now.getMinutes() / 60) / 12, 55, 7);
  hand(now.getMinutes() / 60, 85, 4);
  return toTexture(c);
}

export function pictureTexture() {
  return once("picture", () => {
    const c = canvas(256, 320);
    const g = c.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, 320);
    sky.addColorStop(0, "#fde68a"); sky.addColorStop(0.6, "#fb923c"); sky.addColorStop(1, "#7c2d12");
    g.fillStyle = sky; g.fillRect(0, 0, 256, 320);
    g.fillStyle = "#fff7ed"; g.beginPath(); g.arc(170, 150, 36, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#431407"; g.beginPath(); g.moveTo(0, 320); g.lineTo(0, 220); g.lineTo(80, 170); g.lineTo(150, 230); g.lineTo(220, 190); g.lineTo(256, 210); g.lineTo(256, 320); g.fill();
    return toTexture(c);
  });
}

export function rugTexture(hex) {
  return once(`rug-${hex}`, () => {
    const c = canvas(512, 360);
    const g = c.getContext("2d");
    g.fillStyle = hex; g.fillRect(0, 0, 512, 360);
    g.strokeStyle = "rgba(255,255,255,0.55)"; g.lineWidth = 10; g.strokeRect(24, 24, 464, 312);
    g.strokeStyle = "rgba(0,0,0,0.25)"; g.lineWidth = 4; g.strokeRect(46, 46, 420, 268);
    g.fillStyle = "rgba(255,255,255,0.18)";
    for (let i = 0; i < 5; i++) { g.save(); g.translate(256, 180); g.rotate((i * Math.PI) / 5); g.fillRect(-120, -6, 240, 12); g.restore(); }
    const r = rand(9);
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.05})`; g.fillRect(r() * 512, r() * 360, 1, 2); }
    return toTexture(c);
  });
}

// Arduino Uno silkscreen (transparent overlay), drawn in board millimetres.
export function unoSilkscreen(pinsDigital, pinsPower, pinsAnalog, W, D) {
  return once("uno-silk", () => {
    const s = 12; // px per mm
    const c = canvas(Math.round(W * s), Math.round(D * s));
    const g = c.getContext("2d");
    const X = (mm) => mm * s;
    const Y = (mm) => (D - mm) * s;
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = "#f8fafc";
    g.strokeStyle = "#f8fafc";
    g.textAlign = "center";
    g.textBaseline = "middle";
    // pin labels
    g.font = `bold ${1.35 * s}px Arial`;
    for (const p of pinsDigital) {
      g.save(); g.translate(X(p.x), Y(46.6)); g.rotate(-Math.PI / 2);
      g.fillText(p.pin.replace(/^D/, "").replace("GND", "GND").replace("AREF", "AREF"), 0, 0); g.restore();
    }
    for (const p of [...pinsPower, ...pinsAnalog]) {
      g.save(); g.translate(X(p.x), Y(7.2)); g.rotate(-Math.PI / 2);
      g.fillText(p.pin.replace("GND2", "GND").replace("GND3", "GND").replace("3V3", "3.3V").replace("NC", ""), 0, 0); g.restore();
    }
    g.font = `bold ${1.8 * s}px Arial`;
    g.fillText("DIGITAL (PWM~)", X(48), Y(41.2));
    g.fillText("POWER", X(37), Y(12.3));
    g.fillText("ANALOG IN", X(57), Y(12.3));
    g.lineWidth = 0.25 * s;
    g.beginPath(); g.moveTo(X(30), Y(43)); g.lineTo(X(66), Y(43)); g.stroke();
    // logo
    g.font = `italic bold ${5.2 * s}px Arial`;
    g.fillText("UNO", X(44), Y(31));
    g.lineWidth = 0.5 * s;
    g.beginPath(); g.ellipse(X(28), Y(31), 2.6 * s, 1.9 * s, 0, 0, Math.PI * 2); g.stroke();
    g.beginPath(); g.ellipse(X(33.4), Y(31), 2.6 * s, 1.9 * s, 0, 0, Math.PI * 2); g.stroke();
    g.font = `bold ${1.8 * s}px Arial`;
    g.fillText("–", X(28), Y(31)); g.fillText("+", X(33.4), Y(31));
    g.font = `bold ${2.4 * s}px Arial`;
    g.fillText("ARDUINO", X(44), Y(25));
    g.font = `${1.4 * s}px Arial`;
    g.fillText("CADVoice R3 · 5V", X(44), Y(21.8));
    // small labels
    g.font = `bold ${1.3 * s}px Arial`;
    g.fillText("L", X(26), Y(41.5)); g.fillText("TX", X(26), Y(38)); g.fillText("RX", X(26), Y(36)); g.fillText("ON", X(60), Y(38.5));
    g.fillText("RESET", X(8), Y(46.5)); g.fillText("ICSP", X(64), Y(22));
    // mounting holes
    g.fillStyle = "rgba(0,0,0,0.6)";
    for (const [x, y] of [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]]) { g.beginPath(); g.arc(X(x), Y(y), 1.6 * s, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = "#e5e7eb"; g.lineWidth = 0.35 * s;
    for (const [x, y] of [[13.97, 2.54], [15.24, 50.8], [66.04, 7.62], [66.04, 35.56]]) { g.beginPath(); g.arc(X(x), Y(y), 2.3 * s, 0, Math.PI * 2); g.stroke(); }
    return toTexture(c, { aniso: 16 });
  });
}

// Breadboard top: holes, rails, numbers, letters. Drawn in millimetres.
export function breadboardTexture(rows, length, width, cols, rails, pitch) {
  return once(`bb-${rows}`, () => {
    const s = 22;
    const c = canvas(Math.round(length * s), Math.round(width * s));
    const g = c.getContext("2d");
    const X = (mm) => (mm + length / 2) * s;
    const Y = (mm) => (width / 2 - mm) * s;
    g.fillStyle = "#f3f0e8";
    g.fillRect(0, 0, c.width, c.height);
    const rowX = (r) => (r - (rows + 1) / 2) * pitch;
    const holeAt = (x, y) => {
      const hs = 1.05 * s;
      g.fillStyle = "#cfc9bd"; g.fillRect(X(x) - hs * 0.75, Y(y) - hs * 0.75, hs * 1.5, hs * 1.5);
      g.fillStyle = "#2d2a26"; g.fillRect(X(x) - hs / 2, Y(y) - hs / 2, hs, hs);
    };
    for (let r = 1; r <= rows; r++) for (const y of Object.values(cols)) holeAt(rowX(r), y);
    for (const [name, y] of Object.entries(rails)) for (let r = 1; r <= rows; r++) if (r % 6 !== 0) holeAt(rowX(r), y);
    // rail stripes
    const stripe = (y, color) => { g.fillStyle = color; g.fillRect(X(rowX(1) - 1), Y(y) - 0.25 * s, (rowX(rows) - rowX(1) + 2) * s, 0.5 * s); };
    stripe(rails.farMinus + 1.6, "#2563eb"); stripe(rails.farPlus - 1.6, "#dc2626");
    stripe(rails.nearPlus + 1.6, "#dc2626"); stripe(rails.nearMinus - 1.6, "#2563eb");
    g.font = `bold ${2.2 * s}px Arial`; g.textAlign = "center"; g.textBaseline = "middle";
    for (const [y, t, col] of [[rails.farMinus, "−", "#2563eb"], [rails.farPlus, "+", "#dc2626"], [rails.nearPlus, "+", "#dc2626"], [rails.nearMinus, "−", "#2563eb"]]) {
      g.fillStyle = col; g.fillText(t, X(-length / 2 + 2), Y(y)); g.fillText(t, X(length / 2 - 2), Y(y));
    }
    // trench
    g.fillStyle = "#d8d2c5"; g.fillRect(0, Y(1.1), c.width, 2.2 * s);
    // numbers & letters
    g.fillStyle = "#57534e"; g.font = `${1.25 * s}px Arial`;
    for (let r = 1; r <= rows; r++) if (r === 1 || r % 5 === 0) { g.fillText(String(r), X(rowX(r)), Y(15.9)); g.fillText(String(r), X(rowX(r)), Y(-15.9)); }
    for (const [l, y] of Object.entries(cols)) { g.fillText(l, X(rowX(1) - 2.3), Y(y)); g.fillText(l, X(rowX(rows) + 2.3), Y(y)); }
    return toTexture(c, { aniso: 16 });
  });
}

export function labelTexture(text, { bg = "#111827", fg = "#f8fafc", font = 28 } = {}) {
  const c = canvas(256, 64);
  const g = c.getContext("2d");
  g.fillStyle = bg; g.fillRect(0, 0, 256, 64);
  g.fillStyle = fg; g.font = `bold ${font}px Arial`; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText(text, 128, 34);
  return toTexture(c);
}

export function glowSprite() {
  return once("glow", () => {
    const c = canvas(128, 128);
    const g = c.getContext("2d");
    const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grd.addColorStop(0, "rgba(255,255,255,1)");
    grd.addColorStop(0.2, "rgba(255,255,255,0.55)");
    grd.addColorStop(0.5, "rgba(255,255,255,0.12)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    return toTexture(c, { srgb: false });
  });
}
