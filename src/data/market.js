import { todayLocalISO } from '../shared/format.js';
import {
  shiftDaysISO,
  shiftYearsISO,
  fetchFinMind,
  parseFinMindIndexPrices,
  parseFinMindFuturesTX,
  parseMarketTotalInst,
  parseFuturesInstTX,
  parseMarketTotalMargin,
  parseUSStockLatest,
  mergeCandlesChronological,
} from './finmind.js';
import { formatNewsTime } from './news.js';

const MARKET_CACHE_KEY = 'tw_stock_market_cache_v2';
const MARKET_CACHE_TTL_MS = 30 * 60 * 1000;
const MARKET_INDEX_MIN_DATE = '1960-01-01';
const MARKET_TX_MIN_DATE = '1990-01-01';
const MARKET_INDEX_MAX_CHUNKS = 15;
const MARKET_TX_MAX_CHUNKS = 35;

let marketHistoryMemCache = {
  cacheDate: '',
  taiex: [],
  tpex: [],
  txDay: [],
  txNight: [],
  fullHistoryLoaded: { taiex: false, tpex: false, tx: false },
};

export function clearMarketMemoryCache() {
  marketHistoryMemCache = {
    cacheDate: '',
    taiex: [],
    tpex: [],
    txDay: [],
    txNight: [],
    fullHistoryLoaded: { taiex: false, tpex: false, tx: false },
  };
}

function createAbortError(message = '已取消抓取') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

function applyMarketMemOverlay(bundle, today) {
  if (!marketHistoryMemCache || marketHistoryMemCache.cacheDate !== today) {
    return {
      ...bundle,
      fullHistoryLoadedByKey: { taiex: false, tpex: false, tx: false },
    };
  }
  const taiex = mergeCandlesChronological(bundle.taiex || [], marketHistoryMemCache.taiex || []);
  const tpex = mergeCandlesChronological(bundle.tpex || [], marketHistoryMemCache.tpex || []);
  const txDay = mergeCandlesChronological(bundle.txDay || [], marketHistoryMemCache.txDay || []);
  const txNight = mergeCandlesChronological(bundle.txNight || [], marketHistoryMemCache.txNight || []);
  return {
    ...bundle,
    taiex,
    tpex,
    txDay,
    txNight,
    fullHistoryLoadedByKey: { ...marketHistoryMemCache.fullHistoryLoaded },
  };
}

export async function fetchMarketHistoryBackfill(key, currentBundle, targetStart, opts = {}) {
  const normKey = key === 'tpex' || key === 'tx' ? key : 'taiex';
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    if (normKey === 'tx') {
      const day = currentBundle?.txDay || [];
      const night = currentBundle?.txNight || [];
      return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: true, chunksFetched: 0, rateLimited: false, aborted: false };
    }
    const c = normKey === 'tpex' ? (currentBundle?.tpex || []) : (currentBundle?.taiex || []);
    return { key: normKey, candles: c, fullHistoryLoaded: true, chunksFetched: 0, rateLimited: false, aborted: false };
  }
  const today = todayLocalISO();
  const token = String(opts.finmindToken || '').trim();
  const signal = opts.signal || null;
  const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;
  const chunkYears = Math.max(1, Number(opts.chunkYears) || 10);
  const txChunkDays = Math.max(90, Number(opts.txChunkDays) || 540);

  if (marketHistoryMemCache.cacheDate !== today) {
    clearMarketMemoryCache();
    marketHistoryMemCache.cacheDate = today;
  }

  const getInitialTxPair = () => ({
    day: mergeCandlesChronological(currentBundle?.txDay || [], marketHistoryMemCache.txDay || []),
    night: mergeCandlesChronological(currentBundle?.txNight || [], marketHistoryMemCache.txNight || []),
  });

  if (normKey === 'tx') {
    let { day, night } = getInitialTxPair();
    const earliestDay = day[0]?.time || '';
    const earliestNight = night[0]?.time || '';
    let earliest = earliestDay && earliestNight
      ? (earliestDay < earliestNight ? earliestDay : earliestNight)
      : (earliestDay || earliestNight);
    let fullLoaded = Boolean(marketHistoryMemCache.fullHistoryLoaded.tx);

    if (!earliest) {
      return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: false, chunksFetched: 0, rateLimited: false, aborted: false };
    }
    if (fullLoaded || (targetStart && targetStart !== 'ALL' && earliest <= targetStart)) {
      return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: fullLoaded, chunksFetched: 0, rateLimited: false, aborted: false };
    }

    let cursorEnd = shiftDaysISO(earliest, -1);
    let consecutiveEmpty = 0;
    let chunksFetched = 0;

    while (chunksFetched < MARKET_TX_MAX_CHUNKS) {
      if (signal && signal.aborted) {
        return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: true };
      }
      if (cursorEnd < MARKET_TX_MIN_DATE) {
        fullLoaded = true;
        break;
      }
      let chunkStart = shiftDaysISO(cursorEnd, -txChunkDays);
      if (chunkStart < MARKET_TX_MIN_DATE) chunkStart = MARKET_TX_MIN_DATE;

      try {
        const rows = await fetchFinMind('TaiwanFuturesDaily', 'TX', chunkStart, token, cursorEnd, {
          timeoutMs: 25000,
          signal,
        });
        chunksFetched++;
        const pDay = parseFinMindFuturesTX(rows, 'position');
        const pNight = parseFinMindFuturesTX(rows, 'after_market');
        const prevDayLen = day.length;
        const prevNightLen = night.length;
        const prevEarliest = earliest;

        day = mergeCandlesChronological(day, pDay);
        night = mergeCandlesChronological(night, pNight);

        const newEarliestDay = day[0]?.time || '';
        const newEarliestNight = night[0]?.time || '';
        earliest = newEarliestDay && newEarliestNight
          ? (newEarliestDay < newEarliestNight ? newEarliestDay : newEarliestNight)
          : (newEarliestDay || newEarliestNight);

        const addedOlder = earliest < prevEarliest || day.length > prevDayLen || night.length > prevNightLen;
        if (addedOlder) {
          consecutiveEmpty = 0;
          marketHistoryMemCache.txDay = day;
          marketHistoryMemCache.txNight = night;
          marketHistoryMemCache.fullHistoryLoaded.tx = false;
          if (onProgress) {
            onProgress({ key: normKey, txDay: day, txNight: night, candles: day, earliestDate: earliest, chunkCount: chunksFetched, status: 'syncing' });
          }
          const anchor = earliest < chunkStart ? earliest : chunkStart;
          cursorEnd = shiftDaysISO(anchor, -1);
        } else {
          consecutiveEmpty++;
          cursorEnd = shiftDaysISO(chunkStart, -1);
        }

        if (targetStart && targetStart !== 'ALL' && earliest <= targetStart) {
          break;
        }
        if (consecutiveEmpty >= 2 || chunkStart <= MARKET_TX_MIN_DATE) {
          fullLoaded = true;
          break;
        }
      } catch (err) {
        if (err && err.name === 'AbortError') {
          return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: true };
        }
        if (err && err.isRateLimit) {
          return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: false, chunksFetched, rateLimited: true, error: err.message, aborted: false };
        }
        return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: false, chunksFetched, rateLimited: false, error: err?.message || '台指期歷史補抓失敗', aborted: false };
      }
    }

    marketHistoryMemCache.txDay = day;
    marketHistoryMemCache.txNight = night;
    marketHistoryMemCache.fullHistoryLoaded.tx = fullLoaded;
    return { key: normKey, txDay: day, txNight: night, candles: day, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: false };
  }

  // TAIEX / TPEx 指數
  const dataId = normKey === 'tpex' ? 'TPEx' : 'TAIEX';
  let merged = mergeCandlesChronological(currentBundle?.[normKey] || [], marketHistoryMemCache[normKey] || []);
  let fullLoaded = Boolean(marketHistoryMemCache.fullHistoryLoaded[normKey]);

  if (!merged.length) {
    return { key: normKey, candles: [], fullHistoryLoaded: false, chunksFetched: 0, rateLimited: false, aborted: false };
  }
  if (fullLoaded || (targetStart && targetStart !== 'ALL' && merged[0].time <= targetStart)) {
    return { key: normKey, candles: merged, fullHistoryLoaded: fullLoaded, chunksFetched: 0, rateLimited: false, aborted: false };
  }

  let cursorEnd = shiftDaysISO(merged[0].time, -1);
  let consecutiveEmpty = 0;
  let chunksFetched = 0;

  while (chunksFetched < MARKET_INDEX_MAX_CHUNKS) {
    if (signal && signal.aborted) {
      return { key: normKey, candles: merged, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: true };
    }
    if (cursorEnd < MARKET_INDEX_MIN_DATE) {
      fullLoaded = true;
      break;
    }
    let chunkStart = shiftYearsISO(cursorEnd, -chunkYears);
    if (chunkStart < MARKET_INDEX_MIN_DATE) chunkStart = MARKET_INDEX_MIN_DATE;

    try {
      const rows = await fetchFinMind('TaiwanStockPrice', dataId, chunkStart, token, cursorEnd, {
        timeoutMs: 25000,
        signal,
      });
      chunksFetched++;
      const parsed = parseFinMindIndexPrices(rows);
      const prevLen = merged.length;
      const prevEarliest = merged[0].time;
      merged = mergeCandlesChronological(merged, parsed);
      const addedOlder = merged[0].time < prevEarliest || merged.length > prevLen;

      if (addedOlder) {
        consecutiveEmpty = 0;
        marketHistoryMemCache[normKey] = merged;
        marketHistoryMemCache.fullHistoryLoaded[normKey] = false;
        if (onProgress) {
          onProgress({ key: normKey, candles: merged, earliestDate: merged[0].time, chunkCount: chunksFetched, status: 'syncing' });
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
      if (consecutiveEmpty >= 2 || chunkStart <= MARKET_INDEX_MIN_DATE) {
        fullLoaded = true;
        break;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { key: normKey, candles: merged, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: true };
      }
      if (err && err.isRateLimit) {
        return { key: normKey, candles: merged, fullHistoryLoaded: false, chunksFetched, rateLimited: true, error: err.message, aborted: false };
      }
      return { key: normKey, candles: merged, fullHistoryLoaded: false, chunksFetched, rateLimited: false, error: err?.message || `${dataId} 歷史補抓失敗`, aborted: false };
    }
  }

  marketHistoryMemCache[normKey] = merged;
  marketHistoryMemCache.fullHistoryLoaded[normKey] = fullLoaded;
  return { key: normKey, candles: merged, fullHistoryLoaded: fullLoaded, chunksFetched, rateLimited: false, aborted: false };
}

function loadMarketCache() {
  try {
    const store = globalThis.sessionStorage;
    const raw = store ? store.getItem(MARKET_CACHE_KEY) : null;
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function saveMarketCache(bundle) {
  try {
    const store = globalThis.sessionStorage;
    if (!store) return;
    store.setItem(MARKET_CACHE_KEY, JSON.stringify(bundle));
  } catch (_) {}
}

export function calcPeriodReturnPct(candles, lookbackBars) {
  if (!Array.isArray(candles) || candles.length < 2) return null;
  const last = candles[candles.length - 1];
  const baseIdx = Math.max(0, candles.length - 1 - lookbackBars);
  const base = candles[baseIdx];
  if (!base || !(base.close > 0)) return null;
  return Math.round(((last.close - base.close) / base.close) * 10000) / 100;
}

export async function fetchMarketBundle(opts = {}) {
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return demo.getMarketBundle();
  }
  const today = todayLocalISO();
  const token = String(opts.finmindToken || '').trim();
  const force = Boolean(opts.force);

  if (force) {
    clearMarketMemoryCache();
  } else {
    const hit = loadMarketCache();
    if (
      hit &&
      hit.cacheDate === today &&
      Date.now() - (Number(hit.fetchedAtTs) || 0) <= MARKET_CACHE_TTL_MS &&
      (hit.taiex?.length || hit.tpex?.length || hit.txDay?.length)
    ) {
      return applyMarketMemOverlay({ ...hit, fromCache: true }, today);
    }
  }

  const startIdx = shiftYearsISO(today, -3);
  const startTx = shiftDaysISO(today, -420);
  const startChips = shiftDaysISO(today, -210);
  const startUs = shiftDaysISO(today, -18);

  const [taiexRes, tpexRes, txRes, instRes, futOiRes, marginRes, djiRes, gspcRes, ixicRes, soxRes, tsmRes] = await Promise.allSettled([
    fetchFinMind('TaiwanStockPrice', 'TAIEX', startIdx, token),
    fetchFinMind('TaiwanStockPrice', 'TPEx', startIdx, token),
    fetchFinMind('TaiwanFuturesDaily', 'TX', startTx, token),
    fetchFinMind('TaiwanStockTotalInstitutionalInvestors', '', startChips, token),
    fetchFinMind('TaiwanFuturesInstitutionalInvestors', 'TX', startChips, token),
    fetchFinMind('TaiwanStockTotalMarginPurchaseShortSale', '', startChips, token),
    fetchFinMind('USStockPrice', '^DJI', startUs, token),
    fetchFinMind('USStockPrice', '^GSPC', startUs, token),
    fetchFinMind('USStockPrice', '^IXIC', startUs, token),
    fetchFinMind('USStockPrice', '^SOX', startUs, token),
    fetchFinMind('USStockPrice', 'TSM', startUs, token),
  ]);

  const taiex = taiexRes.status === 'fulfilled' ? parseFinMindIndexPrices(taiexRes.value) : [];
  const tpex = tpexRes.status === 'fulfilled' ? parseFinMindIndexPrices(tpexRes.value) : [];
  const txRaw = txRes.status === 'fulfilled' ? txRes.value : [];
  const txDay = txRaw.length ? parseFinMindFuturesTX(txRaw, 'position') : [];
  const txNight = txRaw.length ? parseFinMindFuturesTX(txRaw, 'after_market') : [];

  if (taiex.length === 0 && tpex.length === 0 && txDay.length === 0) {
    const hint = taiexRes.status === 'rejected' ? taiexRes.reason?.message : 'FinMind 查無大盤行情資料';
    throw new Error(`無法取得大盤三指數行情（${hint}）。請檢查網路或 FinMind API 額度。`);
  }

  const marketInst = instRes.status === 'fulfilled' ? parseMarketTotalInst(instRes.value) : [];
  const futuresOi = futOiRes.status === 'fulfilled' ? parseFuturesInstTX(futOiRes.value) : [];
  const margin = marginRes.status === 'fulfilled' ? parseMarketTotalMargin(marginRes.value) : [];

  const usMacro = [
    djiRes.status === 'fulfilled' ? parseUSStockLatest(djiRes.value, '^DJI', '道瓊工業') : null,
    gspcRes.status === 'fulfilled' ? parseUSStockLatest(gspcRes.value, '^GSPC', '標普 500') : null,
    ixicRes.status === 'fulfilled' ? parseUSStockLatest(ixicRes.value, '^IXIC', '那斯達克') : null,
    soxRes.status === 'fulfilled' ? parseUSStockLatest(soxRes.value, '^SOX', '費城半導體') : null,
    tsmRes.status === 'fulfilled' ? parseUSStockLatest(tsmRes.value, 'TSM', '台積電 ADR') : null,
  ].filter(Boolean);

  // 計算期現貨正逆價差（對齊共同最新交易日）
  let basis = null;
  if (taiex.length > 0 && txDay.length > 0) {
    const taiexMap = new Map(taiex.map((b) => [b.time, b]));
    let matchTx = null;
    let matchTaiex = null;
    for (let i = txDay.length - 1; i >= 0; i--) {
      const hitT = taiexMap.get(txDay[i].time);
      if (hitT) {
        matchTx = txDay[i];
        matchTaiex = hitT;
        break;
      }
    }
    if (!matchTx) {
      matchTx = txDay[txDay.length - 1];
      matchTaiex = taiex[taiex.length - 1];
    }
    const pts = Math.round((matchTx.close - matchTaiex.close) * 100) / 100;
    const pct = matchTaiex.close > 0 ? Math.round((pts / matchTaiex.close) * 10000) / 100 : 0;
    basis = {
      date: matchTx.time,
      taiexDate: matchTaiex.time,
      taiexClose: matchTaiex.close,
      txClose: matchTx.close,
      txContractDate: matchTx.contractDate,
      points: pts,
      pct,
    };
  }

  // 計算權值 vs 中小型強弱對照
  const r5Taiex = calcPeriodReturnPct(taiex, 5);
  const r5Tpex = calcPeriodReturnPct(tpex, 5);
  const r20Taiex = calcPeriodReturnPct(taiex, 20);
  const r20Tpex = calcPeriodReturnPct(tpex, 20);
  const relativeStrength = {
    taiex5dPct: r5Taiex,
    tpex5dPct: r5Tpex,
    diff5dPct: r5Taiex !== null && r5Tpex !== null ? Math.round((r5Taiex - r5Tpex) * 100) / 100 : null,
    taiex20dPct: r20Taiex,
    tpex20dPct: r20Tpex,
    diff20dPct: r20Taiex !== null && r20Tpex !== null ? Math.round((r20Taiex - r20Tpex) * 100) / 100 : null,
  };

  const warnings = [];
  if (taiex.length === 0) warnings.push('加權指數暫無法取得');
  if (tpex.length === 0) warnings.push('櫃買指數暫無法取得');
  if (txDay.length === 0) warnings.push('台指期日盤暫無法取得');
  if (instRes.status === 'rejected') warnings.push('大盤三大法人現貨暫無法抓取');
  if (futOiRes.status === 'rejected') warnings.push('台指期法人未平倉暫無法抓取');
  if (marginRes.status === 'rejected') warnings.push('大盤融資融券暫無法抓取');

  const nowTs = Date.now();
  const bundle = {
    cacheDate: today,
    fetchedAtTs: nowTs,
    fetchedAt: formatNewsTime(nowTs, ''),
    taiex,
    tpex,
    txDay,
    txNight,
    marketInst,
    futuresOi,
    margin,
    usMacro,
    basis,
    relativeStrength,
    warnings,
    fromCache: false,
  };
  saveMarketCache(bundle);
  return applyMarketMemOverlay(bundle, today);
}
