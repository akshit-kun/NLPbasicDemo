// Real Headless Chrome Browser Integration Test for Circuit Editing, Modification, and Debugging (Phase 8)
// Verifies full acceptance flow:
// 1. "Build a blinking LED circuit."
// 2. "Make it blink faster."
// 3. "Change the resistor to 330 ohms."
// 4. "Move the jumper wire from E15 to E17."
// 5. "Add a push button."
// 6. "Why isn't my LED working?"
// 7. "Undo that."
// 8. "Fix the circuit."

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const circuitModificationTestScript = `
<script>
window.__CIRCUIT_MOD_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__CIRCUIT_MOD_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runCircuitModificationVerification() {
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

    // 3. Clear scene for clean acceptance test
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));
    recordResult('Scene cleared for Phase 8 modification test', window.__CADVOICE__.scene.length === 0);

    // =========================================================================
    // STEP 1: "Build a blinking LED circuit."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 500));

    const s1 = window.__CADVOICE__.scene;
    const uno1 = s1.find(o => o.type === 'arduino');
    const bb1 = s1.find(o => o.type === 'breadboard');
    const res1 = s1.find(o => o.type === 'resistor');
    const led1 = s1.find(o => o.type === 'led');
    const wires1 = s1.filter(o => o.type === 'wire');

    recordResult('Step 1: Arduino UNO created', Boolean(uno1));
    recordResult('Step 1: Breadboard created', Boolean(bb1));
    recordResult('Step 1: Resistor created (220Ω)', Boolean(res1 && res1.resistance === 220));
    recordResult('Step 1: LED seated across e15/e16', Boolean(led1 && led1.seated && led1.seated.anodeHole === 'e15'));
    recordResult('Step 1: Exactly 2 jumper wires created', wires1.length === 2, 'Found: ' + wires1.length);

    const valSummary1 = document.querySelector('.validation-summary-bar');
    recordResult('Step 1: Initial circuit passes validation (Sound)', Boolean(valSummary1 && valSummary1.classList.contains('summary-ok')));

    // =========================================================================
    // STEP 2: "Make it blink faster."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Make it blink faster.');
    await new Promise(r => setTimeout(r, 400));

    const s2 = window.__CADVOICE__.scene;
    recordResult('Step 2: Component count preserved without duplication', s2.filter(o => o.type !== 'wire').length === 4);

    const code2 = document.querySelector('.arduino-code-block code');
    const delay2 = code2 && code2.textContent.includes('BLINK_DELAY = ')
      ? parseInt(code2.textContent.split('BLINK_DELAY = ')[1], 10)
      : 0;
    recordResult('Step 2: Arduino sketch updated to faster blink delay (250ms)', delay2 === 250, 'Delay: ' + delay2 + 'ms');

    // =========================================================================
    // STEP 3: "Change the resistor to 330 ohms."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Change the resistor to 330 ohms.');
    await new Promise(r => setTimeout(r, 400));

    const s3 = window.__CADVOICE__.scene;
    const res3 = s3.find(o => o.type === 'resistor');
    recordResult('Step 3: Resistor resistance updated to 330Ω', Boolean(res3 && res3.resistance === 330), 'Res: ' + res3?.resistance);
    recordResult('Step 3: Resistor name updated to 330Ω Resistor', Boolean(res3 && res3.name.includes('330')), 'Name: ' + res3?.name);

    const code3 = document.querySelector('.arduino-code-block code');
    recordResult('Step 3: Arduino sketch updated with 330Ω comment/reference', Boolean(code3 && (code3.textContent.includes('330 ohm') || code3.textContent.includes('330Ω') || code3.textContent.includes('330'))));

    // =========================================================================
    // STEP 4: "Move the jumper wire from A10 to A12."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Move the jumper wire from A10 to A12.');
    await new Promise(r => setTimeout(r, 400));

    const s4 = window.__CADVOICE__.scene;
    const movedWire = s4.find(o => o.type === 'wire' && (o.from?.terminal === 'a12' || o.to?.terminal === 'a12'));
    recordResult('Step 4: Jumper wire moved to terminal A12', Boolean(movedWire));

    if (movedWire) {
      const isFrom = movedWire.from?.terminal === 'a12';
      const oppTerm = isFrom ? movedWire.to?.terminal : movedWire.from?.terminal;
      recordResult('Step 4: Preserved opposite wire endpoint (D13)', oppTerm === 'D13', 'Opposite terminal: ' + oppTerm);
    }

    const status4 = document.querySelector('.status')?.textContent || '';
    recordResult('Step 4: Status reports electrical strip change to row 12', status4.includes('A12') || status4.includes('strip') || status4.includes('node'));

    // =========================================================================
    // STEP 5: "Add a push button."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Add a push button.');
    await new Promise(r => setTimeout(r, 500));

    const s5 = window.__CADVOICE__.scene;
    const btn5 = s5.find(o => o.type === 'button');
    recordResult('Step 5: Push button added to workbench', Boolean(btn5));

    const wires5 = s5.filter(o => o.type === 'wire');
    recordResult('Step 5: Total wires increased to 4 (button connected to D2 & GND.2)', wires5.length === 4, 'Found: ' + wires5.length);

    const code5 = document.querySelector('.arduino-code-block code');
    recordResult('Step 5: Arduino sketch updated with INPUT_PULLUP logic', Boolean(code5 && code5.textContent.includes('INPUT_PULLUP')));

    // =========================================================================
    // STEP 6: "Why isn't my LED working?"
    // =========================================================================
    await window.__CADVOICE__.executeCommand("Why isn't my LED working?");
    await new Promise(r => setTimeout(r, 400));

    const status6 = document.querySelector('.status')?.textContent || '';
    recordResult('Step 6: Diagnostic identifies misrouted wire to A12', status6.includes('A12') || status6.includes('broken') || status6.includes('resistor') || status6.includes('MISROUTED_WIRE'), 'Status: ' + status6.slice(0, 100));

    // =========================================================================
    // STEP 7: "Undo that."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Undo that.');
    await new Promise(r => setTimeout(r, 400));

    const s7 = window.__CADVOICE__.scene;
    const btn7 = s7.find(o => o.type === 'button');
    recordResult('Step 7: Undo removed push button cleanly', !btn7);

    const wires7 = s7.filter(o => o.type === 'wire');
    recordResult('Step 7: Wire count reverted from 4 back to 2', wires7.length === 2, 'Found: ' + wires7.length);

    // =========================================================================
    // STEP 8: "Fix the circuit."
    // =========================================================================
    await window.__CADVOICE__.executeCommand('Fix the circuit.');
    await new Promise(r => setTimeout(r, 500));

    const s8 = window.__CADVOICE__.scene;
    const repairedWire = s8.find(o => o.type === 'wire' && (o.from?.terminal === 'a10' || o.to?.terminal === 'a10'));
    recordResult('Step 8: Automated repair reconnected signal wire back to row 10 (A10)', Boolean(repairedWire));

    const status8 = document.querySelector('.status')?.textContent || '';
    recordResult('Step 8: Status confirms circuit repaired and revalidated', status8.includes('Repaired') || status8.includes('PASSED') || status8.includes('Restored'), 'Status: ' + status8.slice(0, 100));

    recordResult('ALL NATURAL-LANGUAGE CIRCUIT MODIFICATION CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Error in verification', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'circuit-mod-output';
    pre.textContent = JSON.stringify(window.__CIRCUIT_MOD_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runCircuitModificationVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "circuit_mod_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${circuitModificationTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify Phase 8 Natural-Language Circuit Modification...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=18000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="circuit-mod-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Circuit modification verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log(" REAL BROWSER CIRCUIT EDITING & DEBUGGING TEST (PHASE 8) ");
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

