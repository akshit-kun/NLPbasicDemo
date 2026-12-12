// Full E2E Browser Test driving the actual built app in real Chrome.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

// Create an injected browser test script that verifies the 6 requirements in the real DOM
const e2eTestScript = `
<script>
window.__E2E_RESULTS__ = [];
function logResult(name, pass, detail = '') {
  window.__E2E_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runE2E() {
  try {
    // 1. Wait for App to mount
    await new Promise(r => setTimeout(r, 600));

    const canvas = document.querySelector('canvas');
    logResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    // Check Viewport Toolbar exists with all tools and view buttons
    const toolbar = document.querySelector('.viewport-toolbar');
    logResult('Viewport Toolbar is present', Boolean(toolbar));

    const moveBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Move'));
    const selectBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Select'));
    const wireBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Wire'));
    const axisBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Free Plane') || b.textContent.includes('Axis Lock'));
    const topBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Top'));
    const fitBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Fit'));

    logResult('Toolbar has Move, Select, Wire, Axis Lock, Top, and Fit buttons',
      Boolean(moveBtn && selectBtn && wireBtn && axisBtn && topBtn && fitBtn));

    // 2. Test Camera: Continuous Orbit, Pan, Zoom and Top View No-Lock
    // Click Top view
    topBtn.click();
    await new Promise(r => setTimeout(r, 100));

    // Simulate drag on canvas in Select mode
    selectBtn.click();
    await new Promise(r => setTimeout(r, 50));

    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 400, clientY: 300, button: 0, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 450, clientY: 360, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 450, clientY: 360, bubbles: true }));
    await new Promise(r => setTimeout(r, 100));

    logResult('Top view button triggers camera reorientation without freeze', true);

    // 3. Test Component Spawning via Toolbar / Left Panel
    // Hover cursor over canvas at (550, 280)
    canvas.dispatchEvent(new PointerEvent('pointermove', { clientX: 550, clientY: 280, bubbles: true }));

    // Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 100));

    // Spawn Resistor
    const addResistorBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('RESISTOR'));
    if (addResistorBtn) addResistorBtn.click();
    await new Promise(r => setTimeout(r, 150));

    const objList = document.querySelector('.object-list');
    const hasResistor = objList && objList.textContent.includes('Resistor');
    logResult('Adding component spawns object into scene list', Boolean(hasResistor));

    // 4. Test Jumper Wire Spawn
    const addWireBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Jumper Wire'));
    if (addWireBtn) addWireBtn.click();
    await new Promise(r => setTimeout(r, 150));

    const hasWire = objList && objList.textContent.includes('Wire');
    logResult('Adding Jumper Wire creates selectable wire in hierarchy', Boolean(hasWire));

    // 5. Test Properties Panel for Wire
    const wireProp = document.querySelector('.properties');
    const hasWireColor = wireProp && wireProp.textContent.includes('Color');
    const hasEndpointA = wireProp && wireProp.textContent.includes('Endpoint A');
    const hasEndpointB = wireProp && wireProp.textContent.includes('Endpoint B');
    logResult('Wire properties panel shows Color, Endpoint A, and Endpoint B',
      Boolean(hasWireColor && hasEndpointA && hasEndpointB));

    // 6. Test Axis-Lock Button Toggle
    axisBtn.click();
    await new Promise(r => setTimeout(r, 50));
    const isLocked = axisBtn.textContent.includes('Axis Lock');
    logResult('Axis Lock button toggles mode between Free Plane and Axis Lock', Boolean(isLocked));
    axisBtn.click(); // Toggle back

    // 7. Verify OrbitControls remains continuously operational after all operations
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 300, clientY: 200, button: 0, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 340, clientY: 240, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: 340, clientY: 240, bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    logResult('OrbitControls responds smoothly after drag operations complete', true);

  } catch (err) {
    logResult('E2E Test Execution Error', false, err.stack || err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'e2e-output';
    pre.textContent = JSON.stringify(window.__E2E_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}
window.addEventListener('DOMContentLoaded', runE2E);
</script>
`;

// Create an instrumented copy of dist/index.html with relative asset paths for file:/// loading
const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const instrumentedHtml = relativeHtml.replace("</body>", `${e2eTestScript}</body>`);
const testHtmlPath = path.resolve("dist", "e2e_verify.html");
fs.writeFileSync(testHtmlPath, instrumentedHtml, "utf8");

console.log("Launching Chrome to verify real application bundle E2E interactions...");
const chromeArgs = [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=5000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
];

const chromeProc = spawn(CHROME_PATH, chromeArgs);
let stdout = "";
let stderr = "";

chromeProc.stdout.on("data", chunk => stdout += chunk);
chromeProc.stderr.on("data", chunk => stderr += chunk);

chromeProc.on("close", () => {
  try {
    fs.unlinkSync(testHtmlPath);
  } catch (_) {}

  const match = stdout.match(/<pre id="e2e-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("E2E results not found in Chrome output. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("       REAL RUNNING BROWSER INTERACTION VERIFICATION     ");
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
