/**
 * 線上互動示範模式統一入口（打包為獨立 dist/demo-site/js/demo.bundle.js，不進入正式離線版 ZIP）
 */
import { DEMO_STOCK_CODES, DEMO_WATCHLIST } from './seed_portfolio.js';
import {
  getDemoSnapshotMeta,
  getDemoStockBundle,
  getDemoStockAdjustmentEvents,
  getDemoLatestPrices,
  getDemoHistCloseSeries,
  getDemoSymbolDict,
  getDemoMarketBundle,
  getDemoStockNews,
  getDemoMarketNews,
  getDemoCloudAiResult,
} from './seed_market.js';
import {
  DEMO_SESSION_KEY,
  DEMO_UI_PREFS_KEY,
  isActive,
  buildInitialVaultStore,
  loadSessionStore,
  saveSessionStore,
  resetDemoData,
  mountDemoBanner,
} from './mode.js';

export const TWStockDemo = {
  DEMO_SESSION_KEY,
  DEMO_UI_PREFS_KEY,
  DEMO_STOCK_CODES,
  DEMO_WATCHLIST,
  isActive,
  buildInitialVaultStore,
  loadSessionStore,
  saveSessionStore,
  resetDemoData,
  getSnapshotMeta: getDemoSnapshotMeta,
  getLatestPrices: getDemoLatestPrices,
  getHistCloseSeries: getDemoHistCloseSeries,
  getSymbolDict: getDemoSymbolDict,
  getStockBundle: getDemoStockBundle,
  getStockAdjustmentEvents: getDemoStockAdjustmentEvents,
  getMarketBundle: getDemoMarketBundle,
  getStockNews: getDemoStockNews,
  getMarketNews: getDemoMarketNews,
  getDemoCloudAiResult,
};

globalThis.TWStockDemo = TWStockDemo;

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountDemoBanner);
  } else {
    mountDemoBanner();
  }
}
