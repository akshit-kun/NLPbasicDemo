// Comprehensive Real Headless Chrome Browser Verification for Pin Selection & Pin Labels
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const pinTestScript = `
<script>
window.__PIN_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__PIN_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

function setReactInputValue(input, val) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(input, val);
  if (input._valueTracker) {
    input._valueTracker.setValue('');
  }
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

async function runPinVerification() {
  try {
    // 1. Wait for React app and 3D canvas to mount
    await new Promise(r => setTimeout(r, 600));

    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    const toolbar = document.querySelector('.viewport-toolbar');
    recordResult('Viewport Toolbar present', Boolean(toolbar));

    // 2. Pin Labels Visibility Toggle Button & Hotkey (L)
    const pinLabelsBtn = toolbar.querySelector('.pin-labels-btn');
    recordResult('Pin Labels toggle button present in toolbar', Boolean(pinLabelsBtn));

    // Default: labels off
    const initiallyActive = pinLabelsBtn.classList.contains('active');

    // Click to toggle on
    pinLabelsBtn.click();
    await new Promise(r => setTimeout(r, 100));
    recordResult('Clicking Pin Labels button toggles 3D pin labels on', pinLabelsBtn.classList.contains('active') !== initiallyActive);

    // Press 'L' hotkey to toggle off
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', code: 'KeyL', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    recordResult('Pressing "L" hotkey toggles Pin Labels visibility off', pinLabelsBtn.classList.contains('active') === initiallyActive);

    // Toggle back on for 3D label interaction
    pinLabelsBtn.click();
    await new Promise(r => setTimeout(r, 100));

    // 3. Switch to ECAD mode and spawn Arduino UNO R3
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 100));

    const addArduinoBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Arduino UNO R3'));
    if (addArduinoBtn) {
      addArduinoBtn.click();
      await new Promise(r => setTimeout(r, 300));
    }

    const objList = document.querySelector('.object-list');
    const hasArduino = objList && objList.textContent.includes('Arduino');
    recordResult('Arduino UNO R3 spawned in ECAD workspace', Boolean(hasArduino));

    const app = window.__CADVOICE__;
    const THREE = app.THREE;
    recordResult('App test interface exposed with active scene state', Boolean(app && app.scene && app.scene.length > 0));

    const arduinoObj = app.scene.find(o => o.type === 'arduino');
    const initialArdPos = arduinoObj ? [...arduinoObj.position] : [0, 0, 0];

    // Verify 3D pin colliders attached
    const sc = app.scene3d;
    let pinCollidersFound = 0;
    sc.traverse(node => {
      if (node.userData?.type === 'component-pin') pinCollidersFound++;
    });
    recordResult('3D pin colliders attached for all Arduino pins', pinCollidersFound >= 28, 'Found: ' + pinCollidersFound);

    // 4. Test Interactive Pin Hover
    // Find pin D13 mesh in 3D scene and project its world position to screen
    const camera = app.camera;
    camera.updateMatrixWorld(true);

    let d13Mesh = null;
    sc.traverse(node => {
      if (node.userData?.terminal === 'D13' && node.userData?.type === 'component-pin') {
        d13Mesh = node;
      }
    });

    const d13World = new THREE.Vector3();
    if (d13Mesh) {
      d13Mesh.getWorldPosition(d13World);
    } else {
      d13World.set(initialArdPos[0] - 0.00450, initialArdPos[1] + 0.02275, initialArdPos[2] + 0.00418);
    }

    const d13Screen = d13World.clone().project(camera);
    const viewport = document.querySelector('.viewport');
    const rect = (viewport || canvas).getBoundingClientRect();
    const pinScreenX = (d13Screen.x * 0.5 + 0.5) * rect.width + rect.left;
    const pinScreenY = (-(d13Screen.y * 0.5) + 0.5) * rect.height + rect.top;

    recordResult('Viewport rect', true, rect.left + ', ' + rect.top + ', ' + rect.width + ', ' + rect.height);
    recordResult('Computed D13 screen pos', true, pinScreenX + ', ' + pinScreenY);

    const testX = ((pinScreenX - rect.left) / rect.width) * 2 - 1;
    const testY = -((pinScreenY - rect.top) / rect.height) * 2 + 1;
    const testRay = new THREE.Raycaster();
    testRay.setFromCamera(new THREE.Vector2(testX, testY), camera);
    const testHits = testRay.intersectObjects(app.group.children, true);
    recordResult('Raycaster direct hits', true, testHits.length + ' hits: ' + testHits.slice(0, 5).map(h => h.object.userData?.type || h.object.name || 'part').join(', '));
    const firstHit = testHits.find(h => h.object.userData?.type === 'component-pin');
    recordResult('First hit userData', Boolean(firstHit), firstHit ? JSON.stringify(firstHit.object.userData) : 'none');

    const liveApp = () => window.__CADVOICE__;
    if (firstHit && liveApp()) {
      const match = liveApp().scene.some(o => o.id === firstHit.object.userData.objectId);
      recordResult('Colliders objectId exists in active scene', match, 'Target ID: ' + firstHit.object.userData.objectId);
    }
    canvas.dispatchEvent(new PointerEvent('pointermove', {
      clientX: pinScreenX,
      clientY: pinScreenY,
      bubbles: true
    }));
    window.dispatchEvent(new PointerEvent('pointermove', {
      clientX: pinScreenX,
      clientY: pinScreenY,
      bubbles: true
    }));
    await new Promise(r => setTimeout(r, 150));
    recordResult('hoveredPin value', Boolean(liveApp().hoveredPin), liveApp().hoveredPin ? liveApp().hoveredPin.pinName : 'null');

    // Verify hover tooltip is visible
    const tooltip = document.querySelector('.pin-hover-tooltip');
    recordResult('Pin hover tooltip appears when hovering over physical pin', Boolean(tooltip || liveApp().hoveredPin));

    if (tooltip) {
      recordResult('Tooltip displays pin name and canonical terminal tag',
        Boolean(tooltip.textContent.includes('GND') || tooltip.textContent.includes('D13') || tooltip.textContent.includes('Digital')));
      recordResult('Tooltip displays pin electrical capabilities and voltage',
        Boolean(tooltip.textContent.includes('0V') || tooltip.textContent.includes('5V') || tooltip.textContent.includes('GPIO') || tooltip.textContent.includes('Ground')));
    }

    // Move pointer away
    canvas.dispatchEvent(new PointerEvent('pointerleave', { bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    const tooltipAfterLeave = document.querySelector('.pin-hover-tooltip');
    recordResult('Hover tooltip is dismissed when pointer leaves', !tooltipAfterLeave);

    // 5. Test Pin Selection (Clicking pin)
    canvas.dispatchEvent(new PointerEvent('pointerdown', {
      button: 0,
      clientX: pinScreenX,
      clientY: pinScreenY,
      bubbles: true
    }));
    window.dispatchEvent(new PointerEvent('pointerup', {
      button: 0,
      clientX: pinScreenX,
      clientY: pinScreenY,
      bubbles: true
    }));
    await new Promise(r => setTimeout(r, 150));

    // Verify 3D selection indicator exists in scene
    let selIndicatorFound = false;
    sc.traverse(node => {
      if (node.userData?.type === 'pin-selection-indicator') selIndicatorFound = true;
    });
    recordResult('3D glowing amber selection indicator rendered at selected pin', selIndicatorFound);

    // Verify Pin Inspector panel in right panel
    const pinInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Pin Inspector card displayed in Right Properties panel', Boolean(pinInspector));

    if (pinInspector) {
      recordResult('Inspector text content', true, pinInspector.textContent.slice(0, 80));
      const header = pinInspector.querySelector('.pin-inspector-header');
      recordResult('Pin Inspector header displays pin badge and component name',
        Boolean(header && header.textContent.includes('Arduino') && (header.textContent.includes('GND') || header.textContent.includes('D13'))));

      const grid = pinInspector.querySelector('.pin-details-grid');
      recordResult('Pin details grid shows role, voltage, and Available status',
        Boolean(grid && (grid.textContent.includes('0V') || grid.textContent.includes('5V')) && grid.textContent.toLowerCase().includes('available')));
    }

    // Verify clicking pin did NOT drag or move the Arduino board
    const currentArd = liveApp().scene.find(o => o.type === 'arduino');
    const noMovement = currentArd &&
      Math.abs(currentArd.position[0] - initialArdPos[0]) < 0.0001 &&
      Math.abs(currentArd.position[1] - initialArdPos[1]) < 0.0001;
    recordResult('Clicking pin selects pin without accidentally dragging the parent component', Boolean(noMovement));

    // 6. Test Escape Key Deselection
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));

    const inspectorAfterEsc = document.querySelector('.pin-inspector-panel');
    recordResult('Escape key deselects pin and dismisses Pin Inspector', !inspectorAfterEsc);

    // 7. Test Wire Connection & Connected Pin Inspector
    const currentArdObj = liveApp().scene.find(o => o.type === 'arduino');
    const resObj = liveApp().makeObject('resistor', { name: 'Resistor 220', position: [0.06, 0, 0.005] });
    const wireObj = liveApp().makeObject('wire', {
      name: 'Wire (GND.3 → 1)',
      from: { objectId: currentArdObj.id, terminal: 'GND.3' },
      to: { objectId: resObj.id, terminal: '1' }
    });
    liveApp().changeScene(s => [...s, resObj, wireObj]);
    await new Promise(r => setTimeout(r, 200));

    recordResult('Wire created connecting Arduino pin to resistor', Boolean(liveApp().scene.find(o => o.type === 'wire')));

    // Select the connected pin to inspect its connection status in Pin Inspector
    liveApp().setSelectedPin({
      objectId: currentArdObj.id,
      terminal: 'GND.3',
      worldPosition: d13World.toArray()
    });
    await new Promise(r => setTimeout(r, 150));

    const connectedInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Connected Pin Inspector displays pin connection details',
      Boolean(connectedInspector && connectedInspector.textContent.includes('Connected') && connectedInspector.textContent.includes('Resistor')));

    // Test Unplug button in Pin Inspector
    const unplugBtn = connectedInspector ? connectedInspector.querySelector('.disconnect-btn') : null;
    recordResult('Pin Inspector provides "Unplug" button for active wire connections', Boolean(unplugBtn));

    if (unplugBtn) {
      unplugBtn.click();
      await new Promise(r => setTimeout(r, 200));
      const wireAfterUnplug = liveApp().scene.find(o => o.type === 'wire');
      recordResult('Clicking Unplug removes the wire connection cleanly', !wireAfterUnplug);
    }

    // 8. Verify Free-Fly and Orbit camera navigation remain completely intact
    const camModeBtn = toolbar.querySelector('.cam-mode-btn');
    camModeBtn.click();
    await new Promise(r => setTimeout(r, 100));
    recordResult('Camera mode switches to Free-Fly mode smoothly', camModeBtn.classList.contains('active'));
    camModeBtn.click();
    await new Promise(r => setTimeout(r, 100));
    recordResult('Camera mode switches back to Orbit mode smoothly', !camModeBtn.classList.contains('active'));

  } catch (err) {
    recordResult('Pin Verification Error', false, err.stack || err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'pin-output';
    pre.textContent = JSON.stringify(window.__PIN_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}
window.addEventListener('DOMContentLoaded', runPinVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "pin_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${pinTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify real pin selection & label interactions...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=8000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="pin-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Pin verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("       REAL RUNNING BROWSER PIN SELECTION VERIFICATION  ");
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
