import { calcSMA, calcMACD } from './indicators.js';

export const HORIZON_TIMEFRAMES = Object.freeze({
  tech: {
    short: '1~4週',
    medium: '1~3個月',
    long: '6~12個月+',
  },
  outlook: {
    short: '1~3個月',
    medium: '2~4季',
    long: '1~3年+',
  },
  market: {
    short: '1~4週',
    medium: '1~3個月',
    long: '6~12個月+',
  },
});

const VALID_BIASES = new Set(['bull', 'neutral', 'bear']);

function isoWeekKey(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return '';
  const dt = new Date(`${s}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return '';
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((dt - yearStart) / 86400000 + 1) / 7);
  return `${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function rollupCandles(candles, period = 'W') {
  const list = Array.isArray(candles) ? candles : [];
  const out = [];
  let curKey = '';
  let curBar = null;
  for (const c of list) {
    if (!c || !c.time) continue;
    const key = period === 'M' ? String(c.time).slice(0, 7) : isoWeekKey(c.time);
    if (!key) continue;
    const open = Number(c.open) || Number(c.close) || 0;
    const high = Number(c.high) || Number(c.close) || 0;
    const low = Number(c.low) || Number(c.close) || 0;
    const close = Number(c.close) || 0;
    const volume = Math.max(0, Number(c.volume) || 0);
    if (key !== curKey) {
      if (curBar) out.push(curBar);
      curKey = key;
      curBar = { time: c.time, open, high, low, close, volume };
    } else if (curBar) {
      curBar.time = c.time;
      if (high > curBar.high) curBar.high = high;
      if (low < curBar.low) curBar.low = low;
      curBar.close = close;
      curBar.volume += volume;
    }
  }
  if (curBar) out.push(curBar);
  return out;
}

function calcReturnPct(candles, lookback) {
  const n = Array.isArray(candles) ? candles.length : 0;
  if (n <= lookback || lookback <= 0) return null;
  const cur = Number(candles[n - 1]?.close);
  const prev = Number(candles[n - 1 - lookback]?.close);
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev <= 0) return null;
  return Math.round(((cur - prev) / prev) * 10000) / 100;
}

function calcSeriesSlopePct(series, idx, lookback) {
  if (!Array.isArray(series) || idx < lookback || idx >= series.length) return null;
  const cur = series[idx];
  const prev = series[idx - lookback];
  if (cur === null || cur === undefined || prev === null || prev === undefined) return null;
  if (!Number.isFinite(Number(cur)) || !Number.isFinite(Number(prev)) || Number(prev) <= 0) return null;
  return Math.round(((Number(cur) - Number(prev)) / Number(prev)) * 10000) / 100;
}

function fmtPct(v) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '--';
  const n = Number(v);
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function fmtNum(v, decimals = 1) {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '--';
  return Number(v).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function scoreToBias(score) {
  if (score >= 1.5) return 'bull';
  if (score <= -1.5) return 'bear';
  return 'neutral';
}

export function normalizeBias(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_BIASES.has(s)) return s;
  if (/bull|偏多|看多|多頭|正向|樂觀/.test(s)) return 'bull';
  if (/bear|偏空|看空|空頭|負向|警戒|保守/.test(s)) return 'bear';
  return 'neutral';
}

export function normalizeHorizonsObject(raw, kind = 'tech') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const tfMap = HORIZON_TIMEFRAMES[kind] || HORIZON_TIMEFRAMES.tech;
  const out = {};
  let hasAny = false;
  for (const key of ['short', 'medium', 'long']) {
    const item = raw[key];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const summary = String(item.summary || item.note || '').trim();
    const keyLevel = String(item.keyLevel || item.level || '').trim();
    const timeframe = String(item.timeframe || tfMap[key] || '').trim();
    if (!summary && !keyLevel && !item.bias) continue;
    out[key] = {
      bias: normalizeBias(item.bias || item.status),
      timeframe: timeframe || tfMap[key],
      summary,
      keyLevel,
    };
    hasAny = true;
  }
  return hasAny ? out : null;
}

export function normalizeHorizonTargets(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let hasAny = false;
  for (const key of ['short', 'medium', 'long']) {
    const item = raw[key];
    if (item === null || item === undefined) continue;
    if (typeof item === 'number' || typeof item === 'string') {
      const n = Number(item);
      if (Number.isFinite(n) && n > 0) {
        out[key] = { price: n, basis: '' };
        hasAny = true;
      }
      continue;
    }
    if (typeof item === 'object' && !Array.isArray(item)) {
      const rawP = item.price ?? item.targetPrice ?? item.value;
      const n = rawP === null || rawP === undefined || rawP === '' ? NaN : Number(rawP);
      const validPrice = Number.isFinite(n) && n > 0 ? n : null;
      const basis = String(item.basis || item.note || item.rationale || '').trim();
      if (validPrice !== null || basis) {
        out[key] = { price: validPrice, basis };
        hasAny = true;
      }
    }
  }
  return hasAny ? out : null;
}

export function calcMultiHorizonMetrics(candles, ind = null, instRows = [], opts = {}) {
  const list = Array.isArray(candles) ? candles : [];
  const n = list.length;
  const tfMap = HORIZON_TIMEFRAMES[opts.kind] || HORIZON_TIMEFRAMES.tech;
  const decimals = Number.isInteger(opts.decimals) ? opts.decimals : (list[n - 1]?.close >= 100 ? 1 : 2);
  const instUnit = String(opts.instUnit || '張');

  if (n < 5) {
    return {
      available: false,
      sampleCount: n,
      horizons: null,
      promptSummaryText: '（K 線樣本不足，無法計算多週期趨勢）',
      stats: null,
    };
  }

  const closes = list.map((c) => Number(c.close) || 0);
  const idx = n - 1;
  const close = closes[idx];

  const ma5Arr = ind?.ma5 || calcSMA(closes, 5);
  const ma10Arr = ind?.ma10 || calcSMA(closes, 10);
  const ma20Arr = ind?.ma20 || calcSMA(closes, 20);
  const ma60Arr = ind?.ma60 || calcSMA(closes, 60);
  const ma120Arr = ind?.ma120 || calcSMA(closes, 120);
  const ma240Arr = ind?.ma240 || calcSMA(closes, 240);

  const ma5 = ma5Arr[idx];
  const ma10 = ma10Arr[idx];
  const ma20 = ma20Arr[idx];
  const ma60 = ma60Arr[idx];
  const ma120 = ma120Arr[idx];
  const ma240 = ma240Arr[idx];

  const ret5 = calcReturnPct(list, 5);
  const ret20 = calcReturnPct(list, 20);
  const ret60 = calcReturnPct(list, 60);
  const ret120 = calcReturnPct(list, 120);
  const ret240 = calcReturnPct(list, 240);

  const slope5 = calcSeriesSlopePct(ma5Arr, idx, 3);
  const slope20 = calcSeriesSlopePct(ma20Arr, idx, 5);
  const slope60 = calcSeriesSlopePct(ma60Arr, idx, 10);
  const slope120 = calcSeriesSlopePct(ma120Arr, idx, 20);
  const slope240 = calcSeriesSlopePct(ma240Arr, idx, 20);

  // 週 K 與月 K 聚合趨勢
  const weekly = rollupCandles(list, 'W');
  const monthly = rollupCandles(list, 'M');
  const wCloses = weekly.map((b) => b.close);
  const wMa10 = calcSMA(wCloses, 10);
  const wMa20 = calcSMA(wCloses, 20);
  const wMacd = calcMACD(wCloses);
  const wIdx = wCloses.length - 1;
  const wClose = wCloses[wIdx] || close;
  const wMa20Val = wMa20[wIdx] ?? null;
  const wHist = wMacd.hist[wIdx] ?? null;

  const mCloses = monthly.map((b) => b.close);
  const mMa12 = calcSMA(mCloses, 12);
  const mIdx = mCloses.length - 1;
  const mMa12Val = mMa12[mIdx] ?? null;

  // 52W 位階
  const win52 = list.slice(-250);
  let low52 = Infinity;
  let high52 = -Infinity;
  for (const b of win52) {
    const lo = Number(b.low) || Number(b.close) || 0;
    const hi = Number(b.high) || Number(b.close) || 0;
    if (lo < low52) low52 = lo;
    if (hi > high52) high52 = hi;
  }
  const pos52Pct = high52 > low52 ? Math.round(((close - low52) / (high52 - low52)) * 1000) / 10 : 50;

  // 法人累計（5 日 / 20 日）
  const instList = Array.isArray(instRows) ? instRows : [];
  const sumInst = (rows) =>
    rows.reduce((acc, r) => acc + (Number(r?.total ?? (Number(r?.foreign || 0) + Number(r?.trust || 0) + Number(r?.dealer || 0))) || 0), 0);
  const inst5 = instList.length > 0 ? sumInst(instList.slice(-5)) : null;
  const inst20 = instList.length >= 10 ? sumInst(instList.slice(-20)) : null;

  // --- 短期（1~4週）評分與敘述 ---
  let shortScore = 0;
  if (ma5 !== null && close >= ma5) shortScore += 0.8; else if (ma5 !== null) shortScore -= 0.8;
  if (ma20 !== null && close >= ma20) shortScore += 1; else if (ma20 !== null) shortScore -= 1;
  if (slope20 !== null && slope20 > 0.3) shortScore += 0.5; else if (slope20 !== null && slope20 < -0.3) shortScore -= 0.5;
  if (ret5 !== null && ret5 > 1.5) shortScore += 0.5; else if (ret5 !== null && ret5 < -1.5) shortScore -= 0.5;
  if (inst5 !== null && inst5 > 0) shortScore += 0.5; else if (inst5 !== null && inst5 < 0) shortScore -= 0.5;

  const shortParts = [];
  if (ret5 !== null) shortParts.push(`5日${fmtPct(ret5)}`);
  if (ret20 !== null) shortParts.push(`20日${fmtPct(ret20)}`);
  if (ma20 !== null) shortParts.push(close >= ma20 ? '站上月線' : '位於月線下');
  if (inst5 !== null) shortParts.push(`法人5日${inst5 >= 0 ? '+' : ''}${Math.round(inst5).toLocaleString('zh-TW')}${instUnit}`);
  const shortLevel =
    ma20 !== null && ma5 !== null
      ? `月線 ${fmtNum(ma20, decimals)} / 5MA ${fmtNum(ma5, decimals)}`
      : ma20 !== null
        ? `月線 ${fmtNum(ma20, decimals)}`
        : `近高 ${fmtNum(high52, decimals)}`;

  // --- 中期（1~3個月）評分與敘述 ---
  let medScore = 0;
  if (ma60 !== null && close >= ma60) medScore += 1; else if (ma60 !== null) medScore -= 1;
  if (ma20 !== null && ma60 !== null) {
    if (ma20 > ma60) medScore += 0.8; else medScore -= 0.8;
  }
  if (slope60 !== null && slope60 > 0.5) medScore += 0.6; else if (slope60 !== null && slope60 < -0.5) medScore -= 0.6;
  if (wMa20Val !== null) {
    if (wClose >= wMa20Val) medScore += 0.7; else medScore -= 0.7;
  }
  if (wHist !== null) {
    if (wHist > 0) medScore += 0.4; else if (wHist < 0) medScore -= 0.4;
  }
  if (inst20 !== null && inst20 > 0) medScore += 0.4; else if (inst20 !== null && inst20 < 0) medScore -= 0.4;

  const medParts = [];
  if (ret60 !== null) medParts.push(`60日${fmtPct(ret60)}`);
  if (ma60 !== null) medParts.push(close >= ma60 ? '守穩季線' : '位於季線下');
  if (wMa20Val !== null) medParts.push(`週20MA${wClose >= wMa20Val ? '之上' : '之下'}`);
  if (slope60 !== null) medParts.push(`季線斜率${fmtPct(slope60)}`);
  if (inst20 !== null) medParts.push(`法人20日${inst20 >= 0 ? '+' : ''}${Math.round(inst20).toLocaleString('zh-TW')}${instUnit}`);
  const medLevel =
    ma60 !== null
      ? `季線 ${fmtNum(ma60, decimals)}${wMa20Val !== null ? ` / 週20MA ${fmtNum(wMa20Val, decimals)}` : ''}`
      : '樣本未滿 60 日（待累積）';

  // --- 長期（6~12個月+）評分與敘述 ---
  let longScore = 0;
  const longSampleLimited = n < 120;
  if (ma120 !== null && close >= ma120) longScore += 0.9; else if (ma120 !== null) longScore -= 0.9;
  if (ma240 !== null && close >= ma240) longScore += 1; else if (ma240 !== null) longScore -= 1;
  if (slope240 !== null && slope240 > 1) longScore += 0.6; else if (slope240 !== null && slope240 < -1) longScore -= 0.6;
  if (mMa12Val !== null) {
    if (close >= mMa12Val) longScore += 0.6; else longScore -= 0.6;
  }
  if (pos52Pct >= 65) longScore += 0.4; else if (pos52Pct <= 30) longScore -= 0.4;

  const longParts = [];
  if (longSampleLimited) longParts.push(`樣本僅${n}日（長均線參考有限）`);
  if (ret120 !== null) longParts.push(`120日${fmtPct(ret120)}`);
  if (ret240 !== null) longParts.push(`240日${fmtPct(ret240)}`);
  if (ma240 !== null) longParts.push(close >= ma240 ? '站上年線' : '位於年線下');
  else if (ma120 !== null) longParts.push(close >= ma120 ? '站上半年線' : '位於半年線下');
  longParts.push(`52W位階${pos52Pct.toFixed(0)}%`);
  const longLevel =
    ma240 !== null
      ? `年線 ${fmtNum(ma240, decimals)} / 52W ${fmtNum(low52, decimals)}~${fmtNum(high52, decimals)}`
      : ma120 !== null
        ? `半年線 ${fmtNum(ma120, decimals)} / 52W位階 ${pos52Pct.toFixed(0)}%`
        : `區間 ${fmtNum(low52, decimals)}~${fmtNum(high52, decimals)}`;

  const horizons = {
    short: {
      bias: scoreToBias(shortScore),
      timeframe: tfMap.short,
      summary: shortParts.join('、') || '短期資料有限，建議持續觀察量價變化',
      keyLevel: shortLevel,
    },
    medium: {
      bias: scoreToBias(medScore),
      timeframe: tfMap.medium,
      summary: medParts.join('、') || '中期樣本累積中，暫以月季線觀察',
      keyLevel: medLevel,
    },
    long: {
      bias: scoreToBias(longScore),
      timeframe: tfMap.long,
      summary: longParts.join('、') || '長期均線樣本有限',
      keyLevel: longLevel,
    },
  };

  const promptSummaryText = [
    `- 短期（${tfMap.short}）：${horizons.short.summary}｜關鍵位：${horizons.short.keyLevel}`,
    `- 中期（${tfMap.medium}）：${horizons.medium.summary}｜關鍵位：${horizons.medium.keyLevel}`,
    `- 長期（${tfMap.long}）：${horizons.long.summary}｜關鍵位：${horizons.long.keyLevel}`,
  ].join('\n');

  return {
    available: true,
    sampleCount: n,
    sampleLimitedLong: longSampleLimited,
    horizons,
    promptSummaryText,
    stats: {
      ret5,
      ret20,
      ret60,
      ret120,
      ret240,
      slope5,
      slope20,
      slope60,
      slope120,
      slope240,
      wMa10: wMa10[wIdx] ?? null,
      wMa20: wMa20Val,
      wHist,
      mMa12: mMa12Val,
      low52,
      high52,
      pos52Pct,
      inst5,
      inst20,
    },
  };
}
