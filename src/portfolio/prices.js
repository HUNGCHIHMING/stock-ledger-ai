import { todayLocalISO } from './engine.js';
import { registerDynamicStocks, exportCompactDict, isEligibleSymbolCode } from '../shared/tw_stocks_dict.js';

export async function fetchWithTimeout(url, ms = 9000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.text();
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchJsonDirectWithValidator(
  targetUrl,
  validator = (j) => Array.isArray(j) && j.length > 0,
  timeoutMs = 8000
) {
  const text = await fetchWithTimeout(targetUrl, timeoutMs);
  const json = JSON.parse(text);
  if (validator(json)) return { data: json, source: '直連官方' };
  throw new Error('官方端點回傳格式不符或尚無資料');
}

export { fetchJsonDirectWithValidator as fetchJsonWithProxyFallback };

const VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
const MAX_OFFLINE_PRICE_FILE_BYTES = 15 * 1024 * 1024;
function safeJsonReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
  return value;
}

export function parseTwseMisPrice(row) {
  if (!row) return NaN;
  const z = parseFloat(String(row.z || '').replace(/,/g, ''));
  if (Number.isFinite(z) && z > 0) return z;
  for (const field of [row.b, row.a]) {
    if (!field || field === '-') continue;
    const first = String(field)
      .split('_')
      .map((v) => parseFloat(String(v).replace(/,/g, '')))
      .find((n) => Number.isFinite(n) && n > 0);
    if (Number.isFinite(first) && first > 0) return first;
  }
  const y = parseFloat(String(row.y || '').replace(/,/g, ''));
  return Number.isFinite(y) && y > 0 ? y : NaN;
}

export function parseCsvLine(line) {
  const res = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === ',' && !inQuotes) {
      res.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  res.push(cur.trim());
  return res;
}

export async function fetchPricesFromCnyes(stocks) {
  const out = new Map();
  const prevMap = new Map();
  const validStocks = stocks.filter((s) => s && VALID_STOCK_CODE_RE.test(String(s.code || '').trim().toUpperCase()));
  if (!validStocks.length) return { map: out, prevMap, channel: '' };
  const symbols = validStocks.map((s) => `TWS:${encodeURIComponent(String(s.code).trim().toUpperCase())}:STOCK`).join(',');
  const url = `https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${symbols}`;
  const res = await fetchJsonDirectWithValidator(
    url,
    (j) => j && Array.isArray(j.data) && j.data.length > 0,
    7000
  );
  for (const row of res.data.data) {
    const sym = String(row['0'] || '');
    const code = sym.includes(':') ? sym.split(':')[1].trim() : sym.trim();
    const last = parseFloat(row['6']);
    const prevClose = parseFloat(row['21']);
    const p = Number.isFinite(last) && last > 0 ? last : prevClose;
    if (code && Number.isFinite(p) && p > 0) {
      out.set(code, p);
      if (Number.isFinite(prevClose) && prevClose > 0) prevMap.set(code, prevClose);
    }
  }
  return { map: out, prevMap, channel: res.source };
}

export async function fetchPricesFromTwseMis(stocks) {
  const out = new Map();
  const prevMap = new Map();
  if (!stocks.length) return { map: out, prevMap, channel: '' };
  const exCh = stocks.map((s) => `${s.market === 'TPEx' ? 'otc' : 'tse'}_${s.code}.tw`).join('|');
  const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(exCh)}&json=1&delay=0`;
  const res = await fetchJsonDirectWithValidator(
    url,
    (j) => j && Array.isArray(j.msgArray) && j.msgArray.length > 0,
    8000
  );
  for (const row of res.data.msgArray) {
    const code = String(row.c || '').trim();
    const p = parseTwseMisPrice(row);
    const y = parseFloat(String(row.y || '').replace(/,/g, ''));
    if (code && Number.isFinite(p) && p > 0) {
      out.set(code, p);
      if (Number.isFinite(y) && y > 0) prevMap.set(code, y);
    }
  }
  return { map: out, prevMap, channel: res.source };
}

export async function fetchPricesFromYahoo(stocks) {
  const out = new Map();
  const prevMap = new Map();
  if (!stocks.length) return { map: out, prevMap, channel: '' };
  const channels = new Set();
  const tasks = stocks.map(async (st) => {
    const primary = st.market === 'TPEx' ? 'TWO' : 'TW';
    const secondary = primary === 'TW' ? 'TWO' : 'TW';
    for (const suffix of [primary, secondary]) {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(st.code)}.${suffix}?interval=1d&range=5d`;
        const res = await fetchJsonDirectWithValidator(
          url,
          (j) => j && j.chart && Array.isArray(j.chart.result) && j.chart.result.length > 0,
          7000
        );
        const meta = res.data.chart.result[0]?.meta || {};
        const p = parseFloat(meta.regularMarketPrice || meta.previousClose || meta.chartPreviousClose);
        const pc = parseFloat(meta.chartPreviousClose || meta.previousClose);
        if (Number.isFinite(p) && p > 0) {
          out.set(st.code, p);
          if (Number.isFinite(pc) && pc > 0) prevMap.set(st.code, pc);
          channels.add(res.source);
          return;
        }
      } catch (_) {}
    }
  });
  await Promise.allSettled(tasks);
  return { map: out, prevMap, channel: Array.from(channels).join('/') || '直連' };
}

export function createPricesManager(ctx) {
  let isFetchingPrices = false;
  let pendingFetchOpts = null;
  let pendingResolvers = [];
  const fetchers = (ctx && ctx.priceFetchers) || {};
  const fetchCnyes = fetchers.cnyes || fetchPricesFromCnyes;
  const fetchTwseMis = fetchers.twseMis || fetchPricesFromTwseMis;
  const fetchYahoo = fetchers.yahoo || fetchPricesFromYahoo;
  const fetchEodJson = fetchers.fetchJsonDirectWithValidator || fetchJsonDirectWithValidator;

  function setPriceSyncBanner(visible, text = '') {
    if (typeof document === 'undefined') return;
    const banner = document.getElementById('dashboardPriceSyncBanner');
    if (!banner) return;
    const textEl = document.getElementById('dashboardPriceSyncText');
    if (visible) {
      if (textEl && text) textEl.textContent = text;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  function applyPriceMap(priceMap, sourceLabel, prevCloseMap = null, opts = {}) {
    const autoSnapshot = opts.autoSnapshot !== false;
    const isAuto = Boolean(opts.isAuto);
    const forceSnapshot = Boolean(opts.forceSnapshot);
    const appData = ctx.getAppData();
    const { fmtInt, fmtSigned } = ctx;
    let updated = 0;
    let changed = false;
    const today = todayLocalISO();
    for (const st of appData.stocks) {
      const p = priceMap.get(st.code);
      if (Number.isFinite(p) && p > 0) {
        if (Math.abs((Number(st.currentPrice) || 0) - p) > 1e-6) changed = true;
        st.currentPrice = p;
        if (prevCloseMap && prevCloseMap.has(st.code)) {
          const pc = prevCloseMap.get(st.code);
          if (Number.isFinite(pc) && pc > 0) {
            if (Math.abs((Number(st.prevClose) || 0) - pc) > 1e-6 || st.prevCloseDate !== today) changed = true;
            st.prevClose = pc;
            st.prevCloseDate = today;
          }
        }
        updated++;
      }
    }
    if (updated > 0) {
      const hasTodaySnap = appData.navSnapshots.some((x) => x.date === today);
      if (isAuto && !forceSnapshot && !changed && hasTodaySnap) {
        ctx.recomputeAndRenderAll();
        return { updated, changed: false, snapshotted: false, snap: appData.navSnapshots.find((x) => x.date === today) || null };
      }
      let snapInfo = null;
      if (autoSnapshot) {
        snapInfo = ctx.storage.upsertTodayNavSnapshotData(isAuto ? 'auto_price' : 'price_sync');
        ctx.saveState('更新股價並快照');
      } else {
        ctx.saveState('更新收盤價');
      }
      ctx.recomputeAndRenderAll();
      return { updated, changed, snapshotted: Boolean(snapInfo), snap: snapInfo ? snapInfo.snap : null };
    }
    return { updated: 0, changed: false, snapshotted: false, snap: null };
  }

  async function handleFetchLatestPrices(opts = {}) {
    const isPlainOpts = Boolean(opts && typeof opts === 'object' && !(typeof Event !== 'undefined' && opts instanceof Event));
    const isAuto = Boolean(isPlainOpts && opts.auto);
    const forceSnapshot = Boolean(isPlainOpts && opts.forceSnapshot);
    const warnOnFail = Boolean(isPlainOpts && opts.warnOnFail);
    const Vault = ctx.getVault();
    if (!Vault || !Vault.isUnlocked()) {
      return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
    }

    if (isFetchingPrices) {
      pendingFetchOpts = pendingFetchOpts
        ? {
            auto: Boolean(pendingFetchOpts.auto && isAuto),
            forceSnapshot: Boolean(pendingFetchOpts.forceSnapshot || forceSnapshot),
            warnOnFail: Boolean(pendingFetchOpts.warnOnFail || warnOnFail),
          }
        : { auto: isAuto, forceSnapshot, warnOnFail };
      return new Promise((resolve) => {
        pendingResolvers.push(resolve);
      });
    }

    const btn = typeof document !== 'undefined' ? document.getElementById('btnFetchPrices') : null;
    const appData = ctx.getAppData();
    const latestSummary = ctx.getLatestSummary();
    const holdingCodes = new Set(
      ((latestSummary && latestSummary.stockMetrics) || [])
        .filter((m) => m.hasPosition || m.shares > 0 || (m.shortShares || 0) > 0)
        .map((m) => m.code)
    );
    const maybeRefreshEmptySnap = () => {
      if (forceSnapshot && appData.navSnapshots.some((x) => x.date === todayLocalISO())) {
        const snapInfo = ctx.storage.upsertTodayNavSnapshotData('auto_price');
        ctx.saveState('更新股價並快照');
        ctx.recomputeAndRenderAll();
        return { updated: 0, changed: false, snapshotted: true, snap: snapInfo ? snapInfo.snap : null, skipped: true, failed: false };
      }
      return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
    };
    if (isAuto && holdingCodes.size === 0) {
      return maybeRefreshEmptySnap();
    }

    const targetStocks = holdingCodes.size > 0
      ? appData.stocks.filter((s) => holdingCodes.has(s.code))
      : [...appData.stocks];
    if (!targetStocks.length) {
      return maybeRefreshEmptySnap();
    }

    const demo = globalThis.TWStockDemo;
    if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
      const rDemo = demo.getLatestPrices(targetStocks);
      const applied = applyPriceMap(rDemo.map, '示範模擬收盤價', rDemo.prevMap, { autoSnapshot: true, isAuto, forceSnapshot });
      if (!isAuto && typeof ctx.showToast === 'function') {
        ctx.showToast('示範模式：已套用內建模擬收盤價（正式離線版支援即時報價）。', 'info');
      }
      return { ...applied, skipped: false, failed: false };
    }

    isFetchingPrices = true;
    const origHtml = btn ? btn.innerHTML : '';
    if (btn) btn.disabled = true;
    const setStatus = (btnText, bannerText) => {
      if (btn) btn.textContent = btnText;
      setPriceSyncBanner(true, bannerText);
    };
    setPriceSyncBanner(true, '正在抓取最新行情並重算總覽…');

    let result = { updated: 0, changed: false, snapshotted: false, snap: null, skipped: false, failed: false };
    try {
      const priceMap = new Map();
      const prevCloseMap = new Map();
      const layerLogs = [];
      const mergeHits = (resMap, resPrevMap, label) => {
        let hit = 0;
        for (const st of targetStocks) {
          if (!priceMap.has(st.code) && resMap.has(st.code)) {
            priceMap.set(st.code, resMap.get(st.code));
            if (resPrevMap && resPrevMap.has(st.code)) {
              prevCloseMap.set(st.code, resPrevMap.get(st.code));
            }
            hit++;
          }
        }
        if (hit > 0) layerLogs.push(`${label} ${hit}檔`);
      };
      const remaining = () => targetStocks.filter((s) => !priceMap.has(s.code));

      // 第 1 層：鉅亨網即時報價（瀏覽器通常可直接連線）
      if (remaining().length > 0) {
        setStatus(
          isAuto ? '⏳ 自動更新股價 [1/3]...' : '⏳ [1/3] 鉅亨網即時報價...',
          '正在抓取最新行情並重算總覽（[1/3] 鉅亨網即時報價）…'
        );
        try {
          const r1 = await fetchCnyes(remaining());
          mergeHits(r1.map, r1.prevMap, '鉅亨網');
        } catch (_) {}
      }

      // 第 2 層：TWSE MIS 官方即時行情（13:30 立即更新）
      if (remaining().length > 0) {
        setStatus(
          isAuto ? '⏳ 自動更新股價 [2/3]...' : '⏳ [2/3] TWSE MIS 官方即時...',
          '正在抓取最新行情並重算總覽（[2/3] TWSE MIS 官方即時）…'
        );
        try {
          const r2 = await fetchTwseMis(remaining());
          mergeHits(r2.map, r2.prevMap, 'TWSE MIS');
        } catch (_) {}
      }

      // 第 3 層：Yahoo Finance v8 逐檔備援
      if (remaining().length > 0) {
        setStatus(
          isAuto ? '⏳ 自動更新股價 [3/3]...' : '⏳ [3/3] Yahoo Finance 補抓...',
          '正在抓取最新行情並重算總覽（[3/3] Yahoo Finance 補抓）…'
        );
        try {
          const r3 = await fetchYahoo(remaining());
          mergeHits(r3.map, r3.prevMap, 'Yahoo');
        } catch (_) {}
      }

      // 第 4 層（最終備援）：TWSE/TPEx 盤後全市場批次檔
      if (remaining().length > 0) {
        setStatus('⏳ 盤後官方收盤檔備援...', '正在抓取最新行情並重算總覽（盤後官方收盤檔備援）…');
        const twseUrl = 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
        const tpexUrl = 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';
        const [twseRes, tpexRes] = await Promise.allSettled([
          fetchEodJson(twseUrl),
          fetchEodJson(tpexUrl),
        ]);
        const eodMap = new Map();
        const learnedEntries = [];
        if (twseRes.status === 'fulfilled') {
          for (const row of twseRes.value.data) {
            const code = String(row.Code || '').trim();
            const name = String(row.Name || '').trim();
            const close = parseFloat(String(row.ClosingPrice || '').replace(/,/g, ''));
            if (code && Number.isFinite(close) && close > 0) eodMap.set(code, close);
            if (code && name && (/^\d{4}$/.test(code) || /^00\d{3,4}[A-Z]?$/.test(code))) {
              learnedEntries.push({ code, name, market: 'TWSE', category: code.startsWith('00') ? 'ETF' : '個股' });
            }
          }
        }
        if (tpexRes.status === 'fulfilled') {
          for (const row of tpexRes.value.data) {
            const code = String(row.SecuritiesCompanyCode || '').trim();
            const name = String(row.CompanyName || '').trim();
            const close = parseFloat(String(row.Close || '').replace(/,/g, ''));
            if (code && Number.isFinite(close) && close > 0) eodMap.set(code, close);
            if (code && name && (/^\d{4}$/.test(code) || /^00\d{3,4}[A-Z]?$/.test(code))) {
              learnedEntries.push({ code, name, market: 'TPEx', category: code.startsWith('00') ? 'ETF' : '個股' });
            }
          }
        }
        if (learnedEntries.length > 0) {
          registerDynamicStocks(learnedEntries, true);
          ctx.writeVaultJsonSafe('tw_stock_symbol_dict_v1', {
            updatedAt: todayLocalISO(),
            count: learnedEntries.length,
            compact: exportCompactDict(),
          });
        }
        mergeHits(eodMap, null, '官方盤後檔');
      }

      if (!Vault.isUnlocked()) {
        return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
      }
      const sourceSummary = layerLogs.join(' + ') || '即時報價';
      const res = applyPriceMap(priceMap, sourceSummary, prevCloseMap, { autoSnapshot: true, isAuto, forceSnapshot });
      const missed = remaining();
      result = { ...res, skipped: false, failed: false, missedCount: missed.length };
      if (res.updated > 0 && missed.length === 0) {
        if (res.snapshotted && res.snap) {
          ctx.showToast(
            `${isAuto ? '已自動' : '已'}更新 ${res.updated} 檔庫存股價並完成今日快照（淨值 $${ctx.fmtInt(res.snap.totalNav)}｜${sourceSummary}）`,
            'success'
          );
        } else if (!isAuto) {
          ctx.showToast(`庫存 ${res.updated} 檔股價與今日淨值快照皆已是最新（${sourceSummary}）`, 'info');
        }
      } else if (res.updated > 0) {
        if (res.snapshotted || !isAuto) {
          ctx.showToast(
            `已更新 ${res.updated}/${targetStocks.length} 檔庫存股價${res.snap ? `並完成快照（$${ctx.fmtInt(res.snap.totalNav)}）` : ''}；未取得：${missed.map((s) => s.code).join(', ')}`,
            'warn'
          );
        }
      } else {
        throw new Error('三層即時與盤後皆未取得有效價格');
      }
    } catch (_) {
      result = { updated: 0, changed: false, snapshotted: false, snap: null, skipped: false, failed: true };
      if (!isAuto) {
        ctx.showToast(
          '線上自動抓價受網路或瀏覽器 CORS 限制，已開啟離線匯入區（亦可執行 update_prices.bat / update_prices.command / update_prices.sh / update_prices.py 直連即時抓價）',
          'warn'
        );
        ctx.switchTab('stocks');
        document.getElementById('offlineImportPanel')?.classList.remove('hidden');
      } else if (warnOnFail) {
        ctx.showToast(
          '交易資料已儲存，但即時行情更新失敗（可能離線或報價源受限），總覽目前顯示為成交價／舊收盤價，請稍後點擊「⚡ 更新股價並快照」。',
          'warn'
        );
      }
    } finally {
      isFetchingPrices = false;
      if (btn) {
        btn.disabled = false;
        btn.innerHTML = origHtml;
      }
      if (pendingFetchOpts) {
        const nextOpts = pendingFetchOpts;
        const waiters = pendingResolvers;
        pendingFetchOpts = null;
        pendingResolvers = [];
        handleFetchLatestPrices(nextOpts).then((nextRes) => {
          for (const resolve of waiters) resolve(nextRes);
        });
      } else {
        setPriceSyncBanner(false);
      }
    }
    return result;
  }

  async function handleOfflinePriceFiles(fileList) {
    const priceMap = new Map();
    const learnedEntries = [];
    for (const file of fileList) {
      if (Number(file.size) > MAX_OFFLINE_PRICE_FILE_BYTES) {
        ctx.showToast(`檔案「${file.name}」超過 15 MB 上限，已略過`, 'warn');
        continue;
      }
      const text = await file.text();
      const trimmed = text.trim();
      if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
        try {
          const json = JSON.parse(trimmed, safeJsonReviver);
          if (json && json.prices && typeof json.prices === 'object') {
            for (const [k, v] of Object.entries(json.prices)) {
              const p = parseFloat(v);
              if (Number.isFinite(p) && p > 0) priceMap.set(k.trim(), p);
            }
          } else if (Array.isArray(json)) {
            for (const row of json) {
              const code = String(row.Code || row.SecuritiesCompanyCode || row.code || '').trim().toUpperCase();
              const name = String(row.Name || row.CompanyName || row.name || '').trim();
              const close = parseFloat(String(row.ClosingPrice || row.Close || row.close || row.price || '').replace(/,/g, ''));
              if (code && Number.isFinite(close) && close > 0) priceMap.set(code, close);
              if (code && name && isEligibleSymbolCode(code)) {
                const mkt = row.SecuritiesCompanyCode || row.CompanyName ? 'TPEx' : 'TWSE';
                learnedEntries.push({ code, name, market: mkt, category: code.startsWith('00') ? 'ETF' : '個股' });
              }
            }
          }
          continue;
        } catch (_) {}
      }

      // CSV fallback (支援 TWSE / TPEx / 簡易 "代號,收盤價")
      const lines = trimmed.split(/\r?\n/);
      let codeIdx = -1;
      let nameIdx = -1;
      let closeIdx = -1;
      for (const line of lines) {
        if (!line.trim()) continue;
        const cols = parseCsvLine(line).map((c) => c.replace(/^"|"$/g, '').trim());
        if (codeIdx === -1) {
          const ci = cols.findIndex((c) => ['證券代號', '代號', 'Code', 'SecuritiesCompanyCode'].includes(c));
          const pi = cols.findIndex((c) => ['收盤價', '收盤', 'ClosingPrice', 'Close', '成交價'].includes(c));
          const ni = cols.findIndex((c) => ['證券名稱', '名稱', 'Name', 'CompanyName'].includes(c));
          if (ci !== -1 && pi !== -1) {
            codeIdx = ci;
            closeIdx = pi;
            nameIdx = ni;
            continue;
          }
        }
        const cVal = (codeIdx !== -1 ? cols[codeIdx] : cols[0] || '').replace(/^="?|"?$/g, '').trim().toUpperCase();
        const pRaw = (closeIdx !== -1 ? cols[closeIdx] : cols[1] || '').replace(/,/g, '');
        const pVal = parseFloat(pRaw);
        if (/^[0-9A-Z]{4,6}$/.test(cVal) && Number.isFinite(pVal) && pVal > 0) {
          priceMap.set(cVal, pVal);
          if (nameIdx !== -1 && cols[nameIdx] && isEligibleSymbolCode(cVal)) {
            const mkt = /tpex|otc|上櫃/i.test(file.name || '') ? 'TPEx' : 'TWSE';
            learnedEntries.push({ code: cVal, name: cols[nameIdx].trim(), market: mkt, category: cVal.startsWith('00') ? 'ETF' : '個股' });
          }
        }
      }
    }

    if (learnedEntries.length > 0) {
      registerDynamicStocks(learnedEntries, true);
      ctx.writeVaultJsonSafe('tw_stock_symbol_dict_v1', {
        updatedAt: todayLocalISO(),
        count: learnedEntries.length,
        compact: exportCompactDict(),
      });
    }

    const res = applyPriceMap(priceMap, '離線檔案匯入', null, { autoSnapshot: true, isAuto: false });
    if (res.updated > 0) {
      ctx.showToast(
        `離線匯入完成：共更新 ${res.updated} 檔收盤價${res.snap ? `並完成今日快照（$${ctx.fmtInt(res.snap.totalNav)}）` : ''}！`,
        'success'
      );
    } else {
      ctx.showToast('檔案中未解析到符合現有標的的收盤價，請確認格式。', 'warn');
    }
  }

  return {
    applyPriceMap,
    handleFetchLatestPrices,
    handleOfflinePriceFiles,
    isFetching: () => isFetchingPrices,
  };
}
