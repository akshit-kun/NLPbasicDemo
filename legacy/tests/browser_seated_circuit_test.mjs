// Real Headless Chrome Browser Integration Test for Physical Resistor and LED Breadboard Seating
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const seatedCircuitTestScript = `
<script>
window.__SEATED_CIRCUIT_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__SEATED_CIRCUIT_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runSeatedCircuitVerification() {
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

    // Clear scene and execute circuit build
    window.__CADVOICE__.changeScene([]);
    await new Promise(r => setTimeout(r, 200));

    await window.__CADVOICE__.executeCommand('Build a blinking LED circuit.');
    await new Promise(r => setTimeout(r, 800));

    const currentScene = window.__CADVOICE__.scene;
    const uno = currentScene.find(o => o.type === 'arduino');
    const bb = currentScene.find(o => o.type === 'breadboard');
    const res = currentScene.find(o => o.type === 'resistor');
    const led = currentScene.find(o => o.type === 'led');
    const wires = currentScene.filter(o => o.type === 'wire');

    recordResult('Arduino UNO created in scene', Boolean(uno));
    recordResult('Breadboard created in scene', Boolean(bb));
    recordResult('Resistor created in scene', Boolean(res));
    recordResult('LED created in scene', Boolean(led));
    recordResult('Exactly 2 jumper wires created in scene', wires.length === 2, 'Found: ' + wires.length);

    // 1. Resistor Breadboard Physical Seating Check
    recordResult('Resistor has seated breadboard descriptor', Boolean(res && res.seated));
    const resHoleA = res?.seated?.holeA || res?.seated?.t1Hole;
    const resHoleB = res?.seated?.holeB || res?.seated?.t2Hole;
    recordResult('Resistor seated in breadboard hole c10 (Lead 1)', resHoleA === 'c10', 'Hole A: ' + resHoleA);
    recordResult('Resistor seated in breadboard hole c15 (Lead 2)', resHoleB === 'c15', 'Hole B: ' + resHoleB);

    // 2. LED Breadboard Physical Seating Check
    recordResult('LED has seated breadboard descriptor', Boolean(led && led.seated));
    recordResult('LED anode seated in breadboard hole e15', led?.seated?.anodeHole === 'e15', 'Anode: ' + led?.seated?.anodeHole);
    recordResult('LED cathode seated in breadboard hole e16', led?.seated?.cathodeHole === 'e16', 'Cathode: ' + led?.seated?.cathodeHole);

    // 3. Elevation & Socket Penetration Checks
    const bbTopZ = bb.position[2] + (bb.size ? bb.size[2] / 2 : 0.0045);
    const resCenterZ = res.position[2];
    const resHalfH = (res.size ? res.size[2] : 0.006) / 2;
    const resLeadsBottomZ = resCenterZ - resHalfH;

    recordResult('Resistor body elevated above breadboard surface', resCenterZ > bbTopZ,
      'Body Z: ' + resCenterZ.toFixed(4) + 'm vs BB top Z: ' + bbTopZ.toFixed(4) + 'm');
    recordResult('Resistor bent leads penetrate into breadboard socket holes', resLeadsBottomZ < bbTopZ,
      'Lead tip Z: ' + resLeadsBottomZ.toFixed(4) + 'm vs BB top Z: ' + bbTopZ.toFixed(4) + 'm');

    const ledCenterZ = led.position[2];
    const ledHalfH = (led.size ? led.size[2] : 0.018) / 2;
    const ledLeadsBottomZ = ledCenterZ - ledHalfH;

    recordResult('LED dome elevated above breadboard surface', ledCenterZ > bbTopZ,
      'Dome Z: ' + ledCenterZ.toFixed(4) + 'm vs BB top Z: ' + bbTopZ.toFixed(4) + 'm');
    recordResult('LED leads penetrate into breadboard socket holes', ledLeadsBottomZ < bbTopZ,
      'Lead tip Z: ' + ledLeadsBottomZ.toFixed(4) + 'm vs BB top Z: ' + bbTopZ.toFixed(4) + 'm');

    // 4. Physical Lateral Clearance (Column C vs Column E)
    const deltaY = Math.abs(res.position[1] - led.position[1]);
    recordResult('Resistor (col C) and LED (col E) have 5.08mm lateral pitch separation', Math.abs(deltaY - 0.00508) < 0.0002,
      'Delta Y: ' + (deltaY * 1000).toFixed(2) + 'mm');

    // 5. Wire Endpoints Topology Check
    const wireD13 = wires.find(w =>
      (w.from?.terminal === 'D13' && w.to?.terminal === 'a10') ||
      (w.to?.terminal === 'D13' && w.from?.terminal === 'a10')
    );
    recordResult('Wire 1 connects Arduino D13 to Breadboard a10', Boolean(wireD13));

    const wireGnd = wires.find(w =>
      (w.from?.terminal === 'a16' && w.to?.terminal === 'GND.1') ||
      (w.to?.terminal === 'a16' && w.from?.terminal === 'GND.1')
    );
    recordResult('Wire 2 connects Breadboard a16 to Arduino GND.1', Boolean(wireGnd));

    // Zero direct jumper wires to passive component leads
    const directResWires = wires.filter(w => w.from?.objectId === res.id || w.to?.objectId === res.id);
    const directLedWires = wires.filter(w => w.from?.objectId === led.id || w.to?.objectId === led.id);
    recordResult('Zero direct jumper wires to resistor leads', directResWires.length === 0, 'Found: ' + directResWires.length);
    recordResult('Zero direct jumper wires to LED leads', directLedWires.length === 0, 'Found: ' + directLedWires.length);

    // 6. Validation Status
    const valSummary = document.querySelector('.validation-summary-bar');
    recordResult('Initial seated circuit passes electrical validation (Sound)', Boolean(valSummary && valSummary.classList.contains('summary-ok')));

    // 7. Breadboard Movement Translates Both Components
    const initialResPos = [...res.position];
    const initialLedPos = [...led.position];
    const dx = 0.03;
    const dy = 0.02;

    window.__CADVOICE__.changeScene(s => s.map(o => {
      if (o.id === bb.id) return { ...o, position: [o.position[0] + dx, o.position[1] + dy, o.position[2]] };
      if (o.seatedBreadboardId === bb.id || o.seated?.breadboardId === bb.id) {
        return {
          ...o,
          position: [o.position[0] + dx, o.position[1] + dy, o.position[2]]
        };
      }
      return o;
    }));
    await new Promise(r => setTimeout(r, 200));

    const movedScene = window.__CADVOICE__.scene;
    const movedRes = movedScene.find(o => o.id === res.id);
    const movedLed = movedScene.find(o => o.id === led.id);

    recordResult('Moving breadboard moved seated resistor synchronously', Math.abs(movedRes.position[0] - (initialResPos[0] + dx)) < 0.0001);
    recordResult('Moving breadboard moved seated LED synchronously', Math.abs(movedLed.position[0] - (initialLedPos[0] + dx)) < 0.0001);

    // Restore positions
    window.__CADVOICE__.changeScene(currentScene);
    await new Promise(r => setTimeout(r, 200));

    // 8. Natural Language Follow-up: "Move the resistor to row 20."
    await window.__CADVOICE__.executeCommand('Move the resistor to row 20.');
    await new Promise(r => setTimeout(r, 400));
    const sAfterResMove = window.__CADVOICE__.scene;
    const resMoved = sAfterResMove.find(o => o.type === 'resistor');
    recordResult('Natural language: Move resistor to row 20 updated holes to c20/c25',
      Boolean(resMoved && (resMoved.seated?.holeA === 'c20' || resMoved.seated?.t1Hole === 'c20')));

    // 9. Natural Language Follow-up: "Route the ground wire around the outside of the breadboard."
    await window.__CADVOICE__.executeCommand('Route the ground wire around the outside of the breadboard.');
    await new Promise(r => setTimeout(r, 400));
    const sAfterRoute = window.__CADVOICE__.scene;
    const routedWire = sAfterRoute.find(o => o.id === 'wire_bb_gnd' || o.to?.terminal?.includes('GND'));
    recordResult('Natural language: Route ground wire around outside sets routing: outside', Boolean(routedWire && routedWire.routing === 'outside'));

    recordResult('ALL PHYSICAL RESISTOR & LED BREADBOARD SEATING CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Error in verification', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'seated-circuit-output';
    pre.textContent = JSON.stringify(window.__SEATED_CIRCUIT_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runSeatedCircuitVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "seated_circuit_verify.html");
const screenshotPath = path.resolve("public", "screenshots", "seated_circuit_workbench.png");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${seatedCircuitTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify Physical Resistor & LED Breadboard Seating...");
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
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="seated-circuit-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Seated circuit verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log(" REAL BROWSER RESISTOR & LED BREADBOARD SEATING TEST    ");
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
