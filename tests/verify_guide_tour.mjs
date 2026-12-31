import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const siteDir = path.join(rootDir, 'dist', 'demo-site');
const guideImgDir = path.join(rootDir, 'docs', 'images', 'guide');

const EXPECTED_IMAGES = [
  '01-portfolio-dashboard.webp',
  '02-portfolio-stocks.webp',
  '03-portfolio-import.webp',
  '04-analysis-stock.webp',
  '05-analysis-market.webp',
  '06-dock-settings.webp',
];

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function findBrowserExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    for (const base of [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)) {
      candidates.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push(
      path.join('/', 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'),
      path.join('/', 'Applications', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')
    );
  } else {
    candidates.push('/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser');
  }
  return candidates.find((p) => p && fs.existsSync(p)) || '';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

function startServer(baseDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let rel = decodeURIComponent(reqUrl.pathname);
      if (rel === '/favicon.ico') { res.writeHead(204); res.end(); return; }
      if (rel === '/') rel = '/index.html';
      const full = path.resolve(baseDir, '.' + rel);
      if (!full.startsWith(baseDir) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        res.writeHead(404); res.end('Not found'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream' });
      fs.createReadStream(full).pipe(res);
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, origin: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }
  async ready() {
    if (this.ws.readyState === 1) return;
    await new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJS(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async () => { try { return { ok: true, val: await (${expr}) }; } catch (e) { return { ok: false, err: String(e) }; } })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    const v = res?.result?.value;
    if (!v || !v.ok) throw new Error(v?.err || 'evalJS failed');
    return v.val;
  }
  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function waitFor(cdp, expr, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if (await cdp.evalJS(expr)) return true;
    } catch (_) {}
    await sleep(120);
  }
  return false;
}

async function main() {
  // 1. 驗證 5 張圖解 webp 齊全且總體積合理
  let totalBytes = 0;
  for (const name of EXPECTED_IMAGES) {
    const p = path.join(guideImgDir, name);
    assert(fs.existsSync(p), `Missing guide screenshot: ${name}`);
    const sz = fs.statSync(p).size;
    assert(sz > 5000, `Guide screenshot too small/corrupt: ${name} (${sz} bytes)`);
    totalBytes += sz;
  }
  assert(totalBytes < 1500 * 1024, `Guide screenshots total size too large: ${totalBytes} bytes`);

  const chromePath = findBrowserExecutable();
  assert(chromePath, 'No Chrome/Chromium/Edge binary found');
  assert(fs.existsSync(path.join(siteDir, 'guide.html')), 'Run node build_demo_site.mjs before verify_guide_tour.mjs');

  const { server, origin } = await startServer(siteDir);
  const userDataDir = path.join(os.tmpdir(), `twstock_guide_test_${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  const port = 9650 + Math.floor(Math.random() * 200);
  const proc = spawn(
    chromePath,
    ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, '--remote-allow-origins=*', '--disable-gpu', '--no-first-run', `--user-data-dir=${userDataDir}`, '--window-size=1440,900', `${origin}/guide.html`],
    { stdio: 'ignore' }
  );

  let cdp;
  const pageErrors = [];
  const consoleErrors = [];
  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) { wsUrl = page.webSocketDebuggerUrl; break; }
      } catch (_) {}
      await sleep(200);
    }
    assert(wsUrl, 'Failed to connect CDP');
    cdp = new CDP(wsUrl);
    await cdp.ready();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    cdp.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(msg.params?.exceptionDetails?.text || 'exception');
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        consoleErrors.push((msg.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });

    // 2. guide.html 圖解情境切換與 Lightbox
    await cdp.send('Page.navigate', { url: `${origin}/guide.html` });
    assert(await waitFor(cdp, `Boolean(document.querySelectorAll('#guideVisualTabs button').length === 6)`), 'guide.html missing 6 visual guide tabs');
    for (let i = 0; i < 6; i++) {
      await cdp.evalJS(`document.querySelectorAll('#guideVisualTabs button')[${i}].click()`);
      assert(await waitFor(cdp, `(() => { const img = document.querySelector('#guideVisualBody img'); return Boolean(img && img.complete && img.naturalWidth > 100); })()`), `guide scene ${i} image failed to load`);
    }
    await cdp.evalJS(`document.getElementById('btnGuideVisualZoom')?.click()`);
    assert(await waitFor(cdp, `!document.getElementById('guideLightboxModal')?.classList.contains('hidden')`), 'guide lightbox did not open');
    await cdp.evalJS(`document.getElementById('btnCloseGuideLightbox')?.click()`);
    assert(await waitFor(cdp, `document.getElementById('guideLightboxModal')?.classList.contains('hidden')`), 'guide lightbox did not close');

    // 3. stock.html 引導模式 + 實數算式 Popover + 6 步聚光燈導覽
    await cdp.send('Page.navigate', { url: `${origin}/stock.html` });
    assert(await waitFor(cdp, `Boolean(document.getElementById('btnToggleGuideMode') && document.getElementById('kpiGrid')?.textContent?.includes('$'))`), 'stock.html not ready');
    await cdp.evalJS(`document.getElementById('btnToggleGuideMode').click()`);
    assert(await cdp.evalJS(`document.documentElement.classList.contains('guide-mode-on')`), 'guide-mode-on not toggled on stock.html');
    await cdp.evalJS(`document.querySelector('[data-guide-badge="kpi-equity"]')?.click()`);
    const popText = await cdp.evalJS(`document.getElementById('twGuideFormulaPopover')?.textContent || ''`);
    assert(popText.includes('目前持股淨權益') && popText.includes('$'), `stock formula popover invalid: ${popText}`);
    await cdp.evalJS(`document.querySelector('.main-tab[data-tab="stocks"]')?.click()`);
    assert(await waitFor(cdp, `Boolean(document.querySelector('[data-guide-badge="stock-weighted-upside"]'))`), 'stock-weighted-upside guide badge missing');
    await cdp.evalJS(`document.querySelector('[data-guide-badge="stock-weighted-upside"]')?.click()`);
    const wuPopText = await cdp.evalJS(`document.getElementById('twGuideFormulaPopover')?.textContent || ''`);
    assert(wuPopText.includes('淨值加權空間') && wuPopText.includes('實算：') && wuPopText.includes('%'), `weighted upside formula popover invalid: ${wuPopText}`);
    await cdp.evalJS(`document.getElementById('btnToggleGuideMode').click()`);

    // 3b. stock.html 下載範例範本彈窗（取代原本的 ./example/ 目錄連結）
    await cdp.evalJS(`(() => { document.querySelector('.main-tab[data-tab="ledger"]')?.click(); document.getElementById('btnTxModeBatch')?.click(); document.getElementById('btnOpenTxExamples')?.click(); })()`);
    assert(await waitFor(cdp, `Boolean(document.getElementById('exampleTemplatesModal') && !document.getElementById('exampleTemplatesModal').classList.contains('hidden'))`), 'exampleTemplatesModal did not open');
    await cdp.evalJS(`document.getElementById('btnCloseExampleTemplatesModal')?.click()`);
    assert(await waitFor(cdp, `Boolean(document.getElementById('exampleTemplatesModal')?.classList.contains('hidden'))`), 'exampleTemplatesModal did not close');

    // 3c. stock.html 7 步聚光燈導覽（含最後一步展開設定選單並自動收合）
    await cdp.evalJS(`document.getElementById('btnStartPageTour').click()`);
    assert(await waitFor(cdp, `!document.getElementById('twTourCard')?.classList.contains('hidden')`), 'stock tour card did not open');
    let stepsSeen = 1;
    let sawSettingsStep = false;
    for (let i = 0; i < 8; i++) {
      const ov = await cdp.evalJS(`document.documentElement.scrollWidth - window.innerWidth`);
      assert(ov <= 1, `stock tour step ${i + 1} horizontal overflow: ${ov}`);
      const cardTxt = await cdp.evalJS(`document.getElementById('twTourCard')?.textContent || ''`);
      if (cardTxt.includes('共用設定選單')) sawSettingsStep = true;
      const hasNext = await cdp.evalJS(`Boolean(document.querySelector('[data-tour-action="next"]'))`);
      if (!hasNext) break;
      await cdp.evalJS(`document.querySelector('[data-tour-action="next"]').click()`);
      await sleep(260);
      stepsSeen++;
    }
    assert(stepsSeen >= 6, `Expected stock tour >= 6 steps, saw ${stepsSeen}`);
    assert(sawSettingsStep, 'Expected stock tour to include Dock settings step');
    await cdp.evalJS(`document.querySelector('[data-tour-action="close"]')?.click()`);
    await sleep(120);
    assert(await cdp.evalJS(`Boolean(document.getElementById('twDockSettingsMenu')?.classList.contains('hidden'))`), 'Dock settings menu should auto-close after tour ends');

    // 4. analysis.html 引導模式 + 實數算式 Popover + 5 步聚光燈導覽（含自動切大盤）
    await cdp.send('Page.navigate', { url: `${origin}/analysis.html?code=2330` });
    assert(await waitFor(cdp, `Boolean(document.getElementById('btnToggleGuideMode') && document.getElementById('quickDiagGrid')?.textContent?.includes('2330'))`), 'analysis.html not ready');
    await cdp.evalJS(`document.getElementById('btnToggleGuideMode').click()`);
    await cdp.evalJS(`document.querySelector('[data-guide-badge="diag-52w"]')?.click()`);
    const aPopText = await cdp.evalJS(`document.getElementById('twGuideFormulaPopover')?.textContent || ''`);
    assert(aPopText.includes('2330') && aPopText.includes('52W'), `analysis formula popover invalid: ${aPopText}`);
    await cdp.evalJS(`document.getElementById('btnToggleGuideMode').click()`);

    await cdp.evalJS(`document.getElementById('btnStartPageTour').click()`);
    assert(await waitFor(cdp, `!document.getElementById('twTourCard')?.classList.contains('hidden')`), 'analysis tour card did not open');
    for (let i = 0; i < 6; i++) {
      const hasNext = await cdp.evalJS(`Boolean(document.querySelector('[data-tour-action="next"]'))`);
      if (!hasNext) break;
      await cdp.evalJS(`document.querySelector('[data-tour-action="next"]').click()`);
      await sleep(260);
    }
    await cdp.evalJS(`document.querySelector('[data-tour-action="close"]')?.click()`);

    assert.deepEqual(pageErrors, [], `Page errors: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(consoleErrors, [], `Console errors: ${JSON.stringify(consoleErrors)}`);
    console.log(`[verify_guide_tour] PASSED (6 webp=${(totalBytes / 1024).toFixed(1)} KB, guide lightbox, example modal, stock & analysis live-formula popovers, spotlight tours incl. Dock settings, 0 errors).`);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error('[verify_guide_tour] FAILED:', err);
  process.exit(1);
});
