// A small orientation cube in the corner of the viewport. It mirrors the main camera's
// orientation; clicking a face flies the camera to that view, dragging it orbits.
import * as THREE from "three";

const FACES = [
  { name: "RIGHT", normal: [1, 0, 0] },
  { name: "LEFT", normal: [-1, 0, 0] },
  { name: "BACK", normal: [0, 1, 0] },
  { name: "FRONT", normal: [0, -1, 0] },
  { name: "TOP", normal: [0, 0, 1] },
  { name: "BOTTOM", normal: [0, 0, -1] },
];

function faceTexture(label, dark) {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = dark ? "#1b2230" : "#fbfaf7";
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = dark ? "#3a4558" : "#d9d4ca";
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 246);
  g.fillStyle = dark ? "#e8ecf3" : "#1c1c1c";
  g.font = "600 46px 'Space Grotesk', system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(label, 128, 132);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class ViewCube {
  constructor(container, mainCamera, controls, onPick) {
    this.mainCamera = mainCamera;
    this.controls = controls;
    this.onPick = onPick;
    this.size = 96;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(this.size, this.size);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.dom = this.renderer.domElement;
    this.dom.className = "viewcube";
    container.appendChild(this.dom);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, 0.1, 10);
    this.camera.up.set(0, 0, 1);
    this.scene.add(new THREE.AmbientLight("#ffffff", 2.2));
    this.dark = false;
    this.build();
    this.hover = null;
    this.bind();
  }

  build() {
    if (this.cube) this.scene.remove(this.cube);
    const order = ["RIGHT", "LEFT", "BACK", "FRONT", "TOP", "BOTTOM"]; // BoxGeometry face order: +x -x +y -y +z -z
    this.materials = order.map((n) => new THREE.MeshBasicMaterial({ map: faceTexture(n, this.dark) }));
    this.cube = new THREE.Mesh(new THREE.BoxGeometry(1.8, 1.8, 1.8), this.materials);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(this.cube.geometry), new THREE.LineBasicMaterial({ color: this.dark ? "#5b6a82" : "#b9b2a5" }));
    this.cube.add(edges);
    // axis tick on the floor corner
    const axes = new THREE.Group();
    const mk = (dir, color) => {
      const geo = new THREE.CylinderGeometry(0.035, 0.035, 0.9, 8);
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color }));
      const v = new THREE.Vector3(...dir);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
      m.position.copy(v.multiplyScalar(0.45)).add(new THREE.Vector3(-0.95, -0.95, -0.95));
      axes.add(m);
    };
    mk([1, 0, 0], "#ff5b1f"); mk([0, 1, 0], "#2bb673"); mk([0, 0, 1], "#3d6cff");
    this.cube.add(axes);
    this.scene.add(this.cube);
  }

  setDark(dark) {
    if (dark === this.dark) return;
    this.dark = dark;
    this.build();
  }

  bind() {
    const ray = new THREE.Raycaster();
    const faceAt = (e) => {
      const r = this.dom.getBoundingClientRect();
      const p = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(p, this.camera);
      const hit = ray.intersectObject(this.cube, false)[0];
      return hit ? FACES[Math.floor(hit.faceIndex / 2)] : null;
    };
    let drag = null;
    this.dom.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, moved: false }; this.dom.setPointerCapture(e.pointerId); });
    this.dom.addEventListener("pointermove", (e) => {
      if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
        if (drag.moved) {
          const target = this.controls.target;
          const off = this.mainCamera.position.clone().sub(target);
          const sph = new THREE.Spherical().setFromVector3(new THREE.Vector3(off.x, off.z, -off.y));
          sph.theta -= dx * 0.012;
          sph.phi = Math.min(Math.PI - 0.05, Math.max(0.05, sph.phi - dy * 0.012));
          const v = new THREE.Vector3().setFromSpherical(sph);
          this.mainCamera.position.copy(target).add(new THREE.Vector3(v.x, -v.z, v.y));
          this.mainCamera.lookAt(target);
          drag.x = e.clientX; drag.y = e.clientY;
        }
        return;
      }
      const f = faceAt(e);
      this.hover = f ? f.name : null;
      this.materials.forEach((m, i) => m.color.set(["RIGHT", "LEFT", "BACK", "FRONT", "TOP", "BOTTOM"][i] === this.hover ? "#ffd3c2" : "#ffffff"));
      this.dom.style.cursor = f ? "pointer" : "grab";
    });
    this.dom.addEventListener("pointerup", (e) => {
      const wasDrag = drag?.moved;
      drag = null;
      if (wasDrag) return;
      const f = faceAt(e);
      if (f) this.onPick(f.name.toLowerCase(), f.normal);
    });
    this.dom.addEventListener("pointerleave", () => { this.hover = null; this.materials.forEach((m) => m.color.set("#ffffff")); });
  }

  render() {
    const dir = this.mainCamera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(dir.multiplyScalar(4));
    this.camera.lookAt(0, 0, 0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() { this.renderer.dispose(); this.dom.remove(); }
}
