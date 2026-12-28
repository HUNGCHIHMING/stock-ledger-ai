import { APP_VERSION } from '../shared/version.js';
import { calcPortfolioSummary, todayLocalISO } from './engine.js';
import {
  exportVaultJsonBackup,
  exportVaultSpreadsheet,
  exportVaultTransactionsCsv,
} from '../dock/backup_restore.js';

export const STORAGE_KEY = 'tw_stock_portfolio_v1';
export const LEGACY_VERSION_KEY = 'tw_stock_versions_v1';
export const HIST_PRICE_CACHE_KEY = 'tw_stock_hist_price_cache_v1';

const VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
const VALID_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_UI_PREFS = [
  'costMethod', 'theme', 'navRange', 'showDrawdown',
  'allocMode', 'rankScope', 'realizedPeriod', 'holdingOnly', 'dtTrendPeriod',
];
const MAX_JSON_UPLOAD_BYTES = 15 * 1024 * 1024;

function safeJsonReviver(key, value) {
  if (key === '__proto__' || key === 'constructor' || key === 'prototype') return undefined;
  return value;
}

function isValidCode(code) {
  return VALID_STOCK_CODE_RE.test(String(code || '').trim().toUpperCase());
}

function isValidIso(dateStr) {
  return VALID_ISO_DATE_RE.test(String(dateStr || '').trim());
}

export function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export function createStorageManager(ctx) {
  function readVaultJsonSafe(key, fallback) {
    try {
      const Vault = ctx.getVault();
      const raw = Vault && Vault.isUnlocked() ? Vault.getItem(key) : null;
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function writeVaultJsonSafe(key, val) {
    try {
      const Vault = ctx.getVault();
      if (Vault && Vault.isUnlocked()) Vault.setItem(key, JSON.stringify(val));
    } catch (_) {}
  }

  function saveState(triggerAction = null, _unusedDetail = null, opts = {}) {
    const Vault = ctx.getVault();
    const uiState = ctx.uiState;
    const appData = ctx.getAppData();
    const effectiveOpts =
      triggerAction && typeof triggerAction === 'object'
        ? triggerAction
        : _unusedDetail && typeof _unusedDetail === 'object'
        ? _unusedDetail
        : opts || {};
    const actionLabel = typeof triggerAction === 'string' ? triggerAction : null;
    try {
      const payload = {
        version: APP_VERSION,
        savedAt: new Date().toISOString(),
        uiPrefs: {
          costMethod: uiState.costMethod,
          theme: uiState.theme,
          navRange: uiState.navRange,
          showDrawdown: uiState.showDrawdown,
          allocMode: uiState.allocMode,
          rankScope: uiState.rankScope,
          realizedPeriod: uiState.realizedPeriod,
          holdingOnly: uiState.holdingOnly,
          dtTrendPeriod: uiState.dtTrendPeriod,
        },
        data: appData,
      };
      Vault.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (_) {
      ctx.showToast('加密金庫儲存空間不足，請改用外部 .vault.enc 檔或匯出 JSON 備份。', 'warn');
    }
    if (
      !effectiveOpts.skipBackfillTrigger &&
      actionLabel &&
      !['更新股價並快照', '更新收盤價', '記錄今日淨值快照', '自動回補歷史每日淨值'].includes(actionLabel)
    ) {
      ctx.scheduleAutoHistBackfill('ledger_change');
    }
  }

  function ensureNormalizedData(dataObj) {
    if (!dataObj || typeof dataObj !== 'object') return deepClone(globalThis.INITIAL_PORTFOLIO_DATA || {});
    if (!Array.isArray(dataObj.stocks)) dataObj.stocks = [];
    if (!Array.isArray(dataObj.transactions)) dataObj.transactions = [];
    if (!Array.isArray(dataObj.dayTrades)) dataObj.dayTrades = [];
    if (!Array.isArray(dataObj.monthlyPayments)) dataObj.monthlyPayments = [];
    if (!Array.isArray(dataObj.navSnapshots)) dataObj.navSnapshots = [];
    if (!Array.isArray(dataObj.capitalFlows)) {
      dataObj.capitalFlows = deepClone((globalThis.INITIAL_PORTFOLIO_DATA && globalThis.INITIAL_PORTFOLIO_DATA.capitalFlows) || []);
    }
    if (!dataObj.etfHoldings || typeof dataObj.etfHoldings !== 'object' || Array.isArray(dataObj.etfHoldings)) {
      dataObj.etfHoldings = {};
    }
    if (!dataObj.loanConfig || typeof dataObj.loanConfig !== 'object') {
      dataObj.loanConfig = { bankDisbursement: 0, loans: [] };
    }
    if (!Array.isArray(dataObj.loanConfig.loans)) {
      const legacyDisb = Number(dataObj.loanConfig.bankDisbursement) || 0;
      dataObj.loanConfig.loans = legacyDisb > 0
        ? [{
            id: 'loan-legacy',
            date: '',
            name: '初始銀行借款',
            principal: legacyDisb,
            netCashIn: legacyDisb,
            settledLoanId: null,
            note: '',
          }]
        : [];
    }
    return dataObj;
  }

  function loadState() {
    const Vault = ctx.getVault();
    const uiState = ctx.uiState;

    // 主動抹除舊版殘留之版本還原與操作日誌資料
    try {
      if (Vault && Vault.isUnlocked() && Vault.getItem(LEGACY_VERSION_KEY) !== null) {
        Vault.removeItem(LEGACY_VERSION_KEY);
      }
    } catch (_) {}

    const raw = Vault.getItem(STORAGE_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw, safeJsonReviver);
        if (parsed && parsed.data && Array.isArray(parsed.data.stocks)) {
          const loadedData = ensureNormalizedData(parsed.data);
          ctx.setAppData(loadedData);
          if (parsed.uiPrefs && typeof parsed.uiPrefs === 'object' && !Array.isArray(parsed.uiPrefs)) {
            for (const k of ALLOWED_UI_PREFS) {
              if (Object.prototype.hasOwnProperty.call(parsed.uiPrefs, k)) {
                uiState[k] = parsed.uiPrefs[k];
              }
            }
          }

          // 相容遷移：若既有儲存尚無 dividendInfo，自動補入初始資料預載值
          const initStocksMap = new Map(
            ((globalThis.INITIAL_PORTFOLIO_DATA && globalThis.INITIAL_PORTFOLIO_DATA.stocks) || []).map((s) => [s.code, s])
          );
          for (const st of loadedData.stocks) {
            const initSt = initStocksMap.get(st.code);
            if (!st.dividendInfo) {
              st.dividendInfo = initSt && initSt.dividendInfo
                ? deepClone(initSt.dividendInfo)
                : {
                    frequency: st.category === 'ETF' ? '季配/半年配' : '年配',
                    nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
                    history: [],
                    updatedAt: todayLocalISO(),
                  };
            } else if ((!st.dividendInfo.history || st.dividendInfo.history.length === 0) && initSt && initSt.dividendInfo && initSt.dividendInfo.history.length > 0) {
              st.dividendInfo = deepClone(initSt.dividendInfo);
            }
            if (!st.financialReports) {
              st.financialReports = initSt && initSt.financialReports
                ? deepClone(initSt.financialReports)
                : { quarterly: [], annual: [], aiAnalysis: { summary: '', model: '', updatedAt: '' }, updatedAt: todayLocalISO() };
            } else if ((!st.financialReports.quarterly || st.financialReports.quarterly.length === 0) && initSt && initSt.financialReports && initSt.financialReports.quarterly.length > 0) {
              st.financialReports.quarterly = deepClone(initSt.financialReports.quarterly);
              st.financialReports.annual = deepClone(initSt.financialReports.annual || []);
            }
          }
          return;
        }
      } catch (_) {}
    }

    const initData = ensureNormalizedData(deepClone(globalThis.INITIAL_PORTFOLIO_DATA));
    ctx.setAppData(initData);
    saveState(null, null, { skipBackfillTrigger: true });
  }

  function upsertTodayNavSnapshotData(source = 'auto_price') {
    const appData = ctx.getAppData();
    const today = todayLocalISO();
    const s = calcPortfolioSummary(appData, ctx.uiState.costMethod, today);
    const existingIdx = appData.navSnapshots.findIndex((x) => x.date === today);
    const prev = existingIdx > 0
      ? appData.navSnapshots[existingIdx - 1]
      : existingIdx === 0
      ? null
      : appData.navSnapshots[appData.navSnapshots.length - 1] || null;
    const weeklyDelta = prev ? Math.round((s.totalNav - prev.totalNav) * 100) / 100 : 0;

    const snap = {
      date: today,
      totalNav: Math.round(s.totalNav * 100) / 100,
      loanBalance: Math.round(s.latestLoanBalance * 100) / 100,
      netProfit: Math.round(s.netProfitAfterLoan * 100) / 100,
      weeklyDelta,
      source,
    };
    if (existingIdx !== -1) appData.navSnapshots[existingIdx] = snap;
    else appData.navSnapshots.push(snap);
    appData.navSnapshots.sort((a, b) => (a.date < b.date ? -1 : 1));
    return { snap, today, existed: existingIdx !== -1, summary: s };
  }

  function recordTodayNavSnapshot() {
    const { fmtInt } = ctx;
    const { snap, today } = upsertTodayNavSnapshotData('manual');
    saveState('記錄今日淨值快照');
    ctx.recomputeAndRenderAll();
    document.getElementById('backupDropdown')?.classList.add('hidden');
    ctx.showToast(`已記錄 ${today} 淨值快照（$${fmtInt(snap.totalNav)}）！`, 'success');
  }

  function clearPortfolioHistory(scopes = {}) {
    const appData = ctx.getAppData();
    const Vault = ctx.getVault();
    const clearStocksAndTx = scopes.stocksAndTx !== false;
    const clearSnapshots = scopes.snapshots !== false;
    const clearDayTrades = Boolean(scopes.dayTrades);
    const clearLoansAndFlows = Boolean(scopes.loansAndFlows);

    const clearedParts = [];
    if (clearStocksAndTx) {
      appData.stocks = [];
      appData.transactions = [];
      clearedParts.push('股票庫存與買賣配息明細');
    }
    if (clearSnapshots) {
      appData.navSnapshots = [];
      delete appData.histFillMeta;
      try {
        if (Vault && Vault.isUnlocked() && Vault.removeItem) {
          Vault.removeItem(HIST_PRICE_CACHE_KEY);
        }
      } catch (_) {}
      clearedParts.push('淨值快照與歷史股價快取');
    }
    if (clearDayTrades) {
      appData.dayTrades = [];
      clearedParts.push('當沖戰績紀錄');
    }
    if (clearLoansAndFlows) {
      appData.loanConfig = { bankDisbursement: 0, loans: [] };
      appData.monthlyPayments = [];
      appData.capitalFlows = [];
      clearedParts.push('借款帳本／繳款／資金進出');
    }

    if (ctx.drawer && typeof ctx.drawer.closeDrawer === 'function') {
      ctx.drawer.closeDrawer();
    }
    saveState(null, null, { skipBackfillTrigger: true });
    ctx.recomputeAndRenderAll();
    return clearedParts;
  }

  function exportJsonBackup(opts = {}) {
    try {
      exportVaultJsonBackup(opts);
      ctx.showToast('已匯出完整資料 JSON（含帳務＋研究筆記＋手動季報＋自選股）！', 'success');
    } catch (err) {
      ctx.showToast(`匯出失敗：${err.message}`, 'error');
    }
  }

  async function handleImportJsonFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > MAX_JSON_UPLOAD_BYTES) {
      ctx.showToast('匯入失敗：JSON 檔案超過 15 MB 上限', 'error');
      e.target.value = '';
      return;
    }
    try {
      const parsed = JSON.parse(await file.text(), safeJsonReviver);
      const nextData = parsed.data || parsed;
      if (!nextData || !Array.isArray(nextData.stocks) || !Array.isArray(nextData.transactions)) {
        throw new Error('JSON 格式不符');
      }
      nextData.stocks = nextData.stocks.filter((s) => s && isValidCode(s.code));
      nextData.transactions = nextData.transactions.filter(
        (t) => t && isValidCode(t.code) && (!t.date || isValidIso(t.date))
      );
      if (Array.isArray(nextData.dayTrades)) {
        nextData.dayTrades = nextData.dayTrades.filter(
          (d) => d && (!d.code || isValidCode(d.code)) && (!d.date || isValidIso(d.date))
        );
      }
      ctx.setAppData(ensureNormalizedData(nextData));
      if (parsed.notes && typeof parsed.notes === 'object' && !Array.isArray(parsed.notes)) {
        writeVaultJsonSafe('tw_stock_analysis_notes_v1', parsed.notes);
      }
      if (parsed.manualFinancials && typeof parsed.manualFinancials === 'object' && !Array.isArray(parsed.manualFinancials)) {
        writeVaultJsonSafe('tw_stock_analysis_manual_fin_v1', parsed.manualFinancials);
      }
      if (Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0) {
        writeVaultJsonSafe('tw_stock_analysis_watchlist_v1', parsed.watchlist);
      }
      saveState('匯入完整 JSON 還原', null, { skipBackfillTrigger: true });
      ctx.recomputeAndRenderAll();
      ctx.showToast('完整資料 JSON 還原成功（含帳務、研究筆記與自選設定）！', 'success');
      if (typeof ctx.syncAfterLedgerChange === 'function') {
        void ctx.syncAfterLedgerChange({ reason: 'json_import', forceSnapshot: true, warnOnFail: true });
      }
    } catch (err) {
      ctx.showToast(`匯入失敗：${err.message}`, 'error');
    }
    e.target.value = '';
  }

  function resetToInitialData() {
    if (!confirm('確定重置為初始資料嗎？建議先匯出 JSON 備份。')) return;
    ctx.setAppData(ensureNormalizedData(deepClone(globalThis.INITIAL_PORTFOLIO_DATA)));
    saveState('重置為初始資料');
    ctx.recomputeAndRenderAll();
    ctx.showToast('已重置為初始資料', 'info');
  }

  function exportExcelWorkbook(opts = {}) {
    try {
      const mergedOpts = { costMethod: ctx.uiState.costMethod, ...opts };
      const res = exportVaultSpreadsheet('xlsx', mergedOpts);
      ctx.showToast(`已匯出 Excel（${res.filename}，共 ${res.sheetCount} 張工作表）！`, 'success');
    } catch (err) {
      ctx.showToast(`匯出失敗：${err.message}`, 'error');
    }
  }

  function exportTransactionsCsv(opts = {}) {
    try {
      const res = exportVaultTransactionsCsv(opts);
      ctx.showToast(`已匯出交易明細 CSV（${res.txCount} 筆，含 UTF-8 BOM 防亂碼）！`, 'success');
    } catch (err) {
      ctx.showToast(`匯出失敗：${err.message}`, 'error');
    }
  }

  return {
    readVaultJsonSafe,
    writeVaultJsonSafe,
    saveState,
    loadState,
    ensureNormalizedData,
    upsertTodayNavSnapshotData,
    recordTodayNavSnapshot,
    clearPortfolioHistory,
    exportJsonBackup,
    handleImportJsonFile,
    resetToInitialData,
    exportExcelWorkbook,
    exportTransactionsCsv,
  };
}
