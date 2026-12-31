/**
 * 線上互動示範模式：確定性虛構台股投資組合（純原創合成資料，不含任何個人資訊）
 * - 有真實歷史快照時：示範買賣直接採用該交易日之真實收盤價成交，淨值曲線貼合真實台股走勢
 * - 無真實快照時：自動退回內建確定性合成資料，100% 穩定運作
 */
import { calcTradeFees, calcPortfolioSummary, sortTransactionsChronological } from '../portfolio/engine.js';
import {
  DEMO_WATCHLIST,
  DEMO_STOCK_META,
  DEMO_STOCK_CODES,
  createSeededRng,
  createSeededNormal,
  parseIsoUtc,
  formatIsoUtc,
  getDemoReferenceDate,
  computeDemoWeekShift,
  shiftDateWeeks,
  getInjectedRealSnapshot,
} from './constants.js';
import { getDemoStockBundle } from './seed_market.js';

export { DEMO_WATCHLIST, DEMO_STOCK_META, DEMO_STOCK_CODES, getDemoReferenceDate };

function shiftDateDays(isoDate, deltaDays) {
  const dt = parseIsoUtc(isoDate);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return formatIsoUtc(dt);
}

function isWeekendIso(isoDate) {
  const wd = parseIsoUtc(isoDate).getUTCDay();
  return wd === 0 || wd === 6;
}

function buildTradeTx(id, date, code, type, price, shares, extra = {}) {
  const meta = DEMO_STOCK_META[code];
  const discount = extra.discount !== undefined ? extra.discount : 0.28;
  const minFee = shares >= 1000 ? 20 : 1;
  const feeObj = calcTradeFees({
    type,
    price,
    shares,
    category: meta.category,
    discount,
    minFee,
    isDayTrade: false,
    marginLoan: extra.marginLoan || 0,
    interest: extra.interest || 0,
    shortMargin: extra.shortMargin || 0,
    shortCollateral: extra.shortCollateral || 0,
    borrowFee: extra.borrowFee || 0,
  });
  return {
    id,
    date,
    code,
    name: meta.name,
    category: meta.category,
    market: meta.market,
    type,
    price,
    shares,
    discount,
    minFee,
    isDayTrade: false,
    feeBefore: feeObj.feeBefore,
    fee: feeObj.fee,
    tax: feeObj.tax,
    dividend: 0,
    incomeTax: 0,
    wireFee: 0,
    netCashflow: feeObj.netCashflow,
    marginLoan: extra.marginLoan || feeObj.marginLoan || 0,
    shortMargin: 0,
    shortCollateral: 0,
    borrowFee: 0,
    interest: extra.interest || 0,
    note: extra.note || '',
  };
}

function buildDividendTx(id, date, code, grossDividend, incomeTax = 0, wireFee = 10, note = '') {
  const meta = DEMO_STOCK_META[code];
  const netCashflow = Math.round((grossDividend - incomeTax - wireFee) * 100) / 100;
  return {
    id,
    date,
    code,
    name: meta.name,
    category: meta.category,
    market: meta.market,
    type: '配息',
    price: 0,
    shares: 0,
    discount: 0.28,
    minFee: 1,
    isDayTrade: false,
    feeBefore: 0,
    fee: 0,
    tax: 0,
    dividend: grossDividend,
    incomeTax,
    wireFee,
    netCashflow,
    marginLoan: 0,
    shortMargin: 0,
    shortCollateral: 0,
    borrowFee: 0,
    interest: 0,
    note,
  };
}

function buildStockDividendTx(id, date, code, shares, note = '') {
  const meta = DEMO_STOCK_META[code];
  return {
    id,
    date,
    code,
    name: meta.name,
    category: meta.category,
    market: meta.market,
    type: '配股',
    price: 0,
    shares,
    discount: 0.28,
    minFee: 1,
    isDayTrade: false,
    feeBefore: 0,
    fee: 0,
    tax: 0,
    dividend: 0,
    incomeTax: 0,
    wireFee: 0,
    netCashflow: 0,
    marginLoan: 0,
    shortMargin: 0,
    shortCollateral: 0,
    borrowFee: 0,
    interest: 0,
    note,
  };
}

function buildRealBackedPortfolioData(nowDate, snap) {
  const todayRef = getDemoReferenceDate(nowDate);
  const bundles = {};
  for (const code of DEMO_STOCK_CODES) {
    bundles[code] = getDemoStockBundle(code, nowDate, snap);
  }
  const refCandles = bundles['2330'].candles;
  const pickBar = (code, frac) => {
    const cs = bundles[code].candles;
    const idx = Math.max(0, Math.min(cs.length - 1, Math.floor((cs.length - 1) * frac)));
    return cs[idx];
  };
  const closeAt = (code, dateIso) => {
    const cs = bundles[code].candles;
    let best = cs[0]?.close || DEMO_STOCK_META[code].currentPrice;
    for (let i = 0; i < cs.length; i++) {
      if (cs[i].time <= dateIso) best = cs[i].close;
      else break;
    }
    return best;
  };

  const stocks = DEMO_STOCK_CODES.map((code) => {
    const m = DEMO_STOCK_META[code];
    const cs = bundles[code].candles;
    const last = cs[cs.length - 1];
    const prev = cs.length >= 2 ? cs[cs.length - 2] : last;
    const realDivs = snap?.stocks?.[code]?.dividends || [];
    const divHistory = Array.isArray(realDivs) && realDivs.length > 0
      ? realDivs.slice(-6).map((d) => ({
          date: d.date,
          CashEarningsDistribution: Number(d.CashEarningsDistribution) || 0,
          StockEarningsDistribution: Number(d.StockEarningsDistribution) || 0,
          CashExDividendTradingDate: d.CashExDividendTradingDate || d.date,
          CashDividendPaymentDate: d.CashDividendPaymentDate || '',
        }))
      : [];
    return {
      code: m.code,
      name: m.name,
      market: m.market,
      category: m.category,
      currentPrice: last.close,
      prevClose: prev.close,
      prevCloseDate: last.time,
      dividendInfo: {
        frequency: m.isEtf ? '季配/半年配' : '季配/年配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: divHistory,
        updatedAt: todayRef,
      },
      financialReports: { quarterly: [], annual: [], aiAnalysis: { summary: '', model: '', updatedAt: '' }, updatedAt: todayRef },
      analysis: { thesis: '', outlook: '', catalysts: '', risks: '', updatedAt: todayRef },
    };
  });

  // 以真實交易日索引選取示範交易，買賣價 = 當日真實收盤價
  const b0050_1 = pickBar('0050', 0.05);
  const b0050_2 = pickBar('0050', 0.35);
  const b0050_3 = pickBar('0050', 0.65);

  const b2330_1 = pickBar('2330', 0.08);
  const b2330_2 = pickBar('2330', 0.30);
  const b2330_3 = pickBar('2330', 0.58);
  const b2330_s = pickBar('2330', 0.80);

  const b2317_1 = pickBar('2317', 0.12);
  const b2317_s = pickBar('2317', 0.52);
  const b2317_2 = pickBar('2317', 0.72);

  const b2454_1 = pickBar('2454', 0.16);
  const b2454_2 = pickBar('2454', 0.44);
  const b2454_s = pickBar('2454', 0.76);

  const b00878_1 = pickBar('00878', 0.10);

  const marginPrincipal = Math.round(b2317_1.close * 2000 * 0.6);
  const marginRepay = Math.round(marginPrincipal * 0.5);

  const txList = [
    buildTradeTx('demo-tx-01', b0050_1.time, '0050', '買進', b0050_1.close, 2000, { note: '核心大盤部位建立（真實收盤價）' }),
    buildTradeTx('demo-tx-02', b0050_2.time, '0050', '買進', b0050_2.close, 1000, { note: '拉回分批加碼' }),
    buildTradeTx('demo-tx-03', b0050_3.time, '0050', '買進', b0050_3.close, 500, { note: '盤中零股加碼' }),

    buildTradeTx('demo-tx-06', b2330_1.time, '2330', '買進', b2330_1.close, 300, { note: '盤中零股分批布局' }),
    buildTradeTx('demo-tx-07', b2330_2.time, '2330', '買進', b2330_2.close, 200, { note: '拉回補倉' }),
    buildTradeTx('demo-tx-08', b2330_3.time, '2330', '買進', b2330_3.close, 100, { note: '突破前高續抱' }),
    buildTradeTx('demo-tx-12', b2330_s.time, '2330', '賣出', b2330_s.close, 100, { note: '逢高調節 lock 獲利' }),

    buildTradeTx('demo-tx-13', b2317_1.time, '2317', '融資買進', b2317_1.close, 2000, { marginLoan: marginPrincipal, note: '波段融資操作示範' }),
    buildTradeTx('demo-tx-15', b2317_s.time, '2317', '融資賣出', b2317_s.close, 1000, { marginLoan: marginRepay, interest: 3180, note: '停利一半降槓桿' }),
    buildTradeTx('demo-tx-16', b2317_2.time, '2317', '買進', b2317_2.close, 1000, { note: '現股低接 AI 伺服器族群' }),

    buildTradeTx('demo-tx-17', b2454_1.time, '2454', '買進', b2454_1.close, 150, { note: '旗艦晶片循環佈局' }),
    buildTradeTx('demo-tx-18', b2454_2.time, '2454', '買進', b2454_2.close, 50, { note: '零股加碼' }),
    buildTradeTx('demo-tx-20', b2454_s.time, '2454', '賣出', b2454_s.close, 50, { note: '接近前高獲利了結' }),

    buildTradeTx('demo-tx-21', b00878_1.time, '00878', '買進', b00878_1.close, 5000, { note: '高股息現金流部位' }),
  ];

  // 從真實除權息紀錄補入代表性配息（保留最後 1 筆 2330 配息未記帳供體驗推算）
  const divs2330 = (snap?.stocks?.['2330']?.dividends || []).filter((d) => d.date >= b2330_1.time && Number(d.CashEarningsDistribution) > 0);
  divs2330.slice(0, Math.max(0, divs2330.length - 1)).forEach((d, idx) => {
    const gross = Math.round(Number(d.CashEarningsDistribution) * 300);
    if (gross > 0) txList.push(buildDividendTx(`demo-div-2330-${idx}`, d.date, '2330', gross, 0, 10, '真實除息紀錄（示範）'));
  });
  const divs00878 = (snap?.stocks?.['00878']?.dividends || []).filter((d) => d.date >= b00878_1.time && Number(d.CashEarningsDistribution) > 0);
  divs00878.slice(0, 3).forEach((d, idx) => {
    const gross = Math.round(Number(d.CashEarningsDistribution) * 5000);
    if (gross > 0) txList.push(buildDividendTx(`demo-div-00878-${idx}`, d.date, '00878', gross, 0, 10, '季配息入帳（示範）'));
  });
  txList.push(buildStockDividendTx('demo-tx-stkdiv', pickBar('00878', 0.78).time, '00878', 50, '示範股票股利（配股除權）'));

  const sortedTxs = sortTransactionsChronological(txList);

  const dayTrades = [
    { id: 'demo-dt-01', date: pickBar('2330', 0.42).time, code: '2330', name: '台積電', netPnl: 4850, linkedToLedger: false, note: '早盤突破開高價當沖' },
    { id: 'demo-dt-02', date: pickBar('2317', 0.56).time, code: '2317', name: '鴻海', netPnl: -2340, linkedToLedger: false, note: '假突破停損紀律出場' },
    { id: 'demo-dt-03', date: pickBar('2454', 0.68).time, code: '2454', name: '聯發科', netPnl: 6120, linkedToLedger: false, note: '急拉回測均線順勢作多' },
    { id: 'demo-dt-04', date: pickBar('2317', 0.84).time, code: '2317', name: '鴻海', netPnl: 3180, linkedToLedger: false, note: '尾盤爆量拉抬獲利了結' },
    { id: 'demo-dt-05', date: pickBar('2330', 0.92).time, code: '2330', name: '台積電', netPnl: -1450, linkedToLedger: false, note: '權值震盪小損出場' },
  ];

  const loanStart = refCandles[0]?.time || todayRef;
  const loanConfig = {
    bankDisbursement: 300000,
    loans: [
      {
        id: 'demo-loan-01',
        date: loanStart,
        name: '示範銀行低利信貸',
        principal: 300000,
        netCashIn: 297000,
        settledLoanId: null,
        note: '示範用多筆借貸管理紀錄（年利率約 2.2%）',
      },
    ],
  };

  const capitalFlows = [
    { id: 'demo-cf-01', date: loanStart, type: '自有資金入金', amount: 800000, note: '初始投資本金' },
    { id: 'demo-cf-02', date: pickBar('2330', 0.25).time, type: '自有資金入金', amount: 250000, note: '季度獎金加碼' },
    { id: 'demo-cf-03', date: pickBar('2330', 0.55).time, type: '自有資金入金', amount: 200000, note: '年度再投入資金' },
  ];

  const monthlyPayments = [];
  for (let i = 1; i <= 24; i++) {
    const dt = parseIsoUtc(loanStart);
    dt.setUTCMonth(dt.getUTCMonth() + i);
    if (dt.getUTCDay() === 6) dt.setUTCDate(dt.getUTCDate() - 1);
    else if (dt.getUTCDay() === 0) dt.setUTCDate(dt.getUTCDate() - 2);
    const iso = formatIsoUtc(dt);
    if (iso > todayRef) break;
    const interest = Math.max(250, Math.round(560 - i * 14));
    const principal = 4450 - (interest - 250);
    monthlyPayments.push({
      id: `demo-mp-${String(i).padStart(2, '0')}`,
      month: iso.slice(0, 7),
      date: iso,
      principal,
      interest,
      total: principal + interest,
      note: '自動扣款（示範）',
    });
  }

  const etfHoldings = {
    '0050': [
      { code: '2330', name: '台積電', weightPct: 55.4 },
      { code: '2454', name: '聯發科', weightPct: 5.1 },
      { code: '2317', name: '鴻海', weightPct: 4.8 },
      { code: '2308', name: '台達電', weightPct: 2.3 },
      { code: '2881', name: '富邦金', weightPct: 2.1 },
    ],
    '00878': [
      { code: '2357', name: '華碩', weightPct: 4.6 },
      { code: '2882', name: '國泰金', weightPct: 4.3 },
      { code: '2454', name: '聯發科', weightPct: 4.1 },
      { code: '2303', name: '聯電', weightPct: 3.9 },
      { code: '2891', name: '中信金', weightPct: 3.8 },
    ],
  };

  const baseData = {
    schemaVersion: '2.0.0',
    generatedAt: `${todayRef}T08:00:00.000Z`,
    sourceFile: `真實歷史行情（至 ${snap.snapshotDate}）＋ 虛擬示範帳務`,
    loanConfig,
    capitalFlows,
    stocks,
    transactions: sortedTxs,
    dayTrades,
    monthlyPayments,
    etfHoldings,
    navSnapshots: [],
    annualStats: [],
  };

  // 每週（約每 5 根交易日）依真實收盤價計算歷史淨值快照，完美貼合真實市場波動
  const startDate = b0050_1.time;
  const sampleDates = [];
  for (let i = 0; i < refCandles.length; i++) {
    const d = refCandles[i].time;
    if (d < startDate) continue;
    if (i === refCandles.length - 1 || sampleDates.length === 0 || i % 5 === 0) {
      sampleDates.push(d);
    }
  }
  const latestBarDate = refCandles[refCandles.length - 1]?.time || todayRef;
  if (sampleDates[sampleDates.length - 1] !== latestBarDate) sampleDates.push(latestBarDate);

  const navSnapshots = [];
  let prevNav = 0;
  for (let i = 0; i < sampleDates.length; i++) {
    const d = sampleDates[i];
    const tmpData = {
      ...baseData,
      stocks: stocks.map((st) => ({ ...st, currentPrice: closeAt(st.code, d) })),
      transactions: sortedTxs.filter((tx) => tx.date <= d),
      dayTrades: dayTrades.filter((dt) => dt.date <= d),
      monthlyPayments: monthlyPayments.filter((mp) => mp.date <= d),
      capitalFlows: capitalFlows.filter((cf) => cf.date <= d),
      navSnapshots: [],
    };
    const s = calcPortfolioSummary(tmpData, 'avg', d);
    const totalNav = Math.round(s.totalNav);
    const weeklyDelta = i === 0 ? 0 : Math.round((totalNav - prevNav) * 100) / 100;
    prevNav = totalNav;
    navSnapshots.push({
      date: d,
      totalNav,
      loanBalance: Math.round(s.latestLoanBalance),
      netProfit: Math.round(s.netProfitAfterLoan),
      weeklyDelta,
      source: d <= snap.snapshotDate ? 'demo_real_hist' : 'demo_tail',
    });
  }

  baseData.navSnapshots = navSnapshots;
  return baseData;
}

export function buildDemoPortfolioData(nowDate = new Date(), realSnapshotOverride = undefined) {
  const snap = getInjectedRealSnapshot(realSnapshotOverride);
  if (snap && snap.stocks && snap.stocks['2330']?.candles?.length >= 20) {
    return buildRealBackedPortfolioData(nowDate, snap);
  }

  // Fallback：無真實快照時的純確定性模擬投資組合
  const deltaWeeks = computeDemoWeekShift(nowDate);
  const sh = (iso) => shiftDateWeeks(iso, deltaWeeks);
  const todayRef = getDemoReferenceDate(nowDate);

  const stocks = DEMO_STOCK_CODES.map((code) => {
    const m = DEMO_STOCK_META[code];
    let dividendInfo;
    if (code === '2330') {
      dividendInfo = {
        frequency: '季配',
        nextDividend: { exDate: sh('2026-12-10'), payDate: sh('2027-01-08'), cashDividend: 4.5, stockDividend: 0, status: '已公告', note: '示範資料' },
        history: [
          { date: sh('2025-03-18'), CashEarningsDistribution: 4.0, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-03-18'), CashDividendPaymentDate: sh('2025-04-10') },
          { date: sh('2025-09-16'), CashEarningsDistribution: 4.5, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-09-16'), CashDividendPaymentDate: sh('2025-10-09') },
          { date: sh('2026-03-17'), CashEarningsDistribution: 4.5, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-03-17'), CashDividendPaymentDate: sh('2026-04-09') },
          { date: sh('2026-09-15'), CashEarningsDistribution: 4.5, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-09-15'), CashDividendPaymentDate: sh('2026-10-08') },
        ],
        updatedAt: todayRef,
      };
    } else if (code === '0050') {
      dividendInfo = {
        frequency: '半年配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: [
          { date: sh('2025-07-18'), CashEarningsDistribution: 1.0, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-07-18'), CashDividendPaymentDate: sh('2025-08-15') },
          { date: sh('2026-01-16'), CashEarningsDistribution: 2.7, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-01-16'), CashDividendPaymentDate: sh('2026-02-13') },
        ],
        updatedAt: todayRef,
      };
    } else if (code === '00878') {
      dividendInfo = {
        frequency: '季配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: [
          { date: sh('2025-05-19'), CashEarningsDistribution: 0.47, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-05-19'), CashDividendPaymentDate: sh('2025-06-13') },
          { date: sh('2025-11-18'), CashEarningsDistribution: 0.5, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-11-18'), CashDividendPaymentDate: sh('2025-12-12') },
          { date: sh('2026-05-18'), CashEarningsDistribution: 0.5, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-05-18'), CashDividendPaymentDate: sh('2026-06-12') },
        ],
        updatedAt: todayRef,
      };
    } else if (code === '2317') {
      dividendInfo = {
        frequency: '年配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: [
          { date: sh('2025-07-02'), CashEarningsDistribution: 5.4, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-07-02'), CashDividendPaymentDate: sh('2025-07-31') },
          { date: sh('2026-07-01'), CashEarningsDistribution: 5.8, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-07-01'), CashDividendPaymentDate: sh('2026-07-30') },
        ],
        updatedAt: todayRef,
      };
    } else {
      dividendInfo = {
        frequency: '半年配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: [
          { date: sh('2025-07-03'), CashEarningsDistribution: 29.0, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2025-07-03'), CashDividendPaymentDate: sh('2025-07-31') },
          { date: sh('2026-01-05'), CashEarningsDistribution: 25.0, StockEarningsDistribution: 0, CashExDividendTradingDate: sh('2026-01-05'), CashDividendPaymentDate: sh('2026-01-30') },
        ],
        updatedAt: todayRef,
      };
    }
    return {
      code: m.code,
      name: m.name,
      market: m.market,
      category: m.category,
      currentPrice: m.currentPrice,
      prevClose: m.prevClose,
      prevCloseDate: todayRef,
      dividendInfo,
      financialReports: { quarterly: [], annual: [], aiAnalysis: { summary: '', model: '', updatedAt: '' }, updatedAt: todayRef },
      analysis: { thesis: '', outlook: '', catalysts: '', risks: '', updatedAt: todayRef },
    };
  });

  const transactions = [
    buildTradeTx('demo-tx-01', sh('2025-01-10'), '0050', '買進', 152.5, 2000, { note: '核心大盤部位建立' }),
    buildTradeTx('demo-tx-02', sh('2025-06-12'), '0050', '買進', 169.0, 1000, { note: '回測季線分批加碼' }),
    buildTradeTx('demo-tx-03', sh('2026-02-05'), '0050', '買進', 182.5, 500, { note: '盤中零股加碼' }),
    buildDividendTx('demo-tx-04', sh('2025-08-15'), '0050', 3000, 0, 10, '2025 下半年配息'),
    buildDividendTx('demo-tx-05', sh('2026-02-13'), '0050', 8100, 0, 10, '2026 上半年配息'),
    buildTradeTx('demo-tx-06', sh('2025-01-22'), '2330', '買進', 835, 300, { note: '盤中零股分批layout' }),
    buildTradeTx('demo-tx-07', sh('2025-05-08'), '2330', '買進', 910, 200, { note: '法說後拉回補倉' }),
    buildTradeTx('demo-tx-08', sh('2025-11-14'), '2330', '買進', 995, 100, { note: '突破前高續抱' }),
    buildDividendTx('demo-tx-09', sh('2025-04-10'), '2330', 1200, 0, 10, 'Q4 季配息'),
    buildDividendTx('demo-tx-10', sh('2025-10-09'), '2330', 2250, 0, 10, 'Q2 季配息'),
    buildDividendTx('demo-tx-11', sh('2026-04-09'), '2330', 2700, 0, 10, 'Q4 季配息'),
    buildTradeTx('demo-tx-12', sh('2026-05-20'), '2330', '賣出', 1055, 100, { note: '逢高調節 100 股鎖定利潤' }),
    buildTradeTx('demo-tx-13', sh('2025-02-18'), '2317', '融資買進', 162.0, 2000, { marginLoan: 194000, note: '波段融資操作示範' }),
    buildDividendTx('demo-tx-14a', sh('2025-07-31'), '2317', 10800, 0, 10, '2025 年度現金股利'),
    buildDividendTx('demo-tx-14b', sh('2026-07-30'), '2317', 11600, 0, 10, '2026 年度現金股利'),
    buildTradeTx('demo-tx-15', sh('2025-09-25'), '2317', '融資賣出', 198.5, 1000, { marginLoan: 97000, interest: 3180, note: '停利一半降槓桿' }),
    buildTradeTx('demo-tx-16', sh('2026-07-30'), '2317', '買進', 196.0, 1000, { note: '現股低接 AI 伺服器族群' }),
    buildTradeTx('demo-tx-17', sh('2025-03-11'), '2454', '買進', 1120, 150, { note: '旗艦晶片循環佈局' }),
    buildTradeTx('demo-tx-18', sh('2025-07-31'), '2454', '買進', 1245, 50, { note: '零股加碼' }),
    buildDividendTx('demo-tx-19', sh('2026-01-30'), '2454', 5000, 0, 10, '半年配息入帳'),
    buildTradeTx('demo-tx-20', sh('2026-04-16'), '2454', '賣出', 1420, 50, { note: '接近前高壓力獲利了結' }),
    buildTradeTx('demo-tx-21', sh('2025-02-05'), '00878', '買進', 21.6, 5000, { note: '高股息現金流部位' }),
    buildDividendTx('demo-tx-22', sh('2025-06-13'), '00878', 2350, 0, 10, '季配息入帳'),
    buildDividendTx('demo-tx-23', sh('2025-12-12'), '00878', 2500, 0, 10, '季配息入帳'),
    buildDividendTx('demo-tx-24', sh('2026-06-12'), '00878', 2500, 0, 10, '季配息入帳'),
    buildStockDividendTx('demo-tx-25', sh('2026-08-18'), '00878', 50, '示範股票股利（配股除權）'),
  ];
  const sortedTxs = sortTransactionsChronological(transactions);

  const dayTrades = [
    { id: 'demo-dt-01', date: sh('2026-03-04'), code: '2330', name: '台積電', netPnl: 4850, linkedToLedger: false, note: '早盤突破開高價當沖' },
    { id: 'demo-dt-02', date: sh('2026-04-22'), code: '2317', name: '鴻海', netPnl: -2340, linkedToLedger: false, note: '假突破停損紀律出場' },
    { id: 'demo-dt-03', date: sh('2026-06-18'), code: '2454', name: '聯發科', netPnl: 6120, linkedToLedger: false, note: '急拉回測均線順勢作多' },
    { id: 'demo-dt-04', date: sh('2026-08-27'), code: '2317', name: '鴻海', netPnl: 3180, linkedToLedger: false, note: '尾盤爆量拉抬獲利了結' },
    { id: 'demo-dt-05', date: sh('2026-10-15'), code: '2330', name: '台積電', netPnl: -1450, linkedToLedger: false, note: '權值震盪小損出場' },
  ];

  const loanConfig = {
    bankDisbursement: 300000,
    loans: [{ id: 'demo-loan-01', date: sh('2025-01-08'), name: '示範銀行低利信貸', principal: 300000, netCashIn: 297000, settledLoanId: null, note: '示範用多筆借貸管理紀錄（年利率約 2.2%）' }],
  };
  const capitalFlows = [
    { id: 'demo-cf-01', date: sh('2025-01-06'), type: '自有資金入金', amount: 800000, note: '初始投資本金' },
    { id: 'demo-cf-02', date: sh('2025-05-05'), type: '自有資金入金', amount: 250000, note: '季度獎金加碼' },
    { id: 'demo-cf-03', date: sh('2026-01-12'), type: '自有資金入金', amount: 200000, note: '年度再投入資金' },
  ];
  const monthlyPayments = [];
  for (let i = 0; i < 20; i++) {
    const dt = parseIsoUtc(sh('2025-02-15'));
    dt.setUTCMonth(dt.getUTCMonth() + i);
    if (dt.getUTCDay() === 6) dt.setUTCDate(dt.getUTCDate() - 1);
    else if (dt.getUTCDay() === 0) dt.setUTCDate(dt.getUTCDate() - 2);
    const iso = formatIsoUtc(dt);
    if (iso > todayRef) break;
    const interest = Math.max(250, Math.round(560 - i * 14));
    const principal = 4450 - (interest - 250);
    monthlyPayments.push({ id: `demo-mp-${String(i + 1).padStart(2, '0')}`, month: iso.slice(0, 7), date: iso, principal, interest, total: principal + interest, note: '自動扣款（示範）' });
  }
  const etfHoldings = {
    '0050': [
      { code: '2330', name: '台積電', weightPct: 55.4 },
      { code: '2454', name: '聯發科', weightPct: 5.1 },
      { code: '2317', name: '鴻海', weightPct: 4.8 },
      { code: '2308', name: '台達電', weightPct: 2.3 },
      { code: '2881', name: '富邦金', weightPct: 2.1 },
    ],
    '00878': [
      { code: '2357', name: '華碩', weightPct: 4.6 },
      { code: '2882', name: '國泰金', weightPct: 4.3 },
      { code: '2454', name: '聯發科', weightPct: 4.1 },
      { code: '2303', name: '聯電', weightPct: 3.9 },
      { code: '2891', name: '中信金', weightPct: 3.8 },
    ],
  };

  const baseData = {
    schemaVersion: '2.0.0',
    generatedAt: `${todayRef}T08:00:00.000Z`,
    sourceFile: '線上互動示範資料（純虛擬）',
    loanConfig,
    capitalFlows,
    stocks,
    transactions: sortedTxs,
    dayTrades,
    monthlyPayments,
    etfHoldings,
    navSnapshots: [],
    annualStats: [],
  };

  const summary = calcPortfolioSummary(baseData, 'avg', todayRef);
  const targetEndNav = Math.round(summary.totalNav);
  const startNavDate = sh('2025-01-17');
  const rng = createSeededRng(20260101);
  const randN = createSeededNormal(rng);
  const rawDates = [];
  let cursor = startNavDate;
  while (cursor < todayRef) {
    if (!isWeekendIso(cursor)) rawDates.push(cursor);
    cursor = shiftDateDays(cursor, 7);
  }
  if (rawDates[rawDates.length - 1] !== todayRef) rawDates.push(todayRef);

  const ratioSeries = [0.58];
  for (let i = 1; i < rawDates.length; i++) {
    const prev = ratioSeries[i - 1];
    const progress = i / Math.max(1, rawDates.length - 1);
    const drift = (0.58 + progress * 0.42 - prev) * 0.25 + randN(0.003, 0.018);
    ratioSeries.push(Math.max(0.45, Math.min(1.06, prev + drift)));
  }
  const endScale = ratioSeries[ratioSeries.length - 1] || 1;
  let prevNav = 0;
  baseData.navSnapshots = rawDates.map((d, i) => {
    const isLast = i === rawDates.length - 1;
    const totalNav = isLast ? targetEndNav : Math.round(targetEndNav * (ratioSeries[i] / endScale) * (0.985 + 0.015 * (i / rawDates.length)));
    const paidMonths = monthlyPayments.filter((p) => p.date <= d).reduce((s, p) => s + p.principal, 0);
    const loanBalance = Math.max(0, Math.round(loanConfig.bankDisbursement - paidMonths));
    const totalCapIn = capitalFlows.filter((f) => f.date <= d).reduce((s, f) => s + f.amount, 0);
    const netProfit = isLast ? Math.round(summary.netProfitAfterLoan) : Math.round(totalNav - loanBalance - totalCapIn);
    const weeklyDelta = i === 0 ? 0 : Math.round((totalNav - prevNav) * 100) / 100;
    prevNav = totalNav;
    return { date: d, totalNav, loanBalance, netProfit, weeklyDelta, source: isLast ? 'demo_live' : 'demo_seed' };
  });
  return baseData;
}

export function buildDemoNotes(nowDate = new Date()) {
  const todayRef = getDemoReferenceDate(nowDate);
  const local2317Basis = '基本面 B（穩健獲利）技術目標 1.16x × 55% ＋ 合理 PE 估值 × 45%，依台股檔位取整 → $255';
  const local2330Basis = '基本面 A（強勁成長）技術目標 1.24x × 55% ＋ 合理 PE 估值 × 45%，依台股檔位取整 → $1,210';
  const gemini2330Basis = '先進製程與 CoWoS 產能滿載，以預估年度 EPS × 22x 合理本益比估算';
  return {
    '2330': {
      code: '2330',
      name: '台積電',
      targetPrice: 1250,
      targetPriceHorizon: 'medium',
      targetPriceSource: 'gemini',
      targetPriceModelTag: '[示範模擬] Gemini',
      targetPriceBasis: gemini2330Basis,
      targetPriceUpdatedAt: todayRef,
      stopLossPrice: 960,
      thesis: '先進製程市占領先，CoWoS 與 2nm 產能擴充支撐中長期毛利率維持高檔。',
      outlook: '未來兩季 AI 加速器需求持續強勁，觀察資本支出節奏與匯率變化。',
      catalysts: '法說會上修展望、新世代 AI 晶片量產、海外晶圓廠良率爬坡。',
      risks: '地緣政治變數、終端消費電子復甦偏緩、美元走弱影響毛利。',
      horizons: {
        short: { bias: 'bull', timeframe: '1~3個月', summary: '先進封裝產能持續放量，短線籌碼偏多', keyLevel: '短目標 $1,140' },
        medium: { bias: 'bull', timeframe: '2~4季', summary: 'AI 加速器需求支撐毛利率維持高檔', keyLevel: '中目標 $1,250' },
        long: { bias: 'bull', timeframe: '1~3年+', summary: '2nm 放量與全球晶圓代工護城河明確', keyLevel: '長目標 $1,420' },
      },
      outlookActiveProvider: 'gemini',
      outlookByProvider: {
        gemini: {
          provider: 'gemini',
          modelTag: '[示範模擬] Gemini',
          targetPrice: 1250,
          targetPriceBasis: gemini2330Basis,
          horizons: {
            short: { bias: 'bull', timeframe: '1~3個月', summary: '先進封裝產能持續放量，短線籌碼偏多', keyLevel: '短目標 $1,140' },
            medium: { bias: 'bull', timeframe: '2~4季', summary: 'AI 加速器需求支撐毛利率維持高檔', keyLevel: '中目標 $1,250' },
            long: { bias: 'bull', timeframe: '1~3年+', summary: '2nm 放量與全球晶圓代工護城河明確', keyLevel: '長目標 $1,420' },
          },
          horizonTargets: {
            short: { price: 1140, basis: '短線(1~3個月)動能與前高壓力參考 → $1,140' },
            medium: { price: 1250, basis: gemini2330Basis },
            long: { price: 1420, basis: '長期(1~3年+)反映 2nm 放量與 AI 長期成長 → $1,420' },
          },
          updatedAt: todayRef,
        },
        local: {
          provider: 'local',
          modelTag: '本機診斷引擎（免 Key）',
          targetPrice: 1210,
          targetPriceBasis: local2330Basis,
          horizonTargets: {
            short: { price: 1120, basis: '基本面 A 短線動能推算 → $1,120' },
            medium: { price: 1210, basis: local2330Basis },
            long: { price: 1360, basis: '基本面 A 長期成長區間推算 → $1,360' },
          },
          updatedAt: todayRef,
        },
      },
      updatedAt: todayRef,
    },
    '0050': { code: '0050', name: '元大台灣50', targetPrice: null, stopLossPrice: null, thesis: '作為核心被動配置，長期參與台灣市值前 50 大企業獲利成長。', outlook: '採定期定額紀律扣款，回測半年線或季線再適度單筆加碼。', catalysts: '權值股獲利成長與外資回流。', risks: '單一權值股占比高，需留意科技循環修正幅度。', updatedAt: todayRef },
    '2454': {
      code: '2454',
      name: '聯發科',
      targetPrice: 1580,
      targetPriceSource: 'manual',
      targetPriceModelTag: '手動設定',
      targetPriceBasis: '由使用者於看盤頁「個人目標價」欄位手動輸入並儲存',
      targetPriceUpdatedAt: todayRef,
      stopLossPrice: 1180,
      thesis: '旗艦手機 SoC 份額穩定提升，邊緣 AI 與車用平台貢獻新成長曲線。',
      outlook: '追蹤新一代旗艦晶片毛利率表現與 ASIC 專案進度。',
      catalysts: '旗艦機換機潮、雲端客製化晶片訂單落地。',
      risks: '同業價格競爭、手機終端需求低於預期。',
      updatedAt: todayRef,
    },
    '2317': {
      code: '2317',
      name: '鴻海',
      targetPrice: 255,
      targetPriceHorizon: 'medium',
      targetPriceSource: 'local',
      targetPriceModelTag: '本機診斷引擎（免 Key）',
      targetPriceBasis: local2317Basis,
      targetPriceUpdatedAt: todayRef,
      stopLossPrice: 185,
      thesis: 'AI 伺服器機櫃出貨放量帶動營收結構改善，評價具重估空間。',
      outlook: '留意融資水位變化，波段操作優先分批降槓桿鎖定利潤。',
      catalysts: '伺服器月營收續創新高、電動車代工新客戶公布。',
      risks: '消費性產品季節性淡季、供應鏈組裝良率與毛利率稀釋。',
      horizons: {
        short: { bias: 'neutral', timeframe: '1~3個月', summary: '短線留意融資水位與區間震盪', keyLevel: '短目標 $232' },
        medium: { bias: 'bull', timeframe: '2~4季', summary: 'AI 伺服器機櫃放量改善獲利結構', keyLevel: '中目標 $255' },
        long: { bias: 'bull', timeframe: '1~3年+', summary: 'AI 基礎設施與電動車代工雙引擎', keyLevel: '長目標 $295' },
      },
      outlookActiveProvider: 'local',
      outlookByProvider: {
        local: {
          provider: 'local',
          modelTag: '本機診斷引擎（免 Key）',
          targetPrice: 255,
          targetPriceBasis: local2317Basis,
          horizons: {
            short: { bias: 'neutral', timeframe: '1~3個月', summary: '短線留意融資水位與區間震盪', keyLevel: '短目標 $232' },
            medium: { bias: 'bull', timeframe: '2~4季', summary: 'AI 伺服器機櫃放量改善獲利結構', keyLevel: '中目標 $255' },
            long: { bias: 'bull', timeframe: '1~3年+', summary: 'AI 基礎設施與電動車代工雙引擎', keyLevel: '長目標 $295' },
          },
          horizonTargets: {
            short: { price: 232, basis: '基本面 B 短線動能推算 → $232' },
            medium: { price: 255, basis: local2317Basis },
            long: { price: 295, basis: '基本面 B 長期成長區間推算 → $295' },
          },
          updatedAt: todayRef,
        },
      },
      updatedAt: todayRef,
    },
    '00878': { code: '00878', name: '國泰永續高股息', targetPrice: null, stopLossPrice: null, thesis: '提供穩定季度現金流，降低整體投資組合波動度。', outlook: '續抱領息，配息再投入或搭配低檔加碼核心部位。', catalysts: '成分股填息動能與穩定獲利配發率。', risks: '成分股股息殖利率回落或金融/電子族群同步回檔。', updatedAt: todayRef },
  };
}
