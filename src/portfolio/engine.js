import { todayLocalISO } from '../shared/format.js';
import { resolveStockAnalysis, resolveTargetPriceMeta } from '../shared/target_price_meta.js';

export { todayLocalISO, resolveStockAnalysis, resolveTargetPriceMeta };

export const TX_TYPE_ORDER = {
  買進: 0,
  融資買進: 0,
  融券賣出: 0,
  現金償還: 1,
  配股: 2,
  賣出: 3,
  融資賣出: 3,
  融券買進: 3,
  配息: 4,
};

export const CREDIT_TX_TYPES = new Set(['融資買進', '融資賣出', '現金償還', '融券賣出', '融券買進']);
export const PRICE_TX_TYPES = new Set(['買進', '賣出', '融資買進', '融資賣出', '融券賣出', '融券買進']);
export const DEFAULT_MARGIN_RATE_PCT = 6.45;
export const DEFAULT_SHORT_RATE_PCT = 0.2;
export const DEFAULT_BORROW_FEE_RATE = 0.0008;
// 融資利息統一以實際動用融資批次先進先出（FIFO）順序計息，與 AVG／FIFO 成本法完全解耦
export const MARGIN_INTEREST_LOT_POLICY = 'fifo';

export function parseISODays(iso) {
  const parts = String(iso || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return null;
  return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86400000);
}

// 依先進先出（FIFO）批次估算融資賣出／現金償還應還本金與動用利息（獨立於 AVG/FIFO 成本法）
export function estimateMarginRepayFifo(marginLots, shares, sellDateISO, overrideRate = null) {
  const qty = Math.max(0, Number(shares) || 0);
  const lots = Array.isArray(marginLots) ? marginLots : [];
  if (qty <= 0 || lots.length === 0) {
    return { repaidLoan: 0, estimatedInterest: 0, lotPolicy: MARGIN_INTEREST_LOT_POLICY };
  }
  const sellDays = parseISODays(sellDateISO);
  const customRate = Number(overrideRate) > 0 ? Number(overrideRate) : null;
  const totalLotShares = lots.reduce((s, l) => s + Math.max(0, Number(l && l.shares) || 0), 0);
  const closingAll = totalLotShares > 0 && qty >= totalLotShares - 1e-6;

  let rem = qty;
  let totalLoan = 0;
  let totalInt = 0;
  for (const lot of lots) {
    if (!lot) continue;
    const lotShares = Math.max(0, Number(lot.shares) || 0);
    const lotLoan = Math.max(0, Number(lot.loan) || 0);
    let loanPart = 0;
    if (closingAll) {
      loanPart = lotLoan;
    } else if (lotShares <= 1e-8 && lotLoan > 1e-6) {
      // 殘餘未清償本金優先納入清償試算
      loanPart = lotLoan;
    } else if (rem > 1e-8 && lotShares > 1e-8) {
      const take = Math.min(rem, lotShares);
      loanPart = lotLoan * (take / lotShares);
      rem -= take;
    }
    if (loanPart > 0) {
      totalLoan += loanPart;
      if (sellDays !== null && lot.date) {
        const ld = parseISODays(lot.date);
        if (ld !== null) {
          const heldDays = Math.max(0, sellDays - ld);
          const rate = customRate || (Number(lot.rate) > 0 ? Number(lot.rate) : DEFAULT_MARGIN_RATE_PCT);
          totalInt += loanPart * (rate / 100) * (heldDays / 365);
        }
      }
    }
    if (!closingAll && rem <= 1e-8) break;
  }

  return {
    repaidLoan: Math.round(totalLoan),
    estimatedInterest: Math.round(totalInt),
    lotPolicy: MARGIN_INTEREST_LOT_POLICY,
  };
}

export const BOND_ETF_EXEMPT_END = '2036-12-31';
export const ACTIVE_BOND_ETF_EXEMPT_START = '2027-01-01';

export function isEtfCategory(category = '', code = '') {
  const cat = String(category || '').trim().toUpperCase();
  const c = String(code || '').trim().toUpperCase();
  return cat.includes('ETF') || c.startsWith('00');
}

export function inferDefaultCategoryByCode(code = '') {
  const c = String(code || '').trim().toUpperCase();
  if (/^00\d{3,4}[LR]$/.test(c)) return '槓反ETF';
  if (/^00\d{3,4}D$/.test(c)) return '主動債券ETF';
  if (/^00\d{3,4}B$/.test(c)) return '債券ETF';
  if (c.startsWith('00')) return 'ETF';
  return '個股';
}

export function classifyTwTaxInstrument({ code = '', name = '', category = '' } = {}) {
  const c = String(code || '').trim().toUpperCase();
  const n = String(name || '').trim();
  const cat = String(category || '').trim();
  const combined = `${cat} ${n}`;
  const isEtf = isEtfCategory(cat, c);

  // 1. 優先排除槓桿型／反向型（含美債正2 00680L、美債反1 00681R），法規不適用免徵證交稅
  if (/^00\d{3,4}[LR]$/.test(c) || cat === '槓反ETF' || /(正\s*2|反\s*1|槓桿|反向)/i.test(combined)) {
    return 'leveraged_etf';
  }

  // 2. 主動式債券 ETF（如 00980D）
  const isConvertibleOrBalanced = /(可轉債|平衡|多重資產|股債)/i.test(combined);
  const hasBondKeyword = /(債|美債|公債|投資級|非投等|金融債|公司債|市政債|短債|長債|國庫券)/i.test(combined);
  if (
    /^00\d{3,4}D$/.test(c) ||
    cat === '主動債券ETF' ||
    (isEtf && /主動/i.test(combined) && hasBondKeyword && !isConvertibleOrBalanced)
  ) {
    return 'active_bond_etf';
  }

  // 3. 公司債、金融債與被動式債券 ETF（如 00679B、00937B）
  if (
    /^00\d{3,4}B$/.test(c) ||
    /^(債券ETF|公司債|金融債|債券|公司債\/金融債)$/i.test(cat) ||
    (isEtf && !/主動/i.test(combined) && hasBondKeyword && !isConvertibleOrBalanced)
  ) {
    return 'bond_etf';
  }

  // 4. 一般 ETF（含主動式股票 ETF 0098xA、市值型、高股息等）
  if (isEtf) {
    return 'etf';
  }

  return 'stock';
}

export function resolveTwSecuritiesTaxRate({
  code = '',
  name = '',
  category = '個股',
  tradeDate = '',
  isDayTrade = false,
  creditSell = false,
} = {}) {
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(tradeDate || '').trim())
    ? String(tradeDate).trim()
    : todayLocalISO();
  const kind = classifyTwTaxInstrument({ code, name, category });

  if (kind === 'leveraged_etf') {
    return {
      rate: 0.001,
      kind,
      reason: '槓桿／反向 ETF 不適用免稅（0.1%）',
    };
  }
  if (kind === 'active_bond_etf') {
    if (dateStr >= ACTIVE_BOND_ETF_EXEMPT_START && dateStr <= BOND_ETF_EXEMPT_END) {
      return {
        rate: 0,
        kind,
        reason: '主動式債券 ETF 2027/1/1～2036/12/31 免徵證交稅（0%）',
      };
    }
    return {
      rate: 0.001,
      kind,
      reason: '主動式債券 ETF（2026/12/31 前或屆期後課 0.1%）',
    };
  }
  if (kind === 'bond_etf') {
    if (dateStr <= BOND_ETF_EXEMPT_END) {
      return {
        rate: 0,
        kind,
        reason: '公司債／金融債／被動式債券 ETF 免徵證交稅至 2036/12/31（0%）',
      };
    }
    return {
      rate: 0.001,
      kind,
      reason: '債券 ETF 免稅期後適用 0.1%',
    };
  }
  if (kind === 'etf') {
    return {
      rate: 0.001,
      kind,
      reason: '一般 ETF 固定 0.1%（不因當沖升至 0.15%）',
    };
  }
  if (isDayTrade && !creditSell) {
    return {
      rate: 0.0015,
      kind,
      reason: '個股現股當沖減半稅率 0.15%',
    };
  }
  return {
    rate: 0.003,
    kind,
    reason: creditSell ? '信用賣出固定 0.3%' : '一般個股證交稅 0.3%',
  };
}

// 台股交割實務：折扣後手續費與證交稅皆角以下無條件捨去至整數元（+1e-9 防浮點誤差誤削）
function calcTwFee(gross, disc, minF) {
  const feeBefore = gross * 0.001425;
  const fee = gross > 0 ? Math.max(Math.floor(feeBefore * disc + 1e-9), minF) : 0;
  return { feeBefore, fee };
}

function calcTwTax(gross, taxRate) {
  return gross > 0 ? Math.floor(gross * taxRate + 1e-9) : 0;
}

export function calcTradeFees(params) {
  const {
    type = '買進',
    code = '',
    name = '',
    date = '',
    price = 0,
    shares = 0,
    discount = 0.18,
    minFee = 20,
    category = '個股',
    market = 'TWSE',
    isDayTrade = false,
    dividend = 0,
    incomeTax = 0,
    wireFee = 0,
    marginRatio = null,
    marginLoan = null,
    shortMargin = null,
    shortCollateral = null,
    borrowFeeRate = null,
    borrowFee = null,
    interest = 0,
    fee: manualFee = null,
  } = params || {};

  const p = Number(price) || 0;
  const sh = Number(shares) || 0;
  const disc = Number(discount) > 0 ? Number(discount) : 0.18;
  const minF = Number(minFee) >= 0 ? Number(minFee) : 20;

  if (type === '買進' || type === '賣出') {
    const gross = p * sh;
    const { feeBefore, fee } = calcTwFee(gross, disc, minF);
    let tax = 0;
    let taxRate = 0;
    let taxRateReason = '';
    if (type === '賣出' && gross > 0) {
      const taxMeta = resolveTwSecuritiesTaxRate({
        code,
        name,
        category,
        tradeDate: date,
        isDayTrade,
        creditSell: false,
      });
      taxRate = taxMeta.rate;
      taxRateReason = taxMeta.reason;
      tax = calcTwTax(gross, taxRate);
    }
    const netCashflow = type === '買進' ? -(gross + fee) : (gross - fee - tax);
    return {
      feeBefore,
      fee,
      tax,
      taxRate,
      taxRateReason,
      marginLoan: 0,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: 0,
      netCashflow,
    };
  }

  if (type === '融資買進') {
    const gross = p * sh;
    const { feeBefore, fee } = calcTwFee(gross, disc, minF);
    const defaultRatio = market === 'TPEx' ? 0.5 : 0.6;
    const ratio = Number(marginRatio) > 0 ? Number(marginRatio) : defaultRatio;
    const hasExplicitLoan = marginLoan !== undefined && marginLoan !== null && marginLoan !== '';
    const loan = hasExplicitLoan
      ? Math.max(0, Number(marginLoan) || 0)
      : (gross >= 1000 ? Math.floor((gross * ratio) / 1000) * 1000 : Math.floor(gross * ratio));
    const netCashflow = -(gross - loan + fee);
    return {
      feeBefore,
      fee,
      tax: 0,
      marginLoan: loan,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: 0,
      netCashflow,
    };
  }

  if (type === '融資賣出') {
    const gross = p * sh;
    const { feeBefore, fee } = calcTwFee(gross, disc, minF);
    const taxMeta = resolveTwSecuritiesTaxRate({
      code,
      name,
      category,
      tradeDate: date,
      isDayTrade: false,
      creditSell: true,
    });
    const tax = calcTwTax(gross, taxMeta.rate);
    const repaidLoan = Math.max(0, Number(marginLoan) || 0);
    const intAmt = Math.max(0, Number(interest) || 0);
    const netCashflow = gross - fee - tax - repaidLoan - intAmt;
    return {
      feeBefore,
      fee,
      tax,
      taxRate: taxMeta.rate,
      taxRateReason: taxMeta.reason,
      marginLoan: repaidLoan,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: intAmt,
      netCashflow,
    };
  }

  if (type === '現金償還') {
    const repaidLoan = Math.max(0, Number(marginLoan) || 0);
    const intAmt = Math.max(0, Number(interest) || 0);
    const f = manualFee !== undefined && manualFee !== null && manualFee !== '' ? Math.max(0, Number(manualFee) || 0) : 0;
    const netCashflow = -(repaidLoan + intAmt + f);
    return {
      feeBefore: 0,
      fee: f,
      tax: 0,
      marginLoan: repaidLoan,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: intAmt,
      netCashflow,
    };
  }

  if (type === '融券賣出') {
    const gross = p * sh;
    const { feeBefore, fee } = calcTwFee(gross, disc, minF);
    const taxMeta = resolveTwSecuritiesTaxRate({
      code,
      name,
      category,
      tradeDate: date,
      isDayTrade: false,
      creditSell: true,
    });
    const tax = calcTwTax(gross, taxMeta.rate);
    const bRate =
      borrowFeeRate !== undefined && borrowFeeRate !== null && borrowFeeRate !== '' && Number.isFinite(Number(borrowFeeRate)) && Number(borrowFeeRate) >= 0
        ? Number(borrowFeeRate)
        : DEFAULT_BORROW_FEE_RATE;
    const hasExplicitBFee = borrowFee !== undefined && borrowFee !== null && borrowFee !== '';
    const bFee = hasExplicitBFee ? Math.max(0, Number(borrowFee) || 0) : Math.floor(gross * bRate + 1e-9);
    const collateral = Math.max(0, gross - fee - tax - bFee);
    const mRatio = Number(marginRatio) > 0 ? Number(marginRatio) : 0.9;
    const hasExplicitDeposit = shortMargin !== undefined && shortMargin !== null && shortMargin !== '';
    const deposit = hasExplicitDeposit
      ? Math.max(0, Number(shortMargin) || 0)
      : (gross >= 100 ? Math.ceil((gross * mRatio) / 100) * 100 : Math.ceil(gross * mRatio));
    const netCashflow = -deposit;
    return {
      feeBefore,
      fee,
      tax,
      taxRate: taxMeta.rate,
      taxRateReason: taxMeta.reason,
      marginLoan: 0,
      shortMargin: deposit,
      shortCollateral: collateral,
      borrowFee: bFee,
      interest: 0,
      netCashflow,
    };
  }

  if (type === '融券買進') {
    const gross = p * sh;
    const { feeBefore, fee } = calcTwFee(gross, disc, minF);
    const releasedDeposit = Math.max(0, Number(shortMargin) || 0);
    const releasedCollateral = Math.max(0, Number(shortCollateral) || 0);
    const intCredit = Number(interest) || 0;
    const netCashflow = releasedDeposit + releasedCollateral - (gross + fee) + intCredit;
    return {
      feeBefore,
      fee,
      tax: 0,
      marginLoan: 0,
      shortMargin: releasedDeposit,
      shortCollateral: releasedCollateral,
      borrowFee: 0,
      interest: intCredit,
      netCashflow,
    };
  }

  if (type === '配息') {
    const netCashflow = (Number(dividend) || 0) - (Number(incomeTax) || 0) - (Number(wireFee) || 0);
    return {
      feeBefore: 0,
      fee: 0,
      tax: 0,
      marginLoan: 0,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: 0,
      netCashflow,
    };
  }

  return {
    feeBefore: 0,
    fee: 0,
    tax: 0,
    marginLoan: 0,
    shortMargin: 0,
    shortCollateral: 0,
    borrowFee: 0,
    interest: 0,
    netCashflow: 0,
  };
}

export function sortTransactionsChronological(txs) {
  return [...(txs || [])].sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    const oa = TX_TYPE_ORDER[a.type] ?? 9;
    const ob = TX_TYPE_ORDER[b.type] ?? 9;
    if (oa !== ob) return oa - ob;
    return String(a.id || '').localeCompare(String(b.id || ''));
  });
}

// 三倉獨立狀態機（現股 / 融資 / 融券），支援 AVG 與 FIFO 雙成本模式
export function createPositionMachine(costMethod = 'avg') {
  const state = {
    costMethod,
    // 現股池
    spotShares: 0,
    spotCostBasis: 0,
    spotLots: [],
    // 融資池（marginCostLots 僅供 FIFO 成本基礎計算；marginLots 獨立按先進先出追蹤融資動用本金、天數與利率，不受成本法切換影響）
    marginShares: 0,
    marginFullCost: 0,
    marginLoanBalance: 0,
    marginCostLots: [],
    marginLots: [],
    // 融券池
    shortShares: 0,
    shortMarginBalance: 0,
    shortCollateralBalance: 0,
    shortLots: [],
    // 累積統計
    realizedTradePnl: 0,
    totalDividends: 0,
    totalBuyCost: 0,
    totalSellProceeds: 0,
    lastPrice: 0,
    // 追蹤該標的最近一次成交紀錄使用之手續費折數與最低手續費（供未實現預估稅費動態沿用）
    lastFeeDiscount: null,
    lastMinFee: null,
  };

  function consumeMarginCostLotsFifo(qty) {
    let rem = qty;
    let soldFullCost = 0;
    while (rem > 1e-8 && state.marginCostLots.length > 0) {
      const head = state.marginCostLots[0];
      const take = Math.min(rem, head.shares);
      soldFullCost += take * head.unitFullCost;
      head.shares -= take;
      rem -= take;
      if (head.shares <= 1e-8) state.marginCostLots.shift();
    }
    return soldFullCost;
  }

  function previewMarginLoanFifoByShares(qty) {
    let rem = Math.max(0, Number(qty) || 0);
    let autoLoan = 0;
    for (const lot of state.marginLots) {
      if (rem <= 1e-8) break;
      if (lot.shares <= 1e-8) continue;
      const take = Math.min(rem, lot.shares);
      autoLoan += lot.loan * (take / lot.shares);
      rem -= take;
    }
    return autoLoan;
  }

  // 獨立於 AVG／FIFO 成本法，統一按先進先出（FIFO）順序沖銷融資動用股數與借貸本金
  function applyMarginLoanRepaymentFifo(sharesToConsume, repaidLoan, closingAll) {
    if (closingAll) {
      state.marginLots = [];
      return;
    }
    let remShares = Math.max(0, Number(sharesToConsume) || 0);
    if (remShares > 1e-8) {
      for (const lot of state.marginLots) {
        if (remShares <= 1e-8) break;
        if (lot.shares <= 1e-8) continue;
        const take = Math.min(remShares, lot.shares);
        lot.shares = Math.max(0, lot.shares - take);
        remShares -= take;
      }
    }
    let remLoan = Math.max(0, Number(repaidLoan) || 0);
    if (remLoan > 1e-8) {
      for (const lot of state.marginLots) {
        if (remLoan <= 1e-8) break;
        if (lot.loan <= 1e-8) continue;
        const pay = Math.min(remLoan, lot.loan);
        lot.loan = Math.max(0, lot.loan - pay);
        remLoan -= pay;
      }
    }
    state.marginLots = state.marginLots.filter((l) => l.shares > 1e-8 || l.loan > 1e-6);
  }

  function applyTx(tx) {
    if (!tx) return { cashflowDelta: 0, realizedDelta: 0 };
    const cf = Number(tx.netCashflow) || 0;
    let effectiveCf = cf;
    const txShares = Number(tx.shares) || 0;
    const txPrice = Number(tx.price) || 0;
    const txFee = Number(tx.fee) || 0;
    const txTax = Number(tx.tax) || 0;
    const txBorrowFee = Number(tx.borrowFee) || 0;
    const prevRealized = state.realizedTradePnl;
    const prevDiv = state.totalDividends;

    if (PRICE_TX_TYPES.has(tx.type)) {
      if (tx.discount !== undefined && tx.discount !== null && tx.discount !== '') {
        const dVal = Number(tx.discount);
        if (Number.isFinite(dVal) && dVal > 0) state.lastFeeDiscount = dVal;
      }
      if (tx.minFee !== undefined && tx.minFee !== null && tx.minFee !== '') {
        const mVal = Number(tx.minFee);
        if (Number.isFinite(mVal) && mVal >= 0) state.lastMinFee = mVal;
      }
    }

    if (tx.type === '買進') {
      const cost = Math.abs(cf);
      state.totalBuyCost += cost;
      if (costMethod === 'fifo') {
        state.spotLots.push({ shares: txShares, unitCost: txShares > 0 ? cost / txShares : 0 });
      } else {
        state.spotCostBasis += cost;
      }
      state.spotShares += txShares;
      if (txPrice > 0) state.lastPrice = txPrice;
      else if (txShares > 0 && cost > 0) state.lastPrice = cost / txShares;
    } else if (tx.type === '賣出') {
      state.totalSellProceeds += cf;
      if (costMethod === 'fifo') {
        let rem = txShares;
        let soldCost = 0;
        while (rem > 1e-8 && state.spotLots.length > 0) {
          const head = state.spotLots[0];
          const take = Math.min(rem, head.shares);
          soldCost += take * head.unitCost;
          head.shares -= take;
          rem -= take;
          if (head.shares <= 1e-8) state.spotLots.shift();
        }
        state.realizedTradePnl += cf - soldCost;
        state.spotShares = Math.max(0, state.spotShares - txShares);
      } else {
        const avg = state.spotShares > 0 ? state.spotCostBasis / state.spotShares : 0;
        const soldShares = Math.min(txShares, state.spotShares);
        const soldCost = avg * soldShares;
        state.realizedTradePnl += cf - soldCost;
        state.spotCostBasis = Math.max(0, state.spotCostBasis - soldCost);
        state.spotShares = Math.max(0, state.spotShares - txShares);
      }
      if (Math.abs(state.spotShares) < 1e-6) {
        state.spotShares = 0;
        state.spotCostBasis = 0;
        state.spotLots = [];
      }
      if (txPrice > 0) state.lastPrice = txPrice;
    } else if (tx.type === '融資買進') {
      const outCash = Math.abs(cf);
      const hasExplicitLoan = tx.marginLoan !== undefined && tx.marginLoan !== null && tx.marginLoan !== '' && Number(tx.marginLoan) >= 0;
      const loan = hasExplicitLoan
        ? Number(tx.marginLoan)
        : Math.max(0, txPrice * txShares + txFee - outCash);
      const fullCost = outCash + loan;
      const rate = Number(tx.marginRate) > 0 ? Number(tx.marginRate) : DEFAULT_MARGIN_RATE_PCT;
      const unitFullCost = txShares > 0 ? fullCost / txShares : 0;
      state.totalBuyCost += outCash;
      state.marginShares += txShares;
      state.marginFullCost += fullCost;
      state.marginLoanBalance += loan;
      if (costMethod === 'fifo') {
        state.marginCostLots.push({ shares: txShares, unitFullCost });
      }
      state.marginLots.push({
        shares: txShares,
        unitFullCost,
        loan,
        date: tx.date || '',
        rate,
      });
      if (txPrice > 0) state.lastPrice = txPrice;
    } else if (tx.type === '融資賣出') {
      const prevShares = state.marginShares;
      const soldShares = Math.min(txShares, prevShares);
      let soldFullCost = 0;
      if (costMethod === 'fifo') {
        soldFullCost = consumeMarginCostLotsFifo(txShares);
      } else {
        const avgFull = prevShares > 0 ? state.marginFullCost / prevShares : 0;
        soldFullCost = avgFull * soldShares;
      }
      const autoLoan = previewMarginLoanFifoByShares(soldShares);
      const nextSharesRaw = Math.max(0, prevShares - txShares);
      const closingAll = nextSharesRaw < 1e-6;
      const hasExplicitLoan = tx.marginLoan !== undefined && tx.marginLoan !== null && tx.marginLoan !== '' && Number(tx.marginLoan) > 0;
      const declaredLoan = hasExplicitLoan ? Number(tx.marginLoan) : 0;
      const repaidLoan = closingAll
        ? state.marginLoanBalance
        : hasExplicitLoan
        ? Math.min(state.marginLoanBalance, declaredLoan)
        : Math.min(state.marginLoanBalance, autoLoan);

      // 若未填 marginLoan（如歷史補錄或批次匯入留空），calcTradeFees 會以 0 還款算出未扣貸款之 netCashflow，須自動扣除 repaidLoan 避免高估現金與損益
      if (!hasExplicitLoan && repaidLoan > 0 && txPrice * txShares > 0) {
        const grossNetBeforeLoan = txPrice * txShares - txFee - txTax - Math.max(0, Number(tx.interest) || 0);
        if (cf > grossNetBeforeLoan - repaidLoan * 0.5) {
          effectiveCf = cf - repaidLoan;
        }
      } else if (hasExplicitLoan && closingAll && Math.abs(repaidLoan - declaredLoan) > 1e-6) {
        effectiveCf = cf - (repaidLoan - declaredLoan);
      }

      applyMarginLoanRepaymentFifo(soldShares, repaidLoan, closingAll);

      state.totalSellProceeds += effectiveCf;
      state.realizedTradePnl += (effectiveCf + repaidLoan) - soldFullCost;
      state.marginFullCost = Math.max(0, state.marginFullCost - soldFullCost);
      state.marginLoanBalance = Math.max(0, state.marginLoanBalance - repaidLoan);
      state.marginShares = closingAll ? 0 : nextSharesRaw;
      if (closingAll) {
        state.marginFullCost = 0;
        state.marginLoanBalance = 0;
        state.marginCostLots = [];
        state.marginLots = [];
      }
      if (txPrice > 0) state.lastPrice = txPrice;
    } else if (tx.type === '現金償還') {
      const outCash = Math.abs(cf);
      state.totalBuyCost += outCash;
      const prevShares = state.marginShares;
      const prevLoan = state.marginLoanBalance;
      const hasExplicitLoan = tx.marginLoan !== undefined && tx.marginLoan !== null && tx.marginLoan !== '' && Number(tx.marginLoan) > 0;
      const explicitLoanVal = hasExplicitLoan ? Number(tx.marginLoan) : 0;

      // 區分「部分償還本金（未指定轉出股數）」與「指定股數／全額清償轉現股」
      const isPartialPrincipalOnly =
        txShares <= 0 && hasExplicitLoan && explicitLoanVal < prevLoan - 1e-6;
      const moveShares = isPartialPrincipalOnly
        ? 0
        : txShares > 0
        ? Math.min(txShares, prevShares)
        : prevShares;
      const autoLoanForMove = moveShares > 0 ? previewMarginLoanFifoByShares(moveShares) : prevLoan;
      const rawRepaidLoan = hasExplicitLoan
        ? Math.min(prevLoan, explicitLoanVal)
        : Math.min(prevLoan, autoLoanForMove);
      const loanCleared = prevLoan - rawRepaidLoan <= 1e-6;
      const effectiveMoveShares = loanCleared && prevShares > 0 ? prevShares : moveShares;
      const closingAll = prevShares > 0 && (loanCleared || Math.abs(prevShares - effectiveMoveShares) < 1e-6);
      const repaidLoan = closingAll ? prevLoan : rawRepaidLoan;

      let movedFullCost = 0;
      if (effectiveMoveShares > 0) {
        if (costMethod === 'fifo') {
          movedFullCost = consumeMarginCostLotsFifo(effectiveMoveShares);
          state.spotLots.push({ shares: effectiveMoveShares, unitCost: movedFullCost / effectiveMoveShares });
        } else {
          const avgFull = prevShares > 0 ? state.marginFullCost / prevShares : 0;
          movedFullCost = avgFull * effectiveMoveShares;
          state.spotCostBasis += movedFullCost;
        }
        state.spotShares += effectiveMoveShares;
        state.marginFullCost = Math.max(0, state.marginFullCost - movedFullCost);
        state.marginShares = closingAll ? 0 : Math.max(0, prevShares - effectiveMoveShares);
      }

      applyMarginLoanRepaymentFifo(effectiveMoveShares, repaidLoan, closingAll);

      state.marginLoanBalance = Math.max(0, prevLoan - repaidLoan);
      if (closingAll || state.marginShares < 1e-6) {
        state.marginShares = 0;
        state.marginFullCost = 0;
        state.marginLoanBalance = 0;
        state.marginCostLots = [];
        state.marginLots = [];
      }
      const hasExplicitInterest = tx.interest !== undefined && tx.interest !== null && tx.interest !== '' && Number(tx.interest) >= 0;
      const interestPaid = hasExplicitInterest ? Number(tx.interest) : Math.max(0, outCash - repaidLoan);
      state.realizedTradePnl -= interestPaid;
    } else if (tx.type === '融券賣出') {
      const deposit = Math.abs(cf);
      const hasExplicitColl = tx.shortCollateral !== undefined && tx.shortCollateral !== null && tx.shortCollateral !== '' && Number(tx.shortCollateral) > 0;
      const collateral = hasExplicitColl
        ? Number(tx.shortCollateral)
        : Math.max(0, txPrice * txShares - txFee - txTax - txBorrowFee);
      const rate = Number(tx.shortRate) > 0 ? Number(tx.shortRate) : DEFAULT_SHORT_RATE_PCT;
      state.totalBuyCost += deposit;
      state.shortShares += txShares;
      state.shortMarginBalance += deposit;
      state.shortCollateralBalance += collateral;
      state.shortLots.push({
        shares: txShares,
        unitMargin: txShares > 0 ? deposit / txShares : 0,
        unitCollateral: txShares > 0 ? collateral / txShares : 0,
        date: tx.date || '',
        rate,
      });
      if (txPrice > 0) state.lastPrice = txPrice;
    } else if (tx.type === '融券買進') {
      const prevShares = state.shortShares;
      const coverShares = Math.min(txShares, prevShares);
      let releasedMargin = 0;
      let releasedCollateral = 0;
      if (costMethod === 'fifo') {
        let rem = txShares;
        while (rem > 1e-8 && state.shortLots.length > 0) {
          const head = state.shortLots[0];
          const take = Math.min(rem, head.shares);
          releasedMargin += take * head.unitMargin;
          releasedCollateral += take * head.unitCollateral;
          head.shares -= take;
          rem -= take;
          if (head.shares <= 1e-8) state.shortLots.shift();
        }
      } else {
        const frac = prevShares > 0 ? coverShares / prevShares : 0;
        releasedMargin = state.shortMarginBalance * frac;
        releasedCollateral = state.shortCollateralBalance * frac;
        if (prevShares > 0 && coverShares < prevShares) {
          const remainRatio = (prevShares - coverShares) / prevShares;
          state.shortLots = state.shortLots.map((l) => ({ ...l, shares: l.shares * remainRatio }));
        }
      }
      const nextSharesRaw = Math.max(0, prevShares - txShares);
      const closingAll = nextSharesRaw < 1e-6;
      if (closingAll) {
        releasedMargin = state.shortMarginBalance;
        releasedCollateral = state.shortCollateralBalance;
      }
      // 若融券買進未填保證金與擔保品（批次匯入留空），自動補回退還之保證金與擔保品避免錯算現金流與損益
      const hasExplicitShortMargin = tx.shortMargin !== undefined && tx.shortMargin !== null && tx.shortMargin !== '' && Number(tx.shortMargin) > 0;
      const hasExplicitShortColl = tx.shortCollateral !== undefined && tx.shortCollateral !== null && tx.shortCollateral !== '' && Number(tx.shortCollateral) > 0;
      if (!hasExplicitShortMargin && !hasExplicitShortColl && (releasedMargin > 0 || releasedCollateral > 0) && txPrice * txShares > 0) {
        if (cf < -(txPrice * txShares) * 0.5) {
          effectiveCf = cf + releasedMargin + releasedCollateral;
        }
      }
      state.totalSellProceeds += effectiveCf;
      state.realizedTradePnl += effectiveCf - releasedMargin;
      state.shortMarginBalance = closingAll ? 0 : Math.max(0, state.shortMarginBalance - releasedMargin);
      state.shortCollateralBalance = closingAll ? 0 : Math.max(0, state.shortCollateralBalance - releasedCollateral);
      state.shortShares = closingAll ? 0 : nextSharesRaw;
      if (closingAll) state.shortLots = [];
      if (txPrice > 0) state.lastPrice = txPrice;
    } else if (tx.type === '配股') {
      if (txShares > 0) {
        const totalLong = state.spotShares + state.marginShares;
        if (state.spotShares > 0 && state.marginShares > 0 && totalLong > 0) {
          const toMargin = Math.floor(txShares * (state.marginShares / totalLong));
          const toSpot = txShares - toMargin;
          if (costMethod === 'fifo' && toSpot > 0) {
            const fSpot = (state.spotShares + toSpot) / state.spotShares;
            state.spotLots = state.spotLots.map((l) => ({ shares: l.shares * fSpot, unitCost: l.unitCost / fSpot }));
          }
          if (toMargin > 0) {
            const fMargin = (state.marginShares + toMargin) / state.marginShares;
            if (costMethod === 'fifo') {
              state.marginCostLots = state.marginCostLots.map((l) => ({ shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
            }
            state.marginLots = state.marginLots.map((l) => ({ ...l, shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
          }
          state.spotShares += toSpot;
          state.marginShares += toMargin;
        } else if (state.marginShares > 0 && state.spotShares <= 0) {
          const fMargin = (state.marginShares + txShares) / state.marginShares;
          if (costMethod === 'fifo') {
            state.marginCostLots = state.marginCostLots.map((l) => ({ shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
          }
          state.marginLots = state.marginLots.map((l) => ({ ...l, shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
          state.marginShares += txShares;
        } else {
          if (costMethod === 'fifo') {
            if (state.spotShares > 0) {
              const factor = (state.spotShares + txShares) / state.spotShares;
              state.spotLots = state.spotLots.map((l) => ({ shares: l.shares * factor, unitCost: l.unitCost / factor }));
            } else {
              state.spotLots.push({ shares: txShares, unitCost: 0 });
            }
          }
          state.spotShares += txShares;
        }
      }
    } else if (tx.type === '配息') {
      state.totalDividends += cf;
      state.totalSellProceeds += cf;
    }

    return {
      cashflowDelta: effectiveCf,
      realizedDelta: (state.realizedTradePnl - prevRealized) + (state.totalDividends - prevDiv),
    };
  }

  function finalize() {
    if (costMethod === 'fifo') {
      state.spotCostBasis = state.spotLots.reduce((s, l) => s + l.shares * l.unitCost, 0);
      state.marginFullCost = state.marginCostLots.reduce((s, l) => s + l.shares * l.unitFullCost, 0);
    }
    state.spotShares = Math.abs(state.spotShares) < 1e-6 ? 0 : Math.round(state.spotShares * 1e6) / 1e6;
    state.marginShares = Math.abs(state.marginShares) < 1e-6 ? 0 : Math.round(state.marginShares * 1e6) / 1e6;
    state.shortShares = Math.abs(state.shortShares) < 1e-6 ? 0 : Math.round(state.shortShares * 1e6) / 1e6;
    if (state.spotShares === 0) state.spotCostBasis = 0;
    if (state.marginShares === 0) {
      state.marginFullCost = 0;
      state.marginLoanBalance = 0;
      state.marginCostLots = [];
      state.marginLots = [];
    }
    if (state.shortShares === 0) {
      state.shortMarginBalance = 0;
      state.shortCollateralBalance = 0;
      state.shortLots = [];
    }
    return state;
  }

  function calcAccruedMarginInterest(todayISO) {
    const todayDays = parseISODays(todayISO);
    if (todayDays === null || state.marginLots.length === 0) return 0;
    let total = 0;
    for (const lot of state.marginLots) {
      if (lot.loan <= 0 || !lot.date) continue;
      const lotDays = parseISODays(lot.date);
      if (lotDays === null) continue;
      const heldDays = Math.max(0, todayDays - lotDays);
      const rate = Number(lot.rate) > 0 ? Number(lot.rate) : DEFAULT_MARGIN_RATE_PCT;
      total += lot.loan * (rate / 100) * (heldDays / 365);
    }
    return Math.round(total);
  }

  function estimateEquityAtPrice(price, stockOrIsEtf, todayISO = null, feeOpts = null) {
    const px = Number(price) || 0;
    const optDisc = feeOpts && Number(feeOpts.discount) > 0 ? Number(feeOpts.discount) : null;
    const optMinF =
      feeOpts && feeOpts.minFee !== undefined && feeOpts.minFee !== null && feeOpts.minFee !== '' && Number(feeOpts.minFee) >= 0
        ? Number(feeOpts.minFee)
        : null;
    const effDisc = optDisc ?? (state.lastFeeDiscount > 0 ? state.lastFeeDiscount : 0.18);
    const effMinFee = optMinF ?? (state.lastMinFee !== null && state.lastMinFee >= 0 ? state.lastMinFee : 20);
    const taxRate =
      stockOrIsEtf && typeof stockOrIsEtf === 'object'
        ? resolveTwSecuritiesTaxRate({
            code: stockOrIsEtf.code,
            name: stockOrIsEtf.name,
            category: stockOrIsEtf.category,
            tradeDate: todayISO || todayLocalISO(),
            isDayTrade: false,
            creditSell: false,
          }).rate
        : (stockOrIsEtf ? 0.001 : 0.003);

    let spotGross = 0;
    let spotLiq = 0;
    let spotEstFeeBefore = 0;
    let spotEstFee = 0;
    let spotEstTax = 0;
    if (state.spotShares > 0 && px > 0) {
      spotGross = px * state.spotShares;
      const sf = calcTwFee(spotGross, effDisc, effMinFee);
      spotEstFeeBefore = sf.feeBefore;
      spotEstFee = sf.fee;
      spotEstTax = calcTwTax(spotGross, taxRate);
      spotLiq = spotGross - spotEstFee - spotEstTax;
    }

    let marginGross = 0;
    let marginLiq = 0;
    let marginEstFeeBefore = 0;
    let marginEstFee = 0;
    let marginEstTax = 0;
    let marginAccruedInterest = 0;
    let marginNetEquity = 0;
    if (state.marginShares > 0 && px > 0) {
      marginGross = px * state.marginShares;
      const mf = calcTwFee(marginGross, effDisc, effMinFee);
      marginEstFeeBefore = mf.feeBefore;
      marginEstFee = mf.fee;
      marginEstTax = calcTwTax(marginGross, taxRate);
      marginLiq = marginGross - marginEstFee - marginEstTax;
      marginAccruedInterest = todayISO ? calcAccruedMarginInterest(todayISO) : 0;
      marginNetEquity = marginLiq - state.marginLoanBalance - marginAccruedInterest;
    }

    let shortGross = 0;
    let shortEstBuyFee = 0;
    let shortCoverCost = 0;
    let shortNetEquity = 0;
    if (state.shortShares > 0 && px > 0) {
      shortGross = px * state.shortShares;
      shortEstBuyFee = calcTwFee(shortGross, effDisc, effMinFee).fee;
      shortCoverCost = shortGross + shortEstBuyFee;
      shortNetEquity = (state.shortMarginBalance + state.shortCollateralBalance) - shortCoverCost;
    }

    const maintNumerator = (state.marginShares * px) + state.shortCollateralBalance + state.shortMarginBalance;
    const maintDenominator = state.marginLoanBalance + (state.shortShares * px);
    const maintenanceRatio = px > 0 && maintDenominator > 0 ? maintNumerator / maintDenominator : null;

    return {
      estFeeDiscount: effDisc,
      estMinFee: effMinFee,
      estFeeBefore: spotEstFeeBefore + marginEstFeeBefore,
      estFee: spotEstFee + marginEstFee + shortEstBuyFee,
      estTax: spotEstTax + marginEstTax,
      spotNetEquity: spotLiq,
      marginNetEquity,
      marginAccruedInterest,
      shortGross,
      shortNetEquity,
      shortCoverCost,
      marketValue: spotLiq + marginNetEquity + shortNetEquity,
      spotUnrealizedPnl: state.spotShares > 0 ? spotLiq - state.spotCostBasis : 0,
      marginUnrealizedPnl: state.marginShares > 0 ? marginLiq - state.marginFullCost - marginAccruedInterest : 0,
      shortUnrealizedPnl: state.shortShares > 0 ? state.shortCollateralBalance - shortCoverCost : 0,
      maintNumerator,
      maintDenominator,
      maintenanceRatio,
    };
  }

  return {
    state,
    applyTx,
    finalize,
    calcAccruedMarginInterest,
    estimateEquityAtPrice,
  };
}

// ---------- 多筆借款帳本正規化與狀態計算 ----------
export function normalizeLoans(loanConfig) {
  const cfg = loanConfig || {};
  if (Array.isArray(cfg.loans) && cfg.loans.length > 0) {
    return cfg.loans.map((l, idx) => ({
      id: String(l.id || `loan-${idx + 1}`),
      date: String(l.date || '').trim(),
      name: String(l.name || `借款 #${idx + 1}`).trim(),
      principal: Number(l.principal) || 0,
      netCashIn: l.netCashIn !== undefined && l.netCashIn !== null && l.netCashIn !== '' ? Number(l.netCashIn) || 0 : Number(l.principal) || 0,
      settledLoanId: l.settledLoanId ? String(l.settledLoanId).trim() : null,
      note: String(l.note || '').trim(),
    }));
  }
  const legacyDisb = Number(cfg.bankDisbursement) || 0;
  if (legacyDisb > 0) {
    return [
      {
        id: 'loan-legacy',
        date: '',
        name: '初始銀行借款',
        principal: legacyDisb,
        netCashIn: legacyDisb,
        settledLoanId: null,
        note: '',
      },
    ];
  }
  return [];
}

export function calcLoanStateAtDate(data, upToDateISO = null) {
  const allLoans = normalizeLoans(data && data.loanConfig);
  const activeLoans = allLoans.filter((l) => !upToDateISO || !l.date || l.date <= upToDateISO);
  const payments = [...((data && data.monthlyPayments) || [])]
    .filter((p) => p && (!upToDateISO || !p.date || p.date <= upToDateISO))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id || '').localeCompare(String(b.id || ''))));

  const disbursedCash = activeLoans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
  const totalBankPayments = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);

  // 建立被轉貸結清之舊貸對應表（記錄結清日）
  const settledMap = new Map();
  for (const l of activeLoans) {
    if (l.settledLoanId) {
      const prevDate = settledMap.get(l.settledLoanId) || '';
      if (!prevDate || (l.date && l.date >= prevDate)) {
        settledMap.set(l.settledLoanId, l.date || '9999-12-31');
      }
    }
  }

  // 若無借款紀錄但仍有填寫總餘額之舊繳款紀錄
  if (activeLoans.length === 0) {
    let fallbackBal = 0;
    for (let i = payments.length - 1; i >= 0; i--) {
      if (payments[i].balance !== null && payments[i].balance !== undefined && payments[i].balance !== '') {
        fallbackBal = Number(payments[i].balance) || 0;
        break;
      }
    }
    return {
      loans: [],
      disbursedCash: 0,
      totalLoanBalance: fallbackBal,
      totalBankPayments,
    };
  }

  const firstLoanId = activeLoans[0].id;
  const legacyTargetLoan = activeLoans.find((l) => l.id === 'loan-legacy') || activeLoans[0];

  const perLoanStates = activeLoans.map((loan) => {
    const isSettled = settledMap.has(loan.id);
    const settledDate = isSettled ? settledMap.get(loan.id) : null;
    let balance = isSettled ? 0 : (Number(loan.principal) || 0);
    let lastBalanceDate = loan.date || '';

    for (let i = payments.length - 1; i >= 0; i--) {
      const mp = payments[i];
      if (mp.balance === null || mp.balance === undefined || mp.balance === '') continue;
      const belongs =
        mp.loanId === loan.id ||
        (!mp.loanId && (activeLoans.length === 1 || loan.id === legacyTargetLoan.id || loan.id === firstLoanId));
      if (!belongs) continue;
      if (isSettled && settledDate && mp.date <= settledDate) {
        balance = 0;
        break;
      }
      balance = Number(mp.balance) || 0;
      lastBalanceDate = mp.date || '';
      break;
    }

    return {
      ...loan,
      isSettled,
      settledDate,
      currentBalance: Math.max(0, balance),
      lastBalanceDate,
    };
  });

  // 檢查全戶覆寫標記 loanId === '__ALL__'
  let totalLoanBalance = perLoanStates.reduce((s, l) => s + l.currentBalance, 0);
  for (let i = payments.length - 1; i >= 0; i--) {
    const mp = payments[i];
    if (mp.loanId === '__ALL__' && mp.balance !== null && mp.balance !== undefined && mp.balance !== '') {
      const latestPerLoanDate = perLoanStates.reduce((mx, l) => (l.lastBalanceDate > mx ? l.lastBalanceDate : mx), '');
      if (!latestPerLoanDate || mp.date >= latestPerLoanDate) {
        totalLoanBalance = Number(mp.balance) || 0;
      }
      break;
    }
  }

  return {
    loans: perLoanStates,
    disbursedCash,
    totalLoanBalance,
    totalBankPayments,
  };
}

export function calcXIRR(cashflows) {
  if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
  const grouped = new Map();
  for (const cf of cashflows) {
    if (!cf || !cf.date) continue;
    const amt = Number(cf.amount);
    if (!Number.isFinite(amt) || Math.abs(amt) < 1e-9) continue;
    grouped.set(cf.date, (grouped.get(cf.date) || 0) + amt);
  }
  const entries = Array.from(grouped.entries())
    .map(([date, amount]) => ({ day: parseISODays(date), date, amount }))
    .filter((e) => e.day !== null && Math.abs(e.amount) >= 1e-9)
    .sort((a, b) => a.day - b.day);

  if (entries.length < 2) return null;
  let hasPos = false;
  let hasNeg = false;
  for (const e of entries) {
    if (e.amount > 0) hasPos = true;
    if (e.amount < 0) hasNeg = true;
  }
  if (!hasPos || !hasNeg) return null;
  const t0 = entries[0].day;
  const maxDays = entries[entries.length - 1].day - t0;
  if (maxDays <= 0) return null;

  const years = entries.map((e) => (e.day - t0) / 365.0);
  const amounts = entries.map((e) => e.amount);

  function npv(r) {
    if (r <= -0.999999) return NaN;
    const base = 1 + r;
    let sum = 0;
    for (let i = 0; i < amounts.length; i++) {
      sum += amounts[i] / Math.pow(base, years[i]);
    }
    return sum;
  }

  function dnpv(r) {
    if (r <= -0.999999) return NaN;
    const base = 1 + r;
    let sum = 0;
    for (let i = 0; i < amounts.length; i++) {
      if (years[i] === 0) continue;
      sum -= (years[i] * amounts[i]) / Math.pow(base, years[i] + 1);
    }
    return sum;
  }

  const guesses = [0.1, 0.0, 0.25, -0.2, 0.6, -0.5, 1.5, -0.85];
  for (const g of guesses) {
    let r = g;
    for (let iter = 0; iter < 100; iter++) {
      const f = npv(r);
      if (!Number.isFinite(f)) break;
      if (Math.abs(f) < 1e-5) {
        if (r > -0.9999 && r < 50) return r;
        break;
      }
      const df = dnpv(r);
      if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
      let next = r - f / df;
      if (!Number.isFinite(next)) break;
      if (next <= -0.9999) next = (r - 0.9999) / 2;
      if (next > 100) next = 100;
      if (Math.abs(next - r) < 1e-7 && Math.abs(npv(next)) < 1e-3) {
        if (next > -0.9999 && next < 50) return next;
        break;
      }
      r = next;
    }
  }

  // 二分法備援
  const grid = [-0.99, -0.9, -0.7, -0.5, -0.3, -0.1, 0, 0.1, 0.3, 0.6, 1, 2, 5, 15, 40];
  for (let i = 0; i < grid.length - 1; i++) {
    let lo = grid[i];
    let hi = grid[i + 1];
    let flo = npv(lo);
    let fhi = npv(hi);
    if (!Number.isFinite(flo) || !Number.isFinite(fhi)) continue;
    if (flo * fhi <= 0) {
      for (let k = 0; k < 80; k++) {
        const mid = (lo + hi) / 2;
        const fmid = npv(mid);
        if (!Number.isFinite(fmid)) break;
        if (Math.abs(fmid) < 1e-5 || Math.abs(hi - lo) < 1e-7) return mid;
        if (flo * fmid <= 0) {
          hi = mid;
          fhi = fmid;
        } else {
          lo = mid;
          flo = fmid;
        }
      }
    }
  }
  return null;
}

export function calcStockMetrics(stock, stockTxs, stockDayTrades, costMethod, todayISO, notesByCode = null) {
  const sortedTxs = sortTransactionsChronological(stockTxs);
  const machine = createPositionMachine(costMethod);
  const cashflows = [];

  for (const tx of sortedTxs) {
    const res = machine.applyTx(tx);
    const effCf = res.cashflowDelta;
    if (tx.type !== '配股' && Math.abs(effCf) > 1e-9) {
      cashflows.push({ date: tx.date, amount: effCf });
    }
  }

  const st = machine.finalize();
  let linkedDayTradePnl = 0;
  let unlinkedDayTradePnl = 0;
  for (const dt of stockDayTrades || []) {
    const pnl = Number(dt.netPnl) || 0;
    if (dt.linkedToLedger) linkedDayTradePnl += pnl;
    else {
      unlinkedDayTradePnl += pnl;
      cashflows.push({ date: dt.date, amount: pnl });
    }
  }

  const currentPrice = Number(stock.currentPrice) || 0;
  const eq = machine.estimateEquityAtPrice(currentPrice, stock, todayISO);
  const longShares = st.spotShares + st.marginShares;
  const hasPosition = longShares > 0 || st.shortShares > 0;

  if (hasPosition && currentPrice > 0) {
    cashflows.push({ date: todayISO, amount: eq.marketValue });
  }

  const totalLongCostBasis = st.spotCostBasis + st.marginFullCost;
  const costBasis = longShares > 0 ? totalLongCostBasis : (st.shortShares > 0 ? st.shortMarginBalance : 0);
  const avgCost = longShares > 0
    ? totalLongCostBasis / longShares
    : (st.shortShares > 0 ? st.shortCollateralBalance / st.shortShares : 0);
  const shortAvgPrice = st.shortShares > 0 ? st.shortCollateralBalance / st.shortShares : 0;

  const unrealizedPnl = eq.spotUnrealizedPnl + eq.marginUnrealizedPnl + eq.shortUnrealizedPnl;
  const equityCostBase = st.spotCostBasis + Math.max(0, st.marginFullCost - st.marginLoanBalance) + st.shortMarginBalance;
  const roiBase = longShares > 0 && st.marginShares === 0 && st.shortShares === 0 ? st.spotCostBasis : equityCostBase;
  const unrealizedRoi = hasPosition && roiBase > 0 ? unrealizedPnl / roiBase : 0;
  const realizedPnl = st.realizedTradePnl + st.totalDividends + unlinkedDayTradePnl;
  const waveRealizedPnl = st.realizedTradePnl - linkedDayTradePnl;
  const dayTradePnl = linkedDayTradePnl + unlinkedDayTradePnl;
  const totalPnl = realizedPnl + unrealizedPnl;
  const totalRoi = st.totalBuyCost > 0 ? totalPnl / st.totalBuyCost : 0;
  const xirr = calcXIRR(cashflows);

  const { analysis: ana } = resolveStockAnalysis(stock, notesByCode);
  const targetPriceMeta = resolveTargetPriceMeta(stock, notesByCode);
  const targetPrice = targetPriceMeta.targetPrice;
  const stopLossPrice = Number(ana.stopLossPrice) > 0 ? Number(ana.stopLossPrice) : null;
  const targetUpsidePct = targetPrice && currentPrice > 0 ? (targetPrice - currentPrice) / currentPrice : null;
  const stopLossBufferPct = stopLossPrice && currentPrice > 0 ? (currentPrice - stopLossPrice) / currentPrice : null;
  const costMarginPct = avgCost > 0 && currentPrice > 0 ? (currentPrice - avgCost) / avgCost : null;
  let targetProgressPct = null;
  if (targetPrice && currentPrice > 0) {
    const base = stopLossPrice && stopLossPrice < targetPrice ? stopLossPrice : (avgCost > 0 && avgCost < targetPrice ? avgCost : 0);
    targetProgressPct = targetPrice > base
      ? Math.max(0, Math.min(120, ((currentPrice - base) / (targetPrice - base)) * 100))
      : (currentPrice >= targetPrice ? 100 : 0);
  }

  return {
    code: stock.code,
    name: stock.name,
    category: stock.category,
    market: stock.market,
    currentPrice,
    shares: longShares,
    spotShares: st.spotShares,
    marginShares: st.marginShares,
    shortShares: st.shortShares,
    hasPosition,
    marginLoanBalance: st.marginLoanBalance,
    marginAccruedInterest: eq.marginAccruedInterest,
    marginInterestPolicy: MARGIN_INTEREST_LOT_POLICY,
    marginLots: st.marginLots.map((l) => ({ ...l })),
    shortMarginBalance: st.shortMarginBalance,
    shortCollateralBalance: st.shortCollateralBalance,
    shortMarketValue: eq.shortGross,
    shortAvgPrice,
    shortLots: st.shortLots.map((l) => ({ ...l })),
    maintNumerator: eq.maintNumerator,
    maintDenominator: eq.maintDenominator,
    maintenanceRatio: eq.maintenanceRatio,
    costBasis,
    avgCost,
    estFeeDiscount: eq.estFeeDiscount,
    estMinFee: eq.estMinFee,
    estFeeBefore: eq.estFeeBefore,
    estFee: eq.estFee,
    estTax: eq.estTax,
    marketValue: eq.marketValue,
    unrealizedPnl,
    unrealizedRoi,
    realizedTradePnl: st.realizedTradePnl,
    waveRealizedPnl,
    dayTradePnl,
    linkedDayTradePnl,
    unlinkedDayTradePnl,
    totalDividends: st.totalDividends,
    realizedPnl,
    totalPnl,
    totalBuyCost: st.totalBuyCost,
    totalSellProceeds: st.totalSellProceeds + unlinkedDayTradePnl,
    totalRoi,
    xirr,
    targetPrice,
    targetPriceMeta,
    stopLossPrice,
    targetUpsidePct,
    stopLossBufferPct,
    costMarginPct,
    targetProgressPct,
    cashflows,
    txCount: sortedTxs.length,
  };
}

export function getCumulativeCapitalIn(capitalFlows, upToDateISO) {
  let sum = 0;
  for (const cf of capitalFlows || []) {
    if (upToDateISO && cf.date && cf.date > upToDateISO) continue;
    const amt = Number(cf.amount) || 0;
    sum += cf.type === '出金' ? -Math.abs(amt) : Math.abs(amt);
  }
  return sum;
}

export function calcPortfolioSummary(data, costMethod = 'avg', todayISO = todayLocalISO(), notesByCode = null) {
  const stocksList = data.stocks || [];
  const knownCodes = new Set(stocksList.map((s) => s.code));
  const codeByName = new Map(stocksList.filter((s) => s && s.name).map((s) => [s.name, s.code]));

  const txByCode = new Map();
  for (const tx of data.transactions || []) {
    if (!txByCode.has(tx.code)) txByCode.set(tx.code, []);
    txByCode.get(tx.code).push(tx);
  }
  const dtByCode = new Map();
  const orphanDayTrades = [];
  for (const dt of data.dayTrades || []) {
    if (!dt) continue;
    let resolvedCode = null;
    if (dt.code && knownCodes.has(dt.code)) resolvedCode = dt.code;
    else if (!dt.code && dt.name && codeByName.has(dt.name)) resolvedCode = codeByName.get(dt.name);
    if (resolvedCode) {
      if (!dtByCode.has(resolvedCode)) dtByCode.set(resolvedCode, []);
      dtByCode.get(resolvedCode).push(dt);
    } else {
      orphanDayTrades.push(dt);
    }
  }

  const stockMetrics = stocksList.map((st) =>
    calcStockMetrics(st, txByCode.get(st.code) || [], dtByCode.get(st.code) || [], costMethod, todayISO, notesByCode)
  );

  let totalBuyCost = 0;
  let totalSellAndDiv = 0;
  let totalStockValue = 0;
  let totalUnrealizedPnl = 0;
  let totalRealizedPnl = 0;
  let totalDividends = 0;
  let totalWaveRealizedPnl = 0;
  let totalLinkedDayTradePnl = 0;
  let totalUnlinkedDayTradePnl = 0;
  let totalMarginLoan = 0;
  let totalMarginAccruedInterest = 0;
  let totalShortMarketValue = 0;
  let totalShortMargin = 0;
  let totalShortCollateral = 0;
  let maintNum = 0;
  let maintDen = 0;
  const allStockCashflows = [];

  for (const m of stockMetrics) {
    totalBuyCost += m.totalBuyCost;
    totalSellAndDiv += m.totalSellProceeds;
    totalStockValue += m.marketValue;
    totalUnrealizedPnl += m.unrealizedPnl;
    totalRealizedPnl += m.realizedPnl;
    totalDividends += m.totalDividends;
    totalWaveRealizedPnl += m.waveRealizedPnl;
    totalLinkedDayTradePnl += m.linkedDayTradePnl;
    totalUnlinkedDayTradePnl += m.unlinkedDayTradePnl;
    totalMarginLoan += m.marginLoanBalance || 0;
    totalMarginAccruedInterest += m.marginAccruedInterest || 0;
    totalShortMarketValue += m.shortMarketValue || 0;
    totalShortMargin += m.shortMarginBalance || 0;
    totalShortCollateral += m.shortCollateralBalance || 0;
    maintNum += m.maintNumerator || 0;
    maintDen += m.maintDenominator || 0;
    for (const cf of m.cashflows) {
      allStockCashflows.push(cf);
    }
  }

  // 未列於 data.stocks 的當沖標的（例如僅在當沖戰績登錄之獨立當沖）仍須納入總體帳務與現金流
  for (const dt of orphanDayTrades) {
    const pnl = Number(dt.netPnl) || 0;
    if (dt.linkedToLedger) {
      totalLinkedDayTradePnl += pnl;
    } else {
      totalUnlinkedDayTradePnl += pnl;
      totalRealizedPnl += pnl;
      totalSellAndDiv += pnl;
      if (dt.date && Math.abs(pnl) > 1e-9) {
        allStockCashflows.push({ date: dt.date, amount: pnl });
      }
    }
  }

  const totalDayTradePnl = (data.dayTrades || []).reduce((s, d) => s + (Number(d.netPnl) || 0), 0);
  const loanState = calcLoanStateAtDate(data, todayISO);
  const bankDisbursement = loanState.disbursedCash;
  const totalBankPayments = loanState.totalBankPayments;
  const latestLoanBalance = loanState.totalLoanBalance;

  const cashBalance = bankDisbursement - totalBankPayments - totalBuyCost + totalSellAndDiv;
  const totalNetCapitalIn = getCumulativeCapitalIn(data.capitalFlows || []);
  const adjCashBalance = cashBalance + totalNetCapitalIn;
  const totalNav = adjCashBalance + totalStockValue;
  const netProfitAfterLoan = totalNav - latestLoanBalance - totalNetCapitalIn;
  const capitalDenominator = totalBankPayments + latestLoanBalance + Math.max(0, totalNetCapitalIn);
  const overallRoi = capitalDenominator > 0 ? netProfitAfterLoan / capitalDenominator : 0;
  const overallMaintenanceRatio = maintDen > 0 ? maintNum / maintDen : null;

  const stockXirr = calcXIRR(allStockCashflows);

  const payments = [...(data.monthlyPayments || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  const equityCashflows = payments
    .filter((p) => Number(p.amount) > 0)
    .map((p) => ({ date: p.date, amount: -Number(p.amount) }));
  for (const cf of data.capitalFlows || []) {
    const amt = Number(cf.amount) || 0;
    if (amt > 0 && cf.date) {
      equityCashflows.push({ date: cf.date, amount: cf.type === '出金' ? amt : -amt });
    }
  }
  equityCashflows.push({ date: todayISO, amount: totalNav - latestLoanBalance });
  const equityXirr = calcXIRR(equityCashflows);

  return {
    todayISO,
    costMethod,
    stockMetrics,
    totalBuyCost,
    totalSellAndDiv,
    totalStockValue,
    totalUnrealizedPnl,
    totalRealizedPnl,
    totalDividends,
    totalWaveRealizedPnl,
    totalDayTradePnl,
    totalLinkedDayTradePnl,
    totalUnlinkedDayTradePnl,
    totalCombinedPnl: totalRealizedPnl + totalUnrealizedPnl,
    totalMarginLoan,
    totalMarginAccruedInterest,
    marginInterestPolicy: MARGIN_INTEREST_LOT_POLICY,
    totalShortMarketValue,
    totalShortMargin,
    totalShortCollateral,
    overallMaintenanceRatio,
    bankDisbursement,
    totalBankPayments,
    latestLoanBalance,
    loanStates: loanState.loans,
    totalNetCapitalIn,
    cashBalance: adjCashBalance,
    totalNav,
    netProfitAfterLoan,
    overallRoi,
    stockXirr,
    equityXirr,
    holdingCount: stockMetrics.filter((m) => m.hasPosition).length,
  };
}

export function synthesizeHistoricalNavSnapshots(data, cutoffDate) {
  const eventDates = new Set();
  for (const tx of data.transactions || []) {
    if (tx && tx.date && tx.date < cutoffDate) eventDates.add(tx.date);
  }
  for (const dt of data.dayTrades || []) {
    if (dt && dt.date && !dt.linkedToLedger && dt.date < cutoffDate) eventDates.add(dt.date);
  }
  for (const mp of data.monthlyPayments || []) {
    if (mp && mp.date && mp.date < cutoffDate) eventDates.add(mp.date);
  }
  for (const cf of data.capitalFlows || []) {
    if (cf && cf.date && cf.date < cutoffDate) eventDates.add(cf.date);
  }
  for (const l of normalizeLoans(data.loanConfig)) {
    if (l.date && l.date < cutoffDate) eventDates.add(l.date);
  }
  const dates = Array.from(eventDates).sort();
  if (!dates.length) return [];

  const stockMeta = new Map(
    (data.stocks || []).map((st) => [
      st.code,
      {
        isEtf: st.category === 'ETF' || String(st.code || '').startsWith('00'),
        fallbackPrice: Number(st.currentPrice) || 0,
      },
    ])
  );
  const txByDate = new Map();
  for (const tx of data.transactions || []) {
    if (!tx || !tx.date || tx.date >= cutoffDate) continue;
    if (!txByDate.has(tx.date)) txByDate.set(tx.date, []);
    txByDate.get(tx.date).push(tx);
  }
  const dtByDate = new Map();
  for (const dt of data.dayTrades || []) {
    if (!dt || !dt.date || dt.linkedToLedger || dt.date >= cutoffDate) continue;
    if (!dtByDate.has(dt.date)) dtByDate.set(dt.date, []);
    dtByDate.get(dt.date).push(dt);
  }
  const cfByDate = new Map();
  for (const cf of data.capitalFlows || []) {
    if (!cf || !cf.date || cf.date >= cutoffDate) continue;
    if (!cfByDate.has(cf.date)) cfByDate.set(cf.date, []);
    cfByDate.get(cf.date).push(cf);
  }

  const machines = new Map();
  const getM = (code) => {
    if (!machines.has(code)) machines.set(code, createPositionMachine('avg'));
    return machines.get(code);
  };

  let unlinkedDayTradePnl = 0;
  let cumCapitalIn = 0;
  let prevNav = null;
  const out = [];

  for (const d of dates) {
    const dayTxs = sortTransactionsChronological(txByDate.get(d) || []);
    for (const tx of dayTxs) {
      getM(tx.code).applyTx(tx);
    }

    for (const dt of dtByDate.get(d) || []) {
      unlinkedDayTradePnl += Number(dt.netPnl) || 0;
    }

    for (const cf of cfByDate.get(d) || []) {
      const amt = Number(cf.amount) || 0;
      cumCapitalIn += cf.type === '出金' ? -Math.abs(amt) : Math.abs(amt);
    }

    let totalBuyCost = 0;
    let totalSellAndDiv = 0;
    let totalStockValue = 0;
    for (const [code, m] of machines.entries()) {
      const st = m.state;
      totalBuyCost += st.totalBuyCost;
      totalSellAndDiv += st.totalSellProceeds;
      const hasPos = st.spotShares > 1e-6 || st.marginShares > 1e-6 || st.shortShares > 1e-6;
      if (!hasPos) continue;
      const meta = stockMeta.get(code) || { isEtf: String(code || '').startsWith('00'), fallbackPrice: 0 };
      const longShares = st.spotShares + st.marginShares;
      const px = st.lastPrice > 0
        ? st.lastPrice
        : (longShares > 0 && (st.spotCostBasis + st.marginFullCost) > 0
            ? (st.spotCostBasis + st.marginFullCost) / longShares
            : meta.fallbackPrice);
      if (px > 0) {
        totalStockValue += m.estimateEquityAtPrice(px, meta.isEtf, d).marketValue;
      }
    }

    const loanState = calcLoanStateAtDate(data, d);
    const cashBalance = loanState.disbursedCash - loanState.totalBankPayments - totalBuyCost + totalSellAndDiv + unlinkedDayTradePnl;
    const totalNav = Math.round((cashBalance + cumCapitalIn + totalStockValue) * 100) / 100;
    const netProfit = Math.round((totalNav - loanState.totalLoanBalance - cumCapitalIn) * 100) / 100;
    const weeklyDelta = prevNav !== null ? Math.round((totalNav - prevNav) * 100) / 100 : 0;
    prevNav = totalNav;

    out.push({
      date: d,
      totalNav,
      loanBalance: Math.round(loanState.totalLoanBalance * 100) / 100,
      netProfit,
      weeklyDelta,
      capitalInAtDate: cumCapitalIn,
      source: 'tx_replay',
    });
  }

  return out;
}

export function getEffectiveNavSnapshots(data) {
  const flows = data.capitalFlows || [];
  const sorted = [...(data.navSnapshots || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  const realSnaps = sorted.map((sn) => {
    if (sn.source === 'excel') {
      const cumCap = getCumulativeCapitalIn(flows, sn.date);
      const effNav = (Number(sn.totalNav) || 0) + cumCap;
      const loan = Number(sn.loanBalance || 0);
      return {
        ...sn,
        totalNav: Math.round(effNav * 100) / 100,
        netProfit: Math.round((effNav - loan - cumCap) * 100) / 100,
        capitalInAtDate: cumCap,
      };
    }
    return { ...sn };
  });

  const hasExcelHistory = realSnaps.some((s) => s.source === 'excel');
  if (!hasExcelHistory) {
    const cutoffDate = realSnaps.length > 0 ? realSnaps[0].date : '9999-12-31';
    const synthetic = synthesizeHistoricalNavSnapshots(data, cutoffDate);
    if (synthetic.length > 0) {
      return [...synthetic, ...realSnaps];
    }
  }
  return realSnaps;
}

export function getWeekMondayISO(isoDate) {
  const d = new Date(isoDate + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return isoDate;
  const dow = d.getUTCDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  d.setUTCDate(d.getUTCDate() + diffToMon);
  return d.toISOString().slice(0, 10);
}

export function getWeekdayZh(isoDate) {
  const d = new Date(isoDate + 'T00:00:00Z');
  if (Number.isNaN(d.getTime())) return '';
  return ['日', '一', '二', '三', '四', '五', '六'][d.getUTCDay()];
}

export function calcNavPeriodDeltas(data, summary, todayISO = todayLocalISO()) {
  const snaps = getEffectiveNavSnapshots(data).filter((s) => s.source !== 'tx_replay');
  const todayNav = Number(summary && summary.totalNav) || 0;
  const flows = data.capitalFlows || [];

  let prevSnap = null;
  for (let i = snaps.length - 1; i >= 0; i--) {
    if (snaps[i].date < todayISO) {
      prevSnap = snaps[i];
      break;
    }
  }

  const todayDow = new Date(todayISO + 'T00:00:00Z').getUTCDay();
  const dayGap = prevSnap
    ? Math.round((Date.parse(todayISO + 'T00:00:00Z') - Date.parse(prevSnap.date + 'T00:00:00Z')) / 86400000)
    : Infinity;
  const isPrevTradingDay =
    dayGap === 1 ||
    (todayDow === 1 && dayGap <= 3) ||
    (todayDow === 6 && dayGap === 1) ||
    (todayDow === 0 && dayGap <= 2);

  const holdings = ((summary && summary.stockMetrics) || []).filter((m) => m.hasPosition || m.shares > 0);
  const stockMap = new Map((data.stocks || []).map((s) => [s.code, s]));
  const hasAllPrevClose =
    holdings.length > 0 &&
    holdings.every((m) => {
      const st = stockMap.get(m.code);
      return st && Number(st.prevClose) > 0 && st.prevCloseDate === todayISO;
    });

  let daily = { available: false };
  if (!isPrevTradingDay && hasAllPrevClose) {
    let estPrevStockVal = 0;
    for (const m of holdings) {
      const st = stockMap.get(m.code);
      const prevPx = Number(st.prevClose);
      const spotSh = m.spotShares !== undefined ? m.spotShares : m.shares;
      const marginSh = m.marginShares || 0;
      const shortSh = m.shortShares || 0;
      const effDisc = m.estFeeDiscount > 0 ? m.estFeeDiscount : 0.18;
      const effMinFee = m.estMinFee !== undefined && m.estMinFee !== null && m.estMinFee >= 0 ? m.estMinFee : 20;
      const taxRate = resolveTwSecuritiesTaxRate({
        code: st.code,
        name: st.name,
        category: st.category,
        tradeDate: todayISO,
        isDayTrade: false,
        creditSell: false,
      }).rate;
      if (spotSh > 0) {
        const g = prevPx * spotSh;
        estPrevStockVal += g - calcTwFee(g, effDisc, effMinFee).fee - calcTwTax(g, taxRate);
      }
      if (marginSh > 0) {
        const g = prevPx * marginSh;
        const liq = g - calcTwFee(g, effDisc, effMinFee).fee - calcTwTax(g, taxRate);
        estPrevStockVal += liq - (m.marginLoanBalance || 0) - (m.marginAccruedInterest || 0);
      }
      if (shortSh > 0) {
        const g = prevPx * shortSh;
        const coverCost = g + calcTwFee(g, effDisc, effMinFee).fee;
        estPrevStockVal += ((m.shortMarginBalance || 0) + (m.shortCollateralBalance || 0)) - coverCost;
      }
    }
    const estPrevNav = (Number(summary && summary.cashBalance) || 0) + estPrevStockVal;
    const diff = todayNav - estPrevNav;
    const pct = estPrevNav > 0 ? diff / estPrevNav : null;
    daily = {
      available: true,
      mode: 'prevCloseEst',
      baseDate: null,
      baseNav: estPrevNav,
      curNav: todayNav,
      diff,
      pct,
      pureDiff: diff,
      capDelta: 0,
      lastSnapDate: prevSnap ? prevSnap.date : null,
      lastSnapDiff: prevSnap ? todayNav - prevSnap.totalNav : null,
    };
  } else if (prevSnap) {
    const baseNav = Number(prevSnap.totalNav) || 0;
    const diff = todayNav - baseNav;
    const capDelta = getCumulativeCapitalIn(flows, todayISO) - getCumulativeCapitalIn(flows, prevSnap.date);
    const pureDiff = diff - capDelta;
    const pct = baseNav > 0 ? pureDiff / baseNav : null;
    const rawPct = baseNav > 0 ? diff / baseNav : null;
    daily = {
      available: true,
      mode: isPrevTradingDay ? 'prevDaySnap' : 'lastSnap',
      baseDate: prevSnap.date,
      baseWeekday: getWeekdayZh(prevSnap.date),
      baseNav,
      curNav: todayNav,
      diff,
      pct,
      rawPct,
      pureDiff,
      capDelta,
    };
  }

  const byWeek = new Map();
  for (const s of snaps) {
    const mon = getWeekMondayISO(s.date);
    const prev = byWeek.get(mon);
    if (!prev || s.date >= prev.date) {
      byWeek.set(mon, { weekMon: mon, date: s.date, totalNav: Number(s.totalNav) || 0, isLive: false });
    }
  }
  const curWeekMon = getWeekMondayISO(todayISO);
  if (todayDow === 5 || todayDow === 6 || todayDow === 0) {
    const existingCur = byWeek.get(curWeekMon);
    byWeek.set(curWeekMon, {
      weekMon: curWeekMon,
      date: existingCur && todayDow !== 5 ? existingCur.date : todayISO,
      totalNav: todayNav,
      isLive: true,
    });
  }

  const weekKeys = Array.from(byWeek.keys())
    .filter((mon) => (todayDow === 5 || todayDow === 6 || todayDow === 0 ? mon <= curWeekMon : mon < curWeekMon))
    .sort();

  let weekly = { available: false };
  if (weekKeys.length >= 2) {
    const latestWeek = byWeek.get(weekKeys[weekKeys.length - 1]);
    const prevWeek = byWeek.get(weekKeys[weekKeys.length - 2]);
    const isCurrentWeekLive = latestWeek.weekMon === curWeekMon;
    const diff = latestWeek.totalNav - prevWeek.totalNav;
    const capEndISO = isCurrentWeekLive ? todayISO : latestWeek.date;
    const capDelta = getCumulativeCapitalIn(flows, capEndISO) - getCumulativeCapitalIn(flows, prevWeek.date);
    const pureDiff = diff - capDelta;
    const pct = prevWeek.totalNav > 0 ? pureDiff / prevWeek.totalNav : null;
    const rawPct = prevWeek.totalNav > 0 ? diff / prevWeek.totalNav : null;
    const isWeekdayBeforeFri = todayDow >= 1 && todayDow <= 4;
    const wtdCapDelta = isWeekdayBeforeFri
      ? getCumulativeCapitalIn(flows, todayISO) - getCumulativeCapitalIn(flows, latestWeek.date)
      : 0;
    const wtdDiff = isWeekdayBeforeFri ? (todayNav - latestWeek.totalNav) - wtdCapDelta : null;
    const wtdPct = isWeekdayBeforeFri && latestWeek.totalNav > 0 ? wtdDiff / latestWeek.totalNav : null;
    weekly = {
      available: true,
      latestDate: latestWeek.date,
      latestWeekday: getWeekdayZh(latestWeek.date),
      latestNav: latestWeek.totalNav,
      prevDate: prevWeek.date,
      prevWeekday: getWeekdayZh(prevWeek.date),
      prevNav: prevWeek.totalNav,
      diff,
      pct,
      rawPct,
      pureDiff,
      capDelta,
      isCurrentWeekLive,
      wtdDiff,
      wtdPct,
    };
  }

  return { daily, weekly };
}

export function calcDrawdownSeries(snapshots, rangeKey = 'ALL', todayISO = todayLocalISO()) {
  const sorted = [...(snapshots || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  if (sorted.length === 0) {
    return { points: [], maxDrawdownPct: 0, maxDrawdownAmt: 0, peakDate: null, troughDate: null };
  }
  const refDay = parseISODays(sorted[sorted.length - 1].date) || parseISODays(todayISO);
  const daysMap = { '3M': 92, '6M': 183, '1Y': 366, '3Y': 1096 };
  const cutoff = daysMap[rangeKey] ? refDay - daysMap[rangeKey] : -Infinity;
  const filtered = sorted.filter((s) => (parseISODays(s.date) ?? 0) >= cutoff);

  let peak = -Infinity;
  let peakDate = null;
  let maxDrawdownPct = 0;
  let maxDrawdownAmt = 0;
  let mddPeakDate = null;
  let mddTroughDate = null;

  const points = filtered.map((s) => {
    const nav = Number(s.totalNav) || 0;
    if (nav > peak) {
      peak = nav;
      peakDate = s.date;
    }
    const ddAmt = nav - peak;
    const ddPct = peak > 0 ? ddAmt / peak : 0;
    if (ddPct < maxDrawdownPct) {
      maxDrawdownPct = ddPct;
      maxDrawdownAmt = ddAmt;
      mddPeakDate = peakDate;
      mddTroughDate = s.date;
    }
    return {
      ...s,
      ddPct,
      ddAmt,
    };
  });

  return { points, maxDrawdownPct, maxDrawdownAmt, peakDate: mddPeakDate, troughDate: mddTroughDate };
}

export function calcAnnualStats(data, summary) {
  const snapshots = getEffectiveNavSnapshots(data);
  const todayISO = (summary && summary.todayISO) || todayLocalISO();
  const curYear = todayISO.slice(0, 4);

  const yearEndSnap = new Map();
  for (const sn of snapshots) {
    const y = String(sn.date || '').slice(0, 4);
    if (y) yearEndSnap.set(y, sn);
  }

  const divByYear = new Map();
  for (const tx of data.transactions || []) {
    if (tx.type === '配息' && tx.date) {
      const y = tx.date.slice(0, 4);
      divByYear.set(y, (divByYear.get(y) || 0) + (Number(tx.netCashflow) || 0));
    }
  }

  const payByYear = new Map();
  for (const mp of data.monthlyPayments || []) {
    if (mp.date) {
      const y = mp.date.slice(0, 4);
      payByYear.set(y, (payByYear.get(y) || 0) + (Number(mp.amount) || 0));
    }
  }

  const yearsSet = new Set(yearEndSnap.keys());
  if (summary) yearsSet.add(curYear);
  const years = Array.from(yearsSet).sort();

  // 期初僅納入首年以前（或無日期之期初借款）撥款，避免後續年份新增借款回溯污染早年損益
  const firstYearNum = years.length > 0 ? Number(years[0]) : NaN;
  const beforeFirstYearISO = Number.isFinite(firstYearNum) ? `${String(firstYearNum - 1).padStart(4, '0')}-12-31` : null;
  let prevDisbursed = calcLoanStateAtDate(data, beforeFirstYearISO).disbursedCash;
  let prevCumCap = beforeFirstYearISO ? getCumulativeCapitalIn(data.capitalFlows || [], beforeFirstYearISO) : 0;

  const rows = [];
  let prevNav = prevDisbursed + prevCumCap;
  let prevProfit = 0;

  for (let i = 0; i < years.length; i++) {
    const y = years[i];
    const snap = yearEndSnap.get(y);
    const isCurrentYear = y === curYear && summary;
    const totalNav = isCurrentYear ? summary.totalNav : (snap ? Number(snap.totalNav) || 0 : prevNav);
    const refDate = isCurrentYear ? todayISO : (snap ? snap.date : `${y}-12-31`);
    const loanAtRef = calcLoanStateAtDate(data, refDate);
    const loanBalance = isCurrentYear
      ? summary.latestLoanBalance
      : (snap && snap.loanBalance !== undefined ? Number(snap.loanBalance) || 0 : loanAtRef.totalLoanBalance);
    const cumDisbUpToYear = isCurrentYear ? (summary.bankDisbursement ?? loanAtRef.disbursedCash) : loanAtRef.disbursedCash;
    const cumCapUpToYear = isCurrentYear
      ? (summary.totalNetCapitalIn ?? getCumulativeCapitalIn(data.capitalFlows || [], refDate))
      : getCumulativeCapitalIn(data.capitalFlows || [], refDate);
    const netProfitAfterLoan = isCurrentYear ? summary.netProfitAfterLoan : totalNav - loanBalance - cumCapUpToYear;

    const yearCapIn = Math.round((cumCapUpToYear - prevCumCap) * 100) / 100;
    const yearLoanIn = Math.round((cumDisbUpToYear - prevDisbursed) * 100) / 100;
    const annualNavDiff = (totalNav - prevNav) - yearCapIn - yearLoanIn;
    const annualProfitDiff = i === 0 ? netProfitAfterLoan : netProfitAfterLoan - prevProfit;
    const baseCapital = prevNav + Math.max(0, yearCapIn) + Math.max(0, yearLoanIn);
    const annualReturnPct = baseCapital > 0 ? annualNavDiff / baseCapital : 0;

    rows.push({
      year: y,
      date: refDate,
      isLive: Boolean(isCurrentYear),
      totalNav: Math.round(totalNav * 100) / 100,
      loanBalance: Math.round(loanBalance * 100) / 100,
      netProfitAfterLoan: Math.round(netProfitAfterLoan * 100) / 100,
      annualCapitalIn: yearCapIn,
      annualLoanIn: yearLoanIn,
      annualNavDiff: Math.round(annualNavDiff * 100) / 100,
      annualProfitDiff: Math.round(annualProfitDiff * 100) / 100,
      annualReturnPct,
      annualDividends: Math.round((divByYear.get(y) || 0) * 100) / 100,
      annualPayments: Math.round((payByYear.get(y) || 0) * 100) / 100,
    });

    prevNav = totalNav;
    prevProfit = netProfitAfterLoan;
    prevDisbursed = cumDisbUpToYear;
    prevCumCap = cumCapUpToYear;
  }
  return rows;
}

export function diagnoseFinancials(stock, metrics) {
  const fin = (stock && stock.financialReports) || {};
  const qList = [...(fin.quarterly || [])].sort((a, b) => (a.period > b.period ? -1 : 1));
  const aList = [...(fin.annual || [])].sort((a, b) => (a.period > b.period ? -1 : 1));
  if (qList.length === 0 && aList.length === 0) {
    return `【${stock.code} ${stock.name} 本機財報體質診斷】\n目前尚無財報／季報資料，請先點擊「🔄 線上同步季報」或手動補錄季報後再執行診斷。`;
  }

  const lines = [];
  lines.push(`【${stock.code} ${stock.name} 本機財報體質診斷（${todayLocalISO()}）】`);
  if (qList.length > 0) {
    const latest = qList[0];
    const prev = qList[1];
    lines.push(`\n1. 最新單季表現（${latest.period}）：`);
    lines.push(`• 單季營收 ${Number(latest.revenue || 0).toLocaleString('zh-TW')} 億元 ｜ EPS ${Number(latest.eps || 0).toFixed(2)} 元`);
    const gmStr = latest.grossMargin !== null && latest.grossMargin !== undefined ? `${Number(latest.grossMargin).toFixed(2)}%` : '--';
    const omStr = latest.operatingMargin !== null && latest.operatingMargin !== undefined ? `${Number(latest.operatingMargin).toFixed(2)}%` : '--';
    const nmStr = latest.netMargin !== null && latest.netMargin !== undefined ? `${Number(latest.netMargin).toFixed(2)}%` : '--';
    lines.push(`• 獲利三率：毛利率 ${gmStr} ／ 營益率 ${omStr} ／ 淨利率 ${nmStr}`);

    if (prev) {
      const revQoq = prev.revenue > 0 ? ((latest.revenue - prev.revenue) / prev.revenue) * 100 : null;
      const epsQoq = prev.eps !== 0 && prev.eps !== null ? ((latest.eps - prev.eps) / Math.abs(prev.eps)) * 100 : null;
      const gmDiff = (latest.grossMargin ?? null) !== null && (prev.grossMargin ?? null) !== null
        ? latest.grossMargin - prev.grossMargin
        : null;
      const omDiff = (latest.operatingMargin ?? null) !== null && (prev.operatingMargin ?? null) !== null
        ? latest.operatingMargin - prev.operatingMargin
        : null;
      lines.push(`\n2. 季對季動能（對比 ${prev.period}）：`);
      const qoqParts = [];
      if (revQoq !== null) qoqParts.push(`營收 QoQ ${revQoq >= 0 ? '+' : ''}${revQoq.toFixed(1)}%`);
      if (epsQoq !== null) qoqParts.push(`EPS QoQ ${epsQoq >= 0 ? '+' : ''}${epsQoq.toFixed(1)}%`);
      if (gmDiff !== null) qoqParts.push(`毛利率 ${gmDiff >= 0 ? '+' : ''}${gmDiff.toFixed(2)} ppt`);
      if (omDiff !== null) qoqParts.push(`營益率 ${omDiff >= 0 ? '+' : ''}${omDiff.toFixed(2)} ppt`);
      lines.push(`• ${qoqParts.join(' ｜ ')}`);

      if (gmDiff !== null && gmDiff <= -3) {
        lines.push(`⚠️ 毛利率異常承壓警示：單季毛利率下滑 ${Math.abs(gmDiff).toFixed(2)} 個百分點，須追蹤產品組合、良率爬坡或原料成本變化。`);
      } else if (gmDiff !== null && omDiff !== null && gmDiff > 0 && omDiff > 0 && (revQoq === null || revQoq > 0)) {
        lines.push(`✅ 三率與營收正向擴張：營收、毛利率與營益率同步走升，具強勢營運槓桿效應。`);
      }
    }

    const epsSlice = qList.slice(0, 4).filter((q) => Number.isFinite(Number(q.eps)));
    if (epsSlice.length > 0 && metrics && metrics.currentPrice > 0) {
      const rawSum = epsSlice.reduce((s, q) => s + Number(q.eps), 0);
      const ttmEps = epsSlice.length === 4 ? rawSum : (rawSum / epsSlice.length) * 4;
      const pe = ttmEps > 0 ? metrics.currentPrice / ttmEps : null;
      lines.push(`\n3. 估值與持股對照：`);
      lines.push(`• 近 ${epsSlice.length} 季推估年化 EPS：${ttmEps.toFixed(2)} 元${epsSlice.length < 4 ? '（依已公佈季數年化）' : '（TTM）'}`);
      if (pe !== null) {
        lines.push(`• 以現價 ${metrics.currentPrice} 元計，推估本益比約 ${pe.toFixed(1)} 倍${pe < 12 ? '（偏低估值區間）' : pe > 30 ? '（高成長高估值區間，須留意回檔波動）' : '（合理成長估值區間）'}`);
      }
      if (metrics.shares > 0 && metrics.avgCost > 0) {
        const costDiff = ((metrics.currentPrice - metrics.avgCost) / metrics.avgCost) * 100;
        lines.push(`• 目前持股 ${metrics.shares.toLocaleString('zh-TW')} 股，平均成本 ${metrics.avgCost.toFixed(2)} 元（現價距均價 ${costDiff >= 0 ? '+' : ''}${costDiff.toFixed(2)}%）`);
      }
    }
  }

  if (aList.length > 0) {
    const a0 = aList[0];
    lines.push(`\n4. 年度參考（${a0.period}）：營收 ${Number(a0.revenue || 0).toLocaleString('zh-TW')} 億 ｜ EPS ${Number(a0.eps || 0).toFixed(2)} 元${a0.note ? `（${a0.note}）` : ''}`);
  }
  return lines.join('\n');
}

export function generateContinuousMonths(startMonth, endMonth) {
  const sm = /^(\d{4})-(\d{2})$/.exec(String(startMonth || '').trim());
  const em = /^(\d{4})-(\d{2})$/.exec(String(endMonth || '').trim());
  if (!sm || !em) return [];
  let y = parseInt(sm[1], 10);
  let m = parseInt(sm[2], 10);
  const ey = parseInt(em[1], 10);
  const emNum = parseInt(em[2], 10);
  if (m < 1 || m > 12 || emNum < 1 || emNum > 12) return [];
  if (y > ey || (y === ey && m > emNum)) return [];
  const out = [];
  while (y < ey || (y === ey && m <= emNum)) {
    out.push(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}`);
    m++;
    if (m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export function calcRealizedTrendSeries(data, options = {}) {
  const {
    period = 'year',
    costMethod = 'avg',
    todayISO = todayLocalISO(),
    maxMonths = 24,
    extendToCurrentMonth = true,
  } = options || {};

  const isYear = period === 'year';
  const keyFn = (d) => (isYear ? String(d).slice(0, 4) : String(d).slice(0, 7));
  const keyRe = isYear ? /^\d{4}$/ : /^\d{4}-\d{2}$/;
  const buckets = new Map();
  const ensure = (k) => {
    if (!buckets.has(k)) buckets.set(k, { div: 0, wave: 0, dt: 0 });
    return buckets.get(k);
  };

  const transactions = (data && Array.isArray(data.transactions)) ? data.transactions : [];
  const dayTrades = (data && Array.isArray(data.dayTrades)) ? data.dayTrades : [];

  const txByCode = new Map();
  for (const tx of transactions) {
    if (!tx || !tx.date || String(tx.date).length < 7) continue;
    const k = keyFn(tx.date);
    if (!keyRe.test(k)) continue;
    if (!txByCode.has(tx.code)) txByCode.set(tx.code, []);
    txByCode.get(tx.code).push(tx);
  }

  for (const [, txs] of txByCode.entries()) {
    const sorted = sortTransactionsChronological(txs);
    const m = createPositionMachine(costMethod);
    for (const tx of sorted) {
      const k = keyFn(tx.date);
      const prevReal = m.state.realizedTradePnl;
      const prevDiv = m.state.totalDividends;
      m.applyTx(tx);
      const dReal = m.state.realizedTradePnl - prevReal;
      const dDiv = m.state.totalDividends - prevDiv;
      if (dReal !== 0) ensure(k).wave += dReal;
      if (dDiv !== 0) ensure(k).div += dDiv;
    }
  }

  for (const dt of dayTrades) {
    if (!dt || !dt.date || String(dt.date).length < 7) continue;
    const k = keyFn(dt.date);
    if (!keyRe.test(k)) continue;
    const pnl = Number(dt.netPnl) || 0;
    const b = ensure(k);
    b.dt += pnl;
    if (dt.linkedToLedger) b.wave -= pnl;
  }

  const rawKeys = Array.from(buckets.keys()).filter((k) => keyRe.test(k)).sort();
  if (rawKeys.length === 0) {
    return { labels: [], div: [], wave: [], dt: [], rows: [] };
  }

  let keys = [];
  if (isYear) {
    const startYear = parseInt(rawKeys[0], 10);
    const endYear = parseInt(rawKeys[rawKeys.length - 1], 10);
    for (let y = startYear; y <= endYear; y++) {
      keys.push(String(y).padStart(4, '0'));
    }
  } else {
    const startMonth = rawKeys[0];
    const latestDataMonth = rawKeys[rawKeys.length - 1];
    const curMonth = (todayISO && /^\d{4}-\d{2}/.test(String(todayISO))) ? String(todayISO).slice(0, 7) : '';
    let endMonth = latestDataMonth;
    if (extendToCurrentMonth && curMonth && curMonth > latestDataMonth) {
      const gapMonths = generateContinuousMonths(latestDataMonth, curMonth).length - 1;
      if (!Number.isFinite(maxMonths) || maxMonths <= 0 || gapMonths < maxMonths) {
        endMonth = curMonth;
      }
    }
    keys = generateContinuousMonths(startMonth, endMonth);
    if (Number.isFinite(maxMonths) && maxMonths > 0 && keys.length > maxMonths) {
      keys = keys.slice(-maxMonths);
    }
  }

  const div = keys.map((k) => Math.round((buckets.get(k)?.div) || 0));
  const wave = keys.map((k) => Math.round((buckets.get(k)?.wave) || 0));
  const dt = keys.map((k) => Math.round((buckets.get(k)?.dt) || 0));
  const rows = keys.map((k, i) => ({ period: k, div: div[i], wave: wave[i], dt: dt[i] }));
  return { labels: keys, div, wave, dt, rows };
}

export function filterDayTradesByRange(dayTrades, { from = '', to = '', query = '' } = {}) {
  let start = String(from || '').trim().slice(0, 10);
  let end = String(to || '').trim().slice(0, 10);
  if (start && end && start > end) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  const q = String(query || '').trim().toLowerCase();

  return (dayTrades || []).filter((d) => {
    if (!d) return false;
    const dt = String(d.date || '').trim().slice(0, 10);
    if (start && (!dt || dt < start)) return false;
    if (end && (!dt || dt > end)) return false;
    if (q) {
      const hay = `${d.code || ''} ${d.name || ''} ${dt}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function calcDayTradePeriodSeries(dayTrades, { period = 'month', fillEmpty = true } = {}) {
  const isYear = period === 'year';
  const buckets = new Map();
  const validDates = [];

  for (const dt of dayTrades || []) {
    if (!dt || !dt.date) continue;
    const dStr = String(dt.date).trim().slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) continue;
    validDates.push(dStr);
    const key = isYear ? dStr.slice(0, 4) : dStr.slice(0, 7);
    if (!buckets.has(key)) buckets.set(key, { netPnl: 0, count: 0, wins: 0 });
    const b = buckets.get(key);
    const pnl = Number(dt.netPnl) || 0;
    b.netPnl += pnl;
    b.count += 1;
    if (pnl > 0) b.wins += 1;
  }

  const rawKeys = Array.from(buckets.keys()).sort();
  if (rawKeys.length === 0) {
    return { labels: [], netPnls: [], cumPnls: [], counts: [], wins: [], winRates: [] };
  }

  let keys;
  if (!fillEmpty) {
    keys = rawKeys;
  } else if (isYear) {
    const startYear = parseInt(rawKeys[0], 10);
    const endYear = parseInt(rawKeys[rawKeys.length - 1], 10);
    keys = [];
    for (let y = startYear; y <= endYear; y++) {
      keys.push(String(y).padStart(4, '0'));
    }
  } else {
    keys = generateContinuousMonths(rawKeys[0], rawKeys[rawKeys.length - 1]);
  }

  const netPnls = [];
  const cumPnls = [];
  const counts = [];
  const wins = [];
  const winRates = [];
  let running = 0;

  for (const k of keys) {
    const b = buckets.get(k) || { netPnl: 0, count: 0, wins: 0 };
    const pnl = Math.round(b.netPnl);
    running += pnl;
    netPnls.push(pnl);
    cumPnls.push(running);
    counts.push(b.count);
    wins.push(b.wins);
    winRates.push(b.count > 0 ? Number(((b.wins / b.count) * 100).toFixed(1)) : null);
  }

  return { labels: keys, netPnls, cumPnls, counts, wins, winRates };
}
