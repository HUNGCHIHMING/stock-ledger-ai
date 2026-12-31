import fs from 'fs';
import vm from 'vm';
import assert from 'assert';
import path from 'path';
import { fileURLToPath } from 'url';

import {
  calcTradeFees,
  isEtfCategory,
  resolveTwSecuritiesTaxRate,
  estimateMarginRepayFifo,
  MARGIN_INTEREST_LOT_POLICY,
  calcStockMetrics,
  calcPortfolioSummary,
  resolveStockAnalysis,
  resolveTargetPriceMeta,
  calcDrawdownSeries,
  calcAnnualStats,
  diagnoseFinancials,
  getEffectiveNavSnapshots,
  calcNavPeriodDeltas,
  generateContinuousMonths,
  calcRealizedTrendSeries,
  filterDayTradesByRange,
  calcDayTradePeriodSeries,
  normalizeLoans,
  calcLoanStateAtDate,
} from '../src/portfolio/engine.js';
import { inferHistoricalDividends } from '../src/portfolio/dividends_infer.js';
import {
  parseEtfHoldingsText,
  computeLookthroughExposure,
  getEffectiveEtfHoldings,
} from '../src/portfolio/etf_lookthrough.js';
import {
  lookupStockByCode,
  lookupStockByName,
  getDictSize,
  parseFinMindStockInfo,
  registerDynamicStocks,
  exportCompactDict,
  importCompactDict,
} from '../src/shared/tw_stocks_dict.js';
import {
  computeHistBackfillPlan,
  reconstructDailyNavSnapshots,
} from '../src/portfolio/nav_backfill.js';
import { createPricesManager } from '../src/portfolio/prices.js';
import {
  normalizeImportDate,
  parseTabularText,
  parseClipboardTabular,
  csvCell,
  buildCsvWithBom,
  readUploadedTabularFile,
  TX_TEMPLATE_HEADERS,
  DT_TEMPLATE_HEADERS,
  parseBatchTransactionsRows,
  parseBatchDayTradeRows,
  buildTxSignature as buildImportTxSignature,
} from '../src/portfolio/batch_import.js';
import {
  PORTFOLIO_KEY,
  NOTES_KEY,
  MANUAL_FIN_KEY,
  WATCHLIST_KEY,
  buildPortfolioWorkbook,
  exportVaultJsonBackup,
  exportVaultTransactionsCsv,
  exportVaultNotesCsv,
  exportVaultMarkdownReport,
  parseIncomingRestoreFile,
  analyzeBackupRestoreDiff,
  applyBackupRestore,
  buildTxSignature as buildRestoreTxSignature,
} from '../src/dock/backup_restore.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// 1. 驗證空白範本 data.example.js
const dataExampleJs = fs.readFileSync(path.join(rootDir, 'data.example.js'), 'utf8');
const blankBox = { window: {}, globalThis: {} };
blankBox.window = blankBox;
blankBox.globalThis = blankBox;
vm.runInNewContext(dataExampleJs, blankBox);
const blankSum = calcPortfolioSummary(blankBox.INITIAL_PORTFOLIO_DATA, 'avg', '2026-12-15');
assert.strictEqual(blankSum.holdingCount, 0, 'Blank template holdingCount must be 0');
assert.strictEqual(blankSum.totalNav, 0, 'Blank template totalNav must be 0');
assert.strictEqual(calcAnnualStats(blankBox.INITIAL_PORTFOLIO_DATA, blankSum).length, 1, 'Blank template should have 1 live current-year row without errors');

// 2. 合成公開範例帳本（絕不使用任何個人資料）
const syntheticData = {
  schemaVersion: '1.0.0',
  sourceFile: 'synthetic_test',
  loanConfig: { bankDisbursement: 1000000 },
  monthlyPayments: [
    { id: 'mp-1', date: '2024-02-01', amount: 15000, balance: 985000 },
    { id: 'mp-2', date: '2025-02-01', amount: 15000, balance: 970000 },
    { id: 'mp-3', date: '2026-02-01', amount: 15000, balance: 955000 },
  ],
  capitalFlows: [
    { id: 'cf-1', date: '2026-01-07', type: '入金', amount: 200000, note: '自有增資測試' },
  ],
  stocks: [
    {
      code: '2330',
      name: '台積電',
      category: '個股',
      market: 'TWSE',
      currentPrice: 1200,
      analysis: { targetPrice: 1400, stopLossPrice: 900 },
      financialReports: {
        quarterly: [
          { period: '2026Q3', revenue: 8000, eps: 15.2, grossMargin: 58.0, operatingMargin: 47.0, netMargin: 40.0 },
          { period: '2026Q2', revenue: 7200, eps: 13.0, grossMargin: 55.0, operatingMargin: 44.0, netMargin: 37.0 },
        ],
        annual: [{ period: '2025', revenue: 28000, eps: 48.5, note: '合成測試資料' }],
      },
    },
    {
      code: '0050',
      name: '元大台灣50',
      category: 'ETF',
      market: 'TWSE',
      currentPrice: 200,
      analysis: { targetPrice: 220, stopLossPrice: 160 },
      financialReports: {
        quarterly: [
          { period: '2026Q3', revenue: 500, eps: 2.0, grossMargin: 20.0, operatingMargin: 10.0, netMargin: 8.0 },
          { period: '2026Q2', revenue: 520, eps: 3.0, grossMargin: 25.0, operatingMargin: 14.0, netMargin: 11.0 },
        ],
        annual: [],
      },
    },
    {
      code: '2317',
      name: '鴻海',
      category: '個股',
      market: 'TWSE',
      currentPrice: 210,
      analysis: {},
      financialReports: { quarterly: [], annual: [] },
    },
  ],
  transactions: [
    // 2330：兩批不同成本買進 + 部分賣出 + 配息 -> 測試 AVG vs FIFO 均價差異與總損益不變性
    { id: 'tx-1', code: '2330', name: '台積電', date: '2024-01-10', type: '買進', price: 600, shares: 500, netCashflow: -300077 },
    { id: 'tx-2', code: '2330', name: '台積電', date: '2025-01-15', type: '買進', price: 1000, shares: 500, netCashflow: -500128 },
    { id: 'tx-3', code: '2330', name: '台積電', date: '2025-06-20', type: '賣出', price: 1100, shares: 400, netCashflow: 438567 },
    { id: 'tx-4', code: '2330', name: '台積電', date: '2025-09-10', type: '配息', price: 0, shares: 0, dividend: 2400, incomeTax: 0, wireFee: 10, netCashflow: 2390 },
    // 0050：買進 + 配息
    { id: 'tx-5', code: '0050', name: '元大台灣50', date: '2024-03-01', type: '買進', price: 150, shares: 1000, netCashflow: -150039 },
    { id: 'tx-6', code: '0050', name: '元大台灣50', date: '2026-07-01', type: '配息', price: 0, shares: 0, dividend: 3000, incomeTax: 0, wireFee: 10, netCashflow: 2990 },
    // 2317：已出清（含配股）
    { id: 'tx-7', code: '2317', name: '鴻海', date: '2024-04-01', type: '買進', price: 150, shares: 1000, netCashflow: -150039 },
    { id: 'tx-8', code: '2317', name: '鴻海', date: '2024-08-01', type: '配股', price: 0, shares: 100, netCashflow: 0 },
    { id: 'tx-9', code: '2317', name: '鴻海', date: '2025-03-10', type: '賣出', price: 200, shares: 1100, netCashflow: 219284 },
  ],
  dayTrades: [
    { id: 'dt-1', date: '2025-06-20', code: '2330', name: '台積電', netPnl: 4200, linkedToLedger: true },
    { id: 'dt-2', date: '2026-03-12', code: '2317', name: '鴻海', netPnl: -1850, linkedToLedger: false },
  ],
  navSnapshots: [
    { date: '2024-12-31', totalNav: 1180000, loanBalance: 985000, netProfit: 195000, weeklyDelta: 0, source: 'excel' },
    { date: '2025-12-31', totalNav: 1360000, loanBalance: 970000, netProfit: 390000, weeklyDelta: 0, source: 'excel' },
    { date: '2026-01-02', totalNav: 1370000, loanBalance: 970000, netProfit: 400000, weeklyDelta: 10000, source: 'excel' },
    { date: '2026-01-16', totalNav: 1390000, loanBalance: 970000, netProfit: 420000, weeklyDelta: 20000, source: 'excel' },
    { date: '2026-12-04', totalNav: 1410000, loanBalance: 955000, netProfit: 455000, weeklyDelta: 20000, source: 'excel' },
    { date: '2026-12-11', totalNav: 1450000, loanBalance: 955000, netProfit: 495000, weeklyDelta: 40000, source: 'excel' },
  ],
};

// 3. AVG 與 FIFO 總損益對帳、恆等式、XIRR 收斂
const sumAvg = calcPortfolioSummary(syntheticData, 'avg', '2026-12-14');
const sumFifo = calcPortfolioSummary(syntheticData, 'fifo', '2026-12-14');

assert.strictEqual(sumAvg.holdingCount, 2, 'Expected 2 active holdings (2330, 0050)');
assert.strictEqual(sumAvg.totalNetCapitalIn, 200000, 'Expected totalNetCapitalIn 200000');
assert.strictEqual(sumAvg.totalBankPayments, 45000, 'Expected totalBankPayments 45000');
assert.strictEqual(sumAvg.latestLoanBalance, 955000, 'Expected latestLoanBalance 955000');
assert.strictEqual(sumAvg.totalDividends, 5380, 'Expected totalDividends 2390 + 2990 = 5380');
assert.strictEqual(sumAvg.totalDayTradePnl, 2350, 'Expected totalDayTradePnl 4200 - 1850 = 2350');
assert(Math.abs(sumAvg.totalCombinedPnl - sumFifo.totalCombinedPnl) < 0.01, 'Portfolio totalCombinedPnl must match between AVG and FIFO');
assert(Math.abs(sumAvg.totalNav - sumFifo.totalNav) < 0.01, 'Portfolio totalNav must match between AVG and FIFO');
assert(sumAvg.stockXirr !== null && Number.isFinite(sumAvg.stockXirr), 'stockXirr must converge');
assert(sumAvg.equityXirr !== null && Number.isFinite(sumAvg.equityXirr), 'equityXirr must converge');

for (let i = 0; i < sumAvg.stockMetrics.length; i++) {
  const a = sumAvg.stockMetrics[i];
  const f = sumFifo.stockMetrics[i];
  assert(Math.abs((a.realizedPnl + a.unrealizedPnl) - a.totalPnl) < 1e-4, `AVG identity failed on ${a.code}`);
  assert(Math.abs((f.realizedPnl + f.unrealizedPnl) - f.totalPnl) < 1e-4, `FIFO identity failed on ${f.code}`);
  assert(Math.abs(a.totalPnl - f.totalPnl) < 0.01, `AVG vs FIFO totalPnl mismatch on ${a.code}`);
}
const tsmcAvg = sumAvg.stockMetrics.find((x) => x.code === '2330');
const tsmcFifo = sumFifo.stockMetrics.find((x) => x.code === '2330');
assert.strictEqual(tsmcAvg.shares, 600);
assert(Math.abs(tsmcAvg.avgCost - tsmcFifo.avgCost) > 50, 'Expected 2330 AVG and FIFO avgCost to differ significantly');
assert(tsmcAvg.xirr !== null && Number.isFinite(tsmcAvg.xirr), '2330 XIRR must converge');

// 單股獨立呼叫 calcStockMetrics 驗證
const direct2317 = calcStockMetrics(
  syntheticData.stocks[2],
  syntheticData.transactions.filter((t) => t.code === '2317'),
  syntheticData.dayTrades.filter((d) => d.code === '2317'),
  'avg',
  '2026-12-14'
);
assert.strictEqual(direct2317.shares, 0, '2317 should be fully closed after selling 1100 shares');

// 4. 手續費與證交稅計算（對齊台股實務：角以下無條件捨去至整數元）
const fBuy = calcTradeFees({ type: '買進', price: 100, shares: 1000, discount: 0.18, minFee: 20, category: '個股' });
assert(Math.abs(fBuy.feeBefore - 142.5) < 1e-6);
assert.strictEqual(fBuy.fee, 25, 'TW broker fee 25.65 must floor to integer 25');
assert.strictEqual(fBuy.netCashflow, -100025, 'Buy netCashflow must use floored integer fee');

const fBuyOddLot = calcTradeFees({ type: '買進', price: 100, shares: 10, discount: 0.18, minFee: 1, category: '個股' });
assert.strictEqual(fBuyOddLot.fee, 1, 'Odd-lot fee must respect minFee=1');

const fBuyZeroMin = calcTradeFees({ type: '買進', price: 100, shares: 10, discount: 0.18, minFee: 0, category: '個股' });
assert.strictEqual(fBuyZeroMin.fee, 0, 'minFee=0 must allow 0 floored fee without falling back to 20');

const fSellFracTax = calcTradeFees({ type: '賣出', price: 103.5, shares: 1000, discount: 0.28, minFee: 20, category: '個股' });
assert.strictEqual(fSellFracTax.fee, 41, '103500 * 0.001425 * 0.28 = 41.2965 must floor to 41');
assert.strictEqual(fSellFracTax.tax, 310, '103500 * 0.003 = 310.5 must floor to 310');

const fSellEtf = calcTradeFees({ type: '賣出', price: 10, shares: 1000, discount: 0.18, minFee: 20, category: 'ETF' });
assert(Math.abs(fSellEtf.fee - 20) < 1e-6, 'Must enforce 20 TWD minimum fee');
assert(Math.abs(fSellEtf.tax - 10) < 1e-6, 'ETF sell tax must be 0.1%');

const fSellStock = calcTradeFees({ type: '賣出', price: 100, shares: 1000, discount: 0.18, minFee: 20, category: '個股' });
assert(Math.abs(fSellStock.tax - 300) < 1e-6, 'Stock sell tax must be 0.3%');

const fSellDt = calcTradeFees({ type: '賣出', price: 100, shares: 1000, discount: 0.18, minFee: 20, category: '個股', isDayTrade: true });
assert(Math.abs(fSellDt.tax - 150) < 1e-6, 'Day-trade sell tax must be 0.15%');

const fSellEtfDt = calcTradeFees({ type: '賣出', price: 100, shares: 1000, discount: 0.18, minFee: 20, category: 'ETF', isDayTrade: true });
assert.strictEqual(fSellEtfDt.tax, 100, 'ETF day-trade sell tax must remain 0.1%, NOT 0.15%');

const fDiv = calcTradeFees({ type: '配息', dividend: 5000, incomeTax: 100, wireFee: 10 });
assert.strictEqual(fDiv.netCashflow, 4890, 'Dividend netCashflow must deduct tax and wire fee');

const fStockDiv = calcTradeFees({ type: '配股', shares: 100 });
assert.strictEqual(fStockDiv.netCashflow, 0, 'Stock dividend cashflow must be 0');

// 5. Effective NAV snapshots 遇增資前後檢查
const effSnaps = getEffectiveNavSnapshots(syntheticData);
const snapJan02 = effSnaps.find((s) => s.date === '2026-01-02');
const snapJan16 = effSnaps.find((s) => s.date === '2026-01-16');
assert.strictEqual(snapJan02.totalNav, 1370000, '2026-01-02 snapshot before capital inflow must be unchanged');
assert.strictEqual(snapJan16.totalNav, 1590000, '2026-01-16 snapshot must include +200,000 capital inflow');
assert.strictEqual(snapJan16.netProfit, 420000, '2026-01-16 netProfit must stay smooth after excluding capital inflow');

// 6. 回撤序列計算
const ddInput = [
  { date: '2026-01-01', totalNav: 1000 },
  { date: '2026-02-01', totalNav: 1200 },
  { date: '2026-03-01', totalNav: 900 },
  { date: '2026-04-01', totalNav: 1100 },
];
const dd = calcDrawdownSeries(ddInput, 'ALL', '2026-04-01');
assert.strictEqual(dd.points.length, 4);
assert(Math.abs(dd.maxDrawdownPct - (-0.25)) < 1e-6, `Expected -25% drawdown, got ${dd.maxDrawdownPct}`);
assert.strictEqual(dd.maxDrawdownAmt, -300);
assert.strictEqual(dd.peakDate, '2026-02-01');
assert.strictEqual(dd.troughDate, '2026-03-01');

const dd3M = calcDrawdownSeries(ddInput, '3M', '2026-04-01');
assert.strictEqual(dd3M.points.length, 4);

// 7. 年度動態統計
const annual = calcAnnualStats(syntheticData, sumAvg);
assert.strictEqual(annual.length, 3, 'Expected 3 years (2024-2026)');
assert.strictEqual(annual[0].annualDividends, 0);
assert.strictEqual(annual[1].annualDividends, 2390);
assert.strictEqual(annual[2].year, '2026');
assert.strictEqual(annual[2].isLive, true);
assert.strictEqual(annual[2].annualCapitalIn, 200000);
assert.strictEqual(annual[2].annualDividends, 2990);
assert(Math.abs(annual[2].annualNavDiff - ((sumAvg.totalNav - 1360000) - 200000)) < 0.05, '2026 annualNavDiff must exclude 200000 capital inflow');

// 8. 財報診斷
const diag2330 = diagnoseFinancials(syntheticData.stocks[0], tsmcAvg);
assert(!diag2330.includes('NaN'), '2330 diagnoseFinancials must not contain NaN');
assert(diag2330.includes('三率與營收正向擴張'), 'Expected margin expansion indicator for 2330');

const diag0050 = diagnoseFinancials(syntheticData.stocks[1], sumAvg.stockMetrics[1]);
assert(!diag0050.includes('NaN'), '0050 diagnoseFinancials must not contain NaN');
assert(diag0050.includes('毛利率異常承壓警示'), 'Expected margin drop alert for 0050');

const diag2317 = diagnoseFinancials(syntheticData.stocks[2], sumAvg.stockMetrics[2]);
assert(diag2317.includes('目前尚無財報／季報資料'), 'Empty financials should show friendly prompt');

// 9. 日／週淨值差異
const deltasMon = calcNavPeriodDeltas(syntheticData, sumAvg, '2026-12-14');
assert.strictEqual(deltasMon.daily.available, true);
assert.strictEqual(deltasMon.daily.mode, 'prevDaySnap');
assert.strictEqual(deltasMon.daily.baseDate, '2026-12-11');
assert.strictEqual(deltasMon.weekly.available, true);
assert.strictEqual(deltasMon.weekly.latestDate, '2026-12-11');
assert.strictEqual(deltasMon.weekly.prevDate, '2026-12-04');
assert(Math.abs(deltasMon.weekly.diff - 40000) < 0.1, 'Expected Fri-to-Fri diff +40000');

const sumFri18 = { ...sumAvg, totalNav: sumAvg.totalNav + 50000 };
const deltasFri = calcNavPeriodDeltas(syntheticData, sumFri18, '2026-12-18');
assert.strictEqual(deltasFri.weekly.latestDate, '2026-12-18');
assert.strictEqual(deltasFri.weekly.prevDate, '2026-12-11');
assert.strictEqual(deltasFri.weekly.isCurrentWeekLive, true);

const dataPrevClose = JSON.parse(JSON.stringify(syntheticData));
for (const code of ['2330', '0050']) {
  const st = dataPrevClose.stocks.find((s) => s.code === code);
  st.prevClose = st.currentPrice;
  st.prevCloseDate = '2026-12-15';
}
const deltasTue = calcNavPeriodDeltas(dataPrevClose, sumAvg, '2026-12-15');
assert.strictEqual(deltasTue.daily.mode, 'prevCloseEst', 'Expected prevCloseEst when prevClose is available without yesterday snapshot');
assert(Math.abs(deltasTue.daily.diff) < 0.05, 'Expected 0 diff when currentPrice === prevClose');

// 10. 批次匯入解析（對齊真實 example/ 全 7 種格式 500 筆範例與空白範本）
const xlsxSb = { window: {}, globalThis: {} };
xlsxSb.window = xlsxSb;
xlsxSb.globalThis = xlsxSb;
vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'vendor/xlsx.full.min.js'), 'utf8'), xlsxSb);
const XLSX = xlsxSb.XLSX || xlsxSb.window.XLSX;

assert.strictEqual(TX_TEMPLATE_HEADERS.length, 22, 'TX_TEMPLATE_HEADERS must have 22 columns');
assert.strictEqual(TX_TEMPLATE_HEADERS[TX_TEMPLATE_HEADERS.length - 1], '融資利息', 'Last tx header must be 融資利息');
assert.strictEqual(DT_TEMPLATE_HEADERS.length, 6, 'DT_TEMPLATE_HEADERS must have 6 columns');

const serial20260615 = Math.round(Date.UTC(2026, 5, 15) / 86400000) + 25569;
assert.strictEqual(normalizeImportDate(serial20260615), '2026-06-15');
assert.strictEqual(normalizeImportDate('115/06/15'), '2026-06-15');
assert.strictEqual(normalizeImportDate('20260615'), '2026-06-15');

const readExampleInput = (relPath) => {
  const full = path.join(rootDir, relPath);
  const lower = relPath.toLowerCase();
  if (/\.(xlsx|xls|ods|numbers)$/.test(lower)) {
    const wb = XLSX.read(fs.readFileSync(full), { type: 'buffer' });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  }
  const text = fs.readFileSync(full, 'utf8');
  return lower.endsWith('.json') ? JSON.parse(text) : parseTabularText(text);
};

const allExampleFmts = ['xlsx', 'xls', 'ods', 'numbers', 'csv', 'tsv', 'json'];
let refTxRows = null;
let refDtRows = null;

for (const fmt of allExampleFmts) {
  const txExRes = parseBatchTransactionsRows(readExampleInput(`example/individual_stock_trading_example.${fmt}`), [], []);
  assert.strictEqual(txExRes.errors.length, 0, `tx_example.${fmt} errors: ` + JSON.stringify(txExRes.errors.slice(0, 3)));
  assert.strictEqual(txExRes.validRows.length, 500, `tx_example.${fmt} expected 500 rows`);
  assert.strictEqual(txExRes.duplicateCount, 0, `tx_example.${fmt} must have 0 duplicates`);
  if (!refTxRows) refTxRows = txExRes.validRows.map((r) => r.tx);

  const txBlankRes = parseBatchTransactionsRows(readExampleInput(`example/individual_stock_trading.${fmt}`), [], []);
  assert.strictEqual(txBlankRes.errors.length, 0, `tx_blank.${fmt} errors: ` + JSON.stringify(txBlankRes.errors));
  assert.strictEqual(txBlankRes.validRows.length, 0, `tx_blank.${fmt} expected 0 rows`);

  const dtExRes = parseBatchDayTradeRows(readExampleInput(`example/day_trading_example.${fmt}`), [], []);
  assert.strictEqual(dtExRes.errors.length, 0, `dt_example.${fmt} errors: ` + JSON.stringify(dtExRes.errors.slice(0, 3)));
  assert.strictEqual(dtExRes.validRows.length, 500, `dt_example.${fmt} expected 500 rows`);
  assert.strictEqual(dtExRes.duplicateCount, 0, `dt_example.${fmt} must have 0 duplicates`);
  if (!refDtRows) refDtRows = dtExRes.validRows.map((r) => r.dayTrade);

  const dtBlankRes = parseBatchDayTradeRows(readExampleInput(`example/day_trading.${fmt}`), [], []);
  assert.strictEqual(dtBlankRes.errors.length, 0, `dt_blank.${fmt} errors: ` + JSON.stringify(dtBlankRes.errors));
  assert.strictEqual(dtBlankRes.validRows.length, 0, `dt_blank.${fmt} expected 0 rows`);
}

// Cross-format duplicate detection (.csv vs .xlsx)
const txCsvDup = parseBatchTransactionsRows(readExampleInput('example/individual_stock_trading_example.csv'), [], refTxRows);
assert.strictEqual(txCsvDup.duplicateCount, 500, 'Re-parsing tx example CSV against XLSX must flag all 500 as duplicates');
const dtCsvDup = parseBatchDayTradeRows(readExampleInput('example/day_trading_example.csv'), [], refDtRows);
assert.strictEqual(dtCsvDup.duplicateCount, 500, 'Re-parsing dt example CSV against XLSX must flag all 500 as duplicates');

// Same-day identical transactions / dayTrades must NOT self-deduplicate within a single batch
{
  const sameDayTxInput = parseTabularText([
    '交易日期,股票代號,股名,類別,市場別,交易類型,成交價格,股數,手續費折數,最低手續費',
    '2026-08-01,2330,台積電,個股,TWSE,賣出,1000,1000,0.2,20',
    '2026-08-01,2330,台積電,個股,TWSE,賣出,1000,1000,0.2,20',
  ].join('\n'));
  const tx0 = parseBatchTransactionsRows(sameDayTxInput, [], []);
  assert.strictEqual(tx0.validRows.length, 2);
  assert.strictEqual(tx0.duplicateCount, 0, 'Two identical same-day txs in fresh batch must not self-dedup');

  const tx1 = parseBatchTransactionsRows(sameDayTxInput, [], [tx0.validRows[0].tx]);
  assert.strictEqual(tx1.validRows.length, 2);
  assert.strictEqual(tx1.duplicateCount, 1, 'One existing copy should flag exactly 1 of 2 identical incoming txs');

  const tx2 = parseBatchTransactionsRows(sameDayTxInput, [], [tx0.validRows[0].tx, tx0.validRows[1].tx]);
  assert.strictEqual(tx2.validRows.length, 2);
  assert.strictEqual(tx2.duplicateCount, 2, 'Two existing copies should flag both identical incoming txs');

  const sameDayDtInput = parseTabularText([
    '交易日期,股票代號,股名,當沖淨損益,已含於個股明細,備註',
    '2026-08-01,2330,台積電,3500,否,分筆當沖',
    '2026-08-01,2330,台積電,3500,否,分筆當沖',
  ].join('\n'));
  const dt0 = parseBatchDayTradeRows(sameDayDtInput, [], []);
  assert.strictEqual(dt0.validRows.length, 2);
  assert.strictEqual(dt0.duplicateCount, 0, 'Two identical same-day dayTrades in fresh batch must not self-dedup');

  const dt1 = parseBatchDayTradeRows(sameDayDtInput, [], [dt0.validRows[0].dayTrade]);
  assert.strictEqual(dt1.validRows.length, 2);
  assert.strictEqual(dt1.duplicateCount, 1, 'One existing copy should flag exactly 1 of 2 identical incoming dayTrades');

  const dt2 = parseBatchDayTradeRows(sameDayDtInput, [], [dt0.validRows[0].dayTrade, dt0.validRows[1].dayTrade]);
  assert.strictEqual(dt2.validRows.length, 2);
  assert.strictEqual(dt2.duplicateCount, 2, 'Two existing copies should flag both identical incoming dayTrades');
}

// Coverage: all 9 tx types + 10-year span (2017..2026)
const seenTxTypes = new Set(refTxRows.map((t) => t.type));
for (const reqType of ['買進', '賣出', '融資買進', '融資賣出', '現金償還', '融券賣出', '融券買進', '配息', '配股']) {
  assert(seenTxTypes.has(reqType), `individual_stock_trading_example missing type: ${reqType}`);
}
const sortedTxDates = refTxRows.map((t) => t.date).sort();
assert(sortedTxDates[0].startsWith('2017-'), `Expected tx start in 2017, got ${sortedTxDates[0]}`);
assert(sortedTxDates[sortedTxDates.length - 1].startsWith('2026-'), `Expected tx end in 2026, got ${sortedTxDates[sortedTxDates.length - 1]}`);

// Exact reconciliation: all 75 linked day trades match individual stock tx buy+sell pairs
const linkedDts = refDtRows.filter((d) => d.linkedToLedger);
assert.strictEqual(linkedDts.length, 75, `Expected 75 linked day trades, got ${linkedDts.length}`);
const txByDateCode = new Map();
for (const tx of refTxRows) {
  const key = `${tx.date}|${tx.code}`;
  if (!txByDateCode.has(key)) txByDateCode.set(key, []);
  txByDateCode.get(key).push(tx);
}
for (const ld of linkedDts) {
  const pair = txByDateCode.get(`${ld.date}|${ld.code}`) || [];
  const buy = pair.find((t) => t.type === '買進');
  const sell = pair.find((t) => t.type === '賣出');
  assert(buy && sell, `Linked day trade ${ld.date} ${ld.code} missing buy/sell pair`);
  const pairPnl = Math.round(buy.netCashflow + sell.netCashflow);
  const dtPnl = Math.round(ld.netPnl);
  const isEtfPair = sell.category === 'ETF' || String(sell.code || '').startsWith('00');
  const legacyEtfTaxDiff = isEtfPair ? Math.round(sell.price * sell.shares * 0.0005) : 0;
  const floorSavingsDelta = pairPnl - dtPnl - legacyEtfTaxDiff;
  assert(
    floorSavingsDelta >= -1 && floorSavingsDelta <= 3,
    `Linked day trade PnL out of tolerance for ${ld.date} ${ld.code}: got ${pairPnl} vs example ${dtPnl} (etfTaxDiff=${legacyEtfTaxDiff})`
  );
}

const badBatch = parseBatchTransactionsRows(parseTabularText('bad_date,2330,台積電,個股,TWSE,買進,1000,1000\n2026-06-15,2330,台積電,個股,TWSE,無效類型,1000,1000'), [], []);
assert.strictEqual(badBatch.errors.length, 2, 'Expected 2 validation errors on invalid batch rows');

// 11. 歷史淨值合成 (tx_replay) 與自動每日回補 (computeHistBackfillPlan / reconstructDailyNavSnapshots)
const importedBlank = {
  loanConfig: { bankDisbursement: 0 },
  monthlyPayments: [],
  capitalFlows: [{ date: '2024-01-02', type: '入金', amount: 1000000 }],
  stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1200 }],
  transactions: [
    { date: '2024-01-10', code: '2330', type: '買進', shares: 1000, price: 600, netCashflow: -600154 },
    { date: '2024-06-15', code: '2330', type: '配息', shares: 0, price: 0, netCashflow: 3500 },
    { date: '2025-03-20', code: '2330', type: '賣出', shares: 500, price: 1000, netCashflow: 498372 },
  ],
  dayTrades: [],
  navSnapshots: [
    { date: '2026-12-18', totalNav: 1500000, loanBalance: 0, netProfit: 500000, weeklyDelta: 0, source: 'auto_price' },
  ],
};
const synthSnaps = getEffectiveNavSnapshots(importedBlank);
assert.strictEqual(
  JSON.stringify(synthSnaps.map((s) => s.date)),
  JSON.stringify(['2024-01-02', '2024-01-10', '2024-06-15', '2025-03-20', '2026-12-18']),
  'Must synthesize all historical event dates strictly before first real snapshot'
);
assert.strictEqual(synthSnaps[0].source, 'tx_replay');
assert.strictEqual(synthSnaps[0].totalNav, 1000000);
assert.strictEqual(synthSnaps[0].netProfit, 0);
assert(synthSnaps[3].netProfit > 350000, 'Expected realized+unrealized profit step-up at 2025-03-20 sell date');
assert.strictEqual(synthSnaps[4].source, 'auto_price');
assert.strictEqual(synthSnaps[4].totalNav, 1500000);

assert.strictEqual(computeHistBackfillPlan(syntheticData, '2026-12-18').needed, false, 'Legacy excel history must skip auto backfill');
const plan1 = computeHistBackfillPlan(importedBlank, '2026-12-18');
assert.strictEqual(plan1.needed, true, 'Imported blank history must trigger auto backfill');
assert.strictEqual(plan1.reason, 'oldest_moved');
assert(plan1.stockWindows['2330'] && plan1.stockWindows['2330'].startDate === '2024-01-03' && plan1.stockWindows['2330'].endDate === '2026-12-17');

const mockPriceHist = {
  '2330': {
    '2024-01-10': 600,
    '2024-01-11': 650,
    '2024-06-15': 900,
    '2025-03-20': 1000,
    '2026-12-17': 1180,
  },
};
const recon = reconstructDailyNavSnapshots(importedBlank, mockPriceHist, '2026-12-18');
assert.strictEqual(recon.addedCount, 6, 'Expected 6 hist_fill daily snapshots');
const d0110 = recon.mergedSnapshots.find((s) => s.date === '2024-01-10');
const d0111 = recon.mergedSnapshots.find((s) => s.date === '2024-01-11');
const d1218 = recon.mergedSnapshots.find((s) => s.date === '2026-12-18');
assert(d0111.totalNav - d0110.totalNav > 49000, 'Expected +~50k NAV jump on non-trade day 2024-01-11');
assert.strictEqual(d1218.source, 'auto_price', 'Real snapshot MUST NEVER be overwritten by hist_fill');
assert.strictEqual(d1218.totalNav, 1500000);

const filledPortfolio = {
  ...importedBlank,
  navSnapshots: recon.mergedSnapshots,
  histFillMeta: { fingerprint: plan1.fingerprint, minEventDate: plan1.minEventDate, lastGapCheckDate: '2026-12-18' },
};
assert.strictEqual(computeHistBackfillPlan(filledPortfolio, '2026-12-18').needed, false, 'Up-to-date filled portfolio must not re-fetch');

const olderAdded = {
  ...filledPortfolio,
  transactions: [
    { date: '2023-11-01', code: '2330', type: '買進', shares: 100, price: 530, netCashflow: -53020 },
    ...filledPortfolio.transactions,
  ],
};
const planOlder = computeHistBackfillPlan(olderAdded, '2026-12-18');
assert.strictEqual(planOlder.needed, true, 'Adding an older trade must auto-trigger backfill');
assert.strictEqual(planOlder.oldestMovedEarlier, true);

const planGap = computeHistBackfillPlan(filledPortfolio, '2026-12-23');
assert.strictEqual(planGap.needed, true, 'Missing weekdays gap must auto-trigger incremental gap backfill');
assert.strictEqual(planGap.hasGap, true);

// 12. 連續月份補 0（generateContinuousMonths & calcRealizedTrendSeries）
assert.deepStrictEqual(
  generateContinuousMonths('2025-11', '2026-02'),
  ['2025-11', '2025-12', '2026-01', '2026-02'],
  'generateContinuousMonths must cross year boundary seamlessly'
);
assert.deepStrictEqual(generateContinuousMonths('2026-03', '2026-01'), [], 'Reversed range must return empty array');
assert.deepStrictEqual(generateContinuousMonths('2026-13', '2026-14'), [], 'Invalid month must return empty array');

const sparseTrendData = {
  transactions: [
    { id: 't1', code: '2330', date: '2025-10-10', type: '買進', price: 1000, shares: 1000, netCashflow: -1000257 },
    { id: 't2', code: '2330', date: '2025-11-20', type: '配息', price: 0, shares: 0, netCashflow: 4500 },
    { id: 't3', code: '2330', date: '2026-02-15', type: '賣出', price: 1100, shares: 1000, netCashflow: 1096444 },
  ],
  dayTrades: [
    { id: 'd1', date: '2026-02-15', code: '2330', netPnl: 5000, linkedToLedger: true },
    { id: 'd2', date: '2026-02-18', code: '2317', netPnl: -1200, linkedToLedger: false },
  ],
};
const mSeries = calcRealizedTrendSeries(sparseTrendData, {
  period: 'month',
  costMethod: 'avg',
  todayISO: '2026-03-05',
  maxMonths: 24,
  extendToCurrentMonth: true,
});
assert.deepStrictEqual(
  mSeries.labels,
  ['2025-11', '2025-12', '2026-01', '2026-02', '2026-03'],
  'Monthly realized trend must include continuous YYYY-MM labels with no gaps'
);
assert.deepStrictEqual(mSeries.div, [4500, 0, 0, 0, 0], 'Gap months must fill dividend with 0');
assert.strictEqual(mSeries.wave[1], 0, '2025-12 wave must be 0');
assert.strictEqual(mSeries.wave[2], 0, '2026-01 wave must be 0');
assert.strictEqual(mSeries.wave[4], 0, '2026-03 wave must be 0');
assert.strictEqual(mSeries.wave[3], Math.round(1096444 - 1000257 - 5000), 'Linked day-trade PnL must be subtracted from wave PnL');
assert.deepStrictEqual(mSeries.dt, [0, 0, 0, 3800, 0], 'Day-trade PnL must aggregate linked + unlinked cleanly');

// 超過 24 個月時截出最新連續 24 個月
const longSpanData = {
  transactions: [
    { id: 'l1', code: '0050', date: '2023-01-10', type: '配息', netCashflow: 1000 },
    { id: 'l2', code: '0050', date: '2025-12-15', type: '配息', netCashflow: 2000 },
  ],
  dayTrades: [],
};
const longM = calcRealizedTrendSeries(longSpanData, {
  period: 'month',
  todayISO: '2026-01-05',
  maxMonths: 24,
  extendToCurrentMonth: true,
});
assert.strictEqual(longM.labels.length, 24, 'Monthly trend must cap at 24 continuous months');
assert.strictEqual(longM.labels[0], '2024-02');
assert.strictEqual(longM.labels[23], '2026-01');
assert.strictEqual(longM.div[22], 2000);
assert.strictEqual(longM.div[23], 0);

// 純歷史舊資料（最新月距今 >= 24 個月）不應被延伸成全 0
const oldOnlyData = {
  transactions: [{ id: 'o1', code: '2330', date: '2022-05-10', type: '配息', netCashflow: 3000 }],
  dayTrades: [],
};
const oldM = calcRealizedTrendSeries(oldOnlyData, {
  period: 'month',
  todayISO: '2026-12-22',
  maxMonths: 24,
  extendToCurrentMonth: true,
});
assert.deepStrictEqual(oldM.labels, ['2022-05']);
assert.deepStrictEqual(oldM.div, [3000]);

// 年度模式跨空年補 0
const ySeries = calcRealizedTrendSeries(longSpanData, { period: 'year' });
assert.deepStrictEqual(ySeries.labels, ['2023', '2024', '2025'], 'Yearly trend must fill empty gap year');
assert.deepStrictEqual(ySeries.div, [1000, 0, 2000]);

// 13. 剪貼簿 TSV / CSV 貼上解析（含引號千分位、Unicode 負號、中文日期、ISO 時間戳）
const clipboardTsv = [
  '交易日期\t股票代號\t股名\t類別\t市場別\t交易類型\t成交價格\t股數\t備註',
  '2026年6月15日\t2330\t台積電\t個股\tTWSE\t買進\t"1,050"\t"1,000"\t"Mac Numbers 複製,測試"',
  '2026-06-20T00:00:00Z\t0050\t元大台灣50\tETF\tTWSE\t買進\t195\t1000\tGoogle Sheets',
].join('\n');
const tsvParsed = parseClipboardTabular(clipboardTsv);
assert.strictEqual(tsvParsed.format, 'TSV', 'Tab-separated clipboard data must be detected as TSV');
assert.strictEqual(tsvParsed.rows.length, 3);
assert.strictEqual(tsvParsed.rows[1][6], '1,050', 'Quoted TSV cell must unquote cleanly');
assert.strictEqual(tsvParsed.rows[1][8], 'Mac Numbers 複製,測試');
const tsvTxRes = parseBatchTransactionsRows(tsvParsed.rows, [], []);
assert.strictEqual(tsvTxRes.errors.length, 0, 'TSV tx parse errors: ' + JSON.stringify(tsvTxRes.errors));
assert.strictEqual(tsvTxRes.validRows[0].tx.date, '2026-06-15');
assert.strictEqual(tsvTxRes.validRows[0].tx.price, 1050);
assert.strictEqual(tsvTxRes.validRows[1].tx.date, '2026-06-20');

const dtClipboardTsv = '日期\t代號\t當沖淨損益\n2026/07/01\t2330\t\u22121,850';
const dtTsvParsed = parseClipboardTabular(dtClipboardTsv);
assert.strictEqual(dtTsvParsed.format, 'TSV');
const dtTsvRes = parseBatchDayTradeRows(dtTsvParsed.rows, [], []);
assert.strictEqual(dtTsvRes.errors.length, 0);
assert.strictEqual(dtTsvRes.validRows[0].dayTrade.netPnl, -1850, 'Unicode minus sign must parse as negative number');

const clipboardCsv = '日期,代號,股名,交易類型,價格,股數\n2026-07-02,2330,"台積電,台灣",買進,"1,100",1000';
const csvParsed = parseClipboardTabular(clipboardCsv);
assert.strictEqual(csvParsed.format, 'CSV', 'Comma-separated clipboard data must be detected as CSV');
assert.strictEqual(csvParsed.rows[1][2], '台積電,台灣');
assert.strictEqual(csvParsed.rows[1][4], '1,100');

// 14. UTF-8 BOM CSV 輸出與 Round-trip 驗證
const bomCsv = buildCsvWithBom(['交易日期', '股名', '備註'], [['2026-06-15', '台積電', '含逗號,與"引號"']]);
assert.strictEqual(bomCsv.charCodeAt(0), 0xFEFF, 'buildCsvWithBom must prepend UTF-8 BOM');
const bomBytes = Buffer.from(bomCsv, 'utf8');
assert.strictEqual(bomBytes[0], 0xEF);
assert.strictEqual(bomBytes[1], 0xBB);
assert.strictEqual(bomBytes[2], 0xBF);
const bomRoundtrip = parseTabularText(bomCsv);
assert.deepStrictEqual(bomRoundtrip[1], ['2026-06-15', '台積電', '含逗號,與"引號"'], 'BOM CSV must round-trip losslessly');

// 15. 新版 SheetJS 0.20.x 與 .ods / .numbers 讀取路徑驗證
assert(/^0\.20\.\d+/.test(XLSX.version || ''), `Expected SheetJS 0.20.x, got ${XLSX.version}`);
const prevGlobalXlsx = globalThis.XLSX;
globalThis.XLSX = XLSX;
try {
  const odsWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    odsWb,
    XLSX.utils.aoa_to_sheet([
      ['交易日期', '股票代號', '股名', '類別', '市場別', '交易類型', '成交價格', '股數'],
      ['2026-08-01', '2330', '台積電', '個股', 'TWSE', '買進', 1100, 1000],
    ]),
    '交易紀錄'
  );
  const odsArray = XLSX.write(odsWb, { type: 'array', bookType: 'ods' });
  const odsRead = await readUploadedTabularFile({
    name: 'portfolio_test.ods',
    arrayBuffer: async () => odsArray,
  });
  assert.strictEqual(odsRead.kind, 'matrix');
  assert.strictEqual(odsRead.format, 'ODS');
  const odsParsed = parseBatchTransactionsRows(odsRead.data, [], []);
  assert.strictEqual(odsParsed.errors.length, 0);
  assert.strictEqual(odsParsed.validRows[0].tx.code, '2330');

  let numbersErrMsg = '';
  try {
    await readUploadedTabularFile({
      name: 'bad_export.numbers',
      arrayBuffer: async () => new Uint8Array([0x00, 0x01, 0x02, 0x03]).buffer,
    });
  } catch (err) {
    numbersErrMsg = err.message || '';
  }
  assert(
    numbersErrMsg.includes('.numbers') && numbersErrMsg.includes('單一檔案'),
    `Expected helpful Mac Numbers error message, got: ${numbersErrMsg}`
  );
} finally {
  globalThis.XLSX = prevGlobalXlsx;
}

// 16. 融資買賣／現金償還／融券放空回補 — 損益閉合、應計利息、維持率與稅率防呆驗證
{
  // 16a. 融資買進 -> 部分融資賣出 -> 剩餘融資賣出（AVG vs FIFO 閉合）
  const mb = calcTradeFees({ type: '融資買進', price: 100, shares: 2000, discount: 0.18, minFee: 20, category: '個股', market: 'TWSE' });
  assert.strictEqual(mb.marginLoan, 120000, 'TWSE 60% margin loan on 200,000 must be 120,000');
  assert(Math.abs(mb.netCashflow - (-(200000 - 120000 + mb.fee))) < 1e-6, 'Margin buy cashflow must be -(selfEquity + fee)');

  const mbOtc = calcTradeFees({ type: '融資買進', price: 100, shares: 1000, market: 'TPEx', category: '個股' });
  assert.strictEqual(mbOtc.marginLoan, 50000, 'TPEx 50% margin loan on 100,000 must be 50,000');

  const ms = calcTradeFees({ type: '融資賣出', price: 120, shares: 1000, marginLoan: 60000, interest: 500, category: '個股', isDayTrade: true });
  assert.strictEqual(ms.tax, 120000 * 0.003, 'Margin sell MUST ignore day-trade half tax and charge 0.3%');
  assert(Math.abs(ms.netCashflow - (120000 - ms.fee - ms.tax - 60000 - 500)) < 1e-6);

  const ms2 = calcTradeFees({ type: '融資賣出', price: 130, shares: 1000, marginLoan: 60000, interest: 600, category: '個股' });
  const marginData = {
    loanConfig: { bankDisbursement: 500000 },
    monthlyPayments: [],
    capitalFlows: [],
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 120 }],
    transactions: [
      { id: 'm1', code: '2330', name: '台積電', date: '2026-01-10', type: '融資買進', price: 100, shares: 2000, fee: mb.fee, tax: 0, marginLoan: 120000, marginRate: 6.45, netCashflow: mb.netCashflow },
      { id: 'm2', code: '2330', name: '台積電', date: '2026-03-10', type: '融資賣出', price: 120, shares: 1000, fee: ms.fee, tax: ms.tax, marginLoan: 60000, interest: 500, netCashflow: ms.netCashflow },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const mOpen = calcPortfolioSummary(marginData, 'avg', '2026-03-20');
  const mOpenStock = mOpen.stockMetrics[0];
  assert.strictEqual(mOpenStock.marginShares, 1000);
  assert.strictEqual(mOpenStock.marginLoanBalance, 60000);
  assert(mOpenStock.marginAccruedInterest > 0, 'Open margin position must accrue interest');
  assert(Math.abs(mOpenStock.maintenanceRatio - 2.0) < 1e-6, '120*1000 / 60000 must equal 200% maintenance ratio');
  assert(Math.abs(mOpen.totalNav - (mOpen.cashBalance + mOpen.totalStockValue)) < 0.01);

  // 全數融資賣出後：現金變化 === 總損益，零殘值
  const marginClosed = {
    ...marginData,
    transactions: [
      ...marginData.transactions,
      { id: 'm3', code: '2330', name: '台積電', date: '2026-04-10', type: '融資賣出', price: 130, shares: 1000, fee: ms2.fee, tax: ms2.tax, marginLoan: 60000, interest: 600, netCashflow: ms2.netCashflow },
    ],
  };
  const mcAvg = calcPortfolioSummary(marginClosed, 'avg', '2026-04-15');
  const mcFifo = calcPortfolioSummary(marginClosed, 'fifo', '2026-04-15');
  const netCashDelta = mcAvg.cashBalance - 500000;
  assert.strictEqual(mcAvg.holdingCount, 0, 'Closed margin stock must have 0 holdingCount');
  assert.strictEqual(mcAvg.totalMarginLoan, 0);
  assert(Math.abs(netCashDelta - mcAvg.totalCombinedPnl) < 0.05, `Margin cashflow closure failed: cashDelta=${netCashDelta} vs pnl=${mcAvg.totalCombinedPnl}`);
  assert(Math.abs(mcAvg.totalCombinedPnl - mcFifo.totalCombinedPnl) < 0.05);

  // 16b. 融資現金償還轉現股
  const repayData = {
    loanConfig: { bankDisbursement: 500000 },
    monthlyPayments: [],
    capitalFlows: [],
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 110 }],
    transactions: [
      { id: 'r1', code: '2330', date: '2026-01-10', type: '融資買進', price: 100, shares: 1000, fee: 25.65, marginLoan: 60000, netCashflow: -40025.65 },
      { id: 'r2', code: '2330', date: '2026-02-10', type: '現金償還', price: 0, shares: 1000, fee: 0, marginLoan: 60000, interest: 320, netCashflow: -60320 },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const rs = calcPortfolioSummary(repayData, 'avg', '2026-02-15');
  assert.strictEqual(rs.stockMetrics[0].marginShares, 0);
  assert.strictEqual(rs.stockMetrics[0].spotShares, 1000);
  assert.strictEqual(rs.stockMetrics[0].marginLoanBalance, 0);
  assert(Math.abs(rs.stockMetrics[0].realizedTradePnl - (-320)) < 0.01, 'Cash repayment interest must be counted in realizedTradePnl');

  // 16c. 融券放空 -> 獲利未實現 -> 追繳維持率警示 -> 回補閉合
  const ss = calcTradeFees({ type: '融券賣出', price: 100, shares: 1000, category: '個股' });
  assert.strictEqual(ss.shortMargin, 90000, '90% short margin deposit must be 90,000');
  assert.strictEqual(ss.netCashflow, -90000);
  assert(ss.borrowFee === 80, '0.08% borrow fee on 100,000 must be 80');

  const shortOpenData = {
    loanConfig: { bankDisbursement: 500000 },
    monthlyPayments: [],
    capitalFlows: [],
    stocks: [{ code: '2317', name: '鴻海', category: '個股', market: 'TWSE', currentPrice: 80 }],
    transactions: [
      { id: 's1', code: '2317', date: '2026-01-10', type: '融券賣出', price: 100, shares: 1000, fee: ss.fee, tax: ss.tax, borrowFee: ss.borrowFee, shortMargin: ss.shortMargin, shortCollateral: ss.shortCollateral, netCashflow: ss.netCashflow },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const so = calcPortfolioSummary(shortOpenData, 'avg', '2026-01-20');
  assert.strictEqual(so.holdingCount, 1, 'Short-only position must count as active holding');
  assert.strictEqual(so.stockMetrics[0].shortShares, 1000);
  assert(so.stockMetrics[0].unrealizedPnl > 19000, 'Short stock dropping 100 -> 80 must show ~19k+ positive unrealized PnL');
  assert(so.overallMaintenanceRatio > 2.3);

  // 股價暴漲至 150 -> 維持率 < 130% 追繳警示
  const shortMarginCall = { ...shortOpenData, stocks: [{ ...shortOpenData.stocks[0], currentPrice: 150 }] };
  const smc = calcPortfolioSummary(shortMarginCall, 'avg', '2026-01-20');
  assert(smc.overallMaintenanceRatio < 1.3, `Expected margin call (<130%), got ${smc.overallMaintenanceRatio}`);

  // 融券回補閉合
  const sc = calcTradeFees({ type: '融券買進', price: 80, shares: 1000, shortMargin: ss.shortMargin, shortCollateral: ss.shortCollateral, interest: 150 });
  const shortClosed = {
    ...shortOpenData,
    transactions: [
      ...shortOpenData.transactions,
      { id: 's2', code: '2317', date: '2026-02-10', type: '融券買進', price: 80, shares: 1000, fee: sc.fee, tax: 0, shortMargin: ss.shortMargin, shortCollateral: ss.shortCollateral, interest: 150, netCashflow: sc.netCashflow },
    ],
  };
  const sClosedSum = calcPortfolioSummary(shortClosed, 'avg', '2026-02-15');
  assert.strictEqual(sClosedSum.holdingCount, 0);
  assert(Math.abs((sClosedSum.cashBalance - 500000) - sClosedSum.totalCombinedPnl) < 0.05, 'Short cover cashflow closure failed');
}

// 17. 多筆借款帳本（增貸依撥款日入帳、分筆餘額加總、轉貸借新還舊結清）
{
  const multiLoanData = {
    loanConfig: {
      bankDisbursement: 1000000,
      loans: [
        { id: 'loan-a', date: '2025-01-01', name: '信貸A', principal: 1000000, netCashIn: 1000000, settledLoanId: null },
        { id: 'loan-b', date: '2025-06-01', name: '增貸B', principal: 800000, netCashIn: 800000, settledLoanId: null },
      ],
    },
    monthlyPayments: [
      { id: 'p1', date: '2025-02-01', loanId: 'loan-a', amount: 15000, balance: 985000 },
      { id: 'p2', date: '2025-07-01', loanId: 'loan-a', amount: 15000, balance: 970000 },
      { id: 'p3', date: '2025-07-01', loanId: 'loan-b', amount: 12000, balance: 788000 },
    ],
    capitalFlows: [],
    stocks: [],
    transactions: [],
    dayTrades: [],
    navSnapshots: [],
  };
  const stBefore = calcLoanStateAtDate(multiLoanData, '2025-05-15');
  assert.strictEqual(stBefore.disbursedCash, 1000000, 'Before loan-b date, disbursedCash must be 1,000,000');
  assert.strictEqual(stBefore.totalLoanBalance, 985000, 'Before loan-b date, balance must be 985,000');

  const stOnDisb = calcLoanStateAtDate(multiLoanData, '2025-06-01');
  assert.strictEqual(stOnDisb.disbursedCash, 1800000, 'On loan-b date, disbursedCash must jump to 1,800,000');
  assert.strictEqual(stOnDisb.totalLoanBalance, 1785000, 'On loan-b date, balance must be 985k + 800k = 1,785k');

  const stAfter = calcLoanStateAtDate(multiLoanData, '2025-07-01');
  assert.strictEqual(stAfter.totalLoanBalance, 1758000, 'Total balance must sum both loans: 970k + 788k = 1,758k');

  // 轉貸借新還舊：貸 C 200 萬結清 A (970k)，實拿現金 = 1,030,000
  const refiData = {
    ...multiLoanData,
    loanConfig: {
      loans: [
        ...multiLoanData.loanConfig.loans,
        { id: 'loan-c', date: '2025-08-01', name: '轉貸C', principal: 2000000, netCashIn: 1030000, settledLoanId: 'loan-a' },
      ],
    },
  };
  const stRefi = calcLoanStateAtDate(refiData, '2025-08-01');
  const loanAState = stRefi.loans.find((l) => l.id === 'loan-a');
  assert.strictEqual(loanAState.isSettled, true);
  assert.strictEqual(loanAState.currentBalance, 0, 'Settled loan A balance must be 0');
  assert.strictEqual(stRefi.totalLoanBalance, 2788000, 'After refi, total balance must be B(788k) + C(2000k)');

  // 舊無日期單筆 bankDisbursement 完全相容
  assert.strictEqual(normalizeLoans({ bankDisbursement: 600000 }).length, 1);
  assert.strictEqual(calcLoanStateAtDate({ loanConfig: { bankDisbursement: 600000 }, monthlyPayments: [] }, '2020-01-01').disbursedCash, 600000);
}

// 18. 歷史配息配股推算（< exDate 持股判定、配股跨年複利滾入、二代健保、防重複）
{
  const divTestData = {
    stocks: [
      { code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1100 },
    ],
    transactions: [
      { id: 't1', code: '2330', date: '2024-01-10', type: '買進', price: 600, shares: 1000, netCashflow: -600154 },
      { id: 't2', code: '2330', date: '2024-07-10', type: '買進', price: 900, shares: 500, netCashflow: -450116 }, // 除權日當天買進不計
      { id: 't3', code: '2330', date: '2025-06-15', type: '賣出', price: 1000, shares: 100, netCashflow: 99674 }, // 除息當日賣出仍計入
      { id: 't4', code: '2330', date: '2025-07-10', type: '配息', price: 0, shares: 0, dividend: 22000, incomeTax: 464, wireFee: 10, netCashflow: 21526 }, // 已入帳防重複
    ],
  };
  const mockDivs = {
    '2330': [
      { year: '2024', CashExDividendTradingDate: '2024-07-10', CashDividendPaymentDate: '2024-08-05', CashEarningsDistribution: 4.0, StockExDividendTradingDate: '2024-07-10', StockEarningsDistribution: 1.0 }, // 1000股 -> 配息4000, 配股100股
      { year: '2025', CashExDividendTradingDate: '2025-06-15', CashDividendPaymentDate: '2025-07-10', CashEarningsDistribution: 20.0, StockEarningsDistribution: 0 }, // (1000+100+500)=1600股 -> 32000元（已入帳）
    ],
  };
  const inferred = inferHistoricalDividends(divTestData, mockDivs, { wireFee: 10, deductHealthIndiv: true, deductHealthEtf: false, todayISO: '2026-12-22' });
  const ev2024Div = inferred.find((x) => x.exDate === '2024-07-10' && x.kind === '配息');
  const ev2024Stk = inferred.find((x) => x.exDate === '2024-07-10' && x.kind === '配股');
  const ev2025Div = inferred.find((x) => x.exDate === '2025-06-15' && x.kind === '配息');
  assert(ev2024Div && ev2024Div.eligibleShares === 1000, 'Same-day buy on exDate MUST NOT qualify for dividend');
  assert.strictEqual(ev2024Div.grossDividend, 4000);
  assert.strictEqual(ev2024Div.netCashflow, 3990);
  assert(ev2024Stk && ev2024Stk.shares === 100, '1000 shares * 1.0 stock dividend / 10 must be 100 shares');
  assert(ev2025Div && ev2025Div.eligibleShares === 1600, 'Compounded bonus shares must roll into 2025 exDate (1000+100+500=1600) and same-day sell still qualifies');
  assert.strictEqual(ev2025Div.incomeTax, Math.floor(32000 * 0.0211), 'Individual dividend >= 20,000 must deduct 2.11% health fee');
  assert.strictEqual(ev2025Div.alreadyRecorded, true, 'Existing 2025 dividend tx must be flagged alreadyRecorded');
}

// 19. 台股代號 ⇄ 股名動態字典（種子查詢、FinMind 解析、緊湊序列化 round-trip）
{
  assert(getDictSize() >= 4, `Expected at least 4 seed symbols, got ${getDictSize()}`);
  const tsmc = lookupStockByCode('2330');
  assert(tsmc && tsmc.name === '台積電' && tsmc.market === 'TWSE' && tsmc.category === '個股');
  const etf = lookupStockByCode('0050');
  assert(etf && etf.category === 'ETF');

  const parsed = parseFinMindStockInfo([
    { stock_id: '2308', stock_name: '台達電', type: 'twse', industry_category: '電子零組件業' },
    { stock_id: '8069', stock_name: '元太', type: 'tpex', industry_category: '光電業' },
    { stock_id: '00878', stock_name: '國泰永續高股息', type: 'twse', industry_category: 'ETF' },
    { stock_id: '0001X', stock_name: '應過濾', type: 'twse', industry_category: '權證' },
  ]);
  assert.strictEqual(parsed.length, 3, 'Should filter out non-standard codes and keep TWSE/TPEx/ETF');
  registerDynamicStocks(parsed, true);
  const byName = lookupStockByName('台達電');
  assert(byName && byName.code === '2308' && byName.market === 'TWSE');
  const tpex = lookupStockByName('元太');
  assert(tpex && tpex.code === '8069' && tpex.market === 'TPEx');
  const etf2 = lookupStockByCode('00878');
  assert(etf2 && etf2.category === 'ETF' && etf2.market === 'TWSE');

  const compact = exportCompactDict();
  assert(compact.includes('2308|台達電|T') && compact.includes('8069|元太|O') && compact.includes('00878|國泰永續高股息|E'));
  assert(importCompactDict(compact, true) >= 7);
}

// 20. ETF 成分股權重解析與穿透集中度計算
{
  // (a) 多格式貼上解析（標題略過、序號/股數/百分比、TSV/CSV、美股、括號格式、純股名反查、單格混合、同代號累加）
  const parsed = parseEtfHoldingsText([
    '序號\t代號\t名稱\t股數\t權重',
    '1\t2330\t台積電\t120,000\t56.25%',
    '2317,鴻海,4.5',
    '聯發科(2454) 5.1%',
    'NVDA NVIDIA 3.2%',
    '2330 台積電 1.0%',
    '無效單欄行',
  ].join('\n'));
  assert.strictEqual(parsed.holdings.length, 4, `Expected 4 unique holdings, got ${parsed.holdings.length}`);
  const p2330 = parsed.holdings.find((h) => h.code === '2330');
  assert(p2330 && Math.abs(p2330.weight - 57.25) < 1e-6, 'Duplicate 2330 weights must accumulate');
  assert.strictEqual(parsed.holdings[0].code, '2330', 'Holdings must sort descending by weight');
  assert(parsed.holdings.some((h) => h.code === 'NVDA' && Math.abs(h.weight - 3.2) < 1e-6));

  // (a2) MoneyDJ 純股名（無代號）與單格混合格式解析
  registerDynamicStocks([
    { code: '2317', name: '鴻海', market: 'TWSE', category: '個股' },
    { code: '2454', name: '聯發科', market: 'TWSE', category: '個股' },
  ], true);
  const parsedDj = parseEtfHoldingsText([
    '股票名稱\t投資比例(%)\t股數',
    '台積電\t56.25\t120,000,000',
    '2317 鴻海\t4.8%\t50,000',
    '聯發科(2454)\t5.10\t12,345',
  ].join('\n'));
  assert.strictEqual(parsedDj.holdings.length, 3, `Expected 3 MoneyDJ holdings, got ${parsedDj.holdings.length}`);
  assert(parsedDj.holdings.some((h) => h.code === '2330' && Math.abs(h.weight - 56.25) < 1e-6), 'Name-only MoneyDJ row must resolve 2330 via dict');
  assert(parsedDj.holdings.some((h) => h.code === '2317' && Math.abs(h.weight - 4.8) < 1e-6), 'Combined code+name cell must parse 2317');
  assert(parsedDj.holdings.some((h) => h.code === '2454' && Math.abs(h.weight - 5.1) < 1e-6), 'Paren code in TSV cell must parse 2454');

  // (a3) 玩股網（WantGoo）單行 TSV（名稱 空白 代號 + 4 位整數股價）與雙行換行格式解析
  const parsedWg = parseEtfHoldingsText([
    '股票名稱\t股價\t漲跌\t漲跌幅\t持有股數\t股數增減\t市值(億)\t權重\t自選',
    '台積電 2330\t1085\t+15\t+1.40%\t12,345,000\t+100,000\t281,340.50\t18.24%',
    '奇鋐 3017\t680.50\t-12.50\t-1.80%\t1,200,000\t-50,000\t2,500.12\t8.01%',
    '輝達 NVDA\t135.2\t+2.1\t+1.58%\t500,000\t+10,000\t21,000.00\t5.50%',
    '測試主動ETF 00999A\t12.35\t+0.15\t+1.23%\t100,000\t0\t500.00\t2.10%',
  ].join('\n'));
  assert.strictEqual(parsedWg.holdings.length, 4, `Expected 4 WantGoo holdings, got ${parsedWg.holdings.length}`);
  assert.strictEqual(parsedWg.skippedLines, 1, `Expected only header skipped, got ${parsedWg.skippedLines}`);
  assert(parsedWg.holdings.some((h) => h.code === '2330' && h.name === '台積電' && Math.abs(h.weight - 18.24) < 1e-6), 'WantGoo row must not confuse 4-digit price 1085 with stock code');
  assert(parsedWg.holdings.some((h) => h.code === '3017' && h.name === '奇鋐' && Math.abs(h.weight - 8.01) < 1e-6), 'WantGoo decimal price row must parse 3017');
  assert(parsedWg.holdings.some((h) => h.code === 'NVDA' && h.name === '輝達' && Math.abs(h.weight - 5.5) < 1e-6), 'WantGoo US ticker cell must parse NVDA');
  assert(parsedWg.holdings.some((h) => h.code === '00999A' && Math.abs(h.weight - 2.1) < 1e-6), 'WantGoo active ETF code 00999A must parse');

  const parsedWgWrap = parseEtfHoldingsText([
    '台積電',
    '2330\t1,085.00\t+15\t+1.40%\t12,345,000\t+100,000\t281,340.50\t18.24%',
    '測股甲',
    '9988\t50.00\t+1\t+2.04%\t100,000\t0\t10.00\t3.50%',
  ].join('\n'));
  assert.strictEqual(parsedWgWrap.holdings.length, 2, `Expected 2 wrapped WantGoo holdings, got ${parsedWgWrap.holdings.length}`);
  assert.strictEqual(parsedWgWrap.skippedLines, 0, `Wrapped name lines must not count as skipped, got ${parsedWgWrap.skippedLines}`);
  assert(parsedWgWrap.holdings.some((h) => h.code === '2330' && h.name === '台積電' && Math.abs(h.weight - 18.24) < 1e-6));
  assert(parsedWgWrap.holdings.some((h) => h.code === '9988' && h.name === '測股甲' && Math.abs(h.weight - 3.5) < 1e-6), 'Wrapped unknown stock name must carry over from pendingName');

  // 實測 3 行格式（股名 \n 代號 \n 數據列），不可將 4 位數股價 2175 誤判為股票代號
  const parsedWg3Line = parseEtfHoldingsText([
    '台積電',
    '2330',
    '2175\t35\t1.64%\t687,754,156\t+139,843\t564,028.94\t59.71%',
    '測股甲',
    '9988',
    '--\t--\t--\t100,000\t--\t--\t3.50%',
  ].join('\n'));
  assert.strictEqual(parsedWg3Line.holdings.length, 2, `Expected 2 3-line WantGoo holdings, got ${parsedWg3Line.holdings.length}`);
  assert.strictEqual(parsedWg3Line.skippedLines, 0, `3-line WantGoo format must not skip lines, got ${parsedWg3Line.skippedLines}`);
  assert(parsedWg3Line.holdings.some((h) => h.code === '2330' && h.name === '台積電' && Math.abs(h.weight - 59.71) < 1e-6), '3-line format must keep 2330/台積電 and not misread 2175');
  assert(parsedWg3Line.holdings.some((h) => h.code === '9988' && h.name === '測股甲' && Math.abs(h.weight - 3.5) < 1e-6), '3-line format with -- placeholders must parse 9988');

  // 2 行格式（單獨代號 + 純數據列）自動由字典補回股名
  const parsedWg2LineCode = parseEtfHoldingsText([
    '2330',
    '2175\t35\t1.64%\t687,754,156\t+139,843\t564,028.94\t59.71%',
  ].join('\n'));
  assert.strictEqual(parsedWg2LineCode.holdings.length, 1);
  assert.strictEqual(parsedWg2LineCode.skippedLines, 0);
  assert(parsedWg2LineCode.holdings[0].code === '2330' && parsedWg2LineCode.holdings[0].name === '台積電' && Math.abs(parsedWg2LineCode.holdings[0].weight - 59.71) < 1e-6);

  // 無空白中文＋代號單格格式（如「台積電2330」）
  const parsedWgNoSpace = parseEtfHoldingsText('台積電2330\t2175\t35\t1.64%\t687,754,156\t+139,843\t564,028.94\t59.71%');
  assert.strictEqual(parsedWgNoSpace.holdings.length, 1);
  assert.strictEqual(parsedWgNoSpace.skippedLines, 0);
  assert(parsedWgNoSpace.holdings[0].code === '2330' && parsedWgNoSpace.holdings[0].name === '台積電' && Math.abs(parsedWgNoSpace.holdings[0].weight - 59.71) < 1e-6);

  // (b) 未自訂時不內建任何基準權重，維持未展開單檔判斷
  assert.strictEqual(getEffectiveEtfHoldings('0050', {}), null, 'No builtin ETF holdings should exist');
  const mixHoldings = [
    { code: '2330', name: '台積電', category: '個股', marketValue: 150000 },
    { code: '0050', name: '元大台灣50', category: 'ETF', marketValue: 300000 },
    { code: '2412', name: '中華電', category: '個股', marketValue: 550000 },
  ];
  const ltNoCustom = computeLookthroughExposure(mixHoldings, {}, 0.25);
  assert(ltNoCustom.unexpandedEtfs.some((e) => e.code === '0050'), 'Unconfigured ETF must be tracked in unexpandedEtfs');
  assert(ltNoCustom.heavyItems.some((e) => e.code === '0050' && e.isUnexpandedEtf), 'Unconfigured ETF > 25% must warn as unexpanded');

  // (c) 使用者貼上自訂權重：直接持有台積電 15% + 0050（30%，內含 56% 台積電 = 16.8%）-> 31.8% 觸發集中提醒
  const mixCustom = {
    '0050': { updatedAt: '2026-12-23', holdings: [{ code: '2330', name: '台積電', weight: 56 }, { code: '2454', name: '聯發科', weight: 5 }] },
  };
  const ltMix = computeLookthroughExposure(mixHoldings, mixCustom, 0.25);
  const tsmcExp = ltMix.entries.find((e) => e.code === '2330');
  assert(tsmcExp && Math.abs(tsmcExp.totalValue - (150000 + 300000 * 0.56)) < 1, 'Lookthrough must combine direct + ETF 2330 exposure');
  assert(ltMix.heavyItems.some((e) => e.code === '2330'), 'Combined 2330 > 25% must trigger heavy warning');
  assert(!ltMix.heavyItems.some((e) => e.code === '0050'), 'Expanded ETF 0050 itself must not trigger standalone heavy warning');
  const pieSum = ltMix.pieItems.reduce((s, p) => s + p.value, 0);
  assert(Math.abs(pieSum - ltMix.totalStockValue) < 1, 'pieItems sum must equal totalStockValue');

  // (d) 分散型高股息 ETF（0056 佔 60%）穿透後各成分股皆 < 25%，不應誤報集中警告
  const divEtfHoldings = [
    { code: '0056', name: '元大高股息', category: 'ETF', marketValue: 600000 },
    { code: '2412', name: '中華電', category: '個股', marketValue: 200000 },
    { code: '2886', name: '兆豐金', category: '個股', marketValue: 200000 },
  ];
  const divCustom = {
    '0056': {
      updatedAt: '2026-12-23',
      holdings: [
        { code: '2303', name: '聯電', weight: 5 },
        { code: '3231', name: '緯創', weight: 4.5 },
        { code: '2382', name: '廣達', weight: 4 },
      ],
    },
  };
  const ltDiv = computeLookthroughExposure(divEtfHoldings, divCustom, 0.25);
  assert.strictEqual(ltDiv.heavyItems.length, 0, 'Diversified 0056 at 60% must not trigger concentration warning after lookthrough');

  // (e) 權重超過 100% 自動縮放 + 未設定 ETF 維持單檔判斷
  const customMap = {
    '0050': { updatedAt: '2026-12-23', holdings: [{ code: '2330', name: '台積電', weight: 80 }, { code: '2317', name: '鴻海', weight: 40 }] },
  };
  assert.strictEqual(getEffectiveEtfHoldings('0050', customMap).source, 'custom');
  const ltCustom = computeLookthroughExposure([
    { code: '0050', name: '元大台灣50', category: 'ETF', marketValue: 500000 },
    { code: '00999', name: '未設ETF', category: 'ETF', marketValue: 500000 },
  ], customMap, 0.25);
  const c2330 = ltCustom.entries.find((e) => e.code === '2330');
  assert(Math.abs(c2330.totalValue - 500000 * (80 / 120)) < 1, 'Weights > 100% must scale down proportionally');
  assert(ltCustom.unexpandedEtfs.some((e) => e.code === '00999'), 'Unknown ETF must be tracked in unexpandedEtfs');
  assert(ltCustom.heavyItems.some((e) => e.code === '00999' && e.isUnexpandedEtf), 'Unknown ETF > 25% must still warn as unexpanded');
}

// 21. 當沖時間範圍篩選與月／年損益趨勢序列
{
  const sampleDts = [
    { id: 'd1', date: '2025-11-10', code: '2330', name: '台積電', netPnl: 3000 },
    { id: 'd2', date: '2025-11-20', code: '2317', name: '鴻海', netPnl: -1000 },
    { id: 'd3', date: '2026-01-05', code: '2330', name: '台積電', netPnl: 5000 },
  ];

  // 起日、迄日、起迄反序自動交換、複合關鍵字篩選
  assert.strictEqual(filterDayTradesByRange(sampleDts, { from: '2026-01-01' }).length, 1);
  assert.strictEqual(filterDayTradesByRange(sampleDts, { to: '2025-11-15' }).length, 1);
  assert.strictEqual(filterDayTradesByRange(sampleDts, { from: '2025-11-25', to: '2025-11-01' }).length, 2, 'Reversed from/to must auto-swap');
  assert.strictEqual(filterDayTradesByRange(sampleDts, { from: '2025-11-01', to: '2025-12-31', query: '鴻海' }).length, 1);

  // 按月份（補齊空白月 2025-12）與累計損益、勝率
  const mSeries = calcDayTradePeriodSeries(sampleDts, { period: 'month', fillEmpty: true });
  assert.deepStrictEqual(mSeries.labels, ['2025-11', '2025-12', '2026-01']);
  assert.deepStrictEqual(mSeries.netPnls, [2000, 0, 5000]);
  assert.deepStrictEqual(mSeries.cumPnls, [2000, 2000, 7000]);
  assert.deepStrictEqual(mSeries.counts, [2, 0, 1]);
  assert.deepStrictEqual(mSeries.winRates, [50, null, 100]);

  // 按年度
  const ySeries = calcDayTradePeriodSeries(sampleDts, { period: 'year', fillEmpty: true });
  assert.deepStrictEqual(ySeries.labels, ['2025', '2026']);
  assert.deepStrictEqual(ySeries.netPnls, [2000, 5000]);
  assert.deepStrictEqual(ySeries.cumPnls, [2000, 7000]);
  assert.deepStrictEqual(ySeries.counts, [2, 1]);
}

// 22. 跨平台匯出與還原往返（.xlsx/.ods 多工作表自動選中、twstock_full_v2、notes_import CSV/XLSX/ODS、合併去重、Markdown 報告）
{
  // 22a. buildTxSignature 一致性（含配息金額）
  const divTxA = { date: '2026-07-01', code: '2330', type: '配息', price: 0, shares: 0, netCashflow: 4500, dividend: 4510 };
  const divTxB = { date: '2026-07-01', code: '2330', type: '配息', price: 0, shares: 0, netCashflow: 4500, dividend: 4600 };
  assert.strictEqual(buildImportTxSignature(divTxA), buildRestoreTxSignature(divTxA));
  assert.notStrictEqual(buildRestoreTxSignature(divTxA), buildRestoreTxSignature(divTxB), 'Different dividend amounts must produce distinct signatures');

  // 建立 mock Vault 與下載攔截器
  const memVault = new Map();
  const prevVault = globalThis.TWStockVault;
  const prevXlsx = globalThis.XLSX;
  const prevDoc = globalThis.document;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;
  const downloads = [];

  globalThis.XLSX = XLSX;
  globalThis.TWStockVault = {
    isUnlocked: () => true,
    getItem: (k) => (memVault.has(k) ? memVault.get(k) : null),
    setItem: (k, v) => memVault.set(k, String(v)),
    removeItem: (k) => memVault.delete(k),
    markBackupCompleted: () => {},
  };
  globalThis.document = {
    createElement: () => ({ href: '', download: '', click() {}, remove() {} }),
    body: { appendChild() {} },
  };
  URL.createObjectURL = (blob) => {
    downloads.push(blob);
    return 'blob:mock';
  };
  URL.revokeObjectURL = () => {};

  try {
    const richPortfolio = {
      version: '1.0.0',
      data: {
        loanConfig: {
          bankDisbursement: 1000000,
          loans: [
            { id: 'loan-1', date: '2025-01-10', name: '信貸一號', principal: 1000000, netCashIn: 1000000, note: '測試借款' },
          ],
        },
        monthlyPayments: [
          { id: 'mp-1', date: '2025-02-10', loanId: 'loan-1', amount: 15000, balance: 985000 },
        ],
        capitalFlows: [
          { id: 'cf-1', date: '2025-03-01', type: '入金', amount: 200000, note: '自有增資' },
        ],
        etfHoldings: {
          '0050': { updatedAt: '2026-01-01', holdings: [{ code: '2330', name: '台積電', weight: 56 }] },
        },
        stocks: [
          { code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1050 },
          { code: '0050', name: '元大台灣50', category: 'ETF', market: 'TWSE', currentPrice: 195 },
        ],
        transactions: [
          { id: 'tx-1', date: '2026-01-05', code: '2330', name: '台積電', category: '個股', market: 'TWSE', type: '買進', price: 1000, shares: 1000, discount: 0.18, minFee: 20, fee: 257, tax: 0, netCashflow: -1000257 },
          { id: 'tx-2', date: '2026-02-10', code: '0050', name: '元大台灣50', category: 'ETF', market: 'TWSE', type: '買進', price: 190, shares: 1000, discount: 0.18, minFee: 20, fee: 49, tax: 0, netCashflow: -190049 },
        ],
        dayTrades: [
          { id: 'dt-1', date: '2026-02-15', code: '2330', name: '台積電', netPnl: 3200, linkedToLedger: false, note: '早盤當沖' },
        ],
        navSnapshots: [
          { date: '2026-02-20', totalNav: 1250000, weeklyDelta: 15000, source: 'auto' },
        ],
      },
    };
    const richNotes = {
      '2330': {
        name: '台積電',
        targetPrice: 1250,
        stopLossPrice: 920,
        thesis: '先進製程領先',
        outlook: 'AI 需求強勁',
        catalysts: '2nm 量產',
        risks: '地緣政治',
        finAi: { summary: '毛利率維持高檔', updatedAt: '2026-02-20' },
        updatedAt: '2026-02-20',
      },
    };
    const richManualFin = {
      '2330': [{ period: '2025Q4', eps: 14.5, grossMargin: 59.0, opMargin: 49.0, netMargin: 43.0, roe: 32.0, revenue: 868460, note: '財報亮眼' }],
    };
    memVault.set(PORTFOLIO_KEY, JSON.stringify(richPortfolio));
    memVault.set(NOTES_KEY, JSON.stringify(richNotes));
    memVault.set(MANUAL_FIN_KEY, JSON.stringify(richManualFin));
    memVault.set(WATCHLIST_KEY, JSON.stringify(['2330', '2454']));

    // 22b. buildPortfolioWorkbook (.xlsx & .ods) 多工作表生成與 readUploadedTabularFile 自動選表
    const wb = buildPortfolioWorkbook({ scope: 'all', includePerStockSheets: true });
    for (const expectedSheet of ['資產總覽', '持股總表', '交易明細', '當沖紀錄', '淨值快照', '研究筆記', '自選清單', '借款帳本', '每月繳款', '資金進出', '手動季報', 'ETF成分透視', '2330台積電']) {
      assert(wb.SheetNames.includes(expectedSheet), `Workbook must contain sheet "${expectedSheet}", got: ${wb.SheetNames.join(', ')}`);
    }

    for (const ext of ['xlsx', 'ods']) {
      const buf = XLSX.write(wb, { type: 'array', bookType: ext });
      const fakeFile = { name: `export_test.${ext}`, arrayBuffer: async () => buf };

      const txRead = await readUploadedTabularFile(fakeFile, { mode: 'tx' });
      assert.strictEqual(txRead.sheetName, '交易明細', `${ext} mode=tx must auto-select 交易明細`);
      const txParsed = parseBatchTransactionsRows(txRead.data, [], []);
      assert.strictEqual(txParsed.errors.length, 0, `${ext} tx parse errors: ${JSON.stringify(txParsed.errors)}`);
      assert.strictEqual(txParsed.validRows.length, 2);

      const dtRead = await readUploadedTabularFile(fakeFile, { mode: 'dt' });
      assert.strictEqual(dtRead.sheetName, '當沖紀錄', `${ext} mode=dt must auto-select 當沖紀錄`);
      const dtParsed = parseBatchDayTradeRows(dtRead.data, [], []);
      assert.strictEqual(dtParsed.errors.length, 0, `${ext} dt parse errors: ${JSON.stringify(dtParsed.errors)}`);
      assert.strictEqual(dtParsed.validRows.length, 1);
      assert.strictEqual(dtParsed.validRows[0].dayTrade.netPnl, 3200);

      // 試算表透過 parseIncomingRestoreFile 還原研究筆記與自選清單
      const notesRestored = await parseIncomingRestoreFile(fakeFile);
      assert.strictEqual(notesRestored.kind, 'notes_import');
      assert.strictEqual(notesRestored.notes['2330'].targetPrice, 1250);
      assert(notesRestored.watchlist.includes('2330') && notesRestored.watchlist.includes('2454'));
    }

    // 22c. twstock_full_v2 JSON 匯出 -> readUploadedTabularFile & parseIncomingRestoreFile
    downloads.length = 0;
    exportVaultJsonBackup({ scope: 'all' });
    const fullJsonText = await downloads[0].text();
    const fullJsonFile = { name: 'backup_v2.json', text: async () => fullJsonText, arrayBuffer: async () => Buffer.from(fullJsonText, 'utf8') };

    const jsonTabTx = await readUploadedTabularFile(fullJsonFile, { mode: 'tx' });
    assert.strictEqual(jsonTabTx.kind, 'json');
    assert.strictEqual(jsonTabTx.data.length, 2, 'twstock_full_v2 JSON mode=tx must extract data.transactions');
    const jsonTabDt = await readUploadedTabularFile(fullJsonFile, { mode: 'dt' });
    assert.strictEqual(jsonTabDt.kind, 'json');
    assert.strictEqual(jsonTabDt.data.length, 1, 'twstock_full_v2 JSON mode=dt must extract data.dayTrades');

    // 22d. 研究筆記 CSV 往返 + 交易 CSV 誤上傳防呆提示
    downloads.length = 0;
    exportVaultNotesCsv({ scope: 'all' });
    const notesCsvBytes = new Uint8Array(await downloads[0].arrayBuffer());
    assert.strictEqual(notesCsvBytes[0], 0xEF, 'Notes CSV must include UTF-8 BOM (EF)');
    assert.strictEqual(notesCsvBytes[1], 0xBB, 'Notes CSV must include UTF-8 BOM (BB)');
    assert.strictEqual(notesCsvBytes[2], 0xBF, 'Notes CSV must include UTF-8 BOM (BF)');
    const notesCsvParsed = await parseIncomingRestoreFile({
      name: 'notes.csv',
      arrayBuffer: async () => notesCsvBytes.buffer,
    });
    assert.strictEqual(notesCsvParsed.kind, 'notes_import');
    assert.strictEqual(notesCsvParsed.notes['2330'].thesis, '先進製程領先');
    assert(notesCsvParsed.watchlist.includes('2330'));

    downloads.length = 0;
    exportVaultTransactionsCsv({ scope: 'all' });
    const txCsvText = await downloads[0].text();
    let txCsvErr = '';
    try {
      await parseIncomingRestoreFile({ name: 'tx.csv', arrayBuffer: async () => Buffer.from(txCsvText, 'utf8') });
    } catch (err) {
      txCsvErr = err.message || '';
    }
    assert(txCsvErr.includes('批次匯入'), `Transaction CSV in restore modal must redirect to batch import, got: ${txCsvErr}`);

    // 22e. Markdown 報告內容驗證
    downloads.length = 0;
    const mdRes = exportVaultMarkdownReport({ scope: 'all' });
    const mdText = await downloads[0].text();
    assert.strictEqual(mdRes.stocksCount, 2);
    assert(mdText.includes('# 台股資產與研究筆記報告'));
    assert(mdText.includes('## 資產總覽') && mdText.includes('## 持股總表') && mdText.includes('## 自選清單') && mdText.includes('## 研究筆記'));
    assert(mdText.includes('### 2330 台積電') && mdText.includes('先進製程領先') && mdText.includes('毛利率維持高檔'));

    // 22f. 合併模式不漏借款 / 繳款 / 資金進出 / etfHoldings 且正確去重
    const incomingBackup = await parseIncomingRestoreFile({
      name: 'incoming_v2.json',
      arrayBuffer: async () => Buffer.from(JSON.stringify({
        format: 'twstock_full_v2',
        data: {
          loanConfig: {
            bankDisbursement: 1500000,
            loans: [
              { id: 'loan-1', date: '2025-01-10', name: '信貸一號', principal: 1000000, netCashIn: 1000000 }, // 重複 id
              { id: 'loan-2', date: '2026-01-15', name: '增貸二號', principal: 500000, netCashIn: 500000 },  // 新增
            ],
          },
          monthlyPayments: [
            { id: 'mp-1', date: '2025-02-10', loanId: 'loan-1', amount: 15000, balance: 985000 }, // 重複
            { id: 'mp-2', date: '2026-02-15', loanId: 'loan-2', amount: 8000, balance: 492000 },  // 新增
          ],
          capitalFlows: [
            { id: 'cf-1', date: '2025-03-01', type: '入金', amount: 200000, note: '自有增資' }, // 重複
            { id: 'cf-2', date: '2026-02-01', type: '入金', amount: 100000, note: '年終加碼' }, // 新增
          ],
          etfHoldings: {
            '0056': { updatedAt: '2026-02-01', holdings: [{ code: '2303', name: '聯電', weight: 5 }] },
          },
          stocks: [{ code: '2454', name: '聯發科', category: '個股', market: 'TWSE', currentPrice: 1300 }],
          transactions: [
            { id: 'tx-1-dup', date: '2026-01-05', code: '2330', type: '買進', price: 1000, shares: 1000, netCashflow: -1000257 }, // 重複簽名
            { id: 'tx-3', date: '2026-02-25', code: '2454', type: '買進', price: 1300, shares: 100, netCashflow: -130033 }, // 新增
          ],
          dayTrades: [],
          navSnapshots: [],
        },
        notes: { '2454': { name: '聯發科', thesis: '旗艦晶片' } },
        watchlist: ['2317'],
      }), 'utf8'),
    });
    const diff = analyzeBackupRestoreDiff(incomingBackup);
    assert.strictEqual(diff.diff.duplicateTx, 1);
    assert.strictEqual(diff.diff.newTx, 1);
    applyBackupRestore(incomingBackup, 'skip');

    const mergedPayload = JSON.parse(memVault.get(PORTFOLIO_KEY));
    assert.strictEqual(mergedPayload.data.loanConfig.loans.length, 2, 'Merge must dedupe existing loan and add new loan');
    assert.strictEqual(mergedPayload.data.monthlyPayments.length, 2, 'Merge must dedupe existing payment and add new payment');
    assert.strictEqual(mergedPayload.data.capitalFlows.length, 2, 'Merge must dedupe existing capital flow and add new flow');
    assert(mergedPayload.data.etfHoldings['0050'] && mergedPayload.data.etfHoldings['0056'], 'Merge must combine etfHoldings keys');
    assert.strictEqual(mergedPayload.data.transactions.length, 3, 'Merge skip must keep 2 existing + 1 new tx');

    // notes_import 合併保留既有筆記並新增新筆記
    const notesDiff = analyzeBackupRestoreDiff({ kind: 'notes_import', notes: { '2330': { targetPrice: 1300 }, '2317': { thesis: 'AI伺服器' } }, watchlist: ['2330', '2382'] });
    assert.strictEqual(notesDiff.diff.existingNotes, 1);
    assert.strictEqual(notesDiff.diff.newNotes, 1);
    assert.strictEqual(notesDiff.diff.newWatchlist, 1);
    applyBackupRestore({ kind: 'notes_import', notes: { '2330': { targetPrice: 1300 }, '2317': { thesis: 'AI伺服器' } }, watchlist: ['2330', '2382'] }, 'skip');
    const afterNotes = JSON.parse(memVault.get(NOTES_KEY));
    assert.strictEqual(afterNotes['2330'].targetPrice, 1300);
    assert.strictEqual(afterNotes['2330'].thesis, '先進製程領先', 'notes_import merge must preserve untouched fields of existing note');
    assert.strictEqual(afterNotes['2317'].thesis, 'AI伺服器');
    const afterWatch = JSON.parse(memVault.get(WATCHLIST_KEY));
    assert(afterWatch.includes('2382') && afterWatch.includes('2330'));

    // 22g. 空金庫還原含同日同價同股數的合法多筆成交 / 當沖 / 資金進出不可自我去重
    const sameTx1 = { id: 'tx-same-1', date: '2026-08-10', code: '2330', type: '賣出', price: 1000, shares: 1000, netCashflow: 996716 };
    const sameTx2 = { id: 'tx-same-2', date: '2026-08-10', code: '2330', type: '賣出', price: 1000, shares: 1000, netCashflow: 996716 };
    const sameDt1 = { id: 'dt-same-1', date: '2026-08-10', code: '2330', name: '台積電', netPnl: 2500 };
    const sameDt2 = { id: 'dt-same-2', date: '2026-08-10', code: '2330', name: '台積電', netPnl: 2500 };
    const sameCf1 = { id: 'cf-same-1', date: '2026-08-10', type: '入金', amount: 50000, note: '定期投入' };
    const sameCf2 = { id: 'cf-same-2', date: '2026-08-10', type: '入金', amount: 50000, note: '定期投入' };
    const sameDayBackup = {
      format: 'twstock_full_v2',
      data: {
        stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000 }],
        transactions: [sameTx1, sameTx2],
        dayTrades: [sameDt1, sameDt2],
        capitalFlows: [sameCf1, sameCf2],
        monthlyPayments: [],
        navSnapshots: [],
        loanConfig: { bankDisbursement: 0, loans: [] },
      },
    };

    memVault.set(PORTFOLIO_KEY, JSON.stringify({
      version: 'v1.0.2',
      data: {
        stocks: [],
        transactions: [],
        dayTrades: [],
        capitalFlows: [],
        monthlyPayments: [],
        navSnapshots: [],
        loanConfig: { bankDisbursement: 0, loans: [] },
      },
    }));

    const diff22g = analyzeBackupRestoreDiff(sameDayBackup);
    assert.strictEqual(diff22g.diff.newTx, 2, '22g: empty vault must treat both identical same-day txs as new');
    assert.strictEqual(diff22g.diff.duplicateTx, 0, '22g: empty vault must have 0 duplicate txs');
    applyBackupRestore(sameDayBackup, 'skip');
    const after22g = JSON.parse(memVault.get(PORTFOLIO_KEY));
    assert.strictEqual(after22g.data.transactions.length, 2, '22g: both identical same-day txs must be restored');
    assert.strictEqual(after22g.data.dayTrades.length, 2, '22g: both identical same-day dayTrades must be restored');
    assert.strictEqual(after22g.data.capitalFlows.length, 2, '22g: both identical same-day capitalFlows must be restored');

    // 22h. 部分遺失帳務自我修復（刻意反轉順序 [tx-same-2, tx-same-1]）
    memVault.set(PORTFOLIO_KEY, JSON.stringify({
      version: 'v1.0.2',
      data: {
        stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000 }],
        transactions: [sameTx1],
        dayTrades: [],
        capitalFlows: [],
        monthlyPayments: [],
        navSnapshots: [],
        loanConfig: { bankDisbursement: 0, loans: [] },
      },
    }));
    const reversedIncoming = {
      format: 'twstock_full_v2',
      data: {
        ...sameDayBackup.data,
        transactions: [sameTx2, sameTx1],
      },
    };
    const diff22h = analyzeBackupRestoreDiff(reversedIncoming);
    assert.strictEqual(diff22h.diff.newTx, 1, '22h: partial ledger must detect exactly 1 missing identical tx');
    assert.strictEqual(diff22h.diff.duplicateTx, 1, '22h: partial ledger must detect exactly 1 existing tx');
    applyBackupRestore(reversedIncoming, 'skip');
    const after22h = JSON.parse(memVault.get(PORTFOLIO_KEY));
    assert.strictEqual(after22h.data.transactions.length, 2, '22h: merged ledger must have 2 txs');
    const ids22h = new Set(after22h.data.transactions.map((t) => t.id));
    assert(ids22h.has('tx-same-1') && ids22h.has('tx-same-2'), '22h: ID-first matching must preserve distinct IDs without duplicating tx-same-1');

    // 22i. 冪等重匯（兩筆皆已存在）
    const diff22i = analyzeBackupRestoreDiff(sameDayBackup);
    assert.strictEqual(diff22i.diff.newTx, 0, '22i: re-import must have 0 new txs');
    assert.strictEqual(diff22i.diff.duplicateTx, 2, '22i: re-import must flag both existing txs as duplicates');
    applyBackupRestore(sameDayBackup, 'skip');
    const after22i = JSON.parse(memVault.get(PORTFOLIO_KEY));
    assert.strictEqual(after22i.data.transactions.length, 2, '22i: re-import must remain idempotent');
  } finally {
    globalThis.TWStockVault = prevVault;
    globalThis.XLSX = prevXlsx;
    globalThis.document = prevDoc;
    URL.createObjectURL = prevCreateObjectURL;
    URL.revokeObjectURL = prevRevokeObjectURL;
  }
}

// ---------- 行情同步管理（createPricesManager）：forceSnapshot / 融券空單 / 併發排隊 / warnOnFail ----------
{
  const todayIso = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const toasts = [];
  let appData = {
    stocks: [
      { code: '2330', name: '台積電', market: 'TWSE', category: '個股', currentPrice: 1200, prevClose: 1180, prevCloseDate: todayIso },
    ],
    transactions: [],
    navSnapshots: [{ date: todayIso, totalNav: 1200000, source: 'auto_price' }],
  };
  let summary = {
    totalNav: 2400000,
    stockMetrics: [{ code: '2330', shares: 2000, shortShares: 0, hasPosition: true }],
  };
  let snapshotCalls = 0;
  let saveCalls = 0;
  let renderCalls = 0;

  const makeMockCtx = (priceFetchers) => ({
    getAppData: () => appData,
    getLatestSummary: () => summary,
    getVault: () => ({ isUnlocked: () => true }),
    fmtInt: (v) => String(Math.round(v)),
    fmtSigned: (v) => String(Math.round(v)),
    showToast: (msg, type) => toasts.push({ msg, type }),
    saveState: () => { saveCalls++; },
    recomputeAndRenderAll: () => { renderCalls++; },
    writeVaultJsonSafe: () => {},
    switchTab: () => {},
    storage: {
      upsertTodayNavSnapshotData: (src) => {
        snapshotCalls++;
        const snap = { date: todayIso, totalNav: summary.totalNav, source: src };
        const idx = appData.navSnapshots.findIndex((x) => x.date === todayIso);
        if (idx !== -1) appData.navSnapshots[idx] = snap;
        else appData.navSnapshots.push(snap);
        return { snap, today: todayIso, existed: idx !== -1, summary };
      },
    },
    priceFetchers,
  });

  // 1) 同價且今日已有快照時，forceSnapshot: true 仍須更新今日快照
  const pmForce = createPricesManager(
    makeMockCtx({
      cnyes: async () => ({
        map: new Map([['2330', 1200]]),
        prevMap: new Map([['2330', 1180]]),
        channel: 'mock',
      }),
      twseMis: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      yahoo: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      fetchJsonDirectWithValidator: async () => { throw new Error('offline'); },
    })
  );
  const resNoForce = await pmForce.handleFetchLatestPrices({ auto: true, forceSnapshot: false });
  assert.strictEqual(resNoForce.snapshotted, false, 'auto fetch with unchanged price and existing today snap must skip snapshot');
  assert.strictEqual(snapshotCalls, 0);

  const resForce = await pmForce.handleFetchLatestPrices({ auto: true, forceSnapshot: true });
  assert.strictEqual(resForce.snapshotted, true, 'forceSnapshot must refresh today snapshot even when price unchanged');
  assert.strictEqual(snapshotCalls, 1);
  assert.strictEqual(appData.navSnapshots[0].totalNav, 2400000);

  // 2) 融券空單標的（shares=0, shortShares>0, hasPosition=true）必須納入自動抓價
  appData.stocks.push({ code: '8069', name: '元太', market: 'TPEx', category: '個股', currentPrice: 200 });
  summary = {
    totalNav: 2500000,
    stockMetrics: [
      { code: '8069', shares: 0, shortShares: 1000, hasPosition: true },
    ],
  };
  let shortFetchedCodes = [];
  const pmShort = createPricesManager(
    makeMockCtx({
      cnyes: async (stocks) => {
        shortFetchedCodes = stocks.map((s) => s.code);
        return { map: new Map([['8069', 215]]), prevMap: new Map([['8069', 205]]), channel: 'mock' };
      },
      twseMis: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      yahoo: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      fetchJsonDirectWithValidator: async () => { throw new Error('offline'); },
    })
  );
  const resShort = await pmShort.handleFetchLatestPrices({ auto: true, forceSnapshot: true });
  assert.deepStrictEqual(shortFetchedCodes, ['8069'], 'Short-only position must be included in auto price fetch');
  assert.strictEqual(resShort.updated, 1);
  assert.strictEqual(appData.stocks.find((s) => s.code === '8069').currentPrice, 215);

  // 3) 併發排隊防吃單：第一輪未完成時新加入標的並再呼叫一次，第二輪必補抓新標的
  appData.stocks = [{ code: '2330', name: '台積電', market: 'TWSE', category: '個股', currentPrice: 1000 }];
  summary = { totalNav: 1000000, stockMetrics: [{ code: '2330', shares: 1000, shortShares: 0, hasPosition: true }] };
  let callCount = 0;
  let releaseFirst;
  const firstStarted = new Promise((r) => { releaseFirst = r; });
  let resolveFirst;
  const firstGate = new Promise((r) => { resolveFirst = r; });
  const pmQueue = createPricesManager(
    makeMockCtx({
      cnyes: async (stocks) => {
        callCount++;
        const codes = stocks.map((s) => s.code);
        if (callCount === 1) {
          releaseFirst();
          await firstGate;
        }
        const m = new Map();
        const pm = new Map();
        if (codes.includes('2330')) { m.set('2330', 1230); pm.set('2330', 1210); }
        if (codes.includes('2454')) { m.set('2454', 1450); pm.set('2454', 1420); }
        return { map: m, prevMap: pm, channel: 'mock' };
      },
      twseMis: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      yahoo: async () => ({ map: new Map(), prevMap: new Map(), channel: 'mock' }),
      fetchJsonDirectWithValidator: async () => { throw new Error('offline'); },
    })
  );
  const p1 = pmQueue.handleFetchLatestPrices({ auto: true, forceSnapshot: false });
  await firstStarted;
  // 模擬第一輪進行期間批次匯入新標的 2454
  appData.stocks.push({ code: '2454', name: '聯發科', market: 'TWSE', category: '個股', currentPrice: 1300 });
  summary = {
    totalNav: 2680000,
    stockMetrics: [
      { code: '2330', shares: 1000, shortShares: 0, hasPosition: true },
      { code: '2454', shares: 1000, shortShares: 0, hasPosition: true },
    ],
  };
  const p2 = pmQueue.handleFetchLatestPrices({ auto: true, forceSnapshot: true });
  assert.strictEqual(pmQueue.isFetching(), true);
  resolveFirst();
  await Promise.all([p1, p2]);
  assert.strictEqual(callCount, 2, 'Queued price fetch must execute a second round instead of being dropped');
  assert.strictEqual(appData.stocks.find((s) => s.code === '2454').currentPrice, 1450);
  assert.strictEqual(pmQueue.isFetching(), false);

  // 4) 全敗且 auto: true, warnOnFail: true 時必須彈出 warn toast
  toasts.length = 0;
  const pmFail = createPricesManager(
    makeMockCtx({
      cnyes: async () => { throw new Error('network down'); },
      twseMis: async () => { throw new Error('network down'); },
      yahoo: async () => { throw new Error('network down'); },
      fetchJsonDirectWithValidator: async () => { throw new Error('network down'); },
    })
  );
  const resFail = await pmFail.handleFetchLatestPrices({ auto: true, forceSnapshot: true, warnOnFail: true });
  assert.strictEqual(resFail.failed, true);
  assert(toasts.some((t) => t.type === 'warn' && t.msg.includes('即時行情更新失敗')), `Expected warnOnFail toast, got: ${JSON.stringify(toasts)}`);
  assert(saveCalls >= 1 && renderCalls >= 1);
}

// 24. 融資利息與 AVG / FIFO 成本法解耦、部分償還／賣出沖銷與跨年度計息驗證
{
  // (a) 多筆不同日期、不同買價、不同利率融資買進 + 部分賣出沖銷：AVG 與 FIFO 利息、總損益、總淨值必完全一致
  const buy1 = calcTradeFees({ type: '融資買進', price: 100, shares: 1000, category: '個股', market: 'TWSE' });
  const buy2 = calcTradeFees({ type: '融資買進', price: 150, shares: 1000, category: '個股', market: 'TWSE' });
  const sellPart = calcTradeFees({ type: '融資賣出', price: 160, shares: 1000, marginLoan: 60000, interest: 1060, category: '個股' });
  const decoupledData = {
    loanConfig: { bankDisbursement: 0, loans: [] },
    monthlyPayments: [],
    capitalFlows: [{ id: 'cf-m1', date: '2025-10-01', type: '入金', amount: 500000 }],
    stocks: [{ code: '2308', name: '台達電', category: '個股', market: 'TWSE', currentPrice: 170 }],
    transactions: [
      { id: 'mb-1', code: '2308', date: '2025-10-15', type: '融資買進', price: 100, shares: 1000, fee: buy1.fee, marginLoan: 60000, marginRate: 6.45, netCashflow: buy1.netCashflow },
      { id: 'mb-2', code: '2308', date: '2026-01-20', type: '融資買進', price: 150, shares: 1000, fee: buy2.fee, marginLoan: 90000, marginRate: 6.2, netCashflow: buy2.netCashflow },
      { id: 'ms-1', code: '2308', date: '2026-02-10', type: '融資賣出', price: 160, shares: 1000, fee: sellPart.fee, tax: sellPart.tax, marginLoan: 60000, interest: 1060, netCashflow: sellPart.netCashflow },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const dAvg = calcPortfolioSummary(decoupledData, 'avg', '2026-06-20');
  const dFifo = calcPortfolioSummary(decoupledData, 'fifo', '2026-06-20');
  const sAvg = dAvg.stockMetrics[0];
  const sFifo = dFifo.stockMetrics[0];

  // 2026-01-20 -> 2026-06-20 = 151 天，僅剩第二批 90,000 @ 6.2%
  const expectedInt = Math.round(90000 * (6.2 / 100) * (151 / 365));
  assert.strictEqual(dAvg.marginInterestPolicy, MARGIN_INTEREST_LOT_POLICY);
  assert.strictEqual(sAvg.marginInterestPolicy, 'fifo');
  assert.strictEqual(sAvg.marginAccruedInterest, expectedInt, `Expected FIFO-lot interest ${expectedInt}, got ${sAvg.marginAccruedInterest}`);
  assert.strictEqual(sAvg.marginAccruedInterest, sFifo.marginAccruedInterest, 'Margin accrued interest MUST be identical in AVG and FIFO modes');
  assert.strictEqual(dAvg.totalMarginAccruedInterest, dFifo.totalMarginAccruedInterest);
  assert(Math.abs(dAvg.totalNav - dFifo.totalNav) < 0.01, 'Total NAV MUST NOT change when toggling AVG/FIFO');
  assert(Math.abs(dAvg.totalCombinedPnl - dFifo.totalCombinedPnl) < 0.01, 'Total combined PnL MUST NOT change when toggling AVG/FIFO');
  assert(Math.abs(dAvg.netProfitAfterLoan - dAvg.totalCombinedPnl) < 0.01, 'Zero-bank-loan identity must hold for AVG');
  assert(Math.abs(dFifo.netProfitAfterLoan - dFifo.totalCombinedPnl) < 0.01, 'Zero-bank-loan identity must hold for FIFO');
  assert(Math.abs(sAvg.avgCost - sFifo.avgCost) > 10, 'AVG and FIFO cost basis should still differ for cost accounting');

  // estimateMarginRepayFifo 輔助試算與批次一致
  const estRepay = estimateMarginRepayFifo(sAvg.marginLots, 500, '2026-06-20');
  assert.strictEqual(estRepay.repaidLoan, 45000);
  assert.strictEqual(estRepay.estimatedInterest, Math.round(45000 * (6.2 / 100) * (151 / 365)));
  assert.strictEqual(estRepay.lotPolicy, 'fifo');

  // (b) 部分現金償還（情境 1：shares=0 僅降本金補維持率；情境 2：指定股數轉現股）
  const partialPrincipalOnlyData = {
    loanConfig: { bankDisbursement: 0, loans: [] },
    monthlyPayments: [],
    capitalFlows: [{ id: 'cf-p1', date: '2026-01-01', type: '入金', amount: 500000 }],
    stocks: [{ code: '0050', name: '元大台灣50', category: 'ETF', market: 'TWSE', currentPrice: 240 }],
    transactions: [
      { id: 'pp-1', code: '0050', date: '2026-05-07', type: '融資買進', price: 262.5, shares: 1000, fee: 67.33, marginLoan: 157000, marginRate: 6.45, netCashflow: -105567.33 },
      { id: 'pp-2', code: '0050', date: '2026-08-18', type: '現金償還', price: 0, shares: 0, fee: 0, marginLoan: 79000, interest: 335, netCashflow: -79335 },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const ppAvg = calcPortfolioSummary(partialPrincipalOnlyData, 'avg', '2026-09-01');
  const ppFifo = calcPortfolioSummary(partialPrincipalOnlyData, 'fifo', '2026-09-01');
  const ppSt = ppAvg.stockMetrics[0];
  assert.strictEqual(ppSt.spotShares, 0, 'Principal-only partial repayment (shares=0) must NOT convert unpaid margin shares to spot');
  assert.strictEqual(ppSt.marginShares, 1000);
  assert.strictEqual(ppSt.marginLoanBalance, 78000, 'Remaining margin loan must equal 157,000 - 79,000 = 78,000');
  assert.strictEqual(ppSt.realizedTradePnl, -335, 'Paid interest must be recorded in realizedTradePnl');
  // 2026-05-07 -> 2026-09-01 = 117 天，剩餘本金 78,000
  assert.strictEqual(ppSt.marginAccruedInterest, Math.round(78000 * (6.45 / 100) * (117 / 365)));
  assert.strictEqual(ppSt.marginAccruedInterest, ppFifo.stockMetrics[0].marginAccruedInterest);
  assert(Math.abs(ppAvg.netProfitAfterLoan - ppAvg.totalCombinedPnl) < 0.01, 'Principal-only partial repayment accounting identity must hold');

  // 指定股數部分現金償還轉現股（兩批各 1000 股，現償 1000 股還 60,000）
  const partialMoveData = {
    loanConfig: { bankDisbursement: 0, loans: [] },
    monthlyPayments: [],
    capitalFlows: [{ id: 'cf-p2', date: '2025-10-01', type: '入金', amount: 500000 }],
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 170 }],
    transactions: [
      { id: 'pm-1', code: '2330', date: '2025-10-15', type: '融資買進', price: 100, shares: 1000, fee: buy1.fee, marginLoan: 60000, marginRate: 6.45, netCashflow: buy1.netCashflow },
      { id: 'pm-2', code: '2330', date: '2026-01-20', type: '融資買進', price: 150, shares: 1000, fee: buy2.fee, marginLoan: 90000, marginRate: 6.2, netCashflow: buy2.netCashflow },
      { id: 'pm-3', code: '2330', date: '2026-02-10', type: '現金償還', price: 0, shares: 1000, fee: 0, marginLoan: 60000, interest: 1060, netCashflow: -61060 },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  const pmAvg = calcPortfolioSummary(partialMoveData, 'avg', '2026-06-20');
  const pmFifo = calcPortfolioSummary(partialMoveData, 'fifo', '2026-06-20');
  assert.strictEqual(pmAvg.stockMetrics[0].spotShares, 1000);
  assert.strictEqual(pmAvg.stockMetrics[0].marginShares, 1000);
  assert.strictEqual(pmAvg.stockMetrics[0].marginLoanBalance, 90000);
  assert.strictEqual(pmAvg.stockMetrics[0].marginAccruedInterest, expectedInt);
  assert.strictEqual(pmAvg.stockMetrics[0].marginAccruedInterest, pmFifo.stockMetrics[0].marginAccruedInterest);
  assert(Math.abs(pmAvg.totalCombinedPnl - pmFifo.totalCombinedPnl) < 0.01);
  assert(Math.abs(pmAvg.netProfitAfterLoan - pmAvg.totalCombinedPnl) < 0.01);

  // (c) 跨年度（含 2024 閏年 2/29 與跨多年度）融資計息驗證
  const crossYearData = {
    loanConfig: { bankDisbursement: 0, loans: [] },
    monthlyPayments: [],
    capitalFlows: [{ id: 'cf-cy', date: '2023-10-01', type: '入金', amount: 500000 }],
    stocks: [{ code: '2454', name: '聯發科', category: '個股', market: 'TWSE', currentPrice: 200 }],
    transactions: [
      { id: 'cy-1', code: '2454', date: '2023-11-01', type: '融資買進', price: 100, shares: 1000, fee: buy1.fee, marginLoan: 100000, marginRate: 6.45, netCashflow: -40025.65 },
    ],
    dayTrades: [],
    navSnapshots: [],
  };
  // 2023-11-01 -> 2024-03-01（跨 2024 閏年 2/29）：30(Nov) + 31(Dec) + 31(Jan) + 29(Feb) = 121 天
  const cyLeapAvg = calcPortfolioSummary(crossYearData, 'avg', '2024-03-01');
  const cyLeapFifo = calcPortfolioSummary(crossYearData, 'fifo', '2024-03-01');
  const expLeapInt = Math.round(100000 * (6.45 / 100) * (121 / 365));
  assert.strictEqual(cyLeapAvg.stockMetrics[0].marginAccruedInterest, expLeapInt);
  assert.strictEqual(cyLeapAvg.stockMetrics[0].marginAccruedInterest, cyLeapFifo.stockMetrics[0].marginAccruedInterest);

  // 2023-11-01 -> 2025-11-01（跨兩年含閏年 = 366 + 365 = 731 天）
  const cyTwoYrAvg = calcPortfolioSummary(crossYearData, 'avg', '2025-11-01');
  const cyTwoYrFifo = calcPortfolioSummary(crossYearData, 'fifo', '2025-11-01');
  const expTwoYrInt = Math.round(100000 * (6.45 / 100) * (731 / 365));
  assert.strictEqual(cyTwoYrAvg.stockMetrics[0].marginAccruedInterest, expTwoYrInt);
  assert.strictEqual(cyTwoYrAvg.stockMetrics[0].marginAccruedInterest, cyTwoYrFifo.stockMetrics[0].marginAccruedInterest);

  // (d) 10 年 500 筆真實範例檔回歸對帳：AVG vs FIFO 融資利息、總淨值與總損益必完全一致且零借款恆等式成立
  const exStockMap = new Map();
  for (const tx of refTxRows) {
    if (!exStockMap.has(tx.code)) {
      exStockMap.set(tx.code, { code: tx.code, name: tx.name, category: tx.category, market: tx.market, currentPrice: tx.price || 100 });
    } else if (tx.price > 0) {
      exStockMap.get(tx.code).currentPrice = tx.price;
    }
  }
  const exPortfolio = {
    stocks: Array.from(exStockMap.values()),
    transactions: refTxRows.map((t, i) => ({ id: `ex-tx-${i}`, ...t })),
    dayTrades: refDtRows.map((d, i) => ({ id: `ex-dt-${i}`, ...d })),
    monthlyPayments: [],
    capitalFlows: [{ id: 'ex-cf-1', date: '2017-01-01', type: '入金', amount: 5000000 }],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const exAvg = calcPortfolioSummary(exPortfolio, 'avg', '2026-12-29');
  const exFifo = calcPortfolioSummary(exPortfolio, 'fifo', '2026-12-29');
  assert.strictEqual(exAvg.totalMarginAccruedInterest, exFifo.totalMarginAccruedInterest, '10-year example margin interest must match between AVG and FIFO');
  assert(Math.abs(exAvg.totalNav - exFifo.totalNav) < 0.01, '10-year example totalNav must match between AVG and FIFO');
  assert(Math.abs(exAvg.totalCombinedPnl - exFifo.totalCombinedPnl) < 0.01, '10-year example totalCombinedPnl must match between AVG and FIFO');
  assert(Math.abs(exAvg.netProfitAfterLoan - exAvg.totalCombinedPnl) < 0.01, '10-year example AVG accounting identity must close cleanly');
  assert(Math.abs(exFifo.netProfitAfterLoan - exFifo.totalCombinedPnl) < 0.01, '10-year example FIFO accounting identity must close cleanly');
}

// 25. 剩餘帳務邊界回歸驗證：獨立當沖孤兒標的、後續年份新增借款年度統計、信用未填還款額、增資日漲跌幅
{
  // (a) 不在 data.stocks 的獨立當沖（linkedToLedger: false）必須計入現金、已實現損益與淨值
  const orphanDtData = {
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000 }],
    transactions: [
      { id: 'od-1', code: '2330', name: '台積電', date: '2026-01-05', type: '買進', price: 1000, shares: 1000, netCashflow: -1000256.5 },
    ],
    dayTrades: [
      { id: 'od-dt1', date: '2026-01-10', code: '2603', name: '長榮', netPnl: 50000, linkedToLedger: false },
      { id: 'od-dt2', date: '2026-01-12', code: '', name: '未列名標的', netPnl: -8000, linkedToLedger: false },
      { id: 'od-dt3', date: '2026-01-13', code: '2609', name: '陽明', netPnl: 3000, linkedToLedger: true },
    ],
    monthlyPayments: [],
    capitalFlows: [{ id: 'od-c1', date: '2026-01-01', type: '入金', amount: 1100000 }],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const sOd = calcPortfolioSummary(orphanDtData, 'avg', '2026-01-15');
  assert.strictEqual(sOd.totalDayTradePnl, 45000);
  assert.strictEqual(sOd.totalUnlinkedDayTradePnl, 42000, 'Orphan unlinked day trades must be counted');
  assert.strictEqual(sOd.totalLinkedDayTradePnl, 3000);
  assert.strictEqual(sOd.totalRealizedPnl, 42000);
  assert(Math.abs(sOd.cashBalance - (1100000 - 1000256.5 + 42000)) < 0.01, 'Cash balance must include orphan unlinked day trades');
  assert(Math.abs(sOd.netProfitAfterLoan - sOd.totalCombinedPnl) < 0.01, 'Accounting identity must hold with orphan day trades');

  // (b) 後續年份才新增借款：不得回溯污染前一年期初本金，新增借款年度亦須自 annualNavDiff 扣除
  const laterLoanData = {
    stocks: [],
    transactions: [],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [{ id: 'll-c1', date: '2024-01-02', type: '入金', amount: 1000000 }],
    navSnapshots: [
      { date: '2024-12-31', totalNav: 1200000, loanBalance: 0, netProfit: 200000, source: 'manual' },
      { date: '2025-12-31', totalNav: 2200000, loanBalance: 1000000, netProfit: 200000, source: 'manual' },
    ],
    loanConfig: {
      bankDisbursement: 1000000,
      loans: [{ id: 'll-1', date: '2025-03-01', name: '信貸', principal: 1000000, netCashIn: 1000000, settledLoanId: null }],
    },
  };
  const sLater = calcPortfolioSummary(laterLoanData, 'avg', '2026-06-01');
  const annLater = calcAnnualStats(laterLoanData, sLater);
  assert.strictEqual(annLater[0].year, '2024');
  assert.strictEqual(annLater[0].annualNavDiff, 200000, '2024 annualNavDiff must NOT deduct 2025 future loan');
  assert(Math.abs(annLater[0].annualReturnPct - 0.2) < 1e-6, '2024 annualReturnPct must be +20%');
  assert.strictEqual(annLater[1].year, '2025');
  assert.strictEqual(annLater[1].annualLoanIn, 1000000);
  assert.strictEqual(annLater[1].annualNavDiff, 0, '2025 newly disbursed loan must NOT be counted as investment gain');
  assert.strictEqual(annLater[1].annualReturnPct, 0);

  // (c) 融資賣出未填 marginLoan / 融券買進未填 shortMargin+shortCollateral：自動導正現金流與已實現損益
  const rawSellNoLoan = calcTradeFees({ type: '融資賣出', price: 100, shares: 1000, category: '個股' });
  const missingLoanData = {
    stocks: [{ code: '2317', name: '鴻海', category: '個股', market: 'TWSE', currentPrice: 100 }],
    transactions: [
      { id: 'ml-1', code: '2317', date: '2026-01-02', type: '融資買進', price: 100, shares: 1000, fee: 25.65, marginLoan: 60000, netCashflow: -40025.65 },
      { id: 'ml-2', code: '2317', date: '2026-02-02', type: '融資賣出', price: 100, shares: 1000, fee: rawSellNoLoan.fee, tax: rawSellNoLoan.tax, marginLoan: 0, netCashflow: rawSellNoLoan.netCashflow },
    ],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [{ id: 'ml-c1', date: '2026-01-01', type: '入金', amount: 100000 }],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const sMl = calcPortfolioSummary(missingLoanData, 'avg', '2026-02-10');
  const expectedLoss = -(25.65 + rawSellNoLoan.fee + rawSellNoLoan.tax);
  assert(Math.abs(sMl.totalRealizedPnl - expectedLoss) < 0.05, `Expected loss ${expectedLoss}, got ${sMl.totalRealizedPnl}`);
  assert(Math.abs((sMl.cashBalance - 100000) - sMl.totalRealizedPnl) < 0.05, 'Cash closure must hold when margin sell omits marginLoan');

  const rawShortOpen = calcTradeFees({ type: '融券賣出', price: 100, shares: 1000, category: '個股' });
  const rawCoverEmpty = calcTradeFees({ type: '融券買進', price: 100, shares: 1000, category: '個股' });
  const missingShortData = {
    stocks: [{ code: '2317', name: '鴻海', category: '個股', market: 'TWSE', currentPrice: 100 }],
    transactions: [
      { id: 'ms-1', code: '2317', date: '2026-01-02', type: '融券賣出', price: 100, shares: 1000, fee: rawShortOpen.fee, tax: rawShortOpen.tax, borrowFee: rawShortOpen.borrowFee, shortMargin: rawShortOpen.shortMargin, shortCollateral: rawShortOpen.shortCollateral, netCashflow: rawShortOpen.netCashflow },
      { id: 'ms-2', code: '2317', date: '2026-02-02', type: '融券買進', price: 100, shares: 1000, fee: rawCoverEmpty.fee, shortMargin: 0, shortCollateral: 0, netCashflow: rawCoverEmpty.netCashflow },
    ],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [{ id: 'ms-c1', date: '2026-01-01', type: '入金', amount: 200000 }],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const sMs = calcPortfolioSummary(missingShortData, 'avg', '2026-02-10');
  const expShortLoss = -(rawShortOpen.fee + rawShortOpen.tax + rawShortOpen.borrowFee + rawCoverEmpty.fee);
  assert(Math.abs(sMs.totalRealizedPnl - expShortLoss) < 0.05, `Expected short cover loss ${expShortLoss}, got ${sMs.totalRealizedPnl}`);
  assert(Math.abs((sMs.cashBalance - 200000) - sMs.totalRealizedPnl) < 0.05, 'Cash closure must hold when short cover omits margin/collateral');

  // (d) 增資日 calcNavPeriodDeltas：日與週漲跌幅 pct 必須扣除資金進出（pureDiff / baseNav）
  const capFlowDeltaData = {
    stocks: [],
    transactions: [],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [
      { id: 'cd-1', date: '2026-01-01', type: '入金', amount: 1000000 },
      { id: 'cd-2', date: '2026-06-16', type: '入金', amount: 500000 },
    ],
    navSnapshots: [
      { date: '2026-06-05', totalNav: 1000000, loanBalance: 0, netProfit: 0, source: 'manual' },
      { date: '2026-06-12', totalNav: 1000000, loanBalance: 0, netProfit: 0, source: 'manual' },
      { date: '2026-06-15', totalNav: 1000000, loanBalance: 0, netProfit: 0, source: 'manual' },
    ],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const sCd = calcPortfolioSummary(capFlowDeltaData, 'avg', '2026-06-16');
  const dCd = calcNavPeriodDeltas(capFlowDeltaData, sCd, '2026-06-16');
  assert.strictEqual(dCd.daily.diff, 500000);
  assert.strictEqual(dCd.daily.pureDiff, 0);
  assert.strictEqual(dCd.daily.pct, 0, 'Daily pct must exclude same-day capital inflow');
  assert.strictEqual(dCd.weekly.wtdDiff, 0, 'WTD diff must exclude current-week capital inflow');
  assert.strictEqual(dCd.weekly.wtdPct, 0, 'WTD pct must exclude current-week capital inflow');
  // (e) 未實現賣出預估稅費動態沿用該股最後一筆交易之折數／低消，且與昨收估值口徑完全一致
  const customFeeData = {
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000, prevClose: 1000, prevCloseDate: '2026-06-20' }],
    transactions: [
      { id: 'cf-fee-1', code: '2330', date: '2026-06-10', type: '買進', price: 1000, shares: 50, discount: 0.6, minFee: 1, netCashflow: -50042 },
    ],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [{ id: 'cf-fee-cap', date: '2026-06-01', type: '入金', amount: 100000 }],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const sCustomFee = calcPortfolioSummary(customFeeData, 'avg', '2026-06-20');
  const mCustomFee = sCustomFee.stockMetrics[0];
  // 50,000 * 0.001425 * 0.6 = 42.75 -> floor = 42 (若寫死 0.18 折低消 20 會算成 20)
  assert.strictEqual(mCustomFee.estFeeDiscount, 0.6);
  assert.strictEqual(mCustomFee.estMinFee, 1);
  assert.strictEqual(mCustomFee.estFee, 42, 'Unrealized estFee must inherit last trade discount=0.6 & minFee=1 and floor to integer 42');
  assert.strictEqual(mCustomFee.estTax, 150, '50,000 * 0.003 must equal integer 150');
  const dCustomFee = calcNavPeriodDeltas(customFeeData, sCustomFee, '2026-06-20');
  assert.strictEqual(dCustomFee.daily.mode, 'prevCloseEst');
  assert.strictEqual(dCustomFee.daily.diff, 0, 'prevCloseEst must use same dynamic discount/minFee so equal price yields exact 0 diff');

  // 零股低消 1 元情境（5,000 * 0.001425 * 0.18 = 1.28 -> floor = 1，而非寫死 20）
  const oddLotHoldData = {
    stocks: [{ code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000 }],
    transactions: [
      { id: 'ol-1', code: '2330', date: '2026-06-10', type: '買進', price: 1000, shares: 5, discount: 0.18, minFee: 1, netCashflow: -5001 },
    ],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const mOdd = calcPortfolioSummary(oddLotHoldData, 'avg', '2026-06-20').stockMetrics[0];
  assert.strictEqual(mOdd.estFee, 1, 'Odd-lot unrealized estFee must inherit minFee=1 instead of hardcoded 20');
}

// 17. 二代健保補充保費 2.11% 邊界測試（19,999 vs 20,000、ETF 開關）與 10,000 筆交易效能／閉合壓測
{
  const divBase = {
    stocks: [
      { code: '2330', name: '台積電', category: '個股', market: 'TWSE', currentPrice: 1000 },
      { code: '0050', name: '元大台灣50', category: 'ETF', market: 'TWSE', currentPrice: 190 },
    ],
    transactions: [
      { id: 'nhi-1', code: '2330', date: '2026-01-02', type: '買進', price: 1000, shares: 1000, netCashflow: -1000257 },
      { id: 'nhi-2', code: '0050', date: '2026-01-02', type: '買進', price: 190, shares: 1000, netCashflow: -190048 },
    ],
  };
  const inferredBelow = inferHistoricalDividends(
    divBase,
    { '2330': [{ exDate: '2026-06-15', payDate: '2026-07-10', cash: 19.999 }] },
    { todayISO: '2026-08-01', wireFee: 10, deductHealthIndiv: true, deductHealthEtf: false }
  );
  assert.strictEqual(inferredBelow[0].grossDividend, 19999);
  assert.strictEqual(inferredBelow[0].incomeTax, 0, 'Dividend 19,999 must NOT trigger 2.11% NHI fee');

  const inferredAt = inferHistoricalDividends(
    divBase,
    {
      '2330': [{ exDate: '2026-06-15', payDate: '2026-07-10', cash: 20 }],
      '0050': [{ exDate: '2026-06-16', payDate: '2026-07-12', cash: 20 }],
    },
    { todayISO: '2026-08-01', wireFee: 10, deductHealthIndiv: true, deductHealthEtf: false }
  );
  const tsmcDiv = inferredAt.find((x) => x.code === '2330');
  const etfDivOff = inferredAt.find((x) => x.code === '0050');
  assert.strictEqual(tsmcDiv.grossDividend, 20000);
  assert.strictEqual(tsmcDiv.incomeTax, 422, 'Dividend 20,000 must deduct floor(20000 * 0.0211) = 422');
  assert.strictEqual(tsmcDiv.netCashflow, 20000 - 422 - 10);
  assert.strictEqual(etfDivOff.incomeTax, 0, 'ETF dividend must skip NHI fee when deductHealthEtf=false');

  const inferredEtfOn = inferHistoricalDividends(
    divBase,
    { '0050': [{ exDate: '2026-06-16', payDate: '2026-07-12', cash: 20 }] },
    { todayISO: '2026-08-01', wireFee: 10, deductHealthIndiv: true, deductHealthEtf: true }
  );
  assert.strictEqual(inferredEtfOn[0].incomeTax, 422, 'ETF dividend must deduct NHI fee when deductHealthEtf=true');

  // 10,000 筆交易效能與 AVG/FIFO/零借款閉合壓測
  const txCount = 10000;
  const stressTxs = [];
  let expectedRealized = 0;
  const startDay = Date.UTC(2020, 0, 2);
  for (let i = 0; i < txCount; i++) {
    const pairIdx = Math.floor(i / 2);
    const isBuy = i % 2 === 0;
    const d = new Date(startDay + Math.floor(pairIdx / 5) * 86400000).toISOString().slice(0, 10);
    const code = `99${String(pairIdx % 20).padStart(2, '0')}`;
    const buyCf = -100000;
    const sellCf = 101000;
    if (isBuy) {
      stressTxs.push({ id: `st-${i}`, code, date: d, type: '買進', price: 100, shares: 1000, netCashflow: buyCf });
    } else {
      stressTxs.push({ id: `st-${i}`, code, date: d, type: '賣出', price: 101, shares: 1000, netCashflow: sellCf });
      expectedRealized += sellCf + buyCf;
    }
  }
  const stressStocks = Array.from({ length: 20 }, (_, idx) => ({
    code: `99${String(idx).padStart(2, '0')}`,
    name: `壓測股${idx}`,
    category: '個股',
    market: 'TWSE',
    currentPrice: 100,
  }));
  const stressData = {
    stocks: stressStocks,
    transactions: stressTxs,
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };
  const t0 = Date.now();
  const sAvg = calcPortfolioSummary(stressData, 'avg', '2026-12-20');
  const sFifo = calcPortfolioSummary(stressData, 'fifo', '2026-12-20');
  const elapsedMs = Date.now() - t0;
  assert(elapsedMs < 2500, `10,000-tx AVG+FIFO stress test too slow: ${elapsedMs}ms (limit 2500ms)`);
  assert.strictEqual(sAvg.holdingCount, 0, 'Closed 10k-tx portfolio must have 0 open holdings (AVG)');
  assert.strictEqual(sFifo.holdingCount, 0, 'Closed 10k-tx portfolio must have 0 open holdings (FIFO)');
  assert.strictEqual(sAvg.latestLoanBalance, 0, 'Stress portfolio must have 0 loan balance');
  assert.strictEqual(sAvg.totalMarginLoan, 0, 'Stress portfolio must have 0 margin loan');
  assert.strictEqual(Math.round(sAvg.totalRealizedPnl), expectedRealized, '10k-tx AVG realized PnL must close exactly');
  assert.strictEqual(Math.round(sFifo.totalRealizedPnl), expectedRealized, '10k-tx FIFO realized PnL must close exactly');
}

// 目標價來源同步與本機／AI／手動／舊資料判讀測試（方案 A）
{
  const tpStock = {
    code: '9876',
    name: '合成測試股A',
    category: '個股',
    market: 'TPEx',
    currentPrice: 1850,
    analysis: { targetPrice: 1800, stopLossPrice: 1400, outlook: '舊版帳務摘要' },
  };
  const tpData = {
    stocks: [tpStock],
    transactions: [],
    dayTrades: [],
    monthlyPayments: [],
    capitalFlows: [],
    navSnapshots: [],
    loanConfig: { bankDisbursement: 0, loans: [] },
  };

  // (1) 無看盤頁筆記 → fallback 舊 stock.analysis，標記 legacy_ledger
  const sumFallback = calcPortfolioSummary(tpData, 'avg', '2026-12-30', {});
  const mFallback = sumFallback.stockMetrics[0];
  assert.strictEqual(mFallback.targetPrice, 1800, 'Fallback should keep legacy stock.analysis.targetPrice');
  assert.strictEqual(mFallback.targetPriceMeta.sourceKey, 'legacy_ledger');
  assert.strictEqual(mFallback.targetPriceMeta.fromNotes, false);
  assert(mFallback.targetPriceMeta.basis.includes('stock.analysis'), 'Legacy basis should explain source');

  // (2) 看盤頁筆記明確清空為 null → 方案 A 清空目標價
  const sumCleared = calcPortfolioSummary(tpData, 'avg', '2026-12-30', {
    9876: { targetPrice: null, stopLossPrice: null, outlook: '已清空目標價' },
  });
  assert.strictEqual(sumCleared.stockMetrics[0].targetPrice, null, 'Explicit null in notes must clear legacy targetPrice');
  assert.strictEqual(sumCleared.stockMetrics[0].targetPriceMeta.fromNotes, true);
  assert.strictEqual(resolveStockAnalysis(tpStock, { 9876: { outlook: '新' } }).analysis.outlook, '新');

  // (3) 雙源（本機 + Gemini）同時存在 → hasBothLocalAndAi 與 alternatives 完整
  const dualNotes = {
    9876: {
      targetPrice: 1980,
      targetPriceSource: 'gemini',
      targetPriceModelTag: 'GEMINI · gemini-2.5-pro',
      targetPriceBasis: '2027 預估 EPS 110 × 18x 本益比',
      outlookActiveProvider: 'gemini',
      outlookByProvider: {
        local: {
          provider: 'local',
          modelTag: '本機診斷引擎（免 Key）',
          targetPrice: 1920,
          targetPriceBasis: '技術目標 × 55% + 估值目標 × 45% → $1920',
          updatedAt: '2026-12-30 09:00',
        },
        gemini: {
          provider: 'gemini',
          modelTag: 'GEMINI · gemini-2.5-pro',
          targetPrice: 1980,
          targetPriceBasis: '2027 預估 EPS 110 × 18x 本益比',
          updatedAt: '2026-12-30 10:00',
        },
      },
    },
  };
  const mDual = calcPortfolioSummary(tpData, 'avg', '2026-12-30', dualNotes).stockMetrics[0];
  assert.strictEqual(mDual.targetPrice, 1980);
  assert.strictEqual(mDual.targetPriceMeta.sourceKey, 'gemini');
  assert.strictEqual(mDual.targetPriceMeta.basis, '2027 預估 EPS 110 × 18x 本益比');
  assert.strictEqual(mDual.targetPriceMeta.hasBothLocalAndAi, true);
  assert.strictEqual(mDual.targetPriceMeta.alternatives.length, 2);
  assert.strictEqual(mDual.targetPriceMeta.alternatives.find((a) => a.provider === 'gemini')?.isActive, true);
  assert.strictEqual(mDual.targetPriceMeta.alternatives.find((a) => a.provider === 'local')?.isActive, false);

  // (4) 舊快取未記錄 targetPriceSource → 依數值自動推斷來源
  const inferredLocal = resolveTargetPriceMeta(tpStock, {
    9876: {
      targetPrice: 1900,
      outlookActiveProvider: 'local',
      outlookByProvider: { local: { targetPrice: 1900 } },
    },
  });
  assert.strictEqual(inferredLocal.sourceKey, 'local');
  const inferredManual = resolveTargetPriceMeta(tpStock, {
    9876: {
      targetPrice: 2050,
      outlookActiveProvider: 'local',
      outlookByProvider: { local: { targetPrice: 1900 } },
    },
  });
  assert.strictEqual(inferredManual.sourceKey, 'manual');

  // (5) 債券 ETF 免證交稅修法邊界（延長至 2036/12/31；主動式債券 ETF 2027/1/1 起免稅；槓反不適用）
  assert.strictEqual(isEtfCategory('債券ETF', '00679B'), true);
  assert.strictEqual(isEtfCategory('主動債券ETF', '00980D'), true);
  assert.strictEqual(isEtfCategory('槓反ETF', '00680L'), true);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00679B', name: '元大美債20年', category: '債券ETF', tradeDate: '2026-12-31' }).rate, 0);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00679B', name: '元大美債20年', category: '債券ETF', tradeDate: '2036-12-31' }).rate, 0);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00679B', name: '元大美債20年', category: '債券ETF', tradeDate: '2037-01-04' }).rate, 0.001);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00980D', name: '主動聯博投等債', category: '主動債券ETF', tradeDate: '2026-12-31' }).rate, 0.001);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00980D', name: '主動聯博投等債', category: '主動債券ETF', tradeDate: '2027-01-04' }).rate, 0);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00980D', name: '主動聯博投等債', category: '主動債券ETF', tradeDate: '2036-12-31' }).rate, 0);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00680L', name: '元大美債20正2', category: '槓反ETF', tradeDate: '2027-01-04' }).rate, 0.001);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00681R', name: '元大美債20反1', category: '槓反ETF', tradeDate: '2027-01-04' }).rate, 0.001);
  assert.strictEqual(resolveTwSecuritiesTaxRate({ code: '00980A', name: '主動野村臺灣優選', category: 'ETF', tradeDate: '2027-01-04' }).rate, 0.001);
  const bondFee2027 = calcTradeFees({ type: '賣出', code: '00980D', name: '主動債券ETF', category: '主動債券ETF', date: '2027-01-04', price: 20, shares: 1000 });
  assert.strictEqual(bondFee2027.tax, 0);
  const levFee2027 = calcTradeFees({ type: '賣出', code: '00680L', name: '元大美債20正2', category: '槓反ETF', date: '2027-01-04', price: 10, shares: 1000 });
  assert.strictEqual(levFee2027.tax, 10);

  // (6) csvCell 公式注入防禦（含 \n 與 |）
  assert.strictEqual(csvCell('\n=SUM(A1)'), '"\'\n=SUM(A1)"');
  assert.strictEqual(csvCell('|cmd'), "'|cmd");

  // (7) 中期為 null 但短期／長期有參考價時：不冒充代表價，且仍回傳 activeHorizonTargets 與支援 horizonOverride
  const partialNullNotes = {
    '00881': {
      targetPrice: null,
      targetPriceBasis: '缺乏合理估值模型',
      outlookActiveProvider: 'gemini_web',
      outlookByProvider: {
        gemini_web: {
          provider: 'gemini_web',
          modelTag: 'Gemini 網頁版 (免費)',
          targetPrice: null,
          targetPriceBasis: '缺乏合理估值模型',
          horizonTargets: {
            short: { price: 41.28, basis: '短期技術反彈參考' },
            medium: { price: null, basis: '中期維持 null' },
            long: { price: 47.18, basis: '長期情境參考' },
          },
        },
      },
    },
  };
  const partialMeta = resolveTargetPriceMeta({ code: '00881', name: '國泰台灣科技龍頭' }, partialNullNotes);
  assert.strictEqual(partialMeta.targetPrice, null);
  assert.strictEqual(partialMeta.activeHorizonTargets.short.price, 41.28);
  assert.strictEqual(partialMeta.activeHorizonTargets.long.price, 47.18);
  assert.strictEqual(partialMeta.activeHorizonDetails.length, 3);
  assert.strictEqual(partialMeta.activeHorizonDetails[0].price, 41.28);
  assert.strictEqual(partialMeta.activeHorizonDetails[1].price, null);
  assert.strictEqual(partialMeta.activeHorizonDetails[1].basis, '中期維持 null');
  assert.strictEqual(partialMeta.activeHorizonDetails[2].price, 47.18);
  assert.strictEqual(partialMeta.alternatives[0].targetPrice, null, 'Short price must not masquerade as medium alternative targetPrice');
  const partialShortOverride = resolveTargetPriceMeta({ code: '00881', name: '國泰台灣科技龍頭' }, partialNullNotes, { horizonOverride: 'short' });
  assert.strictEqual(partialShortOverride.targetPrice, 41.28);
  assert.strictEqual(partialShortOverride.horizonKey, 'short');

  // (8) 全 null API 來源（claude / openai）與有價來源並存：alternatives 保留有價來源，allProviderRefs 列全部，並回傳 activeStopLossRef
  const mixedAllNullNotes = {
    '00881': {
      targetPrice: null,
      stopLossPrice: 34.5,
      outlookActiveProvider: 'claude',
      outlookByProvider: {
        gemini: {
          provider: 'gemini',
          modelTag: 'GEMINI • test',
          targetPrice: 43.7,
          targetPriceBasis: '中期波段反壓估算',
          horizonTargets: {
            short: { price: 41.3, basis: '短' },
            medium: { price: 43.7, basis: '中' },
            long: { price: 47.2, basis: '長' },
          },
          updatedAt: '2026-12-31 14:43',
        },
        claude: {
          provider: 'claude',
          modelTag: 'CLAUDE • test',
          targetPrice: null,
          targetPriceBasis: '',
          stopLossPrice: 34.5,
          horizonTargets: {
            short: { price: null, basis: '缺乏成分股估值模型' },
            medium: { price: null, basis: '不沿用機械乘數' },
            long: { price: null, basis: '不以中期乘數外推' },
          },
          updatedAt: '2026-12-31 14:46',
        },
        openai: {
          provider: 'openai',
          modelTag: 'OPENAI • test',
          targetPrice: null,
          targetPriceBasis: '',
          horizonTargets: {
            short: { price: null, basis: '資料不足' },
            medium: { price: null, basis: '資料不足' },
            long: { price: null, basis: '資料不足' },
          },
          updatedAt: '2026-12-31 14:47',
        },
        local: {
          provider: 'local',
          modelTag: '本機診斷引擎（免 Key）',
          targetPrice: 43.7,
          targetPriceBasis: '基準現價 $38.33 | 基準乘數 1.14x',
          horizonTargets: {
            short: { price: 41.3, basis: '短' },
            medium: { price: 43.7, basis: '中' },
            long: { price: 47.2, basis: '長' },
          },
          updatedAt: '2026-12-31 14:38',
        },
      },
    },
  };
  const mixedMeta = resolveTargetPriceMeta({ code: '00881', name: '國泰台灣科技龍頭' }, mixedAllNullNotes);
  assert.strictEqual(mixedMeta.alternatives.length, 2, 'alternatives must keep only priced providers');
  assert.strictEqual(mixedMeta.allProviderRefs.length, 4, 'allProviderRefs must include all cached providers including all-null APIs');
  const claudeRef = mixedMeta.allProviderRefs.find((r) => r.provider === 'claude');
  const openaiRef = mixedMeta.allProviderRefs.find((r) => r.provider === 'openai');
  assert.strictEqual(claudeRef.hasAnyPrice, false);
  assert.strictEqual(openaiRef.hasAnyPrice, false);
  assert.strictEqual(claudeRef.isSelectedProvider, true);
  assert.strictEqual(claudeRef.noTargetNotes.length, 3);
  assert.strictEqual(mixedMeta.activeStopLossRef.price, 34.5);
  assert.strictEqual(mixedMeta.activeStopLossRef.provider, 'claude');
  assert.strictEqual(mixedMeta.activeHorizonDetails.length, 3, 'All-null active provider should keep 3 horizon detail rows');
  assert.strictEqual(mixedMeta.activeHorizonDetails[0].price, null);
  assert.strictEqual(mixedMeta.activeHorizonDetails[0].basis, '缺乏成分股估值模型');

  // 全有價來源：activeHorizonDetails 依 short/medium/long 順序完整回傳
  const allPricedNotes = {
    '00881': {
      targetPrice: 43.7,
      targetPriceSource: 'gemini',
      targetPriceHorizon: 'medium',
      outlookActiveProvider: 'gemini',
      outlookByProvider: mixedAllNullNotes['00881'].outlookByProvider,
    },
  };
  const allPricedMeta = resolveTargetPriceMeta({ code: '00881', name: '國泰台灣科技龍頭' }, allPricedNotes);
  assert.deepStrictEqual(allPricedMeta.activeHorizonDetails.map((d) => d.key), ['short', 'medium', 'long']);
  assert.deepStrictEqual(allPricedMeta.activeHorizonDetails.map((d) => d.price), [41.3, 43.7, 47.2]);
  assert.deepStrictEqual(allPricedMeta.activeHorizonDetails.map((d) => d.basis), ['短', '中', '長']);
}

console.log('ALL FINANCIAL ENGINE + CREDIT + MULTI-LOAN + DIV-INFER + SYMBOL-DICT + ETF-LOOKTHROUGH + DAYTRADE-TREND + BACKUP-EXPORT-ROUNDTRIP + PRICES-SYNC ASSERTIONS PASSED (ESM)!');
