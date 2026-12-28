import { createPositionMachine, sortTransactionsChronological } from '../portfolio/engine.js';

const PORTFOLIO_STORAGE_KEY = 'tw_stock_portfolio_v1';

// 安全唯讀橋接持股帳務系統（從加密金庫讀取，與 stock.html calcStockMetrics 100% 一致）
export function readLocalPortfolioBridge() {
  try {
    const vault = globalThis.TWStockVault;
    const raw =
      vault && vault.isUnlocked()
        ? vault.getItem(PORTFOLIO_STORAGE_KEY)
        : vault
        ? null
        : globalThis.localStorage
        ? globalThis.localStorage.getItem(PORTFOLIO_STORAGE_KEY)
        : null;
    if (!raw) return { available: false, costMethod: 'avg', holdings: [], stocksByCode: {} };
    const parsed = JSON.parse(raw);
    const data = parsed && (parsed.data || parsed);
    if (!data || !Array.isArray(data.stocks)) {
      return { available: false, costMethod: 'avg', holdings: [], stocksByCode: {} };
    }

    const costMethod = parsed?.uiPrefs?.costMethod === 'fifo' ? 'fifo' : 'avg';
    const txByCode = new Map();
    for (const tx of data.transactions || []) {
      if (!txByCode.has(tx.code)) txByCode.set(tx.code, []);
      txByCode.get(tx.code).push(tx);
    }

    const holdings = [];
    const stocksByCode = {};
    for (const st of data.stocks) {
      const txs = sortTransactionsChronological(txByCode.get(st.code) || []);
      const machine = createPositionMachine(costMethod);
      for (const tx of txs) machine.applyTx(tx);
      const pos = machine.finalize();

      const longShares = pos.spotShares + pos.marginShares;
      const totalLongCost = pos.spotCostBasis + pos.marginFullCost;
      const avgCost = longShares > 0
        ? totalLongCost / longShares
        : (pos.shortShares > 0 ? pos.shortCollateralBalance / pos.shortShares : 0);

      stocksByCode[st.code] = {
        code: st.code,
        name: st.name,
        market: st.market,
        category: st.category,
        shares: longShares,
        spotShares: pos.spotShares,
        marginShares: pos.marginShares,
        shortShares: pos.shortShares,
        avgCost,
        currentPrice: Number(st.currentPrice) || 0,
        analysis: st.analysis || null,
        financialReports: st.financialReports || null,
      };
      if (longShares > 0 || pos.shortShares > 0) {
        holdings.push(stocksByCode[st.code]);
      }
    }
    let totalMarketValue = 0;
    let totalCostBasis = 0;
    for (const h of holdings) {
      const px = h.currentPrice > 0 ? h.currentPrice : h.avgCost;
      totalMarketValue += h.shares * px;
      totalCostBasis += h.shares * h.avgCost;
    }
    return {
      available: true,
      costMethod,
      holdings,
      stocksByCode,
      holdingCount: holdings.length,
      totalMarketValue: Math.round(totalMarketValue),
      totalCostBasis: Math.round(totalCostBasis),
    };
  } catch (_) {
    return {
      available: false,
      costMethod: 'avg',
      holdings: [],
      stocksByCode: {},
      holdingCount: 0,
      totalMarketValue: 0,
      totalCostBasis: 0,
    };
  }
}
