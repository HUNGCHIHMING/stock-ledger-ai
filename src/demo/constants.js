/**
 * 線上互動示範模式共用常數、確定性 PRNG 與日期工具（避免 seed_portfolio / seed_market 循環依賴）
 */

export const DEMO_WATCHLIST = ['2330', '0050', '2454', '2317', '00878'];
export const DEMO_ANCHOR_DATE = '2026-11-27'; // 週五

export const DEMO_STOCK_META = {
  '2330': {
    code: '2330',
    name: '台積電',
    market: 'TWSE',
    category: '個股',
    industry: '半導體業',
    isEtf: false,
    currentPrice: 1085,
    prevClose: 1068,
    baseStartPrice: 785,
    annualDrift: 0.16,
    dailyVol: 0.0155,
    baseVolumeLots: 34000,
    revBaseYi: 2650,
    gmPct: 56.2,
    omPct: 45.8,
    nmPct: 40.5,
    epsBase: 11.4,
  },
  '0050': {
    code: '0050',
    name: '元大台灣50',
    market: 'TWSE',
    category: 'ETF',
    industry: 'ETF',
    isEtf: true,
    currentPrice: 196.4,
    prevClose: 194.2,
    baseStartPrice: 146,
    annualDrift: 0.14,
    dailyVol: 0.0115,
    baseVolumeLots: 14500,
  },
  '2454': {
    code: '2454',
    name: '聯發科',
    market: 'TWSE',
    category: '個股',
    industry: '半導體業',
    isEtf: false,
    currentPrice: 1365,
    prevClose: 1380,
    baseStartPrice: 1020,
    annualDrift: 0.13,
    dailyVol: 0.0195,
    baseVolumeLots: 8200,
    revBaseYi: 465,
    gmPct: 48.6,
    omPct: 21.4,
    nmPct: 20.1,
    epsBase: 16.2,
  },
  '2317': {
    code: '2317',
    name: '鴻海',
    market: 'TWSE',
    category: '個股',
    industry: '其他電子業',
    isEtf: false,
    currentPrice: 214.5,
    prevClose: 211.0,
    baseStartPrice: 148,
    annualDrift: 0.17,
    dailyVol: 0.0185,
    baseVolumeLots: 62000,
    revBaseYi: 6120,
    gmPct: 6.45,
    omPct: 3.12,
    nmPct: 2.55,
    epsBase: 3.15,
  },
  '00878': {
    code: '00878',
    name: '國泰永續高股息',
    market: 'TWSE',
    category: 'ETF',
    industry: 'ETF',
    isEtf: true,
    currentPrice: 22.85,
    prevClose: 22.72,
    baseStartPrice: 21.1,
    annualDrift: 0.045,
    dailyVol: 0.0085,
    baseVolumeLots: 78000,
  },
};

export const DEMO_STOCK_CODES = Object.keys(DEMO_STOCK_META);

export function createSeededRng(seed = 20261230) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createSeededNormal(rng) {
  return function nextNormal(mean = 0, std = 1) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rng();
    while (v === 0) v = rng();
    return mean + std * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
}

export function parseIsoUtc(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatIsoUtc(dt) {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getDemoReferenceDate(nowDate = new Date()) {
  const y = nowDate.getFullYear();
  const m = nowDate.getMonth();
  const d = nowDate.getDate();
  const utc = new Date(Date.UTC(y, m, d));
  const wd = utc.getUTCDay();
  if (wd === 6) utc.setUTCDate(utc.getUTCDate() - 1);
  else if (wd === 0) utc.setUTCDate(utc.getUTCDate() - 2);
  return formatIsoUtc(utc);
}

export function computeDemoWeekShift(nowDate = new Date()) {
  const anchor = parseIsoUtc(DEMO_ANCHOR_DATE);
  const target = parseIsoUtc(getDemoReferenceDate(nowDate));
  const diffDays = Math.round((target.getTime() - anchor.getTime()) / 86400000);
  return Math.round(diffDays / 7);
}

export function shiftDateWeeks(isoDate, deltaWeeks) {
  if (!isoDate || typeof isoDate !== 'string') return isoDate;
  const dt = parseIsoUtc(isoDate);
  if (Number.isNaN(dt.getTime())) return isoDate;
  dt.setUTCDate(dt.getUTCDate() + deltaWeeks * 7);
  const wd = dt.getUTCDay();
  if (wd === 6) dt.setUTCDate(dt.getUTCDate() - 1);
  else if (wd === 0) dt.setUTCDate(dt.getUTCDate() - 2);
  return formatIsoUtc(dt);
}

export function roundPriceByTick(val, isIndex = false) {
  if (isIndex) return Math.round(val * 100) / 100;
  if (val >= 1000) return Math.round(val / 5) * 5;
  if (val >= 500) return Math.round(val);
  if (val >= 100) return Math.round(val * 2) / 2;
  if (val >= 50) return Math.round(val * 10) / 10;
  return Math.round(val * 100) / 100;
}

export function hashCodeSeed(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getWeekdaysBetween(afterIso, endIso, maxCount = 500) {
  const out = [];
  const cur = parseIsoUtc(afterIso);
  const end = parseIsoUtc(endIso);
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime())) return out;
  cur.setUTCDate(cur.getUTCDate() + 1);
  while (cur.getTime() <= end.getTime() && out.length < maxCount) {
    const wd = cur.getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(formatIsoUtc(cur));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return out;
}

export function getInjectedRealSnapshot(override = undefined) {
  const snap = override !== undefined ? override : globalThis.__TWSTOCK_DEMO_REAL_SNAPSHOT__;
  if (!snap || typeof snap !== 'object' || !snap.stocks || !snap.market) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(snap.snapshotDate || ''))) return null;
  return snap;
}
