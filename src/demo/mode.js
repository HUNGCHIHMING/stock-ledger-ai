/**
 * 線上互動示範模式核心控制層
 * - 僅使用 sessionStorage（失敗時退回純記憶體），絕不寫入 localStorage 或 IndexedDB
 * - 於頁面最上方掛載可重置、可導流至正式離線版的 Demo 提示條
 */
import { APP_VERSION, VERSION_INFO } from '../shared/version.js';
import { buildDemoPortfolioData, buildDemoNotes, DEMO_WATCHLIST } from './seed_portfolio.js';
import { getDemoSnapshotMeta } from './seed_market.js';

export const DEMO_SESSION_KEY = 'twstock_demo_vault_session_v1';
export const DEMO_UI_PREFS_KEY = 'twstock_demo_ui_prefs_v1';
const PORTFOLIO_KEY = 'tw_stock_portfolio_v1';
const WATCHLIST_KEY = 'tw_stock_analysis_watchlist_v1';
const NOTES_KEY = 'tw_stock_analysis_notes_v1';

let fallbackMemStore = null;

export function isActive() {
  return true;
}

export function buildInitialVaultStore() {
  const data = buildDemoPortfolioData();
  const notes = buildDemoNotes();
  const portfolioPayload = {
    version: APP_VERSION,
    savedAt: new Date().toISOString(),
    uiPrefs: {
      costMethod: 'avg',
      theme: 'dark',
      navRange: 'ALL',
      showDrawdown: false,
      allocMode: 'stock',
      rankScope: 'all',
      realizedPeriod: 'month',
      holdingOnly: false,
      dtTrendPeriod: 'month',
    },
    data,
  };
  return {
    [PORTFOLIO_KEY]: JSON.stringify(portfolioPayload),
    [WATCHLIST_KEY]: JSON.stringify(DEMO_WATCHLIST),
    [NOTES_KEY]: JSON.stringify(notes),
  };
}

export function saveSessionStore(storeObj) {
  const cloned = { ...(storeObj || {}) };
  fallbackMemStore = cloned;
  try {
    if (globalThis.sessionStorage) {
      globalThis.sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(cloned));
    }
  } catch (_) {}
}

export function loadSessionStore() {
  try {
    if (globalThis.sessionStorage) {
      const raw = globalThis.sessionStorage.getItem(DEMO_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed[PORTFOLIO_KEY]) {
          fallbackMemStore = parsed;
          return { ...parsed };
        }
      }
    }
  } catch (_) {}
  if (fallbackMemStore && fallbackMemStore[PORTFOLIO_KEY]) {
    return { ...fallbackMemStore };
  }
  const initial = buildInitialVaultStore();
  saveSessionStore(initial);
  return { ...initial };
}

export function resetDemoData({ reload = true } = {}) {
  try {
    if (globalThis.sessionStorage) {
      const toDelete = [];
      for (let i = 0; i < globalThis.sessionStorage.length; i++) {
        const k = globalThis.sessionStorage.key(i);
        if (!k) continue;
        if (
          k === DEMO_SESSION_KEY ||
          k === DEMO_UI_PREFS_KEY ||
          k.startsWith('tw_stock_') ||
          k.startsWith('twstock_demo_')
        ) {
          toDelete.push(k);
        }
      }
      for (const k of toDelete) {
        try { globalThis.sessionStorage.removeItem(k); } catch (_) {}
      }
    }
  } catch (_) {}
  const fresh = buildInitialVaultStore();
  saveSessionStore(fresh);
  if (reload && globalThis.location && typeof globalThis.location.reload === 'function') {
    globalThis.location.reload();
  }
  return fresh;
}

export function mountDemoBanner() {
  if (typeof document === 'undefined' || !document.body) return;
  if (document.getElementById('twDemoTopBar')) return;

  const bar = document.createElement('div');
  bar.id = 'twDemoTopBar';
  bar.className = 'demo-topbar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', '線上互動示範模式提示');

  const meta = getDemoSnapshotMeta();
  const fullText = meta.hasRealSnapshot
    ? (meta.hasSyntheticTail
        ? `目前為<strong>真實歷史至 ${meta.snapshotDate}（後續模擬延伸）</strong>＋虛擬示範帳務（僅存於本分頁記憶體，重整保留、關閉清除）。`
        : `目前為<strong>真實歷史行情（至 ${meta.snapshotDate}）</strong>＋虛擬示範帳務（僅存於本分頁記憶體，重整保留、關閉清除）。`)
    : '目前為<strong>純前端虛擬資料</strong>，免設密碼即可試玩全部圖表與真算引擎（僅存於本分頁記憶體，重整保留、關閉清除）。';
  const shortText = meta.hasRealSnapshot
    ? `真實歷史至 ${meta.snapshotDate}${meta.hasSyntheticTail ? '+模擬延伸' : ''}`
    : '純虛擬示範資料（關閉分頁即清除）';

  const curPath = String(globalThis.location?.pathname || '').toLowerCase();
  const hasPageTour = curPath.endsWith('/stock.html') || curPath.endsWith('/analysis.html');
  const tourBtnHtml = hasPageTour
    ? '<button type="button" id="btnDemoStartTour" class="demo-topbar-btn">🎯 功能導覽</button>'
    : '';

  const releaseUrl = VERSION_INFO?.releasesUrl || 'https://github.com/HUNGCHIHMING/stock-ledger-ai/releases';
  bar.innerHTML =
    '<div class="demo-topbar-inner">' +
    '<div class="demo-topbar-info">' +
    '<span class="demo-topbar-badge">示範模式</span>' +
    `<span class="demo-topbar-text">${fullText}</span>` +
    `<span class="demo-topbar-text-short">${shortText}</span>` +
    '</div>' +
    '<div class="demo-topbar-actions">' +
    tourBtnHtml +
    '<button type="button" id="btnDemoResetData" class="demo-topbar-btn">↺ 重置資料</button>' +
    `<a href="${releaseUrl}" target="_blank" rel="noopener noreferrer" class="demo-topbar-btn is-primary">⬇ 下載離線正式版</a>` +
    '</div>' +
    '</div>';

  document.body.insertBefore(bar, document.body.firstChild);

  const tourBtn = document.getElementById('btnDemoStartTour');
  if (tourBtn) {
    tourBtn.addEventListener('click', () => {
      globalThis.TWStock?.Tour?.start?.();
    });
  }

  const resetBtn = document.getElementById('btnDemoResetData');
  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      resetDemoData({ reload: true });
    });
  }
}
