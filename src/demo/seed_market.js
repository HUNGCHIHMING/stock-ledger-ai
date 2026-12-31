/**
 * 線上互動示範模式：真實台股歷史快照＋超過快照日確定性模擬延伸（Real-to-Synthetic Tail）
 * - 有真實快照時：歷史區間（<= snapshotDate）逐筆原樣保留，未來區間平滑接續
 * - 無真實快照時：100% 退回純前端確定性模擬資料作為保底
 * - 所有查詢皆零外部 API 呼叫、零 CORS 風險
 */
import {
  DEMO_STOCK_META,
  DEMO_STOCK_CODES,
  createSeededRng,
  createSeededNormal,
  parseIsoUtc,
  formatIsoUtc,
  getDemoReferenceDate,
  computeDemoWeekShift,
  shiftDateWeeks,
  roundPriceByTick,
  hashCodeSeed,
  getWeekdaysBetween,
  getInjectedRealSnapshot,
} from './constants.js';

function getTradingDates(count = 500, endIso = getDemoReferenceDate()) {
  const dates = [];
  const cur = parseIsoUtc(endIso);
  while (dates.length < count) {
    const wd = cur.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      dates.push(formatIsoUtc(cur));
    }
    cur.setUTCDate(cur.getUTCDate() - 1);
  }
  return dates.reverse();
}

function estimateRecentDailyVol(candles, fallbackVol = 0.015) {
  if (!Array.isArray(candles) || candles.length < 15) return fallbackVol;
  const slice = candles.slice(-61);
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    const prev = Number(slice[i - 1]?.close);
    const cur = Number(slice[i]?.close);
    if (prev > 0 && cur > 0) rets.push(Math.log(cur / prev));
  }
  if (rets.length < 10) return fallbackVol;
  const mean = rets.reduce((s, r) => s + r, 0) / rets.length;
  const variance = rets.reduce((s, r) => s + (r - mean) ** 2, 0) / (rets.length - 1);
  const std = Math.sqrt(Math.max(0, variance));
  return Math.max(0.005, Math.min(0.028, std || fallbackVol));
}

function estimateRecentAvgVolume(candles, fallbackVol = 1000) {
  if (!Array.isArray(candles) || candles.length === 0) return fallbackVol;
  const slice = candles.slice(-20);
  const sum = slice.reduce((s, b) => s + (Number(b?.volume) || 0), 0);
  const avg = sum / slice.length;
  return avg > 0 ? avg : fallbackVol;
}

export function extendCandlesToDate(realCandles, targetEndIso, opts = {}) {
  const base = Array.isArray(realCandles)
    ? realCandles.filter((b) => b && b.time && Number(b.close) > 0)
    : [];
  if (base.length === 0) {
    return { candles: [], hasSyntheticTail: false, realEndDate: '' };
  }
  const sorted = [...base].sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  const clipped = sorted.filter((b) => b.time <= targetEndIso);
  if (clipped.length === 0) {
    return { candles: sorted, hasSyntheticTail: false, realEndDate: sorted[sorted.length - 1].time };
  }
  const lastReal = clipped[clipped.length - 1];
  const realEndDate = lastReal.time;
  const extraDates = getWeekdaysBetween(realEndDate, targetEndIso, 500);
  if (extraDates.length === 0) {
    return { candles: clipped, hasSyntheticTail: false, realEndDate };
  }

  const isIndex = Boolean(opts.isIndex);
  const volumeUnit = opts.volumeUnit || 'shares';
  const seed = opts.seed || hashCodeSeed(`tail-${opts.code || 'idx'}-${realEndDate}`);
  const rng = createSeededRng(seed);
  const randN = createSeededNormal(rng);
  const vol = estimateRecentDailyVol(clipped, opts.fallbackVol || (isIndex ? 0.011 : 0.015));
  const avgVolume = estimateRecentAvgVolume(clipped, 1000);
  const lastOi = Number(lastReal.openInterest) || 0;

  let prevClose = Number(lastReal.close);
  const tail = [];
  for (let i = 0; i < extraDates.length; i++) {
    const dt = extraDates[i];
    const ret = Math.max(-0.045, Math.min(0.045, randN(0.0004, vol)));
    const close = roundPriceByTick(Math.max(0.5, prevClose * Math.exp(ret)), isIndex);
    const open = roundPriceByTick(Math.max(0.5, prevClose * (1 + randN(0, vol * 0.25))), isIndex);
    const spread = Math.max(Math.abs(close - open), close * Math.abs(randN(vol * 0.65, vol * 0.3)));
    const high = roundPriceByTick(Math.max(open, close) + spread * (0.25 + rng() * 0.45), isIndex);
    const low = roundPriceByTick(Math.max(0.5, Math.min(open, close) - spread * (0.25 + rng() * 0.45)), isIndex);
    const vMult = 0.72 + rng() * 0.65;
    let volume;
    if (volumeUnit === 'yi') volume = Math.max(10, Math.round(avgVolume * vMult * 10) / 10);
    else if (volumeUnit === 'contracts') volume = Math.max(100, Math.round(avgVolume * vMult));
    else volume = Math.max(100, Math.round(avgVolume * vMult));
    const bar = {
      time: dt,
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    };
    if (lastReal.contractDate) bar.contractDate = dt.slice(0, 7).replace('-', '');
    if (lastOi > 0) bar.openInterest = Math.max(1000, Math.round(lastOi * (0.94 + rng() * 0.12)));
    tail.push(bar);
    prevClose = close;
  }

  return {
    candles: [...clipped, ...tail],
    hasSyntheticTail: true,
    realEndDate,
  };
}

function generateCandles({ dates, seed, startClose, targetClose, targetPrevClose, vol, baseVolumeLots, isIndex = false, volumeUnit = 'shares', baseOpenInterest = 0 }) {
  const rng = createSeededRng(seed);
  const randN = createSeededNormal(rng);
  const n = dates.length;
  const logCloses = [Math.log(startClose)];
  for (let i = 1; i < n; i++) {
    logCloses.push(logCloses[i - 1] + randN(0.0005, vol));
  }
  const rawEnd = logCloses[n - 1];
  const targetLogEnd = Math.log(targetClose);
  const logStart = logCloses[0];
  const closes = logCloses.map((lv, i) => {
    const t = i / Math.max(1, n - 1);
    return Math.exp(lv + (targetLogEnd - rawEnd) * t + (Math.log(startClose) - logStart) * (1 - t));
  });
  closes[n - 1] = targetClose;
  if (n >= 2 && Number.isFinite(targetPrevClose) && targetPrevClose > 0) {
    closes[n - 2] = targetPrevClose;
  }

  const out = [];
  for (let i = 0; i < n; i++) {
    const close = i === n - 1 ? targetClose : i === n - 2 && targetPrevClose ? targetPrevClose : roundPriceByTick(closes[i], isIndex);
    const prevC = i > 0 ? out[i - 1].close : roundPriceByTick(startClose, isIndex);
    const open = roundPriceByTick(Math.max(0.1, prevC * (1 + randN(0, vol * 0.35))), isIndex);
    const spread = Math.max(Math.abs(close - open), close * Math.abs(randN(vol * 0.75, vol * 0.35)));
    const high = roundPriceByTick(Math.max(open, close) + spread * (0.3 + rng() * 0.5), isIndex);
    const low = roundPriceByTick(Math.max(0.1, Math.min(open, close) - spread * (0.3 + rng() * 0.5)), isIndex);
    const volMult = 0.65 + rng() * 0.9 + (Math.abs(close - prevC) / prevC > vol * 1.4 ? 0.6 : 0);
    let volume;
    if (volumeUnit === 'yi') volume = Math.max(10, Math.round(baseVolumeLots * volMult * 10) / 10);
    else if (volumeUnit === 'contracts') volume = Math.max(100, Math.round(baseVolumeLots * volMult));
    else volume = Math.max(100, Math.round(baseVolumeLots * 1000 * volMult));
    const bar = {
      time: dates[i],
      open,
      high: Math.max(high, open, close),
      low: Math.min(low, open, close),
      close,
      volume,
    };
    if (baseOpenInterest > 0) bar.openInterest = Math.max(1000, Math.round(baseOpenInterest * (0.9 + rng() * 0.2)));
    out.push(bar);
  }
  return out;
}

function generateInstitutional(dates, seed, scaleLots) {
  const rng = createSeededRng(seed);
  const randN = createSeededNormal(rng);
  const round1 = (v) => Math.round(v * 10) / 10;
  return dates.map((date) => {
    const fBuy = round1(scaleLots * (0.6 + rng() * 0.9));
    const fSell = round1(Math.max(0, fBuy - randN(0.06, 0.55) * scaleLots));
    const tBuy = round1(scaleLots * 0.25 * (0.4 + rng() * 0.9));
    const tSell = round1(Math.max(0, tBuy - randN(0.03, 0.25) * scaleLots * 0.35));
    const dBuy = round1(scaleLots * 0.15 * (0.3 + rng() * 0.8));
    const dSell = round1(Math.max(0, dBuy - randN(0, 0.2) * scaleLots * 0.2));
    const foreign = round1(fBuy - fSell);
    const trust = round1(tBuy - tSell);
    const dealer = round1(dBuy - dSell);
    return {
      date,
      foreignBuy: fBuy,
      foreignSell: fSell,
      foreign,
      trustBuy: tBuy,
      trustSell: tSell,
      trust,
      dealerBuy: dBuy,
      dealerSell: dSell,
      dealer,
      totalBuy: round1(fBuy + tBuy + dBuy),
      totalSell: round1(fSell + tSell + dSell),
      total: round1(foreign + trust + dealer),
    };
  });
}

function extendInstitutional(realRows, targetEndIso, seed, scaleLots) {
  const base = Array.isArray(realRows) ? realRows.filter((r) => r && r.date && r.date <= targetEndIso) : [];
  if (base.length === 0) {
    return generateInstitutional(getTradingDates(120, targetEndIso), seed, scaleLots);
  }
  const lastDate = base[base.length - 1].date;
  const extraDates = getWeekdaysBetween(lastDate, targetEndIso, 250);
  if (extraDates.length === 0) return base;
  const avgScale = Math.max(
    100,
    base.slice(-20).reduce((s, r) => s + Math.abs(Number(r.foreignBuy) || 0), 0) / Math.min(20, base.length) || scaleLots
  );
  return [...base, ...generateInstitutional(extraDates, seed, avgScale)].slice(-160);
}

function generateRevenues(meta, endIso, seed) {
  const rng = createSeededRng(seed);
  const endDt = parseIsoUtc(endIso);
  const list = [];
  for (let i = 23; i >= 0; i--) {
    const d = new Date(Date.UTC(endDt.getUTCFullYear(), endDt.getUTCMonth() - i - 1, 1));
    const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
    const m = d.getUTCMonth() + 1;
    const seasonal = 1 + 0.08 * Math.sin(((m - 4) / 12) * Math.PI * 2);
    const growth = 1 + (23 - i) * 0.0085;
    const rev = Math.round(meta.revBaseYi * seasonal * growth * (0.95 + rng() * 0.1) * 100) / 100;
    list.push({ ym, revenue: rev });
  }
  return list.map((item, idx) => {
    const prevM = idx > 0 ? list[idx - 1] : null;
    const prevY = idx >= 12 ? list[idx - 12] : null;
    return {
      ym: item.ym,
      revenue: item.revenue,
      momPct: prevM && prevM.revenue > 0 ? Math.round(((item.revenue - prevM.revenue) / prevM.revenue) * 10000) / 100 : null,
      yoyPct: prevY && prevY.revenue > 0 ? Math.round(((item.revenue - prevY.revenue) / prevY.revenue) * 10000) / 100 : null,
    };
  });
}

function generateQuarterlies(meta, endIso, seed) {
  const rng = createSeededRng(seed);
  const endDt = parseIsoUtc(endIso);
  let y = endDt.getUTCFullYear();
  let q = Math.floor(endDt.getUTCMonth() / 3);
  if (q <= 0) {
    q = 4;
    y -= 1;
  }
  const periods = [];
  for (let i = 0; i < 8; i++) {
    const monthEnd = q * 3;
    const dayEnd = monthEnd === 3 || monthEnd === 12 ? 31 : 30;
    const trend = 1 - i * 0.032;
    periods.push({
      period: `${y}Q${q}`,
      date: `${y}-${String(monthEnd).padStart(2, '0')}-${dayEnd}`,
      revenue: Math.round(meta.revBaseYi * 3 * trend * (0.96 + rng() * 0.08) * 100) / 100,
      grossMargin: Math.round((meta.gmPct + (rng() - 0.5) * 2.2 - i * 0.15) * 100) / 100,
      operatingMargin: Math.round((meta.omPct + (rng() - 0.5) * 1.8 - i * 0.12) * 100) / 100,
      netMargin: Math.round((meta.nmPct + (rng() - 0.5) * 1.6 - i * 0.1) * 100) / 100,
      eps: Math.round(meta.epsBase * trend * (0.94 + rng() * 0.12) * 100) / 100,
      note: '示範模擬季報',
    });
    q -= 1;
    if (q <= 0) {
      q = 4;
      y -= 1;
    }
  }
  return periods;
}

function generateStockNews(meta, dates) {
  const d = (offset) => dates[Math.max(0, dates.length - 1 - offset)] || getDemoReferenceDate();
  if (meta.isEtf) {
    return [
      { title: `[示範] ${meta.name}（${meta.code}）定期成分股權重調整與配息時程說明`, source: '示範模擬快訊', link: '', time: `${d(0)} 14:30`, timestamp: Date.parse(`${d(0)}T06:30:00Z`) },
      { title: `[示範] 資金回流台股 ETF，${meta.name} 交易量溫和放大`, source: '示範模擬快訊', link: '', time: `${d(1)} 11:20`, timestamp: Date.parse(`${d(1)}T03:20:00Z`) },
      { title: `[示範] 存股族留意：${meta.name} 近一年填息效率與波動表現盤點`, source: '示範模擬快訊', link: '', time: `${d(3)} 09:45`, timestamp: Date.parse(`${d(3)}T01:45:00Z`) },
      { title: `[示範] 法人評析：寬基與高股息 ETF 雙軌配置策略`, source: '示範模擬快訊', link: '', time: `${d(5)} 16:05`, timestamp: Date.parse(`${d(5)}T08:05:00Z`) },
      { title: `[示範] 追蹤誤差與內扣費用比較：長期持有者關注重點`, source: '示範模擬快訊', link: '', time: `${d(8)} 10:15`, timestamp: Date.parse(`${d(8)}T02:15:00Z`) },
      { title: `[示範] 台股除權息旺季回顧與現金股利再投入試算`, source: '示範模擬快訊', link: '', time: `${d(11)} 15:10`, timestamp: Date.parse(`${d(11)}T07:10:00Z`) },
    ];
  }
  return [
    { title: `[示範] ${meta.name}（${meta.code}）最新月營收維持雙位數年增表現`, source: '示範模擬快訊', link: '', time: `${d(0)} 15:05`, timestamp: Date.parse(`${d(0)}T07:05:00Z`) },
    { title: `[示範] 外資與投信同步關注 ${meta.name}，先進製程／AI 訂單能見度清晰`, source: '示範模擬快訊', link: '', time: `${d(1)} 11:40`, timestamp: Date.parse(`${d(1)}T03:40:00Z`) },
    { title: `[示範] 法人上修 ${meta.name} 下一季毛利率預估區間`, source: '示範模擬快訊', link: '', time: `${d(2)} 13:20`, timestamp: Date.parse(`${d(2)}T05:20:00Z`) },
    { title: `[示範] 供應鏈訪查：${meta.industry} 資本支出與拉貨節奏穩健`, source: '示範模擬快訊', link: '', time: `${d(4)} 09:50`, timestamp: Date.parse(`${d(4)}T01:50:00Z`) },
    { title: `[示範] 技術面觀察：${meta.name} 守穩月線支撐，留意量價配合`, source: '示範模擬快訊', link: '', time: `${d(6)} 16:30`, timestamp: Date.parse(`${d(6)}T08:30:00Z`) },
    { title: `[示範] 季度法說會前瞻：市場聚焦 ${meta.name} 產品組合與匯率影響`, source: '示範模擬快訊', link: '', time: `${d(9)} 10:00`, timestamp: Date.parse(`${d(9)}T02:00:00Z`) },
  ];
}

let cachedKey = '';
let cachedStockBundles = new Map();
let cachedMarketBundle = null;

function ensureCacheFresh(refDate, snap) {
  const key = `${refDate}|${snap ? snap.snapshotDate : 'synthetic'}`;
  if (key !== cachedKey) {
    cachedKey = key;
    cachedStockBundles = new Map();
    cachedMarketBundle = null;
  }
}

export function getDemoSnapshotMeta(nowDate = new Date(), realSnapshotOverride = undefined) {
  const snap = getInjectedRealSnapshot(realSnapshotOverride);
  if (!snap) {
    return { hasRealSnapshot: false, snapshotDate: '', hasSyntheticTail: false };
  }
  const refDate = getDemoReferenceDate(nowDate);
  const hasSyntheticTail = snap.snapshotDate < refDate;
  return {
    hasRealSnapshot: true,
    snapshotDate: snap.snapshotDate,
    hasSyntheticTail,
  };
}

export function getDemoStockBundle(code, nowDate = new Date(), realSnapshotOverride = undefined) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const meta = DEMO_STOCK_META[cleanCode];
  if (!meta) {
    throw new Error(`線上示範模式目前內建 ${DEMO_STOCK_CODES.join('、')} 等 5 檔離線資料。下載離線正式版即可免費查詢全台灣上市櫃股票與 ETF！`);
  }
  const refDate = getDemoReferenceDate(nowDate);
  const snap = getInjectedRealSnapshot(realSnapshotOverride);
  const useCache = realSnapshotOverride === undefined;
  if (useCache) {
    ensureCacheFresh(refDate, snap);
    if (cachedStockBundles.has(cleanCode)) {
      return { ...cachedStockBundles.get(cleanCode), fromCache: true };
    }
  }

  const realStock = snap?.stocks?.[cleanCode] || null;
  const seed = hashCodeSeed(`demo-stock-${cleanCode}`);
  let candles;
  let hasSyntheticTail = false;
  let realEndDate = '';
  let priceSource = '示範模擬離線資料';
  let warnings = ['線上示範模式：以下為純前端確定性模擬資料（非即時真實報價）'];

  if (realStock && Array.isArray(realStock.candles) && realStock.candles.length >= 20) {
    const ext = extendCandlesToDate(realStock.candles, refDate, {
      code: cleanCode,
      isIndex: false,
      volumeUnit: 'shares',
      fallbackVol: meta.dailyVol,
      seed: seed ^ 0x2026,
    });
    candles = ext.candles;
    hasSyntheticTail = ext.hasSyntheticTail;
    realEndDate = ext.realEndDate;
    priceSource = hasSyntheticTail
      ? `真實歷史（至 ${realEndDate}）＋ 模擬延伸`
      : `真實歷史快照（至 ${realEndDate}）`;
    warnings = [
      hasSyntheticTail
        ? `示範資料說明：${realEndDate}（含）以前為真實歷史資料，之後為平滑模擬延伸`
        : `示範資料說明：行情為截至 ${realEndDate} 之真實歷史快照（帳務為虛擬示範）`,
    ];
  } else {
    const dates = getTradingDates(500, refDate);
    candles = generateCandles({
      dates,
      seed,
      startClose: meta.baseStartPrice,
      targetClose: meta.currentPrice,
      targetPrevClose: meta.prevClose,
      vol: meta.dailyVol,
      baseVolumeLots: meta.baseVolumeLots,
    });
  }

  const candleDates = candles.map((c) => c.time);
  const institutional = realStock && Array.isArray(realStock.institutional) && realStock.institutional.length > 0
    ? extendInstitutional(realStock.institutional, refDate, seed ^ 0x5a5a, Math.max(800, meta.baseVolumeLots * 0.28))
    : generateInstitutional(candleDates.slice(-120), seed ^ 0x5a5a, Math.max(800, meta.baseVolumeLots * 0.28));

  const revenues = meta.isEtf
    ? []
    : (realStock && Array.isArray(realStock.revenues) && realStock.revenues.length > 0
        ? realStock.revenues
        : generateRevenues(meta, refDate, seed ^ 0x1337));

  const quarterlyFinancials = meta.isEtf
    ? []
    : (realStock && Array.isArray(realStock.quarterlyFinancials) && realStock.quarterlyFinancials.length > 0
        ? realStock.quarterlyFinancials
        : generateQuarterlies(meta, refDate, seed ^ 0x7777));

  const bundle = {
    code: meta.code,
    name: meta.name,
    market: meta.market,
    industry: meta.industry,
    isEtf: meta.isEtf,
    priceSource,
    hasRealSnapshot: Boolean(realEndDate),
    realEndDate,
    hasSyntheticTail,
    candles,
    institutional,
    revenues,
    quarterlyFinancials,
    fullHistoryLoaded: true,
    warnings,
    cacheDate: refDate,
    cachedAt: `${refDate}T08:00:00.000Z`,
    fromCache: false,
  };
  if (useCache) cachedStockBundles.set(cleanCode, bundle);
  return { ...bundle };
}

export function getDemoStockAdjustmentEvents(code, nowDate = new Date(), realSnapshotOverride = undefined) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!DEMO_STOCK_META[cleanCode]) return [];
  const snap = getInjectedRealSnapshot(realSnapshotOverride);
  const realDivs = snap?.stocks?.[cleanCode]?.dividends;
  if (Array.isArray(realDivs) && realDivs.length > 0) {
    return realDivs
      .filter((d) => Number(d.CashEarningsDistribution) > 0)
      .map((d) => ({ date: d.date, type: 'cash', value: Number(d.CashEarningsDistribution) }));
  }
  const deltaWeeks = computeDemoWeekShift(nowDate);
  const sh = (iso) => shiftDateWeeks(iso, deltaWeeks);
  if (cleanCode === '2330') {
    return [
      { date: sh('2025-03-18'), type: 'cash', value: 4.0 },
      { date: sh('2025-09-16'), type: 'cash', value: 4.5 },
      { date: sh('2026-03-17'), type: 'cash', value: 4.5 },
    ];
  }
  return [];
}

export function getDemoLatestPrices(targetStocks = [], nowDate = new Date(), realSnapshotOverride = undefined) {
  const priceMap = new Map();
  const prevMap = new Map();
  const list = Array.isArray(targetStocks) && targetStocks.length > 0
    ? targetStocks
    : DEMO_STOCK_CODES.map((c) => ({ code: c }));
  for (const st of list) {
    const code = String(st?.code || '').trim().toUpperCase();
    if (!DEMO_STOCK_META[code]) continue;
    const bundle = getDemoStockBundle(code, nowDate, realSnapshotOverride);
    const cs = bundle.candles || [];
    if (cs.length >= 1) {
      priceMap.set(code, cs[cs.length - 1].close);
      prevMap.set(code, cs.length >= 2 ? cs[cs.length - 2].close : cs[cs.length - 1].close);
    }
  }
  const meta = getDemoSnapshotMeta(nowDate, realSnapshotOverride);
  return {
    map: priceMap,
    prevMap,
    channel: meta.hasRealSnapshot
      ? (meta.hasSyntheticTail ? `真實歷史(${meta.snapshotDate})+模擬延伸` : `真實歷史(${meta.snapshotDate})`)
      : '示範模擬收盤價',
  };
}

export function getDemoHistCloseSeries(code, startDate, endDate, nowDate = new Date(), realSnapshotOverride = undefined) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!DEMO_STOCK_META[cleanCode]) return {};
  const bundle = getDemoStockBundle(cleanCode, nowDate, realSnapshotOverride);
  const out = {};
  for (const bar of bundle.candles) {
    if ((!startDate || bar.time >= startDate) && (!endDate || bar.time <= endDate)) {
      out[bar.time] = bar.close;
    }
  }
  return out;
}

export function getDemoSymbolDict() {
  return DEMO_STOCK_CODES.map((code) => {
    const m = DEMO_STOCK_META[code];
    return { code: m.code, name: m.name, market: m.market, category: m.category };
  });
}

export function getDemoStockNews(code, nowDate = new Date()) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const meta = DEMO_STOCK_META[cleanCode] || DEMO_STOCK_META['2330'];
  const refDate = getDemoReferenceDate(nowDate);
  const dates = getTradingDates(20, refDate);
  return {
    code: meta.code,
    name: meta.name,
    items: generateStockNews(meta, dates),
    sourcesUsed: ['示範模擬快訊'],
    warnings: [],
    fetchedAtTs: Date.now(),
    fetchedAt: `${refDate} 15:30`,
    fromCache: false,
  };
}

function calcRetPct(candles, lookback) {
  if (!candles || candles.length < 2) return null;
  const last = candles[candles.length - 1];
  const base = candles[Math.max(0, candles.length - 1 - lookback)];
  if (!base || !(base.close > 0)) return null;
  return Math.round(((last.close - base.close) / base.close) * 10000) / 100;
}

function extendMarketChips(realMkt, refDate, chipDates) {
  const rng = createSeededRng(910099);
  const randN = createSeededNormal(rng);
  const r2 = (v) => Math.round(v * 100) / 100;

  let marketInst;
  if (realMkt && Array.isArray(realMkt.marketInst) && realMkt.marketInst.length > 0) {
    const base = realMkt.marketInst.filter((x) => x && x.date && x.date <= refDate);
    const extraDates = base.length ? getWeekdaysBetween(base[base.length - 1].date, refDate, 250) : [];
    const ext = extraDates.map((date) => {
      const fBuy = r2(950 + rng() * 650);
      const fSell = r2(Math.max(200, fBuy - randN(15, 160)));
      const tBuy = r2(120 + rng() * 140);
      const tSell = r2(Math.max(40, tBuy - randN(18, 45)));
      const dBuy = r2(180 + rng() * 140);
      const dSell = r2(Math.max(50, dBuy - randN(0, 55)));
      const totalBuy = r2(fBuy + tBuy + dBuy);
      const totalSell = r2(fSell + tSell + dSell);
      return { date, foreignBuy: fBuy, foreignSell: fSell, foreign: r2(fBuy - fSell), trustBuy: tBuy, trustSell: tSell, trust: r2(tBuy - tSell), dealerBuy: dBuy, dealerSell: dSell, dealer: r2(dBuy - dSell), totalBuy, totalSell, total: r2(totalBuy - totalSell) };
    });
    marketInst = [...base, ...ext].slice(-160);
  } else {
    marketInst = chipDates.map((date) => {
      const fBuy = r2(950 + rng() * 650);
      const fSell = r2(Math.max(200, fBuy - randN(15, 160)));
      const tBuy = r2(120 + rng() * 140);
      const tSell = r2(Math.max(40, tBuy - randN(18, 45)));
      const dBuy = r2(180 + rng() * 140);
      const dSell = r2(Math.max(50, dBuy - randN(0, 55)));
      const totalBuy = r2(fBuy + tBuy + dBuy);
      const totalSell = r2(fSell + tSell + dSell);
      return { date, foreignBuy: fBuy, foreignSell: fSell, foreign: r2(fBuy - fSell), trustBuy: tBuy, trustSell: tSell, trust: r2(tBuy - tSell), dealerBuy: dBuy, dealerSell: dSell, dealer: r2(dBuy - dSell), totalBuy, totalSell, total: r2(totalBuy - totalSell) };
    });
  }

  let futuresOi;
  if (realMkt && Array.isArray(realMkt.futuresOi) && realMkt.futuresOi.length > 0) {
    const base = realMkt.futuresOi.filter((x) => x && x.date && x.date <= refDate);
    const extraDates = base.length ? getWeekdaysBetween(base[base.length - 1].date, refDate, 250) : [];
    let fOi = base.length ? Number(base[base.length - 1].foreignOiNet) || -20000 : -20000;
    const ext = extraDates.map((date) => {
      const diff = Math.round(randN(0, 2400));
      fOi = Math.max(-55000, Math.min(25000, fOi + diff));
      const trustOiNet = Math.round((base[base.length - 1]?.trustOiNet || 18000) + randN(0, 1500));
      const dealerOiNet = Math.round((base[base.length - 1]?.dealerOiNet || -4000) + randN(0, 1200));
      return { date, foreignLongOi: Math.max(0, 42000 + Math.max(0, fOi)), foreignShortOi: Math.max(0, 42000 + Math.max(0, -fOi)), foreignOiNet: fOi, trustOiNet, dealerOiNet, foreignOiDiff: diff, totalOiNet: fOi + trustOiNet + dealerOiNet };
    });
    futuresOi = [...base, ...ext].slice(-160);
  } else {
    let fOi = -22500;
    futuresOi = chipDates.map((date, idx) => {
      const diff = Math.round(randN(60, 2600));
      fOi = Math.max(-48000, Math.min(18000, fOi + diff));
      const trustOiNet = Math.round(18000 + randN(0, 2500));
      const dealerOiNet = Math.round(-4500 + randN(0, 1800));
      return { date, foreignLongOi: Math.max(0, 42000 + Math.max(0, fOi)), foreignShortOi: Math.max(0, 42000 + Math.max(0, -fOi)), foreignOiNet: fOi, trustOiNet, dealerOiNet, foreignOiDiff: idx === 0 ? null : diff, totalOiNet: fOi + trustOiNet + dealerOiNet };
    });
  }

  let margin;
  if (realMkt && Array.isArray(realMkt.margin) && realMkt.margin.length > 0) {
    const base = realMkt.margin.filter((x) => x && x.date && x.date <= refDate);
    const extraDates = base.length ? getWeekdaysBetween(base[base.length - 1].date, refDate, 250) : [];
    let marginYi = base.length ? Number(base[base.length - 1].marginYi) || 3100 : 3100;
    let shortBal = base.length ? Number(base[base.length - 1].shortBalance) || 280000 : 280000;
    const ext = extraDates.map((date) => {
      const mDiff = r2(randN(0, 22));
      const sDiff = Math.round(randN(0, 5500));
      marginYi = r2(Math.max(1800, marginYi + mDiff));
      shortBal = Math.max(100000, shortBal + sDiff);
      return { date, marginYi, marginDiffYi: mDiff, shortBalance: shortBal, shortDiff: sDiff };
    });
    margin = [...base, ...ext].slice(-160);
  } else {
    let marginYi = 3120;
    let shortBal = 285000;
    margin = chipDates.map((date, idx) => {
      const mDiff = r2(randN(1.2, 24));
      const sDiff = Math.round(randN(0, 6500));
      marginYi = r2(Math.max(2200, marginYi + mDiff));
      shortBal = Math.max(120000, shortBal + sDiff);
      return { date, marginYi, marginDiffYi: idx === 0 ? null : mDiff, shortBalance: shortBal, shortDiff: idx === 0 ? null : sDiff };
    });
  }

  return { marketInst, futuresOi, margin };
}

export function getDemoMarketBundle(nowDate = new Date(), realSnapshotOverride = undefined) {
  const refDate = getDemoReferenceDate(nowDate);
  const snap = getInjectedRealSnapshot(realSnapshotOverride);
  const useCache = realSnapshotOverride === undefined;
  if (useCache) {
    ensureCacheFresh(refDate, snap);
    if (cachedMarketBundle) {
      return { ...cachedMarketBundle, fromCache: true };
    }
  }

  const realMkt = snap?.market || null;
  const fallbackDates = getTradingDates(500, refDate);
  let hasSyntheticTail = false;
  let realEndDate = '';

  const buildIndex = (realArr, opts) => {
    if (Array.isArray(realArr) && realArr.length >= 20) {
      const ext = extendCandlesToDate(realArr, refDate, opts);
      if (ext.hasSyntheticTail) hasSyntheticTail = true;
      if (ext.realEndDate && (!realEndDate || ext.realEndDate > realEndDate)) realEndDate = ext.realEndDate;
      return ext.candles;
    }
    return null;
  };

  const taiex = buildIndex(realMkt?.taiex, { code: 'TAIEX', isIndex: true, volumeUnit: 'yi', fallbackVol: 0.011, seed: 910101 })
    || generateCandles({ dates: fallbackDates, seed: 910001, startClose: 19650, targetClose: 23480.5, targetPrevClose: 23265.2, vol: 0.0108, baseVolumeLots: 3850, isIndex: true, volumeUnit: 'yi' });

  const tpex = buildIndex(realMkt?.tpex, { code: 'TPEx', isIndex: true, volumeUnit: 'yi', fallbackVol: 0.012, seed: 910102 })
    || generateCandles({ dates: fallbackDates, seed: 910002, startClose: 236.5, targetClose: 264.8, targetPrevClose: 263.1, vol: 0.0118, baseVolumeLots: 1080, isIndex: true, volumeUnit: 'yi' });

  const txDay = buildIndex(realMkt?.txDay, { code: 'TXD', isIndex: true, volumeUnit: 'contracts', fallbackVol: 0.0115, seed: 910103 })
    || generateCandles({ dates: fallbackDates.slice(-260), seed: 910003, startClose: taiex[Math.max(0, taiex.length - 260)].close + 25, targetClose: taiex[taiex.length - 1].close + 32, targetPrevClose: taiex[taiex.length - 2].close + 28, vol: 0.0115, baseVolumeLots: 102000, isIndex: true, volumeUnit: 'contracts', baseOpenInterest: 88000 }).map((b) => ({ ...b, contractDate: b.time.slice(0, 7).replace('-', '') }));

  const txNight = buildIndex(realMkt?.txNight, { code: 'TXN', isIndex: true, volumeUnit: 'contracts', fallbackVol: 0.012, seed: 910104 })
    || generateCandles({ dates: fallbackDates.slice(-260), seed: 910004, startClose: taiex[Math.max(0, taiex.length - 260)].close + 30, targetClose: taiex[taiex.length - 1].close + 54, targetPrevClose: taiex[taiex.length - 2].close + 35, vol: 0.012, baseVolumeLots: 58000, isIndex: true, volumeUnit: 'contracts', baseOpenInterest: 88000 }).map((b) => ({ ...b, contractDate: b.time.slice(0, 7).replace('-', '') }));

  const chipDates = taiex.slice(-120).map((c) => c.time);
  const { marketInst, futuresOi, margin } = extendMarketChips(realMkt, refDate, chipDates);

  const usMacro = realMkt && Array.isArray(realMkt.usMacro) && realMkt.usMacro.length > 0
    ? realMkt.usMacro
    : [
        { symbol: '^DJI', label: '道瓊工業', date: refDate, close: 44120.4, prevClose: 43980.1, change: 140.3, changePct: 0.32 },
        { symbol: '^GSPC', label: '標普 500', date: refDate, close: 5988.6, prevClose: 5951.2, change: 37.4, changePct: 0.63 },
        { symbol: '^IXIC', label: '那斯達克', date: refDate, close: 19214.8, prevClose: 19042.5, change: 172.3, changePct: 0.9 },
        { symbol: '^SOX', label: '費城半導體', date: refDate, close: 5186.2, prevClose: 5098.7, change: 87.5, changePct: 1.72 },
        { symbol: 'TSM', label: '台積電 ADR', date: refDate, close: 198.4, prevClose: 194.6, change: 3.8, changePct: 1.95 },
      ];

  const r2 = (v) => Math.round(v * 100) / 100;
  const lastTaiex = taiex[taiex.length - 1];
  const lastTx = txDay[txDay.length - 1];
  const basisPts = r2(lastTx.close - lastTaiex.close);
  const basisPct = r2((basisPts / lastTaiex.close) * 100);
  const r5Taiex = calcRetPct(taiex, 5);
  const r5Tpex = calcRetPct(tpex, 5);
  const r20Taiex = calcRetPct(taiex, 20);
  const r20Tpex = calcRetPct(tpex, 20);

  const warnings = realEndDate
    ? [
        hasSyntheticTail
          ? `示範資料說明：${realEndDate}（含）以前為真實歷史資料，之後為平滑模擬延伸`
          : `示範資料說明：大盤與美股指標為截至 ${realEndDate} 之真實歷史快照`,
      ]
    : ['線上示範模式：大盤與美股指標皆為模擬資料'];

  const bundle = {
    cacheDate: refDate,
    fetchedAtTs: Date.now(),
    fetchedAt: `${lastTaiex.time} 收盤`,
    hasRealSnapshot: Boolean(realEndDate),
    realEndDate,
    hasSyntheticTail,
    taiex,
    tpex,
    txDay,
    txNight,
    marketInst,
    futuresOi,
    margin,
    usMacro,
    basis: {
      date: lastTx.time,
      taiexDate: lastTaiex.time,
      taiexClose: lastTaiex.close,
      txClose: lastTx.close,
      txContractDate: lastTx.contractDate || lastTx.time.slice(0, 7).replace('-', ''),
      points: basisPts,
      pct: basisPct,
    },
    relativeStrength: {
      taiex5dPct: r5Taiex,
      tpex5dPct: r5Tpex,
      diff5dPct: r5Taiex !== null && r5Tpex !== null ? r2(r5Taiex - r5Tpex) : null,
      taiex20dPct: r20Taiex,
      tpex20dPct: r20Tpex,
      diff20dPct: r20Taiex !== null && r20Tpex !== null ? r2(r20Taiex - r20Tpex) : null,
    },
    warnings,
    fromCache: false,
  };
  if (useCache) cachedMarketBundle = bundle;
  return { ...bundle };
}

export function getDemoMarketNews(nowDate = new Date()) {
  const refDate = getDemoReferenceDate(nowDate);
  const dates = getTradingDates(15, refDate);
  const d = (offset) => dates[Math.max(0, dates.length - 1 - offset)] || refDate;
  return {
    items: [
      { title: '[示範] 加權指數守穩月線支撐，電子權值領軍反彈', source: '示範模擬快訊', link: '', time: `${d(0)} 14:40`, timestamp: Date.parse(`${d(0)}T06:40:00Z`), categoryTag: '大盤焦點' },
      { title: '[示範] 外資現貨轉為溫和買超，台指期淨空單小幅回補', source: '示範模擬快訊', link: '', time: `${d(0)} 16:10`, timestamp: Date.parse(`${d(0)}T08:10:00Z`), categoryTag: '外資籌碼' },
      { title: '[示範] 美股費半與台積電 ADR 走強，台指期夜盤小幅正價差', source: '示範模擬快訊', link: '', time: `${d(1)} 07:30`, timestamp: Date.parse(`${d(1)}T00:30:00Z`), categoryTag: '期貨美股' },
      { title: '[示範] 櫃買中小型股輪動加速，留意融資餘額變化', source: '示範模擬快訊', link: '', time: `${d(2)} 13:55`, timestamp: Date.parse(`${d(2)}T05:55:00Z`), categoryTag: '外資籌碼' },
      { title: '[示範] 投信季底作帳買盤聚焦 AI 供應鏈與高殖利率族群', source: '示範模擬快訊', link: '', time: `${d(3)} 15:20`, timestamp: Date.parse(`${d(3)}T07:20:00Z`), categoryTag: '大盤焦點' },
      { title: '[示範] 市場關注聯準會利率路徑與本週美國通膨數據公布', source: '示範模擬快訊', link: '', time: `${d(4)} 08:15`, timestamp: Date.parse(`${d(4)}T00:15:00Z`), categoryTag: '期貨美股' },
    ],
    sourcesUsed: ['示範模擬快訊'],
    warnings: [],
    fetchedAtTs: Date.now(),
    fetchedAt: `${refDate} 16:10`,
    fromCache: false,
  };
}

export async function getDemoCloudAiResult(kind, ctx = {}, nowDate = new Date()) {
  const refDate = getDemoReferenceDate(nowDate);
  await new Promise((r) => setTimeout(r, 220));
  const code = String(ctx.code || '2330').toUpperCase();
  const name = ctx.name || DEMO_STOCK_META[code]?.name || code;
  const price = Number(ctx.lastPrice || ctx.price || DEMO_STOCK_META[code]?.currentPrice || 100);
  const support = roundPriceByTick(price * 0.945);
  const resist = roundPriceByTick(price * 1.075);
  const stop = roundPriceByTick(price * 0.92);
  const target1 = roundPriceByTick(price * 1.08);
  const target2 = roundPriceByTick(price * 1.15);

  if (kind === 'tech') {
    return {
      decision: {
        verdict: '偏多觀察',
        stance: '偏多震盪',
        score: 74,
        confidence: '中',
        summary: `【示範模擬 AI 報告】${name}（${code}）收盤位於 $${price} 附近，短中期均線結構明確。回測下方支撐區 $${support} 不破仍有利於波段延續；正式離線版填入自備 API Key 或本機 Ollama 即可產生即時分析。`,
        resonance: {
          technical: { status: 'bull', note: `均線多頭結構，回測 $${support} 有撐（模擬）` },
          volumePrice: { status: 'neutral', note: '量能溫和配合，等待突破放量（模擬）' },
          chips: { status: 'bull', note: '外資與投信近期偏多調整（模擬）' },
        },
        horizons: {
          short: { bias: 'neutral', timeframe: '1~4週', summary: `短線於 $${support}～$${resist} 區間震盪換手（模擬）`, keyLevel: `防守 $${support}` },
          medium: { bias: 'bull', timeframe: '1~3個月', summary: '月季線維持多頭排列，週 K 低點墊高（模擬）', keyLevel: `目標 $${target1}` },
          long: { bias: 'bull', timeframe: '6~12個月+', summary: '長線均線向上，結構維持偏多（模擬）', keyLevel: `長線 $${target2}` },
        },
        plan: {
          pullbackLow: support,
          pullbackHigh: roundPriceByTick(price * 0.975),
          breakoutPrice: resist,
          takeProfit1: target1,
          takeProfit2: target2,
          stopLossPrice: stop,
          rationale: `1. 進場策略：不急於追高，留意拉回 $${support}～$${roundPriceByTick(price * 0.975)} 區間量縮止穩訊號。\n2. 風控停損：若日收盤跌破 $${stop} 建議執行紀律減碼。\n3. 目標參考：第一壓力 $${target1}，突破後再看 $${target2}。`,
        },
      },
      modelTag: '[示範模擬] Gemini',
      sources: [],
      searchQueries: [],
      updatedAt: refDate,
    };
  }

  if (kind === 'financials') {
    return {
      summary:
        `> 🧪 **線上示範模擬 AI 報告**（下載離線正式版後，可填入自備 Gemini / OpenAI / Claude API Key 或連線本機 Ollama 即時解讀財報與 PDF）\n\n` +
        `## 1. ${name}（${code}）基本面總評\n` +
        `- **營收動能**：近幾季營收維持穩健年增，產品組合改善帶動整體獲利品質提升。\n` +
        `- **三率觀察**：毛利率與營益率維持在產業健康區間，顯示具一定訂價權與規模經濟。\n\n` +
        `## 2. 關鍵財務亮點\n` +
        `- **EPS 趨勢**：連續數季穩定成長，淡季不淡特徵明顯。\n` +
        `- **自由現金流**：營運現金流入穩定，支撐後續資本支出與配息政策。\n\n` +
        `## 3. 風險與追蹤重點\n` +
        `- 留意匯率波動、主要客戶拉貨節奏及下季法說會對毛利率指引。\n` +
        `- 建議搭配月營收 YoY 與技術面支撐位 $${support} 綜合評估進出場。`,
      model: '[示範模擬] Gemini',
      updatedAt: refDate,
      sources: [],
      searchQueries: [],
      usage: null,
      _sessionMeta: {
        basePrompt: `示範財報分析 ${name} (${code})`,
        pdfBase64: null,
        geminiFileUri: null,
        pdfName: '',
      },
    };
  }

  if (kind === 'fin_followup') {
    return {
      answer:
        `> 🧪 **示範模擬追問回覆**\n\n` +
        `針對您的提問「${String(ctx.question || '').slice(0, 60)}」：\n\n` +
        `以目前示範資料來看，${name} 建議優先追蹤 **連續三個月營收年增率（YoY）** 以及 **季毛利率是否守穩**。正式離線版接上真實金鑰或本機 Ollama 後，即可針對上傳的財報 PDF 進行深度多輪問答。`,
      modelTag: '[示範模擬] Gemini',
      sources: [],
      searchQueries: [],
      usage: null,
      pdfBase64: null,
      geminiFileUri: null,
      updatedAt: refDate,
    };
  }

  if (kind === 'outlook') {
    const closePx = Number(ctx.closePrice) || 0;
    const sugShort = closePx > 0 ? Math.round(closePx * 1.07) : null;
    const sugTarget = closePx > 0 ? Math.round(closePx * 1.16) : null;
    const sugLong = closePx > 0 ? Math.round(closePx * 1.28) : null;
    const sugStop = closePx > 0 ? Math.round(closePx * 0.9) : null;
    return {
      outlookObj: {
        thesis: `【示範模擬】${name}（${code}）受惠於核心產業需求擴張與技術門檻，長期競爭優勢明確。`,
        outlook: `【示範模擬】未來 2～4 季營運具支撐力道，持續追蹤月營收年增率 (YoY)、單季毛利率與法說會資本支出指引。`,
        catalysts: '1. 新一代產品線放量貢獻營收\n2. 主要客戶資本支出持續增加\n3. 高毛利業務比重逐季拉升',
        risks: '1. 總體經濟與利率政策波動\n2. 匯率與原料成本變化\n3. 市場評價偏高後的修正風險',
        suggestedTargetPrice: sugTarget,
        targetPriceBasis: '【示範模擬】以現價基準搭配產業成長率與合理本益比區間估算',
        suggestedStopLoss: sugStop,
        horizons: {
          short: { bias: 'neutral', timeframe: '1~3個月', summary: '短期追蹤月營收 YoY 與法人籌碼延續性（模擬）', keyLevel: sugShort ? `短目標 $${sugShort}` : '--' },
          medium: { bias: 'bull', timeframe: '2~4季', summary: '中期關注毛利率與 EPS 成長趨勢（模擬）', keyLevel: sugTarget ? `中目標 $${sugTarget}` : '--' },
          long: { bias: 'bull', timeframe: '1~3年+', summary: '長期看好產業地位與資本配置韌性（模擬）', keyLevel: sugLong ? `長目標 $${sugLong}` : '--' },
        },
        horizonTargets: sugTarget ? {
          short: { price: sugShort, basis: '【示範模擬】短期動能參考 1.07x' },
          medium: { price: sugTarget, basis: '【示範模擬】以現價基準搭配產業成長率與合理本益比區間估算' },
          long: { price: sugLong, basis: '【示範模擬】長期估值延伸參考 1.28x' },
        } : null,
      },
      modelTag: '[示範模擬] Gemini',
      sources: [],
      searchQueries: [],
      updatedAt: refDate,
    };
  }

  return {
    decision: {
      verdict: '震盪偏多',
      stance: '偏多震盪',
      score: 68,
      recommendedExposureMin: 55,
      recommendedExposureMax: 75,
      styleCall: '權值撐盤、留意輪動（模擬）',
      summary: '【示範模擬大盤總評】加權指數守穩重要均線，美股費半與台積電 ADR 偏強帶動氣氛，但外資期貨淨空單仍處相對高位，操作上宜保留現金彈性、採逢低分批佈局。',
      dimensions: {
        technical: { status: 'bull', note: '加權站穩月季線（模擬）' },
        chips: { status: 'neutral', note: '外資現貨買超、期貨避險空單高檔（模擬）' },
        macro: { status: 'bull', note: '美股費半與 ADR 氣氛偏多（模擬）' },
        news: { status: 'neutral', note: '多空訊息交錯（模擬）' },
      },
      horizons: {
        short: { bias: 'neutral', timeframe: '1~4週', summary: '短線區間震盪，留意量能與美股波動（模擬）', keyLevel: '防守 22,850' },
        medium: { bias: 'bull', timeframe: '1~3個月', summary: '季線向上，權值股撐盤（模擬）', keyLevel: '目標 23,850' },
        long: { bias: 'bull', timeframe: '6~12個月+', summary: '年線趨勢正向，長線留意總經變數（模擬）', keyLevel: '年線 21,500' },
      },
      levels: {
        taiex: { support1: 22850, support2: 22400, resistance1: 23850, resistance2: 24200 },
        tpex: { support1: 258, resistance1: 274 },
        tx: { support1: 22820, resistance1: 23900 },
      },
      actionPlan: '1. 總部位控管：建議維持 6～7 成持股水位。\n2. 族群方向：優先關注具營收年增與法人買超支持的權值股與大型 ETF。\n3. 風險防守：若加權跌破季線且爆量長黑，適度降低融資槓桿。',
    },
    modelTag: '[示範模擬] Gemini',
    sources: [],
    searchQueries: [],
    updatedAt: refDate,
    isLocalDiag: false,
  };
}
