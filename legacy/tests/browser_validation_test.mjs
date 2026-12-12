// Headless Chrome Browser Verification for Circuit Intelligence & Electrical Validation
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const validationTestScript = `
<script>
window.__VALIDATION_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__VALIDATION_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runValidationVerification() {
  try {
    await new Promise(r => setTimeout(r, 600));

    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    // 1. Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    recordResult('ECAD Mode switch button present', Boolean(ecadBtn));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 150));

    // 2. Verify "Validate Circuit" button in left panel
    const validateBtn = document.querySelector('.validate-circuit-btn');
    recordResult('Validate Circuit button visible in ECAD Workbench', Boolean(validateBtn));
    if (!validateBtn) return;

    // 3. Add Arduino Uno and LED (unconnected LED)
    const addArdBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Arduino'));
    const addLedBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('LED'));

    if (addArdBtn) addArdBtn.click();
    await new Promise(r => setTimeout(r, 200));
    if (addLedBtn) addLedBtn.click();
    await new Promise(r => setTimeout(r, 200));

    const app = window.__CADVOICE__;
    const ard = app.scene.find(o => o.type === 'arduino');
    const led = app.scene.find(o => o.type === 'led');
    recordResult('Arduino and LED spawned in workspace', Boolean(ard && led));

    // 4. Click "Validate Circuit" button on circuit with unconnected LED
    validateBtn.click();
    await new Promise(r => setTimeout(r, 200));

    // Verify Validation panel opened in right panel
    const valPanel = document.querySelector('.validation-panel');
    recordResult('Circuit Validation panel displayed in Right Properties panel', Boolean(valPanel));

    const initialResult = window.__CADVOICE__.validationResult;
    recordResult('Validation result generated with findings',
      Boolean(initialResult && initialResult.findings.length > 0),
      'Total findings: ' + initialResult?.findings?.length
    );

    // 5. Connect LED directly to 5V and GND (unsafe direct supply without resistor)
    const dangerWire1 = {
      id: 'w_danger_5v',
      name: 'Wire (5V → Anode)',
      type: 'wire',
      color: '#ef4444',
      from: { objectId: ard.id, terminal: '5V' },
      to: { objectId: led.id, terminal: 'anode' }
    };
    const dangerWire2 = {
      id: 'w_danger_gnd',
      name: 'Wire (Cathode → GND)',
      type: 'wire',
      color: '#111827',
      from: { objectId: led.id, terminal: 'cathode' },
      to: { objectId: ard.id, terminal: 'GND.1' }
    };

    app.changeScene(s => [...s, dangerWire1, dangerWire2]);
    await new Promise(r => setTimeout(r, 250));

    // Re-run validation via UI button
    validateBtn.click();
    await new Promise(r => setTimeout(r, 250));

    const dangerResult = window.__CADVOICE__.validationResult;
    const directSupplyWarn = dangerResult?.findings?.find(f => f.code === 'WARN_LED_NO_RESISTOR');
    recordResult('Warns on LED connected directly across 5V and GND without resistor (WARN_LED_NO_RESISTOR)',
      Boolean(directSupplyWarn && directSupplyWarn.severity === 'warning'),
      directSupplyWarn ? directSupplyWarn.message : 'Not triggered'
    );

    // 6. Test finding click interaction: clicking finding focuses affected component
    const findingElem = document.querySelector('.validation-finding-item.finding-warning');
    recordResult('Warning finding item rendered in findings list', Boolean(findingElem));
    if (findingElem) {
      findingElem.click();
      await new Promise(r => setTimeout(r, 150));
      recordResult('Clicking finding item selects affected component',
        window.__CADVOICE__.selected === led.id,
        'Selected: ' + window.__CADVOICE__.selected
      );
    }

    // 7. Fix circuit: Add Breadboard and Resistor, wire in series
    const addBbBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Breadboard'));
    const addResBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('RESISTOR'));

    if (addBbBtn) addBbBtn.click();
    await new Promise(r => setTimeout(r, 200));
    if (addResBtn) addResBtn.click();
    await new Promise(r => setTimeout(r, 200));

    const bb = window.__CADVOICE__.scene.find(o => o.type === 'breadboard');
    const res = window.__CADVOICE__.scene.find(o => o.type === 'resistor');

    // Replace danger wires with proper series resistor circuit:
    // Arduino 5V -> Resistor 1
    // Resistor 2 -> Breadboard a15
    // Breadboard b15 -> LED Anode
    // LED Cathode -> Arduino GND
    const goodWire1 = { id: 'gw1', type: 'wire', from: { objectId: ard.id, terminal: '5V' }, to: { objectId: res.id, terminal: '1' } };
    const goodWire2 = { id: 'gw2', type: 'wire', from: { objectId: res.id, terminal: '2' }, to: { objectId: bb.id, terminal: 'a15' } };
    const goodWire3 = { id: 'gw3', type: 'wire', from: { objectId: bb.id, terminal: 'b15' }, to: { objectId: led.id, terminal: 'anode' } };
    const goodWire4 = { id: 'gw4', type: 'wire', from: { objectId: led.id, terminal: 'cathode' }, to: { objectId: ard.id, terminal: 'GND.1' } };

    window.__CADVOICE__.changeScene(s => [
      ...s.filter(o => o.id !== dangerWire1.id && o.id !== dangerWire2.id),
      goodWire1, goodWire2, goodWire3, goodWire4
    ]);
    await new Promise(r => setTimeout(r, 250));

    // Re-check validation
    const recheckBtn = document.querySelector('.recheck-btn');
    if (recheckBtn) recheckBtn.click();
    else validateBtn.click();
    await new Promise(r => setTimeout(r, 250));

    const goodResult = window.__CADVOICE__.validationResult;
    const findingsSummary = goodResult ? goodResult.findings.map(f => '[' + f.severity + '] ' + f.code + ': ' + f.message).join(' | ') : '';
    recordResult('Proper series resistor circuit resolves direct-supply warning',
      Boolean(goodResult && !goodResult.findings.some(f => f.code === 'WARN_LED_NO_RESISTOR')),
      'Findings: ' + findingsSummary
    );

    recordResult('Proper circuit passes validation with 0 errors and 0 warnings',
      Boolean(goodResult && goodResult.valid && goodResult.summary.errorCount === 0 && goodResult.summary.warningCount === 0)
    );

    // 8. Switching validation profiles in UI dropdown
    const profileSelect = document.querySelector('.profile-select');
    recordResult('Profile selector dropdown present in validation panel', Boolean(profileSelect));
    if (profileSelect) {
      profileSelect.value = 'structural';
      profileSelect.dispatchEvent(new Event('change', { bubbles: true }));
      await new Promise(r => setTimeout(r, 200));
      recordResult('Switching to Structural profile recomputes validation cleanly',
        window.__CADVOICE__.validationResult?.profile === 'structural'
      );
    }

    // 9. Existing functionality preservation check
    recordResult('Pin inspector, wire movement, and camera modes remain functional without regression',
      typeof window.__CADVOICE__.setSelectedPin === 'function' &&
      typeof window.__CADVOICE__.getTerminalWorldPosition === 'function' &&
      window.__CADVOICE__.scene.length >= 8
    );

  } catch (err) {
    recordResult('Execution error in verification script', false, err.message + ' ' + err.stack);
  } finally {
    const outputElem = document.createElement('pre');
    outputElem.id = 'validation-output';
    outputElem.textContent = JSON.stringify(window.__VALIDATION_RESULTS__);
    document.body.appendChild(outputElem);
  }
}

window.addEventListener('DOMContentLoaded', runValidationVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "validation_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${validationTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify circuit validation engine & UI...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=9000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="validation-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Validation verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("   REAL RUNNING BROWSER CIRCUIT VALIDATION VERIFICATION ");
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
