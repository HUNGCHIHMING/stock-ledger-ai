import {
  Data,
  isEtfSymbol,
  aggregateCandles,
  fetchStockBundle,
  fetchStockHistoryBackfill,
  fetchStockAdjustmentEvents,
  getRequiredHistoryStartDate,
  computeAdjustedCandles,
  readLocalPortfolioBridge,
} from '../data/index.js';
import {
  Indicators,
  calcAll,
  calcQuickDiagnosis,
} from '../indicators/index.js';
import {
  AI,
  getEffectiveConfig,
} from '../ai/index.js';
import { escapeHtml } from '../shared/format.js';
import { onUiPrefsChange } from '../shared/ui_prefs.js';
import { createPageGuideController } from '../shared/guide_tour.js';
import {
  WATCHLIST_KEY,
  MANUAL_FIN_KEY,
  fmtNum,
  fmtInt,
  pnlClass,
  showToast,
  loadJsonStorage,
  saveJsonStorage,
  setTechActiveProvider,
  setMarketActiveProvider,
  setFinActiveProvider,
  setOutlookActiveProvider,
} from './cache.js';
import { createAnalysisCharts } from './charts.js';
import { createStockTabs } from './tabs_stock.js';
import { createMarketTabs } from './tabs_market.js';
import { createWebAiModal } from './web_ai_modal.js';
import { createKeyModal } from './key_modal.js';

// 掛載核心引擎至全域（不覆蓋既有的 Version 與 Plugins）
globalThis.TWStock = Object.assign(globalThis.TWStock || {}, {
  Data,
  Indicators,
  AI,
});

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

// ---------- 應用程式狀態 ----------
const state = {
  appMode: 'stock',
  code: '2330',
  tf: 'D',
  range: '3M',
  priceMode: 'raw',
  adjEvents: [],
  adjEventsCode: '',
  adjWarnings: [],
  subMode: 'vol',
  instSubMode: 'all_net',
  activeTab: 'tech',
  showMa: true,
  showBoll: false,
  showSignals: true,
  showAiLines: true,
  finRenderMode: 'rich',
  bundle: null,
  activeCandles: [],
  ind: null,
  diag: null,
  strategyResults: [],
  holding: null,
  bridge: { available: false, holdings: [], stocksByCode: {}, holdingCount: 0, totalMarketValue: 0 },
  watchlist: ['2330', '0050', '2317'],
};

const marketState = {
  loading: false,
  bundle: null,
  selectedKey: 'taiex',
  txSession: 'position',
  viewMode: 'single',
  tf: 'D',
  range: '3M',
  subMode: 'vol',
  showMa: true,
  showBoll: false,
  showAiLines: true,
  activeTab: 'ai',
  newsFilter: 'all',
  newsSearch: '',
  newsStatus: 'idle',
  newsData: null,
  newsError: '',
  aiJob: null,
  activeCandles: [],
  ind: null,
  diag: null,
};

let lastEtfFallbackNotifiedCode = '';
let pluginUnsubscribe = null;
let stockSyncRunId = 0;
let stockSyncAbortCtrl = null;

function setStockSyncBanner(visible, text = '') {
  const bar = document.getElementById('stockHistorySyncBar');
  const txtEl = document.getElementById('stockHistorySyncText');
  if (!bar) return;
  if (!visible) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  if (txtEl && text) txtEl.textContent = text;
}

function cancelStockHistorySync() {
  stockSyncRunId++;
  if (stockSyncAbortCtrl) {
    try {
      stockSyncAbortCtrl.abort();
    } catch (_) {}
    stockSyncAbortCtrl = null;
  }
  setStockSyncBanner(false);
}

function getEffectiveStockBaseCandles() {
  const raw = state.bundle?.candles || [];
  if (!raw.length) return [];
  if (state.priceMode !== 'adj') return raw;
  const evs = state.adjEventsCode === state.code ? state.adjEvents : [];
  return computeAdjustedCandles(raw, evs);
}

async function ensureStockHistoryAndAdjust() {
  if (state.appMode !== 'stock' || !state.bundle || state.bundle.code !== state.code) return;
  const rawCandles = state.bundle.candles || [];
  if (!rawCandles.length) return;

  const targetCode = state.code;
  const latestDate = rawCandles[rawCandles.length - 1].time;
  const earliestDate = rawCandles[0].time;
  const targetStart = getRequiredHistoryStartDate(state.range, latestDate);
  const isYahooSource = String(state.bundle.priceSource || '').toLowerCase().includes('yahoo');

  const needAdjEvents = state.priceMode === 'adj' && !isYahooSource && state.adjEventsCode !== targetCode;
  const needBackfill =
    Boolean(targetStart) &&
    !state.bundle.fullHistoryLoaded &&
    (targetStart === 'ALL' || earliestDate > targetStart);

  if (!needAdjEvents && !needBackfill) {
    setStockSyncBanner(false);
    return;
  }

  cancelStockHistorySync();
  const runId = stockSyncRunId;
  const ctrl = new AbortController();
  stockSyncAbortCtrl = ctrl;
  const cfg = getEffectiveConfig();

  try {
    if (needAdjEvents) {
      setStockSyncBanner(true, `⏳ 正在同步 ${targetCode} 除權息／減資／分割事件（計算還原股價）...`);
      const evRes = await fetchStockAdjustmentEvents(targetCode, {
        finmindToken: cfg.finmindToken,
        signal: ctrl.signal,
      });
      if (runId !== stockSyncRunId || state.code !== targetCode) return;
      state.adjEvents = evRes.events || [];
      state.adjEventsCode = targetCode;
      state.adjWarnings = evRes.warnings || [];
      recomputeIndicatorsAndRender({ autoLocalDiag: false, refreshExistingLocalDiag: true });
      if (evRes.warnings && evRes.warnings.length > 0) {
        showToast(`還原事件提示：${evRes.warnings.join('；')}`, 'warn');
      }
    }

    if (needBackfill) {
      const rangeLabel = targetStart === 'ALL' ? '全部' : state.range;
      setStockSyncBanner(true, `⏳ 資料同步中（${targetCode} ${rangeLabel}，已載入至 ${earliestDate.slice(0, 7)}）...`);
      const res = await fetchStockHistoryBackfill(targetCode, state.bundle.candles, targetStart, {
        finmindToken: cfg.finmindToken,
        priceSource: state.bundle.priceSource,
        chunkYears: 10,
        signal: ctrl.signal,
        onProgress: (prog) => {
          if (runId !== stockSyncRunId || state.code !== targetCode || !state.bundle) return;
          state.bundle.candles = prog.candles;
          setStockSyncBanner(true, `⏳ 資料同步中（${targetCode} ${rangeLabel}，已載入至 ${String(prog.earliestDate || '').slice(0, 7)}）...`);
          recomputeIndicatorsAndRender({ autoLocalDiag: false });
        },
      });
      if (runId !== stockSyncRunId || state.code !== targetCode || !state.bundle) return;
      if (Array.isArray(res.candles) && res.candles.length > 0) {
        state.bundle.candles = res.candles;
      }
      state.bundle.fullHistoryLoaded = Boolean(res.fullHistoryLoaded);
      recomputeIndicatorsAndRender({ autoLocalDiag: false, refreshExistingLocalDiag: true });

      if (res.rateLimited) {
        showToast(`FinMind API 達請求上限，已保留目前已載入至 ${state.bundle.candles[0]?.time || ''} 的資料`, 'warn');
      } else if (res.error && !res.aborted) {
        showToast(`歷史資料補抓中斷：${res.error}（已保留目前已載入區間）`, 'warn');
      }
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    if (runId === stockSyncRunId) {
      showToast(`資料同步失敗：${err?.message || String(err)}`, 'warn');
    }
  } finally {
    if (runId === stockSyncRunId) {
      stockSyncAbortCtrl = null;
      setStockSyncBanner(false);
    }
  }
}

function isCurrentStockEtf() {
  return (
    Boolean(isEtfSymbol && isEtfSymbol(state.code, state.bundle?.industry)) ||
    Boolean(state.bundle?.isEtf) ||
    String(state.holding?.category || '').toUpperCase() === 'ETF'
  );
}

function getMergedQuarterRows(code) {
  const finRows = [...(state.bundle?.quarterlyFinancials || [])];
  const manualAll = loadJsonStorage(MANUAL_FIN_KEY, {});
  const manualRows = manualAll[code] || [];
  const byPeriod = new Map(finRows.map((r) => [r.period, r]));
  for (const mr of manualRows) byPeriod.set(mr.period, mr);
  return Array.from(byPeriod.values()).sort((a, b) => (a.period > b.period ? -1 : 1));
}

function getMarketRawCandles(key) {
  const b = marketState.bundle;
  if (!b) return [];
  if (key === 'taiex') return b.taiex || [];
  if (key === 'tpex') return b.tpex || [];
  if (key === 'tx') {
    const list = marketState.txSession === 'after_market' ? b.txNight : b.txDay;
    return Array.isArray(list) ? list : [];
  }
  return [];
}

// ---------- 中性外掛讀取工具 ----------
function getPluginRegistry() {
  const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
  return reg && typeof reg.getRegistered === 'function' ? reg : null;
}

function getPluginAnalysisTabs() {
  const reg = getPluginRegistry();
  if (!reg) return [];
  return (reg.getRegistered('analysisTabs') || []).filter((t) => t && t.id);
}

function buildPluginContext() {
  return {
    code: state.code,
    tf: state.tf,
    range: state.range,
    bundle: state.bundle,
    candles: state.activeCandles,
    ind: state.ind,
    diag: state.diag,
    holding: state.holding,
    bridge: state.bridge,
    strategyResults: state.strategyResults,
    showToast,
  };
}

function collectPluginStrategyResults() {
  const ctx = buildPluginContext();
  const results = [];
  for (const tab of getPluginAnalysisTabs()) {
    if (typeof tab.getStrategyResults === 'function') {
      try {
        const list = tab.getStrategyResults(ctx);
        if (Array.isArray(list)) results.push(...list);
      } catch (_) {}
    }
  }
  return results;
}

function collectPluginChartMarkers() {
  const ctx = buildPluginContext();
  const markers = [];
  for (const tab of getPluginAnalysisTabs()) {
    if (typeof tab.getChartMarkers === 'function') {
      try {
        const list = tab.getChartMarkers(ctx);
        if (Array.isArray(list)) markers.push(...list);
      } catch (_) {}
    }
  }
  return markers;
}

function hasPluginChartSignals() {
  if (Array.isArray(state.strategyResults) && state.strategyResults.length > 0) return true;
  return getPluginAnalysisTabs().some(
    (tab) => typeof tab.getChartMarkers === 'function' || typeof tab.getStrategyResults === 'function'
  );
}

function syncSignalToggleVisibility() {
  const wrap = document.getElementById('chkShowSignalsWrap');
  if (wrap) wrap.classList.toggle('hidden', !hasPluginChartSignals());
}

function renderPluginAnalysisTabs() {
  const btnWrap = document.getElementById('pluginAnalysisTabBtns');
  const panelWrap = document.getElementById('pluginAnalysisTabPanels');
  if (!btnWrap || !panelWrap) return;

  const tabs = getPluginAnalysisTabs();
  const validPluginIds = new Set(tabs.map((t) => String(t.id)));
  if (!['tech', 'financials', 'analysis', 'news'].includes(state.activeTab) && !validPluginIds.has(state.activeTab)) {
    state.activeTab = 'tech';
  }

  btnWrap.innerHTML = tabs
    .map((t) => {
      const id = escapeHtml(t.id);
      const label = escapeHtml(t.label || t.id);
      const active = t.id === state.activeTab;
      return `<button type="button" data-panel-tab="${id}" class="panel-tab plugin-panel-tab py-3 px-2 whitespace-nowrap transition ${active ? 'tab-btn-active' : 'tab-btn-inactive'}">${label}</button>`;
    })
    .join('');

  btnWrap.querySelectorAll('[data-panel-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTab = b.dataset.panelTab;
      renderActiveTab();
    })
  );

  panelWrap.innerHTML = tabs
    .map((t) => {
      const id = escapeHtml(t.id);
      const hidden = t.id === state.activeTab ? '' : ' hidden';
      return `<div id="panel-${id}" class="tab-content${hidden} space-y-4 text-xs"></div>`;
    })
    .join('');

  syncSignalToggleVisibility();
}

function renderActivePluginTab() {
  const tabs = getPluginAnalysisTabs();
  const tab = tabs.find((t) => t.id === state.activeTab);
  if (!tab) return;
  const panelEl = document.getElementById(`panel-${tab.id}`);
  if (!panelEl) return;
  if (typeof tab.render === 'function') {
    try {
      tab.render(panelEl, buildPluginContext());
    } catch (err) {
      panelEl.innerHTML = `<div class="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-rose-200">外掛分頁渲染失敗：${escapeHtml(err?.message || String(err))}</div>`;
    }
  }
}

// ---------- 模組初始化與互相注入 ----------
let stockTabs = null;
let marketTabs = null;
let webAiModal = null;
let keyModal = null;

const charts = createAnalysisCharts({
  state,
  marketState,
  getMarketRawCandles,
  getPluginChartMarkers: collectPluginChartMarkers,
});

function syncAiQuickToggles() {
  const cfg = getEffectiveConfig();
  const isGemini = cfg.provider === 'gemini';
  const isClaude = cfg.provider === 'claude';
  document.querySelectorAll('.js-gemini-search-wrap').forEach((el) => el.classList.toggle('hidden', !isGemini));
  document.querySelectorAll('.js-gemini-search-chk').forEach((chk) => {
    chk.checked = Boolean(cfg.geminiSearchGrounding);
  });
  const claudeCacheWrap = document.getElementById('finClaudeCacheWrap');
  if (claudeCacheWrap) claudeCacheWrap.classList.toggle('hidden', !isClaude);

  const badge = document.getElementById('finQaCacheBadge');
  if (badge) {
    if (isClaude) {
      badge.textContent = '✨ Claude Prompt Caching 就緒：追問同一份財報／PDF 將自動快取原文（命中後 input 費最高省 90%）';
    } else if (isGemini) {
      badge.textContent = cfg.geminiSearchGrounding
        ? '🌐 Gemini 追問可重複使用 PDF 附檔，並搭配 Google 即時連網搜尋驗證最新訊息'
        : '💡 Gemini 追問自動沿用既有 PDF 參照不重複上傳（可在上方勾選 🌐 連網搜尋）';
    } else {
      badge.textContent = '延續本次財報資料與分析報告進行多輪追問（OpenAI / Ollama 純文字上下文）';
    }
  }
}

function updateKeyStatusDot() {
  const dot = document.getElementById('keyStatusDot');
  if (!dot) return;
  const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
  if (isDemoMode) {
    dot.className = 'w-2 h-2 rounded-full bg-sky-400';
    dot.title = '示範模式：內建模擬 AI 分析已就緒';
    syncAiQuickToggles();
    return;
  }
  const cfg = getEffectiveConfig();
  if (cfg.provider === 'ollama' || cfg.apiKey) {
    dot.className = 'w-2 h-2 rounded-full bg-emerald-400';
    dot.title = `已設定 (${cfg.keySource})`;
  } else {
    dot.className = 'w-2 h-2 rounded-full bg-rose-400';
    dot.title = '尚未設定 API Key';
  }
  syncAiQuickToggles();
}

function refreshActiveAiView() {
  if (state.appMode === 'market') {
    if (marketState.activeTab === 'ai') marketTabs.renderMarketAiTab();
    return;
  }
  if (state.activeTab === 'tech') stockTabs.renderTechTab();
  else if (state.activeTab === 'financials') stockTabs.renderFinAiSection();
  else if (state.activeTab === 'analysis') stockTabs.renderAnalysisTab();
}

function syncAppModeUi() {
  const isMarket = state.appMode === 'market';
  const stockRoot = document.getElementById('stockViewRoot');
  const marketRoot = document.getElementById('marketViewRoot');
  if (stockRoot) stockRoot.classList.toggle('hidden', isMarket);
  if (marketRoot) marketRoot.classList.toggle('hidden', !isMarket);

  document.querySelectorAll('.app-mode-btn').forEach((b) => {
    const active = b.dataset.appMode === state.appMode;
    b.className = `app-mode-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-300 hover:text-white'}`;
  });
  const addWlBtn = document.getElementById('btnAddWatchlist');
  if (addWlBtn) addWlBtn.classList.toggle('hidden', isMarket);
}

function updateSegmentedControls() {
  syncSignalToggleVisibility();
  const isEtf = isCurrentStockEtf();
  if (isEtf && state.activeTab === 'financials') {
    state.activeTab = 'tech';
    if (lastEtfFallbackNotifiedCode !== state.code) {
      lastEtfFallbackNotifiedCode = state.code;
      showToast(`${state.code} 為 ETF（無企業財報），已隱藏財報頁籤並切換至技術面策略`, 'info');
    }
  }
  document.querySelectorAll('.tf-btn').forEach((b) => {
    const active = b.dataset.tf === state.tf;
    b.className = `tf-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
  });
  document.querySelectorAll('.range-btn').forEach((b) => {
    const active = b.dataset.range === state.range;
    b.className = `range-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
  });
  document.querySelectorAll('.price-mode-btn').forEach((b) => {
    const active = b.dataset.priceMode === state.priceMode;
    const activeCls = b.dataset.priceMode === 'adj' ? 'bg-emerald-600 text-white font-semibold' : 'bg-sky-600 text-white font-semibold';
    b.className = `price-mode-btn px-2.5 py-1 rounded-md transition ${active ? activeCls : 'text-slate-400 hover:text-slate-200'}`;
  });
  document.querySelectorAll('.sub-btn').forEach((b) => {
    const active = b.dataset.sub === state.subMode;
    b.className = `sub-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
  });
  document.querySelectorAll('.inst-mode-btn').forEach((b) => {
    const active = b.dataset.instMode === state.instSubMode;
    b.className = `inst-mode-btn px-2 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
  });
  const instCtrl = document.getElementById('instSubControls');
  const instPanel = document.getElementById('instDetailPanel');
  if (instCtrl) instCtrl.classList.toggle('hidden', state.subMode !== 'inst');
  if (instPanel) instPanel.classList.toggle('hidden', state.subMode !== 'inst');
  document.querySelectorAll('.panel-tab').forEach((b) => {
    const active = b.dataset.panelTab === state.activeTab;
    const hideFin = isEtf && b.dataset.panelTab === 'financials';
    b.className = `panel-tab py-3 px-2 whitespace-nowrap transition ${active ? 'tab-btn-active' : 'tab-btn-inactive'}${hideFin ? ' hidden' : ''}`;
  });
  document.querySelectorAll('.tab-content').forEach((p) => p.classList.add('hidden'));
  const curPanel = document.getElementById(`panel-${state.activeTab}`);
  if (curPanel) curPanel.classList.remove('hidden');
}

function renderActiveTab() {
  updateSegmentedControls();
  if (state.activeTab === 'tech') stockTabs.renderTechTab();
  else if (state.activeTab === 'financials') stockTabs.renderFinancialsTab();
  else if (state.activeTab === 'analysis') stockTabs.renderAnalysisTab();
  else if (state.activeTab === 'news') stockTabs.renderNewsTab();
  else renderActivePluginTab();
}

function renderQuickWatchlist() {
  const wlEl = document.getElementById('watchlistChips');
  wlEl.innerHTML = state.watchlist
    .map((code) => {
      const active = code === state.code;
      return `<span class="inline-flex items-center rounded-full border ${active ? 'bg-sky-600 border-sky-500 text-white font-semibold' : 'bg-slate-900 border-slate-700 text-slate-300 hover:border-sky-500'}">
        <button type="button" data-pick-code="${escapeHtml(code)}" class="px-2.5 py-0.5 font-mono">${escapeHtml(code)}</button>
        ${state.watchlist.length > 1 ? `<button type="button" data-rm-watch="${escapeHtml(code)}" class="pr-2 text-[10px] opacity-70 hover:opacity-100">✕</button>` : ''}
      </span>`;
    })
    .join('');

  wlEl.querySelectorAll('[data-pick-code]').forEach((b) =>
    b.addEventListener('click', () => {
      if (state.appMode !== 'stock') {
        state.appMode = 'stock';
        charts.destroyMarketCharts();
        syncAppModeUi();
      }
      loadSymbol(b.dataset.pickCode);
    })
  );
  wlEl.querySelectorAll('[data-rm-watch]').forEach((b) =>
    b.addEventListener('click', () => {
      state.watchlist = state.watchlist.filter((x) => x !== b.dataset.rmWatch);
      saveJsonStorage(WATCHLIST_KEY, state.watchlist);
      renderQuickWatchlist();
    })
  );

  const watchBtn = document.getElementById('btnAddWatchlist');
  if (watchBtn) {
    const inList = state.watchlist.includes(state.code);
    watchBtn.textContent = inList ? '★ 已在自選' : '☆ 加入自選';
  }

  const holdWrap = document.getElementById('localHoldingsWrap');
  const holdEl = document.getElementById('localHoldingChips');
  if (state.bridge.available && state.bridge.holdings.length > 0) {
    holdWrap.classList.remove('hidden');
    holdEl.innerHTML = state.bridge.holdings
      .map((h) => {
        const active = h.code === state.code;
        return `<button type="button" data-pick-hold="${escapeHtml(h.code)}" class="px-2 py-0.5 rounded-full border font-mono transition ${active ? 'bg-emerald-600 border-emerald-500 text-white font-semibold' : 'bg-slate-900 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/15'}">${escapeHtml(h.code)} ${escapeHtml(h.name)}</button>`;
      })
      .join('');
    holdEl.querySelectorAll('[data-pick-hold]').forEach((b) =>
      b.addEventListener('click', () => {
        if (state.appMode !== 'stock') {
          state.appMode = 'stock';
          charts.destroyMarketCharts();
          syncAppModeUi();
        }
        loadSymbol(b.dataset.pickHold);
      })
    );
  } else {
    holdWrap.classList.add('hidden');
  }
}

function recomputeIndicatorsAndRender(opts = {}) {
  if (!state.bundle) return;
  const baseCandles = getEffectiveStockBaseCandles();
  state.activeCandles = aggregateCandles(baseCandles, state.tf);
  state.ind = calcAll(state.activeCandles);
  state.diag = calcQuickDiagnosis(state.activeCandles, state.ind, state.bundle.institutional);
  state.holding = state.bridge.stocksByCode[state.code] || null;
  state.strategyResults = collectPluginStrategyResults();

  if (opts.autoLocalDiag && stockTabs && typeof stockTabs.runAutoLocalDiagnosis === 'function') {
    stockTabs.runAutoLocalDiagnosis({
      fromCache: Boolean(state.bundle.fromCache),
      force: Boolean(opts.force),
      reason: opts.autoLocalDiagReason || 'load',
    });
  } else if (opts.refreshExistingLocalDiag && stockTabs && typeof stockTabs.refreshExistingStockLocalDiagQuietly === 'function') {
    stockTabs.refreshExistingStockLocalDiagQuietly();
  }

  const firstRaw = state.bundle.candles?.[0];
  const latest = state.activeCandles[state.activeCandles.length - 1];
  const spanInfo = firstRaw && latest ? `｜ 區間 ${firstRaw.time}~${latest.time}` : '';
  const adjTag = state.priceMode === 'adj' ? '・還原權息' : '';
  document.title = `${state.bundle.code} ${state.bundle.name} - 台股 AI 技術看盤與決策系統`;
  document.getElementById('headerStockSub').textContent = `${state.bundle.code} ${state.bundle.name}（${state.bundle.market}${state.bundle.industry ? ' / ' + state.bundle.industry : ''}）｜ 最新資料 ${latest ? latest.time : '--'}${spanInfo} (${state.bundle.priceSource}${adjTag})`;

  const chartBanner = document.getElementById('chartStockBanner');
  if (chartBanner && state.diag?.available) {
    const chg = state.diag.change;
    const chgPct = state.diag.changePct;
    const isEtf = isCurrentStockEtf();
    const adjSourceTip = String(state.bundle.priceSource || '').toLowerCase().includes('yahoo')
      ? '依 Yahoo adjClose 等比前還原計算，最新收盤價維持當下市價'
      : '依 FinMind 免費除權息／減資／分割事件表計算前還原，最新收盤價維持當下市價';
    chartBanner.innerHTML = `
      <div class="flex flex-wrap items-center gap-2.5">
        <span class="text-base sm:text-lg font-bold text-slate-100">${escapeHtml(state.bundle.code)} ${escapeHtml(state.bundle.name)}</span>
        <span class="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-mono">${escapeHtml(state.bundle.market)}${state.bundle.industry ? ' / ' + escapeHtml(state.bundle.industry) : ''}</span>
        ${state.priceMode === 'adj' ? `<span id="priceModeAdjBadge" title="${escapeHtml(adjSourceTip)}" class="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-medium">還原權息 (前還原)</span>` : ''}
        ${isEtf ? '<span id="etfNoFinBadge" title="ETF 為指數／主動型基金，無企業月營收與季度財報，已自動隱藏「財報與 AI 解析」頁籤" class="text-[11px] px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium">ETF・無企業財報</span>' : ''}
        ${state.holding && state.holding.shares > 0 ? `<span class="text-[11px] px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-mono">本機庫存 ${fmtInt(state.holding.shares)} 股</span>` : ''}
      </div>
      <div class="flex items-baseline gap-2 tabular-nums">
        <span class="text-lg sm:text-xl font-bold ${pnlClass(chg)}">${fmtNum(state.diag.close, 2)}</span>
        <span class="text-xs font-semibold ${pnlClass(chg)}">${chg >= 0 ? '+' : ''}${chg.toFixed(2)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span>
      </div>
    `;
  }

  const banner = document.getElementById('dataBanner');
  if (state.bundle.warnings && state.bundle.warnings.length > 0) {
    banner.classList.remove('hidden');
    document.getElementById('dataBannerText').textContent = `資料提示：${state.bundle.warnings.join('；')}`;
  } else {
    banner.classList.add('hidden');
  }

  syncSignalToggleVisibility();
  renderQuickWatchlist();
  stockTabs.renderQuickDiagnosis();
  charts.renderCharts();
  renderActiveTab();
}

function refreshPortfolioBridge(reRender = false) {
  const prevHold = state.holding;
  const prevKey = prevHold ? `${prevHold.shares}|${prevHold.avgCost}` : 'none';
  const prevHoldListKey = (state.bridge.holdings || []).map((h) => `${h.code}:${h.shares}:${h.avgCost.toFixed(4)}`).join(',');

  state.bridge = readLocalPortfolioBridge();
  state.holding = state.bridge.stocksByCode[state.code] || null;

  if (reRender && (state.bundle || state.appMode === 'market')) {
    const nextHold = state.holding;
    const nextKey = nextHold ? `${nextHold.shares}|${nextHold.avgCost}` : 'none';
    const nextHoldListKey = (state.bridge.holdings || []).map((h) => `${h.code}:${h.shares}:${h.avgCost.toFixed(4)}`).join(',');
    if (prevKey !== nextKey || prevHoldListKey !== nextHoldListKey) {
      if (state.bundle) recomputeIndicatorsAndRender({ refreshExistingLocalDiag: true });
      if (marketState.bundle && marketTabs && typeof marketTabs.refreshExistingMarketLocalDiagQuietly === 'function') {
        marketTabs.refreshExistingMarketLocalDiagQuietly();
      }
      if (state.appMode === 'market' && marketState.bundle) marketTabs.renderMarketAiTab();
    }
  }
}

function setAppMode(nextMode, opts = {}) {
  const mode = nextMode === 'market' ? 'market' : 'stock';
  state.appMode = mode;
  syncAppModeUi();
  if (mode === 'market') {
    cancelStockHistorySync();
    refreshPortfolioBridge(false);
    if (!marketState.bundle && !opts.skipFetch) {
      marketTabs.loadMarketData(false);
    } else {
      marketTabs.renderMarketView();
    }
    if (marketState.newsStatus === 'idle' && !opts.skipFetch) {
      marketTabs.loadMarketNews(false);
    }
  } else {
    if (marketTabs && typeof marketTabs.cancelMarketHistorySync === 'function') {
      marketTabs.cancelMarketHistorySync();
    }
    charts.destroyMarketCharts();
    if (!state.bundle && !opts.skipFetch) {
      loadSymbol(state.code);
    } else if (state.bundle) {
      recomputeIndicatorsAndRender();
      ensureStockHistoryAndAdjust();
    }
  }
}

const VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
function isValidStockCodeLocal(code) {
  return VALID_STOCK_CODE_RE.test(String(code || '').trim().toUpperCase());
}

async function loadSymbol(codeRaw, force = false) {
  const nextCode = String(codeRaw || '').trim().toUpperCase();
  if (!nextCode || !isValidStockCodeLocal(nextCode)) {
    if (nextCode) showToast('股票代號格式不合法（僅限英數與 . _ -，最長 12 碼）', 'warn');
    return;
  }
  cancelStockHistorySync();
  if (lastEtfFallbackNotifiedCode !== nextCode) lastEtfFallbackNotifiedCode = '';
  state.code = nextCode;
  state.adjEvents = [];
  state.adjEventsCode = '';
  state.adjWarnings = [];
  refreshPortfolioBridge(false);
  document.getElementById('inputSearchCode').value = nextCode;
  document.getElementById('headerStockSub').textContent = `正在抓取 ${nextCode} ${isEtfSymbol(nextCode) ? '行情與籌碼' : '行情與基本面'}資料...`;

  const cfg = getEffectiveConfig();
  try {
    state.bundle = await fetchStockBundle(nextCode, { finmindToken: cfg.finmindToken, force });
    recomputeIndicatorsAndRender({ autoLocalDiag: true, force, autoLocalDiagReason: 'load' });
    ensureStockHistoryAndAdjust();
    if (force) showToast(`已重新抓取 ${nextCode} 最新資料`, 'success');
  } catch (err) {
    document.getElementById('dataBanner').classList.remove('hidden');
    document.getElementById('dataBannerText').textContent = err.message;
    showToast(err.message, 'error');
  }
}

keyModal = createKeyModal({
  updateKeyStatusDot,
  refreshActiveAiView,
});

stockTabs = createStockTabs({
  state,
  charts,
  openGeminiWebModal: (kind, opts) => webAiModal.openGeminiWebModal(kind, opts),
  openKeyConfigModal: () => keyModal.openKeyConfigModal(),
  syncAiQuickToggles,
  isCurrentStockEtf,
  getEffectiveStockBaseCandles,
  getMergedQuarterRows,
  renderActiveTab,
});

marketTabs = createMarketTabs({
  state,
  marketState,
  charts,
  getMarketRawCandles,
  openGeminiWebModal: (kind, opts) => webAiModal.openGeminiWebModal(kind, opts),
  openKeyConfigModal: () => keyModal.openKeyConfigModal(),
  syncAppModeUi,
});

webAiModal = createWebAiModal({
  state,
  marketState,
  charts,
  stockTabs,
  marketTabs,
  openKeyConfigModal: () => keyModal.openKeyConfigModal(),
  isCurrentStockEtf,
  getMergedQuarterRows,
});

function bindGlobalEvents() {
  document.getElementById('formSearchCode').addEventListener('submit', (e) => {
    e.preventDefault();
    if (state.appMode !== 'stock') {
      state.appMode = 'stock';
      charts.destroyMarketCharts();
      syncAppModeUi();
    }
    loadSymbol(document.getElementById('inputSearchCode').value);
  });

  document.querySelectorAll('.app-mode-btn').forEach((b) =>
    b.addEventListener('click', () => setAppMode(b.dataset.appMode))
  );

  document.getElementById('btnAddWatchlist').addEventListener('click', () => {
    let added = false;
    if (state.watchlist.includes(state.code)) {
      if (state.watchlist.length > 1) state.watchlist = state.watchlist.filter((c) => c !== state.code);
    } else {
      state.watchlist.push(state.code);
      added = true;
    }
    saveJsonStorage(WATCHLIST_KEY, state.watchlist);
    renderQuickWatchlist();
    if (added && state.bundle && state.bundle.code === state.code && stockTabs && typeof stockTabs.runAutoLocalDiagnosis === 'function') {
      const autoRes = stockTabs.runAutoLocalDiagnosis({
        fromCache: true,
        force: false,
        reason: 'watchlist_add',
      });
      if (autoRes && autoRes.anyRan) {
        charts.applyAiPriceLinesToChart();
        renderActiveTab();
      }
    }
  });

  document.getElementById('btnForceReloadData').addEventListener('click', () => {
    if (state.appMode === 'market') {
      marketTabs.loadMarketData(true);
      marketTabs.loadMarketNews(true);
    } else {
      loadSymbol(state.code, true);
    }
  });
  document.getElementById('btnRetryFetch').addEventListener('click', () => loadSymbol(state.code, true));

  document.querySelectorAll('.tf-btn').forEach((b) =>
    b.addEventListener('click', () => {
      state.tf = b.dataset.tf;
      recomputeIndicatorsAndRender();
    })
  );
  document.querySelectorAll('.range-btn').forEach((b) =>
    b.addEventListener('click', () => {
      state.range = b.dataset.range;
      updateSegmentedControls();
      charts.renderCharts();
      ensureStockHistoryAndAdjust();
    })
  );
  document.querySelectorAll('.price-mode-btn').forEach((b) =>
    b.addEventListener('click', () => {
      const nextMode = b.dataset.priceMode === 'adj' ? 'adj' : 'raw';
      if (state.priceMode === nextMode) return;
      state.priceMode = nextMode;
      updateSegmentedControls();
      recomputeIndicatorsAndRender({ autoLocalDiag: false });
      ensureStockHistoryAndAdjust();
    })
  );
  document.getElementById('btnStopStockSync')?.addEventListener('click', () => {
    cancelStockHistorySync();
    showToast('已停止歷史資料同步，保留目前已載入區間', 'info');
  });
  document.querySelectorAll('.sub-btn').forEach((b) =>
    b.addEventListener('click', () => {
      state.subMode = b.dataset.sub;
      updateSegmentedControls();
      charts.renderCharts();
    })
  );
  document.querySelectorAll('.inst-mode-btn').forEach((b) =>
    b.addEventListener('click', () => {
      state.instSubMode = b.dataset.instMode;
      updateSegmentedControls();
      charts.renderCharts();
    })
  );

  ['chkShowMa', 'chkShowBoll', 'chkShowSignals', 'chkShowAiLines'].forEach((id) => {
    document.getElementById(id)?.addEventListener('change', (e) => {
      if (id === 'chkShowMa') state.showMa = e.target.checked;
      if (id === 'chkShowBoll') state.showBoll = e.target.checked;
      if (id === 'chkShowSignals') state.showSignals = e.target.checked;
      if (id === 'chkShowAiLines') state.showAiLines = e.target.checked;
      charts.renderCharts();
    });
  });

  document.querySelectorAll('#stockPanelTabBar > [data-panel-tab]').forEach((b) =>
    b.addEventListener('click', () => {
      state.activeTab = b.dataset.panelTab;
      renderActiveTab();
    })
  );

  // 0 Token 多供應商快取報告切換（技術面 / 財報 / 基本面展望 / 大盤）
  document.addEventListener('click', (e) => {
    const btn = e.target?.closest?.('.js-cache-switch-btn');
    if (!btn) return;
    const kind = btn.dataset.cacheKind;
    const prov = btn.dataset.cacheProv;
    if (!kind || !prov) return;
    if (kind === 'tech') {
      if (setTechActiveProvider(state.code, prov)) {
        document.getElementById('calcEntryPrice').dataset.forCode = '';
        charts.applyAiPriceLinesToChart();
        stockTabs.renderTechTab();
      }
    } else if (kind === 'financials') {
      if (setFinActiveProvider(state.code, prov)) {
        stockTabs.renderFinAiSection();
      }
    } else if (kind === 'outlook') {
      if (setOutlookActiveProvider(state.code, prov)) {
        stockTabs.renderAnalysisTab();
      }
    } else if (kind === 'market') {
      if (setMarketActiveProvider(prov)) {
        charts.applyMarketAiPriceLines();
        marketTabs.renderMarketAiTab();
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      document.getElementById('keyConfigModal')?.classList.add('hidden');
      document.getElementById('finReportModal')?.classList.add('hidden');
      document.getElementById('geminiWebModal')?.classList.add('hidden');
    }
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'tw_stock_portfolio_v1') refreshPortfolioBridge(true);
  });
  window.addEventListener('focus', () => refreshPortfolioBridge(true));

  window.addEventListener('resize', () => {
    if (state.appMode === 'stock') charts.resizeStockCharts();
    else if (state.appMode === 'market') charts.resizeMarketCharts();
  });
}

async function init() {
  if (globalThis.TWStockVault) {
    await globalThis.TWStockVault.boot({ hasLocalSeed: false });
  }
  const rawWatchlist = loadJsonStorage(WATCHLIST_KEY, ['2330', '0050', '2317']);
  state.watchlist = Array.isArray(rawWatchlist)
    ? rawWatchlist.map((c) => String(c || '').trim().toUpperCase()).filter(isValidStockCodeLocal)
    : ['2330', '0050', '2317'];
  if (state.watchlist.length === 0) {
    state.watchlist = ['2330', '0050', '2317'];
  }
  state.bridge = readLocalPortfolioBridge();

  renderPluginAnalysisTabs();

  if (globalThis.TWStock && globalThis.TWStock.Dock && typeof globalThis.TWStock.Dock.registerPageHooks === 'function') {
    globalThis.TWStock.Dock.registerPageHooks({
      updateKeyStatusDot,
      onAiConfigSaved: refreshActiveAiView,
      getSessionStatus: () => ({
        draftCount: 0,
        runningTasks: marketState.aiJob ? ['AI 市場分析中'] : [],
      }),
    });
  }

  onUiPrefsChange(() => {
    if (state.appMode === 'stock' && state.bundle) {
      charts.renderCharts();
    } else if (state.appMode === 'market' && marketState.bundle) {
      charts.renderMarketCharts();
    }
  });

  const params = new URLSearchParams(window.location.search);
  const paramMode = (params.get('mode') || '').trim().toLowerCase();
  const rawParamCode = (params.get('code') || '').trim().toUpperCase();
  const paramCode = isValidStockCodeLocal(rawParamCode) ? rawParamCode : '';
  const paramTab = (params.get('tab') || '').trim();
  const pluginTabIds = new Set(getPluginAnalysisTabs().map((t) => String(t.id)));
  if (['tech', 'financials', 'analysis', 'news'].includes(paramTab) || pluginTabIds.has(paramTab)) {
    state.activeTab = paramTab;
  }

  const defaultCode =
    paramCode ||
    (state.bridge.available && state.bridge.holdings.length > 0 ? state.bridge.holdings[0].code : state.watchlist[0]);
  state.code = defaultCode;
  state.holding = state.bridge.stocksByCode[state.code] || null;

  bindGlobalEvents();
  marketTabs.bindMarketEvents();
  stockTabs.bindStockTabEvents();
  keyModal.bindKeyModalEvents();
  webAiModal.bindWebAiModalEvents();

  createPageGuideController({
    getFormulaEntry: (key) => {
      const d = state.diag || {};
      const mkt = marketState.bundle || {};
      const nameLabel = state.bundle ? `${state.bundle.code} ${state.bundle.name}` : state.code;
      if (key === 'diag-52w' && d.available) {
        const range = Math.max(0.01, (d.high52 || 0) - (d.low52 || 0));
        const pos = Math.round(((d.close - d.low52) / range) * 1000) / 10;
        return {
          title: '52 週高低點位階',
          summary: '衡量目前收盤價在過去一年高低區間內的相對位置（0% 最接近低點，100% 最接近高點）。',
          formulaLines: [
            `標的：${nameLabel}`,
            `收盤 ${fmtNum(d.close, 2)} ｜ 52W 低 ${fmtNum(d.low52, 2)} ~ 高 ${fmtNum(d.high52, 2)}`,
            `位階 = (${fmtNum(d.close, 2)} − ${fmtNum(d.low52, 2)}) ÷ (${fmtNum(d.high52, 2)} − ${fmtNum(d.low52, 2)}) ≈ ${pos}%`,
          ],
          tip: '搭配均線乖離率與法人籌碼一起判讀，避免單看高檔或低檔位置。',
        };
      }
      if (key === 'diag-bias' && d.available) {
        return {
          title: '20MA 月線 / 60MA 季線乖離率',
          summary: '表示目前收盤價偏離月線與季線的百分比，用來評估短中期過熱或超跌程度。',
          formulaLines: [
            `20MA = ${d.ma20 ? fmtNum(d.ma20, 2) : '--'} → 乖離 ${d.bias20Pct !== null && d.bias20Pct !== undefined ? `${d.bias20Pct >= 0 ? '+' : ''}${d.bias20Pct.toFixed(2)}%` : '--'}`,
            `60MA = ${d.ma60 ? fmtNum(d.ma60, 2) : '--'} → 乖離 ${d.bias60Pct !== null && d.bias60Pct !== undefined ? `${d.bias60Pct >= 0 ? '+' : ''}${d.bias60Pct.toFixed(2)}%` : '--'}`,
            '乖離率 = (收盤價 − 均線) ÷ 均線 × 100%',
          ],
        };
      }
      if (key === 'diag-vol' && d.available) {
        return {
          title: '量能比與動能指標',
          summary: '量能比比較今日成交量與近 5 日平均成交量；大於 1.5x 代表顯著放量。',
          formulaLines: [
            `今日量能比 = ${d.volRatio ? `${d.volRatio.toFixed(2)}x` : '--'}`,
            `KD(9,3,3) = ${d.kdK ?? '--'} / ${d.kdD ?? '--'} ｜ RSI6 = ${d.rsi6 ?? '--'}`,
          ],
          tip: '突破壓力時若能帶量（≥ 1.5x），訊號通常較量縮突破可靠。',
        };
      }
      if (key === 'diag-inst' && d.available) {
        const i5 = d.inst5d;
        return {
          title: '三大法人近 5 日籌碼明細',
          summary: '加總近 5 個交易日外資、投信與自營商的買超／賣超張數，觀察法人短期態度。',
          formulaLines: i5
            ? [
                `外資淨額 = 買 ${fmtInt(i5.foreignBuyLots)} − 賣 ${fmtInt(i5.foreignSellLots)} = ${i5.foreignLots > 0 ? '+' : ''}${fmtInt(i5.foreignLots)} 張`,
                `投信淨額 = ${i5.trustLots > 0 ? '+' : ''}${fmtInt(i5.trustLots)} 張 ｜ 自營淨額 = ${i5.dealerLots > 0 ? '+' : ''}${fmtInt(i5.dealerLots)} 張`,
              ]
            : ['目前尚無近 5 日法人籌碼明細。'],
        };
      }
      if (key === 'tech-local-diag') {
        return {
          title: '免 Key 本機快速診斷引擎',
          summary: '由瀏覽器純本機規則引擎直接依據均線、MACD、KD、RSI、量能與法人籌碼評分，不需任何 API Key。',
          formulaLines: [
            '基準分 50 分 → 依多項指標加減分（0～100）',
            '支撐／壓力／停損價：結合 ATR(14) 與近 20/60 日高低點計算',
          ],
          tip: '若要產生更自由語意的報告，可使用「免費網頁 AI 對話」或自備金鑰／本機 Ollama。',
        };
      }
      if (key === 'market-basis' && mkt.basis) {
        const bs = mkt.basis;
        return {
          title: '台指期現貨正逆價差',
          summary: '台指期價格減去加權指數現貨：正價差偏樂觀，逆價差常反映除息或避險情緒。',
          formulaLines: [
            `台指期 ${fmtNum(bs.txClose, 0)} − 加權 ${fmtNum(bs.taiexClose, 0)} = ${bs.points >= 0 ? '+' : ''}${bs.points.toFixed(1)} 點`,
            `價差百分比 = ${bs.pct >= 0 ? '+' : ''}${bs.pct.toFixed(2)}%`,
          ],
        };
      }
      if (key === 'market-oi' && Array.isArray(mkt.futuresOi) && mkt.futuresOi.length > 0) {
        const oi = mkt.futuresOi[mkt.futuresOi.length - 1];
        return {
          title: '外資台指期未平倉淨口數',
          summary: '計算外資多單未平倉減去空單未平倉口數，用來追蹤外資在期貨市場的整體避險／偏多水位。',
          formulaLines: [
            `外資多單 ${fmtInt(oi.foreignLongOi || 0)} − 空單 ${fmtInt(oi.foreignShortOi || 0)} = ${oi.foreignOiNet >= 0 ? '+' : ''}${fmtInt(oi.foreignOiNet)} 口`,
            `較前日變動 = ${oi.foreignOiDiff !== null ? `${oi.foreignOiDiff >= 0 ? '+' : ''}${fmtInt(oi.foreignOiDiff)} 口` : '--'}`,
          ],
        };
      }
      return null;
    },
    steps: [
      {
        selector: '#quickDiagGrid',
        title: '4 秒快速位階診斷列',
        body: '一眼掌握收盤價、本機持股均價、52 週高低位階、均線乖離率、量能比與三大法人近 5 日籌碼。',
        tip: '點頂部「ⓘ 引導」可查看每個指標代入當下數字的算式。',
        beforeShow: () => { if (state.appMode !== 'stock') setAppMode('stock'); },
      },
      {
        selector: '#mainChartWrap',
        title: '互動 K 線與還原權息圖表',
        body: '支援日／週／月 K、區間縮放、未還原／還原切換、均線／布林通道與一鍵疊加 AI 支撐壓力價位線。',
        beforeShow: () => { if (state.appMode !== 'stock') setAppMode('stock'); },
      },
      {
        selector: '#panel-tech',
        title: '三軌 AI 技術面決策',
        body: '可免費使用「本機快速診斷」或「免費網頁 AI 對話貼回」，也可在離線正式版綁定自備 API Key 或本機 Ollama。',
        beforeShow: () => {
          if (state.appMode !== 'stock') setAppMode('stock');
          document.querySelector('[data-panel-tab="tech"]')?.click();
        },
      },
      {
        selector: '#stockPanelTabBar',
        title: '財報、研究筆記與新聞',
        body: '切換頁籤即可查看月營收／季報圖表、記錄個人目標價與停損研究筆記，以及追蹤個股相關新聞。',
        beforeShow: () => { if (state.appMode !== 'stock') setAppMode('stock'); },
      },
      {
        selector: '#marketViewRoot',
        title: '大盤戰情室',
        body: '切換至「🌐 大盤」可一次掌握美股前夜風向、加權／櫃買／台指期走勢、正逆價差、三大法人與大盤融資餘額。',
        beforeShow: () => { if (state.appMode !== 'market') setAppMode('market'); },
      },
      {
        selector: '#twDockSettingsMenu .dock-submenu-panel',
        title: '共用設定選單與加密備份',
        body: '集中管理備份／匯出、資安金庫、金鑰與 AI 設定（Gemini / OpenAI / Claude / Ollama）、風格主題（深淺色／紅漲綠跌／密度）、檢查更新、清除重置與登出。',
        tip: '線上示範模式已停用金鑰輸入避免誤貼，下載離線正式版即可安全綁定。',
        beforeShow: () => { globalThis.TWStock?.Dock?.openSubmenu?.(); },
        afterHide: () => { globalThis.TWStock?.Dock?.closeSubmenu?.(); },
      },
    ],
    onStop: () => { globalThis.TWStock?.Dock?.closeSubmenu?.(); },
  });

  const reg = getPluginRegistry();
  if (reg && typeof reg.onChange === 'function') {
    if (pluginUnsubscribe) pluginUnsubscribe();
    pluginUnsubscribe = reg.onChange((slot) => {
      if (slot === 'analysisTabs') {
        renderPluginAnalysisTabs();
        if (state.appMode === 'stock' && state.bundle) {
          state.strategyResults = collectPluginStrategyResults();
          if (stockTabs && typeof stockTabs.refreshExistingStockLocalDiagQuietly === 'function') {
            stockTabs.refreshExistingStockLocalDiagQuietly();
          }
          charts.renderCharts();
          renderActiveTab();
        }
      }
    });
  }

  updateKeyStatusDot();
  updateSegmentedControls();
  renderQuickWatchlist();
  if (paramMode === 'market' && !paramCode) {
    setAppMode('market');
  } else {
    syncAppModeUi();
    loadSymbol(defaultCode);
  }
  if (globalThis.TWStockVault) {
    globalThis.TWStockVault.onUnlock(() => {
      refreshPortfolioBridge(true);
      updateKeyStatusDot();
      if (state.appMode === 'market' && marketState.bundle) {
        marketTabs.renderMarketAiTab();
      }
    });
    if (typeof globalThis.TWStockVault.onLock === 'function') {
      globalThis.TWStockVault.onLock(() => {
        state.bridge = { available: false, holdings: [], stocksByCode: {}, holdingCount: 0, totalMarketValue: 0 };
        state.holding = null;
        if (stockTabs && typeof stockTabs.clearFinQaRuntime === 'function') {
          stockTabs.clearFinQaRuntime();
        }
        const holdEl = document.getElementById('localHoldingChips');
        const holdWrap = document.getElementById('localHoldingsWrap');
        if (holdEl) holdEl.innerHTML = '';
        if (holdWrap) holdWrap.classList.add('hidden');
        updateKeyStatusDot();
      });
    }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
