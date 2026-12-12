// The 3D stage. One renderer, two worlds (the Room and the Circuit bench).
//
// Interaction model
//   hover            soft outline + a live info card (emitted through onHover)
//   click            select (onSelect)          double-click   fly to the object (or frame all)
//   drag an object   Room only: slide it across the floor or onto another object's surface
//   drag empty space orbit · right-drag pan · wheel zoom toward the cursor
//   view cube        click a face for a standard view, drag it to orbit
//   library drop     pickAt(x, y) tells the UI what is under the cursor
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutlinePass } from "three/examples/jsm/postprocessing/OutlinePass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { CAD_CATALOG } from "../cad/catalog.js";
import { formatOhms } from "../ecad/parts.js";
import { buildCadObject } from "./cadModels.js";
import { buildArduino, buildBreadboard, buildResistor, buildLed, buildButton, buildBuzzer, buildPot, buildWires } from "./ecadModels.js";
import { ViewCube } from "./ViewCube.js";
import { ROOM } from "../cad/smart.js";

const MM = 0.001;
const ease = (k, dt) => 1 - Math.exp(-k * dt);

const HOME = {
  cad: { pos: [4.2, -5.6, 3.6], target: [0, 0, 0.4] },
  ecad: { pos: [0.06, -0.21, 0.17], target: [0, -0.03, 0.005] },
};

function gradientTexture(top, bottom) {
  const c = document.createElement("canvas");
  c.width = 4; c.height = 512;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 512);
  grd.addColorStop(0, top); grd.addColorStop(1, bottom);
  g.fillStyle = grd; g.fillRect(0, 0, 4, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Drafting-paper floor: 10 cm minor grid, 1 m major grid, drawn once and tiled.
function paperTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d");
  g.fillStyle = "#e8e0d1";
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(120,100,80,${Math.random() * 0.035})`; g.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2); }
  for (let i = 0; i <= 10; i++) {
    const p = (i / 10) * 1024;
    g.strokeStyle = i % 10 === 0 ? "rgba(80,66,50,0.55)" : "rgba(80,66,50,0.2)";
    g.lineWidth = i % 10 === 0 ? 5 : 2.2;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 1024); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(1024, p); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(20, 20); // 1 tile = 1 m on a 20 m floor
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Charcoal ESD bench mat with a 10 mm grid and 50 mm accents.
function esdTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 1024;
  const g = c.getContext("2d");
  g.fillStyle = "#20252d";
  g.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.02})`; g.fillRect(Math.random() * 1024, Math.random() * 1024, 2, 2); }
  for (let i = 0; i <= 20; i++) {
    const p = (i / 20) * 1024;
    g.strokeStyle = i % 5 === 0 ? "rgba(255,120,60,0.30)" : "rgba(200,210,225,0.08)";
    g.lineWidth = i % 5 === 0 ? 2 : 1;
    g.beginPath(); g.moveTo(p, 0); g.lineTo(p, 1024); g.stroke();
    g.beginPath(); g.moveTo(0, p); g.lineTo(1024, p); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Viewport {
  constructor(container, handlers = {}) {
    this.container = container;
    this.h = handlers; // onSelect, onHover, onPress, onDragEnd, onFocus
    this.mode = null;
    this.items = { cad: new Map(), ecad: new Map() };
    this.labelsOn = true;
    this.sim = null;
    this.selectedId = null;
    this.hoverId = null;
    this.clock = new THREE.Clock();

    const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(r.domElement);
    r.domElement.className = "stage-canvas";
    this.renderer = r;

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = "label-layer";
    container.appendChild(this.labelRenderer.domElement);

    this.envMap = new THREE.PMREMGenerator(r).fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.01, 200);
    this.camera.up.set(0, 0, 1);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.07;
    this.controls.zoomToCursor = true;
    this.controls.maxPolarAngle = Math.PI * 0.49;
    this.controls.autoRotateSpeed = 0.9;
    this.camState = structuredClone(HOME);
    this.camTween = null;

    this.worlds = { cad: this.makeRoom(), ecad: this.makeBench() };

    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(this.worlds.cad.scene, this.camera);
    this.hoverPass = new OutlinePass(new THREE.Vector2(512, 512), this.worlds.cad.scene, this.camera);
    this.hoverPass.visibleEdgeColor.set("#ffffff");
    this.hoverPass.hiddenEdgeColor.set("#9aa3b2");
    this.hoverPass.edgeStrength = 2.2;
    this.hoverPass.edgeThickness = 1;
    this.selectPass = new OutlinePass(new THREE.Vector2(512, 512), this.worlds.cad.scene, this.camera);
    this.selectPass.visibleEdgeColor.set("#ff5b1f");
    this.selectPass.hiddenEdgeColor.set("#a33a12");
    this.selectPass.edgeStrength = 5;
    this.selectPass.edgeThickness = 1.6;
    this.selectPass.pulsePeriod = 2.4;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(512, 512), 0.3, 0.45, 0.98);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.hoverPass);
    this.composer.addPass(this.selectPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.cube = new ViewCube(container, this.camera, this.controls, (name) => this.view(name));

    this.setMode("cad", true);
    this.bindPointer();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
    this.running = true;
    const loop = () => { if (!this.running) return; this.frame(); this.raf = requestAnimationFrame(loop); };
    loop();
  }

  dispose() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.cube.dispose();
    this.renderer.dispose();
    this.container.innerHTML = "";
  }

  // ---------------------------------------------------------------- worlds
  makeRoom() {
    const scene = new THREE.Scene();
    scene.background = gradientTexture("#e9eef3", "#f6f1e8");
    scene.fog = new THREE.Fog("#efe9df", 22, 48);
    scene.environment = this.envMap;
    scene.environmentIntensity = 0.5;
    scene.add(new THREE.HemisphereLight("#f4f7ff", "#b8a58c", 0.8));
    const sun = new THREE.DirectionalLight("#fff3df", 2.3);
    sun.position.set(-5, -4, 9);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 30 });
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 5;
    scene.add(sun);
    const fill = new THREE.DirectionalLight("#cfe0ff", 0.55);
    fill.position.set(6, 5, 4);
    scene.add(fill);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ map: paperTexture(), roughness: 0.92, color: "#f2ece2" }));
    floor.receiveShadow = true;
    floor.name = "floor";
    scene.add(floor);
    // origin marker: a small compass rose so you always know where X/Y are
    const rose = new THREE.Group();
    const arrow = (dir, color) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.025), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75 }));
      m.position.set(dir[0] * 0.25, dir[1] * 0.25, 0.002);
      m.rotation.z = Math.atan2(dir[1], dir[0]);
      rose.add(m);
    };
    arrow([1, 0], "#ff5b1f"); arrow([0, 1], "#2bb673");
    scene.add(rose);
    // the room footprint (walls/corners referred to in commands): dashed outline + low wall strips
    const pts = [[ROOM.minX, ROOM.minY], [ROOM.maxX, ROOM.minY], [ROOM.maxX, ROOM.maxY], [ROOM.minX, ROOM.maxY], [ROOM.minX, ROOM.minY]].map(([x, y]) => new THREE.Vector3(x, y, 0.003));
    const outline = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color: "#8a7a66", dashSize: 0.18, gapSize: 0.1, transparent: true, opacity: 0.8 }));
    outline.computeLineDistances();
    scene.add(outline);
    const wallMat = new THREE.MeshStandardMaterial({ color: "#e7e1d6", roughness: 0.9, transparent: true, opacity: 0.55 });
    const wall = (w, x, y, rot) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, 0.12), wallMat); m.position.set(x, y, 0.06); m.rotation.z = rot; m.receiveShadow = true; scene.add(m); };
    wall(ROOM.maxX - ROOM.minX, 0, ROOM.maxY + 0.02, 0);
    wall(ROOM.maxY - ROOM.minY, ROOM.minX - 0.02, 0, Math.PI / 2);
    wall(ROOM.maxY - ROOM.minY, ROOM.maxX + 0.02, 0, Math.PI / 2);
    const root = new THREE.Group();
    scene.add(root);
    const ghost = this.makeGhost();
    scene.add(ghost);
    return { scene, root, floor, ghost };
  }

  makeBench() {
    const scene = new THREE.Scene();
    scene.background = gradientTexture("#11151c", "#1c222b");
    scene.fog = new THREE.Fog("#161b23", 1.0, 2.6);
    scene.environment = this.envMap;
    scene.environmentIntensity = 0.42;
    scene.add(new THREE.HemisphereLight("#dfe8ff", "#2a2520", 0.6));
    const key = new THREE.DirectionalLight("#fff4e6", 1.8);
    key.position.set(-0.3, -0.3, 0.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -0.25, right: 0.25, top: 0.25, bottom: -0.25, near: 0.1, far: 1.5 });
    key.shadow.bias = -0.0002; key.shadow.normalBias = 0.0004; key.shadow.radius = 3;
    scene.add(key);
    const rim = new THREE.DirectionalLight("#ffb48a", 0.45);
    rim.position.set(0.4, 0.45, 0.25);
    scene.add(rim);
    const tex = esdTexture();
    tex.repeat.set(3, 2.2);
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.44), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9 }));
    mat.receiveShadow = true;
    mat.position.set(0, -0.025, 0);
    scene.add(mat);
    const desk = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), new THREE.MeshStandardMaterial({ color: "#151a21", roughness: 0.85 }));
    desk.position.z = -0.0005;
    desk.receiveShadow = true;
    scene.add(desk);
    const root = new THREE.Group();
    scene.add(root);
    // breadboard hover overlay: the connected strip glows, the hovered hole gets a ring
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: "#ff5b1f", transparent: true, opacity: 0.28, depthWrite: false }));
    strip.visible = false;
    strip.renderOrder = 10;
    scene.add(strip);
    const hole = new THREE.Mesh(new THREE.RingGeometry(0.0009, 0.0014, 24), new THREE.MeshBasicMaterial({ color: "#ffd166", transparent: true, depthWrite: false }));
    hole.visible = false;
    hole.renderOrder = 11;
    scene.add(hole);
    return { scene, root, strip, hole };
  }

  makeGhost() {
    const g = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.22, 48), new THREE.MeshBasicMaterial({ color: "#ff5b1f", transparent: true, opacity: 0.8, depthWrite: false }));
    g.visible = false;
    g.renderOrder = 5;
    return g;
  }

  setMode(mode, instant = false) {
    if (this.camera && this.mode && this.mode !== mode) this.camState[this.mode] = { pos: this.camera.position.toArray(), target: this.controls.target.toArray() };
    this.mode = mode;
    const w = this.worlds[mode];
    for (const p of [this.renderPass, this.hoverPass, this.selectPass]) { if ("scene" in p) p.scene = w.scene; if ("renderScene" in p) p.renderScene = w.scene; }
    const ecad = mode === "ecad";
    this.bloom.strength = ecad ? 0.9 : 0.25;
    this.bloom.threshold = ecad ? 1.6 : 0.98;
    this.bloom.radius = ecad ? 0.35 : 0.45;
    this.renderer.toneMappingExposure = ecad ? 1.0 : 1.05;
    this.camera.near = ecad ? 0.004 : 0.05;
    this.camera.far = ecad ? 20 : 120;
    this.camera.updateProjectionMatrix();
    this.controls.minDistance = ecad ? 0.03 : 0.5;
    this.controls.maxDistance = ecad ? 1.2 : 30;
    this.cube.setDark(ecad);
    const s = this.camState[mode];
    this.flyTo(s.pos, s.target, instant ? 0 : 0.7);
    this.hoverId = null;
    this.refreshLabels();
    this.updateOutlines();
  }

  // ---------------------------------------------------------------- sync: Room
  syncCad(objects, selectedId) {
    const items = this.items.cad;
    const root = this.worlds.cad.root;
    const seen = new Set();
    for (const obj of objects) {
      seen.add(obj.id);
      const sig = JSON.stringify([obj.type, obj.size, obj.color, obj.material]);
      let it = items.get(obj.id);
      if (!it || it.sig !== sig) {
        const { group, light } = buildCadObject(obj, CAD_CATALOG[obj.type]);
        const holder = new THREE.Group();
        holder.add(group);
        holder.userData.objectId = obj.id;
        if (light) {
          const pl = new THREE.PointLight(light.color, light.intensity, light.distance, 2);
          pl.position.set(...light.pos);
          pl.userData.flicker = light.flicker;
          holder.add(pl);
        }
        if (it) {
          holder.position.copy(it.holder.position);
          holder.rotation.copy(it.holder.rotation);
          root.remove(it.holder);
          disposeTree(it.holder);
        } else {
          // new objects grow up out of the floor
          holder.position.set(obj.position[0], obj.position[1], obj.position[2]);
          holder.rotation.z = obj.rotation || 0;
          holder.scale.set(1, 1, 0.02);
        }
        root.add(holder);
        it = { holder, sig };
        items.set(obj.id, it);
      }
      if (!(this.drag && this.drag.id === obj.id)) it.target = { pos: new THREE.Vector3(...obj.position), yaw: obj.rotation || 0 };
      it.obj = obj;
    }
    for (const [id, it] of items) if (!seen.has(id)) { root.remove(it.holder); disposeTree(it.holder); items.delete(id); }
    this.selectedId = selectedId;
    this.updateOutlines();
  }

  // ---------------------------------------------------------------- sync: Circuit
  syncEcad(design, layout, selectedId) {
    const items = this.items.ecad;
    const root = this.worlds.ecad.root;
    const seen = new Set();
    this.layout = layout;
    const parts = new Map(design.parts.map((p) => [p.id, p]));
    const put = (id, sig, build, pos, labelText, labelAt) => {
      seen.add(id);
      let it = items.get(id);
      if (!it || it.sig !== sig) {
        const g = build();
        const holder = new THREE.Group();
        holder.add(g);
        holder.userData.objectId = id;
        holder.position.set(...pos);
        const fresh = !it;
        if (it) { root.remove(it.holder); disposeTree(it.holder); }
        if (fresh && id !== "wires") holder.position.z += 0.015;
        root.add(holder);
        it = { holder, sig, model: g };
        items.set(id, it);
        if (labelText) {
          const div = document.createElement("div");
          div.className = "tag";
          div.textContent = labelText;
          const label = new CSS2DObject(div);
          label.position.set(...labelAt);
          holder.add(label);
          it.label = label;
        }
      }
      it.target = { pos: new THREE.Vector3(...pos), yaw: 0 };
      return it;
    };
    const ard = design.parts.find((p) => p.type === "arduino");
    const bb = design.parts.find((p) => p.type === "breadboard");
    const hasBB = Boolean(bb);
    if (ard) put(ard.id, "uno", () => buildArduino(ard.id), hasBB ? layout.arduino.position.map((v) => v * MM) : [0, 0, 0]);
    if (bb) put(bb.id, `bb${layout.rows}`, () => buildBreadboard(bb.id, layout.rows, layout.bbLength), layout.breadboard.position.map((v) => v * MM));
    for (const [pid, pl] of Object.entries(layout.parts)) {
      const p = parts.get(pid);
      if (!p) continue;
      const legsSig = pl.legs.map((l) => l.at.map((v) => v.toFixed(2)).join(",")).join("|");
      const top = (pl.legs[0]?.at[2] || 8.5) * MM;
      const cx = (pl.legs.reduce((s, l) => s + l.at[0], 0) / pl.legs.length) * MM;
      const cy = (pl.legs.reduce((s, l) => s + l.at[1], 0) / pl.legs.length) * MM;
      if (pl.kind === "resistor") put(pid, `r${legsSig}${p.attrs.value}`, () => buildResistor(pid, pl, p.attrs.value), [0, 0, 0], `${p.name} ${formatOhms(p.attrs.value)}`, [cx, cy - 0.001, top + 0.008]);
      else if (pl.kind === "led") put(pid, `l${legsSig}${p.attrs.color}${p.attrs.reversed}`, () => buildLed(pid, pl, p.attrs.color, p.attrs.reversed), [0, 0, 0], p.name, [cx, cy + 0.002, top + 0.019]);
      else if (pl.kind === "button") put(pid, `b${legsSig}`, () => buildButton(pid, pl), [0, 0, 0], p.name, [cx, cy, top + 0.009]);
      else if (pl.kind === "buzzer") put(pid, `z${legsSig}`, () => buildBuzzer(pid, pl), [0, 0, 0], p.name, [cx, cy, top + 0.014]);
      else if (pl.kind === "pot") put(pid, `p${legsSig}`, () => buildPot(pid, pl), [0, 0, 0], p.name, [cx, cy - 0.003, top + 0.012]);
    }
    if (layout.wires.length) put("wires", JSON.stringify(layout.wires.map((w) => [w.from, w.to, w.color])), () => buildWires(layout.wires), [0, 0, 0]);
    for (const [id, it] of items) if (!seen.has(id)) { root.remove(it.holder); disposeTree(it.holder); items.delete(id); }
    this.selectedId = selectedId;
    this.refreshLabels();
    this.updateOutlines();
  }

  setSimVisuals(v) { this.sim = v; }

  setLabels(on) { this.labelsOn = on; this.refreshLabels(); }

  refreshLabels() {
    for (const [m, items] of Object.entries(this.items)) for (const it of items.values()) {
      if (!it.label) continue;
      const v = this.labelsOn && this.mode === m;
      it.label.visible = v;
      it.label.element.style.display = v ? "" : "none";
    }
  }

  setTurntable(on) { this.controls.autoRotate = on; }

  updateOutlines() {
    const items = this.items[this.mode || "cad"];
    const sel = this.selectedId && items.get(this.selectedId);
    const hov = this.hoverId && this.hoverId !== this.selectedId && this.hoverId !== "wires" && items.get(this.hoverId);
    this.selectPass.selectedObjects = sel ? [sel.holder] : [];
    this.hoverPass.selectedObjects = hov ? [hov.holder] : [];
  }

  // Breadboard hover overlay, rect in breadboard millimetres.
  setStrip(rect, hole) {
    const w = this.worlds.ecad;
    if (!rect) { w.strip.visible = false; w.hole.visible = false; return; }
    w.strip.visible = true;
    w.strip.scale.set((rect.x1 - rect.x0) * MM, (rect.y1 - rect.y0) * MM, 1);
    w.strip.position.set(((rect.x0 + rect.x1) / 2) * MM, ((rect.y0 + rect.y1) / 2) * MM, 8.56 * MM);
    w.hole.visible = Boolean(hole);
    if (hole) w.hole.position.set(hole[0] * MM, hole[1] * MM, 8.58 * MM);
  }

  // ---------------------------------------------------------------- camera
  flyTo(pos, target, seconds = 0.8) {
    if (!seconds) {
      this.camera.position.set(...pos);
      this.controls.target.set(...target);
      this.controls.update();
      this.camTween = null;
      return;
    }
    this.camTween = { fromPos: this.camera.position.clone(), fromTarget: this.controls.target.clone(), toPos: new THREE.Vector3(...pos), toTarget: new THREE.Vector3(...target), t: 0, dur: seconds };
  }

  boundsOf(ids) {
    const box = new THREE.Box3();
    const items = this.items[this.mode];
    const list = ids && ids.length ? ids.map((id) => items.get(id)).filter(Boolean) : [...items.values()];
    for (const it of list) {
      it.holder.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(it.holder);
      if (it.target) b.translate(it.target.pos.clone().sub(it.holder.position));
      if (!b.isEmpty()) box.union(b);
    }
    return box;
  }

  fit(ids, factor = 1) {
    const box = this.boundsOf(ids);
    if (box.isEmpty()) { const v = HOME[this.mode]; this.flyTo(v.pos, v.target); return; }
    const center = box.getCenter(new THREE.Vector3());
    const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, this.mode === "ecad" ? 0.025 : 0.35);
    const dist = (radius / Math.sin((this.camera.fov * Math.PI) / 360)) * 1.08 * factor;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.z < 0.35) { dir.z = 0.6; dir.normalize(); }
    this.flyTo(center.clone().add(dir.multiplyScalar(dist)).toArray(), center.toArray());
  }

  view(name) {
    const t = this.controls.target.clone();
    const d = Math.max(this.camera.position.distanceTo(t), this.mode === "ecad" ? 0.12 : 3);
    const at = (x, y, z) => this.flyTo([t.x + x * d, t.y + y * d, t.z + z * d], t.toArray());
    switch (name) {
      case "top": return at(0, -0.001, 1);
      case "bottom": return at(0, -0.3, 0.95);
      case "front": return at(0, -1, 0.12);
      case "back": return at(0, 1, 0.12);
      case "left": return at(-1, 0, 0.12);
      case "right": return at(1, 0, 0.12);
      case "home": { const v = HOME[this.mode]; return this.flyTo(v.pos, v.target); }
      case "in": return this.flyTo(t.clone().add(this.camera.position.clone().sub(t).multiplyScalar(0.6)).toArray(), t.toArray());
      case "out": return this.flyTo(t.clone().add(this.camera.position.clone().sub(t).multiplyScalar(1.6)).toArray(), t.toArray());
      case "iso": return at(0.55, -0.7, 0.45);
      default: return this.fit();
    }
  }

  // ---------------------------------------------------------------- picking
  ndc(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }

  // What is under a screen point: { id, wireId, point:[x,y,z] (world m) } or a floor/bench point.
  pickAt(clientX, clientY, exclude = null) {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const hits = ray.intersectObject(this.worlds[this.mode].root, true);
    for (const h of hits) {
      let n = h.object;
      let wireId = n.userData.wireId || null;
      while (n && !n.userData.objectId) n = n.parent;
      if (!n) continue;
      if (exclude && exclude.has(n.userData.objectId)) continue;
      return { id: n.userData.objectId, wireId, point: h.point.toArray(), normal: h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld).toArray() : [0, 0, 1] };
    }
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
    const p = new THREE.Vector3();
    if (ray.ray.intersectPlane(plane, p)) return { id: null, point: p.toArray() };
    return null;
  }

  bindPointer() {
    const el = this.renderer.domElement;
    let down = null;
    let pressed = null;
    let lastHover = 0;
    const descendantsOf = (id) => {
      const out = new Set([id]);
      let grew = true;
      const objs = [...this.items.cad.values()].map((it) => it.obj).filter(Boolean);
      while (grew) { grew = false; for (const o of objs) if (o.support && out.has(o.support.id) && !out.has(o.id)) { out.add(o.id); grew = true; } }
      return out;
    };

    el.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      down = { x: e.clientX, y: e.clientY, t: performance.now() };
      const hit = this.pickAt(e.clientX, e.clientY);
      if (this.mode === "ecad" && hit?.id && this.h.isButton?.(hit.id)) {
        pressed = hit.id; this.h.onPress?.(hit.id, true); this.controls.enabled = false; return;
      }
      // Room: grabbing the selected object starts a drag
      if (this.mode === "cad" && hit?.id && hit.id === this.selectedId) {
        const it = this.items.cad.get(hit.id);
        if (!it) return;
        this.controls.enabled = false;
        const z0 = it.holder.position.z;
        this.drag = { id: hit.id, it, start: it.holder.position.clone(), grab: new THREE.Vector3(...hit.point).sub(it.holder.position), z0, exclude: descendantsOf(hit.id), moved: false };
        el.setPointerCapture(e.pointerId);
      }
    });

    el.addEventListener("pointermove", (e) => {
      if (this.drag) {
        const d = this.drag;
        const ray = new THREE.Raycaster();
        ray.setFromCamera(this.ndc(e.clientX, e.clientY), this.camera);
        const under = this.pickAt(e.clientX, e.clientY, d.exclude);
        // follow the surface under the cursor (another object's top) or the floor
        let z = 0;
        let target = null;
        if (under?.id && under.normal[2] > 0.7) { z = under.point[2]; target = under.id; }
        const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -z);
        const p = new THREE.Vector3();
        if (!ray.ray.intersectPlane(plane, p)) return;
        const pos = new THREE.Vector3(p.x - d.grab.x, p.y - d.grab.y, z);
        d.moved = d.moved || pos.distanceTo(d.start) > 0.01;
        d.it.target = { pos, yaw: d.it.holder.rotation.z };
        d.dropOn = target;
        d.point = [pos.x, pos.y];
        const ghost = this.worlds.cad.ghost;
        ghost.visible = true;
        ghost.position.set(pos.x, pos.y, z + 0.003);
        this.h.onHover?.({ id: d.id, dragging: true, dropOn: target, x: e.clientX, y: e.clientY });
        return;
      }
      if (down) return;
      const now = performance.now();
      if (now - lastHover < 40) return;
      lastHover = now;
      const hit = this.pickAt(e.clientX, e.clientY);
      const id = hit?.id || null;
      if (id !== this.hoverId) { this.hoverId = id; this.updateOutlines(); }
      el.style.cursor = id ? (this.mode === "ecad" && this.h.isButton?.(id) ? "pointer" : id === this.selectedId && this.mode === "cad" ? "grab" : "pointer") : "";
      this.h.onHover?.(hit && hit.id ? { ...hit, x: e.clientX, y: e.clientY } : null);
    });

    el.addEventListener("pointerleave", () => { if (!this.drag) { this.hoverId = null; this.updateOutlines(); this.h.onHover?.(null); } });

    const finish = (e) => {
      if (pressed) { this.h.onPress?.(pressed, false); pressed = null; this.controls.enabled = true; }
      if (this.drag) {
        const d = this.drag;
        this.drag = null;
        this.controls.enabled = true;
        this.worlds.cad.ghost.visible = false;
        this.h.onHover?.(null);
        if (d.moved) { this.h.onDragEnd?.(d.id, d.point, d.dropOn); down = null; return; }
      }
      if (!down || e.button !== 0) { down = null; return; }
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 5) return;
      const hit = this.pickAt(e.clientX, e.clientY);
      this.h.onSelect?.(hit?.id || null);
    };
    el.addEventListener("pointerup", finish);
    el.addEventListener("dblclick", (e) => {
      const hit = this.pickAt(e.clientX, e.clientY);
      if (hit?.id && hit.id !== "wires") this.fit([hit.id], 0.9); else this.fit();
    });
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.labelRenderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------------------------------------------------------------- frame
  frame() {
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    if (this.camTween) {
      const tw = this.camTween;
      tw.t += dt / tw.dur;
      const k = tw.t >= 1 ? 1 : 1 - Math.pow(1 - tw.t, 3);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (tw.t >= 1) this.camTween = null;
    }
    this.controls.update();
    for (const it of this.items[this.mode].values()) {
      if (!it.target) continue;
      const h = it.holder;
      h.position.lerp(it.target.pos, ease(this.drag?.it === it ? 30 : 14, dt));
      let dyaw = it.target.yaw - h.rotation.z;
      dyaw = Math.atan2(Math.sin(dyaw), Math.cos(dyaw));
      h.rotation.z += dyaw * ease(12, dt);
      if (h.scale.z < 1) { h.scale.z = Math.min(1, h.scale.z + (1 - h.scale.z) * ease(9, dt) + 0.004); }
    }
    if (this.mode === "cad") this.worlds.cad.root.traverse((n) => { if (n.isPointLight && n.userData.flicker) n.intensity = 0.42 + Math.sin(t * 13) * 0.05 + Math.random() * 0.05; });
    else this.applySim(t);
    this.composer.render();
    this.labelRenderer.render(this.worlds[this.mode].scene, this.camera);
    this.cube.render();
  }

  applySim(t) {
    const s = this.sim || {};
    for (const [id, it] of this.items.ecad) {
      const u = it.model?.userData;
      if (!u) continue;
      if (u.led) {
        const b = Math.max(0, Math.min(1.4, s.leds?.[id] ?? 0));
        const burnt = s.burnt?.[id];
        u.led.epoxy.emissiveIntensity = burnt ? 0 : b * 7;
        u.led.glow.material.opacity = burnt ? 0 : Math.min(1, b * 0.95);
        const sc = 8 + b * 12;
        u.led.glow.scale.set(sc, sc, 1);
        u.led.light.intensity = burnt ? 0 : b * 0.00035;
      }
      if (u.button) u.button.cap.position.z = u.button.rest - (s.buttons?.[id] ? 0.7 : 0);
      if (u.pot && s.pots?.[id] != null) u.pot.rotor.rotation.z = (0.5 - s.pots[id]) * Math.PI * 1.5;
      if (u.buzzer) {
        const on = s.buzzers?.[id];
        u.buzzer.rings.forEach((ring, i) => {
          const ph = (t * 2.2 + i / 3) % 1;
          ring.material.opacity = on ? (1 - ph) * 0.8 : 0;
          ring.scale.setScalar(on ? 0.6 + ph * 1.4 : 1);
        });
      }
      const L = it.model?.getObjectByName?.("LED_L");
      if (L) L.material.emissiveIntensity = s.d13 ? 6 : 0;
      const ON = it.model?.getObjectByName?.("LED_ON");
      if (ON) ON.material.emissiveIntensity = s.power ? 4 : 0;
    }
  }

  exportRoot() { return this.worlds[this.mode].root; }

  screenshot() {
    this.composer.render();
    return this.renderer.domElement.toDataURL("image/png");
  }
}

function disposeTree(node) {
  node.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.isCSS2DObject) n.element.remove();
  });
}
