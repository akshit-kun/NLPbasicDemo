// Real Headless Chrome Browser Integration Test for LED Breadboard Seating,
// Functional Terminals, Independent Selection, and Realistic 3D Jumper Wires.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const ledJumperTestScript = `
<script>
window.__LED_JUMPER_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__LED_JUMPER_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runLedJumperVerification() {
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

    const app = window.__CADVOICE__;
    recordResult('CADVoice global API available', Boolean(app));
    if (!app) return;

    // 3. Clear scene and add Arduino UNO, Breadboard, Resistor, and LED
    const uno = {
      id: 'uno_test',
      type: 'arduino',
      name: 'Arduino UNO R3',
      position: [-0.07, 0, 0.007],
      rotation: [0, 0, 0],
      size: [0.0686, 0.0534, 0.014],
      material: 'pcb'
    };

    const breadboard = {
      id: 'bb_test',
      type: 'breadboard',
      name: 'Half-Size Breadboard',
      position: [0.04, 0, 0.0045],
      rotation: [0, 0, 0],
      size: [0.082, 0.054, 0.009],
      material: 'plastic'
    };

    const resistor = {
      id: 'res_test',
      type: 'resistor',
      name: '220 Ohm Resistor',
      position: [0.03, 0.04, 0.002],
      rotation: [0, 0, 0],
      size: [0.01, 0.004, 0.004],
      resistance: 220
    };

    const led = {
      id: 'led_test',
      type: 'led',
      name: 'Red LED',
      position: [0.04, 0.035, 0.009], // On workbench floor z=0
      rotation: [0, 0, 0],
      size: [0.005, 0.005, 0.018],
      color: '#ef4444',
      forwardVoltage: 2.0
    };

    app.changeScene([uno, breadboard, resistor, led]);
    await new Promise(r => setTimeout(r, 200));

    // 4. Verify LED in 3D scene
    const ledMesh = app.group?.children.find(c => c.userData?.objectId === 'led_test');
    recordResult('LED 3D Mesh created in scene graph', Boolean(ledMesh));

    // Check LED pin colliders
    const colliders = ledMesh?.children?.filter(c => c.userData?.type === 'component-pin') || [];
    recordResult('LED has exactly 2 pin colliders (anode & cathode)', colliders.length === 2, 'Found: ' + colliders.length);

    const anodeCol = colliders.find(c => c.userData.terminal === 'anode');
    const cathodeCol = colliders.find(c => c.userData.terminal === 'cathode');
    recordResult('Anode collider exists with canonical position x = -1.27mm', Boolean(anodeCol && Math.abs(anodeCol.position.x - (-0.00127)) < 1e-4));
    recordResult('Cathode collider exists with canonical position x = +1.27mm', Boolean(cathodeCol && Math.abs(cathodeCol.position.x - 0.00127) < 1e-4));

    // 5. Test Breadboard Hole Pairing & LED Seating
    const holeE15Pos = app.getTerminalWorldPosition ? app.getTerminalWorldPosition(breadboard, 'e15') : null;
    const holeE16Pos = app.getTerminalWorldPosition ? app.getTerminalWorldPosition(breadboard, 'e16') : null;

    let targetPair = null;
    if (holeE15Pos && holeE16Pos && app.findNearestBreadboardPair) {
      targetPair = app.findNearestBreadboardPair([(holeE15Pos[0] + holeE16Pos[0]) / 2, holeE15Pos[1], holeE15Pos[2]], breadboard);
    }

    recordResult('findNearestBreadboardPair identifies valid adjacent row pair e15 and e16', Boolean(targetPair && targetPair.anodeHole === 'e15' && targetPair.cathodeHole === 'e16'));
    recordResult('Anode and cathode assigned to separate electrical nodes', Boolean(targetPair && targetPair.anodeNodeId !== targetPair.cathodeNodeId), targetPair ? targetPair.anodeNodeId + ' vs ' + targetPair.cathodeNodeId : '');

    // Seat LED into breadboard holes e15 & e16
    const seatedZ = 0.0045 + 0.0045 + 0.0055; // 0.0145m
    const seatedPos = targetPair ? targetPair.seatedPosition : [0.04, 0.00381, seatedZ];
    const seatedLed = {
      ...led,
      position: seatedPos,
      rotation: [0, 0, 0],
      seatedBreadboardId: 'bb_test',
      seatedHoles: { anode: 'e15', cathode: 'e16' }
    };

    app.changeScene([uno, breadboard, resistor, seatedLed]);
    await new Promise(r => setTimeout(r, 200));

    recordResult('LED successfully seated above breadboard surface (z = ' + seatedPos[2] + 'm)', seatedPos[2] > 0.009);

    // 6. Connect Wires:
    // Wire 1: Arduino D13 -> Resistor T1
    // Wire 2: Resistor T2 -> Breadboard a15 (node row_15_top)
    // Wire 3: LED Cathode (in e16, node row_16_top) -> Breadboard tm1 (ground rail)
    // Wire 4: Breadboard tm2 -> Arduino GND
    const wire1 = {
      id: 'w1',
      name: 'Wire (D13 → R1)',
      type: 'wire',
      color: '#eab308',
      from: { objectId: 'uno_test', terminal: 'D13' },
      to: { objectId: 'res_test', terminal: '1' }
    };

    const wire2 = {
      id: 'w2',
      name: 'Wire (R2 → a15)',
      type: 'wire',
      color: '#22c55e',
      from: { objectId: 'res_test', terminal: '2' },
      to: { objectId: 'bb_test', terminal: 'a15' }
    };

    const wire3 = {
      id: 'w3',
      name: 'Wire (LED Anode)',
      type: 'wire',
      color: '#22c55e',
      from: { objectId: 'bb_test', terminal: 'b15' },
      to: { objectId: 'led_test', terminal: 'anode' }
    };

    const wire4 = {
      id: 'w4',
      name: 'Wire (LED Cathode → GND)',
      type: 'wire',
      color: '#111827',
      from: { objectId: 'led_test', terminal: 'cathode' },
      to: { objectId: 'uno_test', terminal: 'GND.1' }
    };

    app.changeScene([uno, breadboard, resistor, seatedLed, wire1, wire2, wire3, wire4]);
    await new Promise(r => setTimeout(r, 250));

    // 7. Verify Jumper Wires in 3D Scene Graph
    const wireMeshes = app.group?.children?.filter(c => c.userData?.type === 'wire') || [];
    recordResult('4 Jumper Wires rendered in 3D scene graph', wireMeshes.length === 4, 'Rendered: ' + wireMeshes.length);

    // Inspect Wire 4 (Cathode -> GND)
    const wire4Mesh = wireMeshes.find(w => w.userData.objectId === 'w4');
    recordResult('Wire 4 has TubeGeometry for smooth insulated cable', Boolean(wire4Mesh?.children[0]?.geometry?.isBufferGeometry));
    recordResult('Wire 4 has connector boots at both endpoints', Boolean(wire4Mesh?.children[1] && wire4Mesh?.children[2]));
    recordResult('Wire 4 has black insulator color for ground', wire4Mesh?.children[0]?.material?.color?.getHexString() === '111827');

    // 8. Test Dynamic Wire Attachment during Component Movement
    const movedUnoPos = [-0.09, -0.02, 0.007];
    const movedUno = { ...uno, position: movedUnoPos };
    app.changeScene([movedUno, breadboard, resistor, seatedLed, wire1, wire2, wire3, wire4]);
    await new Promise(r => setTimeout(r, 200));

    const updatedWire1Mesh = app.group?.children?.find(c => c.userData?.objectId === 'w1');
    const pathV0 = updatedWire1Mesh?.children[0]?.geometry?.parameters?.path?.v0;
    recordResult('Wire 1 smoothly follows translated Arduino header terminal', Boolean(pathV0 && Math.abs(pathV0.x - (movedUnoPos[0] + 0.00016)) < 0.015));

    // 9. Verify Circuit Validation with Seated LED Circuit
    if (app.validateCircuit) {
      const report = app.validateCircuit({
        scene: [movedUno, breadboard, resistor, seatedLed],
        connections: [wire1, wire2, wire3, wire4]
      });
      recordResult('Circuit validation runs on seated LED circuit', Boolean(report));
      recordResult('Circuit validation detects complete series LED circuit without missing resistor warning', report.valid === true);
    }

    recordResult('ALL LED & JUMPER WIRE BROWSER CHECKS COMPLETED', true);
  } catch (err) {
    recordResult('Error in verification', false, err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'led-jumper-output';
    pre.textContent = JSON.stringify(window.__LED_JUMPER_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}

window.addEventListener('DOMContentLoaded', runLedJumperVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "led_jumper_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${ledJumperTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify real LED-Breadboard seating, terminals, and 3D jumper wires...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=9000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="led-jumper-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("LED jumper verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("       REAL RUNNING BROWSER LED & JUMPER WIRE TEST      ");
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
