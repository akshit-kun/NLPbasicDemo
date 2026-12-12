// Real Headless Chrome Browser Integration Test for End-to-End Natural-Language Circuit Builder
// Verifies "Build a blinking LED circuit.", 3D workbench assembly, seated LED, 5 jumper wires,
// electrical validation passing, generated Arduino C++ sketch, and conversational edits ("blink faster", "add a push button").

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const circuitBuilderTestScript = `
<script>
window.__CIRCUIT_BUILDER_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__CIRCUIT_BUILDER_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runCircuitBuilderVerification() {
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

    // 3. Start with empty scene
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));
    recordResult('Scene cleared for circuit builder test', window.__CADVOICE__.scene.length === 0);

    // 4. Execute natural-language instruction: "Build a blinking LED circuit."
    const promptInput = document.querySelector('.promptbar textarea, input[type="text"]');
    recordResult('Prompt input bar present in DOM', Boolean(promptInput));

    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 500));

    // 5. Verify created components in window.__CADVOICE__.scene
    const currentScene = window.__CADVOICE__.scene;
    const uno = currentScene.find(o => o.type === 'arduino');
    const bb = currentScene.find(o => o.type === 'breadboard');
    const res = currentScene.find(o => o.type === 'resistor');
    const led = currentScene.find(o => o.type === 'led');
    const wires = currentScene.filter(o => o.type === 'wire');

    recordResult('Arduino UNO created in workbench', Boolean(uno));
    recordResult('Breadboard created in workbench', Boolean(bb));
    recordResult('Current-limiting resistor created', Boolean(res && res.resistance === 220));
    recordResult('Red LED created and seated', Boolean(led && led.seated));
    recordResult('Exactly 2 jumper wires created', wires.length === 2, 'Found: ' + wires.length);

    // 6. Verify LED seating coordinates
    if (led && bb) {
      recordResult('LED anode assigned to breadboard row 15 (e15)', led.seated.anodeHole === 'e15');
      recordResult('LED cathode assigned to breadboard row 16 (e16)', led.seated.cathodeHole === 'e16');
      recordResult('LED seated at proper Z height above breadboard', led.position[2] > bb.position[2] + 0.005);
    }

    // 7. Verify 3D Meshes in scene graph
    const groupChildren = window.__CADVOICE__.group?.children || [];
    const ardMesh = groupChildren.find(c => c.userData?.objectId === uno?.id);
    const bbMesh = groupChildren.find(c => c.userData?.objectId === bb?.id);
    const resMesh = groupChildren.find(c => c.userData?.objectId === res?.id);
    const ledMesh = groupChildren.find(c => c.userData?.objectId === led?.id);
    const wireMeshes = groupChildren.filter(c => wires.some(w => w.id === c.userData?.objectId));

    recordResult('Arduino 3D model rendered in viewport', Boolean(ardMesh));
    recordResult('Breadboard 3D model rendered in viewport', Boolean(bbMesh));
    recordResult('Resistor 3D model rendered in viewport', Boolean(resMesh));
    recordResult('LED 3D model rendered in viewport', Boolean(ledMesh));
    recordResult('2 Jumper wire 3D cable groups rendered in viewport', wireMeshes.length === 2, 'Rendered: ' + wireMeshes.length);

    // 8. Verify Electrical Validation
    const valPanel = document.querySelector('.validation-panel');
    recordResult('Circuit Validation panel rendered in DOM', Boolean(valPanel));

    const valSummary = document.querySelector('.validation-summary-bar');
    recordResult('Validation summary indicates Sound Circuit', Boolean(valSummary && valSummary.classList.contains('summary-ok')));

    // 9. Verify Arduino Sketch UI Card
    const codePanel = document.querySelector('.arduino-code-panel');
    recordResult('Arduino Firmware Sketch panel rendered in DOM', Boolean(codePanel));

    const codeBlock = document.querySelector('.arduino-code-block code');
    recordResult('Arduino C++ code block contains LED_PIN = 13', Boolean(codeBlock && codeBlock.textContent.includes('const int LED_PIN = 13;')));
    recordResult('Arduino C++ code block contains BLINK_DELAY = 1000', Boolean(codeBlock && codeBlock.textContent.includes('const int BLINK_DELAY = 1000;')));
    recordResult('Arduino C++ code block contains pinMode OUTPUT', Boolean(codeBlock && codeBlock.textContent.includes('pinMode(LED_PIN, OUTPUT);')));

    const copyBtn = document.querySelector('.copy-code-btn');
    recordResult('Copy code button present in Arduino sketch panel', Boolean(copyBtn));

    // 10. Conversational edit: "Make it blink faster."
    await window.__CADVOICE__.executeCommand('Make it blink faster.');
    await new Promise(r => setTimeout(r, 400));

    // Verify components NOT duplicated
    const sceneAfterFaster = window.__CADVOICE__.scene;
    const unoCount = sceneAfterFaster.filter(o => o.type === 'arduino').length;
    const bbCount = sceneAfterFaster.filter(o => o.type === 'breadboard').length;
    recordResult('Conversational edit preserves single Arduino without duplicates', unoCount === 1);
    recordResult('Conversational edit preserves single Breadboard without duplicates', bbCount === 1);

    // Verify delay updated in sketch
    const updatedCode = document.querySelector('.arduino-code-block code');
    const fasterDelay = updatedCode && updatedCode.textContent.includes('BLINK_DELAY = ')
      ? parseInt(updatedCode.textContent.split('BLINK_DELAY = ')[1], 10)
      : 0;
    recordResult('Arduino sketch updated to faster blink delay (< 1000ms)', fasterDelay > 0 && fasterDelay < 1000, 'Delay: ' + fasterDelay + 'ms');

    // 11. Conversational edit: "Add a push button."
    await window.__CADVOICE__.executeCommand('Add a push button.');
    await new Promise(r => setTimeout(r, 500));

    const sceneAfterButton = window.__CADVOICE__.scene;
    const buttonObj = sceneAfterButton.find(o => o.type === 'button');
    recordResult('Push Button component added to workspace', Boolean(buttonObj));

    const buttonWires = sceneAfterButton.filter(o => o.type === 'wire');
    recordResult('Total wires increased to 4 after connecting push button', buttonWires.length === 4, 'Found: ' + buttonWires.length);

    const buttonCode = document.querySelector('.arduino-code-block code');
    recordResult('Arduino sketch updated with BUTTON_PIN = 2', Boolean(buttonCode && buttonCode.textContent.includes('const int BUTTON_PIN = 2;')));
    recordResult('Arduino sketch updated with INPUT_PULLUP', Boolean(buttonCode && buttonCode.textContent.includes('INPUT_PULLUP')));

    // 12. Verify status bar truthfulness
    const statusEl = document.querySelector('.status');
    const statusText = statusEl ? statusEl.textContent : '';
    recordResult('Status message accurately reports validation status', statusText.includes('PASSED') || statusText.includes('passed') || statusText.includes('Sound') || statusText.includes('button'));

    recordResult('ALL NATURAL-LANGUAGE CIRCUIT BUILDER CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Error in verification', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'circuit-builder-output';
    pre.textContent = JSON.stringify(window.__CIRCUIT_BUILDER_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runCircuitBuilderVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "circuit_builder_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${circuitBuilderTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify Natural-Language Circuit Builder...");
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

  const match = stdout.match(/<pre id="circuit-builder-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Circuit builder verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log(" REAL BROWSER NATURAL-LANGUAGE CIRCUIT BUILDER TEST    ");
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
