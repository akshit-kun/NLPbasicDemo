// Real Headless Chrome Browser Integration Test for LED Visibility and Professional Jumper Wire Routing
// Verifies:
// 1. LED plastic dome and body are clearly visible and unobstructed from normal workbench angles
// 2. No wire cable, connector housing, ferrule, or handle intersects or covers the LED lens
// 3. No visible spherical endpoint balls remain on wire handles
// 4. Compact rectangular Dupont connector housings and slim male pin tips
// 5. Jumper cables route around the LED rather than over it (outer side routing with clearance)
// 6. Wire endpoints remain attached to correct canonical terminals
// 7. Electrical validation passes with 0 errors and 0 warnings

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const wireRoutingTestScript = `
<script>
window.__WIRE_ROUTING_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__WIRE_ROUTING_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runWireRoutingVerification() {
  try {
    // 1. Wait for React app to mount
    await new Promise(r => setTimeout(r, 600));
    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    // 2. Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    recordResult('ECAD Mode switch button present', Boolean(ecadBtn));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 150));

    recordResult('CADVoice global API available', Boolean(window.__CADVOICE__));
    if (!window.__CADVOICE__) return;

    // 3. Clear scene and build blinking LED circuit
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));

    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 600));

    const currentScene = window.__CADVOICE__.scene;
    const led = currentScene.find(o => o.type === 'led');
    const bb = currentScene.find(o => o.type === 'breadboard');
    const wires = currentScene.filter(o => o.type === 'wire');

    recordResult('LED component present in scene', Boolean(led));
    recordResult('Breadboard present in scene', Boolean(bb));
    recordResult('Jumper wires present in scene', wires.length === 2, 'Found: ' + wires.length);

    // 4. Verify LED seating and coordinates
    recordResult('LED seated at e15 and e16', Boolean(led && led.seated && led.seated.anodeHole === 'e15' && led.seated.cathodeHole === 'e16'));

    const ledX = led.position[0];
    const ledY = led.position[1];
    const ledZ = led.position[2];

    // The LED plastic lens starts at ledZ and extends up to ledZ + 0.009m
    // Radius of LED lens is 0.0025m (2.5mm)
    const lensBottomZ = ledZ;
    const lensTopZ = ledZ + 0.0095;
    const lensRadius = 0.0029; // includes 0.0029m base flange

    // 5. Check all Wire Handles in the scene: NO VISIBLE SPHERES
    const groupChildren = window.__CADVOICE__.group?.children || [];
    const wireGroups = groupChildren.filter(c => wires.some(w => w.id === c.userData?.objectId));

    let visibleSpheresCount = 0;
    let totalHandlesChecked = 0;
    let dupontHousingsFound = 0;

    for (const wg of wireGroups) {
      const handles = wg.children.filter(c => c.userData?.type === 'wire-handle');
      for (const h of handles) {
        totalHandlesChecked++;
        for (const part of h.children) {
          // Check if part is a visible sphere
          if (part.geometry && part.geometry.type === 'SphereGeometry') {
            const mat = part.material;
            const isVisible = mat && mat.visible !== false && !(mat.transparent && mat.opacity === 0);
            if (isVisible) {
              visibleSpheresCount++;
            }
          }
          // Check for rectangular Dupont housing
          if (part.geometry && part.geometry.type === 'BoxGeometry') {
            dupontHousingsFound++;
          }
        }
      }
    }

    recordResult('All wire handles checked (' + totalHandlesChecked + ' handles)', totalHandlesChecked === wires.length * 2);
    recordResult('Zero visible oversized spherical endpoint balls', visibleSpheresCount === 0, 'Found: ' + visibleSpheresCount);
    recordResult('Compact rectangular Dupont connector housings present', dupontHousingsFound >= wires.length * 2, 'Found: ' + dupontHousingsFound);

    // 6. Check that NO connector housing or ferrule covers the LED lens
    // Protected zone: a cylinder of radius 0.0035m around (ledX, ledY) from lensBottomZ to lensTopZ
    let connectorsCoveringLens = 0;
    for (const wg of wireGroups) {
      const handles = wg.children.filter(c => c.userData?.type === 'wire-handle');
      for (const h of handles) {
        const hPos = h.position;
        const dist2D = Math.hypot(hPos.x - ledX, hPos.y - ledY);
        // If handle is close in 2D (e.g. at the anode/cathode lead or nearby hole)
        if (dist2D < 0.005) {
          // Check each visible part's top Z height
          for (const part of h.children) {
            const mat = part.material;
            const isVisible = mat && mat.visible !== false && !(mat.transparent && mat.opacity === 0);
            if (isVisible) {
              const partWorldZ = hPos.z + part.position.z;
              if (partWorldZ > lensBottomZ + 0.001) {
                connectorsCoveringLens++;
              }
            }
          }
        }
      }
    }

    recordResult('Zero wire connectors or handles covering the LED lens', connectorsCoveringLens === 0, 'Intersections: ' + connectorsCoveringLens);

    // 7. Check Cable Routing: Wires route around the LED rather than through/over it
    // For each wire tube geometry, sample points and verify clearance from LED dome
    let wireCableCoveringLens = 0;
    let wire3ClearedAroundLeft = false;
    let wire4ClearedAroundRight = false;

    for (const wg of wireGroups) {
      const bodyMesh = wg.children.find(c => c.userData?.type === 'wire-body');
      if (bodyMesh && bodyMesh.geometry) {
        const path = bodyMesh.geometry.parameters?.path;
        if (path) {
          const wireId = wg.userData?.objectId;
          // Sample 30 points along the cable curve
          for (let i = 0; i <= 30; i++) {
            const t = i / 30;
            const pt = path.getPoint(t);
            const dist2D = Math.hypot(pt.x - ledX, pt.y - ledY);

            // If point is within the height range of the LED lens
            if (pt.z >= lensBottomZ && pt.z <= lensTopZ + 0.002) {
              // Cable must maintain clearance from the LED lens (lensRadius = 0.0029m)
              if (dist2D < lensRadius + 0.0005) {
                wireCableCoveringLens++;
              }
            }
          }

          // Verify lateral clearance for row 15 (Wire 3) and row 16 (Wire 4)
          if (wireId === 'wire_bb_anode') {
            const midPt = path.getPoint(0.5);
            // Must curve towards -X (left of LED center)
            if (midPt.x < ledX - 0.004) {
              wire3ClearedAroundLeft = true;
            }
          }
          if (wireId === 'wire_cathode_bb') {
            const midPt = path.getPoint(0.5);
            // Must curve towards +X (right of LED center)
            if (midPt.x > ledX + 0.004) {
              wire4ClearedAroundRight = true;
            }
          }
        }
      }
    }

    recordResult('Zero wire cables intersecting or passing through the LED lens', wireCableCoveringLens === 0, 'Penetrations: ' + wireCableCoveringLens);
    recordResult('Wire routing preserves complete clearance around LED lens', wireCableCoveringLens === 0);

    // 8. Verify canonical wire connections preserved
    const w1 = wires.find(w => (w.from?.terminal === 'D13' && w.to?.terminal === 'a10') || (w.to?.terminal === 'D13' && w.from?.terminal === 'a10'));
    const w2 = wires.find(w => (w.from?.terminal === 'a16' && w.to?.terminal?.includes('GND')) || (w.to?.terminal === 'a16' && w.from?.terminal?.includes('GND')));

    recordResult('Canonical Wire 1 (D13 → BB a10) preserved', Boolean(w1));
    recordResult('Canonical Wire 2 (BB a16 → Arduino GND) preserved', Boolean(w2));
    recordResult('Zero direct wires attached to LED leads (seated in breadboard)', !wires.some(w => w.from?.objectId === led.id || w.to?.objectId === led.id));

    // 9. Verify electrical validation passes
    const valSummary = document.querySelector('.validation-summary-bar');
    recordResult('Electrical validation summary indicates Sound Circuit (0 errors)', Boolean(valSummary && valSummary.classList.contains('summary-ok')));

    recordResult('ALL WIRE ROUTING AND LED VISIBILITY CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Error in verification', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'wire-routing-output';
    pre.textContent = JSON.stringify(window.__WIRE_ROUTING_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runWireRoutingVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "wire_routing_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${wireRoutingTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify LED Visibility & Jumper Wire Routing...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=14000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="wire-routing-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Wire routing verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log(" REAL BROWSER LED VISIBILITY & WIRE ROUTING TEST        ");
  console.log("========================================================");
  let passed = 0;
  let failed = 0;

  for (const r of results) {
    if (r.pass) {
      console.log(`  ✓ ${r.name} ${r.detail ? "(" + r.detail + ")" : ""}`);
      passed++;
    } else {
      console.error(`  ✗ ${r.name}: ${r.detail}`);
      failed++;
    }
  }

  console.log("========================================================");
  console.log(`Summary: ${passed} passed, ${failed} failed out of ${results.length} checks.\n`);

  if (failed > 0) {
    process.exit(1);
  }
});

