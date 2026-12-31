#!/usr/bin/env node
/**
 * 抓取線上 Demo 用之「真實台股歷史快照」（純建置期執行，不進 git、不進 Release ZIP）
 * - 重用 src/data/finmind.js 與 src/data/yahoo.js 解析器
 * - 支援 --out <path> 與 --allow-fallback（網路/API 失敗時安全退出 0，不寫入壞檔）
 * - 支援環境變數 FINMIND_TOKEN（選填，免 Token 亦可走公開額度）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  parseFinMindPrices,
  parseFinMindIndexPrices,
  parseFinMindFuturesTX,
  parseMarketTotalInst,
  parseFuturesInstTX,
  parseMarketTotalMargin,
  parseUSStockLatest,
  parseInstitutionalRows,
  parseMonthlyRevenues,
  parseQuarterlyFinancials,
  shiftDaysISO,
  shiftYearsISO,
} from '../src/data/finmind.js';
import { parseYahooChartCandles } from '../src/data/yahoo.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const DEMO_TARGETS = [
  { code: '2330', name: '台積電', market: 'TWSE', category: '個股', isEtf: false, yahoo: '2330.TW' },
  { code: '0050', name: '元大台灣50', market: 'TWSE', category: 'ETF', isEtf: true, yahoo: '0050.TW' },
  { code: '2454', name: '聯發科', market: 'TWSE', category: '個股', isEtf: false, yahoo: '2454.TW' },
  { code: '2317', name: '鴻海', market: 'TWSE', category: '個股', isEtf: false, yahoo: '2317.TW' },
  { code: '00878', name: '國泰永續高股息', market: 'TWSE', category: 'ETF', isEtf: true, yahoo: '00878.TW' },
];

const US_SYMBOLS = [
  { symbol: '^DJI', label: '道瓊工業' },
  { symbol: '^GSPC', label: '標普 500' },
  { symbol: '^IXIC', label: '那斯達克' },
  { symbol: '^SOX', label: '費城半導體' },
  { symbol: 'TSM', label: '台積電 ADR' },
];

function parseArgs(argv) {
  let outPath = path.join(rootDir, 'src', 'demo', 'real_snapshot.local.json');
  let allowFallback = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) {
      outPath = path.resolve(argv[i + 1]);
      i++;
    } else if (argv[i] === '--allow-fallback') {
      allowFallback = true;
    }
  }
  return { outPath, allowFallback };
}

function todayLocalISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function redactToken(text, token) {
  let out = String(text ?? '');
  if (token) {
    out = out.split(token).join('[REDACTED]');
  }
  return out.replace(/([?&]token=)[^&\s"'<>]+/gi, '$1[REDACTED]');
}

async function fetchJsonWithTimeout(url, timeoutMs = 15000, extraHeaders = {}, secretToRedact = '') {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'stock-ledger-ai-demo-builder/1.0',
        Accept: 'application/json',
        ...extraHeaders,
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } catch (err) {
    const safeMsg = redactToken(err && err.message ? err.message : String(err), secretToRedact);
    throw new Error(safeMsg);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFinMind(dataset, dataId, startDate, token = '') {
  const params = new URLSearchParams({ dataset });
  if (dataId) params.set('data_id', dataId);
  if (startDate) params.set('start_date', startDate);
  const url = `https://api.finmindtrade.com/api/v4/data?${params.toString()}`;
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  const json = await fetchJsonWithTimeout(url, 18000, headers, token);
  if (!json || (json.status !== 200 && json.msg !== 'success')) {
    throw new Error(redactToken(json?.msg || `FinMind ${dataset} status=${json?.status}`, token));
  }
  return Array.isArray(json.data) ? json.data : [];
}

async function fetchYahooCandles(symbol, range = '2y') {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=${encodeURIComponent(range)}`;
  const json = await fetchJsonWithTimeout(url, 15000);
  const parsed = parseYahooChartCandles(json);
  return Array.isArray(parsed?.candles) ? parsed.candles : [];
}

async function fetchYahooUsLatest(symbol, label) {
  const candles = await fetchYahooCandles(symbol, '1mo');
  if (candles.length === 0) return null;
  const last = candles[candles.length - 1];
  const prev = candles.length >= 2 ? candles[candles.length - 2] : last;
  const close = Math.round(Number(last.close) * 100) / 100;
  const prevClose = Math.round(Number(prev.close) * 100) / 100;
  const change = Math.round((close - prevClose) * 100) / 100;
  const changePct = prevClose > 0 ? Math.round(((close - prevClose) / prevClose) * 10000) / 100 : 0;
  return { symbol, label, date: last.time, close, prevClose, change, changePct };
}

function slimCandles(list, maxLen = 520) {
  const sliced = list.length > maxLen ? list.slice(-maxLen) : list;
  return sliced.map((b) => {
    const out = {
      time: b.time,
      open: Math.round(Number(b.open) * 100) / 100,
      high: Math.round(Number(b.high) * 100) / 100,
      low: Math.round(Number(b.low) * 100) / 100,
      close: Math.round(Number(b.close) * 100) / 100,
      volume: Math.round((Number(b.volume) || 0) * 10) / 10,
    };
    if (b.contractDate) out.contractDate = b.contractDate;
    if (Number.isFinite(b.openInterest) && b.openInterest > 0) out.openInterest = Math.round(b.openInterest);
    return out;
  });
}

async function fetchStockSnapshot(meta, startDates, token) {
  let candles = [];
  let priceSource = 'FinMind';
  try {
    const rows = await fetchFinMind('TaiwanStockPrice', meta.code, startDates.price, token);
    candles = parseFinMindPrices(rows);
  } catch (err) {
    console.warn(`[demo:fetch] ${meta.code} FinMind price failed (${err.message}), trying Yahoo...`);
  }
  if (candles.length < 100) {
    try {
      const yCandles = await fetchYahooCandles(meta.yahoo, '2y');
      if (yCandles.length > candles.length) {
        candles = yCandles;
        priceSource = 'Yahoo Finance';
      }
    } catch (err) {
      console.warn(`[demo:fetch] ${meta.code} Yahoo price failed (${err.message})`);
    }
  }

  const [instRes, revRes, finRes, divRes] = await Promise.allSettled([
    fetchFinMind('TaiwanStockInstitutionalInvestorsBuySell', meta.code, startDates.inst, token),
    meta.isEtf ? Promise.resolve([]) : fetchFinMind('TaiwanStockMonthRevenue', meta.code, startDates.rev, token),
    meta.isEtf ? Promise.resolve([]) : fetchFinMind('TaiwanStockFinancialStatements', meta.code, startDates.fin, token),
    fetchFinMind('TaiwanStockDividend', meta.code, startDates.div, token),
  ]);

  const institutional = instRes.status === 'fulfilled' ? parseInstitutionalRows(instRes.value).slice(-120) : [];
  const revenues = !meta.isEtf && revRes.status === 'fulfilled' ? parseMonthlyRevenues(revRes.value).slice(-24) : [];
  const quarterlyFinancials = !meta.isEtf && finRes.status === 'fulfilled' ? parseQuarterlyFinancials(finRes.value).slice(0, 8) : [];
  const dividends = divRes.status === 'fulfilled'
    ? divRes.value
        .map((r) => ({
          date: r.CashExDividendTradingDate || r.StockExDividendTradingDate || r.date || '',
          CashEarningsDistribution: Number(r.CashEarningsDistribution) || 0,
          StockEarningsDistribution: Number(r.StockEarningsDistribution) || 0,
          CashExDividendTradingDate: r.CashExDividendTradingDate || '',
          StockExDividendTradingDate: r.StockExDividendTradingDate || '',
          CashDividendPaymentDate: r.CashDividendPaymentDate || '',
        }))
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date) && (d.CashEarningsDistribution > 0 || d.StockEarningsDistribution > 0))
    : [];

  return {
    code: meta.code,
    name: meta.name,
    market: meta.market,
    category: meta.category,
    isEtf: meta.isEtf,
    priceSource,
    candles: slimCandles(candles, 520),
    institutional,
    revenues,
    quarterlyFinancials,
    dividends,
  };
}

async function fetchMarketSnapshot(startDates, token) {
  let taiex = [];
  let tpex = [];
  let taiexSource = 'FinMind';

  const [taiexRes, tpexRes, txRes, instRes, futOiRes, marginRes] = await Promise.allSettled([
    fetchFinMind('TaiwanStockPrice', 'TAIEX', startDates.price, token),
    fetchFinMind('TaiwanStockPrice', 'TPEx', startDates.price, token),
    fetchFinMind('TaiwanFuturesDaily', 'TX', startDates.tx, token),
    fetchFinMind('TaiwanStockTotalInstitutionalInvestors', '', startDates.inst, token),
    fetchFinMind('TaiwanFuturesInstitutionalInvestors', 'TX', startDates.inst, token),
    fetchFinMind('TaiwanStockTotalMarginPurchaseShortSale', '', startDates.inst, token),
  ]);

  if (taiexRes.status === 'fulfilled') taiex = parseFinMindIndexPrices(taiexRes.value);
  if (tpexRes.status === 'fulfilled') tpex = parseFinMindIndexPrices(tpexRes.value);

  if (taiex.length < 100) {
    try {
      const yTaiex = await fetchYahooCandles('^TWII', '2y');
      if (yTaiex.length > taiex.length) {
        taiex = yTaiex;
        taiexSource = 'Yahoo Finance';
      }
    } catch (err) {
      console.warn(`[demo:fetch] TAIEX Yahoo fallback failed (${err.message})`);
    }
  }
  if (tpex.length < 100) {
    try {
      const yTpex = await fetchYahooCandles('^TWOII', '2y');
      if (yTpex.length > tpex.length) tpex = yTpex;
    } catch (_) {}
  }

  const txRaw = txRes.status === 'fulfilled' ? txRes.value : [];
  const txDay = txRaw.length ? parseFinMindFuturesTX(txRaw, 'position') : [];
  const txNight = txRaw.length ? parseFinMindFuturesTX(txRaw, 'after_market') : [];
  const marketInst = instRes.status === 'fulfilled' ? parseMarketTotalInst(instRes.value).slice(-120) : [];
  const futuresOi = futOiRes.status === 'fulfilled' ? parseFuturesInstTX(futOiRes.value).slice(-120) : [];
  const margin = marginRes.status === 'fulfilled' ? parseMarketTotalMargin(marginRes.value).slice(-120) : [];

  const usMacroResults = await Promise.allSettled(
    US_SYMBOLS.map(async (item) => {
      try {
        const rows = await fetchFinMind('USStockPrice', item.symbol, startDates.us, token);
        const parsed = parseUSStockLatest(rows, item.symbol, item.label);
        if (parsed) return parsed;
      } catch (_) {}
      return fetchYahooUsLatest(item.symbol, item.label);
    })
  );
  const usMacro = usMacroResults
    .filter((r) => r.status === 'fulfilled' && r.value)
    .map((r) => r.value);

  return {
    source: taiexSource,
    taiex: slimCandles(taiex, 520),
    tpex: slimCandles(tpex, 520),
    txDay: slimCandles(txDay, 260),
    txNight: slimCandles(txNight, 260),
    marketInst,
    futuresOi,
    margin,
    usMacro,
  };
}

async function run() {
  const { outPath, allowFallback } = parseArgs(process.argv.slice(2));
  const token = String(process.env.FINMIND_TOKEN || '').trim();
  const today = todayLocalISO();
  const startDates = {
    price: shiftYearsISO(today, -2),
    tx: shiftDaysISO(today, -400),
    inst: shiftDaysISO(today, -200),
    rev: shiftYearsISO(today, -2),
    fin: shiftYearsISO(today, -3),
    div: shiftDaysISO(today, -950),
    us: shiftDaysISO(today, -20),
  };

  console.log(`[demo:fetch] Fetching real TW stock snapshot (today=${today}, hasToken=${Boolean(token)})...`);
  try {
    const stocks = {};
    for (const meta of DEMO_TARGETS) {
      stocks[meta.code] = await fetchStockSnapshot(meta, startDates, token);
      console.log(`[demo:fetch] ${meta.code} ${meta.name}: ${stocks[meta.code].candles.length} candles (${stocks[meta.code].priceSource})`);
    }
    const market = await fetchMarketSnapshot(startDates, token);
    console.log(`[demo:fetch] MARKET: TAIEX=${market.taiex.length}, TPEx=${market.tpex.length}, TX=${market.txDay.length}/${market.txNight.length}, US=${market.usMacro.length}`);

    const validStocks = DEMO_TARGETS.every((m) => stocks[m.code].candles.length >= 100);
    const validMarket = market.taiex.length >= 100;
    if (!validStocks || !validMarket) {
      throw new Error(`Insufficient real data (validStocks=${validStocks}, validMarket=${validMarket})`);
    }

    const latestDates = [
      market.taiex[market.taiex.length - 1]?.time,
      ...DEMO_TARGETS.map((m) => stocks[m.code].candles[stocks[m.code].candles.length - 1]?.time),
    ].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || ''));
    latestDates.sort();
    const snapshotDate = latestDates[latestDates.length - 1] || today;

    const payload = {
      schemaVersion: 1,
      fetchedAt: new Date().toISOString(),
      snapshotDate,
      stocks,
      market,
    };

    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const serialized = JSON.stringify(payload);
    fs.writeFileSync(outPath, serialized, 'utf8');
    console.log(`[demo:fetch] Saved real snapshot -> ${path.relative(rootDir, outPath)} (snapshotDate=${snapshotDate}, ${(serialized.length / 1024).toFixed(1)} KB)`);
  } catch (err) {
    if (allowFallback) {
      console.warn(`[demo:fetch] Real snapshot fetch failed (${err.message}); continuing with synthetic fallback.`);
      process.exit(0);
    }
    console.error(`[demo:fetch] FAILED: ${err.message}`);
    process.exit(1);
  }
}

run();
