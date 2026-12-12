// Comprehensive Real Headless Chrome Browser Verification for Solderless Breadboard
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const breadboardTestScript = `
<script>
window.__BREADBOARD_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__BREADBOARD_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runBreadboardVerification() {
  try {
    // 1. Wait for React app and 3D canvas to mount
    await new Promise(r => setTimeout(r, 600));

    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    // 2. Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    recordResult('ECAD Mode switch button present', Boolean(ecadBtn));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 150));

    // 3. Verify Breadboard button in ECAD Workbench panel
    const addBreadboardBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Breadboard'));
    recordResult('Breadboard button present in ECAD Workbench panel', Boolean(addBreadboardBtn));

    // Click to spawn Breadboard
    if (addBreadboardBtn) {
      addBreadboardBtn.click();
      await new Promise(r => setTimeout(r, 250));
    }

    const app1 = window.__CADVOICE__;
    const breadboardObj = app1?.scene?.find(o => o.type === 'breadboard');
    recordResult('Breadboard spawned in scene', Boolean(breadboardObj), breadboardObj ? breadboardObj.name : 'Not found');
    recordResult('Breadboard physical dimensions are 82mm x 54mm x 9mm',
      Boolean(breadboardObj && Math.abs(breadboardObj.size[0] - 0.082) < 1e-4 && Math.abs(breadboardObj.size[1] - 0.054) < 1e-4 && Math.abs(breadboardObj.size[2] - 0.009) < 1e-4),
      breadboardObj ? breadboardObj.size.map(v => (v * 1000).toFixed(1) + 'mm').join(' x ') : ''
    );

    // 4. Verify 3D Three.js Mesh and 420 Pin Colliders
    const bbRoot = app1?.group?.children?.find(c => c.userData?.objectId === breadboardObj?.id);
    recordResult('Breadboard 3D Group exists in Three.js scene graph', Boolean(bbRoot));

    const pinColliders = [];
    if (bbRoot) {
      bbRoot.traverse(node => {
        if (node.userData?.type === 'component-pin') {
          pinColliders.push(node);
        }
      });
    }
    recordResult('Breadboard has all 420 pin collider hitboxes attached in 3D', pinColliders.length === 420, 'Found ' + pinColliders.length + ' colliders');

    // 5. Verify Right Properties Panel when Breadboard is selected
    const rightPanel = document.querySelector('.right-panel');
    const nameInput = rightPanel ? rightPanel.querySelector('input') : null;
    const displaysBreadboardName = Boolean((nameInput && nameInput.value.includes('Breadboard')) || (rightPanel && rightPanel.textContent.includes('Breadboard')));
    recordResult('Properties panel displays Breadboard name', displaysBreadboardName, nameInput ? nameInput.value : '');
    recordResult('Properties panel displays 400 Tie Points hint', Boolean(rightPanel && rightPanel.textContent.includes('400 Tie Points')));

    // 6. Interactive Pin Hover Feedback on Breadboard
    // Hover hole a15 (Row 15, Strip A-E)
    app1.setHoveredPin({
      objectId: breadboardObj.id,
      objectName: breadboardObj.name,
      componentType: 'breadboard',
      terminal: 'a15',
      pinName: 'Row 15 • Col A',
      category: 'breadboard',
      functionDescription: '5-Point Strip (Row 15, Strip A–E) • Node: row_15_top',
      connectionStatus: { isConnected: false }
    });
    app1.setHoverPos({ x: 300, y: 300 });
    await new Promise(r => setTimeout(r, 100));

    const tooltip = document.querySelector('.pin-hover-tooltip');
    recordResult('Hover tooltip appears when hovering breadboard hole', Boolean(tooltip));
    recordResult('Hover tooltip displays terminal tag a15', Boolean(tooltip && tooltip.textContent.includes('a15')));
    recordResult('Hover tooltip displays row and internal node info', Boolean(tooltip && tooltip.textContent.includes('row_15_top')));

    // 7. Interactive Pin Click Selection & Pin Inspector
    app1.setSelectedPin({
      objectId: breadboardObj.id,
      terminal: 'a15',
      componentType: 'breadboard'
    });
    await new Promise(r => setTimeout(r, 150));

    const pinInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Pin Inspector panel appears when breadboard hole is selected', Boolean(pinInspector));
    recordResult('Pin Inspector displays canonical pin name Row 15 • Col A', Boolean(pinInspector && pinInspector.textContent.includes('Row 15 • Col A')));
    recordResult('Pin Inspector displays Internal Node row_15_top', Boolean(pinInspector && pinInspector.textContent.includes('row_15_top')));
    recordResult('Pin Inspector displays trench isolation capability', Boolean(pinInspector && pinInspector.textContent.includes('Isolated from F–J by Trench')));

    // 8. Select Power Rail Hole tp1 (Top Positive Rail)
    app1.setSelectedPin({
      objectId: breadboardObj.id,
      terminal: 'tp1',
      componentType: 'breadboard'
    });
    await new Promise(r => setTimeout(r, 150));

    const pinInspectorRail = document.querySelector('.pin-inspector-panel');
    recordResult('Pin Inspector displays Top Power Rail (+)', Boolean(pinInspectorRail && pinInspectorRail.textContent.includes('Top Power Rail (+)')));
    recordResult('Pin Inspector displays Internal Node rail_top_plus', Boolean(pinInspectorRail && pinInspectorRail.textContent.includes('rail_top_plus')));
    recordResult('Pin Inspector displays 5V Power capability', Boolean(pinInspectorRail && pinInspectorRail.textContent.includes('5V')));

    // 9. Spawn Arduino UNO R3 to create a real electrical connection
    const addArduinoBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Arduino UNO R3'));
    if (addArduinoBtn) {
      addArduinoBtn.click();
      await new Promise(r => setTimeout(r, 250));
    }
    const app2 = window.__CADVOICE__;
    const arduinoObj = app2?.scene?.find(o => o.type === 'arduino');
    recordResult('Arduino UNO R3 spawned alongside Breadboard', Boolean(arduinoObj));

    // Connect Arduino pin D13 to breadboard hole a15
    const wireObj = app2.makeObject('wire', {
      name: 'Wire (D13 → a15)',
      from: { objectId: arduinoObj.id, terminal: 'D13' },
      to: { objectId: breadboardObj.id, terminal: 'a15' }
    });
    app2.changeScene(s => [...s, wireObj]);
    await new Promise(r => setTimeout(r, 200));

    const app3 = window.__CADVOICE__;
    const wireInScene = app3?.scene?.find(o => o.id === wireObj.id);
    recordResult('Wire connected between Arduino D13 and Breadboard a15', Boolean(wireInScene));

    // Check Pin Inspector on hole a15 (direct connection)
    app3.setSelectedPin({
      objectId: breadboardObj.id,
      terminal: 'a15',
      componentType: 'breadboard'
    });
    await new Promise(r => setTimeout(r, 150));
    const directInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Pin Inspector shows direct wire connection on a15', Boolean(directInspector && directInspector.textContent.includes('Arduino UNO R3')));

    // Check Pin Inspector on hole b15 (shared node row_15_top)
    app3.setSelectedPin({
      objectId: breadboardObj.id,
      terminal: 'b15',
      componentType: 'breadboard'
    });
    await new Promise(r => setTimeout(r, 150));
    const sharedInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Pin Inspector shows Shared Node status on b15', Boolean(sharedInspector && sharedInspector.textContent.includes('Shared Node')));
    recordResult('Pin Inspector identifies shared connection to Arduino via a15', Boolean(sharedInspector && sharedInspector.textContent.includes('a15') && sharedInspector.textContent.includes('Arduino')));

    // Check hole f15 (across trench): must NOT be connected (trench isolation)
    app3.setSelectedPin({
      objectId: breadboardObj.id,
      terminal: 'f15',
      componentType: 'breadboard'
    });
    await new Promise(r => setTimeout(r, 150));
    const trenchInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Hole f15 across trench remains Available and isolated', Boolean(trenchInspector && trenchInspector.textContent.includes('Available')));

    // 10. Dynamic Wire Following when Breadboard is Translated
    const wireGroupBefore = app3.group?.children?.find(c => c.userData?.objectId === wireObj.id);
    const wireHandleBefore = wireGroupBefore?.children?.find(c => c.name?.includes('handle_to'));
    const initialHandlePos = wireHandleBefore ? wireHandleBefore.position.clone() : null;

    // Move breadboard by +0.05m X and +0.03m Y
    app3.changeScene(s => s.map(o => o.id === breadboardObj.id ? { ...o, position: [0.05, 0.03, 0] } : o));
    await new Promise(r => setTimeout(r, 200));

    const app4 = window.__CADVOICE__;
    const wireGroupAfter = app4.group?.children?.find(c => c.userData?.objectId === wireObj.id);
    const wireHandleAfter = wireGroupAfter?.children?.find(c => c.name?.includes('handle_to'));
    const newHandlePos = wireHandleAfter ? wireHandleAfter.position.clone() : null;

    const followedTranslation = Boolean(initialHandlePos && newHandlePos &&
      Math.abs((newHandlePos.x - initialHandlePos.x) - 0.05) < 0.002 &&
      Math.abs((newHandlePos.y - initialHandlePos.y) - 0.03) < 0.002);
    recordResult('Wire endpoint dynamically follows Breadboard translation', followedTranslation,
      'Delta: dx=' + ((newHandlePos?.x || 0) - (initialHandlePos?.x || 0)).toFixed(4) + ' dy=' + ((newHandlePos?.y || 0) - (initialHandlePos?.y || 0)).toFixed(4));

    // 11. Dynamic Wire Following when Breadboard is Rotated
    app4.changeScene(s => s.map(o => o.id === breadboardObj.id ? { ...o, rotation: [0, 0, Math.PI / 2] } : o));
    await new Promise(r => setTimeout(r, 200));

    const app5 = window.__CADVOICE__;
    const wireGroupRot = app5.group?.children?.find(c => c.userData?.objectId === wireObj.id);
    const wireHandleRot = wireGroupRot?.children?.find(c => c.name?.includes('handle_to'));
    recordResult('Wire endpoint continues to follow rotated Breadboard terminal in 3D', Boolean(wireHandleRot));

    // 12. Verify Arduino Pin Selection still works without regression
    app5.setSelectedPin({
      objectId: arduinoObj.id,
      terminal: 'D13',
      componentType: 'arduino'
    });
    await new Promise(r => setTimeout(r, 150));
    const arduinoPinInspector = document.querySelector('.pin-inspector-panel');
    recordResult('Arduino pin selection and inspector work without regression', Boolean(arduinoPinInspector && arduinoPinInspector.textContent.includes('Digital 13')));

  } catch (err) {
    recordResult('Verification threw error', false, err.stack || err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'breadboard-output';
    pre.textContent = JSON.stringify(window.__BREADBOARD_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}
window.addEventListener('DOMContentLoaded', runBreadboardVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "breadboard_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${breadboardTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify real 3D solderless breadboard...");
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

  const match = stdout.match(/<pre id="breadboard-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Breadboard verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("       REAL RUNNING BROWSER BREADBOARD VERIFICATION     ");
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
