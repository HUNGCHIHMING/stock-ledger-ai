import { todayLocalISO } from '../shared/format.js';

export function parsePosNum(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).replace(/,/g, '').trim();
  if (!s || s === '-' || s === '--') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

export function parseRocDateToIso(raw) {
  const s = String(raw || '').replace(/[^\d]/g, '');
  if (s.length === 7) {
    const y = parseInt(s.slice(0, 3), 10) + 1911;
    return `${y}-${s.slice(3, 5)}-${s.slice(5, 7)}`;
  }
  if (s.length === 8) {
    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  }
  return null;
}

export function isoToCompact(iso) {
  return String(iso || '').replace(/-/g, '');
}

export function isoToRocSlash(iso) {
  const [y, m, d] = String(iso || '').split('-');
  if (!y || !m || !d) return '';
  return `${parseInt(y, 10) - 1911}/${m}/${d}`;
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

export function parseTwseStockDayAll(rows) {
  const map = new Map();
  let detectedDate = null;
  if (!Array.isArray(rows)) return { map, detectedDate };

  for (const r of rows) {
    const code = String(r.Code || '').trim().toUpperCase();
    const close = parsePosNum(r.ClosingPrice);
    if (!code || !close || close <= 0) continue;
    const dIso = parseRocDateToIso(r.Date);
    if (dIso && (!detectedDate || dIso > detectedDate)) detectedDate = dIso;
    const open = parsePosNum(r.OpeningPrice) || close;
    const high = parsePosNum(r.HighestPrice) || close;
    const low = parsePosNum(r.LowestPrice) || close;
    const volume = Math.max(0, Math.round(parsePosNum(r.TradeVolume) || 0));
    const tradeValue = Math.max(0, parsePosNum(r.TradeValue) || close * volume);
    map.set(code, {
      code,
      name: String(r.Name || code).trim(),
      market: 'TWSE',
      bar: { time: dIso || '', open, high, low, close, volume },
      tradeValue,
    });
  }
  return { map, detectedDate };
}

export function parseTpexDailyClose(rows) {
  const map = new Map();
  let detectedDate = null;
  if (!Array.isArray(rows)) return { map, detectedDate };

  for (const r of rows) {
    const code = String(r.SecuritiesCompanyCode || '').trim().toUpperCase();
    const close = parsePosNum(r.Close);
    if (!code || !close || close <= 0) continue;
    const dIso = parseRocDateToIso(r.Date);
    if (dIso && (!detectedDate || dIso > detectedDate)) detectedDate = dIso;
    const open = parsePosNum(r.Open) || close;
    const high = parsePosNum(r.High) || close;
    const low = parsePosNum(r.Low) || close;
    const volume = Math.max(0, Math.round(parsePosNum(r.TradingShares) || 0));
    const tradeValue = Math.max(0, parsePosNum(r.TransactionAmount) || close * volume);
    map.set(code, {
      code,
      name: String(r.CompanyName || code).trim(),
      market: 'TPEx',
      bar: { time: dIso || '', open, high, low, close, volume },
      tradeValue,
    });
  }
  return { map, detectedDate };
}

export function parseTwseT86ByFields(json) {
  const fields = Array.isArray(json?.fields) ? json.fields : [];
  const rows = Array.isArray(json?.data) ? json.data : [];
  if (!fields.length || !rows.length) return {};

  const idxOf = (re) => fields.findIndex((f) => re.test(String(f)));
  const iCode = idxOf(/代號/);
  const iF1Buy = idxOf(/外陸資買進.*不含/);
  const iF1Sell = idxOf(/外陸資賣出.*不含/);
  const iF2Buy = idxOf(/外資自營商買進/);
  const iF2Sell = idxOf(/外資自營商賣出/);
  const iTrustBuy = idxOf(/投信買進/);
  const iTrustSell = idxOf(/投信賣出/);
  const iD1Buy = idxOf(/自營商買進.*自行/);
  const iD1Sell = idxOf(/自營商賣出.*自行/);
  const iD2Buy = idxOf(/自營商買進.*避險/);
  const iD2Sell = idxOf(/自營商賣出.*避險/);
  if (iCode < 0) return {};

  const round1 = (v) => Math.round(v * 10) / 10;
  const out = {};
  for (const r of rows) {
    const code = String(r[iCode] || '').trim().toUpperCase();
    if (!code) continue;
    const fBuy = ((iF1Buy >= 0 ? parsePosNum(r[iF1Buy]) || 0 : 0) + (iF2Buy >= 0 ? parsePosNum(r[iF2Buy]) || 0 : 0)) / 1000;
    const fSell = ((iF1Sell >= 0 ? parsePosNum(r[iF1Sell]) || 0 : 0) + (iF2Sell >= 0 ? parsePosNum(r[iF2Sell]) || 0 : 0)) / 1000;
    const tBuy = (iTrustBuy >= 0 ? parsePosNum(r[iTrustBuy]) || 0 : 0) / 1000;
    const tSell = (iTrustSell >= 0 ? parsePosNum(r[iTrustSell]) || 0 : 0) / 1000;
    const dBuy = ((iD1Buy >= 0 ? parsePosNum(r[iD1Buy]) || 0 : 0) + (iD2Buy >= 0 ? parsePosNum(r[iD2Buy]) || 0 : 0)) / 1000;
    const dSell = ((iD1Sell >= 0 ? parsePosNum(r[iD1Sell]) || 0 : 0) + (iD2Sell >= 0 ? parsePosNum(r[iD2Sell]) || 0 : 0)) / 1000;
    const fb = round1(fBuy);
    const fs = round1(fSell);
    const tb = round1(tBuy);
    const ts = round1(tSell);
    const db = round1(dBuy);
    const ds = round1(dSell);
    out[code] = {
      foreignBuy: fb,
      foreignSell: fs,
      foreign: round1(fb - fs),
      trustBuy: tb,
      trustSell: ts,
      trust: round1(tb - ts),
      dealerBuy: db,
      dealerSell: ds,
      dealer: round1(db - ds),
      totalBuy: round1(fb + tb + db),
      totalSell: round1(fs + ts + ds),
      total: round1(fb - fs + (tb - ts) + (db - ds)),
    };
  }
  return out;
}

export function parseTpexInstByFields(json) {
  const table = Array.isArray(json?.tables) ? json.tables[0] : null;
  const fields = table?.fields || json?.fields || [];
  const rows = table?.data || json?.aaData || json?.data || [];
  if (!Array.isArray(rows) || !rows.length) return {};

  const round1 = (v) => Math.round(v * 10) / 10;
  const out = {};
  const idxOf = (re) => fields.findIndex((f) => re.test(String(f)));
  let iCode = idxOf(/代號/);
  let iF1Buy = idxOf(/外資及陸資.*不含.*買進|外資及陸資-買進|外陸資買進/);
  let iF1Sell = idxOf(/外資及陸資.*不含.*賣出|外資及陸資-賣出|外陸資賣出/);
  let iF2Buy = idxOf(/外資自營商.*買進/);
  let iF2Sell = idxOf(/外資自營商.*賣出/);
  let iTBuy = idxOf(/投信.*買進/);
  let iTSell = idxOf(/投信.*賣出/);
  let iD1Buy = idxOf(/自營商.*自行.*買進|自營商-買進|自營商買進/);
  let iD1Sell = idxOf(/自營商.*自行.*賣出|自營商-賣出|自營商賣出/);
  let iD2Buy = idxOf(/自營商.*避險.*買進/);
  let iD2Sell = idxOf(/自營商.*避險.*賣出/);

  const noHeaderMatch = iF1Buy < 0 && iTBuy < 0 && iD1Buy < 0;
  if (noHeaderMatch && Array.isArray(rows[0]) && rows[0].length >= 19) {
    // 回退 TPEx 24 欄三大法人標準欄位索引（股數：[8]/[9] 為外陸資合計）
    iCode = 0;
    iF1Buy = 2;
    iF1Sell = 3;
    iF2Buy = 5;
    iF2Sell = 6;
    iTBuy = 11;
    iTSell = 12;
    iD1Buy = 14;
    iD1Sell = 15;
    iD2Buy = 17;
    iD2Sell = 18;
  }

  for (const r of rows) {
    const code = String((iCode >= 0 ? r[iCode] : r[0]) || '').trim().toUpperCase();
    if (!code) continue;
    const fBuy = ((iF1Buy >= 0 ? parsePosNum(r[iF1Buy]) || 0 : 0) + (iF2Buy >= 0 ? parsePosNum(r[iF2Buy]) || 0 : 0)) / 1000;
    const fSell = ((iF1Sell >= 0 ? parsePosNum(r[iF1Sell]) || 0 : 0) + (iF2Sell >= 0 ? parsePosNum(r[iF2Sell]) || 0 : 0)) / 1000;
    const tBuy = (iTBuy >= 0 ? parsePosNum(r[iTBuy]) || 0 : 0) / 1000;
    const tSell = (iTSell >= 0 ? parsePosNum(r[iTSell]) || 0 : 0) / 1000;
    const dBuy = ((iD1Buy >= 0 ? parsePosNum(r[iD1Buy]) || 0 : 0) + (iD2Buy >= 0 ? parsePosNum(r[iD2Buy]) || 0 : 0)) / 1000;
    const dSell = ((iD1Sell >= 0 ? parsePosNum(r[iD1Sell]) || 0 : 0) + (iD2Sell >= 0 ? parsePosNum(r[iD2Sell]) || 0 : 0)) / 1000;
    const fb = round1(fBuy);
    const fs = round1(fSell);
    const tb = round1(tBuy);
    const ts = round1(tSell);
    const db = round1(dBuy);
    const ds = round1(dSell);
    out[code] = {
      foreignBuy: fb,
      foreignSell: fs,
      foreign: round1(fb - fs),
      trustBuy: tb,
      trustSell: ts,
      trust: round1(tb - ts),
      dealerBuy: db,
      dealerSell: ds,
      dealer: round1(db - ds),
      totalBuy: round1(fb + tb + db),
      totalSell: round1(fs + ts + ds),
      total: round1(fb - fs + (tb - ts) + (db - ds)),
    };
  }
  return out;
}

async function fetchJsonWithTimeout(url, timeoutMs = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(new Error(`Timeout (${timeoutMs}ms): ${url}`)), timeoutMs);
  try {
    const resp = await globalThis.fetch(url, {
      signal: ctrl.signal,
      headers: {
        Accept: 'application/json,text/plain,*/*',
      },
    });
    const text = await resp.text();
    if (!resp.ok) throw new Error(`HTTP ${resp.status} for ${url}`);
    return JSON.parse(text);
  } finally {
    clearTimeout(t);
  }
}

export async function fetchAllMarketEod(opts = {}) {
  const baseUrl = opts.baseUrl ? String(opts.baseUrl).replace(/\/+$/, '') : '';
  const timeoutMs = Number(opts.timeoutMs) || 15000;
  const twseUrl = baseUrl
    ? `${baseUrl}/twse/STOCK_DAY_ALL`
    : 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL';
  const tpexUrl = baseUrl
    ? `${baseUrl}/tpex/tpex_mainboard_daily_close_quotes`
    : 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes';

  const stocks = new Map();
  let detectedDate = null;

  const [twseRes, tpexRes] = await Promise.allSettled([
    fetchJsonWithTimeout(twseUrl, timeoutMs),
    fetchJsonWithTimeout(tpexUrl, timeoutMs),
  ]);

  if (twseRes.status === 'fulfilled' && Array.isArray(twseRes.value)) {
    const parsedTwse = parseTwseStockDayAll(twseRes.value);
    if (parsedTwse.detectedDate && (!detectedDate || parsedTwse.detectedDate > detectedDate)) {
      detectedDate = parsedTwse.detectedDate;
    }
    for (const [k, v] of parsedTwse.map.entries()) stocks.set(k, v);
  }

  if (tpexRes.status === 'fulfilled' && Array.isArray(tpexRes.value)) {
    const parsedTpex = parseTpexDailyClose(tpexRes.value);
    if (parsedTpex.detectedDate && (!detectedDate || parsedTpex.detectedDate > detectedDate)) {
      detectedDate = parsedTpex.detectedDate;
    }
    for (const [k, v] of parsedTpex.map.entries()) stocks.set(k, v);
  }

  const tradeDate = detectedDate || todayLocalISO();
  for (const s of stocks.values()) {
    if (!s.bar.time) s.bar.time = tradeDate;
  }
  return { stocks, tradeDate };
}

export async function fetchInstitutionalByDate(isoDate, opts = {}) {
  const baseUrl = opts.baseUrl ? String(opts.baseUrl).replace(/\/+$/, '') : '';
  const timeoutMs = Number(opts.timeoutMs) || 12000;
  const compact = isoToCompact(isoDate);
  const rocSlash = isoToRocSlash(isoDate);
  const t86Url = baseUrl
    ? `${baseUrl}/twse/T86?date=${compact}`
    : `https://www.twse.com.tw/rwd/zh/fund/T86?date=${compact}&selectType=ALLBUT0999&response=json`;
  const tpexInstUrl = baseUrl
    ? `${baseUrl}/tpex/inst?d=${encodeURIComponent(rocSlash)}`
    : `https://www.tpex.org.tw/web/stock/3insti/daily_trade/3itrade_hedge_result.php?l=zh-tw&o=json&se=EW&t=D&d=${encodeURIComponent(rocSlash)}`;

  const [rTwse, rTpex] = await Promise.allSettled([
    fetchJsonWithTimeout(t86Url, timeoutMs),
    fetchJsonWithTimeout(tpexInstUrl, timeoutMs),
  ]);
  const merged = {};
  if (rTwse.status === 'fulfilled') Object.assign(merged, parseTwseT86ByFields(rTwse.value));
  if (rTpex.status === 'fulfilled') Object.assign(merged, parseTpexInstByFields(rTpex.value));
  return merged;
}
