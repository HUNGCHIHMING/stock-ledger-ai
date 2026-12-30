import { APP_VERSION } from '../shared/version.js';
import { todayLocalISO } from '../shared/format.js';
import { triggerBlobDownload } from '../shared/dom.js';
import {
  calcPortfolioSummary,
  getEffectiveNavSnapshots,
  calcAnnualStats,
} from '../portfolio/engine.js';
import {
  TX_TEMPLATE_HEADERS,
  DT_TEMPLATE_HEADERS,
  buildCsvWithBom,
  parseTabularText,
  parseImportBool,
} from '../portfolio/batch_import.js';

export { buildCsvWithBom };

export const PORTFOLIO_KEY = 'tw_stock_portfolio_v1';
export const NOTES_KEY = 'tw_stock_analysis_notes_v1';
export const MANUAL_FIN_KEY = 'tw_stock_analysis_manual_fin_v1';
export const WATCHLIST_KEY = 'tw_stock_analysis_watchlist_v1';

export const NOTES_CSV_HEADERS = [
  '股票代號', '股名', '是否自選', '目標價', '停損價',
  '投資論點', '基本面展望', '關鍵催化劑', '主要風險', 'AI財報摘要', '更新時間',
];

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

function getVault() {
  const v = globalThis.TWStockVault;
  return v && typeof v.isUnlocked === 'function' && v.isUnlocked() ? v : null;
}

function normCode(raw) {
  return String(raw ?? '').trim().toUpperCase();
}

function parseCodeFilter(rawCodes) {
  const parts = String(rawCodes || '')
    .toUpperCase()
    .split(/[\s,，、;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length > 0 ? new Set(parts) : null;
}

function filterPortfolioData(data, opts = {}) {
  const scope = opts.scope || 'all';
  const codeSet = scope === 'codes' ? parseCodeFilter(opts.codes) : null;
  const fromDate = scope === 'date' ? String(opts.fromDate || '').trim() : '';
  const toDate = scope === 'date' ? String(opts.toDate || '').trim() : '';

  const stocks = Array.isArray(data.stocks) ? data.stocks : [];
  const txs = Array.isArray(data.transactions) ? data.transactions : [];
  const snaps = Array.isArray(data.navSnapshots) ? data.navSnapshots : [];
  const dts = Array.isArray(data.dayTrades) ? data.dayTrades : [];
  const mps = Array.isArray(data.monthlyPayments) ? data.monthlyPayments : [];
  const cfs = Array.isArray(data.capitalFlows) ? data.capitalFlows : [];

  const inDateRange = (d) => {
    const s = String(d || '');
    if (fromDate && s < fromDate) return false;
    if (toDate && s > toDate) return false;
    return true;
  };

  if (scope === 'codes' && codeSet) {
    return {
      ...data,
      stocks: stocks.filter((s) => codeSet.has(normCode(s.code))),
      transactions: txs.filter((t) => codeSet.has(normCode(t.code))),
      dayTrades: dts.filter((d) => codeSet.has(normCode(d.code))),
    };
  }
  if (scope === 'date' && (fromDate || toDate)) {
    return {
      ...data,
      transactions: txs.filter((t) => inDateRange(t.date)),
      navSnapshots: snaps.filter((sn) => inDateRange(sn.date)),
      dayTrades: dts.filter((d) => inDateRange(d.date)),
      monthlyPayments: mps.filter((m) => inDateRange(m.date)),
      capitalFlows: cfs.filter((c) => inDateRange(c.date)),
    };
  }
  return data;
}

function filterRecordByCodes(obj, codeSet) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return {};
  if (!codeSet) return obj;
  const out = {};
  for (const [k, val] of Object.entries(obj)) {
    if (codeSet.has(normCode(k))) out[k] = val;
  }
  return out;
}

function filterWatchlistByCodes(list, codeSet) {
  const arr = Array.isArray(list) ? list : [];
  if (!codeSet) return arr;
  return arr.filter((c) => codeSet.has(normCode(c)));
}

export function readVaultPortfolioSummary() {
  const v = getVault();
  if (!v) {
    return {
      unlocked: false,
      stocksCount: 0,
      txCount: 0,
      snapshotCount: 0,
      dayTradeCount: 0,
      notesCount: 0,
      watchlistCount: 0,
      loanCount: 0,
      paymentCount: 0,
      flowCount: 0,
      payload: null,
      data: {},
      notes: {},
      manualFinancials: {},
      watchlist: [],
    };
  }
  const pfParsed = safeJsonParse(v.getItem(PORTFOLIO_KEY), null);
  const data = pfParsed && pfParsed.data ? pfParsed.data : pfParsed || {};
  const notes = safeJsonParse(v.getItem(NOTES_KEY), {});
  const manualFinancials = safeJsonParse(v.getItem(MANUAL_FIN_KEY), {});
  const watchlist = safeJsonParse(v.getItem(WATCHLIST_KEY), []);
  const loans = data.loanConfig && Array.isArray(data.loanConfig.loans) ? data.loanConfig.loans : [];
  return {
    unlocked: true,
    stocksCount: Array.isArray(data.stocks) ? data.stocks.length : 0,
    txCount: Array.isArray(data.transactions) ? data.transactions.length : 0,
    snapshotCount: Array.isArray(data.navSnapshots) ? data.navSnapshots.length : 0,
    dayTradeCount: Array.isArray(data.dayTrades) ? data.dayTrades.length : 0,
    notesCount: notes && typeof notes === 'object' && !Array.isArray(notes) ? Object.keys(notes).length : 0,
    watchlistCount: Array.isArray(watchlist) ? watchlist.length : 0,
    loanCount: loans.length,
    paymentCount: Array.isArray(data.monthlyPayments) ? data.monthlyPayments.length : 0,
    flowCount: Array.isArray(data.capitalFlows) ? data.capitalFlows.length : 0,
    payload: pfParsed,
    data,
    notes: notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {},
    manualFinancials: manualFinancials && typeof manualFinancials === 'object' && !Array.isArray(manualFinancials) ? manualFinancials : {},
    watchlist: Array.isArray(watchlist) ? watchlist : [],
  };
}

export function computeExportDataset(opts = {}) {
  const summary = readVaultPortfolioSummary();
  const scope = opts.scope || 'all';
  const codeSet = scope === 'codes' ? parseCodeFilter(opts.codes) : null;
  const fromDate = scope === 'date' ? String(opts.fromDate || '').trim() : '';
  const toDate = scope === 'date' ? String(opts.toDate || '').trim() : '';

  const filteredData = filterPortfolioData(summary.data || {}, opts);
  const notes = scope === 'codes' ? filterRecordByCodes(summary.notes, codeSet) : summary.notes;
  const manualFinancials = scope === 'codes' ? filterRecordByCodes(summary.manualFinancials, codeSet) : summary.manualFinancials;
  const watchlist = scope === 'codes' ? filterWatchlistByCodes(summary.watchlist, codeSet) : summary.watchlist;

  const costMethod = opts.costMethod || 'avg';
  const asOfDate = opts.asOfDate || todayLocalISO();
  const portfolioSummary = calcPortfolioSummary(filteredData, costMethod, asOfDate);
  const navSnapshots = [...getEffectiveNavSnapshots(filteredData)].sort((a, b) => (a.date > b.date ? -1 : 1));
  const annualStats = calcAnnualStats(filteredData, portfolioSummary);
  const stockMap = new Map((filteredData.stocks || []).map((st) => [normCode(st.code), st]));
  const fullStockMap = new Map(((summary.data && summary.data.stocks) || []).map((st) => [normCode(st.code), st]));
  for (const [k, v] of fullStockMap.entries()) {
    if (!stockMap.has(k)) stockMap.set(k, v);
  }

  return {
    unlocked: summary.unlocked,
    scope,
    codes: String(opts.codes || '').trim(),
    fromDate,
    toDate,
    exportedAt: new Date().toISOString(),
    exportedAtLocal: todayLocalISO(),
    costMethod,
    data: filteredData,
    notes: notes && typeof notes === 'object' ? notes : {},
    manualFinancials: manualFinancials && typeof manualFinancials === 'object' ? manualFinancials : {},
    watchlist: Array.isArray(watchlist) ? watchlist : [],
    summary: portfolioSummary,
    navSnapshots,
    annualStats,
    stockMap,
  };
}

function getScopeLabel(ds) {
  if (ds.scope === 'codes') return ds.codes ? `指定代號 (${ds.codes})` : '指定代號';
  if (ds.scope === 'date') {
    const from = ds.fromDate || '起';
    const to = ds.toDate || '今';
    return `日期區間 (${from} ~ ${to})`;
  }
  return '全部資料';
}

function extractNoteAiSummary(note) {
  if (!note || typeof note !== 'object') return '';
  if (note.finAi && typeof note.finAi === 'object' && note.finAi.summary) {
    return String(note.finAi.summary).trim();
  }
  if (note.aiSummary) return String(note.aiSummary).trim();
  return '';
}

function extractNoteUpdatedAt(note) {
  if (!note || typeof note !== 'object') return '';
  return String(note.updatedAt || note.outlookUpdatedAt || note.finAi?.updatedAt || '').trim();
}

function buildTransactionExportRows(data, stockMap) {
  const sortedTxs = [...(data.transactions || [])].sort((a, b) =>
    a.date !== b.date ? (a.date < b.date ? -1 : 1) : String(a.id || '').localeCompare(String(b.id || '')),
  );
  return sortedTxs.map((t) => {
    const st = stockMap.get(normCode(t.code)) || {};
    const isPriceType = ['買進', '賣出', '融資買進', '融資賣出', '融券賣出', '融券買進'].includes(t.type);
    const isDiv = t.type === '配息';
    return [
      t.date || '',
      t.code || '',
      t.name || st.name || '',
      t.category || st.category || '',
      t.market || st.market || '',
      t.type || '',
      isPriceType ? (t.price ?? '') : '',
      !isDiv ? (t.shares ?? '') : '',
      t.discount ?? '',
      t.minFee ?? '',
      t.isDayTrade ? '是' : '否',
      t.fee ?? '',
      t.tax ?? '',
      isDiv ? (t.dividend ?? '') : '',
      isDiv ? (t.incomeTax ?? '') : '',
      isDiv ? (t.wireFee ?? '') : '',
      t.netCashflow ?? '',
      t.marginLoan ?? '',
      t.shortMargin ?? '',
      t.shortCollateral ?? '',
      t.borrowFee ?? '',
      t.interest ?? '',
    ];
  });
}

function buildNotesExportRows(ds) {
  const watchSet = new Set((ds.watchlist || []).map(normCode));
  const codes = Object.keys(ds.notes || {}).map(normCode).filter(Boolean).sort();
  return codes.map((code) => {
    const note = ds.notes[code] || ds.notes[code.toLowerCase()] || {};
    const st = ds.stockMap.get(code) || {};
    const name = note.name || st.name || '';
    return [
      code,
      name,
      watchSet.has(code) ? '是' : '否',
      note.targetPrice ?? '',
      note.stopLossPrice ?? '',
      note.thesis || '',
      note.outlook || '',
      note.catalysts || '',
      note.risks || '',
      extractNoteAiSummary(note),
      extractNoteUpdatedAt(note),
    ];
  });
}

function displayTextWidth(val) {
  const s = String(val ?? '');
  const firstLine = s.split(/\r?\n/)[0] || '';
  let w = 0;
  for (let i = 0; i < firstLine.length; i++) {
    w += firstLine.charCodeAt(i) > 255 ? 2 : 1;
  }
  return w;
}

function setAutoColWidths(ws, rows, minW = 10, maxW = 46) {
  if (!ws || !Array.isArray(rows) || rows.length === 0) return;
  const maxCols = rows.reduce((m, r) => (Array.isArray(r) && r.length > m ? r.length : m), 0);
  const sample = rows.slice(0, 200);
  const cols = [];
  for (let c = 0; c < maxCols; c++) {
    let best = minW;
    for (const r of sample) {
      if (!Array.isArray(r) || r[c] === undefined || r[c] === null) continue;
      const w = displayTextWidth(r[c]) + 2;
      if (w > best) best = w;
    }
    cols.push({ wch: Math.min(maxW, best) });
  }
  ws['!cols'] = cols;
}

function appendSheet(wb, XLSX, name, rows, minW = 10, maxW = 46) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  setAutoColWidths(ws, rows, minW, maxW);
  XLSX.utils.book_append_sheet(wb, ws, name);
}

export function buildPortfolioWorkbook(opts = {}) {
  const XLSX = globalThis.XLSX;
  if (typeof XLSX === 'undefined') {
    throw new Error('SheetJS 元件未載入（請確認離線 vendor/xlsx.full.min.js 完整後重試）');
  }
  const ds = computeExportDataset(opts);
  const { data, summary: s, notes, watchlist, navSnapshots, annualStats, stockMap } = ds;
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set();

  const registerName = (raw) => {
    let base = String(raw || 'Sheet').replace(/[\\/?*\[\]:]/g, '').trim().slice(0, 31) || 'Sheet';
    let candidate = base;
    let i = 2;
    while (usedSheetNames.has(candidate)) {
      const suffix = `_${i++}`;
      candidate = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
    }
    usedSheetNames.add(candidate);
    return candidate;
  };

  const toPctNum = (v) => (v !== null && v !== undefined && Number.isFinite(v) ? Number((v * 100).toFixed(2)) : '');
  const toFixedNum = (v, d = 2) => (Number.isFinite(v) ? Number(v.toFixed(d)) : '');

  // 1. 資產總覽
  const overviewRows = [
    ['指標', '數值', '說明'],
    ['匯出時間', ds.exportedAtLocal, ds.exportedAt],
    ['匯出範圍', getScopeLabel(ds), ds.scope],
    ['銀行撥款', toFixedNum(s.bankDisbursement, 0), '累計借款撥入銀行金額'],
    ['銀行扣款', toFixedNum(s.totalBankPayments, 0), '累計每月借款繳款扣款金額'],
    ['自有淨入金', toFixedNum(s.totalNetCapitalIn || 0, 0), '累計增資減資淨額'],
    ['投入股市總資金', toFixedNum(s.totalBuyCost, 0), '累計買進投入成本（含手續費）'],
    ['賣股與配息拿回', toFixedNum(s.totalSellAndDiv, 0), '累計賣出交割與實領配息'],
    ['現有股票淨權益', toFixedNum(s.totalStockValue, 0), '目前持股帳面淨值（已扣融資/加回融券權益）'],
    ['總資產淨值', toFixedNum(s.totalNav, 0), '整體投資組合總淨值'],
    ['扣除借款與增資後純獲利', toFixedNum(s.netProfitAfterLoan, 0), '淨值扣除剩餘借款與自有淨入金後純獲利'],
    ['整體報酬率', toPctNum(s.overallRoi), '單位：%'],
    ['XIRR(股票)', toPctNum(s.stockXirr), '僅計股票現金流之年化報酬率（%）'],
    ['XIRR(自有)', toPctNum(s.equityXirr), '自有資金口徑之年化報酬率（%）'],
    ['標的檔數', (data.stocks || []).length, '匯出範圍內股票檔數'],
    ['交易筆數', (data.transactions || []).length, '匯出範圍內買賣與配息配股筆數'],
    ['筆記筆數', Object.keys(notes).length, '研究筆記檔數'],
    ['自選檔數', watchlist.length, '自選清單檔數'],
  ];
  appendSheet(wb, XLSX, registerName('資產總覽'), overviewRows, 14, 48);

  // 2. 持股總表
  const holdingRows = [
    [
      '代號', '股名', '分類', '市場別', '現價', '現股股數', '融資股數', '融資餘額',
      '融券股數', '融券保證金', '維持率(%)', '平均成本', '帳面淨權益',
      '未實現損益', '已實現損益(含息)', '投入成本', '淨收資金', '累計總收益', '投報率', 'XIRR',
    ],
    ...(s.stockMetrics || []).map((m) => [
      m.code,
      m.name,
      m.category || '',
      m.market || '',
      m.currentPrice ?? 0,
      m.spotShares ?? m.shares ?? 0,
      m.marginShares || 0,
      toFixedNum(m.marginLoanBalance || 0, 0),
      m.shortShares || 0,
      toFixedNum(m.shortMarginBalance || 0, 0),
      m.maintenanceRatio !== null && m.maintenanceRatio !== undefined ? toPctNum(m.maintenanceRatio) : '',
      toFixedNum(m.avgCost, 2),
      toFixedNum(m.marketValue, 2),
      toFixedNum(m.unrealizedPnl, 2),
      toFixedNum(m.realizedPnl, 2),
      toFixedNum(m.totalBuyCost, 2),
      toFixedNum(m.totalSellProceeds, 2),
      toFixedNum(m.totalPnl, 2),
      toFixedNum(m.totalRoi, 4),
      m.xirr ?? '',
    ]),
  ];
  appendSheet(wb, XLSX, registerName('持股總表'), holdingRows, 10, 24);

  // 3. 交易明細 (嚴格對齊 TX_TEMPLATE_HEADERS 22 欄)
  const txRows = [
    [...TX_TEMPLATE_HEADERS],
    ...buildTransactionExportRows(data, stockMap),
  ];
  appendSheet(wb, XLSX, registerName('交易明細'), txRows, 10, 22);

  // 4. 當沖紀錄 (嚴格對齊 DT_TEMPLATE_HEADERS 6 欄)
  const dtRows = [
    [...DT_TEMPLATE_HEADERS],
    ...(data.dayTrades || []).map((d) => [
      d.date || '',
      d.code || '',
      d.name || '',
      d.netPnl ?? 0,
      d.linkedToLedger ? '是' : '否',
      d.note || '',
    ]),
  ];
  appendSheet(wb, XLSX, registerName('當沖紀錄'), dtRows, 10, 32);

  // 5. 淨值快照
  const snapRows = [
    ['快照日期', '總資產淨值', '期間變動', '來源'],
    ...navSnapshots.map((sn) => [
      sn.date || '',
      sn.totalNav ?? '',
      sn.weeklyDelta ?? '',
      sn.source || '',
    ]),
  ];
  appendSheet(wb, XLSX, registerName('淨值快照'), snapRows, 12, 20);

  // 6. 研究筆記 (有筆記或 scope === 'all' 時建立)
  const noteRows = buildNotesExportRows(ds);
  if (noteRows.length > 0 || ds.scope === 'all') {
    appendSheet(wb, XLSX, registerName('研究筆記'), [[...NOTES_CSV_HEADERS], ...noteRows], 12, 48);
  }

  // 7. 自選清單
  const holdingSet = new Set((s.stockMetrics || []).filter((m) => (m.shares || 0) > 0 || (m.shortShares || 0) > 0).map((m) => normCode(m.code)));
  const watchRows = [
    ['股票代號', '股名', '是否持有', '目標價', '停損價', '筆記更新時間'],
    ...watchlist.map((rawCode) => {
      const code = normCode(rawCode);
      const st = stockMap.get(code) || {};
      const note = notes[code] || notes[code.toLowerCase()] || {};
      return [
        code,
        note.name || st.name || '',
        holdingSet.has(code) ? '是' : '否',
        note.targetPrice ?? '',
        note.stopLossPrice ?? '',
        extractNoteUpdatedAt(note),
      ];
    }),
  ];
  appendSheet(wb, XLSX, registerName('自選清單'), watchRows, 12, 24);

  // 8. 年度統計 (有資料才建)
  if (Array.isArray(annualStats) && annualStats.length > 0) {
    const yrRows = [
      ['年度', '基準日', '年末總淨值', '扣除餘款與增資後獲利', '當年自有淨入金', '年度績效(淨值增減)', '年度純獲利增減', '年度報酬率', '當年實領股利'],
      ...annualStats.map((a) => [
        a.year,
        a.date,
        a.totalNav,
        a.netProfitAfterLoan,
        a.annualCapitalIn,
        a.annualNavDiff,
        a.annualProfitDiff,
        toFixedNum(a.annualReturnPct, 4),
        a.annualDividends,
      ]),
    ];
    appendSheet(wb, XLSX, registerName('年度統計'), yrRows, 12, 24);
  }

  // 9. 條件工作表（有資料才建，避免空頁籤）
  const loans = data.loanConfig && Array.isArray(data.loanConfig.loans) ? data.loanConfig.loans : [];
  if (loans.length > 0) {
    const loanRows = [
      ['借款ID', '日期', '名稱', '核貸本金', '實拿現金', '結清舊借款ID', '備註'],
      ...loans.map((l) => [l.id || '', l.date || '', l.name || '', l.principal || 0, l.netCashIn ?? l.principal ?? 0, l.settledLoanId || '', l.note || '']),
    ];
    appendSheet(wb, XLSX, registerName('借款帳本'), loanRows, 12, 30);
  }

  const mps = Array.isArray(data.monthlyPayments) ? data.monthlyPayments : [];
  if (mps.length > 0) {
    const mpRows = [
      ['日期', '借款ID', '金額', '餘額'],
      ...mps.map((m) => [m.date || '', m.loanId || '', m.amount ?? 0, m.balance ?? '']),
    ];
    appendSheet(wb, XLSX, registerName('每月繳款'), mpRows, 12, 22);
  }

  const cfs = Array.isArray(data.capitalFlows) ? data.capitalFlows : [];
  if (cfs.length > 0) {
    const cfRows = [
      ['日期', '類型', '金額', '備註'],
      ...cfs.map((c) => [c.date || '', c.type || '', c.amount ?? 0, c.note || '']),
    ];
    appendSheet(wb, XLSX, registerName('資金進出'), cfRows, 12, 30);
  }

  const manFinRows = [];
  for (const [code, list] of Object.entries(ds.manualFinancials || {})) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (!r || typeof r !== 'object') continue;
      manFinRows.push([
        normCode(code),
        stockMap.get(normCode(code))?.name || '',
        r.period || '',
        r.eps ?? '',
        r.grossMargin ?? '',
        r.opMargin ?? '',
        r.netMargin ?? '',
        r.roe ?? '',
        r.revenue ?? '',
        r.note || '',
      ]);
    }
  }
  if (manFinRows.length > 0) {
    appendSheet(
      wb,
      XLSX,
      registerName('手動季報'),
      [['股票代號', '股名', '季別', 'EPS', '毛利率', '營益率', '淨利率', 'ROE', '營收', '備註'], ...manFinRows],
      10,
      28,
    );
  }

  const etfRows = [];
  if (data.etfHoldings && typeof data.etfHoldings === 'object' && !Array.isArray(data.etfHoldings)) {
    for (const [etfCode, entry] of Object.entries(data.etfHoldings)) {
      const items = Array.isArray(entry) ? entry : (Array.isArray(entry?.holdings) ? entry.holdings : []);
      const updatedAt = !Array.isArray(entry) ? (entry?.updatedAt || '') : '';
      for (const h of items) {
        if (!h || typeof h !== 'object') continue;
        etfRows.push([
          normCode(etfCode),
          stockMap.get(normCode(etfCode))?.name || '',
          h.code || '',
          h.name || '',
          h.weight ?? '',
          h.shares ?? '',
          updatedAt,
        ]);
      }
    }
  }
  if (etfRows.length > 0) {
    appendSheet(
      wb,
      XLSX,
      registerName('ETF成分透視'),
      [['ETF代號', 'ETF名稱', '成分股代號', '成分股名稱', '權重', '股數', '更新時間'], ...etfRows],
      10,
      24,
    );
  }

  // 10. 每檔個股獨立分頁
  if (opts.includePerStockSheets !== false) {
    const perStockHeader = [
      '日期', '類型', '價格', '股數', '折扣前手續費', '折扣後手續費', '證交稅',
      '融資金額', '融券保證金', '融券擔保品', '借券費', '利息',
      '配息', '所得稅', '匯款手續費', '淨現金流',
    ];
    for (const st of data.stocks || []) {
      const rawName = `${st.code || ''}${st.name || ''}`.replace(/[\\/?*\[\]:]/g, '').trim();
      const sName = registerName(rawName || st.code || 'Stock');
      const txs = (data.transactions || [])
        .filter((t) => normCode(t.code) === normCode(st.code))
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const rows = [
        perStockHeader,
        ...txs.map((t) => [
          t.date || '',
          t.type || '',
          t.price || '',
          t.shares || '',
          t.feeBefore || '',
          t.fee || '',
          t.tax || '',
          t.marginLoan || '',
          t.shortMargin || '',
          t.shortCollateral || '',
          t.borrowFee || '',
          t.interest || '',
          t.dividend || '',
          t.incomeTax || '',
          t.wireFee || '',
          t.netCashflow ?? '',
        ]),
      ];
      appendSheet(wb, XLSX, sName, rows, 10, 20);
    }
  }

  return wb;
}

export function exportVaultSpreadsheet(format = 'xlsx', opts = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const XLSX = globalThis.XLSX;
  if (typeof XLSX === 'undefined') {
    throw new Error('SheetJS 元件未載入，無法匯出試算表檔');
  }
  const normFmt = String(format || 'xlsx').toLowerCase() === 'ods' ? 'ods' : 'xlsx';
  const wb = buildPortfolioWorkbook(opts);
  const filename = `台股帳務與研究筆記_${todayLocalISO()}.${normFmt}`;
  if (normFmt === 'ods') {
    XLSX.writeFile(wb, filename, { bookType: 'ods' });
  } else {
    XLSX.writeFile(wb, filename);
  }
  if ((!opts.scope || opts.scope === 'all') && typeof v.markBackupCompleted === 'function') {
    v.markBackupCompleted(normFmt === 'ods' ? '完整帳務與研究筆記 ODS 匯出' : '完整帳務與研究筆記 Excel 匯出');
  }
  return { filename, format: normFmt, sheetCount: wb.SheetNames.length };
}

export function exportVaultNotesCsv(opts = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const ds = computeExportDataset(opts);
  const rows = buildNotesExportRows(ds);
  const csvContent = buildCsvWithBom(NOTES_CSV_HEADERS, rows);
  const filename = `台股研究筆記匯出_${todayLocalISO()}.csv`;
  triggerBlobDownload(filename, csvContent, 'text/csv;charset=utf-8');
  return { filename, notesCount: rows.length };
}

export function exportVaultMarkdownReport(opts = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const ds = computeExportDataset(opts);
  const { data, summary: s, notes, watchlist, stockMap } = ds;
  const fmtMoney = (n) => (Number.isFinite(n) ? `$${Math.round(n).toLocaleString('zh-TW')}` : '--');
  const fmtPct = (n) => (n !== null && n !== undefined && Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : '--');
  const mdCell = (val) => String(val ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

  const lines = [
    '# 台股資產與研究筆記報告',
    '',
    `- 匯出時間：${ds.exportedAtLocal}（${ds.exportedAt}）`,
    `- 匯出範圍：${getScopeLabel(ds)}`,
    `- 標的檔數：${(data.stocks || []).length} ｜ 交易筆數：${(data.transactions || []).length} ｜ 筆記筆數：${Object.keys(notes).length} ｜ 自選檔數：${watchlist.length}`,
    '',
    '## 資產總覽',
    '',
    '| 指標 | 數值 | 說明 |',
    '| --- | ---: | --- |',
    `| 銀行撥款 | ${fmtMoney(s.bankDisbursement)} | 累計借款撥入 |`,
    `| 銀行扣款 | ${fmtMoney(s.totalBankPayments)} | 累計每月繳款 |`,
    `| 自有淨入金 | ${fmtMoney(s.totalNetCapitalIn || 0)} | 累計增資減資淨額 |`,
    `| 投入股市總資金 | ${fmtMoney(s.totalBuyCost)} | 累計買進投入成本 |`,
    `| 賣股與配息拿回 | ${fmtMoney(s.totalSellAndDiv)} | 累計賣出與實領配息 |`,
    `| 現有股票淨權益 | ${fmtMoney(s.totalStockValue)} | 目前持股淨值 |`,
    `| 總資產淨值 | ${fmtMoney(s.totalNav)} | 整體組合淨值 |`,
    `| 扣除借款與增資後純獲利 | ${fmtMoney(s.netProfitAfterLoan)} | 純獲利 |`,
    `| 整體報酬率 | ${fmtPct(s.overallRoi)} | 總報酬率 |`,
    `| XIRR(股票) | ${fmtPct(s.stockXirr)} | 股票現金流年化 |`,
    `| XIRR(自有) | ${fmtPct(s.equityXirr)} | 自有資金口徑年化 |`,
    '',
    '## 持股總表',
    '',
  ];

  const metrics = s.stockMetrics || [];
  if (metrics.length > 0) {
    lines.push('| 代號 | 股名 | 分類 | 現價 | 現股 | 融資 | 融券 | 平均成本 | 帳面淨權益 | 未實現損益 | 已實現(含息) | 累計總收益 | 投報率 |');
    lines.push('| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
    for (const m of metrics) {
      lines.push(
        `| ${mdCell(m.code)} | ${mdCell(m.name)} | ${mdCell(m.category || '')} | ${Number.isFinite(m.currentPrice) ? m.currentPrice : '--'} | ${m.spotShares ?? m.shares ?? 0} | ${m.marginShares || 0} | ${m.shortShares || 0} | ${Number.isFinite(m.avgCost) ? m.avgCost.toFixed(2) : '--'} | ${fmtMoney(m.marketValue)} | ${fmtMoney(m.unrealizedPnl)} | ${fmtMoney(m.realizedPnl)} | ${fmtMoney(m.totalPnl)} | ${fmtPct(m.totalRoi)} |`,
      );
    }
  } else {
    lines.push('_目前無持股紀錄_');
  }
  lines.push('');

  lines.push('## 自選清單');
  lines.push('');
  if (watchlist.length > 0) {
    const holdingSet = new Set(metrics.filter((m) => (m.shares || 0) > 0 || (m.shortShares || 0) > 0).map((m) => normCode(m.code)));
    lines.push('| 代號 | 股名 | 是否持有 | 目標價 | 停損價 | 更新時間 |');
    lines.push('| --- | --- | --- | ---: | ---: | --- |');
    for (const rawCode of watchlist) {
      const code = normCode(rawCode);
      const st = stockMap.get(code) || {};
      const note = notes[code] || notes[code.toLowerCase()] || {};
      lines.push(`| ${mdCell(code)} | ${mdCell(note.name || st.name || '')} | ${holdingSet.has(code) ? '是' : '否'} | ${note.targetPrice ?? '--'} | ${note.stopLossPrice ?? '--'} | ${mdCell(extractNoteUpdatedAt(note) || '--')} |`);
    }
  } else {
    lines.push('_目前無自選股_');
  }
  lines.push('');

  lines.push('## 研究筆記');
  lines.push('');
  const noteCodes = Object.keys(notes).map(normCode).filter(Boolean).sort();
  if (noteCodes.length > 0) {
    for (const code of noteCodes) {
      const note = notes[code] || notes[code.toLowerCase()] || {};
      const st = stockMap.get(code) || {};
      const name = note.name || st.name || '';
      lines.push(`### ${code}${name ? ` ${name}` : ''}`);
      lines.push('');
      const metaParts = [];
      if (note.targetPrice !== null && note.targetPrice !== undefined && note.targetPrice !== '') metaParts.push(`目標價：${note.targetPrice}`);
      if (note.stopLossPrice !== null && note.stopLossPrice !== undefined && note.stopLossPrice !== '') metaParts.push(`停損價：${note.stopLossPrice}`);
      const upd = extractNoteUpdatedAt(note);
      if (upd) metaParts.push(`更新時間：${upd}`);
      if (metaParts.length > 0) {
        lines.push(`- ${metaParts.join(' ｜ ')}`);
        lines.push('');
      }
      if (note.thesis) lines.push(`**投資論點**\n\n${String(note.thesis).trim()}\n`);
      if (note.outlook) lines.push(`**基本面展望**\n\n${String(note.outlook).trim()}\n`);
      if (note.catalysts) lines.push(`**關鍵催化劑**\n\n${String(note.catalysts).trim()}\n`);
      if (note.risks) lines.push(`**主要風險**\n\n${String(note.risks).trim()}\n`);
      const aiSum = extractNoteAiSummary(note);
      if (aiSum) lines.push(`**AI 財報摘要**\n\n${aiSum}\n`);
    }
  } else {
    lines.push('_目前無研究筆記_');
    lines.push('');
  }

  lines.push('---');
  lines.push('');
  lines.push('> **免責聲明**：本報告內容係由本機個人帳務與公開資料彙整產生，僅供個人研究參考，不構成任何投資顧問、招攬或買賣建議。');
  lines.push('');

  const filename = `台股資產與研究筆記報告_${todayLocalISO()}.md`;
  triggerBlobDownload(filename, lines.join('\n'), 'text/markdown;charset=utf-8');
  return {
    filename,
    stocksCount: (data.stocks || []).length,
    notesCount: noteCodes.length,
    watchlistCount: watchlist.length,
  };
}

export function exportVaultJsonBackup(opts = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const summary = readVaultPortfolioSummary();
  const filteredData = filterPortfolioData(summary.data || {}, opts);
  const scope = opts.scope || 'all';
  const codeSet = scope === 'codes' ? parseCodeFilter(opts.codes) : null;
  const notes = scope === 'all' ? summary.notes : scope === 'codes' ? filterRecordByCodes(summary.notes, codeSet) : {};
  const manualFinancials = scope === 'all' ? summary.manualFinancials : scope === 'codes' ? filterRecordByCodes(summary.manualFinancials, codeSet) : {};
  const watchlist = scope === 'all' ? summary.watchlist : scope === 'codes' ? filterWatchlistByCodes(summary.watchlist, codeSet) : [];
  const payload = {
    exportedAt: new Date().toISOString(),
    format: 'twstock_full_v2',
    appVersion: APP_VERSION,
    scope,
    privacyNote: '純本機個人加密金庫匯出之資料備份，不包含任何 API 金鑰與暫存快取，絕不經由伺服器上傳。',
    data: filteredData,
    notes,
    manualFinancials,
    watchlist,
  };
  const suffix = scope === 'all' ? '' : `_${scope}`;
  const filename = `台股完整資料備份${suffix}_${todayLocalISO()}.json`;
  triggerBlobDownload(filename, JSON.stringify(payload, null, 2), 'application/json;charset=utf-8');
  if (scope === 'all' && typeof v.markBackupCompleted === 'function') {
    v.markBackupCompleted('完整資料 JSON 備份');
  }
  return {
    filename,
    stocksCount: Array.isArray(filteredData.stocks) ? filteredData.stocks.length : 0,
    txCount: Array.isArray(filteredData.transactions) ? filteredData.transactions.length : 0,
  };
}

export function exportVaultTransactionsCsv(opts = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const summary = readVaultPortfolioSummary();
  const filteredData = filterPortfolioData(summary.data || {}, opts);
  const stockMap = new Map((filteredData.stocks || []).map((st) => [normCode(st.code), st]));
  const rows = buildTransactionExportRows(filteredData, stockMap);
  const csvContent = buildCsvWithBom([...TX_TEMPLATE_HEADERS], rows);
  const filename = `台股交易明細匯出_${todayLocalISO()}.csv`;
  triggerBlobDownload(filename, csvContent, 'text/csv;charset=utf-8');
  return { filename, txCount: rows.length };
}

export function buildTxSignature(t) {
  return [
    String(t.date || ''),
    String(t.code || '').toUpperCase(),
    String(t.type || ''),
    Math.round((Number(t.price) || 0) * 100),
    Math.round((Number(t.shares) || 0) * 100),
    Math.round(Number(t.netCashflow) || 0),
    Math.round((Number(t.dividend) || 0) * 100),
  ].join('|');
}

function buildLoanSignature(l) {
  return `${String(l.date || '')}|${String(l.name || '')}|${Math.round(Number(l.principal) || 0)}`;
}

function buildMonthlyPaymentSignature(m) {
  return `${String(m.date || '')}|${String(m.loanId || '')}|${Math.round(Number(m.amount) || 0)}|${m.balance ?? ''}`;
}

function buildCapitalFlowSignature(c) {
  return `${String(c.date || '')}|${String(c.type || '')}|${Math.round(Number(c.amount) || 0)}|${String(c.note || '')}`;
}

function buildDayTradeSignature(d) {
  const idPart = String(d.code || d.name || '').trim().toUpperCase();
  return `${String(d.date || '')}|${idPart}|${Math.round(Number(d.netPnl) || 0)}`;
}

/**
 * 依據 ID 優先 + 多重集合（multiset）簽名次數比對，判斷匯入清單中每筆紀錄是否與既有資料重複。
 * 不會對 incomingList 內部自行去重，確保同日同價同股數的合法多筆成交都能完整保留。
 */
function classifyIncomingRecords(existingList, incomingList, getSig, getId = (x) => String(x?.id || '').trim()) {
  const existing = Array.isArray(existingList) ? existingList : [];
  const incoming = Array.isArray(incomingList) ? incomingList : [];

  const unmatchedExistingById = new Map();
  const sigCounts = new Map();

  for (const item of existing) {
    if (!item || typeof item !== 'object') continue;
    const sig = getSig(item);
    sigCounts.set(sig, (sigCounts.get(sig) || 0) + 1);
    const id = getId(item);
    if (id && !unmatchedExistingById.has(id)) {
      unmatchedExistingById.set(id, sig);
    }
  }

  const isDup = new Array(incoming.length).fill(false);

  // Pass 1: ID match (decrement the matched existing record's signature count)
  for (let i = 0; i < incoming.length; i++) {
    const item = incoming[i];
    if (!item || typeof item !== 'object') continue;
    const id = getId(item);
    if (id && unmatchedExistingById.has(id)) {
      isDup[i] = true;
      const existingSig = unmatchedExistingById.get(id);
      unmatchedExistingById.delete(id);
      const rem = sigCounts.get(existingSig) || 0;
      if (rem > 0) sigCounts.set(existingSig, rem - 1);
    }
  }

  // Pass 2: Multiset signature match (never add incoming signatures into sigCounts)
  for (let i = 0; i < incoming.length; i++) {
    if (isDup[i]) continue;
    const item = incoming[i];
    if (!item || typeof item !== 'object') continue;
    const sig = getSig(item);
    const rem = sigCounts.get(sig) || 0;
    if (rem > 0) {
      isDup[i] = true;
      sigCounts.set(sig, rem - 1);
    }
  }

  return incoming.map((item, idx) => ({ item, isDuplicate: isDup[idx] }));
}

function parseOptionalPrice(val) {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(String(val).replace(/[,$\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseNotesRowsMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) {
    return { notes: {}, watchlist: [] };
  }
  const header = matrix[0].map((c) => String(c ?? '').trim());
  const colIdx = (names) => header.findIndex((h) => names.includes(h));
  const iCode = colIdx(['股票代號', '代號', 'code']);
  if (iCode === -1) return { notes: {}, watchlist: [] };
  const iName = colIdx(['股名', '股票名稱', 'name']);
  const iWatch = colIdx(['是否自選', '自選', 'watchlist']);
  const iTarget = colIdx(['目標價', 'targetPrice']);
  const iStop = colIdx(['停損價', 'stopLossPrice']);
  const iThesis = colIdx(['投資論點', 'thesis']);
  const iOutlook = colIdx(['基本面展望', 'outlook']);
  const iCat = colIdx(['關鍵催化劑', 'catalysts']);
  const iRisk = colIdx(['主要風險', 'risks']);
  const iAi = colIdx(['AI財報摘要', 'aiSummary']);
  const iUpd = colIdx(['更新時間', 'updatedAt']);

  const notes = {};
  const watchSet = new Set();

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const code = normCode(row[iCode]);
    if (!code) continue;
    const entry = {};
    if (iName !== -1 && String(row[iName] ?? '').trim()) entry.name = String(row[iName]).trim();
    if (iTarget !== -1) {
      const tp = parseOptionalPrice(row[iTarget]);
      if (tp !== null) entry.targetPrice = tp;
    }
    if (iStop !== -1) {
      const sp = parseOptionalPrice(row[iStop]);
      if (sp !== null) entry.stopLossPrice = sp;
    }
    if (iThesis !== -1 && String(row[iThesis] ?? '').trim()) entry.thesis = String(row[iThesis]).trim();
    if (iOutlook !== -1 && String(row[iOutlook] ?? '').trim()) entry.outlook = String(row[iOutlook]).trim();
    if (iCat !== -1 && String(row[iCat] ?? '').trim()) entry.catalysts = String(row[iCat]).trim();
    if (iRisk !== -1 && String(row[iRisk] ?? '').trim()) entry.risks = String(row[iRisk]).trim();
    if (iAi !== -1 && String(row[iAi] ?? '').trim()) {
      const sum = String(row[iAi]).trim();
      entry.finAi = { summary: sum, updatedAt: iUpd !== -1 ? String(row[iUpd] ?? '').trim() : todayLocalISO() };
    }
    if (iUpd !== -1 && String(row[iUpd] ?? '').trim()) entry.updatedAt = String(row[iUpd]).trim();

    if (Object.keys(entry).length > 0) notes[code] = entry;
    if (iWatch !== -1 && parseImportBool(row[iWatch])) watchSet.add(code);
  }

  return { notes, watchlist: Array.from(watchSet) };
}

function parseWatchlistRowsMatrix(matrix) {
  if (!Array.isArray(matrix) || matrix.length === 0) return [];
  const header = matrix[0].map((c) => String(c ?? '').trim());
  const iCode = header.findIndex((h) => ['股票代號', '代號', 'code'].includes(h));
  const col = iCode === -1 ? 0 : iCode;
  const start = iCode === -1 ? 0 : 1;
  const out = [];
  for (let r = start; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row)) continue;
    const code = normCode(row[col]);
    if (code) out.push(code);
  }
  return Array.from(new Set(out));
}

async function readFileTextSmart(file) {
  if (typeof file.arrayBuffer === 'function') {
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    let text = new TextDecoder('utf-8').decode(rawBytes);
    if (text.includes('\uFFFD')) {
      try {
        const big5Text = new TextDecoder('big5').decode(rawBytes);
        if (!big5Text.includes('\uFFFD')) text = big5Text;
      } catch (_) {}
    }
    return text.replace(/^\uFEFF/, '');
  }
  return String(await file.text()).replace(/^\uFEFF/, '');
}

const MAX_RESTORE_FILE_BYTES = 15 * 1024 * 1024;
const MAX_RESTORE_SHEET_ROWS = 20001;
const MAX_RESTORE_SHEET_COLS = 64;
const MAX_RESTORE_SHEET_COUNT = 20;
const VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
const VALID_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function safeJsonReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
  return value;
}

export function parseIncomingBackupJson(rawText) {
  const parsed = JSON.parse(rawText, safeJsonReviver);
  if (parsed && parsed.kind === 'notes_import') {
    const rawNotes = parsed.notes && typeof parsed.notes === 'object' && !Array.isArray(parsed.notes) ? parsed.notes : {};
    const notes = {};
    for (const [k, v] of Object.entries(rawNotes)) {
      if (VALID_STOCK_CODE_RE.test(String(k).trim().toUpperCase())) notes[k] = v;
    }
    const watchlist = Array.isArray(parsed.watchlist)
      ? parsed.watchlist.filter((c) => VALID_STOCK_CODE_RE.test(String(c || '').trim().toUpperCase()))
      : [];
    return { kind: 'notes_import', notes, watchlist, notesCount: Object.keys(notes).length, watchlistCount: watchlist.length };
  }
  const data = parsed && parsed.data ? parsed.data : parsed;
  if (!data || typeof data !== 'object' || !Array.isArray(data.stocks) || !Array.isArray(data.transactions)) {
    throw new Error('JSON 格式不符，缺少 stocks 或 transactions 陣列');
  }
  data.stocks = data.stocks.filter((s) => s && VALID_STOCK_CODE_RE.test(String(s.code || '').trim().toUpperCase()));
  data.transactions = data.transactions.filter(
    (t) =>
      t &&
      VALID_STOCK_CODE_RE.test(String(t.code || '').trim().toUpperCase()) &&
      (!t.date || VALID_ISO_DATE_RE.test(String(t.date).trim()))
  );
  return { kind: 'full_json', parsed, data };
}

export async function parseIncomingRestoreFile(file) {
  if (!file) throw new Error('未選擇檔案');
  if (Number(file.size) > MAX_RESTORE_FILE_BYTES) {
    throw new Error('檔案大小超過 15 MB 上限');
  }
  const lower = String(file.name || '').toLowerCase();

  if (lower.endsWith('.json')) {
    const text = await readFileTextSmart(file);
    return parseIncomingBackupJson(text);
  }

  if (lower.endsWith('.csv')) {
    const text = await readFileTextSmart(file);
    const rows = parseTabularText(text);
    if (!rows.length) throw new Error('CSV 檔案內容為空');
    const header = rows[0].map((c) => String(c ?? '').trim());
    const hasCode = header.some((h) => h === '股票代號' || h === '代號');
    const hasNoteCols = header.some((h) =>
      ['投資論點', '基本面展望', '目標價', '停損價', '關鍵催化劑', '主要風險', 'AI財報摘要'].includes(h),
    );
    if (hasCode && hasNoteCols) {
      const { notes, watchlist } = parseNotesRowsMatrix(rows);
      return {
        kind: 'notes_import',
        notes,
        watchlist,
        notesCount: Object.keys(notes).length,
        watchlistCount: watchlist.length,
        sourceName: file.name || '',
      };
    }
    const looksLikeTx = header.some((h) => h === '交易日期') &&
      header.some((h) => ['交易類型', '成交價格', '淨現金流'].includes(h));
    if (looksLikeTx) {
      throw new Error('偵測到交易明細 CSV，請改至「持股帳務總管 → 新增交易 → 批次匯入」上傳。');
    }
    throw new Error('無法辨識 CSV 格式（支援研究筆記 CSV 還原；交易明細 CSV 請至持股頁批次匯入）');
  }

  if (/\.(xlsx|xls|ods)$/i.test(lower)) {
    const XLSX = globalThis.XLSX;
    if (typeof XLSX === 'undefined') throw new Error('SheetJS 元件未載入，無法讀取試算表檔');
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array', sheetRows: MAX_RESTORE_SHEET_ROWS });
    if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
      throw new Error('試算表檔案沒有工作表');
    }
    if (wb.SheetNames.length > MAX_RESTORE_SHEET_COUNT) {
      throw new Error(`試算表工作表數量超過 ${MAX_RESTORE_SHEET_COUNT} 張上限`);
    }
    for (const sName of wb.SheetNames) {
      const sheet = wb.Sheets[sName];
      if (sheet && sheet['!ref'] && XLSX.utils && typeof XLSX.utils.decode_range === 'function') {
        const range = XLSX.utils.decode_range(sheet['!ref']);
        if (range.e.c - range.s.c + 1 > MAX_RESTORE_SHEET_COLS) {
          throw new Error(`工作表「${sName}」欄數超過 ${MAX_RESTORE_SHEET_COLS} 欄上限`);
        }
      }
    }
    const notesSheetName = wb.SheetNames.find((n) => String(n).trim() === '研究筆記');
    const watchSheetName = wb.SheetNames.find((n) => String(n).trim() === '自選清單');
    if (!notesSheetName && !watchSheetName) {
      throw new Error('試算表未包含「研究筆記」或「自選清單」工作表；若欲匯入交易明細，請至持股頁「新增交易 → 批次匯入」。');
    }
    const notesRes = notesSheetName
      ? parseNotesRowsMatrix(XLSX.utils.sheet_to_json(wb.Sheets[notesSheetName], { header: 1, raw: true, defval: '' }))
      : { notes: {}, watchlist: [] };
    const extraWatch = watchSheetName
      ? parseWatchlistRowsMatrix(XLSX.utils.sheet_to_json(wb.Sheets[watchSheetName], { header: 1, raw: true, defval: '' }))
      : [];
    const watchlist = Array.from(new Set([...notesRes.watchlist, ...extraWatch]));
    return {
      kind: 'notes_import',
      notes: notesRes.notes,
      watchlist,
      notesCount: Object.keys(notesRes.notes).length,
      watchlistCount: watchlist.length,
      sourceName: file.name || '',
    };
  }

  throw new Error('不支援的檔案格式（支援 .json、研究筆記 .csv、.xlsx、.ods）');
}

export function analyzeBackupRestoreDiff(incomingParsed) {
  const cur = readVaultPortfolioSummary();
  if (incomingParsed && incomingParsed.kind === 'notes_import') {
    const inNotes = incomingParsed.notes && typeof incomingParsed.notes === 'object' ? incomingParsed.notes : {};
    const inWatch = Array.isArray(incomingParsed.watchlist) ? incomingParsed.watchlist : [];
    const curNoteKeys = new Set(Object.keys(cur.notes || {}).map(normCode));
    const curWatchSet = new Set((cur.watchlist || []).map(normCode));

    let newNotes = 0;
    let existingNotes = 0;
    for (const k of Object.keys(inNotes)) {
      if (curNoteKeys.has(normCode(k))) existingNotes++;
      else newNotes++;
    }
    let newWatchlist = 0;
    let existingWatchlist = 0;
    for (const c of inWatch) {
      if (curWatchSet.has(normCode(c))) existingWatchlist++;
      else newWatchlist++;
    }

    return {
      kind: 'notes_import',
      current: {
        stocks: cur.stocksCount,
        tx: cur.txCount,
        snapshots: cur.snapshotCount,
        notes: cur.notesCount,
        watchlist: cur.watchlistCount,
      },
      incoming: {
        stocks: 0,
        tx: 0,
        snapshots: 0,
        notes: Object.keys(inNotes).length,
        watchlist: inWatch.length,
      },
      diff: {
        newStocks: 0,
        existingStocks: 0,
        newTx: 0,
        duplicateTx: 0,
        newNotes,
        existingNotes,
        newWatchlist,
        existingWatchlist,
      },
    };
  }

  const curData = cur.data || {};
  const inData = incomingParsed.data || incomingParsed;
  const parsedRoot = incomingParsed.parsed || incomingParsed;

  const curStockCodes = new Set((curData.stocks || []).map((s) => normCode(s.code)));
  const inStocks = Array.isArray(inData.stocks) ? inData.stocks : [];
  let newStocks = 0;
  let existingStocks = 0;
  for (const s of inStocks) {
    if (curStockCodes.has(normCode(s.code))) existingStocks++;
    else newStocks++;
  }

  const inTxs = Array.isArray(inData.transactions) ? inData.transactions : [];
  let newTx = 0;
  let duplicateTx = 0;
  for (const { isDuplicate } of classifyIncomingRecords(curData.transactions, inTxs, buildTxSignature)) {
    if (isDuplicate) duplicateTx++;
    else newTx++;
  }

  const inSnaps = Array.isArray(inData.navSnapshots) ? inData.navSnapshots : [];
  const inNotesObj = parsedRoot.notes && typeof parsedRoot.notes === 'object' && !Array.isArray(parsedRoot.notes)
    ? parsedRoot.notes
    : {};
  const inNotes = Object.keys(inNotesObj).length;
  const inWatch = Array.isArray(parsedRoot.watchlist) ? parsedRoot.watchlist.length : 0;

  return {
    kind: 'full_json',
    current: {
      stocks: cur.stocksCount,
      tx: cur.txCount,
      snapshots: cur.snapshotCount,
      notes: cur.notesCount,
      watchlist: cur.watchlistCount,
    },
    incoming: {
      stocks: inStocks.length,
      tx: inTxs.length,
      snapshots: inSnaps.length,
      notes: inNotes,
      watchlist: inWatch,
    },
    diff: {
      newStocks,
      existingStocks,
      newTx,
      duplicateTx,
    },
  };
}

export function applyBackupRestore(incomingObj, dupMode = 'skip') {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const cur = readVaultPortfolioSummary();

  // 僅含研究筆記／自選清單的還原物件
  if (incomingObj && incomingObj.kind === 'notes_import') {
    const inNotes = incomingObj.notes && typeof incomingObj.notes === 'object' && !Array.isArray(incomingObj.notes)
      ? incomingObj.notes
      : {};
    const inWatch = Array.isArray(incomingObj.watchlist) ? incomingObj.watchlist : [];

    let mergedNotes;
    if (dupMode === 'overwrite') {
      mergedNotes = { ...inNotes };
    } else {
      mergedNotes = { ...(cur.notes || {}) };
      for (const [rawKey, inEntry] of Object.entries(inNotes)) {
        const key = normCode(rawKey);
        if (!key || !inEntry || typeof inEntry !== 'object') continue;
        const prev = mergedNotes[key] && typeof mergedNotes[key] === 'object' ? mergedNotes[key] : {};
        mergedNotes[key] = { ...prev, ...inEntry };
      }
    }
    v.setItem(NOTES_KEY, JSON.stringify(mergedNotes));

    const mergedWatch = dupMode === 'overwrite'
      ? Array.from(new Set(inWatch.map(normCode).filter(Boolean)))
      : Array.from(new Set([...(cur.watchlist || []).map(normCode), ...inWatch.map(normCode)].filter(Boolean)));
    v.setItem(WATCHLIST_KEY, JSON.stringify(mergedWatch));

    return {
      kind: 'notes_import',
      notesCount: Object.keys(mergedNotes).length,
      watchlistCount: mergedWatch.length,
      stocksCount: cur.stocksCount,
      txCount: cur.txCount,
      dupMode,
    };
  }

  const parsed = incomingObj.parsed || incomingObj;
  const inData = incomingObj.data || (parsed && parsed.data) || parsed;
  const basePayload = cur.payload && typeof cur.payload === 'object' ? { ...cur.payload } : { version: APP_VERSION, uiPrefs: {} };

  let nextData;
  if (dupMode === 'overwrite') {
    nextData = {
      ...inData,
      stocks: Array.isArray(inData.stocks) ? inData.stocks : [],
      transactions: Array.isArray(inData.transactions) ? inData.transactions : [],
      dayTrades: Array.isArray(inData.dayTrades) ? inData.dayTrades : [],
      monthlyPayments: Array.isArray(inData.monthlyPayments) ? inData.monthlyPayments : [],
      navSnapshots: Array.isArray(inData.navSnapshots) ? inData.navSnapshots : [],
      capitalFlows: Array.isArray(inData.capitalFlows) ? inData.capitalFlows : [],
      etfHoldings: inData.etfHoldings && typeof inData.etfHoldings === 'object' && !Array.isArray(inData.etfHoldings) ? inData.etfHoldings : {},
      loanConfig: inData.loanConfig && typeof inData.loanConfig === 'object' ? inData.loanConfig : { bankDisbursement: 0, loans: [] },
    };
  } else {
    const curData = cur.data || {};
    const stockMap = new Map();
    for (const s of curData.stocks || []) stockMap.set(normCode(s.code), s);
    for (const s of inData.stocks || []) {
      const code = normCode(s.code);
      if (!stockMap.has(code)) stockMap.set(code, s);
    }

    const existingTxs = Array.isArray(curData.transactions) ? [...curData.transactions] : [];
    for (const { item: t, isDuplicate } of classifyIncomingRecords(curData.transactions, inData.transactions, buildTxSignature)) {
      if (!t || typeof t !== 'object') continue;
      if (isDuplicate) {
        if (dupMode === 'duplicate') {
          existingTxs.push({
            ...t,
            id: `${t.id || 'tx'}_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          });
        }
      } else {
        existingTxs.push(t);
      }
    }

    const snapMap = new Map();
    for (const sn of curData.navSnapshots || []) snapMap.set(sn.date, sn);
    for (const sn of inData.navSnapshots || []) snapMap.set(sn.date, sn);
    const mergedSnaps = Array.from(snapMap.values()).sort((a, b) => (a.date < b.date ? -1 : 1));

    const mergedDts = Array.isArray(curData.dayTrades) ? [...curData.dayTrades] : [];
    for (const { item: d, isDuplicate } of classifyIncomingRecords(curData.dayTrades, inData.dayTrades, buildDayTradeSignature)) {
      if (!d || typeof d !== 'object') continue;
      if (isDuplicate) {
        if (dupMode === 'duplicate') {
          mergedDts.push({
            ...d,
            id: `${d.id || 'dt'}_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          });
        }
      } else {
        mergedDts.push(d);
      }
    }

    // 借款帳本去重合併（依 id 優先，再以 date|name|principal 多重集合比對）
    const curLoanCfg = curData.loanConfig && typeof curData.loanConfig === 'object' ? curData.loanConfig : { bankDisbursement: 0, loans: [] };
    const inLoanCfg = inData.loanConfig && typeof inData.loanConfig === 'object' ? inData.loanConfig : { bankDisbursement: 0, loans: [] };
    const mergedLoans = Array.isArray(curLoanCfg.loans) ? [...curLoanCfg.loans] : [];
    for (const { item: l, isDuplicate } of classifyIncomingRecords(curLoanCfg.loans, inLoanCfg.loans, buildLoanSignature)) {
      if (!l || typeof l !== 'object' || isDuplicate) continue;
      mergedLoans.push(l);
    }

    // 每月繳款去重合併（依 id 優先，再以 date|loanId|amount|balance 多重集合比對）
    const mergedPayments = Array.isArray(curData.monthlyPayments) ? [...curData.monthlyPayments] : [];
    for (const { item: m, isDuplicate } of classifyIncomingRecords(curData.monthlyPayments, inData.monthlyPayments, buildMonthlyPaymentSignature)) {
      if (!m || typeof m !== 'object' || isDuplicate) continue;
      mergedPayments.push(m);
    }

    // 資金進出去重合併（依 id 優先，再以 date|type|amount|note 多重集合比對）
    const mergedFlows = Array.isArray(curData.capitalFlows) ? [...curData.capitalFlows] : [];
    for (const { item: c, isDuplicate } of classifyIncomingRecords(curData.capitalFlows, inData.capitalFlows, buildCapitalFlowSignature)) {
      if (!c || typeof c !== 'object' || isDuplicate) continue;
      mergedFlows.push(c);
    }

    // ETF 成分股物件合併
    const curEtf = curData.etfHoldings && typeof curData.etfHoldings === 'object' && !Array.isArray(curData.etfHoldings)
      ? curData.etfHoldings
      : {};
    const inEtf = inData.etfHoldings && typeof inData.etfHoldings === 'object' && !Array.isArray(inData.etfHoldings)
      ? inData.etfHoldings
      : {};

    nextData = {
      ...curData,
      stocks: Array.from(stockMap.values()),
      transactions: existingTxs,
      navSnapshots: mergedSnaps,
      dayTrades: mergedDts,
      monthlyPayments: mergedPayments,
      capitalFlows: mergedFlows,
      etfHoldings: { ...curEtf, ...inEtf },
      loanConfig: {
        ...inLoanCfg,
        ...curLoanCfg,
        bankDisbursement: curLoanCfg.bankDisbursement || inLoanCfg.bankDisbursement || 0,
        loans: mergedLoans,
      },
    };
  }

  v.setItem(
    PORTFOLIO_KEY,
    JSON.stringify({
      ...basePayload,
      version: APP_VERSION,
      savedAt: new Date().toISOString(),
      data: nextData,
    }),
  );

  if (parsed.notes && typeof parsed.notes === 'object' && !Array.isArray(parsed.notes)) {
    const mergedNotes = dupMode === 'overwrite' ? parsed.notes : { ...cur.notes, ...parsed.notes };
    v.setItem(NOTES_KEY, JSON.stringify(mergedNotes));
  }
  if (parsed.manualFinancials && typeof parsed.manualFinancials === 'object' && !Array.isArray(parsed.manualFinancials)) {
    const mergedFin = dupMode === 'overwrite' ? parsed.manualFinancials : { ...cur.manualFinancials, ...parsed.manualFinancials };
    v.setItem(MANUAL_FIN_KEY, JSON.stringify(mergedFin));
  }
  if (Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0) {
    const mergedWatch = dupMode === 'overwrite'
      ? parsed.watchlist
      : Array.from(new Set([...cur.watchlist, ...parsed.watchlist]));
    v.setItem(WATCHLIST_KEY, JSON.stringify(mergedWatch));
  }

  return {
    kind: 'full_json',
    stocksCount: nextData.stocks.length,
    txCount: nextData.transactions.length,
    dupMode,
  };
}

export function clearVaultPortfolioHistory(scopes = {}) {
  const v = getVault();
  if (!v) throw new Error('請先解鎖金庫');
  const cur = readVaultPortfolioSummary();
  const basePayload = cur.payload && typeof cur.payload === 'object' ? { ...cur.payload } : { version: APP_VERSION, uiPrefs: {} };
  const nextData = { ...(cur.data || {}) };
  const cleared = [];

  if (scopes.stocksAndTx) {
    nextData.stocks = [];
    nextData.transactions = [];
    cleared.push('股票庫存與買賣配息明細');
  }
  if (scopes.snapshots) {
    nextData.navSnapshots = [];
    delete nextData.histFillMeta;
    try { v.removeItem('tw_stock_hist_price_cache_v1'); } catch (_) {}
    cleared.push('淨值快照與歷史股價快取');
  }
  if (scopes.dayTrades) {
    nextData.dayTrades = [];
    cleared.push('當沖戰績紀錄');
  }
  if (scopes.loansAndFlows) {
    nextData.loanConfig = { bankDisbursement: 0, loans: [] };
    nextData.monthlyPayments = [];
    nextData.capitalFlows = [];
    cleared.push('借款帳本／繳款／資金進出');
  }

  v.setItem(
    PORTFOLIO_KEY,
    JSON.stringify({
      ...basePayload,
      version: APP_VERSION,
      savedAt: new Date().toISOString(),
      data: nextData,
    }),
  );
  return cleared;
}
