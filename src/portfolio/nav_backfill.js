import { todayLocalISO } from '../shared/format.js';
import {
  createPositionMachine,
  sortTransactionsChronological,
  calcLoanStateAtDate,
  normalizeLoans,
} from './engine.js';

export const HIST_PRICE_CACHE_KEY = 'tw_stock_hist_price_cache_v1';
export const AI_CFG_KEY = 'tw_stock_ai_config_v1';

export function shiftIsoDate(isoDate, deltaDays) {
  const ms = Date.parse(String(isoDate || '') + 'T00:00:00Z');
  if (!Number.isFinite(ms)) return isoDate;
  return new Date(ms + deltaDays * 86400000).toISOString().slice(0, 10);
}

export function hasWeekdayBetween(startIsoExclusive, endIsoInclusive) {
  const sMs = Date.parse(String(startIsoExclusive || '') + 'T00:00:00Z');
  const eMs = Date.parse(String(endIsoInclusive || '') + 'T00:00:00Z');
  if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) return false;
  const maxSteps = Math.min(14, Math.floor((eMs - sMs) / 86400000));
  for (let i = 1; i <= maxSteps; i++) {
    const dow = new Date(sMs + i * 86400000).getUTCDay();
    if (dow >= 1 && dow <= 5) return true;
  }
  return (eMs - sMs) / 86400000 > 14;
}

export function hashStringFnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function computeHistBackfillPlan(data, todayISO = todayLocalISO()) {
  const realSnaps = (data.navSnapshots || []).filter((s) => s && s.date && s.source !== 'tx_replay');
  if (realSnaps.some((s) => s.source === 'excel')) {
    return { needed: false, reason: 'excel_history' };
  }

  const histTxs = (data.transactions || []).filter((t) => t && t.date && t.date < todayISO);
  const histDts = (data.dayTrades || []).filter((d) => d && d.date && !d.linkedToLedger && d.date < todayISO);
  const histMps = (data.monthlyPayments || []).filter((m) => m && m.date && m.date < todayISO);
  const histCfs = (data.capitalFlows || []).filter((c) => c && c.date && c.date < todayISO);

  const histLoans = normalizeLoans(data.loanConfig).filter((l) => l.date && l.date < todayISO);

  const allDates = [];
  for (const t of histTxs) allDates.push(t.date);
  for (const d of histDts) allDates.push(d.date);
  for (const m of histMps) allDates.push(m.date);
  for (const c of histCfs) allDates.push(c.date);
  for (const l of histLoans) allDates.push(l.date);
  allDates.sort();
  if (!allDates.length) return { needed: false, reason: 'no_hist_events' };

  const minEventDate = allDates[0];
  const yesterdayISO = shiftIsoDate(todayISO, -1);
  if (minEventDate > yesterdayISO) return { needed: false, reason: 'only_today' };

  const fpPayload = JSON.stringify({
    bank: Number((data.loanConfig || {}).bankDisbursement) || 0,
    loans: normalizeLoans(data.loanConfig).map((l) => [l.id, l.date, l.principal, l.netCashIn, l.settledLoanId || '']),
    tx: [...histTxs]
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id || '').localeCompare(String(b.id || ''))))
      .map((t) => [t.date, t.code, t.type, Number(t.shares) || 0, Number(t.price) || 0, Number(t.netCashflow) || 0, Number(t.marginLoan) || 0, Number(t.shortMargin) || 0, Number(t.shortCollateral) || 0]),
    dt: [...histDts].map((d) => [d.date, d.code || '', Number(d.netPnl) || 0]).sort(),
    mp: [...histMps].map((m) => [m.date, m.loanId || '', Number(m.amount) || 0, m.balance ?? '']).sort(),
    cf: [...histCfs].map((c) => [c.date, c.type || '', Number(c.amount) || 0]).sort(),
  });
  const fingerprint = hashStringFnv1a(fpPayload);

  // 精算每檔標的實際持有日期區間（含現股／融資／融券），只補抓持有期間的收盤價
  const sortedTxs = sortTransactionsChronological(histTxs);
  const stockState = new Map();
  for (const tx of sortedTxs) {
    const code = String(tx.code || '').trim().toUpperCase();
    if (!code) continue;
    if (!stockState.has(code)) {
      stockState.set(code, { longShares: 0, shortShares: 0, startDate: null, lastHeldDate: null });
    }
    const st = stockState.get(code);
    const sh = Number(tx.shares) || 0;
    if (tx.type === '買進' || tx.type === '融資買進' || tx.type === '配股') {
      if (st.startDate === null) st.startDate = tx.date;
      st.longShares += sh;
      st.lastHeldDate = tx.date;
    } else if (tx.type === '賣出' || tx.type === '融資賣出') {
      st.longShares = Math.max(0, st.longShares - sh);
      st.lastHeldDate = tx.date;
      if (Math.abs(st.longShares) < 1e-6) st.longShares = 0;
    } else if (tx.type === '融券賣出') {
      if (st.startDate === null) st.startDate = tx.date;
      st.shortShares += sh;
      st.lastHeldDate = tx.date;
    } else if (tx.type === '融券買進') {
      st.shortShares = Math.max(0, st.shortShares - sh);
      st.lastHeldDate = tx.date;
      if (Math.abs(st.shortShares) < 1e-6) st.shortShares = 0;
    }
  }

  const stockWindows = {};
  for (const [code, st] of stockState.entries()) {
    if (!st.startDate) continue;
    const stillOpen = st.longShares > 1e-6 || st.shortShares > 1e-6;
    const endDate = stillOpen ? yesterdayISO : (st.lastHeldDate || st.startDate);
    stockWindows[code] = {
      startDate: shiftIsoDate(st.startDate, -7),
      endDate: endDate > yesterdayISO ? yesterdayISO : endDate,
    };
  }

  const existingHistSnaps = realSnaps.filter((s) => s.date < todayISO).sort((a, b) => (a.date < b.date ? -1 : 1));
  const earliestSnapDate = existingHistSnaps.length ? existingHistSnaps[0].date : null;
  const latestHistSnapDate = existingHistSnaps.length ? existingHistSnaps[existingHistSnaps.length - 1].date : null;
  const meta = data.histFillMeta || null;

  const oldestMovedEarlier = !earliestSnapDate || minEventDate < earliestSnapDate;
  const ledgerChanged = !meta || meta.fingerprint !== fingerprint;
  const hasGap =
    (!latestHistSnapDate || hasWeekdayBetween(latestHistSnapDate, yesterdayISO)) &&
    (!meta || meta.lastGapCheckDate !== todayISO);
  const needed = oldestMovedEarlier || ledgerChanged || hasGap;

  return {
    needed,
    reason: oldestMovedEarlier ? 'oldest_moved' : ledgerChanged ? 'ledger_changed' : hasGap ? 'missing_days' : 'up_to_date',
    minEventDate,
    maxFillDate: yesterdayISO,
    fingerprint,
    stockWindows,
    oldestMovedEarlier,
    ledgerChanged,
    hasGap,
  };
}

export function reconstructDailyNavSnapshots(data, priceHistoryByCode = {}, todayISO = todayLocalISO()) {
  const yesterdayISO = shiftIsoDate(todayISO, -1);
  const existingReal = (data.navSnapshots || []).filter(
    (s) => s && s.date && s.source !== 'hist_fill' && s.source !== 'tx_replay'
  );
  const realDateSet = new Set(existingReal.map((s) => s.date));

  const eventDateSet = new Set();
  for (const tx of data.transactions || []) {
    if (tx && tx.date && tx.date < todayISO) eventDateSet.add(tx.date);
  }
  for (const dt of data.dayTrades || []) {
    if (dt && dt.date && !dt.linkedToLedger && dt.date < todayISO) eventDateSet.add(dt.date);
  }
  for (const mp of data.monthlyPayments || []) {
    if (mp && mp.date && mp.date < todayISO) eventDateSet.add(mp.date);
  }
  for (const cf of data.capitalFlows || []) {
    if (cf && cf.date && cf.date < todayISO) eventDateSet.add(cf.date);
  }
  for (const l of normalizeLoans(data.loanConfig)) {
    if (l.date && l.date < todayISO) eventDateSet.add(l.date);
  }
  const sortedEvents = Array.from(eventDateSet).sort();
  if (!sortedEvents.length) {
    return {
      mergedSnapshots: [...existingReal].sort((a, b) => (a.date < b.date ? -1 : 1)),
      addedCount: 0,
      filledFrom: '',
      filledTo: '',
    };
  }
  const minEventDate = sortedEvents[0];

  const tradingDateSet = new Set();
  for (const code of Object.keys(priceHistoryByCode || {})) {
    const map = priceHistoryByCode[code] || {};
    for (const d of Object.keys(map)) {
      if (d >= minEventDate && d <= yesterdayISO) tradingDateSet.add(d);
    }
  }

  const timelineSet = new Set([...eventDateSet, ...tradingDateSet]);
  const timeline = Array.from(timelineSet)
    .filter((d) => d >= minEventDate && d <= yesterdayISO)
    .sort();

  const stockMeta = new Map(
    (data.stocks || []).map((st) => [
      String(st.code || '').trim().toUpperCase(),
      {
        isEtf: st.category === 'ETF' || String(st.code || '').startsWith('00'),
        fallbackPrice: Number(st.currentPrice) || 0,
      },
    ])
  );
  const txByDate = new Map();
  for (const tx of data.transactions || []) {
    if (!tx || !tx.date || tx.date >= todayISO) continue;
    if (!txByDate.has(tx.date)) txByDate.set(tx.date, []);
    txByDate.get(tx.date).push(tx);
  }
  const dtByDate = new Map();
  for (const dt of data.dayTrades || []) {
    if (!dt || !dt.date || dt.linkedToLedger || dt.date >= todayISO) continue;
    if (!dtByDate.has(dt.date)) dtByDate.set(dt.date, []);
    dtByDate.get(dt.date).push(dt);
  }
  const cfByDate = new Map();
  for (const cf of data.capitalFlows || []) {
    if (!cf || !cf.date || cf.date >= todayISO) continue;
    if (!cfByDate.has(cf.date)) cfByDate.set(cf.date, []);
    cfByDate.get(cf.date).push(cf);
  }

  // 預載每檔標的於 minEventDate 之前最近一筆收盤價（防止第一筆交易日剛好休市）
  const priorCloseByCode = new Map();
  for (const [code, map] of Object.entries(priceHistoryByCode || {})) {
    let bestD = '';
    let bestP = 0;
    for (const [d, p] of Object.entries(map || {})) {
      if (d <= minEventDate && d > bestD && Number(p) > 0) {
        bestD = d;
        bestP = Number(p);
      }
    }
    if (bestP > 0) priorCloseByCode.set(code, bestP);
  }

  const machines = new Map();
  const lastMktPrice = new Map(priorCloseByCode);
  const getM = (code) => {
    if (!machines.has(code)) machines.set(code, createPositionMachine('avg'));
    return machines.get(code);
  };

  let unlinkedDayTradePnl = 0;
  let cumCapitalIn = 0;
  const generated = [];

  for (const d of timeline) {
    const dayTxs = sortTransactionsChronological(txByDate.get(d) || []);
    for (const tx of dayTxs) {
      const code = String(tx.code || '').trim().toUpperCase();
      if (!code) continue;
      getM(code).applyTx(tx);
    }

    for (const dt of dtByDate.get(d) || []) {
      unlinkedDayTradePnl += Number(dt.netPnl) || 0;
    }
    for (const cf of cfByDate.get(d) || []) {
      const amt = Number(cf.amount) || 0;
      cumCapitalIn += cf.type === '出金' ? -Math.abs(amt) : Math.abs(amt);
    }

    // 同步更新當日收盤市價並計算持股淨權益
    let totalBuyCost = 0;
    let totalSellAndDiv = 0;
    let totalStockValue = 0;
    for (const [code, m] of machines.entries()) {
      const st = m.state;
      totalBuyCost += st.totalBuyCost;
      totalSellAndDiv += st.totalSellProceeds;
      const mktP = Number((priceHistoryByCode[code] || {})[d]);
      if (Number.isFinite(mktP) && mktP > 0) lastMktPrice.set(code, mktP);
      const hasPos = st.spotShares > 1e-6 || st.marginShares > 1e-6 || st.shortShares > 1e-6;
      if (!hasPos) continue;
      const meta = stockMeta.get(code) || { isEtf: code.startsWith('00'), fallbackPrice: 0 };
      const longShares = st.spotShares + st.marginShares;
      const px =
        (lastMktPrice.get(code) || 0) > 0
          ? lastMktPrice.get(code)
          : st.lastPrice > 0
          ? st.lastPrice
          : longShares > 0 && (st.spotCostBasis + st.marginFullCost) > 0
          ? (st.spotCostBasis + st.marginFullCost) / longShares
          : meta.fallbackPrice;
      if (px > 0) {
        totalStockValue += m.estimateEquityAtPrice(px, meta.isEtf, d).marketValue;
      }
    }

    if (!realDateSet.has(d)) {
      const loanState = calcLoanStateAtDate(data, d);
      const cashBalance = loanState.disbursedCash - loanState.totalBankPayments - totalBuyCost + totalSellAndDiv + unlinkedDayTradePnl;
      const totalNav = Math.round((cashBalance + cumCapitalIn + totalStockValue) * 100) / 100;
      const netProfit = Math.round((totalNav - loanState.totalLoanBalance - cumCapitalIn) * 100) / 100;
      generated.push({
        date: d,
        totalNav,
        loanBalance: Math.round(loanState.totalLoanBalance * 100) / 100,
        netProfit,
        weeklyDelta: 0,
        capitalInAtDate: cumCapitalIn,
        source: 'hist_fill',
      });
    }
  }

  const merged = [...generated, ...existingReal].sort((a, b) => (a.date < b.date ? -1 : 1));
  for (let i = 0; i < merged.length; i++) {
    if (merged[i].source === 'hist_fill') {
      merged[i].weeklyDelta =
        i > 0 ? Math.round(((Number(merged[i].totalNav) || 0) - (Number(merged[i - 1].totalNav) || 0)) * 100) / 100 : 0;
    }
  }
  return {
    mergedSnapshots: merged,
    addedCount: generated.length,
    filledFrom: generated.length ? generated[0].date : '',
    filledTo: generated.length ? generated[generated.length - 1].date : '',
  };
}

export function createNavBackfillController(ctx) {
  let isBackfillingHist = false;
  let pendingBackfillReason = '';
  let backfillDebounceTimer = null;

  function getFinmindTokenFromVault() {
    try {
      const Vault = ctx.getVault();
      if (!Vault || !Vault.isUnlocked()) return '';
      const sessObj = Vault.getSessionSecret ? Vault.getSessionSecret('ai_keys') : null;
      if (sessObj && sessObj.finmindToken) return String(sessObj.finmindToken).trim();
      const raw = Vault.getItem(AI_CFG_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      return obj && obj.finmindToken ? String(obj.finmindToken).trim() : '';
    } catch (_) {
      return '';
    }
  }

  async function fetchFinmindDailyClose(code, startDate, endDate, token = '') {
    const demo = globalThis.TWStockDemo;
    if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
      return demo.getHistCloseSeries(code, startDate, endDate);
    }
    const params = new URLSearchParams({
      dataset: 'TaiwanStockPrice',
      data_id: code,
      start_date: startDate,
      end_date: endDate,
    });
    if (token) params.set('token', token);
    const url = `https://api.finmindtrade.com/api/v4/data?${params.toString()}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (resp.status === 402 || resp.status === 429) {
        const err = new Error(`FinMind HTTP ${resp.status}`);
        err.rateLimited = true;
        throw err;
      }
      if (!resp.ok) throw new Error(`FinMind HTTP ${resp.status}`);
      const json = await resp.json();
      if (json && Number(json.status) === 402) {
        const err = new Error('FinMind rate limited');
        err.rateLimited = true;
        throw err;
      }
      const rows = Array.isArray(json && json.data) ? json.data : [];
      const out = {};
      for (const r of rows) {
        const d = String(r.date || '').slice(0, 10);
        const c = Number(r.close);
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(c) && c > 0) {
          out[d] = c;
        }
      }
      return out;
    } finally {
      clearTimeout(timer);
    }
  }

  function scheduleAutoHistBackfill(reason = 'ledger_change') {
    if (backfillDebounceTimer) clearTimeout(backfillDebounceTimer);
    backfillDebounceTimer = setTimeout(() => {
      backfillDebounceTimer = null;
      maybeAutoBackfillHistoricalNav(reason);
    }, 450);
  }

  async function maybeAutoBackfillHistoricalNav(reason = 'boot') {
    const demo = globalThis.TWStockDemo;
    if (demo && typeof demo.isActive === 'function' && demo.isActive()) return;
    const Vault = ctx.getVault();
    if (!Vault || !Vault.isUnlocked()) return;
    const appData = ctx.getAppData();
    if (!appData) return;
    const today = todayLocalISO();
    const plan = computeHistBackfillPlan(appData, today);
    if (!plan.needed) return;

    if (isBackfillingHist) {
      pendingBackfillReason = reason;
      return;
    }
    isBackfillingHist = true;

    try {
      const token = getFinmindTokenFromVault();
      const priceCache = ctx.readVaultJsonSafe(HIST_PRICE_CACHE_KEY, {});
      const windows = { ...plan.stockWindows };
      const codes = Object.keys(windows);
      if (codes.length === 0) {
        windows.TAIEX = { startDate: plan.minEventDate, endDate: plan.maxFillDate };
      }

      const fetchJobs = [];
      for (const [code, win] of Object.entries(windows)) {
        const cached = priceCache[code];
        const covered =
          cached &&
          cached.minDate &&
          cached.maxDate &&
          cached.minDate <= win.startDate &&
          cached.maxDate >= win.endDate;
        if (!covered) {
          const reqStart = cached && cached.minDate && cached.minDate < win.startDate ? cached.minDate : win.startDate;
          const reqEnd = cached && cached.maxDate && cached.maxDate > win.endDate ? cached.maxDate : win.endDate;
          fetchJobs.push({ code, startDate: reqStart, endDate: reqEnd });
        }
      }

      let fetchedSuccessCount = 0;
      let rateLimited = false;
      let networkFailedAll = fetchJobs.length > 0;
      const CONCURRENCY = 3;
      let cursor = 0;

      const worker = async () => {
        while (cursor < fetchJobs.length && !rateLimited && Vault.isUnlocked()) {
          const job = fetchJobs[cursor++];
          try {
            const map = await fetchFinmindDailyClose(job.code, job.startDate, job.endDate, token);
            networkFailedAll = false;
            const prevPrices = (priceCache[job.code] && priceCache[job.code].prices) || {};
            const mergedPrices = { ...prevPrices, ...map };
            priceCache[job.code] = {
              minDate: job.startDate,
              maxDate: job.endDate,
              prices: mergedPrices,
              updatedAt: today,
            };
            if (Object.keys(map).length > 0) fetchedSuccessCount++;
          } catch (err) {
            if (err && err.rateLimited) {
              rateLimited = true;
              networkFailedAll = false;
            }
          }
        }
      };

      if (fetchJobs.length > 0) {
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, fetchJobs.length) }, () => worker()));
        if (!Vault.isUnlocked()) return;
        if (fetchedSuccessCount > 0) {
          ctx.writeVaultJsonSafe(HIST_PRICE_CACHE_KEY, priceCache);
        }
      } else {
        networkFailedAll = false;
      }

      // 若離線導致所有外部請求全敗且快取也無任何歷史價，靜默保留現有 tx_replay 曲線不異動資料
      const priceHistoryByCode = {};
      let totalPriceDays = 0;
      for (const code of Object.keys(windows)) {
        const p = (priceCache[code] && priceCache[code].prices) || {};
        const cnt = Object.keys(p).length;
        if (cnt > 0) {
          priceHistoryByCode[code] = p;
          totalPriceDays += cnt;
        }
      }
      if (networkFailedAll && totalPriceDays === 0) return;

      if (!Vault.isUnlocked()) return;
      const latestAppData = ctx.getAppData();
      const res = reconstructDailyNavSnapshots(latestAppData, priceHistoryByCode, today);
      latestAppData.navSnapshots = res.mergedSnapshots;
      latestAppData.histFillMeta = {
        fingerprint: plan.fingerprint,
        minEventDate: plan.minEventDate,
        lastGapCheckDate: rateLimited ? (latestAppData.histFillMeta && latestAppData.histFillMeta.lastGapCheckDate) || '' : today,
        updatedAt: new Date().toISOString(),
      };
      ctx.saveState(
        '自動回補歷史每日淨值',
        `自動補齊 ${res.filledFrom || plan.minEventDate}～${res.filledTo || plan.maxFillDate} 共 ${res.addedCount} 個交易日歷史淨值`,
        { skipBackfillTrigger: true }
      );
      ctx.recomputeAndRenderAll();
      if (res.addedCount > 0) {
        ctx.showToast(
          `📈 已自動回補 ${res.filledFrom}～${res.filledTo} 共 ${res.addedCount} 個交易日歷史淨值走勢${rateLimited ? '（部分標的待下次開啟續補）' : ''}`,
          rateLimited ? 'warn' : 'success'
        );
      }
    } finally {
      isBackfillingHist = false;
      if (pendingBackfillReason) {
        const nextReason = pendingBackfillReason;
        pendingBackfillReason = '';
        scheduleAutoHistBackfill(nextReason);
      }
    }
  }

  return {
    scheduleAutoHistBackfill,
    maybeAutoBackfillHistoricalNav,
    fetchFinmindDailyClose,
    getFinmindTokenFromVault,
  };
}
