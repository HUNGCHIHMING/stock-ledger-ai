import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import {
  DEMO_STOCK_CODES,
  DEMO_STOCK_META,
  buildDemoPortfolioData,
  getDemoReferenceDate,
} from '../src/demo/seed_portfolio.js';
import {
  getDemoStockBundle,
  getDemoMarketBundle,
  getDemoCloudAiResult,
  extendCandlesToDate,
} from '../src/demo/seed_market.js';
import { calcPortfolioSummary } from '../src/portfolio/engine.js';
import { computeLookthroughExposure } from '../src/portfolio/etf_lookthrough.js';
import { calcAll } from '../src/indicators/indicators.js';
import { calcQuickDiagnosis } from '../src/indicators/quick_diag.js';
import { diagnoseTechnicalLocal, diagnoseMarketLocal } from '../src/ai/local_diag.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const siteDir = path.join(rootDir, 'dist', 'demo-site');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function findBrowserExecutable() {
  const candidates = [];
  if (process.env.CHROME_PATH) candidates.push(process.env.CHROME_PATH);
  if (process.platform === 'win32') {
    const pf = process.env.PROGRAMFILES || '';
    const pf86 = process.env['PROGRAMFILES(X86)'] || '';
    const localApp = process.env.LOCALAPPDATA || '';
    for (const base of [pf, pf86, localApp].filter(Boolean)) {
      candidates.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
      candidates.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    }
  } else if (process.platform === 'darwin') {
    candidates.push(path.join('/', 'Applications', 'Google Chrome.app', 'Contents', 'MacOS', 'Google Chrome'));
    candidates.push(path.join('/', 'Applications', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'));
    candidates.push(path.join('/', 'Applications', 'Microsoft Edge.app', 'Contents', 'MacOS', 'Microsoft Edge'));
  } else {
    candidates.push(
      path.join('/', 'usr', 'bin', 'google-chrome'),
      path.join('/', 'usr', 'bin', 'chromium'),
      path.join('/', 'usr', 'bin', 'chromium-browser')
    );
  }
  return candidates.find((p) => p && fs.existsSync(p)) || '';
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.csv': 'text/csv; charset=utf-8',
};

function startStaticServer(baseDir) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let rel = decodeURIComponent(reqUrl.pathname);
        if (rel === '/favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }
        if (rel === '/') rel = '/index.html';
        const full = path.resolve(baseDir, '.' + rel);
        if (!full.startsWith(baseDir)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }
        if (!fs.existsSync(full) || !fs.statSync(full).isFile()) {
          res.writeHead(404);
          res.end(`Not Found: ${rel}`);
          return;
        }
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream' });
        fs.createReadStream(full).pipe(res);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, port: addr.port, origin: `http://127.0.0.1:${addr.port}` });
    });
  });
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 1;
    this.pending = new Map();
    this.events = [];
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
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
      const t = setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 15000);
      this.pending.set(id, {
        resolve: (r) => {
          clearTimeout(t);
          resolve(r);
        },
        reject: (e) => {
          clearTimeout(t);
          reject(e);
        },
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalJS(expr) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async function(){ try { return { ok: true, val: await (${expr}) }; } catch(e) { return { ok: false, err: (e && e.message) + '\\n' + (e && e.stack) }; } })()`,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) throw new Error(JSON.stringify(res.exceptionDetails));
    const v = res.result.value;
    if (!v.ok) throw new Error(v.err);
    return v.val;
  }
  close() {
    try {
      this.ws.close();
    } catch (_) {}
  }
}

async function waitForPage(cdp, checkExpr, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const ok = await cdp.evalJS(checkExpr);
      if (ok) return true;
    } catch (_) {}
    await sleep(150);
  }
  return false;
}

async function runPartA() {
  // 1. 建置隔離驗證
  execFileSync(process.execPath, [path.join(rootDir, 'build_demo_site.mjs')], {
    cwd: rootDir,
    stdio: 'pipe',
  });
  assert(fs.existsSync(path.join(siteDir, '.nojekyll')), 'dist/demo-site/.nojekyll missing');
  assert(fs.existsSync(path.join(siteDir, 'js', 'demo.bundle.js')), 'dist/demo-site/js/demo.bundle.js missing');
  assert(!fs.existsSync(path.join(rootDir, 'js', 'demo.bundle.js')), 'Option A violation: root js/demo.bundle.js must NOT exist');

  for (const page of ['index.html', 'stock.html', 'analysis.html', 'guide.html']) {
    const rootHtml = fs.readFileSync(path.join(rootDir, page), 'utf8');
    assert(!rootHtml.includes('demo.bundle.js'), `Option A violation: root ${page} must NOT reference demo.bundle.js`);
    const demoHtml = fs.readFileSync(path.join(siteDir, page), 'utf8');
    assert(demoHtml.includes('js/demo.bundle.js'), `dist/demo-site/${page} missing js/demo.bundle.js`);
    assert(!demoHtml.includes('plugins/local.bundle.js'), `dist/demo-site/${page} must NOT load plugins/local.bundle.js`);
    assert(!demoHtml.includes('data.local.js'), `dist/demo-site/${page} must NOT load data.local.js`);
  }

  // 2. 確定性種子資料與日期平移檢查
  const fixedNow = new Date('2026-12-30T09:00:00+08:00');
  const d1 = buildDemoPortfolioData(fixedNow);
  const d2 = buildDemoPortfolioData(fixedNow);
  assert.deepEqual(d1, d2, 'buildDemoPortfolioData must be deterministic');
  assert.equal(d1.stocks.length, 5, 'Expected 5 demo stocks');
  assert(d1.transactions.length >= 20, 'Expected >= 20 demo transactions');
  assert(d1.dayTrades.length >= 5, 'Expected >= 5 demo day trades');
  assert(d1.navSnapshots.length >= 40, 'Expected >= 40 nav snapshots');

  const refDate = getDemoReferenceDate(fixedNow);
  const refWd = new Date(refDate + 'T00:00:00Z').getUTCDay();
  assert(refWd >= 1 && refWd <= 5, 'Demo reference date must be a weekday');

  // 3. 真實帳務引擎驗算（avg & fifo）
  for (const mode of ['avg', 'fifo']) {
    const s = calcPortfolioSummary(d1, mode, refDate);
    assert(Number.isFinite(s.totalNav) && s.totalNav > 0, `${mode} totalNav invalid`);
    assert(Number.isFinite(s.netProfitAfterLoan), `${mode} netProfitAfterLoan NaN`);
    assert.equal(s.stockMetrics.filter((m) => m.hasPosition).length, 5, `${mode} should have 5 active holdings`);
  }
  const summaryAvg = calcPortfolioSummary(d1, 'avg', refDate);
  const lt = computeLookthroughExposure(summaryAvg.stockMetrics, d1.etfHoldings);
  assert(lt && Array.isArray(lt.entries) && lt.entries.length > 0, 'ETF lookthrough exposure should have entries');

  // 4. 看盤離線資料與真實指標／本機診斷引擎對齊
  for (const code of DEMO_STOCK_CODES) {
    const b = getDemoStockBundle(code, fixedNow);
    assert(b.candles.length >= 450, `${code} candles count too low`);
    const last = b.candles[b.candles.length - 1];
    assert.equal(last.close, DEMO_STOCK_META[code].currentPrice, `${code} last candle close mismatch`);
    const ind = calcAll(b.candles);
    const qDiag = calcQuickDiagnosis(b.candles, ind, b.institutional);
    const diag = diagnoseTechnicalLocal({
      stockCode: code,
      stockName: b.name,
      candles: b.candles,
      ind,
      diag: qDiag,
      instRows: b.institutional,
      isEtf: b.isEtf,
    });
    assert(diag && Number.isFinite(diag.decision?.score ?? diag.score), `${code} local tech diag score missing`);
  }

  const mkt = getDemoMarketBundle(fixedNow);
  assert(mkt.taiex.length >= 450 && mkt.tpex.length >= 450 && mkt.txDay.length >= 200, 'Market candles incomplete');
  const mktDiag = diagnoseMarketLocal({ bundle: mkt });
  assert(mktDiag && Number.isFinite(mktDiag.decision?.score ?? mktDiag.score), 'Market local diag score missing');

  const cloudTech = await getDemoCloudAiResult('tech', { code: '2330', name: '台積電', lastPrice: 1085 }, fixedNow);
  assert(cloudTech?.decision?.verdict && cloudTech.modelTag.includes('示範'), 'Demo cloud tech result invalid');

  // 5. Real-to-Synthetic Tail 測試（真實歷史 <= 2026-06-30 原樣保留，之後平滑接續至 2026-12-30）
  const mockRealBars = [];
  let p = 920;
  for (let i = 0; i < 120; i++) {
    const dt = new Date(Date.UTC(2026, 0, 2 + i));
    if (dt.getUTCDay() === 0 || dt.getUTCDay() === 6) continue;
    p = Math.round((p + (i % 3 === 0 ? 4 : -2)) * 100) / 100;
    const iso = dt.toISOString().slice(0, 10);
    mockRealBars.push({ time: iso, open: p - 2, high: p + 4, low: p - 5, close: p, volume: 25000000 });
  }
  const realEnd = mockRealBars[mockRealBars.length - 1].time;
  const mockSnap = {
    schemaVersion: 1,
    snapshotDate: realEnd,
    stocks: Object.fromEntries(DEMO_STOCK_CODES.map((c) => [c, {
      code: c,
      candles: mockRealBars.map((b) => ({ ...b })),
      institutional: [],
      revenues: [],
      quarterlyFinancials: [],
      dividends: [],
    }])),
    market: {
      taiex: mockRealBars.map((b) => ({ ...b, close: 22000 + (b.close - 920) * 10, open: 21980 + (b.close - 920) * 10, high: 22050 + (b.close - 920) * 10, low: 21950 + (b.close - 920) * 10, volume: 3500 })),
      tpex: mockRealBars.map((b) => ({ ...b, close: 250 + (b.close - 920) * 0.1, open: 249.5 + (b.close - 920) * 0.1, high: 251 + (b.close - 920) * 0.1, low: 249 + (b.close - 920) * 0.1, volume: 1050 })),
      txDay: [],
      txNight: [],
      marketInst: [],
      futuresOi: [],
      margin: [],
      usMacro: [],
    },
  };
  const extRes = extendCandlesToDate(mockRealBars, '2026-12-30', { code: '2330', seed: 42 });
  assert.equal(extRes.hasSyntheticTail, true, 'Expected hasSyntheticTail=true when target > snapshotDate');
  assert.deepEqual(extRes.candles.slice(0, mockRealBars.length), mockRealBars, 'Real historical candles must remain unmodified');
  const firstTail = extRes.candles[mockRealBars.length];
  const lastReal = mockRealBars[mockRealBars.length - 1];
  assert(firstTail.time > lastReal.time, 'First synthetic bar must be strictly after last real bar');
  assert(Math.abs(firstTail.open - lastReal.close) / lastReal.close < 0.08, 'Synthetic tail start must stay continuous with last real close');

  const realBackedPortfolio = buildDemoPortfolioData(fixedNow, mockSnap);
  const rbSummaryAvg = calcPortfolioSummary(realBackedPortfolio, 'avg', refDate);
  const rbSummaryFifo = calcPortfolioSummary(realBackedPortfolio, 'fifo', refDate);
  assert(Number.isFinite(rbSummaryAvg.totalNav) && rbSummaryAvg.totalNav > 0, 'Real-backed avg totalNav invalid');
  assert(Number.isFinite(rbSummaryFifo.totalNav) && rbSummaryFifo.totalNav > 0, 'Real-backed fifo totalNav invalid');
  const rbBundle2330 = getDemoStockBundle('2330', fixedNow, mockSnap);
  assert.equal(rbBundle2330.hasRealSnapshot, true, 'Expected hasRealSnapshot=true');
  assert.equal(rbBundle2330.hasSyntheticTail, true, 'Expected hasSyntheticTail=true');
  assert.equal(
    realBackedPortfolio.stocks.find((s) => s.code === '2330').currentPrice,
    rbBundle2330.candles[rbBundle2330.candles.length - 1].close,
    'Portfolio currentPrice must match latest extended candle close'
  );

  // 驗證無真實快照（null）時保底運作
  const fallbackBundle = getDemoStockBundle('2330', fixedNow, null);
  assert.equal(fallbackBundle.hasRealSnapshot, false, 'Fallback bundle should mark hasRealSnapshot=false');
  assert(fallbackBundle.candles.length >= 450, 'Fallback synthetic candles incomplete');

  console.log('[verify_demo] Part A passed (build isolation + real-to-synthetic tail + deterministic seeds + real engines).');
}

async function runPartB() {
  const chromePath = findBrowserExecutable();
  assert(chromePath, 'No Chrome/Chromium/Edge binary found.');
  const shotDir = process.env.DEMO_SCREENSHOT_DIR ? path.resolve(process.env.DEMO_SCREENSHOT_DIR) : '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

  const { server, origin } = await startStaticServer(siteDir);
  const userDataDir = path.join(os.tmpdir(), `twstock_demo_cdp_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  const debugPort = 9600 + Math.floor(Math.random() * 250);
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      `--remote-debugging-port=${debugPort}`,
      '--remote-allow-origins=*',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      `--user-data-dir=${userDataDir}`,
      '--window-size=1440,900',
      `${origin}/index.html`,
    ],
    { stdio: 'ignore' }
  );

  let cdp = null;
  try {
    let wsUrl = '';
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
        const list = await res.json();
        const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
        if (page) {
          wsUrl = page.webSocketDebuggerUrl;
          break;
        }
      } catch (_) {}
      await sleep(200);
    }
    assert(wsUrl, 'Failed to attach CDP to headless Chrome');
    cdp = new CDPClient(wsUrl);
    await cdp.ready();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Network.enable');

    const badRequests = [];
    const externalRequests = [];
    const consoleErrors = [];
    const pageErrors = [];

    cdp.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.method === 'Network.requestWillBeSent') {
        const url = msg.params?.request?.url || '';
        if (url && !url.startsWith(origin) && !url.startsWith('data:') && !url.startsWith('blob:')) {
          externalRequests.push(url);
        }
      } else if (msg.method === 'Network.responseReceived') {
        const status = msg.params?.response?.status || 0;
        const url = msg.params?.response?.url || '';
        if (status >= 400) badRequests.push(`${status} ${url}`);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        pageErrors.push(msg.params?.exceptionDetails?.text || 'exception');
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params?.type === 'error') {
        const txt = (msg.params?.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
        consoleErrors.push(txt);
      }
    });

    const saveShot = async (filename) => {
      if (!shotDir) return;
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(shotDir, filename), Buffer.from(shot.data, 'base64'));
    };

    // 1. index.html
    await cdp.send('Page.navigate', { url: `${origin}/index.html` });
    const entryOk = await waitForPage(cdp, `Boolean(document.getElementById('twDemoTopBar') && document.getElementById('btnEntryDemoReset'))`);
    assert(entryOk, 'index.html demo banner or panel did not render');
    const entryOverflow = await cdp.evalJS(`document.documentElement.scrollWidth - window.innerWidth`);
    assert(entryOverflow <= 1, `index.html horizontal overflow: ${entryOverflow}`);
    await saveShot('demo_index_1440_dark.png');

    // 2. stock.html (1440 dark + light + 768 + 390)
    await cdp.send('Page.navigate', { url: `${origin}/stock.html` });
    const stockOk = await waitForPage(cdp, `Boolean(document.getElementById('twDemoTopBar') && document.body.innerText.includes('台積電') && !document.getElementById('twVaultGateOverlay')?.classList?.contains('flex'))`);
    assert(stockOk, 'stock.html did not render demo portfolio without vault gate');
    await sleep(500);
    const lsLen = await cdp.evalJS(`window.localStorage.length`);
    assert.equal(lsLen, 0, `Demo mode must NOT write localStorage (found ${lsLen} keys)`);
    const idbCount = await cdp.evalJS(`(async () => { if (!indexedDB || typeof indexedDB.databases !== 'function') return 0; const dbs = await indexedDB.databases(); return (dbs || []).length; })()`);
    assert.equal(idbCount, 0, `Demo mode must NOT create IndexedDB databases (found ${idbCount})`);
    await cdp.evalJS(`document.getElementById('btnCostFifo')?.click()`);
    await sleep(200);
    await cdp.evalJS(`document.getElementById('btnCostAvg')?.click()`);
    await sleep(200);
    await cdp.evalJS(`document.getElementById('btnFetchPrices')?.click()`);
    await sleep(400);
    const stockOverflow1440 = await cdp.evalJS(`document.documentElement.scrollWidth - window.innerWidth`);
    assert(stockOverflow1440 <= 1, `stock.html 1440 overflow: ${stockOverflow1440}`);
    await saveShot('demo_stock_1440_dark.png');

    // 淺色 1440
    await cdp.evalJS(`(() => { document.documentElement.classList.remove('dark'); document.documentElement.dataset.theme = 'light'; })()`);
    await sleep(250);
    await saveShot('demo_stock_1440_light.png');
    await cdp.evalJS(`(() => { document.documentElement.classList.add('dark'); document.documentElement.dataset.theme = 'dark'; })()`);

    // 768x1024
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 768, height: 1024, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    const stockOverflow768 = await cdp.evalJS(`document.documentElement.scrollWidth - window.innerWidth`);
    assert(stockOverflow768 <= 1, `stock.html 768 overflow: ${stockOverflow768}`);
    await saveShot('demo_stock_768_dark.png');

    // 390x844
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(300);
    const stockOverflow390 = await cdp.evalJS(`document.documentElement.scrollWidth - window.innerWidth`);
    assert(stockOverflow390 <= 1, `stock.html 390 overflow: ${stockOverflow390}`);
    await saveShot('demo_stock_390_dark.png');

    // 切回 1440 測試 analysis.html
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.send('Page.navigate', { url: `${origin}/analysis.html?code=2330` });
    const analysisOk = await waitForPage(cdp, `Boolean(document.getElementById('twDemoTopBar') && document.getElementById('headerStockSub')?.textContent?.includes('台積電'))`);
    assert(analysisOk, 'analysis.html did not load demo 2330 bundle');
    await sleep(700);
    // 點擊執行 AI 技術分析，確認不跳 API Key 彈窗並成功渲染示範模擬報告
    await cdp.evalJS(`document.getElementById('btnRunTechAi')?.click()`);
    const cloudAiOk = await waitForPage(cdp, `Boolean(document.getElementById('techDecisionCard')?.textContent?.includes('示範模擬') && document.getElementById('techDecisionCard')?.textContent?.includes('偏多'))`, 6000);
    assert(cloudAiOk, 'analysis.html demo cloud AI tech report did not render');

    // 驗證金鑰與 AI 設定彈窗在 Demo 模式下全面禁用所有 API Key / FinMind Token 輸入與測試按鈕
    await cdp.evalJS(`(() => { window.TWStock?.Dock?.openSettings?.('ai'); })()`);
    const keyModalOk = await waitForPage(cdp, `Boolean(document.getElementById('keyConfigModal') && !document.getElementById('keyConfigModal').classList.contains('hidden'))`, 4000);
    assert(keyModalOk, 'keyConfigModal did not open in demo mode');
    const lockState = await cdp.evalJS(`(() => ({
      bannerVisible: !document.getElementById('cfgDemoKeyLockBanner')?.classList?.contains('hidden'),
      apiKeyDisabled: Boolean(document.getElementById('cfgApiKey')?.disabled),
      finmindDisabled: Boolean(document.getElementById('cfgFinmindToken')?.disabled),
      testCloudDisabled: Boolean(document.getElementById('btnTestCloudKey')?.disabled),
      refreshDisabled: Boolean(document.getElementById('btnRefreshModels')?.disabled),
      testOllamaDisabled: Boolean(document.getElementById('btnTestOllama')?.disabled),
      clearAllDisabled: Boolean(document.getElementById('btnClearAllKeys')?.disabled),
    }))()`);
    assert.deepEqual(lockState, {
      bannerVisible: true,
      apiKeyDisabled: true,
      finmindDisabled: true,
      testCloudDisabled: true,
      refreshDisabled: true,
      testOllamaDisabled: true,
      clearAllDisabled: true,
    }, `Demo mode key modal controls not properly locked: ${JSON.stringify(lockState)}`);
    // 驗證金庫管理與備份還原彈窗在 Demo 模式下鎖定且零 localStorage 寫入
    await cdp.evalJS(`(() => { window.TWStockVault?.openManagerModal?.(); })()`);
    const mgrModalOk = await waitForPage(cdp, `Boolean(document.getElementById('twVaultManagerModal') && !document.getElementById('twVaultManagerModal').classList.contains('hidden'))`, 4000);
    assert(mgrModalOk, 'twVaultManagerModal did not open in demo mode');
    const mgrLock = await cdp.evalJS(`(() => ({
      noticeVisible: !document.getElementById('twVaultDemoLockNotice')?.classList?.contains('hidden'),
      oldPwdDisabled: Boolean(document.getElementById('twVaultOldPwd')?.disabled),
      bindDisabled: Boolean(document.getElementById('twVaultBtnBindAutoBackup')?.disabled),
      exportEncDisabled: Boolean(document.getElementById('twVaultBtnExportEnc')?.disabled),
      lsLen: localStorage.length,
    }))()`);
    assert.deepEqual(mgrLock, {
      noticeVisible: true,
      oldPwdDisabled: true,
      bindDisabled: true,
      exportEncDisabled: true,
      lsLen: 0,
    }, `Demo vault manager not properly locked or wrote localStorage: ${JSON.stringify(mgrLock)}`);
    await cdp.evalJS(`window.TWStockVault?.closeManagerModal?.()`);

    await cdp.evalJS(`(() => { window.TWStock?.Dock?.openSettings?.('backup'); })()`);
    const bkpModalOk = await waitForPage(cdp, `Boolean(document.getElementById('twDockBackupModal') && !document.getElementById('twDockBackupModal').classList.contains('hidden'))`, 4000);
    assert(bkpModalOk, 'twDockBackupModal did not open in demo mode');
    const bkpLock = await cdp.evalJS(`(() => ({
      warnBadge: Boolean(document.querySelector('#twDockBackupModal .dock-safe-badge.is-demo-warn')),
      encDisabled: Boolean(document.getElementById('twDockBtnExportEnc')?.disabled),
      restoreDisabled: Boolean(document.getElementById('twDockInputRestoreJson')?.disabled),
      lsLen: localStorage.length,
    }))()`);
    assert.deepEqual(bkpLock, {
      warnBadge: true,
      encDisabled: true,
      restoreDisabled: true,
      lsLen: 0,
    }, `Demo backup modal not properly locked or wrote localStorage: ${JSON.stringify(bkpLock)}`);
    await cdp.evalJS(`document.querySelector('[data-dock-close="twDockBackupModal"]')?.click()`);

    // 切換到 Ollama 確認仍 0 外部請求
    await cdp.evalJS(`(() => { const s = document.getElementById('cfgProvider'); if (s) { s.value = 'ollama'; s.dispatchEvent(new Event('change')); } })()`);
    await sleep(200);
    await cdp.evalJS(`document.getElementById('btnCloseKeyModal')?.click()`);
    await saveShot('demo_analysis_1440_dark.png');

    // 切換大盤模式
    await cdp.evalJS(`document.getElementById('btnModeMarket')?.click()`);
    await sleep(700);
    const mktTextOk = await cdp.evalJS(`Boolean(document.getElementById('marketViewRoot') && !document.getElementById('marketViewRoot').classList.contains('hidden'))`);
    assert(mktTextOk, 'analysis.html market view did not activate');
    await saveShot('demo_market_1440_dark.png');

    // guide.html
    await cdp.send('Page.navigate', { url: `${origin}/guide.html` });
    const guideOk = await waitForPage(cdp, `Boolean(document.getElementById('twDemoTopBar') && document.getElementById('guideStepsList')?.children?.length > 0)`);
    assert(guideOk, 'guide.html did not render demo banner and guide steps');

    // 最終嚴格檢查：4 頁 CSP 全數收斂為 connect-src 'none'、0 外部請求、0 HTTP >= 400、0 JS 例外、0 console error
    for (const pg of ['index.html', 'stock.html', 'analysis.html', 'guide.html']) {
      const html = fs.readFileSync(path.join(siteDir, pg), 'utf8');
      assert(html.includes("connect-src 'none';"), `${pg} in dist/demo-site must enforce connect-src 'none';`);
      assert(html.includes('data-demo="1"'), `${pg} in dist/demo-site must carry data-demo="1"`);
    }
    assert.deepEqual(externalRequests, [], `Demo mode made unexpected external requests: ${JSON.stringify(externalRequests)}`);
    assert.deepEqual(badRequests, [], `Demo mode encountered HTTP >= 400 responses: ${JSON.stringify(badRequests)}`);
    assert.deepEqual(pageErrors, [], `Demo mode had uncaught page errors: ${JSON.stringify(pageErrors)}`);
    assert.deepEqual(consoleErrors, [], `Demo mode had console errors: ${JSON.stringify(consoleErrors)}`);

    console.log('[verify_demo] Part B passed (HTTP demo site, 0 external requests, 0 404/console errors, 0 overflow across viewports).');
  } finally {
    if (cdp) cdp.close();
    try { proc.kill('SIGKILL'); } catch (_) {}
    server.close();
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  }
}

runPartA()
  .then(() => runPartB())
  .catch((err) => {
    console.error('[verify_demo] FAILED:', err);
    process.exit(1);
  });
