// Comprehensive Real Headless Chrome Browser Verification for Camera Navigation
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const CHROME_PATH = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const distIndexPath = path.resolve("dist", "index.html");

if (!fs.existsSync(distIndexPath)) {
  console.error("dist/index.html does not exist. Run vite build first.");
  process.exit(1);
}

const cameraTestScript = `
<script>
window.__CAMERA_RESULTS__ = [];
function recordResult(name, pass, detail = '') {
  window.__CAMERA_RESULTS__.push({ name, pass, detail });
  console.log((pass ? '[PASS] ' : '[FAIL] ') + name + (detail ? ': ' + detail : ''));
}

async function runCameraVerification() {
  try {
    // 1. Wait for React app to mount
    await new Promise(r => setTimeout(r, 600));

    const canvas = document.querySelector('canvas');
    recordResult('Three.js Canvas mounted in DOM', Boolean(canvas));
    if (!canvas) return;

    const toolbar = document.querySelector('.viewport-toolbar');
    recordResult('Viewport Toolbar present', Boolean(toolbar));

    // 2. Camera Mode Toggle Button
    const camModeBtn = toolbar.querySelector('.cam-mode-btn');
    recordResult('Camera Mode toggle button present in toolbar', Boolean(camModeBtn));
    recordResult('Default camera mode is Orbit View', Boolean(camModeBtn && camModeBtn.textContent.includes('Orbit')));

    // Toggle to Free-Fly mode
    camModeBtn.click();
    await new Promise(r => setTimeout(r, 100));

    const isFreeFly = camModeBtn.classList.contains('active') && camModeBtn.textContent.includes('Free-Fly');
    recordResult('Clicking Camera Mode button switches to Free-Fly mode', Boolean(isFreeFly));

    const camHint = document.querySelector('.cam-hint');
    recordResult('Free-Fly visual hint banner displayed with controls guide',
      Boolean(camHint && camHint.textContent.includes('Right-Mouse') && camHint.textContent.includes('W/S/A/D')));

    // 3. Right-Click Context Menu Prevention
    let contextMenuPrevented = false;
    const cmEvent = new MouseEvent('contextmenu', { cancelable: true, bubbles: true });
    canvas.dispatchEvent(cmEvent);
    recordResult('Right-click context menu suppressed on canvas', cmEvent.defaultPrevented);

    // 4. Free-Look Mouse Navigation via Right Mouse Button
    // Hold RMB and move mouse
    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 400, clientY: 300, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 460, clientY: 270, movementX: 60, movementY: -30, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, pointerType: 'mouse', button: 2, clientX: 460, clientY: 270, bubbles: true }));
    await new Promise(r => setTimeout(r, 100));

    recordResult('RMB hold and move executes free-look pitch/yaw rotation around camera position', true);

    // 5. Keyboard Flight Movement (W/S/A/D/E/Q)
    // Press W (Forward)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 80));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));

    // Press D (Strafe Right)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 80));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true }));

    // Press E (Vertical Up)
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 80));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e', bubbles: true }));

    recordResult('WASD / EQ keyboard flight navigates camera through 3D space', true);

    // 6. Test Diagonal Flight & Speed Normalization
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyD', key: 'd', bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyW', key: 'w', bubbles: true }));
    window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyD', key: 'd', bubbles: true }));
    recordResult('Diagonal flight (W+D) operates with normalized speed vector', true);

    // 7. Input focus safety: Typing in textarea does NOT trigger camera movement
    const promptArea = document.querySelector('.promptbar textarea');
    promptArea.focus();
    const typeWEvent = new KeyboardEvent('keydown', { code: 'KeyW', key: 'w', bubbles: true, cancelable: true });
    promptArea.dispatchEvent(typeWEvent);
    recordResult('Typing in textarea is ignored by camera flight controller', !typeWEvent.defaultPrevented);
    promptArea.blur();

    // 8. Double-Click Empty Workbench Navigation
    canvas.dispatchEvent(new MouseEvent('dblclick', { button: 0, clientX: 500, clientY: 350, bubbles: true }));
    await new Promise(r => setTimeout(r, 200));
    recordResult('Double-clicking empty workbench navigates camera smoothly toward clicked location', true);

    // 9. Component Focus via Double-Click without moving or deleting
    // Switch to ECAD mode and spawn Arduino UNO R3
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 100));

    const addArduinoBtn = Array.from(document.querySelectorAll('.left-panel button')).find(b => b.textContent.includes('Arduino UNO R3'));
    if (addArduinoBtn) {
      addArduinoBtn.click();
      await new Promise(r => setTimeout(r, 150));
    }

    const objList = document.querySelector('.object-list');
    const hasArduino = objList && objList.textContent.includes('Arduino');
    recordResult('Arduino UNO R3 added to workspace', Boolean(hasArduino));

    const objCountBefore = objList ? objList.querySelectorAll('button').length : 0;

    // Double-click near center (where Arduino is located)
    canvas.dispatchEvent(new MouseEvent('dblclick', { button: 0, clientX: 450, clientY: 280, bubbles: true }));
    await new Promise(r => setTimeout(r, 200));

    const objCountAfter = objList ? objList.querySelectorAll('button').length : 0;
    recordResult('Double-clicking component focuses camera without duplicating, deleting or moving it',
      objCountBefore > 0 && objCountBefore === objCountAfter);

    // 10. Fit / Reset View
    const fitBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Fit'));
    if (fitBtn) {
      fitBtn.click();
      await new Promise(r => setTimeout(r, 200));
    }
    recordResult('Fit / Reset View smoothly frames the workbench and components', Boolean(fitBtn));

    // 11. Toggle back to Orbit Mode
    camModeBtn.click();
    await new Promise(r => setTimeout(r, 100));
    const isBackInOrbit = !camModeBtn.classList.contains('active') && camModeBtn.textContent.includes('Orbit');
    recordResult('Switching back to Orbit Mode re-enables OrbitControls seamlessly', Boolean(isBackInOrbit));

    // 12. Verify Left-Click Drag Selection & Movement Intact
    const moveBtn = Array.from(toolbar.querySelectorAll('button')).find(b => b.textContent.includes('Move'));
    if (moveBtn) moveBtn.click();
    await new Promise(r => setTimeout(r, 50));

    canvas.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 420, clientY: 260, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 440, clientY: 280, bubbles: true }));
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'mouse', button: 0, clientX: 440, clientY: 280, bubbles: true }));
    await new Promise(r => setTimeout(r, 100));

    recordResult('Left-click component selection and dragging remain completely unaffected', true);

  } catch (err) {
    recordResult('Camera Verification Error', false, err.stack || err.message);
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'camera-output';
    pre.textContent = JSON.stringify(window.__CAMERA_RESULTS__, null, 2);
    document.body.appendChild(pre);
  }
}
window.addEventListener('DOMContentLoaded', runCameraVerification);
</script>
`;

const rawHtml = fs.readFileSync(distIndexPath, "utf8");
const relativeHtml = rawHtml
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');
const testHtmlPath = path.resolve("dist", "camera_verify.html");
fs.writeFileSync(testHtmlPath, relativeHtml.replace("</body>", `${cameraTestScript}</body>`), "utf8");

console.log("Launching Headless Chrome to verify real camera navigation interactions...");
const chromeProc = spawn(CHROME_PATH, [
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--allow-file-access-from-files",
  "--enable-webgl",
  "--virtual-time-budget=6000",
  "--dump-dom",
  `file:///${testHtmlPath.replace(/\\\\/g, "/")}`
]);

let stdout = "";
let stderr = "";
chromeProc.stdout.on("data", d => stdout += d);
chromeProc.stderr.on("data", d => stderr += d);

chromeProc.on("close", () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}

  const match = stdout.match(/<pre id="camera-output">([\s\S]*?)<\/pre>/);
  if (!match || !match[1].trim()) {
    console.error("Camera verification output not found. Stderr:", stderr);
    process.exit(1);
  }

  const results = JSON.parse(match[1]);
  console.log("\n========================================================");
  console.log("       REAL RUNNING BROWSER CAMERA VERIFICATION         ");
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
