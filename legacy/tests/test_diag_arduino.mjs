import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const CHROME_PATH = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const distIndexPath = path.resolve('dist', 'index.html');
const rawHtml = fs.readFileSync(distIndexPath, 'utf8')
  .replace(/src="\/assets\//g, 'src="./assets/')
  .replace(/href="\/assets\//g, 'href="./assets/');

const diagScript = `
<script>
window.__DIAG_LOGS__ = [];
window.addEventListener('error', (e) => {
  window.__DIAG_LOGS__.push({
    type: 'error',
    message: e.message,
    filename: e.filename,
    lineno: e.lineno,
    colno: e.colno,
    stack: e.error ? e.error.stack : ''
  });
});
window.addEventListener('unhandledrejection', (e) => {
  window.__DIAG_LOGS__.push({
    type: 'unhandledrejection',
    reason: e.reason ? (e.reason.stack || e.reason.message || String(e.reason)) : ''
  });
});

async function runDiag() {
  try {
    await new Promise(r => setTimeout(r, 600));
    window.__DIAG_LOGS__.push({ type: 'info', msg: 'Mounted page' });

    // Switch to ECAD mode
    const ecadBtn = Array.from(document.querySelectorAll('.mode-switch button')).find(b => b.textContent.includes('ECAD'));
    if (ecadBtn) ecadBtn.click();
    await new Promise(r => setTimeout(r, 200));

    // 1. Check if clicking "+ Arduino UNO R3" in the left panel works
    const allBtns = Array.from(document.querySelectorAll('button'));
    const addArduinoBtn = allBtns.find(b => b.textContent.includes('Arduino UNO R3'));
    window.__DIAG_LOGS__.push({ type: 'info', msg: 'Found add button: ' + Boolean(addArduinoBtn) });

    if (addArduinoBtn) {
      window.__DIAG_LOGS__.push({ type: 'info', msg: 'Clicking add Arduino UNO R3 button...' });
      addArduinoBtn.click();
      await new Promise(r => setTimeout(r, 600));
    }

    // 2. Check if clicking Arduino UNO R3 in the Objects list works
    const objBtns = Array.from(document.querySelectorAll('.object-list button'));
    window.__DIAG_LOGS__.push({ type: 'info', msg: 'Object list count: ' + objBtns.length });
    const arduinoInList = objBtns.find(b => b.textContent.includes('Arduino UNO R3'));
    if (arduinoInList) {
      window.__DIAG_LOGS__.push({ type: 'info', msg: 'Clicking Arduino UNO R3 in object list...' });
      arduinoInList.click();
      await new Promise(r => setTimeout(r, 600));
    }

    const rootHtml = document.getElementById('root')?.innerHTML || '';
    window.__DIAG_LOGS__.push({ type: 'info', msg: 'Root HTML length: ' + rootHtml.length });
  } catch (err) {
    window.__DIAG_LOGS__.push({ type: 'caught_error', message: err.message, stack: err.stack });
  } finally {
    const pre = document.createElement('pre');
    pre.id = 'diag-output';
    pre.textContent = JSON.stringify(window.__DIAG_LOGS__, null, 2);
    document.body.appendChild(pre);
  }
}
window.addEventListener('DOMContentLoaded', runDiag);
</script>
`;

const testHtmlPath = path.resolve('dist', 'test_diag.html');
fs.writeFileSync(testHtmlPath, rawHtml.replace('</body>', diagScript + '</body>'), 'utf8');

const chromeProc = spawn(CHROME_PATH, [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--allow-file-access-from-files',
  '--enable-webgl',
  '--window-size=1280,800',
  '--virtual-time-budget=10000',
  '--dump-dom',
  `file:///${testHtmlPath.replace(/\\/g, '/')}`
]);

let stdout = '';
let stderr = '';
chromeProc.stdout.on('data', d => stdout += d);
chromeProc.stderr.on('data', d => stderr += d);
chromeProc.on('close', () => {
  try { fs.unlinkSync(testHtmlPath); } catch (_) {}
  const match = stdout.match(/<pre id="diag-output">([\s\S]*?)<\/pre>/);
  if (match) {
    console.log(match[1]);
  } else {
    console.log('No diag output found. STDOUT length:', stdout.length, 'STDERR:', stderr);
  }
});
