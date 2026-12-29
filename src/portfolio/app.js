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

const ctx = {
  uiState,
  getAppData: () => appData,
  setAppData: (next) => { appData = next; },
  getLatestSummary: () => latestSummary,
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
  latestSummary = calcPortfolioSummary(appData, uiState.costMethod, todayLocalISO());
  updateSegmentedButtons();
  tables.populateStockDatalistAndCategoryFilter();

  const lastSnap = appData.navSnapshots.length
    ? appData.navSnapshots[appData.navSnapshots.length - 1].date
    : '--';
  document.getElementById('headerMetaSubtitle').innerHTML =
    `最新快照：<span class="font-mono">${escapeHtml(lastSnap)}</span> ｜ 目前持倉：<span class="font-semibold">${latestSummary.holdingCount}</span> 檔 ｜ 成本模式：<span class="text-sky-500 font-semibold">${uiState.costMethod === 'avg' ? '移動平均' : 'FIFO'}</span> ｜ 快捷鍵：<kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">/</kbd> 搜尋 <kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">N</kbd> 記帳`;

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

function hideHelpPopover() {
  const pop = document.getElementById('floatingHelpPopover');
  if (pop) pop.classList.add('hidden');
  activeHelpTipAnchor = null;
  helpTipPinned = false;
}

function showHelpPopover(anchor, pinned = false) {
  const pop = document.getElementById('floatingHelpPopover');
  if (!pop || !anchor) return;
  const key = anchor.dataset.helpTip;
  const html = HELP_TIPS[key];
  if (!html) return;

  pop.innerHTML = html;
  pop.classList.remove('hidden');
  activeHelpTipAnchor = anchor;
  helpTipPinned = pinned;

  const rect = anchor.getBoundingClientRect();
  const popW = pop.offsetWidth || 290;
  const popH = pop.offsetHeight || 110;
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
  document.addEventListener('mouseover', (e) => {
    const btn = e.target.closest?.('[data-help-tip]');
    if (!btn || helpTipPinned) return;
    showHelpPopover(btn, false);
  });
  document.addEventListener('mouseout', (e) => {
    const btn = e.target.closest?.('[data-help-tip]');
    if (!btn || helpTipPinned) return;
    const rel = e.relatedTarget;
    if (rel && (btn.contains(rel) || document.getElementById('floatingHelpPopover')?.contains(rel))) return;
    hideHelpPopover();
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-help-tip]');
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
}

if (typeof document !== 'undefined') {
  startApp();
}
