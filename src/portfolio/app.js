import {
  todayLocalISO,
  calcTradeFees,
  estimateMarginRepayFifo,
  MARGIN_INTEREST_LOT_POLICY,
  calcXIRR,
  calcStockMetrics,
  calcPortfolioSummary,
  calcDrawdownSeries,
  calcAnnualStats,
  diagnoseFinancials,
  getCumulativeCapitalIn,
  getEffectiveNavSnapshots,
  calcNavPeriodDeltas,
  generateContinuousMonths,
  calcRealizedTrendSeries,
  filterDayTradesByRange,
  calcDayTradePeriodSeries,
  createPositionMachine,
  normalizeLoans,
  calcLoanStateAtDate,
} from './engine.js';
import {
  computeHistBackfillPlan,
  reconstructDailyNavSnapshots,
  createNavBackfillController,
} from './nav_backfill.js';
import {
  normalizeImportDate,
  parseImportNumber,
  parseImportBool,
  parseTabularText,
  parseClipboardTabular,
  buildCsvWithBom,
  readUploadedTabularFile,
  parseBatchTransactionsRows,
  parseBatchDayTradeRows,
  bindBatchImportControllers,
} from './batch_import.js';
import { createPricesManager } from './prices.js';
import { createStorageManager } from './storage.js';
import { createChartsManager } from './charts.js';
import { createTablesManager } from './tables.js';
import { createDrawerManager } from './drawer.js';
import { createDividendInferController, inferHistoricalDividends } from './dividends_infer.js';
import {
  isEtfHoldingItem,
  getEffectiveEtfHoldings,
  parseEtfHoldingsText,
  computeLookthroughExposure,
  createEtfWeightsController,
} from './etf_lookthrough.js';
import {
  registerDynamicStocks,
  importCompactDict,
  lookupStockByCode,
  lookupStockByName,
  fetchMarketSymbolDict,
  getDictSize,
} from '../shared/tw_stocks_dict.js';
import { escapeHtml } from '../shared/format.js';
import { getUiPrefs, saveUiPrefs, onUiPrefsChange } from '../shared/ui_prefs.js';
import { createPageGuideController } from '../shared/guide_tour.js';

// 掛載計算引擎至全域（維持與既有工具相容）
export const PortfolioEngine = {
  todayLocalISO,
  calcTradeFees,
  estimateMarginRepayFifo,
  MARGIN_INTEREST_LOT_POLICY,
  calcXIRR,
  calcStockMetrics,
  calcPortfolioSummary,
  calcDrawdownSeries,
  calcAnnualStats,
  diagnoseFinancials,
  getCumulativeCapitalIn,
  getEffectiveNavSnapshots,
  computeHistBackfillPlan,
  reconstructDailyNavSnapshots,
  calcNavPeriodDeltas,
  generateContinuousMonths,
  calcRealizedTrendSeries,
  filterDayTradesByRange,
  calcDayTradePeriodSeries,
  createPositionMachine,
  normalizeLoans,
  calcLoanStateAtDate,
  inferHistoricalDividends,
  isEtfHoldingItem,
  getEffectiveEtfHoldings,
  parseEtfHoldingsText,
  computeLookthroughExposure,
  normalizeImportDate,
  parseImportNumber,
  parseImportBool,
  parseTabularText,
  parseClipboardTabular,
  buildCsvWithBom,
  readUploadedTabularFile,
  parseBatchTransactionsRows,
  parseBatchDayTradeRows,
  registerDynamicStocks,
  lookupStockByCode,
  lookupStockByName,
  fetchMarketSymbolDict,
};

globalThis.PortfolioEngine = PortfolioEngine;

// ---------- 格式化與 Toast 工具 ----------
const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('zh-TW') : '--');
const fmtNum = (v, d = 2) =>
  Number.isFinite(v)
    ? Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d })
    : '--';
const fmtSigned = (v, d = 0) => {
  if (!Number.isFinite(v)) return '--';
  const rounded = d === 0 ? Math.round(v) : Number(v.toFixed(d));
  if (Math.abs(rounded) < 1e-6) return '0';
  const prefix = rounded > 0 ? '+' : '';
  return prefix + rounded.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
};
const fmtPct = (v, d = 2, signed = true) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '--';
  let pct = v * 100;
  if (Math.abs(pct) < 0.5 * Math.pow(10, -d)) pct = 0;
  const prefix = signed && pct > 0 ? '+' : '';
  return `${prefix}${pct.toFixed(d)}%`;
};
const pnlClass = (v) => {
  if (!Number.isFinite(v) || Math.abs(v) < 0.5) return 'text-slate-400';
  return v > 0 ? 'rise-text' : 'fall-text';
};

function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const colors = {
    info: 'bg-slate-900 text-slate-100 border-slate-700',
    success: 'bg-emerald-950/95 text-emerald-200 border-emerald-700',
    warn: 'bg-amber-950/95 text-amber-200 border-amber-700',
    error: 'bg-rose-950/95 text-rose-200 border-rose-700',
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs shadow-xl transition-all duration-200 ${colors[type] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 3800);
}

// ---------- 全域錯誤防護 ----------
if (typeof window !== 'undefined') {
  window.addEventListener('error', (ev) => {
    try {
      const msg = ev && ev.message ? String(ev.message) : '發生未知頁面錯誤';
      showToast(`系統例外：${msg}（請重新整理頁面）`, 'error');
    } catch (_) {}
  });
  window.addEventListener('unhandledrejection', (ev) => {
    try {
      const reason = ev && ev.reason ? (ev.reason.message || String(ev.reason)) : '非同步作業失敗';
      showToast(`操作異常：${reason}`, 'warn');
    } catch (_) {}
  });
}

// ---------- 應用程式狀態與模組協調 ----------
const uiState = {
  activeTab: 'dashboard',
  costMethod: 'avg',
  theme: 'dark',
  navRange: 'ALL',
  showDrawdown: true,
  allocMode: 'stock',
  rankScope: 'all',
  realizedPeriod: 'year',
  holdingOnly: true,
  categoryFilter: 'ALL',
  searchQuery: '',
  sortKey: 'marketValue',
  sortDir: 'desc',
  dtSearch: '',
  dtRangePreset: 'ALL',
  dtDateFrom: '',
  dtDateTo: '',
  dtTrendPeriod: 'month',
  drawerCode: null,
  drawerTab: 'tx',
};

let appData = null;
let latestSummary = null;

function applyTheme() {
  const prefs = getUiPrefs();
  uiState.theme = prefs.theme;
  const html = document.documentElement;
  if (prefs.theme === 'dark') {
    html.classList.add('dark');
  } else {
    html.classList.remove('dark');
  }
}

function updateSegmentedButtons() {
  document.querySelectorAll('[data-cost-mode]').forEach((btn) => {
    const active = btn.dataset.costMode === uiState.costMethod;
    btn.className = `px-2.5 py-1.5 rounded-md font-medium transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-600 dark:text-sky-400 shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.nav-range-btn').forEach((btn) => {
    const active = btn.dataset.range === uiState.navRange;
    btn.className = `nav-range-btn px-2 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.alloc-mode-btn').forEach((btn) => {
    const active = btn.dataset.alloc === uiState.allocMode;
    btn.className = `alloc-mode-btn px-2 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.rank-scope-btn').forEach((btn) => {
    const active = btn.dataset.scope === uiState.rankScope;
    btn.className = `rank-scope-btn px-2.5 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.period-btn').forEach((btn) => {
    const active = btn.dataset.period === uiState.realizedPeriod;
    btn.className = `period-btn px-2.5 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.dt-range-btn').forEach((btn) => {
    const active = btn.dataset.dtRange === uiState.dtRangePreset;
    btn.className = `dt-range-btn px-2 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  document.querySelectorAll('.dt-trend-period-btn').forEach((btn) => {
    const active = btn.dataset.dtPeriod === uiState.dtTrendPeriod;
    btn.className = `dt-trend-period-btn px-2.5 py-1 rounded-md transition ${
      active ? 'bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  });

  const holdBtn = document.getElementById('btnFilterHolding');
  const allBtn = document.getElementById('btnFilterAllStocks');
  if (holdBtn) {
    holdBtn.className = `px-3 py-1.5 rounded-md font-medium transition ${
      uiState.holdingOnly ? 'bg-white dark:bg-slate-950 text-sky-500 shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  }
  if (allBtn) {
    allBtn.className = `px-3 py-1.5 rounded-md font-medium transition ${
      !uiState.holdingOnly ? 'bg-white dark:bg-slate-950 text-sky-500 shadow-xs' : 'text-slate-500 dark:text-slate-400'
    }`;
  }
}

const NOTES_STORAGE_KEY = 'tw_stock_analysis_notes_v1';
let latestNotesByCode = {};

const ctx = {
  uiState,
  getAppData: () => appData,
  setAppData: (next) => { appData = next; },
  getLatestSummary: () => latestSummary,
  getNotesByCode: () => latestNotesByCode,
  getVault: () => globalThis.TWStockVault,
  fmtInt,
  fmtNum,
  fmtSigned,
  fmtPct,
  pnlClass,
  showToast,
  updateSegmentedButtons,
  recomputeAndRenderAll: () => recomputeAndRenderAll(),
  switchTab: (tabName) => switchTab(tabName),
  saveState: (...args) => storage.saveState(...args),
  readVaultJsonSafe: (...args) => storage.readVaultJsonSafe(...args),
  writeVaultJsonSafe: (...args) => storage.writeVaultJsonSafe(...args),
  scheduleAutoHistBackfill: (...args) => navBackfill.scheduleAutoHistBackfill(...args),
  syncAfterLedgerChange: (...args) => syncAfterLedgerChange(...args),
  openDividendInferModal: (code = '') => divInfer.openDividendInferModal(code),
  openClearHistoryModal: () => openClearHistoryModal(),
  openEtfWeightsModal: (code = '') => etfWeights.openModal(code),
  storage: null,
  charts: null,
  tables: null,
  drawer: null,
  prices: null,
  navBackfill: null,
  divInfer: null,
  etfWeights: null,
};

const storage = createStorageManager(ctx);
const charts = createChartsManager(ctx);
const tables = createTablesManager(ctx);
const drawer = createDrawerManager(ctx);
const prices = createPricesManager(ctx);
const navBackfill = createNavBackfillController(ctx);
const divInfer = createDividendInferController(ctx);
const etfWeights = createEtfWeightsController(ctx);

ctx.storage = storage;
ctx.charts = charts;
ctx.tables = tables;
ctx.drawer = drawer;
ctx.prices = prices;
ctx.navBackfill = navBackfill;
ctx.divInfer = divInfer;
ctx.etfWeights = etfWeights;

async function syncAfterLedgerChange(opts = {}) {
  const {
    reason = 'ledger_change',
    fetchPrices = true,
    forceSnapshot = true,
    warnOnFail = true,
    backfill = true,
  } = opts;
  let priceRes = null;
  try {
    if (fetchPrices) {
      priceRes = await prices.handleFetchLatestPrices({
        auto: true,
        forceSnapshot,
        warnOnFail,
      });
    }
  } finally {
    if (backfill) {
      navBackfill.scheduleAutoHistBackfill(reason);
    }
  }
  return priceRes;
}

function hydrateDynamicSymbolDict() {
  const cached = storage.readVaultJsonSafe('tw_stock_symbol_dict_v1', null);
  if (cached) {
    if (typeof cached.compact === 'string' && cached.compact.trim()) {
      importCompactDict(cached.compact, true);
    } else if (Array.isArray(cached.entries)) {
      registerDynamicStocks(cached.entries, true);
    }
  }
  if (appData && Array.isArray(appData.stocks) && appData.stocks.length > 0) {
    registerDynamicStocks(appData.stocks, true);
  }
}

let isSyncingSymbolDict = false;
async function maybeSyncMarketSymbolDict() {
  const Vault = globalThis.TWStockVault;
  if (isSyncingSymbolDict || !Vault || !Vault.isUnlocked()) return;
  const cached = storage.readVaultJsonSafe('tw_stock_symbol_dict_v1', null);
  const updatedMs = cached && cached.updatedAt ? Date.parse(cached.updatedAt) : NaN;
  const ageDays = Number.isFinite(updatedMs) ? (Date.now() - updatedMs) / 86400000 : Infinity;
  const needSync = !cached || ageDays > 7 || getDictSize() < 100;
  if (!needSync) return;

  isSyncingSymbolDict = true;
  try {
    const token = navBackfill.getFinmindTokenFromVault ? navBackfill.getFinmindTokenFromVault() : '';
    const res = await fetchMarketSymbolDict({ token });
    if (!Vault.isUnlocked()) return;
    if (res && res.count > 0 && res.compact) {
      storage.writeVaultJsonSafe('tw_stock_symbol_dict_v1', {
        updatedAt: todayLocalISO(),
        count: res.count,
        compact: res.compact,
      });
      tables.populateStockDatalistAndCategoryFilter();
    }
  } catch (_) {
    // 離線或限流時靜默保留現有種子／快取
  } finally {
    isSyncingSymbolDict = false;
  }
}

function renderCurrentTab() {
  if (!latestSummary) return;
  if (uiState.activeTab === 'dashboard') charts.renderDashboard();
  else if (uiState.activeTab === 'stocks') tables.renderStockTable();
  else if (uiState.activeTab === 'daytrade') tables.renderDayTradeTab();
  else if (uiState.activeTab === 'ledger') tables.renderLedgerTab();
}

function switchTab(tabName) {
  uiState.activeTab = tabName;
  document.querySelectorAll('.tab-panel').forEach((el) => el.classList.add('hidden'));
  const target = document.getElementById(`tab-${tabName}`);
  if (target) target.classList.remove('hidden');

  document.querySelectorAll('.main-tab').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.className = `main-tab px-4 py-2.5 text-sm font-medium border-b-2 transition whitespace-nowrap ${
      active
        ? 'border-rose-500 text-rose-500 dark:text-rose-400 font-semibold'
        : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
    }`;
  });
  renderCurrentTab();
}

function recomputeAndRenderAll() {
  const rawNotes = storage.readVaultJsonSafe(NOTES_STORAGE_KEY, {});
  latestNotesByCode = rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes) ? rawNotes : {};
  latestSummary = calcPortfolioSummary(appData, uiState.costMethod, todayLocalISO(), latestNotesByCode);
  updateSegmentedButtons();
  tables.populateStockDatalistAndCategoryFilter();

  const lastSnap = appData.navSnapshots.length
    ? appData.navSnapshots[appData.navSnapshots.length - 1].date
    : '--';
  document.getElementById('headerMetaSubtitle').innerHTML =
    `最新快照：<span class="font-mono">${escapeHtml(lastSnap)}</span> ｜ 目前持股：<span class="font-semibold">${latestSummary.holdingCount}</span> 檔 ｜ 成本模式：<span class="text-sky-500 font-semibold">${uiState.costMethod === 'avg' ? '移動平均' : 'FIFO'}</span> ｜ 快捷鍵：<kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">/</kbd> 搜尋 <kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">N</kbd> 記帳`;

  renderCurrentTab();
  if (uiState.drawerCode) drawer.renderDrawerContent();
}

// ---------- 一鍵清除歷史交易紀錄（庫存）視窗 ----------
function openClearHistoryModal() {
  document.getElementById('backupDropdown')?.classList.add('hidden');
  const modal = document.getElementById('clearHistoryModal');
  if (!modal) return;
  const chkStocks = document.getElementById('chkClearStocksTx');
  const chkSnaps = document.getElementById('chkClearSnapshots');
  const chkDt = document.getElementById('chkClearDayTrades');
  const chkLoans = document.getElementById('chkClearLoansFlows');
  const confirmBtn = document.getElementById('btnConfirmClearHistory');
  const metaEl = document.getElementById('clearHistoryCounts');
  if (chkStocks) chkStocks.checked = true;
  if (chkSnaps) chkSnaps.checked = true;
  if (chkDt) chkDt.checked = false;
  if (chkLoans) chkLoans.checked = false;
  if (metaEl) {
    const loansLen = ((appData.loanConfig && appData.loanConfig.loans) || []).length;
    metaEl.textContent = `目前帳上：${appData.stocks.length} 檔標的、${appData.transactions.length} 筆明細、${appData.navSnapshots.length} 筆快照、${appData.dayTrades.length} 筆當沖、${loansLen} 筆借款／${appData.monthlyPayments.length} 筆繳款／${(appData.capitalFlows || []).length} 筆資金進出`;
  }
  const syncBtn = () => {
    const any = Boolean(chkStocks?.checked || chkSnaps?.checked || chkDt?.checked || chkLoans?.checked);
    if (confirmBtn) confirmBtn.disabled = !any;
  };
  syncBtn();
  modal.classList.remove('hidden');
}

function closeClearHistoryModal() {
  document.getElementById('clearHistoryModal')?.classList.add('hidden');
}

function bindClearHistoryEvents() {
  document.getElementById('btnOpenClearHistoryModal')?.addEventListener('click', openClearHistoryModal);
  document.getElementById('btnOpenClearHistoryFromStocks')?.addEventListener('click', openClearHistoryModal);
  document.getElementById('btnCloseClearHistoryModal')?.addEventListener('click', closeClearHistoryModal);
  document.getElementById('btnCancelClearHistory')?.addEventListener('click', closeClearHistoryModal);
  document.getElementById('btnExportBeforeClear')?.addEventListener('click', () => {
    storage.exportJsonBackup();
  });

  ['chkClearStocksTx', 'chkClearSnapshots', 'chkClearDayTrades', 'chkClearLoansFlows'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', () => {
      const any = ['chkClearStocksTx', 'chkClearSnapshots', 'chkClearDayTrades', 'chkClearLoansFlows'].some(
        (cid) => document.getElementById(cid)?.checked
      );
      const confirmBtn = document.getElementById('btnConfirmClearHistory');
      if (confirmBtn) confirmBtn.disabled = !any;
    });
  });

  document.getElementById('btnConfirmClearHistory')?.addEventListener('click', () => {
    const scopes = {
      stocksAndTx: Boolean(document.getElementById('chkClearStocksTx')?.checked),
      snapshots: Boolean(document.getElementById('chkClearSnapshots')?.checked),
      dayTrades: Boolean(document.getElementById('chkClearDayTrades')?.checked),
      loansAndFlows: Boolean(document.getElementById('chkClearLoansFlows')?.checked),
    };
    const cleared = storage.clearPortfolioHistory(scopes);
    closeClearHistoryModal();
    if (cleared.length > 0) {
      showToast(`已清除：${cleared.join('、')}！`, 'success');
    }
  });
}

function bindEvents() {
  document.querySelectorAll('.main-tab').forEach((btn) =>
    btn.addEventListener('click', () => switchTab(btn.dataset.tab))
  );

  document.querySelectorAll('[data-cost-mode]').forEach((btn) =>
    btn.addEventListener('click', () => {
      uiState.costMethod = btn.dataset.costMode;
      storage.saveState();
      recomputeAndRenderAll();
    })
  );

  document.getElementById('btnToggleTheme')?.addEventListener('click', () => {
    const nextTheme = uiState.theme === 'dark' ? 'light' : 'dark';
    saveUiPrefs({ theme: nextTheme });
    uiState.theme = nextTheme;
    applyTheme();
    storage.saveState();
    renderCurrentTab();
  });

  document.getElementById('btnFetchPrices')?.addEventListener('click', prices.handleFetchLatestPrices);
  document.getElementById('btnRecordSnapshot')?.addEventListener('click', storage.recordTodayNavSnapshot);

  // Backup menu (optional legacy anchors)
  const backupBtn = document.getElementById('btnBackupMenu');
  const backupMenu = document.getElementById('backupDropdown');
  if (backupBtn && backupMenu) {
    backupBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      backupMenu.classList.toggle('hidden');
    });
    document.addEventListener('click', () => backupMenu.classList.add('hidden'));
  }
  document.getElementById('btnResetInitial')?.addEventListener('click', storage.resetToInitialData);

  // Dashboard chart controls
  document.querySelectorAll('.nav-range-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      uiState.navRange = btn.dataset.range;
      storage.saveState();
      updateSegmentedButtons();
      charts.renderChartNavHistory();
    })
  );
  document.getElementById('chkShowDrawdown').checked = uiState.showDrawdown;
  document.getElementById('chkShowDrawdown').addEventListener('change', (e) => {
    uiState.showDrawdown = e.target.checked;
    storage.saveState();
    charts.renderChartNavHistory();
  });
  document.querySelectorAll('.alloc-mode-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      uiState.allocMode = btn.dataset.alloc;
      storage.saveState();
      updateSegmentedButtons();
      charts.renderChartAllocation();
    })
  );
  document.querySelectorAll('.rank-scope-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      uiState.rankScope = btn.dataset.scope;
      storage.saveState();
      updateSegmentedButtons();
      charts.renderChartPnlRank();
    })
  );
  document.querySelectorAll('.period-btn').forEach((btn) =>
    btn.addEventListener('click', () => {
      uiState.realizedPeriod = btn.dataset.period;
      storage.saveState();
      updateSegmentedButtons();
      charts.renderChartRealizedTrend();
    })
  );

  tables.bindTableAndFormEvents();
  bindBatchImportControllers(ctx);
  drawer.bindDrawerEvents();
  divInfer.bindEvents();
  etfWeights.bindEvents();
  bindClearHistoryEvents();
  bindHelpTipPopover();

  // Keyboard Shortcuts
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) || '';
    const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag);
    if (e.key === 'Escape') {
      hideHelpPopover();
      drawer.closeDrawer();
      divInfer.closeModal();
      etfWeights.closeModal();
      closeClearHistoryModal();
      return;
    }
    if (typing) return;
    if (e.key === '/') {
      e.preventDefault();
      switchTab('stocks');
      setTimeout(() => document.getElementById('inputStockSearch').focus(), 30);
    } else if (e.key === 'n' || e.key === 'N') {
      e.preventDefault();
      switchTab('ledger');
      setTimeout(() => document.getElementById('txCode').focus(), 30);
    }
  });
}

async function startApp() {
  const Vault = globalThis.TWStockVault;
  if (!Vault) {
    showToast('加密金庫模組尚未載入，請重新整理頁面。', 'error');
    return;
  }

  function registerDockHooks() {
    if (!globalThis.TWStock || !globalThis.TWStock.Dock || typeof globalThis.TWStock.Dock.registerPageHooks !== 'function') {
      return;
    }
    globalThis.TWStock.Dock.registerPageHooks({
      exportExcel: () => storage.exportExcelWorkbook(),
      clearPortfolioHistory: (scopes) => storage.clearPortfolioHistory(scopes),
      onPortfolioRestored: () => {
        storage.loadState();
        hydrateDynamicSymbolDict();
        recomputeAndRenderAll();
        void syncAfterLedgerChange({ reason: 'dock_restore', forceSnapshot: true, warnOnFail: true });
      },
      getSessionStatus: () => {
        const draftIds = ['txCode', 'txPrice', 'txShares'];
        const draftCount = draftIds.filter((id) => {
          const el = document.getElementById(id);
          return el && String(el.value || '').trim().length > 0;
        }).length;
        const runningTasks = [];
        const fetchBtn = document.getElementById('btnFetchPrices');
        if ((prices && prices.isFetching && prices.isFetching()) || (fetchBtn && fetchBtn.disabled)) runningTasks.push('更新股價中');
        if (isSyncingSymbolDict) runningTasks.push('同步台股代號字典');
        return { draftCount, runningTasks };
      },
    });
  }

  onUiPrefsChange((prefs) => {
    uiState.theme = prefs.theme;
    applyTheme();
    renderCurrentTab();
  });

  const hasSeed = Boolean(
    globalThis.INITIAL_PORTFOLIO_DATA &&
      Array.isArray(globalThis.INITIAL_PORTFOLIO_DATA.stocks) &&
      globalThis.INITIAL_PORTFOLIO_DATA.stocks.length > 0
  );
  await Vault.boot({ hasLocalSeed: hasSeed });
  storage.loadState();
  hydrateDynamicSymbolDict();
  applyTheme();
  bindEvents();
  registerDockHooks();
  createPageGuideController({
    getFormulaEntry: (key) => {
      const s = latestSummary || {};
      const methodLabel = uiState.costMethod === 'fifo' ? 'FIFO 先進先出' : '移動平均法';
      const totalEquityIn = (Number(s.totalBankPayments) || 0) + (Number(s.latestLoanBalance) || 0) + (Number(s.totalNetCapitalIn) || 0);
      if (key === 'kpi-equity') {
        const mrText = s.overallMaintenanceRatio !== null && s.overallMaintenanceRatio !== undefined
          ? `${(s.overallMaintenanceRatio * 100).toFixed(1)}%`
          : '目前無融資／融券';
        return {
          title: '現有持股帳面淨權益',
          summary: '代表目前所有持股依最新收盤價換算後的淨值（已扣除預估賣出稅費與融資借款負債）。',
          formulaLines: [
            `目前持股淨權益 = $${fmtInt(s.totalStockValue || 0)}（${s.holdingCount || 0} 檔持股）`,
            `融資餘額負債 = $${fmtInt(s.totalMarginLoan || 0)}`,
            `整戶維持率 = ${mrText}`,
          ],
          tip: '點擊「⚡ 更新股價並快照」可更新今日最新收盤價與淨值紀錄。',
        };
      }
      if (key === 'kpi-pnl') {
        return {
          title: '累計總收益（已實現＋未實現）',
          summary: '加總所有歷史賣出損益、現金股利以及目前仍持有部位的帳面浮動損益。',
          formulaLines: [
            `已實現含息 = ${fmtSigned(s.totalRealizedPnl || 0)}（含股利 $${fmtInt(s.totalDividends || 0)}）`,
            `帳面未實現 = ${fmtSigned(s.totalUnrealizedPnl || 0)}`,
            `合計 = ${fmtSigned(s.totalCombinedPnl || 0)}`,
          ],
          tip: `目前採用「${methodLabel}」計算未實現與已實現成本，可在頂部隨時切換比較。`,
        };
      }
      if (key === 'kpi-roi') {
        return {
          title: '整體投資報酬率',
          summary: '累計總收益相對於總投入資金（銀行繳款＋餘款＋自有增資）的百分比報酬。',
          formulaLines: [
            `總投入基底 = 繳款 $${fmtInt(s.totalBankPayments || 0)} + 餘款 $${fmtInt(s.latestLoanBalance || 0)} + 增資 $${fmtInt(s.totalNetCapitalIn || 0)} = $${fmtInt(totalEquityIn)}`,
            `整體報酬率 = ${fmtSigned(s.totalCombinedPnl || 0)} ÷ $${fmtInt(totalEquityIn)} ≈ ${fmtPct(s.overallRoi, 2, true)}`,
          ],
          tip: '若分批投入時間差距大，建議同時參考「XIRR 年化報酬率」更能反映時間價值。',
        };
      }
      if (key === 'kpi-xirr') {
        return {
          title: '整體股票 / 自有資金 XIRR 年化',
          summary: '將不同日期的每筆買進、賣出、配息與目前淨值，折算為等效年化報酬率。',
          formulaLines: [
            `整體股票 XIRR = ${fmtPct(s.stockXirr, 2, true)}（股票現金流）`,
            `自有資金 XIRR = ${fmtPct(s.equityXirr, 2, true)}（含借款／增資）`,
          ],
          tip: '當自有資金 XIRR 高於股票 XIRR，代表槓桿資金的投資效率高於借款利率成本。',
        };
      }
      if (key === 'cost-mode') {
        return {
          title: '成本計算法：移動平均 vs FIFO',
          summary: '僅改變已實現與未實現的成本分攤口徑，不影響總資產淨值與累計總收益。',
          formulaLines: [
            `目前模式：${methodLabel}`,
            '移動平均：每次買進更新加權均價',
            'FIFO 先進先出：賣出優先扣除最早買進批號',
          ],
          tip: '切換後所有 KPI、排行圖與明細抽屜會即時重算，不修改原始交易紀錄。',
        };
      }
      if (key === 'nav-mdd') {
        const mddTxt = document.getElementById('mddBadge')?.textContent?.trim() || '最大回撤 --';
        return {
          title: '區間最大回撤（MDD）',
          summary: '衡量選定區間內，資產淨值從歷史最高峰跌落至後續波谷的最大百分比跌幅。',
          formulaLines: [
            `目前顯示：${mddTxt}`,
            'MDD = (波谷淨值 − 前期高峰淨值) ÷ 前期高峰淨值',
          ],
          tip: '勾選「疊加回撤曲線」可同時觀察回撤深度與修復時間。',
        };
      }
      if (key === 'alloc-lookthrough') {
        return {
          title: '持股配置與 ETF 穿透曝險',
          summary: '切換「穿透 ETF」模式後，系統會依 ETF 成分股權重把間接持股拆回個股合併計算。',
          formulaLines: [
            `目前持股檔數：${s.holdingCount || 0} 檔`,
            '單股實質曝險 = 直接持股市值 + Σ(ETF 市值 × 該股權重)',
          ],
          tip: '可點擊「⚙ ETF 成分股比例」自行更新或貼上各檔 ETF 最新權重。',
        };
      }
      return null;
    },
    steps: [
      {
        selector: '#kpiGrid',
        title: '四大核心資產指標與維持率',
        body: '這裡彙總您目前的持股淨權益、累計總收益、整體報酬率與 XIRR 年化報酬；若有融資融券部位也會同步顯示整戶維持率。',
        tip: '點擊頂部「ⓘ 引導」可隨時查看每個數字代入真實帳務後的算式。',
        beforeShow: () => switchTab('dashboard'),
      },
      {
        selector: '#btnFetchPrices',
        title: '一鍵更新股價與快照',
        body: '可即時同步最新收盤價並記錄當日淨值快照；左側切換器也能在「移動平均」與「FIFO 先進先出」間即時比對損益。',
        beforeShow: () => switchTab('dashboard'),
      },
      {
        selector: '#chartNavHistory',
        title: '資產淨值與最大回撤走勢',
        body: '檢視總資產淨值、扣除借款餘款後的純獲利曲線，並可切換 3M / 6M / 1Y / 3Y / ALL 或疊加歷史回撤百分比。',
        beforeShow: () => switchTab('dashboard'),
      },
      {
        selector: '#chartAllocation',
        title: '持股配置與 ETF 穿透分析',
        body: '除了依個股、類別與含現金檢視，還能切換「穿透 ETF」算出您實際對單一權值股的集中度風險。',
        beforeShow: () => switchTab('dashboard'),
      },
      {
        selector: '#tab-stocks',
        title: '股票總表與個股明細抽屜',
        body: '支援依分類、關鍵字篩選與排序；點擊任一標的列即可打開抽屜檢視交易明細、筆記與「除權息自動推算」。',
        beforeShow: () => switchTab('stocks'),
      },
      {
        selector: '#tab-ledger',
        title: '新增交易、批次匯入與範本下載',
        body: '支援單筆買賣／融資券／配息配股與 Excel / CSV / ODS 批次匯入，亦可直接點「📥 下載範例範本」取得空白或示範檔。',
        beforeShow: () => switchTab('ledger'),
      },
      {
        selector: '#twDockSettingsMenu .dock-submenu-panel',
        title: '共用設定選單與加密備份',
        body: '集中管理 7 大功能：備份／匯出（.vault.enc 與跨平台 Excel/ODS/CSV/JSON/Markdown）、資安金庫（主密碼與救援金鑰）、金鑰與 AI 設定、風格主題（深淺色／紅漲綠跌／密度）、檢查更新、清除重置與登出。',
        tip: '導覽結束後可隨時點底部「設定」開啟，或點頂部「🎯 導覽」重播。',
        beforeShow: () => { globalThis.TWStock?.Dock?.openSubmenu?.(); },
        afterHide: () => { globalThis.TWStock?.Dock?.closeSubmenu?.(); },
      },
    ],
    onStop: () => { globalThis.TWStock?.Dock?.closeSubmenu?.(); },
  });
  tables.toggleTxFormVisibility();
  switchTab('dashboard');
  recomputeAndRenderAll();
  setTimeout(async () => {
    await maybeSyncMarketSymbolDict();
    await prices.handleFetchLatestPrices({ auto: true });
    await navBackfill.maybeAutoBackfillHistoricalNav('boot');
  }, 150);
  Vault.onLock(() => {
    appData = {
      stocks: [],
      transactions: [],
      dayTrades: [],
      monthlyPayments: [],
      navSnapshots: [],
      capitalFlows: [],
      etfHoldings: {},
      annualStats: [],
      loanConfig: { bankDisbursement: 0, loans: [] },
    };
  });
  Vault.onUnlock(() => {
    storage.loadState();
    hydrateDynamicSymbolDict();
    applyTheme();
    recomputeAndRenderAll();
    setTimeout(async () => {
      await maybeSyncMarketSymbolDict();
      await prices.handleFetchLatestPrices({ auto: true });
      await navBackfill.maybeAutoBackfillHistoricalNav('unlock');
    }, 150);
  });
}

// ---------- 共用懸浮說明氣泡（XIRR 解釋等，position: fixed 防表格裁切） ----------
const HELP_TIPS = {
  'xirr-portfolio':
    '<div class="font-semibold mb-1">XIRR（延伸內部報酬率）</div>' +
    '把<strong>不同時間點</strong>的每一筆入金、出金、配息與目前淨值都換算成<strong>等效年化報酬率</strong>，比單純總報酬率更能反映資金投入時間長短。<br/>' +
    '<div class="mt-1.5 text-[11px] opacity-90">• <strong>整體股票 XIRR</strong>：只看股票買賣與配息現金流<br/>• <strong>自有資金 XIRR</strong>：從自己口袋（含借款繳款／增提）算起的年化報酬</div>',
  'xirr-stock':
    '<div class="font-semibold mb-1">個股 XIRR（年化報酬率）</div>' +
    '考量該標的<strong>每筆買進、賣出、配息的確切日期</strong>與目前帳面淨值所算出的等效年化報酬率；持有期間很短或現金流單向時，數值波動會較大。',
};

let activeHelpTipAnchor = null;
let helpTipPinned = false;

function buildTargetOriginPopoverHtml(code) {
  const m = latestSummary && Array.isArray(latestSummary.stockMetrics)
    ? latestSummary.stockMetrics.find((x) => x.code === code)
    : null;
  if (!m || !m.targetPrice || !m.targetPriceMeta) return '';
  const meta = m.targetPriceMeta;
  const isHit = m.currentPrice >= m.targetPrice;
  const gapPct = m.currentPrice > 0 ? ((m.targetPrice - m.currentPrice) / m.currentPrice) * 100 : null;
  const anaUrl = `analysis.html?code=${encodeURIComponent(m.code)}&tab=analysis`;
  const scopeNote = meta.fromNotes
    ? '資料來源：看盤頁「📝 基本面與展望」分頁（與「技術分析」分頁的 TP1／TP2 停利價各自獨立）'
    : '資料來源：帳務本舊欄位（stock.analysis），非看盤頁「技術分析」分頁';
  const statusLine = isHit
    ? `帳務現價 $${fmtNum(m.currentPrice, 2)} ≥ 目標價 $${fmtNum(m.targetPrice, 1)} → 觸發「🎯 達目標價」`
    : gapPct !== null
      ? `帳務現價 $${fmtNum(m.currentPrice, 2)} 距目標價 $${fmtNum(m.targetPrice, 1)} 空間 ${gapPct >= 0 ? '+' : ''}${gapPct.toFixed(2)}%`
      : `目標價 $${fmtNum(m.targetPrice, 1)}`;
  const showAlts =
    Array.isArray(meta.alternatives) &&
    meta.alternatives.length > 0 &&
    (meta.alternatives.length > 1 || meta.alternatives[0].provider !== meta.sourceKey);
  const altsHtml = showAlts
    ? `<div class="tp-pop-alts">
        <div class="tp-pop-alts-title">「基本面與展望」分頁已存目標價對照（${meta.hasBothLocalAndAi ? '本機與 AI 皆有紀錄' : `共 ${meta.alternatives.length} 組`}）</div>
        ${meta.alternatives
          .map(
            (alt) => `<div class="tp-pop-alt-item">
              <div class="tp-pop-alt-head">
                <span class="font-medium">${alt.icon} ${escapeHtml(alt.modelTag || alt.shortLabel)}${alt.updatedAt ? ` <span class="tp-pop-alt-ts font-mono">${escapeHtml(alt.updatedAt)}</span>` : ''}</span>
                <span class="tabular-nums font-semibold whitespace-nowrap">$${fmtNum(alt.targetPrice, 1)}${alt.isActive ? ' <span class="tp-pop-active-tag">目前採用</span>' : ''}</span>
              </div>
              <div class="tp-pop-alt-basis">${escapeHtml(alt.targetPriceBasis)}</div>
            </div>`
          )
          .join('')}
      </div>`
    : '';
  return `<a href="${escapeHtml(anaUrl)}" class="tp-pop-card-link" title="點擊前往 ${escapeHtml(m.code)} 基本面與展望分頁">
    <div class="tp-pop-header">
      <div class="font-semibold">目標價 $${fmtNum(m.targetPrice, 1)}（${escapeHtml(m.code)} ${escapeHtml(m.name)}）</div>
      <div class="flex flex-wrap items-center gap-1.5 mt-1">
        <span class="tp-origin-badge ${meta.badgeClass}">${meta.icon} ${escapeHtml(meta.label)}</span>
        ${meta.modelTag && meta.modelTag !== meta.label ? `<span class="text-[10px] opacity-75">${escapeHtml(meta.modelTag)}</span>` : ''}
        ${meta.updatedAt ? `<span class="text-[10px] opacity-70 font-mono">${escapeHtml(meta.updatedAt)}</span>` : ''}
      </div>
    </div>
    <div class="tp-pop-scope-note">${escapeHtml(scopeNote)}</div>
    <div class="tp-pop-status ${isHit ? 'rise-text' : ''}">${escapeHtml(statusLine)}</div>
    <div class="tp-pop-basis-wrap">
      <div class="tp-pop-section-title">計算依據</div>
      <div class="tp-pop-basis">${escapeHtml(meta.basis)}</div>
    </div>
    ${altsHtml}
    <div class="tp-pop-cta">📝 點擊此卡片直接前往「基本面與展望」切換來源或修改目標價 →</div>
  </a>`;
}

function hideHelpPopover() {
  const pop = document.getElementById('floatingHelpPopover');
  if (pop) {
    pop.classList.add('hidden');
    pop.classList.remove('help-tip-popover--wide');
  }
  activeHelpTipAnchor = null;
  helpTipPinned = false;
}

function showHelpPopover(anchor, pinned = false) {
  const pop = document.getElementById('floatingHelpPopover');
  if (!pop || !anchor) return;
  const originCode = anchor.dataset.targetOriginCode;
  const isTargetOrigin = Boolean(originCode);
  const html = isTargetOrigin ? buildTargetOriginPopoverHtml(originCode) : HELP_TIPS[anchor.dataset.helpTip];
  if (!html) return;

  pop.innerHTML = html;
  pop.classList.toggle('help-tip-popover--wide', isTargetOrigin);
  pop.classList.remove('hidden');
  activeHelpTipAnchor = anchor;
  helpTipPinned = pinned;

  const rect = anchor.getBoundingClientRect();
  const popW = pop.offsetWidth || (isTargetOrigin ? 390 : 290);
  const popH = pop.offsetHeight || (isTargetOrigin ? 180 : 110);
  const pad = 10;

  let left = rect.left + rect.width / 2 - popW / 2;
  left = Math.max(pad, Math.min(window.innerWidth - popW - pad, left));

  let top = rect.bottom + 8;
  if (top + popH > window.innerHeight - pad) {
    top = Math.max(pad, rect.top - popH - 8);
  }

  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
}

function bindHelpTipPopover() {
  const tipSelector = '[data-help-tip], [data-target-origin-code]';
  document.addEventListener('mouseover', (e) => {
    const btn = e.target.closest?.(tipSelector);
    if (!btn || helpTipPinned) return;
    showHelpPopover(btn, false);
  });
  document.addEventListener('mouseout', (e) => {
    const btn = e.target.closest?.(tipSelector);
    if (!btn || helpTipPinned) return;
    const rel = e.relatedTarget;
    if (rel && (btn.contains(rel) || document.getElementById('floatingHelpPopover')?.contains(rel))) return;
    hideHelpPopover();
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.(tipSelector);
    if (btn) {
      e.preventDefault();
      e.stopPropagation();
      if (activeHelpTipAnchor === btn && helpTipPinned) hideHelpPopover();
      else showHelpPopover(btn, true);
      return;
    }
    const pop = document.getElementById('floatingHelpPopover');
    if (pop && !pop.contains(e.target)) hideHelpPopover();
  });
  window.addEventListener('scroll', () => {
    if (activeHelpTipAnchor && !helpTipPinned) hideHelpPopover();
  }, true);
  const popEl = document.getElementById('floatingHelpPopover');
  if (popEl) {
    popEl.addEventListener('mouseleave', (e) => {
      if (helpTipPinned) return;
      const rel = e.relatedTarget;
      if (rel && activeHelpTipAnchor && activeHelpTipAnchor.contains(rel)) return;
      hideHelpPopover();
    });
  }
}

if (typeof document !== 'undefined') {
  startApp();
}
