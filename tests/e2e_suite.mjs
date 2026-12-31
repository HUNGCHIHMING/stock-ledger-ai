import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'assert';
import { fileURLToPath, pathToFileURL } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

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

const chromePath = findBrowserExecutable();
assert(chromePath, 'No Chrome/Chromium/Edge binary found. Set CHROME_PATH env var to run E2E.');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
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
  async evalJS(expr, opts = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression: `(async function(){ try { return { ok: true, val: await (${expr}) }; } catch(e) { return { ok: false, err: e.message + '\\n' + e.stack }; } })()`,
      returnByValue: true,
      awaitPromise: true,
      userGesture: Boolean(opts && opts.userGesture),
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

async function launchChrome(startUrl) {
  const userDataDir = path.join(os.tmpdir(), `twstock_e2e_${Date.now()}_${Math.floor(Math.random() * 1000)}`);
  fs.mkdirSync(userDataDir, { recursive: true });
  const port = 9444 + Math.floor(Math.random() * 400);
  const proc = spawn(
    chromePath,
    [
      '--headless=new',
      '--no-sandbox',
      `--remote-debugging-port=${port}`,
      '--remote-allow-origins=*',
      `--user-data-dir=${userDataDir}`,
      '--no-first-run',
      '--disable-gpu',
      '--allow-file-access-from-files',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost',
      '--window-size=1440,900',
      startUrl,
    ],
    { stdio: 'ignore' }
  );

  let wsUrl = null;
  for (let i = 0; i < 40; i++) {
    try {
      const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
      const targets = await resp.json();
      const page = targets.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        wsUrl = page.webSocketDebuggerUrl;
        break;
      }
    } catch (_) {}
    await sleep(200);
  }
  if (!wsUrl) {
    proc.kill();
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch (_) {}
    throw new Error('Chrome CDP failed to start');
  }
  const cdp = new CDPClient(wsUrl);
  await cdp.ready();
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  await cdp.send('Log.enable');
  await cdp.send('Network.enable');
  return {
    cdp,
    port,
    cleanup() {
      cdp.close();
      proc.kill();
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true });
      } catch (_) {}
    },
  };
}

async function listPageTargets(port) {
  const resp = await fetch(`http://127.0.0.1:${port}/json/list`);
  const targets = await resp.json();
  return targets.filter((t) => t.type === 'page');
}

async function attachNewTab(port, knownIds, urlMatch, blockPatterns = []) {
  for (let i = 0; i < 60; i++) {
    try {
      const pages = await listPageTargets(port);
      const found = pages.find(
        (t) => !knownIds.has(t.id) && t.webSocketDebuggerUrl && (!urlMatch || String(t.url || '').includes(urlMatch))
      );
      if (found) {
        knownIds.add(found.id);
        const tabCdp = new CDPClient(found.webSocketDebuggerUrl);
        await tabCdp.ready();
        await tabCdp.send('Runtime.enable');
        await tabCdp.send('Page.enable');
        await tabCdp.send('Log.enable');
        await tabCdp.send('Network.enable');
        if (blockPatterns.length > 0) {
          await tabCdp.send('Network.setBlockedURLs', { urls: blockPatterns });
        }
        return tabCdp;
      }
    } catch (_) {}
    await sleep(150);
  }
  throw new Error(`Timed out waiting for new tab matching: ${urlMatch}`);
}

function getViolations(events) {
  const runtimeErrors = events
    .filter((e) => e.method === 'Runtime.exceptionThrown')
    .map((e) => e.params?.exceptionDetails?.text || 'exception');
  const cspErrors = events
    .filter(
      (e) =>
        e.method === 'Log.entryAdded' &&
        e.params?.entry?.text &&
        /Content Security Policy|Refused to/i.test(e.params.entry.text)
    )
    .map((e) => e.params.entry.text);
  const consoleCsp = events
    .filter(
      (e) =>
        e.method === 'Runtime.consoleAPICalled' &&
        e.params?.type === 'error' &&
        (e.params?.args || []).some((a) => /Content Security Policy|Refused to/i.test(String(a.value || a.description || '')))
    )
    .map((e) => JSON.stringify(e.params.args));
  return { runtimeErrors, cspErrors: [...cspErrors, ...consoleCsp] };
}

async function dismissOnboardingIfVisible(cdp) {
  return await cdp.evalJS(`(function(){
    const ov = document.getElementById('twVaultOnboardingOverlay');
    const btn = document.getElementById('twVaultBtnConfirmOnboarding');
    if (ov && btn && !ov.classList.contains('hidden')) {
      btn.click();
      return true;
    }
    return false;
  })()`);
}

async function unlockOrCreateVault(cdp, pwd = 'TestVaultPass123!') {
  for (let i = 0; i < 80; i++) {
    try {
      const st = await cdp.evalJS(`({
        unlocked: Boolean(window.TWStockVault && window.TWStockVault.isUnlocked()),
        onboardingVisible: Boolean(document.getElementById('twVaultOnboardingOverlay') && !document.getElementById('twVaultOnboardingOverlay').classList.contains('hidden')),
        gateVisible: Boolean(document.getElementById('twVaultGateOverlay') && !document.getElementById('twVaultGateOverlay').classList.contains('hidden')),
        confirmVisible: Boolean(document.getElementById('twVaultPwdConfirmWrap') && !document.getElementById('twVaultPwdConfirmWrap').classList.contains('hidden'))
      })`);
      if (st.unlocked) return '';
      if (st.onboardingVisible) {
        await dismissOnboardingIfVisible(cdp);
        await sleep(150);
        continue;
      }
      if (st.gateVisible) {
        await cdp.evalJS(`(function(){
          document.getElementById('twVaultPwdInput').value = ${JSON.stringify(pwd)};
          if (${st.confirmVisible}) document.getElementById('twVaultPwdConfirm').value = ${JSON.stringify(pwd)};
          const lw = document.getElementById('twVaultLegacyWrap');
          const chk = document.getElementById('twVaultChkImportLegacy');
          if (lw && chk && !lw.classList.contains('hidden')) chk.checked = true;
          document.getElementById('twVaultGateForm').dispatchEvent(new Event('submit', { cancelable: true }));
          return true;
        })()`);
        for (let j = 0; j < 60; j++) {
          if (await cdp.evalJS(`Boolean(window.TWStockVault && window.TWStockVault.isUnlocked())`)) {
            await sleep(100);
            return await cdp.evalJS(`(function(){
              const m = document.getElementById('twVaultRecoveryModal');
              if (m && !m.classList.contains('hidden')) {
                const k = document.getElementById('twVaultRecoveryKeyDisplay').textContent.trim();
                document.getElementById('twVaultBtnCloseRecoveryModal').click();
                return k;
              }
              return '';
            })()`);
          }
          await sleep(100);
        }
        throw new Error('Vault failed to unlock after form submit');
      }
    } catch (_) {}
    await sleep(150);
  }
  throw new Error('Timed out waiting for Vault gate');
}

const stylesUrl = pathToFileURL(path.join(rootDir, 'styles.css')).href;
const indexUrl = pathToFileURL(path.join(rootDir, 'index.html')).href;
const guideUrl = pathToFileURL(path.join(rootDir, 'guide.html')).href;
const stockUrl = pathToFileURL(path.join(rootDir, 'stock.html')).href;
const analysisUrl = pathToFileURL(path.join(rootDir, 'analysis.html')).href;

const mockLightweightChartsSource = `
  window.LightweightCharts = {
    LineStyle: { Dotted: 1, Dashed: 2 },
    createChart: () => ({
      addCandlestickSeries: () => ({ setData() {}, setMarkers() {}, createPriceLine() { return {}; }, removePriceLine() {}, attachPrimitive() {}, priceToCoordinate() { return 50; } }),
      addLineSeries: () => ({ setData() {}, createPriceLine() { return {}; }, attachPrimitive() {}, priceToCoordinate() { return 50; } }),
      addHistogramSeries: () => ({ setData() {}, createPriceLine() { return {}; }, attachPrimitive() {} }),
      applyOptions() {},
      resize() {},
      remove() {},
      timeScale: () => ({
        setVisibleRange() {},
        getVisibleLogicalRange() { return { from: 0, to: 30 }; },
        setVisibleLogicalRange() {},
        logicalToCoordinate(i) { return i * 10; },
        subscribeVisibleLogicalRangeChange() {},
      }),
      subscribeCrosshairMove() {},
      setCrosshairPosition() {},
      clearCrosshairPosition() {},
    }),
  };
`;

const mockStockFetchSource = `
  window.fetch = async (u) => {
    const s = String(u);
    const ds = Array.from({ length: 90 }, (_, i) => new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10));
    if (s.includes('TaiwanStockInfo')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ stock_id: '2330', stock_name: '台積電', industry_category: '半導體業', type: 'twse' }] }) };
    }
    if (s.includes('TaiwanStockDividendResult')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2026-07-01', stock_id: '2330', before_price: 1030, after_price: 927, stock_or_cache_dividend: '除息' }] }) };
    }
    if (s.includes('TaiwanStockCapitalReductionReferencePrice') || s.includes('TaiwanStockSplitPrice')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
    }
    if (s.includes('TaiwanStockPrice')) {
      const urlObj = new URL(s);
      const endDate = urlObj.searchParams.get('end_date') || '';
      if (endDate) {
        if (endDate >= '2020-01-01') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2020-01-02', open: 330, max: 339, min: 329, close: 339, Trading_Volume: 30000000 }] }) };
        }
        if (endDate >= '2015-01-01') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2015-01-05', open: 138, max: 141, min: 137, close: 139.5, Trading_Volume: 25000000 }] }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.map((d, i) => ({ date: d, open: 1000 + i, max: 1012 + i, min: 995 + i, close: 1005 + i, Trading_Volume: 20000000 })) }) };
    }
    if (s.includes('TaiwanStockInstitutionalInvestorsBuySell')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.slice(-10).map((d) => ({ date: d, name: 'Foreign_Investor', buy: 5000000, sell: 2000000 })) }) };
    }
    if (s.includes('TaiwanStockMonthRevenue')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2026-10-01', revenue: 280000000000, revenue_month: 9, revenue_year: 2026 }, { date: '2026-11-01', revenue: 300000000000, revenue_month: 10, revenue_year: 2026 }] }) };
    }
    if (s.includes('TaiwanStockFinancialStatements')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2026-09-30', type: 'Revenue', value: 780000000000 }, { date: '2026-09-30', type: 'GrossProfit', value: 420000000000 }, { date: '2026-09-30', type: 'OperatingIncome', value: 330000000000 }, { date: '2026-09-30', type: 'IncomeAfterTaxes', value: 300000000000 }, { date: '2026-09-30', type: 'EPS', value: 11.5 }] }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
  };
`;

const mockMarketFetchSource = `
  window.fetch = async (u) => {
    const s = String(u);
    const ds = Array.from({ length: 80 }, (_, i) => new Date(Date.UTC(2026, 5, 1 + i)).toISOString().slice(0, 10));
    if (s.includes('TaiwanStockPrice') && s.includes('TAIEX')) {
      const urlObj = new URL(s);
      const endDate = urlObj.searchParams.get('end_date') || '';
      if (endDate) {
        if (endDate >= '2020-01-01') {
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2018-01-02', open: 10664, max: 10710, min: 10650, close: 10710, Trading_money: 105000000000, Trading_Volume: 3000000000, spread: 67 }] }) };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.map((d, i) => ({ date: d, open: 22000 + i * 20, max: 22100 + i * 20, min: 21900 + i * 20, close: 22050 + i * 20, Trading_money: 450000000000, Trading_Volume: 9000000000, spread: 30 })) }) };
    }
    if (s.includes('TaiwanStockPrice') && s.includes('TPEx')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.map((d, i) => ({ date: d, open: 260 + i * 0.15, max: 262 + i * 0.15, min: 259 + i * 0.15, close: 261 + i * 0.15, Trading_money: 110000000000, Trading_Volume: 700000000, spread: 1.2 })) }) };
    }
    if (s.includes('TaiwanFuturesDaily')) {
      const rows = [];
      ds.forEach((d, i) => {
        rows.push({ date: d, futures_id: 'TX', contract_date: '202612', open: 22020 + i * 20, max: 22150 + i * 20, min: 21950 + i * 20, close: 22095 + i * 20, volume: 88000, open_interest: 54000, trading_session: 'position' });
        rows.push({ date: d, futures_id: 'TX', contract_date: '202612', open: 22090 + i * 20, max: 22190 + i * 20, min: 22020 + i * 20, close: 22140 + i * 20, volume: 48000, open_interest: 54000, trading_session: 'after_market' });
      });
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: rows }) };
    }
    if (s.includes('TaiwanStockTotalInstitutionalInvestors')) {
      const rows = [];
      ds.slice(-20).forEach((d) => {
        rows.push({ date: d, name: 'Foreign_Investor', buy: 180000000000, sell: 165000000000 });
        rows.push({ date: d, name: 'Investment_Trust', buy: 25000000000, sell: 20000000000 });
        rows.push({ date: d, name: 'Dealer_self', buy: 10000000000, sell: 9000000000 });
      });
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: rows }) };
    }
    if (s.includes('TaiwanFuturesInstitutionalInvestors')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.slice(-20).map((d, i) => ({ date: d, institutional_investors: '外資', long_open_interest_balance_volume: 7000 + i * 50, short_open_interest_balance_volume: 38000 })) }) };
    }
    if (s.includes('TaiwanStockTotalMarginPurchaseShortSale')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: ds.slice(-20).map((d) => ({ date: d, name: 'MarginPurchaseMoney', TodayBalance: 318000000000, YesBalance: 316500000000 })) }) };
    }
    if (s.includes('USStockPrice')) {
      const px = s.includes('DJI') ? 44000 : s.includes('GSPC') ? 6100 : s.includes('IXIC') ? 20200 : s.includes('SOX') ? 5400 : 210.5;
      return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [{ date: '2026-12-15', Close: px * 0.99 }, { date: '2026-12-16', Close: px }] }) };
    }
    if (s.includes('ess.api.cnyes.com')) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ data: { items: [
        { newsId: 101, title: '外資回補權值股 台股加權指數收紅', summary: '台股今日震盪走高', publishAt: Math.floor(Date.now() / 1000) - 600 },
        { newsId: 102, title: '台指期夜盤強彈 費半與台積電ADR齊揚', summary: '夜盤上漲百點', publishAt: Math.floor(Date.now() / 1000) - 1200 },
      ] } }) };
    }
    return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
  };
`;

const safetyTimer = setTimeout(() => {
  console.error('Global E2E safety timeout');
  process.exit(1);
}, 180000);

try {
  // =========================================================================
  // PART 0A: 公開純淨模式 — index.html 首開停留首頁 -> guide.html -> index.html -> 金庫三分頁 -> 跨分頁免重輸密碼與同步上鎖
  // =========================================================================
  const s0 = await launchChrome('about:blank');
  const extraTabs = [];
  try {
    const { cdp, port } = s0;
    await cdp.send('Network.setBlockedURLs', { urls: ['*plugins/local.bundle.js*'] });
    // First visit guide.html in a fresh browser: MUST NOT be blocked by onboarding or vault gate
    await cdp.send('Page.navigate', { url: guideUrl });
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('guide.html') && document.readyState === 'complete' && Boolean(document.getElementById('linkGuideBackEntry'))`)) break;
      } catch (_) {}
      await sleep(150);
    }
    const freshGuideUnblocked = await cdp.evalJS(`({
      onboardingShown: Boolean(document.getElementById('twVaultOnboardingOverlay') && !document.getElementById('twVaultOnboardingOverlay').classList.contains('hidden')),
      gateShown: Boolean(document.getElementById('twVaultGateOverlay') && !document.getElementById('twVaultGateOverlay').classList.contains('hidden')),
      hasSteps: document.querySelectorAll('#guideStepsList .guide-step-card').length > 0,
    })`);
    assert.strictEqual(freshGuideUnblocked.onboardingShown, false, 'guide.html must NOT be blocked by onboarding overlay');
    assert.strictEqual(freshGuideUnblocked.gateShown, false, 'guide.html must NOT be blocked by vault gate');
    assert.strictEqual(freshGuideUnblocked.hasSteps, true, 'guide.html steps must render in fresh browser');

    // Navigate to index.html (still fresh, no vault, unacknowledged): MUST show #twVaultOnboardingOverlay first
    await cdp.send('Page.navigate', { url: indexUrl });
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('index.html') && document.readyState === 'complete' && Boolean(document.getElementById('twVaultOnboardingOverlay')) && !document.getElementById('twVaultOnboardingOverlay').classList.contains('hidden')`)) break;
      } catch (_) {}
      await sleep(150);
    }
    const onbCheck = await cdp.evalJS(`(function(){
      const ov = document.getElementById('twVaultOnboardingOverlay');
      return {
        visible: !ov.classList.contains('hidden'),
        display: getComputedStyle(ov).display,
        gateVisible: Boolean(document.getElementById('twVaultGateOverlay') && !document.getElementById('twVaultGateOverlay').classList.contains('hidden')),
        text: ov.innerText || '',
        html: ov.innerHTML || '',
        btnLabel: document.getElementById('twVaultBtnConfirmOnboarding')?.textContent?.trim() || '',
      };
    })()`);
    assert.strictEqual(onbCheck.visible, true, 'Fresh index.html must show onboarding overlay before entering');
    assert.strictEqual(onbCheck.display, 'flex', 'Visible onboarding overlay must compute display: flex');
    assert.strictEqual(onbCheck.gateVisible, false, 'index.html onboarding must NOT show password gate yet');
    assert(onbCheck.text.includes('PBKDF2-SHA256') && onbCheck.text.includes('AES-256-GCM'), 'Onboarding must explain WebCrypto encryption');
    assert(onbCheck.text.includes('.vault.enc') && onbCheck.text.includes('自動同步備份'), 'Onboarding must explain backup & auto-sync');
    assert(onbCheck.text.includes('Apache License 2.0'), 'Onboarding must state Apache License 2.0');
    assert(
      onbCheck.text.includes('點擊下方確認按鈕，即表示您已閱讀並同意本工具之使用方式、免責聲明與 Apache License 2.0 授權條款'),
      'Onboarding on index.html must render explicit consent notice text'
    );
    assert(!onbCheck.html.includes('guide.html#guideInfoFooter'), 'Onboarding must NOT link to guide.html#guideInfoFooter');
    assert(!/github\.com/i.test(onbCheck.html), 'Onboarding must NOT include placeholder GitHub URL');
    assert.strictEqual(onbCheck.btnLabel, '✅ 我已了解並同意，進入操作頁面', `Unexpected index onboarding button label: ${onbCheck.btnLabel}`);

    await cdp.evalJS(`(document.getElementById('twVaultBtnConfirmOnboarding').click(), true)`);
    await sleep(150);
    const afterOnbConfirm = await cdp.evalJS(`(function(){
      const ov = document.getElementById('twVaultOnboardingOverlay');
      return {
        onboardingHidden: ov.classList.contains('hidden'),
        onboardingDisplay: getComputedStyle(ov).display,
        gateHidden: document.getElementById('twVaultGateOverlay').classList.contains('hidden'),
        guideRead: window.TWStockVault.isGuideRead(),
      };
    })()`);
    assert.strictEqual(afterOnbConfirm.onboardingHidden, true, 'Confirming onboarding must hide overlay');
    assert.strictEqual(afterOnbConfirm.onboardingDisplay, 'none', 'Hidden onboarding overlay must compute display: none');
    assert.strictEqual(afterOnbConfirm.gateHidden, true, 'Confirming onboarding on index.html must NOT auto-open password modal');
    assert.strictEqual(afterOnbConfirm.guideRead, true, 'Confirming onboarding must persist guideRead');

    // Reload index.html: onboarding MUST NOT reappear
    await cdp.send('Page.navigate', { url: indexUrl });
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('index.html') && document.readyState === 'complete' && document.querySelectorAll('#entryCardsGrid a').length === 3`)) break;
      } catch (_) {}
      await sleep(150);
    }
    await sleep(300);
    assert.strictEqual(
      await cdp.evalJS(`(function(){
        const ov = document.getElementById('twVaultOnboardingOverlay');
        return Boolean(ov && (!ov.classList.contains('hidden') || getComputedStyle(ov).display !== 'none'));
      })()`),
      false,
      'Onboarding overlay must NOT reappear (and must compute display: none if mounted) after reload'
    );
    const entryCheck = await cdp.evalJS(`({
      href: location.href,
      title: document.querySelector('h1')?.textContent?.trim(),
      hasLogoSvg: Boolean(document.querySelector('.entry-brand-logo svg')),
      footerVer: document.getElementById('entryFooterVersion')?.textContent?.trim() || '',
      footerLinkHref: document.querySelector('footer a[href*="guide.html"]')?.getAttribute('href') || '',
      hasGridHint: Boolean(document.getElementById('entryGridHint')),
      panelGuideLinks: document.querySelectorAll('#entryVaultPanel a[href*="guide.html"]').length,
      totalCards: document.querySelectorAll('#entryCardsGrid a').length,
      lastCardHref: Array.from(document.querySelectorAll('#entryCardsGrid a')).pop()?.getAttribute('href'),
      ctaCount: document.querySelectorAll('.entry-card-cta').length,
      cardBadges: document.querySelectorAll('#entryCardsGrid .pill-badge').length,
      pluginCards: document.querySelectorAll('[data-entry-plugin-card]').length,
      stockRel: document.querySelector('#entryCardsGrid a[href="stock.html"]')?.getAttribute('rel'),
      analysisRel: document.querySelector('#entryCardsGrid a[href="analysis.html"]')?.getAttribute('rel'),
    })`);
    assert(entryCheck.href.includes('index.html'), 'First open must stay on index.html without auto-redirect');
    assert.strictEqual(entryCheck.title, '台股資產日誌 · AI 分析', 'index.html title must be updated');
    assert.strictEqual(entryCheck.hasLogoSvg, true, 'index.html must show inline brand SVG logo');
    assert(entryCheck.footerVer.includes('v1.2.0') && /\d{4}-\d{2}-\d{2}/.test(entryCheck.footerVer), 'index.html footer must show version and last build date');
    assert.strictEqual(entryCheck.footerLinkHref, 'guide.html#guideInfoFooter', 'index.html footer link must jump straight to #guideInfoFooter');
    assert.strictEqual(entryCheck.hasGridHint, false, 'index.html must not render removed #entryGridHint');
    assert.strictEqual(entryCheck.panelGuideLinks, 0, 'index.html vault panel must not render redundant guide link');
    assert.strictEqual(entryCheck.totalCards, 3, 'Public pure mode index.html must show 3 core cards');
    assert.strictEqual(entryCheck.lastCardHref, 'guide.html', 'guide.html card must always be last');
    assert.strictEqual(entryCheck.ctaCount, 0, 'Entry cards must not render bottom CTA text');
    assert.strictEqual(entryCheck.cardBadges, 0, 'Entry cards must not render filename/plugin badges');
    assert.strictEqual(entryCheck.pluginCards, 0, 'Public pure mode index.html must have 0 plugin cards');
    assert.strictEqual(entryCheck.stockRel, 'opener', 'stock.html card must use rel="opener"');
    assert.strictEqual(entryCheck.analysisRel, 'opener', 'analysis.html card must use rel="opener"');

    // Click guide card to open guide.html
    await cdp.evalJS(`(document.querySelector('#entryCardsGrid a[href="guide.html"]').click(), true)`);
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('guide.html') && document.readyState === 'complete' && Boolean(document.getElementById('linkGuideBackEntry'))`)) break;
      } catch (_) {}
      await sleep(150);
    }
    const guideCheck = await cdp.evalJS(`({
      href: location.href,
      headerText: document.querySelector('.guide-header-card')?.innerText || '',
      stepsText: document.getElementById('guideStepsList')?.innerText || '',
      backText: document.getElementById('linkGuideBackEntry')?.textContent?.trim(),
      hasCompleteBtn: Boolean(document.getElementById('btnGuideComplete')),
      hasTopBadges: Boolean(document.getElementById('guideVersionBadge') || document.getElementById('guideHeaderBuildDate')),
      footerVersion: document.getElementById('guideFooterVersion')?.textContent?.trim(),
      footerBuild: document.getElementById('guideFooterBuildDate')?.textContent?.trim(),
      footerText: document.getElementById('guideInfoFooter')?.innerText || '',
      licenseGridText: document.querySelector('.guide-license-grid')?.innerText || '',
      licenseLinks: Array.from(document.querySelectorAll('.guide-license-grid a')).map((a) => a.getAttribute('href')),
      svgCount: document.querySelectorAll('#guideStepsList svg').length,
      pluginStepCount: document.querySelectorAll('[data-guide-plugin-step]').length,
      vendorRows: document.querySelectorAll('#guideVendorTableBody tr').length,
      vendorLinks: Array.from(document.querySelectorAll('#guideVendorTableBody a')).map((a) => a.getAttribute('href')),
      sourceRows: document.querySelectorAll('#guideDataSourceTableBody tr').length,
      colgroups: Array.from(document.querySelectorAll('#guideInfoFooter table')).map((t) => Array.from(t.querySelectorAll('col')).map((c) => c.style.width)),
    })`);
    assert(guideCheck.href.includes('guide.html'), 'Guide card must navigate to guide.html');
    assert(guideCheck.headerText.includes('雙擊 index.html'), 'guide.html header must say 雙擊 index.html');
    assert(!guideCheck.headerText.includes('雙擊 file://'), 'guide.html header must not say 雙擊 file://');
    assert(guideCheck.stepsText.includes('手動單筆新增') && guideCheck.stepsText.includes('單筆新增'), 'guide.html step 3 must mention manual single entry');
    assert.strictEqual(guideCheck.backText, '← 首頁', 'guide.html back button must say ← 首頁');
    assert.strictEqual(guideCheck.hasCompleteBtn, false, 'guide.html must not render removed bottom CTA button');
    assert.strictEqual(guideCheck.hasTopBadges, false, 'guide.html must not render removed top badge row');
    assert.strictEqual(guideCheck.footerVersion, 'v1.2.0', 'guide.html footer must show version v1.2.0');
    assert(/\d{4}-\d{2}-\d{2}/.test(guideCheck.footerBuild || ''), 'guide.html footer must show build date');
    assert(!guideCheck.footerText.includes('THIRD_PARTY_LICENSES.md'), 'guide.html must not show THIRD_PARTY_LICENSES.md hint');
    assert(guideCheck.licenseGridText.includes('Apache License 2.0'), 'guide.html license card must show Apache License 2.0');
    assert(!guideCheck.licenseGridText.includes('MIT License'), 'guide.html license card must not show MIT License');
    assert(guideCheck.licenseLinks.includes('https://www.apache.org/licenses/LICENSE-2.0'), 'guide.html license card must link to Apache 2.0');
    assert(guideCheck.footerText.includes('Alan') && !/[A-Za-z0-9._%+-]+@gmail\.com/i.test(guideCheck.footerText), 'guide.html footer must show author without exposing personal email');
    assert(guideCheck.svgCount >= 4, 'guide.html must render inline SVG icons for steps');
    assert.strictEqual(guideCheck.pluginStepCount, 0, 'Public pure mode guide.html must have 0 plugin steps');
    assert.strictEqual(guideCheck.vendorRows, 5, 'guide.html must list 5 third-party libraries');
    assert.strictEqual(guideCheck.sourceRows, 12, 'guide.html must list 12 public data sources');
    const vendorTableTxt = await cdp.evalJS(`document.getElementById('guideVendorTableBody')?.innerText || ''`);
    for (const ver of ['3.4.16', '4.4.7', '4.2.1', '0.20.3', '0.25.0']) {
      assert(vendorTableTxt.includes(ver), `guide.html vendor table must reflect version ${ver}`);
    }
    const guideLightCheck = await cdp.evalJS(`(function(){
      const root = document.documentElement;
      const wasDark = root.classList.contains('dark');
      root.classList.remove('dark');
      root.dataset.theme = 'light';
      const titleColor = getComputedStyle(document.querySelector('.guide-step-title')).color;
      const descColor = getComputedStyle(document.querySelector('.guide-step-desc')).color;
      const listColor = getComputedStyle(document.querySelector('.guide-step-list')).color;
      const aiTitleColor = getComputedStyle(document.querySelector('.guide-ai-dev-title')).color;
      if (wasDark) {
        root.classList.add('dark');
        root.dataset.theme = 'dark';
      }
      return { titleColor, descColor, listColor, aiTitleColor };
    })()`);
    assert.strictEqual(guideLightCheck.titleColor, 'rgb(15, 23, 42)', `Light guide step title color mismatch: ${guideLightCheck.titleColor}`);
    assert.strictEqual(guideLightCheck.descColor, 'rgb(51, 65, 85)', `Light guide step desc color mismatch: ${guideLightCheck.descColor}`);
    assert.strictEqual(guideLightCheck.listColor, 'rgb(51, 65, 85)', `Light guide step list color mismatch: ${guideLightCheck.listColor}`);
    assert.strictEqual(guideLightCheck.aiTitleColor, 'rgb(67, 56, 202)', `Light guide AI dev title color mismatch: ${guideLightCheck.aiTitleColor}`);
    assert(guideCheck.vendorLinks.includes('https://www.tradingview.com/'), 'guide.html vendor table must link to TradingView');
    assert(guideCheck.vendorLinks.includes('https://www.apache.org/licenses/LICENSE-2.0'), 'guide.html vendor table must link to Apache 2.0');
    assert(!vendorTableTxt.includes('預計於') && !vendorTableTxt.includes('後續階段'), 'guide.html vendor table must not contain outdated upgrade note');
    assert.strictEqual(guideCheck.colgroups.length, 2, 'guide.html must have 2 aligned tables');
    assert.deepStrictEqual(guideCheck.colgroups[0].slice(0, 2), ['30%', '28%'], 'Vendor table first two cols must be 30% / 28%');
    assert.deepStrictEqual(guideCheck.colgroups[1].slice(0, 2), ['30%', '28%'], 'Data source table first two cols must be 30% / 28%');

    // Back link must return to index.html cleanly (still locked)
    await cdp.evalJS(`(document.getElementById('linkGuideBackEntry').click(), true)`);
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('index.html') && document.readyState === 'complete' && Boolean(document.getElementById('btnEntryOpenVaultGate'))`)) break;
      } catch (_) {}
      await sleep(150);
    }
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), false, 'index.html should start locked before creating vault');

    // Test hardened file:// IPC ([H-2]):
    // 1) Raw window.open from a locked opener MUST NOT let stockTab push SESSION_UNLOCK_SYNC up to unauthenticated opener.
    // 2) Clicking internal rel="opener" entry cards from an unlocked parent registers trustedChildren so child auto-unlocks seamlessly.
    const knownIds = new Set((await listPageTargets(port)).map((t) => t.id));
    await cdp.evalJS(`(window.open('stock.html', '_blank', 'opener'), true)`, { userGesture: true });
    const untrustedStockTab = await attachNewTab(port, knownIds, 'stock.html', ['*plugins/local.bundle.js*']);
    extraTabs.push(untrustedStockTab);

    for (let i = 0; i < 80; i++) {
      try {
        const gated = await untrustedStockTab.evalJS(`Boolean(document.getElementById('twVaultGateOverlay') && !document.getElementById('twVaultGateOverlay').classList.contains('hidden'))`);
        if (gated) break;
      } catch (_) {}
      await sleep(150);
    }

    const entryRecKey = await unlockOrCreateVault(untrustedStockTab, 'EntryTestPass123!');
    assert(entryRecKey && entryRecKey.startsWith('TWST-'), 'Expected recovery key on vault creation inside stock.html');
    await sleep(500);
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), false, 'index.html (unauthenticated file:// opener) must stay LOCKED when child unlocks');
    try { await untrustedStockTab.evalJS(`window.close()`); } catch (_) {}

    // Now unlock index.html directly via its Vault button, then open stock.html & analysis.html via entry card clicks (trustedChildren)
    await cdp.evalJS(`(document.getElementById('btnEntryOpenVaultGate').click(), true)`);
    await unlockOrCreateVault(cdp, 'EntryTestPass123!');
    for (let i = 0; i < 40; i++) {
      try {
        if (await cdp.evalJS(`Boolean(window.TWStockVault && window.TWStockVault.isUnlocked() && document.getElementById('btnEntryLockVault'))`)) break;
      } catch (_) {}
      await sleep(150);
    }
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), true, 'index.html must be unlocked');

    const knownIdsTrusted1 = new Set((await listPageTargets(port)).map((t) => t.id));
    await cdp.evalJS(`(window.TWStockVault.openTrustedTab ? window.TWStockVault.openTrustedTab('stock.html') : window.open('stock.html', '_blank', 'opener'), true)`, { userGesture: true });
    const stockTab = await attachNewTab(port, knownIdsTrusted1, 'stock.html', ['*plugins/local.bundle.js*']);
    extraTabs.push(stockTab);

    const knownIdsTrusted2 = new Set((await listPageTargets(port)).map((t) => t.id));
    await cdp.evalJS(`(window.TWStockVault.openTrustedTab ? window.TWStockVault.openTrustedTab('analysis.html') : window.open('analysis.html', '_blank', 'opener'), true)`, { userGesture: true });
    const analysisTab = await attachNewTab(port, knownIdsTrusted2, 'analysis.html', ['*plugins/local.bundle.js*']);
    extraTabs.push(analysisTab);

    for (let i = 0; i < 60; i++) {
      try {
        const allUnlocked =
          (await stockTab.evalJS(`Boolean(window.TWStockVault && window.TWStockVault.isUnlocked())`)) &&
          (await analysisTab.evalJS(`Boolean(window.TWStockVault && window.TWStockVault.isUnlocked())`));
        if (allUnlocked) break;
      } catch (_) {}
      await sleep(150);
    }
    assert.strictEqual(await stockTab.evalJS(`window.TWStockVault.isUnlocked()`), true, 'stockTab (trusted child) must auto-unlock');
    assert.strictEqual(await analysisTab.evalJS(`window.TWStockVault.isUnlocked()`), true, 'analysisTab (trusted child) must auto-unlock via SESSION_WRAP_REQ');
    assert.strictEqual(await analysisTab.evalJS(`!document.getElementById('twVaultGateOverlay') || document.getElementById('twVaultGateOverlay').classList.contains('hidden')`), true, 'analysisTab gate must hide automatically after trusted-child unlock');

    // Verify simplified 3-tab Vault Manager modal on index.html
    await cdp.evalJS(`(document.getElementById('btnEntryVaultMgr').click(), true)`);
    const mgrCheck = await cdp.evalJS(`({
      visible: !document.getElementById('twVaultManagerModal').classList.contains('hidden'),
      tabs: document.querySelectorAll('#twVaultManagerModal [data-vault-tab]').length,
      backupVisible: !document.querySelector('#twVaultManagerModal [data-vault-panel="backup"]').classList.contains('hidden'),
      hasAutoBackupMsgOutsideDetails: Boolean(document.getElementById('twVaultAutoBackupMsg') && !document.getElementById('twVaultAutoBackupMsg').closest('details')),
    })`);
    assert.strictEqual(mgrCheck.visible, true);
    assert.strictEqual(mgrCheck.tabs, 3, 'Vault manager modal must have 3 clean tabs');
    assert.strictEqual(mgrCheck.backupVisible, true);
    assert.strictEqual(mgrCheck.hasAutoBackupMsgOutsideDetails, true, '#twVaultAutoBackupMsg must be visible outside <details>');
    await cdp.evalJS(`(document.querySelector('#twVaultManagerModal [data-vault-tab="security"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`!document.querySelector('#twVaultManagerModal [data-vault-panel="security"]').classList.contains('hidden')`), true);

    // Cross-tab meta non-overwrite: change idleMinutes to 30 & bind auto-backup on index.html, then setItem on stockTab
    await cdp.evalJS(`(document.querySelector('#twVaultManagerModal [data-vault-tab="prefs"]').click(), true)`);
    await cdp.evalJS(`(document.getElementById('twVaultIdleSelect').value = '30', document.getElementById('twVaultBtnSaveIdle').click(), true)`);
    await cdp.evalJS(`(async function(){
      window.__entryMockBkp = '';
      const mockHandle = Object.create(
        typeof FileSystemFileHandle === 'function' ? FileSystemFileHandle.prototype : Object.prototype
      );
      Object.defineProperties(mockHandle, {
        name: { value: 'cross_tab_sync.vault.enc', enumerable: true },
        queryPermission: { value: async () => 'granted' },
        createWritable: {
          value: async () => ({
            write: async (s) => { window.__entryMockBkp = s; },
            close: async () => {},
          }),
        },
      });
      await window.TWStockVault.bindAutoBackupFile(mockHandle);
    })()`);
    await cdp.evalJS(`(document.getElementById('twVaultMgrClose').click(), true)`);
    await stockTab.evalJS(`(window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify({ '2330': { thesis: '跨頁測試' } })), window.TWStockVault.flush())`);
    await sleep(250);
    const metaAfterCrossWrite = await cdp.evalJS(`({ idle: window.TWStockVault.getIdleState().idleMinutes, bkp: window.TWStockVault.getBackupStatus() })`);
    const stockMetaAfterCrossWrite = await stockTab.evalJS(`({ idle: window.TWStockVault.getIdleState().idleMinutes, bkp: window.TWStockVault.getBackupStatus() })`);
    assert.strictEqual(metaAfterCrossWrite.idle, 30, 'index.html idleMinutes must remain 30 after stockTab setItem');
    assert.strictEqual(metaAfterCrossWrite.bkp.autoBackupEnabled, true, 'index.html autoBackupEnabled must remain true after stockTab setItem');
    assert.strictEqual(stockMetaAfterCrossWrite.idle, 30, 'stockTab must sync idleMinutes=30');
    assert.strictEqual(stockMetaAfterCrossWrite.bkp.autoBackupEnabled, true, 'stockTab must sync autoBackupEnabled=true');

    // Cross-tab activity ping: pointermove + wheel on stockTab must advance index.html lastActivityAt (after 3s broadcast throttle)
    const idleBeforeMove = await cdp.evalJS(`window.TWStockVault.getIdleState().lastActivityAt`);
    await sleep(3200);
    await stockTab.evalJS(`(document.dispatchEvent(new Event('pointermove', { bubbles: true })), document.dispatchEvent(new Event('wheel', { bubbles: true })), true)`);
    let idleAfterMove = idleBeforeMove;
    for (let i = 0; i < 30; i++) {
      idleAfterMove = await cdp.evalJS(`window.TWStockVault.getIdleState().lastActivityAt`);
      if (idleAfterMove > idleBeforeMove) break;
      await sleep(100);
    }
    assert(idleAfterMove > idleBeforeMove, `Expected index.html lastActivityAt to advance on stockTab pointermove/wheel (${idleBeforeMove} -> ${idleAfterMove})`);

    // Clean up auto-backup toggle before locking so subsequent tests stay independent
    await cdp.evalJS(`(document.getElementById('btnEntryVaultMgr').click(), document.getElementById('twVaultBtnUnbindAutoBackup').click(), document.getElementById('twVaultMgrClose').click(), true)`);
    await sleep(150);

    // Lock from index.html -> linked tabs must receive broadcast and lock too
    await cdp.evalJS(`(document.getElementById('btnEntryLockVault').click(), true)`);
    for (let i = 0; i < 40; i++) {
      try {
        const allLocked =
          (await cdp.evalJS(`!window.TWStockVault.isUnlocked()`)) &&
          (await stockTab.evalJS(`!window.TWStockVault.isUnlocked()`)) &&
          (await analysisTab.evalJS(`!window.TWStockVault.isUnlocked()`));
        if (allLocked) break;
      } catch (_) {}
      await sleep(100);
    }
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), false, 'index.html must be locked');
    assert.strictEqual(await stockTab.evalJS(`window.TWStockVault.isUnlocked()`), false, 'stock.html must receive lock broadcast and lock');
    assert.strictEqual(await analysisTab.evalJS(`window.TWStockVault.isUnlocked()`), false, 'analysis.html must receive lock broadcast and lock');

    const v0 = getViolations(cdp.events);
    assert.strictEqual(v0.runtimeErrors.length, 0, `Public entry/guide runtime errors: ${JSON.stringify(v0.runtimeErrors)}`);
    assert.strictEqual(v0.cspErrors.length, 0, `Public entry/guide CSP errors: ${JSON.stringify(v0.cspErrors)}`);
    const vs = getViolations(stockTab.events);
    assert.strictEqual(vs.runtimeErrors.length, 0, `Public cross-tab stock runtime errors: ${JSON.stringify(vs.runtimeErrors)}`);
    assert.strictEqual(vs.cspErrors.length, 0, `Public cross-tab stock CSP errors: ${JSON.stringify(vs.cspErrors)}`);
    const va0 = getViolations(analysisTab.events);
    assert.strictEqual(va0.runtimeErrors.length, 0, `Public cross-tab analysis runtime errors: ${JSON.stringify(va0.runtimeErrors)}`);
    assert.strictEqual(va0.cspErrors.length, 0, `Public cross-tab analysis CSP errors: ${JSON.stringify(va0.cspErrors)}`);
    console.log('PART 0A PASSED: index -> guide -> index -> cross-tab passwordless unlock (stock & analysis) & lock broadcast (0 errors/CSP)');
  } finally {
    for (const t of extraTabs) t.close();
    s0.cleanup();
  }

  // =========================================================================
  // PART 1: 公開純淨模式（封鎖 optional plugin bundle）
  // =========================================================================

  // 1A. stock.html — 加密金庫 + >4MB 舊明文遷移 + IDB v1->v2 + gzip + 救援金鑰 + 備份橫幅 + AutoBackup + JSON 匯出
  const s1 = await launchChrome(stylesUrl);
  try {
    const { cdp } = s1;
    await cdp.send('Network.setBlockedURLs', { urls: ['*plugins/local.bundle.js*'] });
    await cdp.evalJS(`(async function(){
      const bigVersions = {
        logs: [{ id: 'log1', action: '手動備份', ts: '2026-12-15T10:00:00Z', detail: '測試' }],
        restorePoints: Array.from({ length: 5 }, (_, i) => ({
          id: 'rp_' + i,
          note: '舊版殘留_' + i,
          ts: '2026-12-15T10:00:00Z',
          payload: '台積電歷史快照差異資料'.repeat(1000)
        }))
      };
      localStorage.setItem('tw_stock_versions_v1', JSON.stringify(bigVersions));
      localStorage.setItem('tw_stock_analysis_cache_v2', JSON.stringify({ bigCache: 'A'.repeat(500000) }));
      localStorage.setItem('tw_stock_analysis_notes_v1', JSON.stringify({ '2330': { thesis: 'X'.repeat(1200000) } }));

      const dirPath = location.pathname.replace(/\\\\/g, '/').replace(/\\/[^/]*$/, '/') || '/';
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dirPath.toLowerCase()));
      const nsId = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
      const req = indexedDB.open('tw_stock_vault_idb_' + nsId, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains('handles')) req.result.createObjectStore('handles');
      };
      const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
      db.close();
      return nsId;
    })()`);

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        window.fetch = async (url) => {
          const s = String(url);
          if (s.includes('TaiwanStockInfo')) {
            return {
              ok: true,
              status: 200,
              text: async () => JSON.stringify({
                status: 200,
                data: [
                  { stock_id: '2330', stock_name: '台積電', type: 'twse', industry_category: '半導體業' },
                  { stock_id: '0050', stock_name: '元大台灣50', type: 'twse', industry_category: 'ETF' },
                  { stock_id: '2308', stock_name: '台達電', type: 'twse', industry_category: '電子零組件業' },
                  { stock_id: '8069', stock_name: '元太', type: 'tpex', industry_category: '光電業' }
                ]
              })
            };
          }
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) };
        };
      `,
    });
    await cdp.send('Page.navigate', { url: stockUrl });
    // On fresh functional page (stock.html), onboarding MUST show before password gate and then chain into password creation
    for (let i = 0; i < 60; i++) {
      try {
        if (await cdp.evalJS(`Boolean(document.getElementById('twVaultOnboardingOverlay') && !document.getElementById('twVaultOnboardingOverlay').classList.contains('hidden'))`)) break;
      } catch (_) {}
      await sleep(150);
    }
    const stockOnbCheck = await cdp.evalJS(`(function(){
      const ov = document.getElementById('twVaultOnboardingOverlay');
      return {
        onbVisible: !ov.classList.contains('hidden'),
        onbDisplay: getComputedStyle(ov).display,
        gateHidden: document.getElementById('twVaultGateOverlay').classList.contains('hidden'),
        text: ov.innerText || '',
        btnLabel: document.getElementById('twVaultBtnConfirmOnboarding')?.textContent?.trim() || '',
      };
    })()`);
    assert.strictEqual(stockOnbCheck.onbVisible, true, 'Fresh stock.html must show onboarding overlay first');
    assert.strictEqual(stockOnbCheck.onbDisplay, 'flex', 'Fresh stock.html onboarding overlay must compute display: flex');
    assert.strictEqual(stockOnbCheck.gateHidden, true, 'Vault gate must stay hidden until onboarding is confirmed');
    assert(
      stockOnbCheck.text.includes('點擊下方確認按鈕，即表示您已閱讀並同意本工具之使用方式、免責聲明與 Apache License 2.0 授權條款'),
      'Onboarding on stock.html must render explicit consent notice text'
    );
    assert.strictEqual(stockOnbCheck.btnLabel, '✅ 我已了解並同意，前往建立主密碼', `Unexpected functional-page onboarding button label: ${stockOnbCheck.btnLabel}`);
    await cdp.evalJS(`(document.getElementById('twVaultBtnConfirmOnboarding').click(), true)`);
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`document.getElementById('twVaultOnboardingOverlay').classList.contains('hidden') && !document.getElementById('twVaultGateOverlay').classList.contains('hidden')`)) break;
      await sleep(100);
    }
    assert.strictEqual(
      await cdp.evalJS(`getComputedStyle(document.getElementById('twVaultOnboardingOverlay')).display`),
      'none',
      'stock.html onboarding overlay must compute display: none after confirm'
    );
    assert.strictEqual(await cdp.evalJS(`document.getElementById('twVaultGateTitle')?.textContent?.trim()`), '建立本機資安加密金庫', 'Confirming onboarding on stock.html must proceed directly to master password creation gate');
    const createdRecKey = await unlockOrCreateVault(cdp);
    assert(createdRecKey && createdRecKey.startsWith('TWST-'), `Expected TWST- recovery key, got: ${createdRecKey}`);
    for (let i = 0; i < 80; i++) {
      try {
        if (await cdp.evalJS(`location.href.includes('stock.html') && document.readyState === 'complete' && document.querySelectorAll('#kpiGrid > div').length === 4`)) break;
      } catch (_) {}
      await sleep(150);
    }

    // Floating Glass Dock checks in public pure mode (4 items, no plugin items, sliding indicator, 2nd-level settings menu)
    const pureDockCheck = await cdp.evalJS(`(function(){
      const items = Array.from(document.querySelectorAll('#twFloatingDock .dock-item'));
      const labels = items.map((el) => el.textContent.trim());
      const hrefs = items.filter((el) => el.tagName === 'A').map((el) => el.getAttribute('href'));
      const ind = document.querySelector('#twFloatingDock .dock-indicator');
      const indWidth = ind ? parseFloat(ind.style.width || '0') : 0;
      document.getElementById('twDockBtnSettings').click();
      const menu = document.getElementById('twDockSettingsMenu');
      const menuOpen = menu && !menu.classList.contains('hidden');
      const subItems = Array.from(menu.querySelectorAll('.dock-submenu-item')).map((el) => el.textContent.trim());
      return { count: items.length, labels, hrefs, indWidth, menuOpen, subItems };
    })()`);
    assert.strictEqual(pureDockCheck.count, 4, `Public pure mode Dock must have 4 items, got: ${JSON.stringify(pureDockCheck.labels)}`);
    assert(pureDockCheck.hrefs.includes('analysis.html') && pureDockCheck.hrefs.includes('stock.html') && pureDockCheck.hrefs.includes('index.html'), `Dock missing core hrefs: ${JSON.stringify(pureDockCheck.hrefs)}`);
    assert(pureDockCheck.indWidth > 0, 'Dock sliding indicator must have non-zero width');
    assert.strictEqual(pureDockCheck.menuOpen, true, 'Settings submenu must open on click');
    assert.deepStrictEqual(pureDockCheck.subItems, ['備份 / 匯出', '資安金庫', '金鑰與 AI 設定', '風格', '檢查更新', '清除與重置', '登出'], `Unexpected submenu items: ${JSON.stringify(pureDockCheck.subItems)}`);
    assert(!pureDockCheck.subItems.some((s) => s.includes('新手')), 'Settings submenu must NOT include guide item');
    await cdp.evalJS(`(document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('twDockSettingsMenu').classList.contains('hidden')`), true, 'Escape must close settings submenu');
    await cdp.evalJS(`(window.TWStock.Dock.openSettings('style'), document.querySelector('[data-style-theme="light"]').click(), true)`);
    const styleCheck = await cdp.evalJS(`({
      isDark: document.documentElement.classList.contains('dark'),
      saved: JSON.parse(localStorage.getItem('tw_stock_ui_prefs_v1') || '{}'),
    })`);
    assert.strictEqual(styleCheck.isDark, false, 'Style light mode must remove dark class');
    assert.strictEqual(styleCheck.saved.theme, 'light', 'Style light mode must persist to localStorage');
    await cdp.evalJS(`(document.querySelector('[data-style-theme="dark"]').click(), document.querySelector('[data-dock-close="twDockStyleModal"]').click(), true)`);
    await cdp.evalJS(`(await window.TWStockVault.flush(), true)`);
    const lsDump = await cdp.evalJS(`({ keys: Object.keys(localStorage), raw: JSON.stringify(localStorage) })`);
    assert(lsDump.keys.every((k) => k.startsWith('tw_stock_vault_meta_') || k === 'tw_stock_ui_prefs_v1'), `Expected ONLY vault metadata & ui prefs in localStorage, got: ${JSON.stringify(lsDump.keys)}`);
    assert(!lsDump.raw.includes('台積電') && !lsDump.raw.includes('2330'), 'localStorage must contain ZERO plaintext holdings');

    const idbCheck = await cdp.evalJS(`(async function(){
      const st = window.TWStockVault.getStatus();
      const req = indexedDB.open('tw_stock_vault_idb_' + st.nsId, 2);
      const db = await new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });
      const env = await new Promise((res, rej) => {
        const tx = db.transaction('vault', 'readonly');
        const g = tx.objectStore('vault').get('envelope');
        g.onsuccess = () => res(g.result);
        g.onerror = () => rej(g.error);
      });
      const ver = db.version;
      db.close();
      const migVer = window.TWStockVault.getItem('tw_stock_versions_v1');
      const migNotesLen = (window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '').length;
      const migCacheLen = (window.TWStockVault.getItem('tw_stock_analysis_cache_v2') || '').length;
      const hasVerBtn = Boolean(document.getElementById('btnOpenVersionModal'));
      const hasVerModal = Boolean(document.getElementById('versionModal'));
      return { ver, magic: env?.magic, comp: env?.comp, migVer, migNotesLen, migCacheLen, hasVerBtn, hasVerModal };
    })()`);
    assert.strictEqual(idbCheck.ver, 2, 'IDB must upgrade v1 -> v2');
    assert.strictEqual(idbCheck.magic, 'TWSTOCK_VAULT_V1');
    assert.strictEqual(idbCheck.comp, 'gzip', 'Vault envelope must be gzip-compressed');
    assert(idbCheck.migNotesLen > 1000000, 'Large non-cache legacy notes must be preserved in IndexedDB vault');
    assert.strictEqual(idbCheck.migCacheLen, 0, 'Legacy *_cache_* key must be wiped instead of migrated');
    assert.strictEqual(idbCheck.migVer, null, 'Legacy tw_stock_versions_v1 MUST be actively purged on load');
    assert.strictEqual(idbCheck.hasVerBtn, false, '#btnOpenVersionModal must be completely removed');
    assert.strictEqual(idbCheck.hasVerModal, false, '#versionModal must be completely removed');

    // Lock via Dock Settings -> Logout Modal (lock_only) & test Recovery Key
    await cdp.evalJS(`(window.TWStock.Dock.openSettings('logout'), document.getElementById('twDockBtnConfirmLogout').click(), true)`);
    for (let i = 0; i < 60; i++) {
      if (await cdp.evalJS(`!window.TWStockVault.isUnlocked() && !document.getElementById('twVaultGateOverlay').classList.contains('hidden')`)) break;
      await sleep(100);
    }
    await cdp.evalJS(`(document.getElementById('twVaultBtnSwitchRecovery').click(), true)`);
    await cdp.evalJS(`(document.getElementById('twVaultRecoveryInput').value='TWST-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA-AAAA', document.getElementById('twVaultPwdInput').value='RecoveredVaultPass888!', document.getElementById('twVaultPwdConfirm').value='RecoveredVaultPass888!', document.getElementById('twVaultGateForm').dispatchEvent(new Event('submit', {cancelable:true})), true)`);
    for (let i = 0; i < 60; i++) {
      if (await cdp.evalJS(`!document.getElementById('twVaultBtnSubmit').disabled && document.getElementById('twVaultGateError').textContent.length > 0`)) break;
      await sleep(100);
    }
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), false, 'Wrong recovery key must fail');

    await cdp.evalJS(`(document.getElementById('twVaultRecoveryInput').value=${JSON.stringify(createdRecKey)}, document.getElementById('twVaultPwdInput').value='RecoveredVaultPass888!', document.getElementById('twVaultPwdConfirm').value='RecoveredVaultPass888!', document.getElementById('twVaultGateForm').dispatchEvent(new Event('submit', {cancelable:true})), true)`);
    for (let i = 0; i < 60; i++) {
      if (await cdp.evalJS(`window.TWStockVault.isUnlocked()`)) break;
      await sleep(100);
    }
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.isUnlocked()`), true, 'Valid recovery key must unlock & reset password');

    // Overdue backup banner + JSON export clear + twstock_full_v2 format + auto-backup exclusions
    await cdp.evalJS(`(function(){ for (let k = 1; k <= 5; k++) window.TWStockVault.setItem('tw_stock_e2e_ping_' + k, 'v_' + k); return true; })()`);
    const stOverdue = await cdp.evalJS(`({ st: window.TWStockVault.getBackupStatus(), bannerHidden: document.getElementById('twVaultBackupBanner').classList.contains('hidden') })`);
    assert(stOverdue.st.dirtyCount >= 5 && stOverdue.st.overdue === true, 'Expected overdue after 5 edits');
    assert.strictEqual(stOverdue.bannerHidden, false, 'Overdue backup banner must show');

    const fullJsonPayload = await cdp.evalJS(`(function(){
      const origCreate = URL.createObjectURL;
      URL.createObjectURL = (blob) => { window.__lastExportBlob = blob; return origCreate.call(URL, blob); };
      window.TWStock.Dock.openSettings('backup');
      document.getElementById('twDockBtnExportJson').click();
      document.querySelector('[data-dock-close="twDockBackupModal"]').click();
      URL.createObjectURL = origCreate;
      return window.__lastExportBlob.text();
    })()`);
    const parsedFullJson = JSON.parse(fullJsonPayload);
    assert.strictEqual(parsedFullJson.format, 'twstock_full_v2');
    assert.strictEqual(parsedFullJson.versions, undefined);
    assert.strictEqual(parsedFullJson.apiKeys, undefined);
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.getBackupStatus().dirtyCount`), 0, 'Export JSON must clear dirtyCount');

    const abRes = await cdp.evalJS(`(async function(){
      window.__mockAutoBackupData = '';
      const mockHandle = Object.create(
        typeof FileSystemFileHandle === 'function' ? FileSystemFileHandle.prototype : Object.prototype
      );
      Object.defineProperties(mockHandle, {
        name: { value: 'remote_mock.vault.enc', enumerable: true },
        queryPermission: { value: async () => 'granted' },
        createWritable: {
          value: async () => ({
            write: async (s) => { window.__mockAutoBackupData = s; },
            close: async () => {},
          }),
        },
      });
      await window.TWStockVault.bindAutoBackupFile(mockHandle);
      window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify({ '2330': { thesis: '長期追蹤' } }));
      await window.TWStockVault.flush();
      const dirtyBeforeSilent = window.TWStockVault.getBackupStatus().dirtyCount;
      window.TWStockVault.setItem('tw_stock_versions_v1', JSON.stringify({ logs: [{ ts: 'now', action: 'test' }], restorePoints: [] }));
      window.TWStockVault.setItem('tw_stock_analysis_tech_ai_v1', JSON.stringify({ '2330': { activeProvider: 'local', byProvider: { local: { updatedAt: '2026-12-18 12:00' } } } }));
      await window.TWStockVault.flush();
      const dirtyAfterSilent = window.TWStockVault.getBackupStatus().dirtyCount;
      const env = JSON.parse(window.__mockAutoBackupData || '{}');
      const b64ToBytes = (b) => Uint8Array.from(atob(b), c => c.charCodeAt(0));
      const baseK = await crypto.subtle.importKey('raw', new TextEncoder().encode('RecoveredVaultPass888!'), 'PBKDF2', false, ['deriveKey']);
      const aesK = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64ToBytes(env.salt), iterations: env.iter }, baseK, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const decParams = { name: 'AES-GCM', iv: b64ToBytes(env.iv) };
      if (Number(env.v) >= 2) {
        let recTag = '';
        if (env.recovery && typeof env.recovery === 'object') {
          const r = env.recovery;
          recTag = Number(env.v) >= 3
            ? (r.v || 1) + ':' + (r.iter || '') + ':' + (r.salt || '') + ':' + (r.iv || '') + ':' + (r.wk || '') + ':' + (r.hint || '')
            : (r.v || 1) + ':' + (r.salt || '') + ':' + (r.hint || '');
        }
        decParams.additionalData = new TextEncoder().encode(
          env.magic + '|v=' + env.v + '|comp=' + (env.comp || 'none') + '|kdf=' + (env.kdf || 'PBKDF2-SHA256') + '|iter=' + env.iter + '|salt=' + (env.salt || '') + '|rec=' + recTag
        );
      }
      let ptBytes = new Uint8Array(await crypto.subtle.decrypt(decParams, aesK, b64ToBytes(env.ct)));
      if (env.comp === 'gzip') {
        const ds = new DecompressionStream('gzip');
        const w = ds.writable.getWriter(); w.write(ptBytes); w.close();
        ptBytes = new Uint8Array(await new Response(ds.readable).arrayBuffer());
      }
      const decryptedBkp = JSON.parse(new TextDecoder().decode(ptBytes));
      return { dirtyBeforeSilent, dirtyAfterSilent, bkpKeys: Object.keys(decryptedBkp.store || {}) };
    })()`);
    assert.strictEqual(abRes.dirtyBeforeSilent, 0);
    assert.strictEqual(abRes.dirtyAfterSilent, 0);
    assert(abRes.bkpKeys.includes('tw_stock_analysis_notes_v1'));
    assert(abRes.bkpKeys.includes('tw_stock_analysis_tech_ai_v1'));
    assert(!abRes.bkpKeys.includes('tw_stock_versions_v1'));

    // Auto-backup pending permission UX: prompt -> banner & modal show reauth buttons -> click reauth succeeds
    const reauthUiRes = await cdp.evalJS(`(async function(){
      window.__reauthPerm = 'prompt';
      window.__reauthWritten = '';
      const mockReauthHandle = Object.create(
        typeof FileSystemFileHandle === 'function' ? FileSystemFileHandle.prototype : Object.prototype
      );
      Object.defineProperties(mockReauthHandle, {
        name: { value: 'reauth_mock.vault.enc', enumerable: true },
        queryPermission: { value: async () => window.__reauthPerm },
        requestPermission: { value: async () => { window.__reauthPerm = 'granted'; return 'granted'; } },
        createWritable: {
          value: async () => ({
            write: async (s) => { window.__reauthWritten = s; },
            close: async () => {},
          }),
        },
      });
      await window.TWStockVault.bindAutoBackupFile(mockReauthHandle);
      window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify({ '2330': { thesis: '待重新授權測試' } }));
      await window.TWStockVault.flush();
      const bannerVisible = !document.getElementById('twVaultBackupBanner').classList.contains('hidden');
      const bannerReauthVisible = !document.getElementById('twVaultBtnBannerReauth').classList.contains('hidden');
      window.TWStockVault.openManagerModal();
      await new Promise((r) => setTimeout(r, 150));
      const modalReauthVisible = !document.getElementById('twVaultBtnReauthAutoBackup').classList.contains('hidden');
      document.getElementById('twVaultBtnReauthAutoBackup').click();
      for (let i = 0; i < 40; i++) {
        if (!window.TWStockVault.getBackupStatus().autoBackupNeedsPerm && window.__reauthWritten.length > 0) break;
        await new Promise((r) => setTimeout(r, 50));
      }
      const msgText = document.getElementById('twVaultAutoBackupMsg').textContent.trim();
      const needsPermAfter = window.TWStockVault.getBackupStatus().autoBackupNeedsPerm;
      const syncNowVisibleAfter = !document.getElementById('twVaultBtnSyncAutoBackupNow').classList.contains('hidden');
      document.getElementById('twVaultMgrClose').click();
      return {
        bannerVisible,
        bannerReauthVisible,
        modalReauthVisible,
        needsPermAfter,
        syncNowVisibleAfter,
        msgText,
        wroteData: window.__reauthWritten.length > 0,
      };
    })()`);
    assert.strictEqual(reauthUiRes.bannerVisible, true, 'Backup banner must show when auto-backup needs permission');
    assert.strictEqual(reauthUiRes.bannerReauthVisible, true, '#twVaultBtnBannerReauth must stay visible when auto-backup needs permission');
    assert.strictEqual(reauthUiRes.modalReauthVisible, true, '#twVaultBtnReauthAutoBackup must show when auto-backup needs permission');
    assert.strictEqual(reauthUiRes.needsPermAfter, false, 'Reauth click must clear autoBackupNeedsPerm');
    assert.strictEqual(reauthUiRes.syncNowVisibleAfter, true, '#twVaultBtnSyncAutoBackupNow must show after reauth succeeds');
    assert.strictEqual(reauthUiRes.wroteData, true, 'Reauth click must flush encrypted backup file');
    assert(reauthUiRes.msgText.includes('已恢復自動同步'), `Expected visible reauth success message, got: ${reauthUiRes.msgText}`);

    // Backup reminder "disable" option requires explicit warning acknowledgement
    const remindDisRes = await cdp.evalJS(`(async function(){
      await window.TWStockVault.unbindAutoBackup();
      // 1. Dock 備份彈窗測試：勾選「不提醒」→ 警告框顯示、天數／筆數 disabled、儲存按鈕 disabled
      window.TWStock.Dock.openSettings('backup');
      const disChk = document.getElementById('twDockPrefRemindDisabled');
      const ackChk = document.getElementById('twDockPrefRemindDisableAck');
      const warnBox = document.getElementById('twDockPrefRemindWarnBox');
      const daysInp = document.getElementById('twDockPrefRemindDays');
      const chgInp = document.getElementById('twDockPrefRemindChanges');
      const saveBtn = document.getElementById('twDockBtnSaveBackupPrefs');
      disChk.checked = true;
      disChk.dispatchEvent(new Event('change'));
      const warnShown = !warnBox.classList.contains('hidden');
      const inputsDisabled = daysInp.disabled && chgInp.disabled;
      const saveDisabledBeforeAck = saveBtn.disabled;
      // 勾選同意後才可保存
      ackChk.checked = true;
      ackChk.dispatchEvent(new Event('change'));
      const saveDisabledAfterAck = saveBtn.disabled;
      saveBtn.click();
      document.querySelector('[data-dock-close="twDockBackupModal"]').click();
      // 寫入 6 筆非靜默異動，不應出現逾期提醒
      for (let i = 1; i <= 6; i++) {
        window.TWStockVault.setItem('tw_stock_e2e_dis_' + i, 'v_' + i);
      }
      const stAfterDisable = window.TWStockVault.getBackupStatus();
      const bannerHiddenWhenDisabled = document.getElementById('twVaultBackupBanner').classList.contains('hidden');

      // 2. 即使 remindDisabled=true，自動同步權限失效仍應提示重新授權
      window.__disReauthPerm = 'prompt';
      const mockDisHandle = Object.create(
        typeof FileSystemFileHandle === 'function' ? FileSystemFileHandle.prototype : Object.prototype
      );
      Object.defineProperties(mockDisHandle, {
        name: { value: 'dis_reauth.vault.enc', enumerable: true },
        queryPermission: { value: async () => window.__disReauthPerm },
        requestPermission: { value: async () => 'granted' },
        createWritable: { value: async () => ({ write: async () => {}, close: async () => {} }) },
      });
      await window.TWStockVault.bindAutoBackupFile(mockDisHandle);
      window.TWStockVault.setItem('tw_stock_e2e_dis_perm', '1');
      await window.TWStockVault.flush();
      const permBannerVisible = !document.getElementById('twVaultBackupBanner').classList.contains('hidden');
      const permBtnVisible = !document.getElementById('twVaultBtnBannerReauth').classList.contains('hidden');
      await window.TWStockVault.unbindAutoBackup();

      // 3. 金庫管理彈窗同步狀態 → 取消勾選恢復提醒 → 重新勾選確認 ack 重置
      window.TWStockVault.openManagerModal();
      await new Promise((r) => setTimeout(r, 80));
      const vDis = document.getElementById('twVaultRemindDisabled');
      const vAck = document.getElementById('twVaultRemindDisableAck');
      const vSave = document.getElementById('twVaultBtnSaveBackupPrefs');
      const vaultSyncedDisabled = vDis.checked;
      vDis.checked = false;
      vDis.dispatchEvent(new Event('change'));
      vSave.click();
      const stAfterReenable = window.TWStockVault.getBackupStatus();
      const bannerVisibleAfterReenable = !document.getElementById('twVaultBackupBanner').classList.contains('hidden');
      // 再次勾選不提醒時，ack 必須重置為 false 且按鈕 disabled
      vDis.checked = true;
      vDis.dispatchEvent(new Event('change'));
      const vaultAckReset = !vAck.checked && vSave.disabled;
      vAck.checked = true;
      vAck.dispatchEvent(new Event('change'));
      vSave.click();
      const bannerHiddenAfterVaultDisable = document.getElementById('twVaultBackupBanner').classList.contains('hidden');
      // 復原提醒開啟避免影響後續 E2E 案例
      window.TWStockVault.saveBackupPrefs({ remindDisabled: false });
      document.getElementById('twVaultMgrClose').click();

      return {
        warnShown,
        inputsDisabled,
        saveDisabledBeforeAck,
        saveDisabledAfterAck,
        stAfterDisable,
        bannerHiddenWhenDisabled,
        permBannerVisible,
        permBtnVisible,
        vaultSyncedDisabled,
        stAfterReenable,
        bannerVisibleAfterReenable,
        vaultAckReset,
        bannerHiddenAfterVaultDisable,
      };
    })()`);
    assert.strictEqual(remindDisRes.warnShown, true, 'Warning box must show when checking disable reminder');
    assert.strictEqual(remindDisRes.inputsDisabled, true, 'Days/changes inputs must disable when checking disable reminder');
    assert.strictEqual(remindDisRes.saveDisabledBeforeAck, true, 'Save button must remain disabled until warning is acknowledged');
    assert.strictEqual(remindDisRes.saveDisabledAfterAck, false, 'Save button must enable after acknowledging warning');
    assert.strictEqual(remindDisRes.stAfterDisable.remindDisabled, true, 'remindDisabled must persist after save');
    assert.strictEqual(remindDisRes.stAfterDisable.overdue, false, 'overdue must be false when remindDisabled=true');
    assert.strictEqual(remindDisRes.bannerHiddenWhenDisabled, true, 'Backup banner must stay hidden when remindDisabled=true');
    assert.strictEqual(remindDisRes.permBannerVisible, true, 'Auto-backup permission banner must STILL show when remindDisabled=true');
    assert.strictEqual(remindDisRes.permBtnVisible, true, 'Reauth button must STILL show when remindDisabled=true');
    assert.strictEqual(remindDisRes.vaultSyncedDisabled, true, 'Vault manager checkbox must sync remindDisabled=true');
    assert.strictEqual(remindDisRes.stAfterReenable.remindDisabled, false, 'Re-enabling reminder must persist false');
    assert.strictEqual(remindDisRes.stAfterReenable.overdue, true, 'overdue must be true again after re-enabling');
    assert.strictEqual(remindDisRes.bannerVisibleAfterReenable, true, 'Backup banner must show again after re-enabling');
    assert.strictEqual(remindDisRes.vaultAckReset, true, 'Re-checking disable must reset ack checkbox and disable save');
    assert.strictEqual(remindDisRes.bannerHiddenAfterVaultDisable, true, 'Backup banner must hide immediately after vault disable save');

    // 檔案 accept (.ods / .numbers)、剪貼簿 TSV 貼上匯入、連續月份補 0 圖表與 UTF-8 BOM CSV 匯出
    const b2Controls = await cdp.evalJS(`({
      txAccept: document.getElementById('inputTxBatchFile')?.getAttribute('accept') || '',
      dtAccept: document.getElementById('inputDtBatchFile')?.getAttribute('accept') || '',
      hasTxPaste: Boolean(document.getElementById('btnTxBatchPaste')),
      hasDtPaste: Boolean(document.getElementById('btnDtBatchPaste')),
      hasExportCsv: Boolean(document.getElementById('twDockBtnExportCsv')),
      xlsxVer: window.XLSX?.version || '',
    })`);
    assert(b2Controls.txAccept.includes('.ods') && b2Controls.txAccept.includes('.numbers'), 'tx file input must accept .ods and .numbers');
    assert(b2Controls.dtAccept.includes('.ods') && b2Controls.dtAccept.includes('.numbers'), 'dt file input must accept .ods and .numbers');
    assert.strictEqual(b2Controls.hasTxPaste, true, 'Missing #btnTxBatchPaste');
    assert.strictEqual(b2Controls.hasDtPaste, true, 'Missing #btnDtBatchPaste');
    assert.strictEqual(b2Controls.hasExportCsv, true, 'Missing #twDockBtnExportCsv');
    assert(/^0\.20\.\d+/.test(b2Controls.xlsxVer), `Expected SheetJS 0.20.x in browser, got ${b2Controls.xlsxVer}`);

    await cdp.evalJS(`(function(){
      document.querySelector('.main-tab[data-tab="ledger"]').click();
      document.getElementById('btnTxModeBatch').click();
      const ta = document.getElementById('txBatchText');
      ta.value = [
        '交易日期\\t股票代號\\t股名\\t類別\\t市場別\\t交易類型\\t成交價格\\t股數\\t現金股利總額',
        '2025-11-10\\t2330\\t台積電\\t個股\\tTWSE\\t買進\\t"1,000"\\t"1,000"\\t',
        '2025-11-20\\t2330\\t台積電\\t個股\\tTWSE\\t配息\\t\\t\\t4500',
        '2026-02-15\\t2330\\t台積電\\t個股\\tTWSE\\t賣出\\t"1,120"\\t500\\t'
      ].join('\\n');
      ta.dispatchEvent(new Event('paste', { bubbles: true }));
      return true;
    })()`);
    await sleep(120);
    const previewInfo = await cdp.evalJS(`({
      hidden: document.getElementById('txBatchPreview').classList.contains('hidden'),
      text: document.getElementById('txBatchPreview').innerText,
      commitDisabled: document.getElementById('btnTxBatchCommit').disabled,
    })`);
    assert.strictEqual(previewInfo.hidden, false, 'Paste event must auto-trigger batch preview');
    assert(previewInfo.text.includes('TSV') && previewInfo.text.includes('可匯入 3 筆'), `Unexpected preview text: ${previewInfo.text}`);
    assert.strictEqual(previewInfo.commitDisabled, false, 'Commit button must be enabled for valid pasted TSV');

    // Mock 鉅亨網即時報價（帶延遲以驗證批次匯入按鈕與總覽同步橫幅狀態）
    await cdp.evalJS(`(function(){
      window.__origFetchBatchPrice = window.fetch;
      window.fetch = async (url, opts) => {
        const s = String(url || '');
        if (s.includes('ws.api.cnyes.com')) {
          await new Promise((r) => setTimeout(r, 220));
          return {
            ok: true,
            status: 200,
            text: async () => JSON.stringify({
              data: [{ '0': 'TWS:2330:STOCK', '6': '1250', '21': '1220' }]
            })
          };
        }
        return window.__origFetchBatchPrice(url, opts);
      };
      return true;
    })()`);

    await cdp.evalJS(`(document.getElementById('btnTxBatchCommit').click(), true)`);
    await sleep(30);
    const duringBatchSync = await cdp.evalJS(`({
      commitDisabled: document.getElementById('btnTxBatchCommit').disabled,
      commitText: document.getElementById('btnTxBatchCommit').textContent || '',
      bannerHiddenBeforeDash: document.getElementById('dashboardPriceSyncBanner').classList.contains('hidden'),
    })`);
    assert.strictEqual(duringBatchSync.commitDisabled, true, 'Commit button must be disabled while fetching prices');
    assert(duringBatchSync.commitText.includes('更新最新行情'), `Expected committing label on button, got: ${duringBatchSync.commitText}`);
    assert.strictEqual(duringBatchSync.bannerHiddenBeforeDash, false, 'Dashboard price sync banner must be visible during batch price fetch');

    await cdp.evalJS(`(document.querySelector('.main-tab[data-tab="dashboard"]').click(), document.querySelector('.period-btn[data-period="month"]').click(), true)`);
    await sleep(350);

    const afterBatchSync = await cdp.evalJS(`(function(){
      const port = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
      const st2330 = (port.data?.stocks || []).find((s) => s.code === '2330');
      const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      const todaySnap = (port.data?.navSnapshots || []).find((sn) => sn.date === todayIso);
      const res = {
        bannerHidden: document.getElementById('dashboardPriceSyncBanner').classList.contains('hidden'),
        currentPrice: st2330 ? st2330.currentPrice : null,
        prevClose: st2330 ? st2330.prevClose : null,
        hasTodaySnap: Boolean(todaySnap),
        kpiText: document.getElementById('kpiGrid').innerText,
        deltaText: document.getElementById('navDeltaStrip').innerText,
        commitTextAfter: document.getElementById('btnTxBatchCommit').textContent || '',
      };
      if (window.__origFetchBatchPrice) {
        window.fetch = window.__origFetchBatchPrice;
        delete window.__origFetchBatchPrice;
      }
      return res;
    })()`);
    assert.strictEqual(afterBatchSync.bannerHidden, true, 'Dashboard price sync banner must hide after fetch completes');
    assert.strictEqual(afterBatchSync.currentPrice, 1250, `Expected 2330 currentPrice updated to live 1250, got ${afterBatchSync.currentPrice}`);
    assert.strictEqual(afterBatchSync.prevClose, 1220, `Expected 2330 prevClose updated to 1220, got ${afterBatchSync.prevClose}`);
    assert.strictEqual(afterBatchSync.hasTodaySnap, true, 'Expected today nav snapshot created after batch import price fetch');
    assert(afterBatchSync.deltaText.includes('昨收') || afterBatchSync.deltaText.includes('15,000'), `Expected navDeltaStrip to reflect prevClose 1220 vs 1250, got: ${afterBatchSync.deltaText}`);
    assert(afterBatchSync.commitTextAfter.includes('確認匯入'), `Expected commit button label restored after fetch, got: ${afterBatchSync.commitTextAfter}`);

    const chartCheck = await cdp.evalJS(`(function(){
      const ch = window.Chart && window.Chart.getChart(document.getElementById('chartRealizedTrend'));
      if (!ch) return null;
      return {
        labels: ch.data.labels,
        div: ch.data.datasets[0].data,
        wave: ch.data.datasets[1].data,
        dt: ch.data.datasets[2].data,
      };
    })()`);
    assert(chartCheck && Array.isArray(chartCheck.labels), 'chartRealizedTrend must be rendered with Chart.js');
    const iNov = chartCheck.labels.indexOf('2025-11');
    const iDec = chartCheck.labels.indexOf('2025-12');
    const iJan = chartCheck.labels.indexOf('2026-01');
    const iFeb = chartCheck.labels.indexOf('2026-02');
    assert(iNov !== -1 && iDec === iNov + 1 && iJan === iNov + 2 && iFeb === iNov + 3, `Expected continuous 2025-11..2026-02 labels, got: ${JSON.stringify(chartCheck.labels)}`);
    assert(chartCheck.div[iNov] > 0, `Expected positive dividend in 2025-11, got ${chartCheck.div[iNov]}`);
    assert.strictEqual(chartCheck.div[iDec], 0, 'Empty month 2025-12 dividend must be 0');
    assert.strictEqual(chartCheck.wave[iDec], 0, 'Empty month 2025-12 wave must be 0');
    assert.strictEqual(chartCheck.dt[iDec], 0, 'Empty month 2025-12 dt must be 0');
    assert.strictEqual(chartCheck.div[iJan], 0, 'Empty month 2026-01 dividend must be 0');
    assert.strictEqual(chartCheck.wave[iJan], 0, 'Empty month 2026-01 wave must be 0');
    assert.strictEqual(chartCheck.dt[iJan], 0, 'Empty month 2026-01 dt must be 0');
    assert(chartCheck.wave[iFeb] > 0, `Expected positive realized wave PnL in 2026-02, got ${chartCheck.wave[iFeb]}`);

    const csvExportCheck = await cdp.evalJS(`(async function(){
      const origCreate = URL.createObjectURL;
      let captured = null;
      URL.createObjectURL = (blob) => { captured = blob; return origCreate.call(URL, blob); };
      document.getElementById('twDockBtnExportCsv').click();
      URL.createObjectURL = origCreate;
      if (!captured) return null;
      const bytes = Array.from(new Uint8Array(await captured.arrayBuffer()).slice(0, 3));
      const text = await captured.text();
      return { bytes, hasHeader: text.includes('交易日期') && text.includes('股票代號'), hasTsmc: text.includes('台積電') };
    })()`);
    assert(csvExportCheck, 'Expected CSV Blob download on #twDockBtnExportCsv click');
    assert.deepStrictEqual(csvExportCheck.bytes, [0xEF, 0xBB, 0xBF], 'Exported CSV must start with UTF-8 BOM');
    assert.strictEqual(csvExportCheck.hasHeader, true, 'Exported CSV must include Chinese headers');
    assert.strictEqual(csvExportCheck.hasTsmc, true, 'Exported CSV must include imported transactions');

    // 新功能 E2E 驗證：b. 雙向自動帶入、a. 融資融券三倉、c. 多筆借款增貸、d. 歷史配息配股推算、f. 一鍵清除庫存
    // b) 代號 <-> 股名雙向自動帶入（先等待動態字典從 Mock TaiwanStockInfo 同步完成）
    for (let i = 0; i < 40; i++) {
      const ok = await cdp.evalJS(`Boolean(window.PortfolioEngine && window.PortfolioEngine.lookupStockByCode && window.PortfolioEngine.lookupStockByCode('2308'))`);
      if (ok) break;
      await sleep(80);
    }
    await cdp.evalJS(`(document.querySelector('.main-tab[data-tab="ledger"]').click(), document.getElementById('btnTxModeSingle').click(), true)`);
    const biLookup = await cdp.evalJS(`(function(){
      const codeEl = document.getElementById('txCode');
      const nameEl = document.getElementById('txName');
      const mktEl = document.getElementById('txMarket');
      codeEl.value = '2308';
      codeEl.dispatchEvent(new Event('input', { bubbles: true }));
      const forwardName = nameEl.value;
      codeEl.value = '';
      nameEl.value = '元太';
      nameEl.dispatchEvent(new Event('input', { bubbles: true }));
      return { forwardName, reverseCode: codeEl.value, reverseMkt: mktEl.value };
    })()`);
    assert.strictEqual(biLookup.forwardName, '台達電', 'Entering code 2308 must auto-fill name 台達電');
    assert.strictEqual(biLookup.reverseCode, '8069', 'Entering name 元太 must reverse auto-fill code 8069');
    assert.strictEqual(biLookup.reverseMkt, 'TPEx', 'Entering name 元太 must auto-fill market TPEx');

    // a) 新增融資買進與融券賣出
    await cdp.evalJS(`(function(){
      const codeEl = document.getElementById('txCode');
      codeEl.value = '2308';
      codeEl.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('txType').value = '融資買進';
      document.getElementById('txType').dispatchEvent(new Event('change'));
      document.getElementById('txDate').value = '2026-03-01';
      document.getElementById('txPrice').value = '400';
      document.getElementById('txShares').value = '1000';
      document.getElementById('txPrice').dispatchEvent(new Event('input'));
      document.getElementById('formAddTx').dispatchEvent(new Event('submit', { cancelable: true }));

      codeEl.value = '8069';
      codeEl.dispatchEvent(new Event('input', { bubbles: true }));
      document.getElementById('txType').value = '融券賣出';
      document.getElementById('txType').dispatchEvent(new Event('change'));
      document.getElementById('txDate').value = '2026-04-01';
      document.getElementById('txPrice').value = '200';
      document.getElementById('txShares').value = '1000';
      document.getElementById('txPrice').dispatchEvent(new Event('input'));
      document.getElementById('formAddTx').dispatchEvent(new Event('submit', { cancelable: true }));
      return true;
    })()`);
    await cdp.evalJS(`(document.querySelector('.main-tab[data-tab="stocks"]').click(), true)`);
    const creditUi = await cdp.evalJS(`({
      tblText: document.getElementById('stockTableBody').innerText,
      dashHtml: (document.querySelector('.main-tab[data-tab="dashboard"]').click(), document.getElementById('kpiGrid').innerText),
    })`);
    assert(creditUi.tblText.includes('資 1,000') && creditUi.tblText.includes('券 -1,000'), 'Stock table must render margin and short tags');
    assert(creditUi.dashHtml.includes('整戶維持率'), 'Dashboard KPI must display portfolio maintenance ratio when credit positions exist');

    // c) 多筆借款帳本與指定繳款
    await cdp.evalJS(`(function(){
      document.querySelector('.main-tab[data-tab="ledger"]').click();
      document.getElementById('loanDate').value = '2026-01-01';
      document.getElementById('loanName').value = '信貸A';
      document.getElementById('loanPrincipal').value = '500000';
      document.getElementById('loanPrincipal').dispatchEvent(new Event('input'));
      document.getElementById('formAddLoan').dispatchEvent(new Event('submit', { cancelable: true }));

      document.getElementById('loanDate').value = '2026-03-01';
      document.getElementById('loanName').value = '增貸B';
      document.getElementById('loanPrincipal').value = '300000';
      document.getElementById('loanPrincipal').dispatchEvent(new Event('input'));
      document.getElementById('formAddLoan').dispatchEvent(new Event('submit', { cancelable: true }));
      return true;
    })()`);
    const loanUi = await cdp.evalJS(`({
      loanRows: document.querySelectorAll('#loanListBody tr').length,
      stripText: document.getElementById('loanSummaryStrip').innerText,
    })`);
    assert.strictEqual(loanUi.loanRows, 2, 'Expected 2 loan rows in loan ledger');
    assert(loanUi.stripText.includes('800,000'), 'Total loan balance must sum both loans to 800,000');

    // d) 推算歷史配息配股（Mock FinMind）
    const inferRes = await cdp.evalJS(`(async function(){
      const origFetch = window.fetch;
      window.fetch = async (url) => {
        if (String(url).includes('TaiwanStockDividend') && String(url).includes('data_id=2330')) {
          return {
            ok: true, status: 200,
            text: async () => JSON.stringify({ data: [
              { year: '2026', CashExDividendTradingDate: '2026-01-15', CashDividendPaymentDate: '2026-02-10', CashEarningsDistribution: 5.0, StockExDividendTradingDate: '', StockEarningsDistribution: 0 }
            ]})
          };
        }
        return { ok: true, status: 200, text: async () => JSON.stringify({ data: [] }) };
      };
      document.getElementById('btnOpenDivInferFromLedger').click();
      for (let i = 0; i < 40; i++) {
        if (!document.getElementById('btnDivInferCommit').disabled) break;
        await new Promise((r) => setTimeout(r, 80));
      }
      const rowsTxt = document.getElementById('divInferTableBody').innerText;
      const beforeDisabled = document.getElementById('btnDivInferCommit').disabled;
      if (!beforeDisabled) document.getElementById('btnDivInferCommit').click();
      window.fetch = origFetch;
      return { beforeDisabled, rowsTxt, modalHiddenAfter: document.getElementById('dividendInferModal').classList.contains('hidden') };
    })()`);
    assert.strictEqual(inferRes.beforeDisabled, false, 'Inferred dividend commit button must enable for eligible historical dividend');
    assert(inferRes.rowsTxt.includes('2330') && inferRes.rowsTxt.includes('5,000'), 'Expected inferred 2026 dividend for 2330 (1000 * 5 = 5,000)');
    assert.strictEqual(inferRes.modalHiddenAfter, true, 'Dividend infer modal must close after committing');

    // e2) 本次修正驗證：1a 推算配息編輯帶入匯費/補充保費 + 1b 成交價格 > 0 攔截 + 1c XIRR 氣泡 + 1d ETF 穿透與權重編輯
    const uiFixesRes = await cdp.evalJS(`(async function(){
      // 1b: 新增交易 price = 0 必須被擋且不寫入明細；配股/現金償還隱藏價格欄
      document.querySelector('.main-tab[data-tab="ledger"]').click();
      document.getElementById('txType').value = '買進';
      document.getElementById('txType').dispatchEvent(new Event('change'));
      document.getElementById('txCode').value = '9998';
      document.getElementById('txName').value = '測試零價';
      document.getElementById('txPrice').value = '0';
      document.getElementById('txShares').value = '1000';
      const portBefore = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
      const txLenBefore = portBefore.data.transactions.length;
      const stockLenBefore = portBefore.data.stocks.length;
      document.getElementById('formAddTx').dispatchEvent(new Event('submit', { cancelable: true }));
      const portAfterZero = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
      const blockedZeroPrice = portAfterZero.data.transactions.length === txLenBefore && portAfterZero.data.stocks.length === stockLenBefore;

      document.getElementById('txType').value = '配股';
      document.getElementById('txType').dispatchEvent(new Event('change'));
      const priceHiddenForBonus = document.getElementById('wrapTxPrice').classList.contains('hidden') && !document.getElementById('txPrice').required;
      document.getElementById('txType').value = '現金償還';
      document.getElementById('txType').dispatchEvent(new Event('change'));
      const priceHiddenForRepay = document.getElementById('wrapTxPrice').classList.contains('hidden') && !document.getElementById('txPrice').required;
      document.getElementById('txType').value = '買進';
      document.getElementById('txType').dispatchEvent(new Event('change'));

      // 1a: 開啟 2330 抽屜，編輯剛才推算補錄的配息（應帶入 wireFee=10）
      document.querySelector('.main-tab[data-tab="stocks"]').click();
      const row2330 = document.querySelector('.stock-row[data-code="2330"]');
      row2330.click();
      await new Promise((r) => setTimeout(r, 80));
      const divEditBtn = Array.from(document.querySelectorAll('#drawerTxBody tr')).find((tr) => tr.innerText.includes('配息'))?.querySelector('[data-edit-tx]');
      let divEditInfo = null;
      if (divEditBtn) {
        divEditBtn.click();
        const editedId = document.getElementById('editTxId').value;
        const feeVal = document.getElementById('editTxFee').value;
        const taxVal = document.getElementById('editTxTax').value;
        const divVal = document.getElementById('editTxDividend').value;
        const feeLbl = document.getElementById('lblEditTxFee').textContent;
        const taxLbl = document.getElementById('lblEditTxTax').textContent;
        document.getElementById('editTxFee').value = '15';
        document.getElementById('editTxTax').value = '100';
        document.getElementById('editTxFee').dispatchEvent(new Event('input'));
        const syncedNet = document.getElementById('editTxNet').value;
        document.getElementById('btnSaveEditTx').click();
        const pAfter = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
        const savedDiv = pAfter.data.transactions.find((t) => t.id === editedId);
        divEditInfo = {
          editedId, feeVal, taxVal, divVal, feeLbl, taxLbl, syncedNet,
          savedWireFee: savedDiv?.wireFee,
          savedIncomeTax: savedDiv?.incomeTax,
          savedNet: savedDiv?.netCashflow,
        };
      }
      // 1b: 抽屜編輯買進價=0 必須擋下
      const buyEditBtn = Array.from(document.querySelectorAll('#drawerTxBody tr')).find((tr) => tr.innerText.includes('買進'))?.querySelector('[data-edit-tx]');
      let drawerZeroBlocked = false;
      if (buyEditBtn) {
        buyEditBtn.click();
        const origP = document.getElementById('editTxPrice').value;
        document.getElementById('editTxPrice').value = '0';
        document.getElementById('btnSaveEditTx').click();
        drawerZeroBlocked = !document.getElementById('drawerEditTxWrap').classList.contains('hidden');
        document.getElementById('editTxPrice').value = origP;
        document.getElementById('btnCancelEditTx').click();
      }
      document.getElementById('btnCloseDrawer').click();

      // 1c: 總覽 KPI XIRR 說明按鈕與懸浮氣泡
      document.querySelector('.main-tab[data-tab="dashboard"]').click();
      const xirrBtn = document.querySelector('#kpiGrid [data-help-tip="xirr-portfolio"]');
      xirrBtn?.click();
      const pop = document.getElementById('floatingHelpPopover');
      const xirrPopOk = Boolean(pop && !pop.classList.contains('hidden') && pop.innerText.includes('延伸內部報酬率'));
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

      // 1d: 切換穿透 ETF 視角 + 開啟 ETF 權重彈窗貼上解析並儲存
      document.querySelector('.alloc-mode-btn[data-alloc="lookthrough"]').click();
      const etfBtnVisible = !document.getElementById('btnOpenEtfWeights').classList.contains('hidden');
      document.getElementById('btnOpenEtfWeights').click();
      document.getElementById('etfWeightsCodeInput').value = '00878';
      document.getElementById('btnEtfWeightsLoadCode').click();
      const djHref00878 = document.getElementById('linkEtfMoneyDj')?.href || '';
      const wgHref00878 = document.getElementById('linkEtfWantGoo')?.href || '';
      document.getElementById('etfWeightsCodeInput').value = '00999A';
      document.getElementById('btnEtfWeightsLoadCode').click();
      const wgHref00999a = document.getElementById('linkEtfWantGoo')?.href || '';
      const hasTwseLink = Boolean(document.getElementById('linkEtfTwse'));
      const hasRestoreBtn = Boolean(document.getElementById('btnEtfWeightsRestore'));
      const hasClipBtn = Boolean(document.getElementById('btnEtfWeightsPasteClip'));
      document.getElementById('etfWeightsCodeInput').value = '0050';
      document.getElementById('btnEtfWeightsLoadCode').click();
      const djHref0050 = document.getElementById('linkEtfMoneyDj')?.href || '';
      const wgHref0050 = document.getElementById('linkEtfWantGoo')?.href || '';
      const emptyRowsTxt = document.getElementById('etfWeightsTableBody')?.innerText || '';
      document.getElementById('etfWeightsPasteInput').value = '台積電 2330\\t1085\\t+15\\t+1.40%\\t12,345,000\\t+100,000\\t281,340.50\\t18.24%';
      document.getElementById('btnEtfWeightsParse').click();
      const wgRowCode = document.querySelector('[data-etf-row-code="0"]')?.value || '';
      const wgRowName = document.querySelector('[data-etf-row-name="0"]')?.value || '';
      const wgRowWeight = document.querySelector('[data-etf-row-weight="0"]')?.value || '';
      document.getElementById('etfWeightsPasteInput').value = '台積電\\n2330\\n2175\\t35\\t1.64%\\t687,754,156\\t+139,843\\t564,028.94\\t59.71%';
      document.getElementById('btnEtfWeightsParse').click();
      const wg3RowCode = document.querySelector('[data-etf-row-code="0"]')?.value || '';
      const wg3RowName = document.querySelector('[data-etf-row-name="0"]')?.value || '';
      const wg3RowWeight = document.querySelector('[data-etf-row-weight="0"]')?.value || '';
      const wg3Msg = document.getElementById('etfWeightsParseMsg')?.innerText || '';
      const manyLines = Array.from({ length: 15 }, (_, i) => String(1100 + i) + ' 測股' + i + ' 2.0%').join('\\n');
      document.getElementById('etfWeightsPasteInput').value = manyLines;
      document.getElementById('btnEtfWeightsParse').click();
      const scrollEl = document.getElementById('etfWeightsScrollBody');
      const scrollStyle = scrollEl ? getComputedStyle(scrollEl) : null;
      const scrollOverflowY = scrollStyle?.overflowY || '';
      const scrollFitsViewport = Boolean(scrollEl && scrollEl.clientHeight <= window.innerHeight);
      const canScroll = Boolean(scrollEl && scrollEl.scrollHeight > scrollEl.clientHeight);
      let didScroll = !canScroll;
      if (canScroll && scrollEl) {
        scrollEl.scrollTop = 120;
        didScroll = scrollEl.scrollTop > 0;
        scrollEl.scrollTop = 0;
      }
      document.getElementById('etfWeightsPasteInput').value = '2330 台積電 58.5%\\n2454 聯發科 5.0%';
      document.getElementById('btnEtfWeightsParse').click();
      const parseOk = document.getElementById('etfWeightsParseMsg').innerText.includes('2 檔');
      document.getElementById('btnSaveEtfWeights').click();
      const pEtf = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
      const saved0050 = pEtf.data?.etfHoldings?.['0050']?.holdings || [];
      return {
        blockedZeroPrice,
        priceHiddenForBonus,
        priceHiddenForRepay,
        divEditInfo,
        drawerZeroBlocked,
        xirrPopOk,
        etfBtnVisible,
        djHref00878,
        djHref0050,
        wgHref00878,
        wgHref00999a,
        wgHref0050,
        wgRowCode,
        wgRowName,
        wgRowWeight,
        wg3RowCode,
        wg3RowName,
        wg3RowWeight,
        wg3Msg,
        hasTwseLink,
        hasRestoreBtn,
        emptyRowsTxt,
        scrollOverflowY,
        scrollFitsViewport,
        didScroll,
        hasClipBtn,
        parseOk,
        saved0050Len: saved0050.length,
        saved0050FirstW: saved0050[0]?.weight,
      };
    })()`);
    assert.strictEqual(uiFixesRes.blockedZeroPrice, true, 'Add tx with price=0 must be blocked without mutating state');
    assert.strictEqual(uiFixesRes.priceHiddenForBonus, true, 'Bonus share tx must hide price input and drop required');
    assert.strictEqual(uiFixesRes.priceHiddenForRepay, true, 'Cash repay tx must hide price input and drop required');
    assert(uiFixesRes.divEditInfo && uiFixesRes.divEditInfo.feeVal === '10', `Expected inferred dividend wireFee=10 loaded in edit form, got ${JSON.stringify(uiFixesRes.divEditInfo)}`);
    assert.strictEqual(uiFixesRes.divEditInfo.feeLbl, '匯款手續費');
    assert.strictEqual(uiFixesRes.divEditInfo.taxLbl, '補充保費 / 所得稅');
    assert.strictEqual(uiFixesRes.divEditInfo.savedWireFee, 15);
    assert.strictEqual(uiFixesRes.divEditInfo.savedIncomeTax, 100);
    assert.strictEqual(uiFixesRes.divEditInfo.savedNet, Number(uiFixesRes.divEditInfo.syncedNet));
    assert.strictEqual(uiFixesRes.drawerZeroBlocked, true, 'Drawer edit buy tx with price=0 must be blocked');
    assert.strictEqual(uiFixesRes.xirrPopOk, true, 'XIRR help popover must open with explanation text');
    assert.strictEqual(uiFixesRes.etfBtnVisible, true, 'ETF weights button must be visible in lookthrough mode');
    assert(uiFixesRes.djHref00878.includes('etfid=00878.TW'), `Expected MoneyDJ link for 00878, got ${uiFixesRes.djHref00878}`);
    assert(uiFixesRes.djHref0050.includes('etfid=0050.TW'), `Expected MoneyDJ link for 0050, got ${uiFixesRes.djHref0050}`);
    assert.strictEqual(uiFixesRes.wgHref00878, 'https://www.wantgoo.com/stock/etf/00878/constituent', `Expected WantGoo link for 00878, got ${uiFixesRes.wgHref00878}`);
    assert.strictEqual(uiFixesRes.wgHref00999a, 'https://www.wantgoo.com/stock/etf/00999a/constituent', `Expected lowercase WantGoo link for 00999A, got ${uiFixesRes.wgHref00999a}`);
    assert.strictEqual(uiFixesRes.wgHref0050, 'https://www.wantgoo.com/stock/etf/0050/constituent', `Expected WantGoo link for 0050, got ${uiFixesRes.wgHref0050}`);
    assert.strictEqual(uiFixesRes.wgRowCode, '2330', `Expected WantGoo parsed code 2330, got ${uiFixesRes.wgRowCode}`);
    assert.strictEqual(uiFixesRes.wgRowName, '台積電', `Expected WantGoo parsed name 台積電, got ${uiFixesRes.wgRowName}`);
    assert.strictEqual(Number(uiFixesRes.wgRowWeight), 18.24, `Expected WantGoo parsed weight 18.24, got ${uiFixesRes.wgRowWeight}`);
    assert.strictEqual(uiFixesRes.wg3RowCode, '2330', `Expected WantGoo 3-line parsed code 2330, got ${uiFixesRes.wg3RowCode}`);
    assert.strictEqual(uiFixesRes.wg3RowName, '台積電', `Expected WantGoo 3-line parsed name 台積電, got ${uiFixesRes.wg3RowName}`);
    assert.strictEqual(Number(uiFixesRes.wg3RowWeight), 59.71, `Expected WantGoo 3-line parsed weight 59.71, got ${uiFixesRes.wg3RowWeight}`);
    assert(!uiFixesRes.wg3Msg.includes('略過'), `Expected 0 skipped lines for 3-line WantGoo paste, got: ${uiFixesRes.wg3Msg}`);
    assert.strictEqual(uiFixesRes.hasTwseLink, false, 'ETFortune link must be removed from ETF weights modal');
    assert.strictEqual(uiFixesRes.hasRestoreBtn, false, 'Restore builtin button must be removed from ETF weights modal');
    assert(uiFixesRes.emptyRowsTxt.includes('尚無成分股明細'), 'Unconfigured ETF must start empty without builtin weights');
    assert.strictEqual(uiFixesRes.scrollOverflowY, 'auto', `ETF modal body overflowY must be auto, got ${uiFixesRes.scrollOverflowY}`);
    assert.strictEqual(uiFixesRes.scrollFitsViewport, true, 'ETF modal body height must fit within viewport');
    assert.strictEqual(uiFixesRes.didScroll, true, 'ETF modal body must scroll when content overflows');
    assert.strictEqual(uiFixesRes.hasClipBtn, true, 'Clipboard paste-and-parse button must exist');
    assert.strictEqual(uiFixesRes.parseOk, true, 'ETF paste parser must recognize pasted rows');
    assert.strictEqual(uiFixesRes.saved0050Len, 2, 'Custom 0050 holdings must persist in Vault');
    assert.strictEqual(uiFixesRes.saved0050FirstW, 58.5);

    // e3) 當沖頁：時間範圍篩選（整頁連動）＋月／年當沖損益趨勢圖切換
    const dtTrendRes = await cdp.evalJS(`(async function(){
      document.querySelector('.main-tab[data-tab="daytrade"]').click();
      document.getElementById('dtDate').value = '2025-05-10';
      document.getElementById('dtCodeOrName').value = '2330';
      document.getElementById('dtNetPnl').value = '2000';
      document.getElementById('formAddDayTrade').dispatchEvent(new Event('submit', { cancelable: true }));

      await new Promise((r) => setTimeout(r, 80));
      document.getElementById('dtDate').value = '2026-03-12';
      document.getElementById('dtCodeOrName').value = '2317';
      document.getElementById('dtNetPnl').value = '-500';
      document.getElementById('formAddDayTrade').dispatchEvent(new Event('submit', { cancelable: true }));

      const hasTrendCanvas = Boolean(document.getElementById('chartDayTradeTrend'));
      const totalBefore = document.getElementById('dtTableBody').querySelectorAll('tr').length;

      // 自訂範圍篩選只留 2026
      document.getElementById('dtFilterFrom').value = '2026-01-01';
      document.getElementById('dtFilterTo').value = '2026-12-31';
      document.getElementById('dtFilterFrom').dispatchEvent(new Event('change'));
      const kpiText2026 = document.getElementById('dtKpiGrid').innerText;
      const badge2026 = document.getElementById('dtFilterSummaryBadge').innerText;
      const sub2026 = document.getElementById('dtTableSubtotal').innerText;

      // 切到按年度 / 按月份趨勢按鈕
      document.querySelector('.dt-trend-period-btn[data-dt-period="year"]').click();
      const yearActive = document.querySelector('.dt-trend-period-btn[data-dt-period="year"]').classList.contains('font-semibold');
      document.querySelector('.dt-trend-period-btn[data-dt-period="month"]').click();

      // 按「全部」還原
      document.querySelector('.dt-range-btn[data-dt-range="ALL"]').click();
      const totalAfterReset = document.getElementById('dtTableBody').querySelectorAll('tr').length;
      const badgeReset = document.getElementById('dtFilterSummaryBadge').innerText;

      return { hasTrendCanvas, totalBefore, kpiText2026, badge2026, sub2026, yearActive, totalAfterReset, badgeReset };
    })()`);
    assert.strictEqual(dtTrendRes.hasTrendCanvas, true, 'Day-trade trend chart canvas must exist');
    assert(dtTrendRes.totalBefore >= 2, `Expected >=2 day-trade rows before filter, got ${dtTrendRes.totalBefore}`);
    assert(dtTrendRes.badge2026.includes('2026-01-01 ~ 2026-12-31'), `Unexpected badge text: ${dtTrendRes.badge2026}`);
    assert(dtTrendRes.sub2026.includes('顯示') && dtTrendRes.sub2026.includes('淨損益'), `Unexpected subtotal text: ${dtTrendRes.sub2026}`);
    assert(dtTrendRes.kpiText2026.includes('總當沖筆數'), 'KPI grid must render');
    assert.strictEqual(dtTrendRes.yearActive, true, 'Year trend period button must activate');
    assert.strictEqual(dtTrendRes.totalAfterReset, dtTrendRes.totalBefore, 'Resetting to ALL must restore all day-trade rows');
    assert(dtTrendRes.badgeReset.includes('全部期間'), `Expected reset badge, got ${dtTrendRes.badgeReset}`);

    // f) 一鍵清除歷史交易紀錄（庫存）
    const clearRes = await cdp.evalJS(`(function(){
      document.querySelector('.main-tab[data-tab="stocks"]').click();
      document.getElementById('btnOpenClearHistoryFromStocks').click();
      const modalVisible = !document.getElementById('clearHistoryModal').classList.contains('hidden');
      document.getElementById('chkClearDayTrades').checked = true;
      document.getElementById('chkClearLoansFlows').checked = true;
      document.getElementById('btnConfirmClearHistory').click();
      const modalHidden = document.getElementById('clearHistoryModal').classList.contains('hidden');
      const rawPort = JSON.parse(window.TWStockVault.getItem('tw_stock_portfolio_v1') || '{}');
      return {
        modalVisible,
        modalHidden,
        stocks: rawPort.data?.stocks?.length ?? -1,
        txs: rawPort.data?.transactions?.length ?? -1,
        snaps: rawPort.data?.navSnapshots?.length ?? -1,
        loans: rawPort.data?.loanConfig?.loans?.length ?? -1,
        dts: rawPort.data?.dayTrades?.length ?? -1,
      };
    })()`);
    assert.strictEqual(clearRes.modalVisible, true);
    assert.strictEqual(clearRes.modalHidden, true);
    assert.strictEqual(clearRes.stocks, 0);
    assert.strictEqual(clearRes.txs, 0);
    assert.strictEqual(clearRes.snaps, 0);
    assert.strictEqual(clearRes.loans, 0);
    assert.strictEqual(clearRes.dts, 0);

    const v = getViolations(cdp.events);
    assert.strictEqual(v.runtimeErrors.length, 0, `Public stock.html runtime errors: ${JSON.stringify(v.runtimeErrors)}`);
    assert.strictEqual(v.cspErrors.length, 0, `Public stock.html CSP errors: ${JSON.stringify(v.cspErrors)}`);
    console.log('PART 1A PASSED: stock.html public pure mode (Vault migration/gzip/recovery/backup/export + import/BOM + credit/dict/multi-loan/div-infer/clear-all, 0 plugin links, 0 errors/CSP)');
  } finally {
    s1.cleanup();
  }

  // 1B. analysis.html?code=2330 — 公開純淨模式（無外掛）
  const s2 = await launchChrome('about:blank');
  try {
    const { cdp } = s2;
    await cdp.send('Network.setBlockedURLs', { urls: ['*plugins/local.bundle.js*'] });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: mockLightweightChartsSource + mockStockFetchSource });
    await cdp.send('Page.navigate', { url: `${analysisUrl}?code=2330` });
    await unlockOrCreateVault(cdp);
    for (let i = 0; i < 80; i++) {
      try {
        if (await cdp.evalJS(`document.readyState === 'complete' && Boolean(document.getElementById('btnRunTechLocalDiag'))`)) break;
      } catch (_) {}
      await sleep(150);
    }

    assert.strictEqual(await cdp.evalJS(`document.querySelectorAll('#twFloatingDock .dock-item').length`), 4, 'Public analysis.html Dock must have 4 items');
    assert.strictEqual(await cdp.evalJS(`(window.TWStock?.Plugins?.getRegistered().analysisTabs || []).length`), 0, 'Public analysis.html must have 0 plugin tabs');

    // K 線預設 3M 區間與 5Y/10Y/ALL 選項＋分批補抓與還原切換
    const rangeCheck = await cdp.evalJS(`({
      btns: Array.from(document.querySelectorAll('.range-btn')).map((b) => b.dataset.range),
      active3M: document.querySelector('.range-btn[data-range="3M"]')?.classList.contains('bg-sky-600') || false,
      active1M: document.querySelector('.range-btn[data-range="1M"]')?.classList.contains('bg-sky-600') || false,
      active6M: document.querySelector('.range-btn[data-range="6M"]')?.classList.contains('bg-sky-600') || false,
      hasPriceModeRaw: Boolean(document.querySelector('.price-mode-btn[data-price-mode="raw"]')),
      hasPriceModeAdj: Boolean(document.querySelector('.price-mode-btn[data-price-mode="adj"]')),
    })`);
    assert(rangeCheck.btns.includes('1M') && rangeCheck.btns.includes('3M') && rangeCheck.btns.includes('6M') && rangeCheck.btns.includes('1Y') && rangeCheck.btns.includes('3Y') && rangeCheck.btns.includes('5Y') && rangeCheck.btns.includes('10Y') && rangeCheck.btns.includes('ALL'), `Unexpected range buttons: ${JSON.stringify(rangeCheck.btns)}`);
    assert.strictEqual(rangeCheck.active3M, true, 'Stock K-line must default to 3M range');
    assert.strictEqual(rangeCheck.active1M, false, 'Stock K-line must not default to 1M anymore');
    assert.strictEqual(rangeCheck.active6M, false, 'Stock K-line must not default to 6M anymore');
    assert.strictEqual(rangeCheck.hasPriceModeRaw, true, 'Raw price mode button must exist');
    assert.strictEqual(rangeCheck.hasPriceModeAdj, true, 'Adjusted price mode button must exist');

    // 點擊「全部」觸發分批往回補抓至 2015 年
    await cdp.evalJS(`document.querySelector('.range-btn[data-range="ALL"]').click()`);
    for (let i = 0; i < 40; i++) {
      const done = await cdp.evalJS(`(document.getElementById('headerStockSub')?.textContent || '').includes('2015-01-05') && document.getElementById('stockHistorySyncBar')?.classList.contains('hidden')`);
      if (done) break;
      await sleep(100);
    }
    const allSpanText = await cdp.evalJS(`document.getElementById('headerStockSub')?.textContent || ''`);
    assert(allSpanText.includes('2015-01-05'), `ALL backfill must reach 2015-01-05, got: ${allSpanText}`);

    // 點擊「還原」驗證前還原徽章與標籤，再切回「未還原」
    await cdp.evalJS(`document.querySelector('.price-mode-btn[data-price-mode="adj"]').click()`);
    for (let i = 0; i < 40; i++) {
      const adjReady = await cdp.evalJS(`Boolean(document.getElementById('priceModeAdjBadge'))`);
      if (adjReady) break;
      await sleep(100);
    }
    const adjCheck = await cdp.evalJS(`({
      hasBadge: Boolean(document.getElementById('priceModeAdjBadge')),
      header: document.getElementById('headerStockSub')?.textContent || '',
    })`);
    assert.strictEqual(adjCheck.hasBadge, true, 'Adjusted mode badge must appear');
    assert(adjCheck.header.includes('還原權息'), `Header must mention 還原權息 in adj mode, got: ${adjCheck.header}`);
    await cdp.evalJS(`(() => { document.querySelector('.price-mode-btn[data-price-mode="raw"]').click(); document.querySelector('.range-btn[data-range="3M"]').click(); })()`);
    const rawRestored = await cdp.evalJS(`!document.getElementById('priceModeAdjBadge')`);
    assert.strictEqual(rawRestored, true, 'Switching back to raw must remove adj badge');

    // Auto local quick diagnosis on initial load (before any manual button click)
    for (let i = 0; i < 40; i++) {
      const ready = await cdp.evalJS(`(function(){
        const tech = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_tech_ai_v1') || '{}')['2330'];
        const note = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330'];
        return Boolean(tech?.byProvider?.local && note?.finAiByProvider?.local && note?.outlookByProvider?.local);
      })()`);
      if (ready) break;
      await sleep(100);
    }
    const autoLoadDiag = await cdp.evalJS(`(function(){
      const tech = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_tech_ai_v1') || '{}')['2330'] || {};
      const note = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330'] || {};
      const techMeta = document.getElementById('techAiMeta')?.innerText || '';
      document.querySelector('[data-panel-tab="analysis"]').click();
      const noteThesisDom = document.getElementById('noteThesis')?.value || '';
      document.querySelector('[data-panel-tab="tech"]').click();
      return {
        hasTechLocal: Boolean(tech.byProvider?.local),
        hasFinLocal: Boolean(note.finAiByProvider?.local),
        hasOutlookLocal: Boolean(note.outlookByProvider?.local),
        dirtyCount: window.TWStockVault.getBackupStatus().dirtyCount,
        techMeta,
        noteThesisVault: note.thesis || '',
        noteThesisDom,
      };
    })()`);
    assert.strictEqual(autoLoadDiag.hasTechLocal, true, 'Initial stock load must auto-run tech local diagnosis');
    assert.strictEqual(autoLoadDiag.hasFinLocal, true, 'Initial non-ETF stock load must auto-run financials local diagnosis');
    assert.strictEqual(autoLoadDiag.hasOutlookLocal, true, 'Initial stock load must auto-run outlook local diagnosis');
    assert.strictEqual(autoLoadDiag.dirtyCount, 0, 'Auto local diagnosis must be silent (dirtyCount === 0)');
    assert(autoLoadDiag.techMeta.includes('本機技術快診'), `Initial render must show auto local tech diag, got: ${autoLoadDiag.techMeta}`);
    assert(autoLoadDiag.noteThesisVault.includes('本機資料彙整'), `Fresh stock must auto-populate outlook note in Vault, got: ${autoLoadDiag.noteThesisVault}`);
    assert(autoLoadDiag.noteThesisDom.includes('本機資料彙整'), `Opening analysis tab must render auto-populated outlook note, got: ${autoLoadDiag.noteThesisDom}`);

    // Manual force reload must preserve cloud activeProvider, protect manual outlook notes, and NOT bump dirtyCount
    const forceDiagCheck = await cdp.evalJS(`(async function(){
      const origTechRaw = window.TWStockVault.getItem('tw_stock_analysis_tech_ai_v1');
      const origNotesRaw = window.TWStockVault.getItem('tw_stock_analysis_notes_v1');
      const techAll = origTechRaw ? JSON.parse(origTechRaw) : {};
      const notesAll = origNotesRaw ? JSON.parse(origNotesRaw) : {};
      techAll['2330'] = {
        activeProvider: 'gemini',
        byProvider: {
          ...(techAll['2330']?.byProvider || {}),
          gemini: { provider: 'gemini', model: 'gemini:mock', summary: '雲端技術快取', updatedAt: '2026-12-20 09:00' },
        },
      };
      notesAll['2330'] = {
        ...(notesAll['2330'] || {}),
        finAi: { provider: 'gemini', model: 'gemini:mock', summary: '雲端財報快取', updatedAt: '2026-12-20 09:00' },
        finAiActiveProvider: 'gemini',
        finAiByProvider: {
          ...(notesAll['2330']?.finAiByProvider || {}),
          gemini: { provider: 'gemini', model: 'gemini:mock', summary: '雲端財報快取', updatedAt: '2026-12-20 09:00' },
        },
        thesis: '我的手寫長期研究筆記',
        outlookActiveProvider: 'gemini',
        outlookByProvider: {
          ...(notesAll['2330']?.outlookByProvider || {}),
          gemini: { provider: 'gemini', model: 'gemini:mock', thesis: '雲端展望快取', updatedAt: '2026-12-20 09:00' },
        },
      };
      window.TWStockVault.setItem('tw_stock_analysis_tech_ai_v1', JSON.stringify(techAll));
      window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify(notesAll));
      const dirtyBefore = window.TWStockVault.getBackupStatus().dirtyCount;

      document.getElementById('btnForceReloadData').click();
      await new Promise((r) => setTimeout(r, 400));

      const afterTech = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_tech_ai_v1') || '{}')['2330'] || {};
      const afterNote = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330'] || {};
      const dirtyAfter = window.TWStockVault.getBackupStatus().dirtyCount;

      // Restore clean pre-seed state for downstream assertions in PART 1B
      if (origTechRaw === null) window.TWStockVault.removeItem('tw_stock_analysis_tech_ai_v1');
      else window.TWStockVault.setItem('tw_stock_analysis_tech_ai_v1', origTechRaw);
      if (origNotesRaw === null) window.TWStockVault.removeItem('tw_stock_analysis_notes_v1');
      else window.TWStockVault.setItem('tw_stock_analysis_notes_v1', origNotesRaw);

      return {
        techActive: afterTech.activeProvider,
        hasTechLocal: Boolean(afterTech.byProvider?.local),
        finActive: afterNote.finAiActiveProvider,
        finModel: afterNote.finAi?.model || '',
        hasFinLocal: Boolean(afterNote.finAiByProvider?.local),
        outlookActive: afterNote.outlookActiveProvider,
        thesis: afterNote.thesis,
        hasOutlookLocal: Boolean(afterNote.outlookByProvider?.local),
        dirtyDelta: dirtyAfter - dirtyBefore,
      };
    })()`);
    assert.strictEqual(forceDiagCheck.techActive, 'gemini', 'Auto local diag must preserve tech activeProvider=gemini');
    assert.strictEqual(forceDiagCheck.hasTechLocal, true, 'Force reload must populate tech byProvider.local');
    assert.strictEqual(forceDiagCheck.finActive, 'gemini', 'Auto local diag must preserve finAiActiveProvider=gemini');
    assert.strictEqual(forceDiagCheck.finModel, 'gemini:mock', 'Auto local diag must not overwrite active finAi pointer');
    assert.strictEqual(forceDiagCheck.hasFinLocal, true, 'Force reload must populate finAiByProvider.local');
    assert.strictEqual(forceDiagCheck.outlookActive, 'gemini', 'Auto local diag must preserve outlookActiveProvider=gemini');
    assert.strictEqual(forceDiagCheck.thesis, '我的手寫長期研究筆記', 'Auto local diag must NOT overwrite manual outlook notes');
    assert.strictEqual(forceDiagCheck.hasOutlookLocal, true, 'Force reload must populate outlookByProvider.local');
    assert.strictEqual(forceDiagCheck.dirtyDelta, 0, 'Auto local diag on force reload must NOT increment dirtyCount');

    // Local diagnostics (tech / fin / outlook)
    await cdp.evalJS(`(document.getElementById('btnRunTechLocalDiag').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('techAiMeta').innerText.includes('本機技術快診')`), 'Local tech diag should render');

    // 個股副圖 MACD / KD / RSI 切換與 KD 20/80 說明提示
    await cdp.evalJS(`(document.querySelector('[data-sub="macd"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('subChartHint').innerText.includes('MACD')`), 'MACD hint should update');
    await cdp.evalJS(`(document.querySelector('[data-sub="kd"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('subChartHint').innerText.includes('80') && document.getElementById('subChartHint').innerText.includes('20')`), 'KD hint must mention 20/80 zones');
    await cdp.evalJS(`(document.querySelector('[data-sub="rsi"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('subChartHint').innerText.includes('RSI')`), 'RSI hint should update');
    await cdp.evalJS(`(document.querySelector('[data-sub="vol"]').click(), true)`);

    // 財報頁籤：初始與本機診斷 / 網頁對話下 #finQaSection 必須隱藏；ChatGPT DIL 長文需渲染表格；切換至直連 API 快取後才顯示
    await cdp.evalJS(`(document.querySelector('[data-panel-tab="financials"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), true, 'finQaSection must be hidden initially');
    await cdp.evalJS(`(document.getElementById('btnLocalFinDiag').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), true, 'finQaSection must remain hidden for local diag');

    await cdp.evalJS(`(function(){
      document.getElementById('btnFinGeminiWeb').click();
      document.getElementById('btnWebSrcChatgpt').click();
      const dilText = [
        '0. 核心財務與投資結論摘要表',
        '項目',
        '數值',
        '股票代號',
        '2330',
        '參考現價',
        '1,050 元',
        '展開圖表',
        '24%30%36%42%48%24Q425Q125Q225Q325Q426Q126Q226Q3',
        '\\\\[',
        '',
        'PE=\\\\frac{3845}{172.30}=22.32倍',
        '',
        '\\\\]',
        '25/12\\t56.2 億',
        '26/01\\t58.1 億',
        'Newtalk新聞',
        '+1',
      ].join('\\n');
      const inp = document.getElementById('geminiWebReplyInput');
      inp.value = dilText;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      const shareInp = document.getElementById('geminiWebShareUrlInput');
      shareInp.value = 'https://chatgpt.com/s/t_mock_share_demo';
      shareInp.dispatchEvent(new Event('input', { bubbles: true }));
      const countText = document.getElementById('geminiWebReplyCharCount').innerText;
      window.__e2eCharCount = countText;
      document.getElementById('btnGeminiWebApplyReply').click();
      return true;
    })()`);
    assert(await cdp.evalJS(`window.__e2eCharCount.includes('已貼上')`), 'Web AI modal must show pasted char count');
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), true, 'finQaSection must remain hidden for ChatGPT web report');
    assert(await cdp.evalJS(`document.querySelectorAll('#finAiOutputBox table').length >= 2`), 'ChatGPT DIL report must render HTML tables');
    assert(await cdp.evalJS(`!document.getElementById('finAiOutputBox').innerText.includes('展開圖表')`), 'DIL noise line must be hidden');
    assert(await cdp.evalJS(`!document.getElementById('finAiOutputBox').innerText.includes('24%30%36%')`), 'Concatenated SVG axis ticks must be filtered');
    assert(await cdp.evalJS(`!document.getElementById('finAiOutputBox').innerText.includes('\\\\frac') && !document.getElementById('finAiOutputBox').innerText.includes('\\\\[')`), 'Raw LaTeX must be formatted cleanly');
    assert(await cdp.evalJS(`document.querySelectorAll('#finAiOutputBox .ai-report-formula').length === 1 && document.getElementById('finAiOutputBox').innerText.includes('PE = 3845 ÷ 172.30 = 22.32倍')`), 'Formatted formula block must render');
    const shareCheck1 = await cdp.evalJS(`({
      count: document.querySelectorAll('#finCacheBar .ai-share-link-btn').length,
      href: document.querySelector('#finCacheBar .ai-share-link-btn')?.getAttribute('href') || '',
      rel: document.querySelector('#finCacheBar .ai-share-link-btn')?.getAttribute('rel') || '',
    })`);
    assert.strictEqual(shareCheck1.count, 1, 'Share link button must be visible inside #finCacheBar for ChatGPT web report with shareUrl');
    assert.strictEqual(shareCheck1.href, 'https://chatgpt.com/s/t_mock_share_demo');
    assert.strictEqual(shareCheck1.rel, 'noopener noreferrer');

    // 寫入一筆 gemini API 財報快取並切換 -> #finQaSection 必須顯示；再切回 chatgpt_web -> 重新隱藏
    await cdp.evalJS(`(function(){
      const raw = window.TWStockVault.getItem('tw_stock_analysis_notes_v1');
      const notes = raw ? JSON.parse(raw) : {};
      const cur = notes['2330'] || {};
      const byProv = { ...(cur.finAiByProvider || {}) };
      byProv.gemini = { provider: 'gemini', model: 'gemini:test', summary: '### 0. API 測試報告\\nOK', updatedAt: '2026-12-23 12:00' };
      notes['2330'] = { ...cur, finAi: byProv.gemini, finAiByProvider: byProv, finAiActiveProvider: 'gemini' };
      window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify(notes));
      document.querySelector('[data-panel-tab="analysis"]').click();
      document.querySelector('[data-panel-tab="financials"]').click();
      return true;
    })()`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), false, 'finQaSection must be visible for direct API report');
    assert.strictEqual(await cdp.evalJS(`document.querySelectorAll('#finCacheBar .ai-share-link-btn').length`), 0, 'Share link button must hide for API report without shareUrl');
    await cdp.evalJS(`(document.querySelector('#finCacheBar [data-cache-prov="chatgpt_web"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), true, 'finQaSection must hide again when switching back to chatgpt_web');
    assert.strictEqual(await cdp.evalJS(`document.querySelectorAll('#finCacheBar .ai-share-link-btn').length`), 1, 'Share link button must reappear in #finCacheBar when switching back to chatgpt_web');

    // 財報多輪深度追問持久化 E2E：失敗回滾 -> 成功寫入 Vault -> 切換供應商保留 -> 重整頁面續聊 -> 清除歸零
    await cdp.evalJS(`(function(){
      window.__origAiCfgRaw = window.TWStockVault.getItem('tw_stock_ai_config_v1');
      window.TWStockVault.setItem('tw_stock_ai_config_v1', JSON.stringify({
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        apiKey: 'mock-e2e-gemini-placeholder',
        apiKeys: { gemini: 'mock-e2e-gemini-placeholder', claude: '', openai: '' },
        geminiSearchGrounding: false,
      }));
      const raw = window.TWStockVault.getItem('tw_stock_analysis_notes_v1');
      const notes = raw ? JSON.parse(raw) : {};
      const cur = notes['2330'] || {};
      const byProv = { ...(cur.finAiByProvider || {}) };
      byProv.gemini = { ...byProv.gemini, pdfName: 'demo_q3.pdf', qaHistory: [] };
      notes['2330'] = { ...cur, finAiByProvider: byProv };
      window.TWStockVault.setItem('tw_stock_analysis_notes_v1', JSON.stringify(notes));
      document.querySelector('#finCacheBar [data-cache-prov="gemini"]').click();

      window.__qaOrigFetch = window.fetch;
      window.__qaCallCount = 0;
      window.fetch = async (url, opts) => {
        const u = String(url || '');
        if (u.includes('generativelanguage.googleapis.com')) {
          window.__qaCallCount += 1;
          if (window.__qaCallCount === 1) {
            return new Response(JSON.stringify({ error: { message: '模擬請求錯誤 400' } }), {
              status: 400,
              headers: { 'Content-Type': 'application/json' },
            });
          }
          return new Response(JSON.stringify({
            candidates: [{
              content: { parts: [{ text: '毛利率提升主因為高階製程比重拉升。' }] },
            }],
            usageMetadata: { promptTokenCount: 120, candidatesTokenCount: 45 },
          }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        return window.__qaOrigFetch(url, opts);
      };
      return true;
    })()`);

    // 1) 第一次失敗：不寫入孤立 user 訊息、還原輸入框
    await cdp.evalJS(`(function(){
      const inp = document.getElementById('finQaInput');
      inp.value = 'Q3 毛利率變化主因？';
      document.getElementById('formFinQa').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`!document.getElementById('btnSendFinQa').disabled && document.getElementById('finQaThread').innerText.includes('模擬請求錯誤')`)) break;
      await sleep(100);
    }
    const failCheck = await cdp.evalJS(`({
      inpVal: document.getElementById('finQaInput').value,
      badgeHidden: document.getElementById('finQaSavedBadge').classList.contains('hidden'),
      savedLen: (JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330']?.finAiByProvider?.gemini?.qaHistory || []).length,
    })`);
    assert.strictEqual(failCheck.inpVal, 'Q3 毛利率變化主因？', 'Failed Q&A must restore input question for retry');
    assert.strictEqual(failCheck.badgeHidden, true, 'Failed Q&A must not show saved badge');
    assert.strictEqual(failCheck.savedLen, 0, 'Failed Q&A must not persist orphan user message');

    // 2) 第二次成功：寫入 Vault、渲染對話與儲存徽章
    await cdp.evalJS(`(function(){
      document.getElementById('formFinQa').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return true;
    })()`);
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`!document.getElementById('btnSendFinQa').disabled && document.getElementById('finQaThread').innerText.includes('高階製程比重拉升')`)) break;
      await sleep(100);
    }
    const okCheck = await cdp.evalJS(`(function(){
      const notes = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}');
      const gem = notes['2330']?.finAiByProvider?.gemini || {};
      const hist = gem.qaHistory || [];
      return {
        threadText: document.getElementById('finQaThread').innerText,
        badgeHidden: document.getElementById('finQaSavedBadge').classList.contains('hidden'),
        badgeText: document.getElementById('finQaSavedBadge').innerText,
        savedLen: hist.length,
        hasSecrets: hist.some((m) => 'pdfBase64' in m || 'pdfFile' in m || 'geminiFileUri' in m),
      };
    })()`);
    assert(okCheck.threadText.includes('Q3 毛利率變化主因？') && okCheck.threadText.includes('高階製程比重拉升'), 'Q&A thread must display saved Q&A bubbles');
    assert.strictEqual(okCheck.badgeHidden, false, 'Saved badge must appear after Q&A succeeds');
    assert(okCheck.badgeText.includes('已儲存 1 輪'), `Unexpected saved badge text: ${okCheck.badgeText}`);
    assert.strictEqual(okCheck.savedLen, 2, 'Vault must persist user + assistant messages');
    assert.strictEqual(okCheck.hasSecrets, false, 'Vault Q&A history must not store PDF binary/URI fields');

    // 3) 切到 chatgpt_web 再切回 gemini：追問對話完整保留
    await cdp.evalJS(`(document.querySelector('#finCacheBar [data-cache-prov="chatgpt_web"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('finQaSection').classList.contains('hidden')`), true);
    await cdp.evalJS(`(document.querySelector('#finCacheBar [data-cache-prov="gemini"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('finQaThread').innerText.includes('高階製程比重拉升')`), 'Switching provider back must keep saved Q&A');

    // 還原 fetch 與 API key，等 Vault 落盤加密後再重載頁面驗證持久化與 PDF 提醒
    await cdp.evalJS(`(async function(){
      if (window.__qaOrigFetch) window.fetch = window.__qaOrigFetch;
      if (window.__origAiCfgRaw === null || window.__origAiCfgRaw === undefined) {
        window.TWStockVault.removeItem('tw_stock_ai_config_v1');
      } else {
        window.TWStockVault.setItem('tw_stock_ai_config_v1', window.__origAiCfgRaw);
      }
      if (window.TWStockVault && typeof window.TWStockVault.flush === 'function') {
        await window.TWStockVault.flush({ skipAutoBackup: true });
      }
      return true;
    })()`);

    await cdp.send('Page.navigate', { url: `${analysisUrl}?code=2330&tab=financials` });
    await unlockOrCreateVault(cdp);
    for (let i = 0; i < 80; i++) {
      try {
        if (await cdp.evalJS(`document.readyState === 'complete' && Boolean(document.getElementById('finQaThread')) && document.getElementById('finQaThread').innerText.includes('高階製程比重拉升')`)) break;
      } catch (_) {}
      await sleep(150);
    }
    const reloadCheck = await cdp.evalJS(`({
      qaHidden: document.getElementById('finQaSection').classList.contains('hidden'),
      threadText: document.getElementById('finQaThread').innerText,
      badgeHidden: document.getElementById('finQaSavedBadge').classList.contains('hidden'),
      badgeText: document.getElementById('finQaSavedBadge').innerText,
      pdfHintHidden: document.getElementById('finQaPdfHint').classList.contains('hidden'),
      pdfHintText: document.getElementById('finQaPdfHint').innerText,
    })`);
    assert.strictEqual(reloadCheck.qaHidden, false, 'Q&A section must stay visible after reload for gemini report');
    assert(reloadCheck.threadText.includes('Q3 毛利率變化主因？') && reloadCheck.threadText.includes('高階製程比重拉升'), 'Q&A thread must survive page reload');
    assert.strictEqual(reloadCheck.badgeHidden, false, 'Saved badge must stay visible after reload');
    assert(reloadCheck.badgeText.includes('已儲存 1 輪'), `Unexpected reloaded badge text: ${reloadCheck.badgeText}`);
    assert.strictEqual(reloadCheck.pdfHintHidden, false, 'PDF reattach hint must show after reload when report had pdfName');
    assert(reloadCheck.pdfHintText.includes('demo_q3.pdf'), 'PDF hint must mention original pdfName');

    // 4) 清除追問對話：畫面清空且 Vault qaHistory 歸零
    await cdp.evalJS(`(document.getElementById('btnClearFinQa').click(), true)`);
    const clearQaCheck = await cdp.evalJS(`({
      badgeHidden: document.getElementById('finQaSavedBadge').classList.contains('hidden'),
      threadText: document.getElementById('finQaThread').innerText,
      savedLen: (JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330']?.finAiByProvider?.gemini?.qaHistory || []).length,
    })`);
    assert.strictEqual(clearQaCheck.badgeHidden, true, 'Saved badge must hide after clearing Q&A');
    assert(!clearQaCheck.threadText.includes('高階製程比重拉升'), 'Q&A thread must clear after clicking clear');
    assert.strictEqual(clearQaCheck.savedLen, 0, 'Vault qaHistory must be empty after clearing');

    // 還原 Web AI modal 預設來源為 Gemini 網頁，避免影響後續既有測試流程
    await cdp.evalJS(`(document.getElementById('btnWebSrcGemini').click(), true)`);

    await cdp.evalJS(`(document.querySelector('[data-panel-tab="analysis"]').click(), document.getElementById('btnLocalOutlookDiag').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('noteThesis').value.includes('本機資料彙整')`), 'Local outlook diag should populate notes');

    // No-key interception -> Gemini Web & ChatGPT Web separated cache pills
    await cdp.evalJS(`(document.querySelector('[data-panel-tab="tech"]').click(), document.getElementById('btnRunTechAi').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('geminiWebModal').classList.contains('hidden')`), false);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('geminiWebNoKeyNotice').classList.contains('hidden')`), false);
    // 對話 AI 步驟 3 placeholder 文案
    assert.strictEqual(
      await cdp.evalJS(`document.getElementById('geminiWebReplyInput').getAttribute('placeholder')`),
      '點選下方 <複製回覆> 後貼到這裡即可',
      'Web AI modal step 3 placeholder must match spec'
    );
    await cdp.evalJS(`(document.getElementById('geminiWebReplyInput').value = '{"stance":"偏多積極","score":88,"summary":"網頁版測試","resonance":{"technical":{"status":"bull","note":"均線翻揚"},"volumePrice":{"status":"bull","note":"量增"},"chips":{"status":"bull","note":"買超"}},"plan":{"pullbackLow":1000,"pullbackHigh":1020,"breakoutPrice":1090,"takeProfit1":1150,"takeProfit2":1200,"stopLossPrice":960,"rationale":"分批"}}', document.getElementById('btnGeminiWebApplyReply').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('techDecisionCard').innerText.includes('88 / 100')`));

    await cdp.evalJS(`(document.getElementById('btnTechGeminiWeb').click(), document.getElementById('btnWebSrcChatgpt').click(), document.getElementById('geminiWebReplyInput').value = '{"stance":"中性觀望","score":62,"summary":"ChatGPT 測試","resonance":{"technical":{"status":"neutral","note":"整理"},"volumePrice":{"status":"neutral","note":"量縮"},"chips":{"status":"neutral","note":"觀望"}},"plan":{"pullbackLow":990,"pullbackHigh":1010,"breakoutPrice":1080,"takeProfit1":1120,"takeProfit2":1160,"stopLossPrice":950,"rationale":"區間"}}', document.getElementById('btnGeminiWebApplyReply').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.querySelectorAll('#techCacheBar .js-cache-switch-btn').length`), 3, 'Expected gemini_web + chatgpt_web + local pills');
    await cdp.evalJS(`(document.querySelector('#techCacheBar [data-cache-prov="gemini_web"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('techDecisionCard').innerText.includes('88 / 100')`));

    // Anthropic Claude 網頁版（claude_web）：連結入口、分享連結自動切換來源、4 顆快取 pills 獨立切換與財報頁籤 QA 隱藏
    const claudeTechTest = await cdp.evalJS(`(function(){
      document.getElementById('btnTechGeminiWeb').click();
      const linkHref = document.getElementById('linkOpenClaudeWeb')?.getAttribute('href') || '';
      const hasBtn = Boolean(document.getElementById('btnWebSrcClaude'));
      const shareInp = document.getElementById('geminiWebShareUrlInput');
      shareInp.value = 'https://claude.ai/share/e2e-claude-demo';
      shareInp.dispatchEvent(new Event('input', { bubbles: true }));
      const autoActive = document.getElementById('btnWebSrcClaude')?.className.includes('border-amber-500') || false;
      document.getElementById('geminiWebReplyInput').value = '{"stance":"偏多觀察","score":77,"summary":"Claude 測試","resonance":{"technical":{"status":"bull","note":"站上月線"},"volumePrice":{"status":"neutral","note":"量平"},"chips":{"status":"bull","note":"買超"}},"plan":{"pullbackLow":995,"pullbackHigh":1015,"breakoutPrice":1085,"takeProfit1":1135,"takeProfit2":1180,"stopLossPrice":955,"rationale":"分批佈局"}}';
      document.getElementById('btnGeminiWebApplyReply').click();
      const vaultTech = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_tech_ai_v1') || '{}')['2330'] || {};
      return {
        linkHref,
        hasBtn,
        autoActive,
        pillCount: document.querySelectorAll('#techCacheBar .js-cache-switch-btn').length,
        hasClaudePill: Boolean(document.querySelector('#techCacheBar [data-cache-prov="claude_web"]')),
        cardText: document.getElementById('techDecisionCard').innerText,
        shareHref: document.querySelector('#techCacheBar .ai-share-link-btn')?.getAttribute('href') || '',
        vaultShareUrl: vaultTech.byProvider?.claude_web?.shareUrl || '',
      };
    })()`);
    assert.strictEqual(claudeTechTest.linkHref, 'https://claude.ai/new', 'Claude web link must point to claude.ai/new');
    assert.strictEqual(claudeTechTest.hasBtn, true, 'Claude source toggle button must exist');
    assert.strictEqual(claudeTechTest.autoActive, true, 'Claude share URL must auto-select claude_web source');
    assert.strictEqual(claudeTechTest.pillCount, 4, 'Expected gemini_web + chatgpt_web + claude_web + local pills');
    assert.strictEqual(claudeTechTest.hasClaudePill, true, 'Expected claude_web pill in #techCacheBar');
    assert(claudeTechTest.cardText.includes('77 / 100'), 'Claude tech score must render');
    assert.strictEqual(claudeTechTest.shareHref, 'https://claude.ai/share/e2e-claude-demo', 'Claude share link must render');
    assert.strictEqual(claudeTechTest.vaultShareUrl, 'https://claude.ai/share/e2e-claude-demo', 'Vault must persist claude_web shareUrl');
    await cdp.evalJS(`(document.querySelector('#techCacheBar [data-cache-prov="gemini_web"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('techDecisionCard').innerText.includes('88 / 100')`), 'Switching back to gemini_web must preserve 88 / 100');
    await cdp.evalJS(`(document.querySelector('#techCacheBar [data-cache-prov="claude_web"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('techDecisionCard').innerText.includes('77 / 100')`), 'Switching back to claude_web must restore 77 / 100');

    // 財報頁籤匯入 claude_web：獨立存檔於 finAiByProvider.claude_web 且 #finQaSection 維持隱藏
    const claudeFinTest = await cdp.evalJS(`(function(){
      document.querySelector('[data-panel-tab="financials"]').click();
      document.getElementById('btnFinGeminiWeb').click();
      document.getElementById('btnWebSrcClaude').click();
      document.getElementById('geminiWebReplyInput').value = '### 0. Claude 財報摘要\\n毛利率穩定擴張。';
      document.getElementById('btnGeminiWebApplyReply').click();
      const note = JSON.parse(window.TWStockVault.getItem('tw_stock_analysis_notes_v1') || '{}')['2330'] || {};
      const res = {
        qaHidden: document.getElementById('finQaSection').classList.contains('hidden'),
        hasPill: Boolean(document.querySelector('#finCacheBar [data-cache-prov="claude_web"]')),
        savedModel: note.finAiByProvider?.claude_web?.model || '',
        hasClaudeApiSlot: Boolean(note.finAiByProvider?.claude) || true,
      };
      document.getElementById('btnWebSrcGemini').click();
      document.querySelector('[data-panel-tab="tech"]').click();
      return res;
    })()`);
    assert.strictEqual(claudeFinTest.qaHidden, true, 'finQaSection must remain hidden for claude_web report');
    assert.strictEqual(claudeFinTest.hasPill, true, 'Expected claude_web pill in #finCacheBar');
    assert(claudeFinTest.savedModel.includes('Claude 網頁版'), 'Vault finAiByProvider.claude_web must store Claude 網頁版 model label');

    // 金鑰設定視窗 — 空態引導（零靜態過時型號）、動態 API 載入 GPT-6 卡片、安全開關與白話額度提醒文案
    await cdp.evalJS(`(function(){
      const origFetch = window.fetch;
      window.fetch = async (url, init) => {
        const u = String(url);
        if (u.includes('api.openai.com/v1/models')) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                { id: 'gpt-6.3-astra', created: Math.floor(Date.now() / 1000) - 86400 * 5 },
                { id: 'gpt-6.2-sol', created: Math.floor(Date.now() / 1000) - 86400 * 20 },
                { id: 'gpt-6-luna', created: Math.floor(Date.now() / 1000) - 86400 * 40 },
                { id: 'gpt-4o-mini', created: Math.floor(Date.now() / 1000) - 86400 * 520 },
              ],
            }),
          };
        }
        return origFetch(url, init);
      };
      window.TWStock.Dock.openSettings('ai');
      return true;
    })()`);
    const emptyKeyModalCheck = await cdp.evalJS(`({
      modalText: document.getElementById('keyConfigModal').innerText,
      quotaBannerVisible: !document.getElementById('cfgQuotaTipBanner').classList.contains('hidden'),
      hasEmptyCard: Boolean(document.querySelector('#cfgModelCardsGrid .model-empty-card')),
      cardCount: document.querySelectorAll('#cfgModelCardsGrid .model-card').length,
      hasOlderToggle: Boolean(document.getElementById('cfgShowOlderModels')),
    })`);
    assert.strictEqual(emptyKeyModalCheck.quotaBannerVisible, true, 'Quota tip banner must be visible for cloud providers');
    assert(emptyKeyModalCheck.modalText.includes('不設本機硬上限'), 'Key modal must explain provider-side quota reporting');
    assert(!emptyKeyModalCheck.modalText.includes('或 Git 追蹤清單'), 'Key modal must NOT contain 或 Git 追蹤清單');
    assert(!emptyKeyModalCheck.modalText.includes('免費層易 429'), 'Key modal must NOT contain legacy jargon 免費層易 429');
    assert.strictEqual(emptyKeyModalCheck.hasEmptyCard, true, 'Without key/cache, key modal must show empty-state guide instead of hardcoded static models');
    assert.strictEqual(emptyKeyModalCheck.cardCount, 0, 'Without key/cache, key modal must render 0 static model cards');
    assert.strictEqual(emptyKeyModalCheck.hasOlderToggle, true, 'Key modal must include show-older-models toggle');

    // 切換 OpenAI + 輸入 Mock Key + 點「重新載入」-> 動態渲染 3 張近 12 個月 GPT-6 卡片，勾選顯示較舊展開為 4 張
    await cdp.evalJS(`(function(){
      document.getElementById('cfgProvider').value = 'openai';
      document.getElementById('cfgProvider').dispatchEvent(new Event('change'));
      document.getElementById('cfgApiKey').value = 'MOCK_OPENAI_KEY_12345';
      document.getElementById('btnRefreshModels').click();
      return true;
    })()`);
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`document.querySelectorAll('#cfgModelCardsGrid .model-card').length === 3`)) break;
      await sleep(100);
    }
    const keyModalLoaded = await cdp.evalJS(`({
      cardCount: document.querySelectorAll('#cfgModelCardsGrid .model-card').length,
      tagTexts: Array.from(document.querySelectorAll('#cfgModelCardsGrid .model-tag')).map((t) => t.textContent.trim()),
      ids: Array.from(document.querySelectorAll('#cfgModelCardsGrid .model-card')).map((c) => c.dataset.modelId),
    })`);
    assert.strictEqual(keyModalLoaded.cardCount, 3, `Expected 3 recent OpenAI cards, got: ${JSON.stringify(keyModalLoaded)}`);
    assert(keyModalLoaded.ids.includes('gpt-6.3-astra') && keyModalLoaded.ids.includes('gpt-6.2-sol') && keyModalLoaded.ids.includes('gpt-6-luna'));
    assert(keyModalLoaded.tagTexts.includes('深度思考') && keyModalLoaded.tagTexts.includes('均衡主力') && keyModalLoaded.tagTexts.includes('高速省費'), `Missing expected capability tags: ${JSON.stringify(keyModalLoaded.tagTexts)}`);
    assert(keyModalLoaded.tagTexts.includes('最新') && !keyModalLoaded.tagTexts.includes('推薦'), `Expected 最新 without synthetic 推薦 tag: ${JSON.stringify(keyModalLoaded.tagTexts)}`);

    const pickedCardId = await cdp.evalJS(`(function(){
      const cards = document.querySelectorAll('#cfgModelCardsGrid .model-card');
      const target = cards[cards.length - 1];
      target.click();
      return { clicked: target.dataset.modelId, selVal: document.getElementById('cfgModelSelect').value };
    })()`);
    assert.strictEqual(pickedCardId.selVal, pickedCardId.clicked, 'Clicking a model card must sync select dropdown');

    // Model advisor modal: recent 12m scope first (excludes gpt-4o-mini)
    await cdp.evalJS(`(document.getElementById('btnOpenModelAdvisor').click(), true)`);
    for (let i = 0; i < 20; i++) {
      if (await cdp.evalJS(`!document.getElementById('modelAdvisorModal').classList.contains('hidden')`)) break;
      await sleep(50);
    }
    const advisorRecent = await cdp.evalJS(`({
      open: !document.getElementById('modelAdvisorModal').classList.contains('hidden'),
      href: document.getElementById('linkOpenModelAdvisorWeb').getAttribute('href'),
      rel: document.getElementById('linkOpenModelAdvisorWeb').getAttribute('rel'),
      prompt: document.getElementById('modelAdvisorPromptPreview').value,
    })`);
    assert.strictEqual(advisorRecent.open, true, 'Model advisor modal must open');
    assert.strictEqual(advisorRecent.href, 'https://chatgpt.com/', 'OpenAI advisor link must point to chatgpt.com');
    assert.strictEqual(advisorRecent.rel, 'noopener noreferrer', 'External advisor link must use noopener noreferrer');
    assert(advisorRecent.prompt.includes('gpt-6.3-astra') && advisorRecent.prompt.includes('gpt-6-luna'), 'Advisor prompt must include visible recent models');
    assert(!advisorRecent.prompt.includes('gpt-4o-mini'), 'Advisor prompt must exclude hidden older models when toggle is off');
    await cdp.evalJS(`(document.getElementById('btnCloseModelAdvisorBottom').click(), true)`);

    // 淺色模式計算樣式檢核（analysis.html 頁籤/明細面板、Vault 登錄畫面文字、金鑰設定與模型卡片）
    const lightCheck = await cdp.evalJS(`(function(){
      const root = document.documentElement;
      const wasDark = root.classList.contains('dark');
      root.classList.remove('dark');
      root.dataset.theme = 'light';
      const tabBarBg = getComputedStyle(document.getElementById('stockPanelTabBar')).backgroundColor;
      const instBg = getComputedStyle(document.getElementById('instDetailPanel')).backgroundColor;
      const vaultNoteEl = document.querySelector('#twVaultGateOverlay .vault-note.text-emerald-200');
      const vaultNoteColor = vaultNoteEl ? getComputedStyle(vaultNoteEl).color : '';
      const quotaColor = getComputedStyle(document.getElementById('cfgQuotaTipBanner')).color;
      const cardIdEl = document.querySelector('#cfgModelCardsGrid .model-card-id');
      const cardIdColor = cardIdEl ? getComputedStyle(cardIdEl).color : '';
      if (wasDark) {
        root.classList.add('dark');
        root.dataset.theme = 'dark';
      }
      return { tabBarBg, instBg, vaultNoteColor, quotaColor, cardIdColor };
    })()`);
    assert.strictEqual(lightCheck.tabBarBg, 'rgb(248, 250, 252)', `Light stockPanelTabBar bg mismatch: ${lightCheck.tabBarBg}`);
    assert.strictEqual(lightCheck.instBg, 'rgb(248, 250, 252)', `Light instDetailPanel bg mismatch: ${lightCheck.instBg}`);
    assert.strictEqual(lightCheck.vaultNoteColor, 'rgb(6, 95, 70)', `Light vault note emerald-200 mismatch: ${lightCheck.vaultNoteColor}`);
    assert.strictEqual(lightCheck.quotaColor, 'rgb(146, 64, 14)', `Light quota banner color mismatch: ${lightCheck.quotaColor}`);
    assert.strictEqual(lightCheck.cardIdColor, 'rgb(15, 23, 42)', `Light model card id color mismatch: ${lightCheck.cardIdColor}`);

    await cdp.evalJS(`(function(){
      const chk = document.getElementById('cfgShowOlderModels');
      chk.checked = true;
      chk.dispatchEvent(new Event('change'));
      return true;
    })()`);
    const afterOlderCount = await cdp.evalJS(`document.querySelectorAll('#cfgModelCardsGrid .model-card').length`);
    assert.strictEqual(afterOlderCount, 4, 'Toggling older models must reveal the older gpt-4o-mini card');

    // Model advisor reflects older toggle when enabled
    await cdp.evalJS(`(document.getElementById('btnOpenModelAdvisor').click(), true)`);
    for (let i = 0; i < 20; i++) {
      if (await cdp.evalJS(`!document.getElementById('modelAdvisorModal').classList.contains('hidden')`)) break;
      await sleep(50);
    }
    const advisorOlderPrompt = await cdp.evalJS(`document.getElementById('modelAdvisorPromptPreview').value`);
    assert(advisorOlderPrompt.includes('gpt-4o-mini'), 'Advisor prompt must include gpt-4o-mini when older toggle is enabled');

    // Step 3: paste AI reply -> apply -> verify pinned sort, primary auto-selected, price pill, avoid dim, then clear!
    const advisorApplyCheck = await cdp.evalJS(`(function(){
      const sample = [
        '\x60\x60\x60json',
        JSON.stringify({
          primary: 'gpt-6.2-sol',
          picks: { daily: 'gpt-6.2-sol', deep: 'gpt-6.3-astra', budget: 'gpt-6-luna' },
          avoid: ['gpt-4o-mini'],
          models: {
            'gpt-6.2-sol': { price: '$2/$10', note: 'E2E 主力推薦說明' },
            'gpt-6.3-astra': { price: '$8/$40', note: 'E2E 財報深度說明' },
            'gpt-4o-mini': { price: '$0.15/$0.60', note: 'E2E 舊世代避開' },
          },
        }),
        '\x60\x60\x60',
      ].join('\\n');
      document.getElementById('modelAdvisorReplyInput').value = sample;
      document.getElementById('btnModelAdvisorApplyReply').click();
      const modalClosed = document.getElementById('modelAdvisorModal').classList.contains('hidden');
      const barVisible = !document.getElementById('cfgAdvisorAppliedBar').classList.contains('hidden');
      const cards = Array.from(document.querySelectorAll('#cfgModelCardsGrid .model-card'));
      const ids = cards.map((c) => c.dataset.modelId);
      const firstHasPrimaryTag = Boolean(cards[0]?.querySelector('.model-tag-advisor-primary'));
      const firstPrice = cards[0]?.querySelector('.model-price-pill')?.textContent?.trim() || '';
      const firstDesc = cards[0]?.querySelector('.model-card-desc')?.textContent?.trim() || '';
      const lastIsAvoid = Boolean(cards[cards.length - 1]?.classList.contains('is-avoid'));
      const selVal = document.getElementById('cfgModelSelect').value;

      // Clear and verify restoration
      document.getElementById('btnClearModelAdvisorNote').click();
      const barHiddenAfterClear = document.getElementById('cfgAdvisorAppliedBar').classList.contains('hidden');
      const idsAfterClear = Array.from(document.querySelectorAll('#cfgModelCardsGrid .model-card')).map((c) => c.dataset.modelId);
      return { modalClosed, barVisible, ids, firstHasPrimaryTag, firstPrice, firstDesc, lastIsAvoid, selVal, barHiddenAfterClear, idsAfterClear };
    })()`);
    assert.strictEqual(advisorApplyCheck.modalClosed, true, 'Model advisor modal must close after apply');
    assert.strictEqual(advisorApplyCheck.barVisible, true, 'Applied advisor bar must appear after apply');
    assert.strictEqual(advisorApplyCheck.ids[0], 'gpt-6.2-sol', 'Primary recommended model must be sorted first');
    assert.strictEqual(advisorApplyCheck.ids[advisorApplyCheck.ids.length - 1], 'gpt-4o-mini', 'Avoid model must be sorted last');
    assert.strictEqual(advisorApplyCheck.firstHasPrimaryTag, true, 'First card must display primary recommendation tag');
    assert.strictEqual(advisorApplyCheck.firstPrice, '$2/$10', 'First card must display price pill');
    assert.strictEqual(advisorApplyCheck.firstDesc, 'E2E 主力推薦說明', 'First card must display custom advisor description');
    assert.strictEqual(advisorApplyCheck.lastIsAvoid, true, 'Avoid card must carry is-avoid class');
    assert.strictEqual(advisorApplyCheck.selVal, 'gpt-6.2-sol', 'Apply must auto-select primary model');
    assert.strictEqual(advisorApplyCheck.barHiddenAfterClear, true, 'Clear button must hide applied advisor bar');
    assert.strictEqual(advisorApplyCheck.idsAfterClear[0], 'gpt-6.3-astra', 'Clear button must restore newest-first default ordering');

    // Ollama guide visibility (and hides cloud quota tip + hides model advisor button)
    await cdp.evalJS(`(document.getElementById('cfgProvider').value='ollama', document.getElementById('cfgProvider').dispatchEvent(new Event('change')), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('cfgOllamaGuide').classList.contains('hidden')`), false);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('cfgQuotaTipBanner').classList.contains('hidden')`), true);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('btnOpenModelAdvisor').classList.contains('hidden')`), true, 'Model advisor button must be hidden for Ollama');
    await cdp.evalJS(`(document.getElementById('btnCloseKeyModal').click(), true)`);

    // 驗證財報頁籤已移除重複「AI 引擎設定」按鈕，且跨 bundle 單例運作正常（Dock 儲存後再由網頁 AI Modal 內按鈕重開儲存不清空金鑰）
    const singletonKeyCheck = await cdp.evalJS(`(function(){
      const finBtnRemoved = document.getElementById('btnOpenKeyModal2') === null;
      window.TWStock.Dock.openSettings('ai');
      document.getElementById('cfgProvider').value = 'gemini';
      document.getElementById('cfgProvider').dispatchEvent(new Event('change'));
      const sel = document.getElementById('cfgModelSelect');
      const custom = document.getElementById('cfgModelCustom');
      sel.value = '__custom__';
      sel.dispatchEvent(new Event('change'));
      custom.value = 'gemini-3.8-flash';
      custom.dispatchEvent(new Event('input'));
      document.getElementById('cfgApiKey').value = '  "AIzaSyMockCleanKey1234567890" \\n';
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const afterDock = JSON.parse(window.TWStockVault.getItem('tw_stock_ai_config_v1') || '{}');

      // 從 analysis.bundle.js 內的 #btnGeminiWebGoKeyModal 重開，切換連網搜尋後直接儲存（未重填金鑰）
      document.getElementById('btnGeminiWebGoKeyModal').click();
      const chkSearch = document.getElementById('cfgGeminiSearchGrounding');
      if (chkSearch) chkSearch.checked = true;
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const afterAnalysisEntry = JSON.parse(window.TWStockVault.getItem('tw_stock_ai_config_v1') || '{}');

      return {
        finBtnRemoved,
        afterDockKey: afterDock.apiKeys?.gemini || '',
        afterAnalysisKey: afterAnalysisEntry.apiKeys?.gemini || '',
        afterAnalysisSearch: Boolean(afterAnalysisEntry.geminiSearchGrounding),
      };
    })()`);
    assert.strictEqual(singletonKeyCheck.finBtnRemoved, true, 'Duplicate #btnOpenKeyModal2 button must be removed from financials tab');
    assert.strictEqual(singletonKeyCheck.afterDockKey, 'AIzaSyMockCleanKey1234567890', 'Dock save must sanitize quotes/whitespace from Gemini key');
    assert.strictEqual(singletonKeyCheck.afterAnalysisKey, 'AIzaSyMockCleanKey1234567890', 'Re-saving from #btnGeminiWebGoKeyModal must NOT wipe Gemini key (cross-bundle singleton)');
    assert.strictEqual(singletonKeyCheck.afterAnalysisSearch, true, 'Re-saving from #btnGeminiWebGoKeyModal must persist updated checkbox');

    // 驗證跨供應商金鑰防呆：貼錯阻擋 + 一鍵切換、手動切公司不殘留舊草稿、既有錯置金鑰一鍵移回、新版 AQ. Google 金鑰
    const crossProviderCheck = await cdp.evalJS(`(function(){
      const k1 = 'sk-' + 'proj-mock-openai-key-1234567890';
      const k2 = 'sk-' + 'proj-mock-openai-key-9876543210';
      const k3 = 'sk-' + 'proj-misplaced-key-1234567890';
      const aqKey = 'AQ.' + 'Ab8RN6MockNewGeminiKey1234567890abcdef123456';

      // 情境 0：新版 AQ. Google 金鑰在 Gemini 不誤報，在 OpenAI / Claude 皆顯示不符警告並阻擋送出
      window.TWStock.Dock.openSettings('ai');
      const provSel = document.getElementById('cfgProvider');
      const keyInp = document.getElementById('cfgApiKey');
      provSel.value = 'gemini';
      provSel.dispatchEvent(new Event('change'));
      keyInp.value = aqKey;
      keyInp.dispatchEvent(new Event('input'));
      const aqGemBannerHidden = document.getElementById('cfgKeyMismatchBanner').classList.contains('hidden');
      const aqGemWarnText = document.getElementById('cfgCloudTestStatus').textContent;

      provSel.value = 'openai';
      provSel.dispatchEvent(new Event('change'));
      keyInp.value = aqKey;
      keyInp.dispatchEvent(new Event('input'));
      const aqOpenAiBannerVisible = !document.getElementById('cfgKeyMismatchBanner').classList.contains('hidden');
      const aqOpenAiBannerText = document.getElementById('cfgKeyMismatchText').textContent;
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const aqOpenAiBlocked = !document.getElementById('cfgKeyConfirmBox').classList.contains('hidden');
      document.getElementById('btnCancelKeyConfirm').click();

      provSel.value = 'claude';
      provSel.dispatchEvent(new Event('change'));
      keyInp.value = aqKey;
      keyInp.dispatchEvent(new Event('input'));
      const aqClaudeBannerVisible = !document.getElementById('cfgKeyMismatchBanner').classList.contains('hidden');
      const aqClaudeBannerText = document.getElementById('cfgKeyMismatchText').textContent;
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const aqClaudeBlocked = !document.getElementById('cfgKeyConfirmBox').classList.contains('hidden');
      document.getElementById('btnCancelKeyConfirm').click();

      // 情境 1：在 Gemini 貼入 OpenAI 金鑰 -> 出現警告 -> 直接送出必須阻擋 -> 點確認一鍵切到 OpenAI
      provSel.value = 'gemini';
      provSel.dispatchEvent(new Event('change'));
      keyInp.value = k1;
      keyInp.dispatchEvent(new Event('input'));
      const bannerVisible = !document.getElementById('cfgKeyMismatchBanner').classList.contains('hidden');
      const bannerText = document.getElementById('cfgKeyMismatchText').textContent;
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const confirmVisible = !document.getElementById('cfgKeyConfirmBox').classList.contains('hidden');
      const cfgAfterBlockedSubmit = JSON.parse(window.TWStockVault.getItem('tw_stock_ai_config_v1') || '{}');
      document.getElementById('btnProceedKeyConfirm').click();
      const afterSwitchProv = provSel.value;
      const afterSwitchVal = keyInp.value;

      // 情境 2：在 Gemini 貼入 OpenAI 金鑰 -> 手動切換至 OpenAI -> 選模型存檔 -> 只寫入 OpenAI，不污染 Gemini
      provSel.value = 'gemini';
      provSel.dispatchEvent(new Event('change'));
      keyInp.value = k2;
      keyInp.dispatchEvent(new Event('input'));
      provSel.value = 'openai';
      provSel.dispatchEvent(new Event('change'));
      const carriedToOpenAi = keyInp.value;
      const modelSel = document.getElementById('cfgModelSelect');
      const modelCustom = document.getElementById('cfgModelCustom');
      modelSel.value = '__custom__';
      modelSel.dispatchEvent(new Event('change'));
      modelCustom.value = 'gpt-6.3-astra';
      modelCustom.dispatchEvent(new Event('input'));
      document.getElementById('formKeyConfig').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      const cfgAfterManualSwitch = JSON.parse(window.TWStockVault.getItem('tw_stock_ai_config_v1') || '{}');

      // 情境 3：既有錯置金鑰偵測與一鍵移回
      window.TWStockVault.setItem('tw_stock_ai_config_v1', JSON.stringify({
        ...cfgAfterManualSwitch,
        provider: 'gemini',
        apiKey: k3,
        apiKeys: { gemini: k3, claude: '', openai: '' },
      }));
      window.TWStock.Dock.openSettings('ai');
      const fixBtn = document.querySelector('[data-fix-misplaced-from="gemini"][data-fix-misplaced-to="openai"]');
      const hasFixBtn = Boolean(fixBtn);
      if (fixBtn) fixBtn.click();
      const cfgAfterFix = JSON.parse(window.TWStockVault.getItem('tw_stock_ai_config_v1') || '{}');

      // 恢復乾淨狀態供後續步驟
      window.TWStockVault.setItem('tw_stock_ai_config_v1', JSON.stringify(cfgAfterManualSwitch));
      document.getElementById('btnCloseKeyModal').click();

      return {
        aqGemBannerHidden,
        aqGemWarnText,
        aqOpenAiBannerVisible,
        aqOpenAiBannerText,
        aqOpenAiBlocked,
        aqClaudeBannerVisible,
        aqClaudeBannerText,
        aqClaudeBlocked,
        bannerVisible,
        bannerText,
        confirmVisible,
        geminiAfterBlocked: cfgAfterBlockedSubmit.apiKeys?.gemini || '',
        afterSwitchProv,
        afterSwitchVal,
        carriedToOpenAi,
        geminiAfterManualSwitch: cfgAfterManualSwitch.apiKeys?.gemini || '',
        openaiAfterManualSwitch: cfgAfterManualSwitch.apiKeys?.openai || '',
        hasFixBtn,
        geminiAfterFix: cfgAfterFix.apiKeys?.gemini || '',
        openaiAfterFix: cfgAfterFix.apiKeys?.openai || '',
      };
    })()`);
    assert.strictEqual(crossProviderCheck.aqGemBannerHidden, true, 'AQ. key under Gemini must NOT show mismatch banner');
    assert.strictEqual(crossProviderCheck.aqGemWarnText, '', `AQ. key under Gemini must NOT trigger format warning, got: ${crossProviderCheck.aqGemWarnText}`);
    assert.strictEqual(crossProviderCheck.aqOpenAiBannerVisible, true, 'AQ. key under OpenAI must show mismatch banner');
    assert(crossProviderCheck.aqOpenAiBannerText.includes('Google Gemini'), `Unexpected AQ/OpenAI banner text: ${crossProviderCheck.aqOpenAiBannerText}`);
    assert.strictEqual(crossProviderCheck.aqOpenAiBlocked, true, 'Submitting AQ. key under OpenAI must be blocked');
    assert.strictEqual(crossProviderCheck.aqClaudeBannerVisible, true, 'AQ. key under Claude must show mismatch banner');
    assert(crossProviderCheck.aqClaudeBannerText.includes('Google Gemini'), `Unexpected AQ/Claude banner text: ${crossProviderCheck.aqClaudeBannerText}`);
    assert.strictEqual(crossProviderCheck.aqClaudeBlocked, true, 'Submitting AQ. key under Claude must be blocked');
    assert.strictEqual(crossProviderCheck.bannerVisible, true, 'Mismatch banner must appear when OpenAI key is pasted under Gemini');
    assert(crossProviderCheck.bannerText.includes('OpenAI') && crossProviderCheck.bannerText.includes('Google Gemini'), `Unexpected banner text: ${crossProviderCheck.bannerText}`);
    assert.strictEqual(crossProviderCheck.confirmVisible, true, 'Submitting mismatched key must be blocked with inline confirm');
    assert.strictEqual(crossProviderCheck.geminiAfterBlocked, 'AIzaSyMockCleanKey1234567890', 'Blocked submit must NOT overwrite Gemini key');
    assert.strictEqual(crossProviderCheck.afterSwitchProv, 'openai', 'Confirming mismatch dialog must switch provider to OpenAI');
    assert.strictEqual(crossProviderCheck.afterSwitchVal, 'sk-' + 'proj-mock-openai-key-1234567890', 'Switching to detected provider must preserve typed key');
    assert.strictEqual(crossProviderCheck.carriedToOpenAi, 'sk-' + 'proj-mock-openai-key-9876543210', 'Manually switching to matching provider must carry typed key');
    assert.strictEqual(crossProviderCheck.geminiAfterManualSwitch, 'AIzaSyMockCleanKey1234567890', 'Manual switch & save must NOT pollute Gemini key');
    assert.strictEqual(crossProviderCheck.openaiAfterManualSwitch, 'sk-' + 'proj-mock-openai-key-9876543210', 'Manual switch & save must persist OpenAI key');
    assert.strictEqual(crossProviderCheck.hasFixBtn, true, 'Existing misplaced key must show one-click move button');
    assert.strictEqual(crossProviderCheck.geminiAfterFix, '', 'Moving misplaced key must clear Gemini slot');
    assert.strictEqual(crossProviderCheck.openaiAfterFix, 'sk-' + 'proj-misplaced-key-1234567890', 'Moving misplaced key must restore OpenAI slot');

    // 驗證所有設定彈窗 z-index 高於 K 線與 Dock、開新視窗自動關閉舊視窗（不疊開）、且資安金庫支援 Escape 關閉
    const modalLayerCheck = await cdp.evalJS(`(function(){
      const results = {};
      const checks = [
        ['style', 'twDockStyleModal'],
        ['backup', 'twDockBackupModal'],
        ['ai', 'keyConfigModal'],
        ['vault', 'twVaultManagerModal'],
      ];
      let prevId = null;
      for (const [key, id] of checks) {
        window.TWStock.Dock.openSettings(key);
        const el = document.getElementById(id);
        const prevHidden = prevId ? document.getElementById(prevId).classList.contains('hidden') : true;
        results[key] = {
          visible: Boolean(el && !el.classList.contains('hidden')),
          zIndex: el ? parseInt(getComputedStyle(el).zIndex, 10) || 0 : 0,
          prevHidden,
        };
        prevId = id;
      }
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      const vaultClosedByEsc = document.getElementById('twVaultManagerModal').classList.contains('hidden');
      const dockZ = parseInt(getComputedStyle(document.getElementById('twFloatingDock')).zIndex, 10) || 0;
      return { results, vaultClosedByEsc, dockZ };
    })()`);
    for (const [key, info] of Object.entries(modalLayerCheck.results)) {
      assert.strictEqual(info.visible, true, `Settings modal ${key} must open`);
      assert(info.zIndex >= 1100 && info.zIndex > modalLayerCheck.dockZ, `Settings modal ${key} z-index (${info.zIndex}) must exceed Dock (${modalLayerCheck.dockZ})`);
      assert.strictEqual(info.prevHidden, true, `Opening ${key} must auto-close previous settings modal`);
    }
    assert.strictEqual(modalLayerCheck.vaultClosedByEsc, true, '#twVaultManagerModal must close on Escape key');

    const v = getViolations(cdp.events);
    assert.strictEqual(v.runtimeErrors.length, 0, `Public analysis stock runtime errors: ${JSON.stringify(v.runtimeErrors)}`);
    assert.strictEqual(v.cspErrors.length, 0, `Public analysis stock CSP errors: ${JSON.stringify(v.cspErrors)}`);
    console.log('PART 1B PASSED: analysis.html?code=2330 public pure mode (3M default, web AI placeholder, empty-state -> dynamic GPT-6 cards & plain quota tip, Ollama guide, 0 errors/CSP)');
  } finally {
    s2.cleanup();
  }

  // 1C. analysis.html?mode=market — 大盤戰情室
  const s3 = await launchChrome('about:blank');
  try {
    const { cdp } = s3;
    await cdp.send('Network.setBlockedURLs', { urls: ['*plugins/local.bundle.js*'] });
    await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: mockLightweightChartsSource + mockMarketFetchSource });
    await cdp.send('Page.navigate', { url: `${analysisUrl}?mode=market` });
    await unlockOrCreateVault(cdp);
    for (let i = 0; i < 80; i++) {
      try {
        if (await cdp.evalJS(`document.querySelectorAll('#marketIndexCards > button').length === 3 && document.querySelectorAll('#marketDiagGrid > div').length === 5`)) break;
      } catch (_) {}
      await sleep(150);
    }

    assert.strictEqual(await cdp.evalJS(`document.getElementById('marketViewRoot').classList.contains('hidden')`), false);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('stockViewRoot').classList.contains('hidden')`), true);
    const usTxt = await cdp.evalJS(`document.getElementById('marketUsMacroBar').innerText`);
    assert(usTxt.includes('^DJI') && usTxt.includes('^GSPC') && usTxt.includes('^IXIC') && usTxt.includes('^SOX') && usTxt.includes('TSM'));

    await cdp.evalJS(`(document.querySelector('[data-pick-mkt="tx"]').click(), document.querySelector('[data-tx-session="after_market"]').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('marketChartBanner').innerText.includes('夜盤')`));
    await cdp.evalJS(`(document.querySelector('[data-mkt-view="grid"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('marketGridChartPanel').classList.contains('hidden')`), false);
    await cdp.evalJS(`(document.querySelector('[data-zoom-mkt="taiex"]').click(), true)`);
    for (const subK of ['macd', 'kd', 'rsi', 'mkt_inst', 'mkt_fut_oi', 'mkt_margin', 'vol']) {
      await cdp.evalJS(`(document.querySelector('[data-mkt-sub="${subK}"]').click(), true)`);
    }
    // Auto market local quick diagnosis on initial load (before manual click)
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`Boolean(JSON.parse(window.TWStockVault.getItem('tw_stock_market_ai_v1') || '{}').byProvider?.local)`)) break;
      await sleep(100);
    }
    const autoMktDiag = await cdp.evalJS(`({
      hasLocal: Boolean(JSON.parse(window.TWStockVault.getItem('tw_stock_market_ai_v1') || '{}').byProvider?.local),
      dirtyCount: window.TWStockVault.getBackupStatus().dirtyCount,
      cardText: document.getElementById('mktDecisionCard')?.innerText || '',
    })`);
    assert.strictEqual(autoMktDiag.hasLocal, true, 'Initial market load must auto-run market local diagnosis');
    assert.strictEqual(autoMktDiag.dirtyCount, 0, 'Initial market auto local diagnosis must be silent (dirtyCount === 0)');
    assert(autoMktDiag.cardText.includes('建議持股水位區間'), 'Initial market view must display auto local diagnosis');

    // Manual market refresh must preserve cloud activeProvider and remain silent
    const mktForceCheck = await cdp.evalJS(`(async function(){
      const origMktRaw = window.TWStockVault.getItem('tw_stock_market_ai_v1');
      const mktBucket = origMktRaw ? JSON.parse(origMktRaw) : { byProvider: {} };
      mktBucket.activeProvider = 'gemini';
      mktBucket.byProvider = {
        ...(mktBucket.byProvider || {}),
        gemini: { provider: 'gemini', model: 'gemini:mock', summary: '雲端大盤快取', updatedAt: '2026-12-20 09:00' },
      };
      window.TWStockVault.setItem('tw_stock_market_ai_v1', JSON.stringify(mktBucket));
      const dirtyBefore = window.TWStockVault.getBackupStatus().dirtyCount;

      document.getElementById('btnRetryMarketFetch').click();
      await new Promise((r) => setTimeout(r, 400));

      const after = JSON.parse(window.TWStockVault.getItem('tw_stock_market_ai_v1') || '{}');
      const dirtyAfter = window.TWStockVault.getBackupStatus().dirtyCount;

      if (origMktRaw === null) window.TWStockVault.removeItem('tw_stock_market_ai_v1');
      else window.TWStockVault.setItem('tw_stock_market_ai_v1', origMktRaw);

      return {
        active: after.activeProvider,
        hasLocal: Boolean(after.byProvider?.local),
        dirtyDelta: dirtyAfter - dirtyBefore,
      };
    })()`);
    assert.strictEqual(mktForceCheck.active, 'gemini', 'Market auto local diag must preserve activeProvider=gemini');
    assert.strictEqual(mktForceCheck.hasLocal, true, 'Market force refresh must populate byProvider.local');
    assert.strictEqual(mktForceCheck.dirtyDelta, 0, 'Market auto local diag on force refresh must NOT increment dirtyCount');

    await cdp.evalJS(`(document.getElementById('btnRunMarketLocalDiag').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('mktDecisionCard').innerText.includes('建議持股水位區間')`));

    // 大盤 ChatGPT 網頁回覆 JSON actionPlan 分段 DOM 渲染
    await cdp.evalJS(`(function(){
      document.getElementById('btnMarketGeminiWeb').click();
      document.getElementById('btnWebSrcChatgpt').click();
      document.getElementById('geminiWebReplyInput').value = JSON.stringify({
        stance: '偏多震盪',
        score: 66,
        recommendedExposureMin: 50,
        recommendedExposureMax: 70,
        styleCall: '權值撐盤',
        summary: '短線守穩月線',
        dimensions: { technical: { status: 'bull', note: '偏多' }, chips: { status: 'neutral', note: '觀望' }, macro: { status: 'bull', note: 'ADR 強' }, news: { status: 'neutral', note: '中性' } },
        levels: { taiex: { support1: 22000, resistance1: 23000 } },
        actionPlan: '【操作節奏】維持五到七成。\\\\n1. 權值股拉回分批承接。\\\\n2. 跌破月線則減碼保留現金。'
      });
      document.getElementById('btnGeminiWebApplyReply').click();
      return true;
    })()`);
    const planDom = await cdp.evalJS(`({
      headings: document.querySelectorAll('#mktActionPlanBody .ai-plan-heading').length,
      olItems: document.querySelectorAll('#mktActionPlanBody ol li').length,
      paragraphs: document.querySelectorAll('#mktActionPlanBody p').length,
      rawText: document.getElementById('mktActionPlanBody')?.innerText || '',
    })`);
    assert(planDom.headings >= 1, `Expected heading in #mktActionPlanBody, got: ${JSON.stringify(planDom)}`);
    assert(planDom.olItems >= 2, `Expected >=2 ordered list items in #mktActionPlanBody, got: ${JSON.stringify(planDom)}`);
    assert(planDom.headings + planDom.olItems + planDom.paragraphs >= 3, 'Market actionPlan must render into multiple separated DOM nodes');
    assert(!planDom.rawText.includes('\\n'), 'Market actionPlan must not render literal backslash-n');

    await cdp.evalJS(`(document.getElementById('btnMarketGeminiWeb').click(), document.getElementById('btnWebSrcGemini').click(), document.getElementById('geminiWebReplyInput').value = '### 大盤研判\\n- 守穩月線區間震盪。', document.getElementById('btnGeminiWebApplyReply').click(), true)`);
    assert(await cdp.evalJS(`document.getElementById('mktDecisionCard').innerText.includes('純文字匯入模式')`));
    assert.strictEqual(await cdp.evalJS(`window.TWStockVault.getBackupStatus().dirtyCount`), 0, 'Market AI diag must not increment dirtyCount');

    await cdp.evalJS(`(document.querySelector('[data-mkt-tab="news"]').click(), true)`);
    for (let i = 0; i < 40; i++) {
      if (await cdp.evalJS(`document.querySelectorAll('#mktNewsListContainer article').length >= 2`)) break;
      await sleep(100);
    }
    assert(await cdp.evalJS(`document.querySelectorAll('#mktNewsListContainer article').length >= 2`));
    await cdp.evalJS(`(document.querySelector('[data-mkt-news-cat="期貨美股"]').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.querySelectorAll('#mktNewsListContainer article').length`), 1);

    await cdp.evalJS(`(document.getElementById('btnModeStock').click(), true)`);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('marketViewRoot').classList.contains('hidden')`), true);
    assert.strictEqual(await cdp.evalJS(`document.getElementById('stockViewRoot').classList.contains('hidden')`), false);

    const v = getViolations(cdp.events);
    assert.strictEqual(v.runtimeErrors.length, 0, `Public market mode runtime errors: ${JSON.stringify(v.runtimeErrors)}`);
    assert.strictEqual(v.cspErrors.length, 0, `Public market mode CSP errors: ${JSON.stringify(v.cspErrors)}`);
    console.log('PART 1C PASSED: analysis.html?mode=market (3 indices, TX night, grid, 7 subcharts, local/web AI, news filter, 0 errors/CSP)');
  } finally {
    s3.cleanup();
  }

  // =========================================================================
  // PART 2: 中性外掛介面（window.TWStock.Plugins）公開契約驗證（無私有依賴）
  // =========================================================================
  {
    const s4 = await launchChrome('about:blank');
    try {
      const { cdp } = s4;
      await cdp.send('Network.setBlockedURLs', { urls: ['*plugins/local.bundle.js*'] });
      await cdp.send('Page.navigate', { url: indexUrl });
      for (let i = 0; i < 60; i++) {
        try {
          if (await cdp.evalJS(`location.href.includes('index.html') && document.readyState === 'complete' && Boolean(window.TWStock && window.TWStock.Plugins)`)) break;
        } catch (_) {}
        await sleep(150);
      }
      await dismissOnboardingIfVisible(cdp);
      const pluginOk = await cdp.evalJS(`(function(){
        const P = window.TWStock.Plugins;
        if (!P || typeof P.registerEntryCard !== 'function' || typeof P.getRegistered !== 'function') return false;
        P.registerEntryCard({ id: 'mock-ext', title: 'Mock Extension', description: 'Neutral smoke test', href: 'guide.html', icon: '🧩' });
        P.registerDockItem({ id: 'mock-dock', label: 'Mock Dock', href: 'guide.html', icon: 'puzzle' });
        P.registerGuideStep({ id: 'mock-step', badge: '測試', title: 'Mock Step', description: 'ok', bullets: ['item'] });
        const snap = P.getRegistered();
        const hasCard = (snap.entryCards || []).some((c) => c.id === 'mock-ext');
        const hasDock = (snap.dockItems || []).some((d) => d.id === 'mock-dock');
        const hasStep = (snap.guideSteps || []).some((s) => s.id === 'mock-step');
        const domCard = Boolean(document.querySelector('[data-entry-plugin-card="mock-ext"]'));
        return hasCard && hasDock && hasStep && domCard;
      })()`);
      assert.strictEqual(pluginOk, true, 'Neutral window.TWStock.Plugins contract check failed');
      const v = getViolations(cdp.events);
      assert.strictEqual(v.runtimeErrors.length, 0, `Neutral plugin check runtime errors: ${JSON.stringify(v.runtimeErrors)}`);
      assert.strictEqual(v.cspErrors.length, 0, `Neutral plugin check CSP errors: ${JSON.stringify(v.cspErrors)}`);
      console.log('PART 2 PASSED: neutral window.TWStock.Plugins API contract verified (0 private coupling, 0 errors/CSP)');
    } finally {
      s4.cleanup();
    }
  }

  console.log('ALL E2E SUITE TESTS PASSED!');
} finally {
  clearTimeout(safetyTimer);
}
