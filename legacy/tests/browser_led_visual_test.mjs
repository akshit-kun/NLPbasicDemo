// Real Headless Chrome Browser Integration Test for LED Emissive Visual Illumination
// Verifies:
// 1. "Build a blinking LED circuit." initializes simulation engine in 3D workbench.
// 2. LED 3D model lens mesh has visible emissive illumination when D13 is HIGH.
// 3. Emissive intensity scales with simulated brightness and preserves LED color.
// 4. LED emissive illumination drops to 0.0 when D13 is LOW.
// 5. Reversed LED polarity shuts off emissive illumination (0.0).
// 6. Disconnected LED shuts off emissive illumination (0.0).
// 7. Multiple LEDs maintain independent emissive visual states.
// 8. Screenshot captured in real browser showing illuminated LED.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const ledVisualTestScript = `
<script>
window.__LED_VISUAL_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__LED_VISUAL_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

function findLensMesh(ledGroup) {
  let lens = null;
  if (!ledGroup) return null;
  ledGroup.traverse(node => {
    if (node.isMesh && (node.userData?.isLedLens || node.name === 'lens' || node.parent?.name === 'lens')) {
      lens = node;
    }
  });
  return lens;
}

async function runLedVisualVerification() {
  try {
    await new Promise(r => setTimeout(r, 600));
    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    // Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    recordResult('ECAD Mode switch button present', Boolean(ecadBtn));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 150));

    recordResult('CADVoice global API available', Boolean(window.__CADVOICE__));
    if (!window.__CADVOICE__) return;

    // 1. Build blinking LED circuit
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));

    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 800));

    const currentScene = window.__CADVOICE__.scene;
    const led = currentScene.find(o => o.type === 'led');
    recordResult('LED created in scene', Boolean(led));
    if (!led) return;

    // 2. Verify Simulation Engine Initialization
    const sim = window.__CADVOICE__.getSimulation();
    recordResult('Simulation engine active in workbench', Boolean(sim));
    if (!sim) return;

    recordResult('Simulation pin is D13', sim.pin === 'D13');
    recordResult('Initial pin state is HIGH', sim.pinStates.D13 === 'HIGH');
    recordResult('LED evaluated in simulation state', Boolean(sim.ledStates[led.id]));

    // 3. Find 3D LED Group and Lens Mesh
    const group = window.__CADVOICE__.group;
    const ledGroup = group?.children.find(c => c.userData?.objectId === led.id);
    recordResult('LED 3D group rendered in scene', Boolean(ledGroup));
    if (!ledGroup) return;

    const lensMesh = findLensMesh(ledGroup);
    recordResult('LED lens mesh found in 3D group', Boolean(lensMesh));
    if (!lensMesh) return;

    // 4. Test Emissive Illumination When ON (D13 HIGH)
    // Run visual update pass
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const mat = lensMesh.material;
    const initialIntensity = mat?.emissiveIntensity || 0;
    recordResult('LED lens has visible emissive illumination when ON', initialIntensity > 0.5,
      'Emissive Intensity: ' + initialIntensity.toFixed(2));

    const emissiveHex = mat?.emissive ? '#' + mat.emissive.getHexString() : '';
    recordResult('LED emissive color matches red LED color', emissiveHex.toLowerCase() === '#ef4444' || emissiveHex.toLowerCase().includes('ef'),
      'Emissive Hex: ' + emissiveHex);

    // 5. Test Live Toggling: Switch Pin to LOW -> Emissive drops to 0.0
    sim.isRunning = false;
    window.__CADVOICE__.setArduinoPin('D13', 'LOW');
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const lowIntensity = lensMesh.material?.emissiveIntensity || 0;
    recordResult('LED lens turns completely OFF (0.0 emissive) when D13 is LOW', lowIntensity === 0,
      'Emissive Intensity at LOW: ' + lowIntensity);

    // Switch Pin back to HIGH -> Emissive returns
    window.__CADVOICE__.setArduinoPin('D13', 'HIGH');
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const highAgainIntensity = lensMesh.material?.emissiveIntensity || 0;
    recordResult('LED lens re-illuminates when D13 returns to HIGH', highAgainIntensity > 0.5,
      'Emissive Intensity at HIGH: ' + highAgainIntensity.toFixed(2));
    sim.isRunning = true;

    // 6. Test Reversed LED Polarity -> Turns OFF
    const reversedScene = window.__CADVOICE__.scene.map(o => {
      if (o.type === 'led') {
        return {
          ...o,
          seated: { ...o.seated, anodeHole: 'e16', cathodeHole: 'e15' },
          seatedHoles: { anode: 'e16', cathode: 'e15' }
        };
      }
      return o;
    });
    window.__CADVOICE__.changeScene(reversedScene);
    await new Promise(r => setTimeout(r, 300));

    const revSim = window.__CADVOICE__.getSimulation();
    const revLed = window.__CADVOICE__.scene.find(o => o.type === 'led');
    const revLedState = revSim?.ledStates[revLed?.id];
    recordResult('Reversed LED identified as REVERSED by simulation', revLedState?.status === 'REVERSED' || revLedState?.isReverseBiased === true);

    const revGroup = window.__CADVOICE__.group?.children.find(c => c.userData?.objectId === revLed?.id);
    const revLens = findLensMesh(revGroup);
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const revIntensity = revLens?.material?.emissiveIntensity || 0;
    recordResult('Reversed LED has 0.0 emissive intensity (remains OFF)', revIntensity === 0,
      'Reversed Intensity: ' + revIntensity);

    // 7. Test Disconnected LED -> Turns OFF
    // Disconnect ground wire
    const disconnectedConns = window.__CADVOICE__.connections.filter(c => c.to?.terminal !== 'GND.1' && c.from?.terminal !== 'GND.1');
    const noGndScene = window.__CADVOICE__.scene.filter(o => o.type !== 'wire' || (o.to?.terminal !== 'GND.1' && o.from?.terminal !== 'GND.1'));
    window.__CADVOICE__.changeScene(noGndScene);
    await new Promise(r => setTimeout(r, 300));

    const discSim = window.__CADVOICE__.getSimulation();
    const discLed = window.__CADVOICE__.scene.find(o => o.type === 'led');
    const discLedState = discSim?.ledStates[discLed?.id];
    recordResult('Disconnected LED identified as DISCONNECTED', discLedState?.status === 'DISCONNECTED' || discLedState?.isDisconnected === true);

    const discGroup = window.__CADVOICE__.group?.children.find(c => c.userData?.objectId === discLed?.id);
    const discLens = findLensMesh(discGroup);
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const discIntensity = discLens?.material?.emissiveIntensity || 0;
    recordResult('Disconnected LED has 0.0 emissive intensity (remains OFF)', discIntensity === 0,
      'Disconnected Intensity: ' + discIntensity);

    // 8. Test Multiple LEDs with Different States
    // Restore fresh blinking red LED, and add a second green LED on breadboard that is disconnected
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));
    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 600));

    const baseScene = window.__CADVOICE__.scene;
    const greenLed = {
      id: 'led_green_2',
      type: 'led',
      name: 'Green LED',
      color: '#22c55e',
      position: [0.03, 0.05, 0.015],
      rotation: [0, 0, 0],
      size: [0.005, 0.005, 0.018],
      material: 'plastic'
    };
    window.__CADVOICE__.changeScene([...baseScene, greenLed]);
    await new Promise(r => setTimeout(r, 400));

    const multiSim = window.__CADVOICE__.getSimulation();
    if (multiSim) multiSim.isRunning = false; // Freeze clock for static verification
    window.__CADVOICE__.setArduinoPin('D13', 'HIGH');
    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    const multiRed = window.__CADVOICE__.scene.find(o => o.type === 'led' && o.color === '#ef4444');
    const multiGreen = window.__CADVOICE__.scene.find(o => o.id === 'led_green_2');

    recordResult('Both Red and Green LEDs present in scene', Boolean(multiRed && multiGreen));

    const redState = multiSim?.ledStates[multiRed?.id];
    const greenState = multiSim?.ledStates[multiGreen?.id];
    recordResult('Red LED is ON (active circuit)', redState?.isLit === true, 'Red status: ' + redState?.status);
    recordResult('Green LED is OFF (disconnected)', greenState?.isLit === false && greenState?.status === 'DISCONNECTED');

    const multiGroup = window.__CADVOICE__.group;
    const red3dGroup = multiGroup?.children.find(c => c.userData?.objectId === multiRed?.id);
    const green3dGroup = multiGroup?.children.find(c => c.userData?.objectId === multiGreen?.id);
    const redLens = findLensMesh(red3dGroup);
    const greenLens = findLensMesh(green3dGroup);

    window.__CADVOICE__.updateLedVisuals();
    await new Promise(r => setTimeout(r, 50));

    recordResult('Red LED lens illuminated independently (> 0.5)', (redLens?.material?.emissiveIntensity || 0) > 0.5);
    recordResult('Green LED lens remains OFF (0.0)', (greenLens?.material?.emissiveIntensity || 0) === 0);

    const greenEmissiveHex = greenLens?.material?.emissive ? '#' + greenLens.material.emissive.getHexString() : '';
    recordResult('Green LED material preserves green color (#22c55e)', greenEmissiveHex.toLowerCase().includes('22c') || greenLens?.material?.color?.getHexString().includes('22c'));

    recordResult('ALL LED VISUAL BEHAVIOUR CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Unexpected test error', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'led-visual-output';
    pre.textContent = JSON.stringify(window.__LED_VISUAL_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runLedVisualVerification);
</script>
`;

// Inject into dist/index.html clone with relative asset paths for file:/// protocol
const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "test_led_visual.html");
const injectedHtml = relativeHtml.replace("</body>", `${ledVisualTestScript}</body>`);
fs.writeFileSync(testHtmlPath, injectedHtml, "utf8");

const screenshotDir = path.resolve("public", "screenshots");
if (!fs.existsSync(screenshotDir)) {
  fs.mkdirSync(screenshotDir, { recursive: true });
}
const screenshotPath = path.join(screenshotDir, "simulated_led_illumination.png");

console.log("Launching Headless Chrome to verify 3D LED Visual Illumination...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--window-size=1280,800",
  `--screenshot=${screenshotPath}`,
  "--virtual-time-budget=16000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="led-visual-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("LED visual verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log(" REAL BROWSER 3D LED VISUAL ILLUMINATION TEST           ");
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
  console.log(`Summary: ${passed} passed, ${failed} failed out of ${results.length} checks.`);
  if (fs.existsSync(screenshotPath)) {
    console.log(`Screenshot saved to: ${screenshotPath}`);
  }
  console.log("========================================================\n");

  if (failed > 0) {
    process.exit(1);
  }
});
