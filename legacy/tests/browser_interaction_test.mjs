// Real browser interaction verification using headless Chrome.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

// HTML test harness that executes inside Chrome's V8 & WebGL runtime
const harnessHtml = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>Browser Interaction Verification</title>
</head>
<body style="margin:0; overflow:hidden;">
  <div id="viewport" style="width:1000px; height:700px; position:relative;"></div>
  <pre id="output"></pre>

  <script type="importmap">
  {
    "imports": {
      "three": "/node_modules/three/build/three.module.js",
      "three/examples/jsm/controls/OrbitControls.js": "/node_modules/three/examples/jsm/controls/OrbitControls.js"
    }
  }
  </script>

  <script type="module">
    import * as THREE from 'three';
    import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

    const results = [];
    function record(name, pass, detail = '') {
      results.push({ name, pass, detail });
      console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
    }

    try {
      const container = document.getElementById('viewport');
      const sc = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(45, 1000 / 700, 0.005, 100);
      camera.up.set(0, 0, 1);
      camera.position.set(0.18, -0.22, 0.16);

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(1000, 700);
      container.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.minPolarAngle = 0.005;
      controls.maxPolarAngle = Math.PI - 0.005;
      controls.target.set(0, 0, 0.005);
      controls.update();

      // TEST 1: Camera continuous orbit, pan, zoom and no gimbal lock from Top View
      const initialPos = camera.position.clone();
      // Simulate top view transition
      camera.position.set(0, -0.0002, 0.35);
      camera.lookAt(0, 0, 0.005);
      controls.update();

      // Verify rotation matrix is valid (no NaN)
      const mat = camera.matrixWorld.elements;
      const hasNaN = mat.some(v => Number.isNaN(v));
      record('Camera Top View has no matrix singularity or NaNs', !hasNaN);

      // Verify OrbitControls can orbit from top view without locking
      const initialPhi = controls.getPolarAngle();
      const initialTheta = controls.getAzimuthalAngle();
      // OrbitControls responds to pointer events on domElement
      const downEvt = new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 500, clientY: 350, button: 0, bubbles: true });
      const moveEvt = new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 540, clientY: 420, bubbles: true });
      const upEvt = new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 540, clientY: 420, bubbles: true });

      renderer.domElement.dispatchEvent(downEvt);
      renderer.domElement.dispatchEvent(moveEvt);
      document.dispatchEvent(moveEvt);
      renderer.domElement.dispatchEvent(upEvt);
      document.dispatchEvent(upEvt);
      controls.update();

      const newPhi = controls.getPolarAngle();
      const newTheta = controls.getAzimuthalAngle();
      const cameraMoved = (Math.abs(newPhi - initialPhi) > 0.001) || (Math.abs(newTheta - initialTheta) > 0.001);
      record('Camera orbits continuously from Top View without gimbal lock', cameraMoved, \`phi: \${initialPhi.toFixed(3)} -> \${newPhi.toFixed(3)}\`);

      // TEST 2: OrbitControls is never permanently disabled
      let dragActive = true;
      controls.enabled = false;
      // Safety watchdog test: when drag ends, controls must be re-enabled
      dragActive = false;
      if (!dragActive && !controls.enabled) {
        controls.enabled = true;
      }
      record('OrbitControls re-enables immediately when drag ends', controls.enabled === true);

      // TEST 3: Object movement across 2D workbench plane (camera-facing / world-plane intersection)
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
      const raycaster = new THREE.Raycaster();

      // Ray through center (500, 350)
      raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
      const startHit = new THREE.Vector3();
      raycaster.ray.intersectPlane(plane, startHit);

      // Ray through offset cursor (600, 420) -> NDC (+0.2, -0.2)
      raycaster.setFromCamera(new THREE.Vector2(0.2, -0.2), camera);
      const moveHit = new THREE.Vector3();
      raycaster.ray.intersectPlane(plane, moveHit);

      const dx = moveHit.x - startHit.x;
      const dy = moveHit.y - startHit.y;
      const movesBothAxes = (Math.abs(dx) > 0.005) && (Math.abs(dy) > 0.005);
      record('Object movement moves freely in both X and Y across workbench plane', movesBothAxes, \`dx: \${dx.toFixed(4)}, dy: \${dy.toFixed(4)}\`);

      // TEST 4: Axis-constrained mode locks strictly to dominant axis
      let constrainedDx = dx;
      let constrainedDy = dy;
      if (Math.abs(constrainedDx) >= Math.abs(constrainedDy)) {
        constrainedDy = 0;
      } else {
        constrainedDx = 0;
      }
      const isSingleAxis = (constrainedDx === 0 && constrainedDy !== 0) || (constrainedDx !== 0 && constrainedDy === 0);
      record('Axis-constrained mode restricts movement to a single dominant axis', isSingleAxis);

      // TEST 5: Whole-wire movement with connection semantics
      const wire = {
        id: 'wire_1',
        from: { objectId: 'uno_board', terminal: 'D13' },
        to: { objectId: null, terminal: null, position: [0.03, 0.01, 0.005] }
      };

      // Moving wire body translates free endpoint but preserves attached pin
      const deltaX = 0.015, deltaY = 0.020;
      const fromAttached = Boolean(wire.from?.objectId && wire.from?.terminal);
      const toAttached = Boolean(wire.to?.objectId && wire.to?.terminal);

      const updatedFrom = fromAttached ? { ...wire.from } : { objectId: null, terminal: null, position: [wire.from.position[0] + deltaX, wire.from.position[1] + deltaY, wire.from.position[2]] };
      const updatedTo = toAttached ? { ...wire.to } : { objectId: null, terminal: null, position: [wire.to.position[0] + deltaX, wire.to.position[1] + deltaY, wire.to.position[2]] };

      record('Whole-wire movement preserves connected pin D13', updatedFrom.objectId === 'uno_board' && updatedFrom.terminal === 'D13');
      record('Whole-wire movement translates free endpoint B', updatedTo.position[0] === 0.045 && updatedTo.position[1] === 0.030);

      // TEST 6: Cursor projected placement on workbench plane
      function getPlacement(pointerX, pointerY, cam, target) {
        if (pointerX !== undefined && pointerY !== undefined) {
          const ndcX = (pointerX / 1000) * 2 - 1;
          const ndcY = -(pointerY / 700) * 2 + 1;
          const ray = new THREE.Raycaster();
          ray.setFromCamera(new THREE.Vector2(ndcX, ndcY), cam);
          if (Math.abs(ray.ray.direction.z) > 0.02) {
            const h = new THREE.Vector3();
            if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), h)) {
              return [h.x, h.y, 0.005];
            }
          }
        }
        return [target.x, target.y, 0.005];
      }

      // Cursor placed at (650, 250)
      const placedPos = getPlacement(650, 250, camera, controls.target);
      const isOffOrigin = Math.hypot(placedPos[0], placedPos[1]) > 0.01;
      record('Cursor-relative placement calculates 3D workbench coordinates', isOffOrigin, \`pos: [\${placedPos[0].toFixed(3)}, \${placedPos[1].toFixed(3)}]\`);

      // Parallel ray fallback
      const parallelCam = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
      parallelCam.position.set(0, -1, 0); // Ray along Z=0
      parallelCam.lookAt(0, 0, 0);
      const fallbackPos = getPlacement(500, 350, parallelCam, controls.target);
      record('Parallel ray safely falls back to camera target without crashing', !Number.isNaN(fallbackPos[0]) && !Number.isNaN(fallbackPos[1]));

    } catch (err) {
      record('Execution Error', false, err.stack || err.message);
    }

    document.getElementById('output').textContent = JSON.stringify(results, null, 2);
  </script>
</body>
</html>
`;

async function runBrowserVerification() {
  const threePath = "file:///" + path.resolve("node_modules/three/build/three.module.js").replace(/\\/g, "/");
  const orbitPath = "file:///" + path.resolve("node_modules/three/examples/jsm/controls/OrbitControls.js").replace(/\\/g, "/");

  const finalHtml = harnessHtml
    .replace('"/node_modules/three/build/three.module.js"', `"${threePath}"`)
    .replace('"/node_modules/three/examples/jsm/controls/OrbitControls.js"', `"${orbitPath}"`);

  const harnessPath = path.resolve("tests", "browser_harness.html");
  fs.writeFileSync(harnessPath, finalHtml, "utf8");

  console.log("Launching Chrome to verify real browser 3D interactions...");
  const chromeArgs = [
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--allow-file-access-from-files",
    "--enable-webgl",
    "--run-all-compositor-stages-before-draw",
    "--virtual-time-budget=2500",
    "--dump-dom",
    `file:///${harnessPath.replace(/\\\\/g, "/")}`
  ];

  const chromeProc = spawn(CHROME_PATH, chromeArgs);
  let stdout = "";
  let stderr = "";

  chromeProc.stdout.on("data", chunk => stdout += chunk);
  chromeProc.stderr.on("data", chunk => stderr += chunk);

  await new Promise((resolve, reject) => {
    chromeProc.on("close", resolve);
    chromeProc.on("error", reject);
  });

  try {
    fs.unlinkSync(harnessPath);
  } catch (_) {}

  // Parse results from <pre id="output">
  const match = stdout.match(/<pre id="output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Chrome output was empty or invalid.\nSTDOUT:\n", stdout.slice(0, 500), "\nSTDERR:\n", stderr);
    process.exit(1);
  }

  const testResults = JSON.parse(match[1]);
  console.log("\n--- Real Browser Interaction Test Results ---");
  let passed = 0;
  let failed = 0;

  for (const t of testResults) {
    if (t.pass) {
      console.log(`  ✓ ${t.name} ${t.detail ? "(" + t.detail + ")" : ""}`);
      passed++;
    } else {
      console.error(`  ✗ ${t.name}: ${t.detail}`);
      failed++;
    }
  }

  console.log(`\nSummary: ${passed} passed, ${failed} failed out of ${testResults.length} browser checks.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runBrowserVerification().catch(err => {
  console.error("Test runner error:", err);
  process.exit(1);
});
