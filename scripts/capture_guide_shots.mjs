#!/usr/bin/env node
/**
 * 自動化生成 guide.html「介面功能圖解導覽」之靜態編號標註截圖（WebP）
 * - 以 dist/demo-site/ 作為乾淨展示環境，隱藏 #twDemoTopBar 讓截圖代表正式純淨介面
 * - 依 DOM 元素真實座標即時疊加 ①②③④ 標註框後截圖存至 docs/images/guide/
 */
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const siteDir = path.join(rootDir, 'dist', 'demo-site');
const outDir = path.join(rootDir, 'docs', 'images', 'guide');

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
  '.json': 'application/json; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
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
      expression: `(async () => { return await (${expr}); })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    return res?.result?.value;
  }
  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function applyCallouts(cdp, items) {
  await cdp.evalJS(`(() => {
    document.getElementById('twShotCalloutLayer')?.remove();
    const demoBar = document.getElementById('twDemoTopBar');
    if (demoBar) demoBar.style.display = 'none';
    const layer = document.createElement('div');
    layer.id = 'twShotCalloutLayer';
    layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:9999;';
    document.body.appendChild(layer);
    const items = ${JSON.stringify(items)};
    for (const it of items) {
      const el = document.querySelector(it.selector);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const box = document.createElement('div');
      box.style.cssText = 'position:fixed;border:2px solid #38bdf8;border-radius:10px;box-shadow:0 0 0 1px rgba(2,6,23,0.6),0 0 16px rgba(56,189,248,0.4);background:rgba(56,189,248,0.06);';
      box.style.left = Math.max(2, r.left - 3) + 'px';
      box.style.top = Math.max(2, r.top - 3) + 'px';
      box.style.width = Math.min(window.innerWidth - 4, r.width + 6) + 'px';
      box.style.height = Math.min(window.innerHeight - 4, r.height + 6) + 'px';
      const badge = document.createElement('div');
      badge.textContent = String(it.num);
      badge.style.cssText = 'position:absolute;top:-11px;left:-11px;width:24px;height:24px;border-radius:999px;background:#0284c7;color:#fff;border:2px solid #e0f2fe;font:700 13px/20px system-ui,sans-serif;text-align:center;box-shadow:0 2px 8px rgba(0,0,0,0.5);';
      if (r.top < 16) badge.style.top = '4px';
      if (r.left < 16) badge.style.left = '4px';
      box.appendChild(badge);
      layer.appendChild(box);
    }
  })()`);
}

async function clearCallouts(cdp) {
  await cdp.evalJS(`document.getElementById('twShotCalloutLayer')?.remove()`);
}

async function capture(cdp, filename) {
  await sleep(220);
  const res = await cdp.send('Page.captureScreenshot', { format: 'webp', quality: 82 });
  const dst = path.join(outDir, filename);
  fs.writeFileSync(dst, Buffer.from(res.data, 'base64'));
  const kb = (fs.statSync(dst).size / 1024).toFixed(1);
  console.log(`[guide:shots] ${filename} (${kb} KB)`);
  return fs.statSync(dst).size;
}

async function main() {
  if (!fs.existsSync(path.join(siteDir, 'index.html'))) {
    execFileSync(process.execPath, [path.join(rootDir, 'build_demo_site.mjs')], { cwd: rootDir, stdio: 'inherit' });
  }
  fs.mkdirSync(outDir, { recursive: true });
  const chromePath = findBrowserExecutable();
  if (!chromePath) throw new Error('No Chrome/Chromium/Edge executable found');

  const { server, origin } = await startServer(siteDir);
  const userDataDir = path.join(os.tmpdir(), `twstock_guide_shots_${Date.now()}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  const port = 9750 + Math.floor(Math.random() * 200);
  const proc = spawn(
    chromePath,
    ['--headless=new', '--no-sandbox', `--remote-debugging-port=${port}`, '--remote-allow-origins=*', '--disable-gpu', '--no-first-run', `--user-data-dir=${userDataDir}`, '--window-size=1280,780', `${origin}/stock.html`],
    { stdio: 'ignore' }
  );

  let cdp;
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
    if (!wsUrl) throw new Error('CDP attach failed');
    cdp = new CDP(wsUrl);
    await cdp.ready();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 780, deviceScaleFactor: 1, mobile: false });

    let totalBytes = 0;

    // 1. 總覽儀表板
    await cdp.send('Page.navigate', { url: `${origin}/stock.html` });
    await sleep(1100);
    await applyCallouts(cdp, [
      { num: 1, selector: '#kpiGrid' },
      { num: 2, selector: '#btnFetchPrices' },
      { num: 3, selector: '#chartNavHistory' },
      { num: 4, selector: '#btnToggleGuideMode' },
    ]);
    totalBytes += await capture(cdp, '01-portfolio-dashboard.webp');
    await clearCallouts(cdp);

    // 2. 股票總表（拉高視口至 1280×920，完整露出目標價視角列、三期燈號與 tfoot 小計且不被 Dock 遮擋）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 920, deviceScaleFactor: 1, mobile: false });
    await cdp.evalJS(`document.querySelector('.main-tab[data-tab="stocks"]')?.click()`);
    await sleep(500);
    await applyCallouts(cdp, [
      { num: 1, selector: '#btnFilterHolding' },
      { num: 2, selector: '#tab-stocks table' },
      { num: 3, selector: '#btnOpenDivInferFromStocks' },
    ]);
    totalBytes += await capture(cdp, '02-portfolio-stocks.webp');
    await clearCallouts(cdp);

    // 3. 新增交易與批次匯入（恢復 1280×780）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 780, deviceScaleFactor: 1, mobile: false });
    await cdp.evalJS(`(() => { document.querySelector('.main-tab[data-tab="ledger"]')?.click(); setTimeout(() => document.getElementById('btnTxModeBatch')?.click(), 120); })()`);
    await sleep(550);
    await applyCallouts(cdp, [
      { num: 1, selector: '#btnTxModeBatch' },
      { num: 2, selector: '#txBatchPanel' },
      { num: 3, selector: '#btnOpenTxExamples' },
    ]);
    totalBytes += await capture(cdp, '03-portfolio-import.webp');
    await clearCallouts(cdp);

    // 4. 個股 K 線與 AI（拉高視口至 1280×1520，確保副圖下方的 #panel-tech 第 4 點完整入鏡）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1520, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${origin}/analysis.html?code=2330` });
    await sleep(1250);
    await applyCallouts(cdp, [
      { num: 1, selector: '#btnModeMarket' },
      { num: 2, selector: '#quickDiagGrid' },
      { num: 3, selector: '#mainChartWrap' },
      { num: 4, selector: '#panel-tech' },
    ]);
    totalBytes += await capture(cdp, '04-analysis-stock.webp');
    await clearCallouts(cdp);

    // 5. 大盤戰情室（恢復 1280×780）
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 780, deviceScaleFactor: 1, mobile: false });
    await cdp.evalJS(`document.getElementById('btnModeMarket')?.click()`);
    await sleep(1100);
    await applyCallouts(cdp, [
      { num: 1, selector: '#marketUsMacroBar' },
      { num: 2, selector: '#marketIndexCards' },
      { num: 3, selector: '#marketDiagGrid' },
    ]);
    totalBytes += await capture(cdp, '05-analysis-market.webp');
    await clearCallouts(cdp);

    // 6. 底部 Dock 與設定選單
    await cdp.send('Page.navigate', { url: `${origin}/stock.html` });
    await sleep(900);
    await cdp.evalJS(`window.TWStock?.Dock?.openSubmenu?.()`);
    await sleep(250);
    await applyCallouts(cdp, [
      { num: 1, selector: '#twFloatingDock' },
      { num: 2, selector: '#twDockSettingsMenu .dock-submenu-panel' },
    ]);
    totalBytes += await capture(cdp, '06-dock-settings.webp');
    await clearCallouts(cdp);
    await cdp.evalJS(`window.TWStock?.Dock?.closeSubmenu?.()`);

    console.log(`[guide:shots] Done! Total size: ${(totalBytes / 1024).toFixed(1)} KB`);
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

main().catch((err) => {
  console.error('[guide:shots] FAILED:', err);
  process.exit(1);
});
