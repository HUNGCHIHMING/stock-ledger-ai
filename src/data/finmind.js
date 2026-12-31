import { todayLocalISO } from '../shared/format.js';
import { fetchYahooCandlesFallback } from './yahoo.js';

const CACHE_KEY = 'tw_stock_analysis_cache_v2';
const STOCK_MIN_HISTORY_DATE = '1960-01-01';
const STOCK_MAX_BACKFILL_CHUNKS = 15;
const stockHistoryMemCache = new Map();
const stockAdjEventsMemCache = new Map();

function createAbortError(message = '已取消抓取') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function isRateLimitSignal(status, msg = '') {
  if (status === 402 || status === 429) return true;
  return /rate\s*limit|too many requests|quota|上限|次數/i.test(String(msg || ''));
}

export function clearStockMemoryCaches(code = '') {
  if (code) {
    const clean = String(code).trim().toUpperCase();
    stockHistoryMemCache.delete(clean);
    stockAdjEventsMemCache.delete(clean);
    return;
  }
  stockHistoryMemCache.clear();
  stockAdjEventsMemCache.clear();
}

export function mergeCandlesChronological(existing, incoming) {
  const map = new Map();
  for (const bar of incoming || []) {
    if (!bar || !bar.time) continue;
    map.set(bar.time, { ...bar });
  }
  for (const bar of existing || []) {
    if (!bar || !bar.time) continue;
    const prev = map.get(bar.time);
    if (!prev) {
      map.set(bar.time, { ...bar });
      continue;
    }
    const merged = { ...prev, ...bar };
    if (!(Number.isFinite(Number(bar.close)) && Number(bar.close) > 0) && Number.isFinite(Number(prev.close)) && Number(prev.close) > 0) {
      merged.open = prev.open;
      merged.high = prev.high;
      merged.low = prev.low;
      merged.close = prev.close;
    }
    if ((bar.adjClose === undefined || bar.adjClose === null) && prev.adjClose !== undefined && prev.adjClose !== null) {
      merged.adjClose = prev.adjClose;
    }
    map.set(bar.time, merged);
  }
  return Array.from(map.values()).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

export function getRequiredHistoryStartDate(rangeKey, latestDate) {
  const key = String(rangeKey || '').trim().toUpperCase();
  if (key === 'ALL' || key === '全部') return 'ALL';
  if (!latestDate || !/^\d{4}-\d{2}-\d{2}$/.test(String(latestDate))) return null;
  if (key === '10Y') return shiftYearsISO(latestDate, -11);
  if (key === '5Y') return shiftYearsISO(latestDate, -6);
  if (key === '3Y') return shiftYearsISO(latestDate, -3);
  return null;
}

export function normalizeAdjustmentEvents({ dividendRows = [], reductionRows = [], splitRows = [] } = {}) {
  const byKey = new Map();

  for (const r of dividendRows || []) {
    if (!r || !r.date) continue;
    const date = String(r.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const before = Number(r.before_price);
    let ref = Number(r.after_price);
    if (!(Number.isFinite(ref) && ref > 0)) {
      ref = Number(r.reference_price);
    }
    if (!(Number.isFinite(ref) && ref > 0)) {
      const divVal = Number(r.stock_and_cache_dividend);
      if (Number.isFinite(before) && before > 0 && Number.isFinite(divVal) && divVal > 0) {
        ref = before - divVal;
      }
    }
    if (!(Number.isFinite(before) && before > 0 && Number.isFinite(ref) && ref > 0)) continue;
    const ratio = ref / before;
    if (!Number.isFinite(ratio) || ratio < 0.02 || ratio > 20 || Math.abs(ratio - 1) <= 1e-6) continue;
    byKey.set(`${date}|dividend`, {
      date,
      kind: 'dividend',
      ratio,
      detail: String(r.stock_or_cache_dividend || '除權息'),
    });
  }

  for (const r of reductionRows || []) {
    if (!r || !r.date) continue;
    const date = String(r.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const before = Number(r.ClosingPriceonTheLastTradingDay);
    const after = Number(r.PostReductionReferencePrice) || Number(r.OpeningReferencePrice);
    if (!(Number.isFinite(before) && before > 0 && Number.isFinite(after) && after > 0)) continue;
    const ratio = after / before;
    if (!Number.isFinite(ratio) || ratio < 0.05 || ratio > 50 || Math.abs(ratio - 1) <= 1e-6) continue;
    byKey.set(`${date}|reduction`, {
      date,
      kind: 'reduction',
      ratio,
      detail: String(r.ReasonforCapitalReduction || '減資'),
    });
  }

  for (const r of splitRows || []) {
    if (!r || !r.date) continue;
    const date = String(r.date).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const before = Number(r.before_price);
    const after = Number(r.after_price);
    if (!(Number.isFinite(before) && before > 0 && Number.isFinite(after) && after > 0)) continue;
    const ratio = after / before;
    if (!Number.isFinite(ratio) || ratio < 0.02 || ratio > 50 || Math.abs(ratio - 1) <= 1e-6) continue;
    byKey.set(`${date}|split`, {
      date,
      kind: 'split',
      ratio,
      detail: String(r.type || '分割'),
    });
  }

  return Array.from(byKey.values()).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind < b.kind ? -1 : 1));
}

function roundPrice2(val) {
  return Math.round(val * 100) / 100;
}

export function computeAdjustedCandles(candles, events = []) {
  if (!Array.isArray(candles) || candles.length === 0) return [];

  const hasEvents = Array.isArray(events) && events.length > 0;
  const last = candles[candles.length - 1];
  const adjCount = candles.reduce(
    (acc, bar) => acc + (bar && Number.isFinite(Number(bar.adjClose)) && Number(bar.adjClose) > 0 && Number.isFinite(Number(bar.close)) && Number(bar.close) > 0 ? 1 : 0),
    0
  );

  // Yahoo 備援路徑：無 FinMind 事件表但具備 adjClose 欄位時，依最新收盤價等比正規化（前還原）
  if (
    !hasEvents &&
    last &&
    Number.isFinite(Number(last.adjClose)) &&
    Number(last.adjClose) > 0 &&
    Number.isFinite(Number(last.close)) &&
    Number(last.close) > 0 &&
    adjCount >= Math.ceil(candles.length / 2)
  ) {
    const baseRatio = Number(last.adjClose) / Number(last.close);
    return candles.map((bar) => {
      const c = Number(bar.close);
      const a = Number(bar.adjClose);
      if (!(Number.isFinite(c) && c > 0 && Number.isFinite(a) && a > 0)) {
        return { ...bar };
      }
      const factor = a / c / baseRatio;
      const open = roundPrice2(Number(bar.open) * factor);
      const close = roundPrice2(c * factor);
      const highRaw = roundPrice2(Number(bar.high) * factor);
      const lowRaw = roundPrice2(Number(bar.low) * factor);
      return {
        ...bar,
        open,
        close,
        high: Math.max(highRaw, open, close),
        low: Math.min(lowRaw, open, close),
      };
    });
  }

  if (!hasEvents) {
    return candles.map((bar) => ({ ...bar }));
  }

  const earliest = candles[0].time;
  const latest = last.time;
  const descEvents = events
    .filter((ev) => ev && ev.date > earliest && ev.date <= latest && Number.isFinite(ev.ratio) && ev.ratio > 0)
    .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

  if (descEvents.length === 0) {
    return candles.map((bar) => ({ ...bar }));
  }

  const out = new Array(candles.length);
  let cumFactor = 1;
  let evIdx = 0;
  for (let i = candles.length - 1; i >= 0; i--) {
    const bar = candles[i];
    while (evIdx < descEvents.length && bar.time < descEvents[evIdx].date) {
      cumFactor *= descEvents[evIdx].ratio;
      evIdx++;
    }
    if (Math.abs(cumFactor - 1) <= 1e-8) {
      out[i] = { ...bar };
    } else {
      const open = roundPrice2(Number(bar.open) * cumFactor);
      const close = roundPrice2(Number(bar.close) * cumFactor);
      const highRaw = roundPrice2(Number(bar.high) * cumFactor);
      const lowRaw = roundPrice2(Number(bar.low) * cumFactor);
      out[i] = {
        ...bar,
        open,
        close,
        high: Math.max(highRaw, open, close),
        low: Math.min(lowRaw, open, close),
      };
    }
  }
  return out;
}

export function shiftDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function shiftYearsISO(iso, years) {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}

export function isEtfSymbol(code, industry = '') {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) return false;
  if (clean.startsWith('00')) return true;
  return /\bETF\b|指數股票型/i.test(String(industry || ''));
}

export async function fetchTextWithTimeout(url, ms = 12000, externalSignal = null) {
  if (externalSignal && externalSignal.aborted) {
    throw createAbortError();
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => {
    try {
      ctrl.abort(createAbortError());
    } catch (_) {}
  };
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort(new Error(`連線逾時 (${ms / 1000}s)`));
  }, ms);
  try {
    const resp = await globalThis.fetch(url, { signal: ctrl.signal });
    const txt = await resp.text();
    if (!resp.ok) {
      let msg = `HTTP ${resp.status}`;
      try {
        const j = JSON.parse(txt);
        if (j && j.msg) msg += `: ${j.msg}`;
      } catch (_) {}
      const err = new Error(msg);
      err.httpStatus = resp.status;
      if (isRateLimitSignal(resp.status, msg)) err.isRateLimit = true;
      throw err;
    }
    return txt;
  } catch (err) {
    if (externalSignal && externalSignal.aborted) {
      throw createAbortError();
    }
    if (timedOut) {
      throw new Error(`連線逾時 (${ms / 1000}s)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function redactTokenInText(text, token) {
  let s = String(text ?? '');
  if (token) {
    s = s.split(token).join('[REDACTED]');
    const enc = encodeURIComponent(token);
    if (enc && enc !== token) s = s.split(enc).join('[REDACTED]');
  }
  return s.replace(/([?&]token=)[^&\s"'<>]+/gi, '$1[REDACTED]');
}

export async function fetchFinMind(dataset, dataId, startDate, token, endDate = null, opts = {}) {
  let url = `https://api.finmindtrade.com/api/v4/data?dataset=${encodeURIComponent(dataset)}`;
  if (dataId) url += `&data_id=${encodeURIComponent(dataId)}`;
  if (startDate) url += `&start_date=${encodeURIComponent(startDate)}`;
  if (endDate) url += `&end_date=${encodeURIComponent(endDate)}`;
  if (token) url += `&token=${encodeURIComponent(token)}`;
  const timeoutMs = Number(opts && opts.timeoutMs) || 14000;
  const signal = (opts && opts.signal) || null;
  let rawText;
  try {
    rawText = await fetchTextWithTimeout(url, timeoutMs, signal);
  } catch (err) {
    const safeErr = new Error(redactTokenInText(err && err.message ? err.message : String(err), token));
    if (err && err.httpStatus !== undefined) safeErr.httpStatus = err.httpStatus;
    if (err && err.isRateLimit) safeErr.isRateLimit = true;
    if (err && err.name === 'AbortError') safeErr.name = 'AbortError';
    throw safeErr;
  }
  const json = JSON.parse(rawText);
  if (json && json.status && json.status !== 200) {
    const msg = redactTokenInText(json.msg || `FinMind API 狀態 ${json.status}`, token);
    const err = new Error(msg);
    err.httpStatus = json.status;
    if (isRateLimitSignal(json.status, msg)) err.isRateLimit = true;
    throw err;
  }
  return Array.isArray(json.data) ? json.data : [];
}

export function parseFinMindPrices(rows) {
  const out = [];
  for (const r of rows || []) {
    const c = Number(r.close);
    if (!r.date || !Number.isFinite(c) || c <= 0) continue;
    const o = Number(r.open);
    const h = Number(r.max);
    const l = Number(r.min);
    out.push({
      time: r.date,
      open: Number.isFinite(o) && o > 0 ? o : c,
      high: Number.isFinite(h) && h > 0 ? h : c,
      low: Number.isFinite(l) && l > 0 ? l : c,
      close: c,
      volume: Math.max(0, Number(r.Trading_Volume) || 0),
    });
  }
  out.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  // 去除重複日期
  const dedup = [];
  for (const bar of out) {
    if (dedup.length > 0 && dedup[dedup.length - 1].time === bar.time) {
      dedup[dedup.length - 1] = bar;
    } else {
      dedup.push(bar);
    }
  }
  return dedup;
}

// 解析大盤指數（TAIEX / TPEx）：volume 統一以「億元」計價，利於 5/20 均量與量能比一致運算
export function parseFinMindIndexPrices(rows) {
  const out = [];
  for (const r of rows || []) {
    const c = Number(r.close);
    if (!r.date || !Number.isFinite(c) || c <= 0) continue;
    const o = Number(r.open);
    const h = Number(r.max);
    const l = Number(r.min);
    const rawMoney = Number(r.Trading_money) || 0;
    const rawVol = Number(r.Trading_Volume) || 0;
    const amountYi = Math.round((rawMoney / 1e8) * 100) / 100;
    const spreadVal = Number(r.spread);
    out.push({
      time: r.date,
      open: Number.isFinite(o) && o > 0 ? o : c,
      high: Number.isFinite(h) && h > 0 ? h : c,
      low: Number.isFinite(l) && l > 0 ? l : c,
      close: c,
      volume: amountYi > 0 ? amountYi : rawVol,
      amountYi,
      rawVolume: rawVol,
      spread: Number.isFinite(spreadVal) ? spreadVal : null,
    });
  }
  out.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const dedup = [];
  for (const bar of out) {
    if (dedup.length > 0 && dedup[dedup.length - 1].time === bar.time) {
      dedup[dedup.length - 1] = bar;
    } else {
      dedup.push(bar);
    }
  }
  return dedup;
}

// 解析台指期近月主力連續（過濾跨月價差 '/' 與無成交列，依盤別挑當日成交量最大或最早到期合約）
export function parseFinMindFuturesTX(rows, session = 'position') {
  const byDate = new Map();
  for (const r of rows || []) {
    if (!r || !r.date) continue;
    if (session && r.trading_session !== session) continue;
    const cd = String(r.contract_date || '').trim();
    if (!cd || cd.includes('/')) continue;
    const c = Number(r.close);
    const o = Number(r.open);
    if (!Number.isFinite(c) || c <= 0 || !Number.isFinite(o) || o <= 0) continue;
    const h = Number(r.max);
    const l = Number(r.min);
    const vol = Math.max(0, Number(r.volume) || 0);
    const oi = Math.max(0, Number(r.open_interest) || 0);
    const candidate = {
      time: r.date,
      open: o,
      high: Number.isFinite(h) && h > 0 ? Math.max(h, o, c) : Math.max(o, c),
      low: Number.isFinite(l) && l > 0 ? Math.min(l, o, c) : Math.min(o, c),
      close: c,
      volume: vol,
      openInterest: oi,
      contractDate: cd,
    };
    const prev = byDate.get(r.date);
    if (!prev) {
      byDate.set(r.date, candidate);
    } else {
      // 優先選擇成交量較大之主力合約；若成交量相同則選較近月到期
      if (candidate.volume > prev.volume || (candidate.volume === prev.volume && candidate.contractDate < prev.contractDate)) {
        byDate.set(r.date, candidate);
      }
    }
  }
  return Array.from(byDate.values()).sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
}

// 解析大盤三大法人現貨買賣超金額（單位：億元）
export function parseMarketTotalInst(rows) {
  const byDate = new Map();
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  for (const r of rows || []) {
    if (!r || !r.date) continue;
    if (!byDate.has(r.date)) {
      byDate.set(r.date, {
        date: r.date,
        foreignBuy: 0,
        foreignSell: 0,
        trustBuy: 0,
        trustSell: 0,
        dealerBuy: 0,
        dealerSell: 0,
        rawTotalBuy: null,
        rawTotalSell: null,
      });
    }
    const entry = byDate.get(r.date);
    const buyYi = (Number(r.buy) || 0) / 1e8;
    const sellYi = (Number(r.sell) || 0) / 1e8;
    const nm = String(r.name || '');
    if (nm === 'total') {
      entry.rawTotalBuy = buyYi;
      entry.rawTotalSell = sellYi;
    } else if (nm.includes('Foreign')) {
      entry.foreignBuy += buyYi;
      entry.foreignSell += sellYi;
    } else if (nm.includes('Investment_Trust')) {
      entry.trustBuy += buyYi;
      entry.trustSell += sellYi;
    } else if (nm.includes('Dealer')) {
      entry.dealerBuy += buyYi;
      entry.dealerSell += sellYi;
    }
  }
  return Array.from(byDate.values())
    .map((x) => {
      const foreignBuy = round2(x.foreignBuy);
      const foreignSell = round2(x.foreignSell);
      const foreign = round2(foreignBuy - foreignSell);
      const trustBuy = round2(x.trustBuy);
      const trustSell = round2(x.trustSell);
      const trust = round2(trustBuy - trustSell);
      const dealerBuy = round2(x.dealerBuy);
      const dealerSell = round2(x.dealerSell);
      const dealer = round2(dealerBuy - dealerSell);
      const totalBuy = x.rawTotalBuy !== null ? round2(x.rawTotalBuy) : round2(foreignBuy + trustBuy + dealerBuy);
      const totalSell = x.rawTotalSell !== null ? round2(x.rawTotalSell) : round2(foreignSell + trustSell + dealerSell);
      const total = round2(totalBuy - totalSell);
      return {
        date: x.date,
        foreignBuy,
        foreignSell,
        foreign,
        trustBuy,
        trustSell,
        trust,
        dealerBuy,
        dealerSell,
        dealer,
        totalBuy,
        totalSell,
        total,
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// 解析台指期三大法人未平倉淨口數
export function parseFuturesInstTX(rows) {
  const byDate = new Map();
  for (const r of rows || []) {
    if (!r || !r.date) continue;
    if (!byDate.has(r.date)) {
      byDate.set(r.date, {
        date: r.date,
        foreignLongOi: 0,
        foreignShortOi: 0,
        foreignOiNet: 0,
        trustOiNet: 0,
        dealerOiNet: 0,
      });
    }
    const entry = byDate.get(r.date);
    const longOi = Number(r.long_open_interest_balance_volume) || 0;
    const shortOi = Number(r.short_open_interest_balance_volume) || 0;
    const netOi = longOi - shortOi;
    const role = String(r.institutional_investors || '');
    if (role.includes('外資')) {
      entry.foreignLongOi += longOi;
      entry.foreignShortOi += shortOi;
      entry.foreignOiNet += netOi;
    } else if (role.includes('投信')) {
      entry.trustOiNet += netOi;
    } else if (role.includes('自營')) {
      entry.dealerOiNet += netOi;
    }
  }
  const sorted = Array.from(byDate.values()).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return sorted.map((row, idx) => {
    const prev = idx > 0 ? sorted[idx - 1] : null;
    return {
      ...row,
      foreignOiDiff: prev ? row.foreignOiNet - prev.foreignOiNet : null,
      totalOiNet: row.foreignOiNet + row.trustOiNet + row.dealerOiNet,
    };
  });
}

// 解析大盤融資餘額（億元）與融券張數
export function parseMarketTotalMargin(rows) {
  const byDate = new Map();
  const round2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
  for (const r of rows || []) {
    if (!r || !r.date) continue;
    if (!byDate.has(r.date)) {
      byDate.set(r.date, { date: r.date, marginYi: null, marginDiffYi: null, shortBalance: null, shortDiff: null });
    }
    const entry = byDate.get(r.date);
    if (r.name === 'MarginPurchaseMoney') {
      const todayB = Number(r.TodayBalance);
      const yesB = Number(r.YesBalance);
      if (Number.isFinite(todayB)) {
        entry.marginYi = round2(todayB / 1e8);
        entry.marginDiffYi = Number.isFinite(yesB) ? round2((todayB - yesB) / 1e8) : null;
      }
    } else if (r.name === 'ShortSale') {
      const todayS = Number(r.TodayBalance);
      const yesS = Number(r.YesBalance);
      if (Number.isFinite(todayS)) {
        entry.shortBalance = Math.round(todayS);
        entry.shortDiff = Number.isFinite(yesS) ? Math.round(todayS - yesS) : null;
      }
    }
  }
  return Array.from(byDate.values())
    .filter((x) => x.marginYi !== null || x.shortBalance !== null)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

export function parseUSStockLatest(rows, symbol, label) {
  const valid = (rows || [])
    .filter((r) => r && r.date && Number.isFinite(Number(r.Close)) && Number(r.Close) > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (valid.length === 0) return null;
  const last = valid[valid.length - 1];
  const prev = valid.length >= 2 ? valid[valid.length - 2] : last;
  const close = Math.round(Number(last.Close) * 100) / 100;
  const prevClose = Math.round(Number(prev.Close) * 100) / 100;
  const change = Math.round((close - prevClose) * 100) / 100;
  const changePct = prevClose > 0 ? Math.round(((close - prevClose) / prevClose) * 10000) / 100 : 0;
  return {
    symbol,
    label,
    date: last.date,
    close,
    prevClose,
    change,
    changePct,
  };
}

export function parseInstitutionalRows(rows) {
  const byDate = new Map();
  const round1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
  for (const r of rows || []) {
    if (!r.date) continue;
    if (!byDate.has(r.date)) {
      byDate.set(r.date, {
        date: r.date,
        foreignBuy: 0,
        foreignSell: 0,
        trustBuy: 0,
        trustSell: 0,
        dealerBuy: 0,
        dealerSell: 0,
      });
    }
    const entry = byDate.get(r.date);
    const buyLots = (Number(r.buy) || 0) / 1000;
    const sellLots = (Number(r.sell) || 0) / 1000;
    const nm = String(r.name || '');
    if (nm.includes('Foreign')) {
      entry.foreignBuy += buyLots;
      entry.foreignSell += sellLots;
    } else if (nm.includes('Investment_Trust')) {
      entry.trustBuy += buyLots;
      entry.trustSell += sellLots;
    } else if (nm.includes('Dealer')) {
      entry.dealerBuy += buyLots;
      entry.dealerSell += sellLots;
    }
  }
  const list = Array.from(byDate.values())
    .map((x) => {
      const foreignBuy = round1(x.foreignBuy);
      const foreignSell = round1(x.foreignSell);
      const foreign = round1(foreignBuy - foreignSell);
      const trustBuy = round1(x.trustBuy);
      const trustSell = round1(x.trustSell);
      const trust = round1(trustBuy - trustSell);
      const dealerBuy = round1(x.dealerBuy);
      const dealerSell = round1(x.dealerSell);
      const dealer = round1(dealerBuy - dealerSell);
      const totalBuy = round1(foreignBuy + trustBuy + dealerBuy);
      const totalSell = round1(foreignSell + trustSell + dealerSell);
      const total = round1(foreign + trust + dealer);
      return {
        date: x.date,
        foreignBuy,
        foreignSell,
        foreign,
        trustBuy,
        trustSell,
        trust,
        dealerBuy,
        dealerSell,
        dealer,
        totalBuy,
        totalSell,
        total,
      };
    })
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  return list;
}

export function parseMonthlyRevenues(rows) {
  const mapByYm = new Map();
  for (const r of rows || []) {
    const y = Number(r.revenue_year);
    const m = Number(r.revenue_month);
    const rev = Number(r.revenue);
    if (!y || !m || !Number.isFinite(rev)) continue;
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    mapByYm.set(ym, {
      ym,
      year: y,
      month: m,
      revenue: Math.round((rev / 1e8) * 100) / 100, // 億元
      rawRevenue: rev,
    });
  }
  const sorted = Array.from(mapByYm.values()).sort((a, b) => (a.ym < b.ym ? -1 : 1));
  return sorted.map((item) => {
    const prevYearYm = `${item.year - 1}-${String(item.month).padStart(2, '0')}`;
    const prevY = mapByYm.get(prevYearYm);
    const prevMonthY = item.month === 1 ? item.year - 1 : item.year;
    const prevMonthM = item.month === 1 ? 12 : item.month - 1;
    const prevMonthYm = `${prevMonthY}-${String(prevMonthM).padStart(2, '0')}`;
    const prevM = mapByYm.get(prevMonthYm);
    const yoyPct = prevY && prevY.rawRevenue > 0 ? ((item.rawRevenue - prevY.rawRevenue) / prevY.rawRevenue) * 100 : null;
    const momPct = prevM && prevM.rawRevenue > 0 ? ((item.rawRevenue - prevM.rawRevenue) / prevM.rawRevenue) * 100 : null;
    return {
      ym: item.ym,
      revenue: item.revenue,
      yoyPct: yoyPct !== null ? Math.round(yoyPct * 100) / 100 : null,
      momPct: momPct !== null ? Math.round(momPct * 100) / 100 : null,
    };
  });
}

export function parseQuarterlyFinancials(rows) {
  const byDate = new Map();
  for (const r of rows || []) {
    if (!r.date) continue;
    if (!byDate.has(r.date)) byDate.set(r.date, {});
    byDate.get(r.date)[r.type] = Number(r.value) || 0;
  }
  const out = [];
  for (const [d, vals] of byDate.entries()) {
    const yr = d.slice(0, 4);
    const mo = parseInt(d.slice(5, 7), 10);
    const qNum = mo <= 3 ? 1 : mo <= 6 ? 2 : mo <= 9 ? 3 : 4;
    const period = `${yr}Q${qNum}`;
    const rev = vals.Revenue || 0;
    if (rev <= 0 && vals.EPS === undefined) continue;
    const gm = rev > 0 && vals.GrossProfit !== undefined ? (vals.GrossProfit / rev) * 100 : null;
    const om = rev > 0 && vals.OperatingIncome !== undefined ? (vals.OperatingIncome / rev) * 100 : null;
    const nm = rev > 0 && vals.IncomeAfterTaxes !== undefined ? (vals.IncomeAfterTaxes / rev) * 100 : null;
    const eps = vals.EPS ?? null;
    out.push({
      period,
      date: d,
      revenue: Math.round((rev / 1e8) * 100) / 100,
      grossMargin: gm !== null ? Math.round(gm * 100) / 100 : null,
      operatingMargin: om !== null ? Math.round(om * 100) / 100 : null,
      netMargin: nm !== null ? Math.round(nm * 100) / 100 : null,
      eps: eps !== null ? Math.round(eps * 100) / 100 : null,
      note: 'FinMind 季報',
    });
  }
  return out.sort((a, b) => (a.period > b.period ? -1 : 1));
}

export function aggregateCandles(daily, tf = 'D') {
  const list = Array.isArray(daily) ? daily : [];
  if (tf === 'D' || list.length === 0) return list.map((c) => ({ ...c }));

  const buckets = new Map();
  for (const bar of list) {
    let key = bar.time.slice(0, 7);
    if (tf === 'W') {
      const d = new Date(bar.time + 'T00:00:00Z');
      const dow = d.getUTCDay();
      d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
      key = d.toISOString().slice(0, 10);
    }
    const prev = buckets.get(key);
    if (!prev) {
      buckets.set(key, {
        time: bar.time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    } else {
      prev.time = bar.time; // 使用該週/月最後一個交易日作為時間軸標記
      if (bar.high > prev.high) prev.high = bar.high;
      if (bar.low < prev.low) prev.low = bar.low;
      prev.close = bar.close;
      prev.volume += bar.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => (a.time < b.time ? -1 : 1));
}

function loadCache() {
  try {
    const store = globalThis.sessionStorage;
    const raw = store ? store.getItem(CACHE_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveCache(cacheObj) {
  try {
    const store = globalThis.sessionStorage;
    if (!store) return;
    const entries = Object.entries(cacheObj).sort((a, b) => ((a[1]?.cachedAt || '') < (b[1]?.cachedAt || '') ? 1 : -1));
    const trimmed = Object.fromEntries(entries.slice(0, 6));
    store.setItem(CACHE_KEY, JSON.stringify(trimmed));
  } catch (_) {}
}

export async function fetchStockAdjustmentEvents(code, opts = {}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return { events: [], warnings: [], fromCache: false };
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return { events: demo.getStockAdjustmentEvents(cleanCode), warnings: [], fromCache: true };
  }
  const today = todayLocalISO();
  const token = String(opts.finmindToken || '').trim();
  const force = Boolean(opts.force);
  const signal = opts.signal || null;

  if (!force) {
    const hit = stockAdjEventsMemCache.get(cleanCode);
    if (hit && hit.cacheDate === today) {
      return { events: hit.events, warnings: hit.warnings, fromCache: true };
    }
  }

  const reqOpts = { timeoutMs: 18000, signal };
  const [divRes, redRes, splitRes] = await Promise.allSettled([
    fetchFinMind('TaiwanStockDividendResult', cleanCode, '1990-01-01', token, null, reqOpts),
    fetchFinMind('TaiwanStockCapitalReductionReferencePrice', cleanCode, '1990-01-01', token, null, reqOpts),
    fetchFinMind('TaiwanStockSplitPrice', cleanCode, '1990-01-01', token, null, reqOpts),
  ]);

  if (signal && signal.aborted) {
    throw createAbortError();
  }

  const dividendRows = divRes.status === 'fulfilled' ? divRes.value : [];
  const reductionRows = redRes.status === 'fulfilled' ? redRes.value : [];
  const splitRows = splitRes.status === 'fulfilled' ? splitRes.value : [];
  const events = normalizeAdjustmentEvents({ dividendRows, reductionRows, splitRows });

  const warnings = [];
  if (divRes.status === 'rejected') warnings.push('除權息結果表暫無法取得');
  if (redRes.status === 'rejected') warnings.push('減資參考價表暫無法取得');
  if (splitRes.status === 'rejected') warnings.push('股票分割表暫無法取得');

  stockAdjEventsMemCache.set(cleanCode, { cacheDate: today, events, warnings });
  return { events, warnings, fromCache: false };
}

export async function fetchStockHistoryBackfill(code, currentCandles, targetStart, opts = {}) {
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return {
      candles: Array.isArray(currentCandles) ? currentCandles : [],
      fullHistoryLoaded: true,
      chunksFetched: 0,
      rateLimited: false,
      aborted: false,
    };
  }
  const cleanCode = String(code || '').trim().toUpperCase();
  const today = todayLocalISO();
  const token = String(opts.finmindToken || '').trim();
  const chunkYears = Math.max(1, Number(opts.chunkYears) || 10);
  const signal = opts.signal || null;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const isYahooSource = String(opts.priceSource || '').toLowerCase().includes('yahoo');

  const memHit = stockHistoryMemCache.get(cleanCode);
  let merged = mergeCandlesChronological(
    memHit && memHit.cacheDate === today ? memHit.candles : [],
    Array.isArray(currentCandles) ? currentCandles : []
  );
  let fullHistoryLoaded = Boolean(memHit && memHit.cacheDate === today && memHit.fullHistoryLoaded);

  if (!merged.length) {
    return { candles: [], fullHistoryLoaded: false, chunksFetched: 0, rateLimited: false, aborted: false };
  }

  if (fullHistoryLoaded || (targetStart && targetStart !== 'ALL' && merged[0].time <= targetStart)) {
    return { candles: merged, fullHistoryLoaded, chunksFetched: 0, rateLimited: false, aborted: false };
  }

  const persistMem = (loadedFull) => {
    stockHistoryMemCache.set(cleanCode, {
      cacheDate: today,
      candles: merged,
      fullHistoryLoaded: loadedFull,
      earliestCheckedDate: merged[0]?.time || '',
      priceSource: opts.priceSource || 'FinMind',
    });
  };

  if (isYahooSource) {
    try {
      const yMax = await fetchYahooCandlesFallback(cleanCode, 'max', { signal, timeoutMs: 25000 });
      if (yMax && Array.isArray(yMax.candles) && yMax.candles.length > 0) {
        merged = mergeCandlesChronological(merged, yMax.candles);
      }
      fullHistoryLoaded = true;
      persistMem(true);
      if (onProgress) {
        onProgress({ candles: merged, earliestDate: merged[0].time, chunkCount: 1, status: 'done' });
      }
      return { candles: merged, fullHistoryLoaded: true, chunksFetched: 1, rateLimited: false, aborted: false };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { candles: merged, fullHistoryLoaded: false, chunksFetched: 0, rateLimited: false, aborted: true };
      }
      return { candles: merged, fullHistoryLoaded: false, chunksFetched: 0, rateLimited: false, error: err?.message || 'Yahoo 歷史補抓失敗', aborted: false };
    }
  }

  let cursorEnd = shiftDaysISO(merged[0].time, -1);
  let consecutiveEmpty = 0;
  let chunksFetched = 0;

  while (chunksFetched < STOCK_MAX_BACKFILL_CHUNKS) {
    if (signal && signal.aborted) {
      persistMem(fullHistoryLoaded);
      return { candles: merged, fullHistoryLoaded, chunksFetched, rateLimited: false, aborted: true };
    }
    if (cursorEnd < STOCK_MIN_HISTORY_DATE) {
      fullHistoryLoaded = true;
      break;
    }
    let chunkStart = shiftYearsISO(cursorEnd, -chunkYears);
    if (chunkStart < STOCK_MIN_HISTORY_DATE) chunkStart = STOCK_MIN_HISTORY_DATE;

    try {
      const rows = await fetchFinMind('TaiwanStockPrice', cleanCode, chunkStart, token, cursorEnd, {
        timeoutMs: 25000,
        signal,
      });
      chunksFetched++;
      const parsed = parseFinMindPrices(rows);
      const prevLen = merged.length;
      const prevEarliest = merged[0].time;
      merged = mergeCandlesChronological(merged, parsed);
      const addedOlder = merged[0].time < prevEarliest || merged.length > prevLen;

      if (addedOlder) {
        consecutiveEmpty = 0;
        persistMem(false);
        if (onProgress) {
          onProgress({ candles: merged, earliestDate: merged[0].time, chunkCount: chunksFetched, status: 'syncing' });
        }
        const anchor = merged[0].time < chunkStart ? merged[0].time : chunkStart;
        cursorEnd = shiftDaysISO(anchor, -1);
      } else {
        consecutiveEmpty++;
        cursorEnd = shiftDaysISO(chunkStart, -1);
      }

      if (targetStart && targetStart !== 'ALL' && merged[0].time <= targetStart) {
        break;
      }
      if (consecutiveEmpty >= 2 || chunkStart <= STOCK_MIN_HISTORY_DATE) {
        fullHistoryLoaded = true;
        break;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        persistMem(fullHistoryLoaded);
        return { candles: merged, fullHistoryLoaded, chunksFetched, rateLimited: false, aborted: true };
      }
      if (err && err.isRateLimit) {
        persistMem(false);
        return { candles: merged, fullHistoryLoaded: false, chunksFetched, rateLimited: true, error: err.message, aborted: false };
      }
      if (chunksFetched === 0) {
        try {
          const yMax = await fetchYahooCandlesFallback(cleanCode, 'max', { signal, timeoutMs: 25000 });
          if (yMax && Array.isArray(yMax.candles) && yMax.candles.length > 0) {
            merged = mergeCandlesChronological(merged, yMax.candles);
            fullHistoryLoaded = true;
            persistMem(true);
            if (onProgress) {
              onProgress({ candles: merged, earliestDate: merged[0].time, chunkCount: 1, status: 'done' });
            }
            return { candles: merged, fullHistoryLoaded: true, chunksFetched: 1, rateLimited: false, aborted: false, usedYahooFallback: true };
          }
        } catch (yErr) {
          if (yErr && yErr.name === 'AbortError') {
            persistMem(false);
            return { candles: merged, fullHistoryLoaded: false, chunksFetched, rateLimited: false, aborted: true };
          }
        }
      }
      persistMem(false);
      return { candles: merged, fullHistoryLoaded: false, chunksFetched, rateLimited: false, error: err?.message || '歷史資料補抓失敗', aborted: false };
    }
  }

  persistMem(fullHistoryLoaded);
  return { candles: merged, fullHistoryLoaded, chunksFetched, rateLimited: false, aborted: false };
}

export async function fetchStockBundle(code, opts = {}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new Error('請輸入股票代號');
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return demo.getStockBundle(cleanCode);
  }
  const today = todayLocalISO();
  const token = String(opts.finmindToken || '').trim();
  const force = Boolean(opts.force);

  if (force) {
    clearStockMemoryCaches(cleanCode);
  } else {
    const cache = loadCache();
    const hit = cache[cleanCode];
    if (hit && hit.cacheDate === today && Array.isArray(hit.candles) && hit.candles.length > 0) {
      const hitIsEtf = typeof hit.isEtf === 'boolean' ? hit.isEtf : isEtfSymbol(hit.code, hit.industry);
      const memHit = stockHistoryMemCache.get(cleanCode);
      const mergedCandles =
        memHit && memHit.cacheDate === today && Array.isArray(memHit.candles) && memHit.candles.length > hit.candles.length
          ? mergeCandlesChronological(hit.candles, memHit.candles)
          : hit.candles;
      const fullHistoryLoaded = Boolean(memHit && memHit.cacheDate === today && memHit.fullHistoryLoaded);
      return { ...hit, candles: mergedCandles, fullHistoryLoaded, isEtf: hitIsEtf, fromCache: true };
    }
  }

  const preIsEtf = isEtfSymbol(cleanCode);
  const startPrice = shiftYearsISO(today, -3);
  const startInst = shiftYearsISO(today, -1);
  const startRev = shiftYearsISO(today, -2);
  const startFin = shiftYearsISO(today, -3);

  const [infoRes, priceRes, instRes, revRes, finRes] = await Promise.allSettled([
    fetchFinMind('TaiwanStockInfo', cleanCode, null, token),
    fetchFinMind('TaiwanStockPrice', cleanCode, startPrice, token),
    fetchFinMind('TaiwanStockInstitutionalInvestorsBuySell', cleanCode, startInst, token),
    preIsEtf ? Promise.resolve([]) : fetchFinMind('TaiwanStockMonthRevenue', cleanCode, startRev, token),
    preIsEtf ? Promise.resolve([]) : fetchFinMind('TaiwanStockFinancialStatements', cleanCode, startFin, token),
  ]);

  let candles = priceRes.status === 'fulfilled' ? parseFinMindPrices(priceRes.value) : [];
  let stockName = cleanCode;
  let market = 'TWSE';
  let industry = '';
  let priceSource = 'FinMind';

  if (infoRes.status === 'fulfilled' && infoRes.value.length > 0) {
    const info = infoRes.value[0];
    stockName = info.stock_name || cleanCode;
    industry = info.industry_category || '';
    market = String(info.type || '').toLowerCase() === 'tpex' ? 'TPEx' : 'TWSE';
  }

  const isEtf = isEtfSymbol(cleanCode, industry);

  if (candles.length === 0) {
    const yFallback = await fetchYahooCandlesFallback(cleanCode, 3);
    if (yFallback && yFallback.candles.length > 0) {
      candles = yFallback.candles;
      if (stockName === cleanCode && yFallback.name) stockName = yFallback.name;
      market = yFallback.market || market;
      priceSource = 'Yahoo Finance 備援';
    } else {
      const errHint = priceRes.status === 'rejected' ? priceRes.reason?.message : '查無此代號 K 線報價';
      throw new Error(`無法取得 ${cleanCode} 歷史股價（${errHint}）。請確認代號是否正確或稍後重試。`);
    }
  }

  const institutional = instRes.status === 'fulfilled' ? parseInstitutionalRows(instRes.value) : [];
  const revenues = !isEtf && revRes.status === 'fulfilled' ? parseMonthlyRevenues(revRes.value) : [];
  const quarterlyFinancials = !isEtf && finRes.status === 'fulfilled' ? parseQuarterlyFinancials(finRes.value) : [];

  const warnings = [];
  if (priceSource !== 'FinMind') warnings.push('日 K 由 Yahoo 備援取得（FinMind 暫無法讀取）');
  if (instRes.status === 'rejected') warnings.push('三大法人暫無法抓取');
  if (!isEtf && revRes.status === 'rejected') warnings.push('月營收暫無法抓取');
  if (!isEtf && finRes.status === 'rejected') warnings.push('季度財報暫無法抓取');

  const bundle = {
    code: cleanCode,
    name: stockName,
    market,
    industry,
    isEtf,
    priceSource,
    candles,
    institutional,
    revenues,
    quarterlyFinancials,
    warnings,
    cacheDate: today,
    cachedAt: new Date().toISOString(),
  };

  const cache = loadCache();
  cache[cleanCode] = bundle;
  saveCache(cache);
  return { ...bundle, fromCache: false };
}
