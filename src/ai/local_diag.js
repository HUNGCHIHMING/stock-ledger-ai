import { todayLocalISO } from '../shared/format.js';
import { isEtfSymbol } from '../data/finmind.js';
import { calcAll, calcQuickDiagnosis, calcMultiHorizonMetrics } from '../indicators/index.js';

function getTwTickSize(v, opts = {}) {
  if (!Number.isFinite(v) || v <= 0) return 0.01;
  if (opts && opts.isEtf) {
    return v < 50 ? 0.01 : 0.05;
  }
  if (v < 10) return 0.01;
  if (v < 50) return 0.05;
  if (v < 100) return 0.1;
  if (v < 500) return 0.5;
  if (v < 1000) return 1;
  return 5;
}

export function roundTwPrice(v, opts = {}) {
  if (!Number.isFinite(v) || v <= 0) return null;
  const tick = getTwTickSize(v, opts);
  const rounded = Math.round(v / tick) * tick;
  const fixed = Math.round(rounded * 100) / 100;
  return fixed > 0 ? fixed : tick;
}

function stepTwTick(v, steps = 1, opts = {}) {
  if (!Number.isFinite(v) || v <= 0) return null;
  let cur = roundTwPrice(v, opts);
  const count = Math.abs(Math.trunc(steps));
  const dir = steps >= 0 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const probe = dir > 0 ? cur : Math.max(0.01, cur - 0.0001);
    const tick = getTwTickSize(probe, opts);
    cur = Math.round((cur + dir * tick) * 100) / 100;
    if (cur <= 0) return 0.01;
  }
  return roundTwPrice(cur, opts);
}

export function calcSimpleAtr(candles, period = 14) {
  if (!Array.isArray(candles) || candles.length < 2) return null;
  const start = Math.max(1, candles.length - period);
  let sum = 0;
  let cnt = 0;
  for (let i = start; i < candles.length; i++) {
    const cur = candles[i];
    const prevC = candles[i - 1].close;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prevC), Math.abs(cur.low - prevC));
    if (Number.isFinite(tr) && tr >= 0) {
      sum += tr;
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : null;
}

function calcMaSlopePct(arr, idx, lookback = 5) {
  if (!Array.isArray(arr) || idx < lookback) return null;
  const cur = arr[idx];
  const prev = arr[idx - lookback];
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev <= 0) return null;
  return ((cur - prev) / prev) * 100;
}

function calcStreak(rows, field) {
  if (!Array.isArray(rows) || rows.length === 0) return 0;
  const lastVal = Number(rows[rows.length - 1]?.[field]) || 0;
  if (lastVal === 0) return 0;
  const sign = lastVal > 0 ? 1 : -1;
  let count = 0;
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = Number(rows[i]?.[field]) || 0;
    if ((sign > 0 && v > 0) || (sign < 0 && v < 0)) count++;
    else break;
  }
  return count * sign;
}

function classifyKdPassivation(kdKArr, idx) {
  if (!Array.isArray(kdKArr) || idx < 2) return 'none';
  const k0 = kdKArr[idx];
  const k1 = kdKArr[idx - 1];
  const k2 = kdKArr[idx - 2];
  if (!Number.isFinite(k0) || !Number.isFinite(k1) || !Number.isFinite(k2)) return 'none';
  if (k0 >= 80 && k1 >= 80 && k2 >= 80) return 'high';
  if (k0 <= 20 && k1 <= 20 && k2 <= 20) return 'low';
  return 'none';
}

function getCandleShape(bar) {
  if (!bar) {
    return { bodyPct: 0, upperRatio: 0, lowerRatio: 0, ampPct: 0, isBull: false, isBear: false, isDoji: true };
  }
  const o = Number(bar.open) || 0;
  const h = Number(bar.high) || 0;
  const l = Number(bar.low) || 0;
  const c = Number(bar.close) || 0;
  const range = Math.max(0, h - l);
  const body = c - o;
  const absBody = Math.abs(body);
  const upper = Math.max(0, h - Math.max(o, c));
  const lower = Math.max(0, Math.min(o, c) - l);
  const base = o > 0 ? o : c > 0 ? c : 1;
  return {
    bodyPct: (body / base) * 100,
    upperRatio: range > 0 ? upper / range : 0,
    lowerRatio: range > 0 ? lower / range : 0,
    ampPct: (range / base) * 100,
    isBull: body > 0 && absBody > range * 0.08,
    isBear: body < 0 && absBody > range * 0.08,
    isDoji: absBody <= range * 0.08,
  };
}

const STRATEGY_SELL_RE =
  /(?:警戒|賣出|停損|減碼|無量過高|無量創高|背離|過熱|跌破|破底|破線|破防守|破頸線|假突破|禁接刀|竭盡|了結|高拋|連賣|反手賣|減倉|警報|出貨|長黑|壓力上緣|獲利調節)/;
const STRATEGY_BUY_OVERRIDE_RE =
  /(?:箱型底部|短打試單|止跌反轉|回測有守|突破買點|放量突破)/;

function analyzeNeutralStrategies(strategyResults, baseCandles = []) {
  const recentBuyItems = [];
  const recentSellItems = [];
  const olderBuy = [];
  const olderSell = [];
  const keyLevelValues = [];

  const n = Array.isArray(baseCandles) ? baseCandles.length : 0;
  const recentCutoffTime = n >= 8 ? baseCandles[n - 8].time : n > 0 ? baseCandles[0].time : null;
  const barIndexByTime = new Map();
  for (let i = 0; i < n; i++) {
    if (baseCandles[i]?.time) barIndexByTime.set(String(baseCandles[i].time), i);
  }
  const calcRecencyWeight = (dateStr) => {
    if (!dateStr || n === 0) return 0.9;
    const hitIdx = barIndexByTime.get(String(dateStr));
    if (hitIdx === undefined) return 0.8;
    const barsAgo = n - 1 - hitIdx;
    if (barsAgo <= 2) return 1.0;
    if (barsAgo <= 5) return 0.7;
    return 0.5;
  };

  for (const r of Array.isArray(strategyResults) ? strategyResults : []) {
    if (!r || typeof r !== 'object') continue;
    const label = r.name || r.title || '策略訊號';
    const kind = String(r.signalKind || '').toLowerCase();
    const subs = Array.isArray(r.subConditions) ? r.subConditions : [];

    if (r.keyLevels && typeof r.keyLevels === 'object') {
      for (const val of Object.values(r.keyLevels)) {
        const num = Number(val);
        if (Number.isFinite(num) && num > 0) keyLevelValues.push(num);
      }
    }

    const latestPassedWeight = () => {
      let best = 0;
      for (const s of subs) {
        if (s && s.passed && s.date && (!recentCutoffTime || String(s.date) >= String(recentCutoffTime))) {
          best = Math.max(best, calcRecencyWeight(s.date));
        }
      }
      if (best > 0) return best;
      return r.latestDate ? calcRecencyWeight(r.latestDate) : 1.0;
    };

    if (kind === 'buy') {
      if (r.recentTriggered) recentBuyItems.push({ label, weight: latestPassedWeight() });
      else if (r.triggered) olderBuy.push(label);
      continue;
    }
    if (kind === 'sell') {
      if (r.recentTriggered) recentSellItems.push({ label, weight: latestPassedWeight() });
      else if (r.triggered) olderSell.push(label);
      continue;
    }

    // 中性處理 'mixed'（或未指定 signalKind）策略：依子條件通用技術語意與觸發日遠近拆解多空訊號
    let bestBuyW = 0;
    let bestSellW = 0;
    let hasOlderBuy = false;
    let hasOlderSell = false;

    for (const s of subs) {
      if (!s || !s.passed) continue;
      const text = `${s.title || ''} ${s.detail || ''}`.trim();
      const isBuyOverride = STRATEGY_BUY_OVERRIDE_RE.test(text);
      const isSell = !isBuyOverride && STRATEGY_SELL_RE.test(text);
      const isRecent =
        s.date && recentCutoffTime
          ? String(s.date) >= String(recentCutoffTime)
          : Boolean(r.recentTriggered);
      const w = s.date ? calcRecencyWeight(s.date) : 1.0;
      if (isSell) {
        if (isRecent) bestSellW = Math.max(bestSellW, w);
        else hasOlderSell = true;
      } else {
        if (isRecent) bestBuyW = Math.max(bestBuyW, w);
        else hasOlderBuy = true;
      }
    }

    if (!subs.length && (r.recentTriggered || r.triggered)) {
      const sumTxt = String(r.summary || '');
      const isSell = !STRATEGY_BUY_OVERRIDE_RE.test(sumTxt) && STRATEGY_SELL_RE.test(sumTxt);
      if (r.recentTriggered) {
        if (isSell) bestSellW = 1.0;
        else bestBuyW = 1.0;
      } else {
        if (isSell) hasOlderSell = true;
        else hasOlderBuy = true;
      }
    }

    if (bestBuyW > 0) recentBuyItems.push({ label, weight: bestBuyW });
    else if (hasOlderBuy && r.triggered) olderBuy.push(label);
    if (bestSellW > 0) recentSellItems.push({ label, weight: bestSellW });
    else if (hasOlderSell && r.triggered) olderSell.push(label);
  }

  recentBuyItems.sort((a, b) => b.weight - a.weight);
  recentSellItems.sort((a, b) => b.weight - a.weight);
  const scoreSide = (items) => {
    if (!items.length) return 0;
    const raw = items.reduce((acc, it, i) => acc + it.weight * (i === 0 ? 4.5 : 1.8), 0);
    return Math.max(2, Math.min(7, Math.round(raw)));
  };

  return {
    recentBuy: recentBuyItems.map((x) => x.label),
    recentSell: recentSellItems.map((x) => x.label),
    buyDelta: scoreSide(recentBuyItems),
    sellDelta: -scoreSide(recentSellItems),
    olderBuy,
    olderSell,
    keyLevelValues,
  };
}

export function extractKeyLevels(candles, decimalDigits = 0) {
  if (!Array.isArray(candles) || candles.length === 0) {
    return { support1: null, support2: null, resistance1: null, resistance2: null };
  }
  const ind = calcAll(candles);
  const i = candles.length - 1;
  const close = Number(candles[i].close) || 0;
  const atr = calcSimpleAtr(candles, 14) || close * 0.02;
  const slice10 = candles.slice(-10);
  const slice20 = candles.slice(-20);
  const slice60 = candles.slice(-60);
  const low10 = Math.min(...slice10.map((b) => b.low));
  const low20 = Math.min(...slice20.map((b) => b.low));
  const low60 = Math.min(...slice60.map((b) => b.low));
  const high10 = Math.max(...slice10.map((b) => b.high));
  const high20 = Math.max(...slice20.map((b) => b.high));
  const high60 = Math.max(...slice60.map((b) => b.high));

  const m = Math.pow(10, decimalDigits);
  const minStep = 1 / m;
  const roundP = (v) => {
    if (!Number.isFinite(v) || v <= 0) return null;
    return Math.round(v * m) / m;
  };

  const ma5 = ind?.ma5?.[i];
  const ma10 = ind?.ma10?.[i];
  const ma20 = ind?.ma20?.[i];
  const ma60 = ind?.ma60?.[i];
  const ma120 = ind?.ma120?.[i];
  const bollUpper = ind?.boll?.upper?.[i];
  const bollLower = ind?.boll?.lower?.[i];

  const supCutoff = Math.min(close * 0.997, close - atr * 0.18);
  const supCandidates = [ma5, ma10, ma20, ma60, ma120, bollLower, low10, low20, low60]
    .filter((v) => Number.isFinite(v) && v > 0 && v <= supCutoff)
    .sort((a, b) => b - a);

  const resCutoff = Math.max(close * 1.003, close + atr * 0.18);
  const resCandidates = [ma5, ma10, ma20, ma60, ma120, bollUpper, high10, high20, high60]
    .filter((v) => Number.isFinite(v) && v > 0 && v >= resCutoff)
    .sort((a, b) => a - b);

  let support1 = roundP(supCandidates[0] || close - atr * 1.1);
  if (!support1 || support1 <= 0) support1 = roundP(close * 0.98) || minStep;
  const sup2Raw = supCandidates.find((v) => roundP(v) !== null && roundP(v) <= support1 - Math.max(minStep, atr * 0.35));
  let support2 = roundP(sup2Raw || Math.min(low60 > 0 ? low60 : support1 * 0.96, support1 - atr * 1.2));
  if (!support2 || support2 >= support1) support2 = roundP(Math.max(minStep, support1 - Math.max(minStep, atr * 0.8)));

  let resistance1 = roundP(resCandidates[0] || Math.max(bollUpper || 0, close + atr * 1.15, close * 1.012));
  if (!resistance1 || resistance1 <= support1) resistance1 = roundP(close + Math.max(minStep, atr * 1.15));
  const res2Raw = resCandidates.find((v) => roundP(v) !== null && roundP(v) >= resistance1 + Math.max(minStep, atr * 0.35));
  let resistance2 = roundP(res2Raw || Math.max(high60 || 0, resistance1 + atr * 1.25, close * 1.028));
  if (!resistance2 || resistance2 <= resistance1) resistance2 = roundP(resistance1 + Math.max(minStep, atr * 1.2));

  return { support1, support2, resistance1, resistance2 };
}

function getPrevYearQuarter(period) {
  const m = String(period || '').match(/^(\d{4})Q([1-4])$/);
  if (!m) return null;
  return `${Number(m[1]) - 1}Q${m[2]}`;
}

function computeFundamentalProfile(revRows, finRows, closePrice) {
  const rList = Array.isArray(revRows) ? revRows : [];
  const rLast = rList.length ? rList[rList.length - 1] : null;
  const rRecent3 = rList.slice(-3);
  const rRecent12 = rList.slice(-12);
  const all3PosYoy = rRecent3.length === 3 && rRecent3.every((r) => Number(r.yoyPct) > 0);
  const all3NegYoy = rRecent3.length === 3 && rRecent3.every((r) => Number(r.yoyPct) < 0);

  const avgYoy = (arr) => {
    const vals = arr.map((r) => Number(r.yoyPct)).filter((v) => Number.isFinite(v));
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  };
  const avgYoy3 = avgYoy(rRecent3);
  const avgYoy12 = avgYoy(rRecent12);
  const revAccel = avgYoy3 !== null && avgYoy12 !== null ? avgYoy3 - avgYoy12 : null;

  const is12mHigh = Boolean(
    rLast &&
      rRecent12.length >= 6 &&
      Number(rLast.revenue) >= Math.max(...rRecent12.map((r) => Number(r.revenue) || 0))
  );
  const is12mLow = Boolean(
    rLast &&
      rRecent12.length >= 6 &&
      Number(rLast.revenue) <= Math.min(...rRecent12.map((r) => Number(r.revenue) || Infinity))
  );

  const qList = [...(finRows || [])].sort((a, b) => (a.period > b.period ? -1 : 1));
  const qByPeriod = new Map(qList.map((q) => [q.period, q]));
  const q0 = qList[0] || null;
  const q1 = qList[1] || null;
  const qYoyKey = q0 ? getPrevYearQuarter(q0.period) : null;
  const qYoy = qYoyKey ? qByPeriod.get(qYoyKey) || null : null;

  const numOrNull = (v) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
  const diffOrNull = (a, b) => {
    const na = numOrNull(a);
    const nb = numOrNull(b);
    return na !== null && nb !== null ? na - nb : null;
  };
  const pctChangeOrNull = (a, b) => {
    const na = numOrNull(a);
    const nb = numOrNull(b);
    if (na === null || nb === null || nb === 0) return null;
    return ((na - nb) / Math.abs(nb)) * 100;
  };

  const gmQoq = q0 && q1 ? diffOrNull(q0.grossMargin, q1.grossMargin) : null;
  const omQoq = q0 && q1 ? diffOrNull(q0.operatingMargin, q1.operatingMargin) : null;
  const nmQoq = q0 && q1 ? diffOrNull(q0.netMargin, q1.netMargin) : null;
  const gmYoy = q0 && qYoy ? diffOrNull(q0.grossMargin, qYoy.grossMargin) : null;
  const omYoy = q0 && qYoy ? diffOrNull(q0.operatingMargin, qYoy.operatingMargin) : null;
  const nmYoy = q0 && qYoy ? diffOrNull(q0.netMargin, qYoy.netMargin) : null;
  const revYoyQ = q0 && qYoy ? pctChangeOrNull(q0.revenue, qYoy.revenue) : null;
  const epsYoyQ = q0 && qYoy ? pctChangeOrNull(q0.eps, qYoy.eps) : null;
  const nonOpGap = q0 ? diffOrNull(q0.netMargin, q0.operatingMargin) : null;

  const epsSlice = qList.slice(0, 4).filter((q) => numOrNull(q.eps) !== null);
  let ttmEps = null;
  let epsIsAnnualized = false;
  if (epsSlice.length > 0) {
    const rawSum = epsSlice.reduce((s, q) => s + Number(q.eps), 0);
    ttmEps = epsSlice.length === 4 ? rawSum : (rawSum / epsSlice.length) * 4;
    epsIsAnnualized = epsSlice.length < 4;
  }
  const close = Number(closePrice) || 0;
  const pe = ttmEps !== null && ttmEps > 0 && close > 0 ? close / ttmEps : null;

  // 基本面綜合評級（A / B / C / D）
  let pts = 0;
  if (avgYoy3 !== null) {
    if (avgYoy3 >= 20) pts += 2.5;
    else if (avgYoy3 >= 8) pts += 1.5;
    else if (avgYoy3 > 0) pts += 0.5;
    else if (avgYoy3 <= -15) pts -= 2.5;
    else if (avgYoy3 <= -5) pts -= 1.5;
  }
  if (revAccel !== null) {
    if (revAccel >= 5) pts += 1;
    else if (revAccel <= -8) pts -= 1;
  }
  if (gmYoy !== null) {
    if (gmYoy >= 2) pts += 1.5;
    else if (gmYoy <= -3) pts -= 1.5;
    else if (gmYoy <= -1.5) pts -= 0.7;
  } else if (gmQoq !== null) {
    if (gmQoq >= 2) pts += 1;
    else if (gmQoq <= -3) pts -= 1.5;
  }
  if (omYoy !== null) {
    if (omYoy >= 2) pts += 1;
    else if (omYoy <= -3) pts -= 1.2;
  } else if (omQoq !== null) {
    if (omQoq >= 2) pts += 0.6;
    else if (omQoq <= -3) pts -= 1;
  }
  if (ttmEps !== null && ttmEps < 0) pts -= 2;
  else if (epsYoyQ !== null) {
    if (epsYoyQ >= 20) pts += 1.5;
    else if (epsYoyQ <= -20) pts -= 1.5;
  }

  let grade = 'C';
  let gradeLabel = '溫和整理';
  let tier = 'turnaround';
  if (ttmEps !== null && ttmEps < 0 && pts <= -1) {
    grade = 'D';
    gradeLabel = '虧損／營運承壓';
    tier = 'headwind';
  } else if (pts >= 3.5) {
    grade = 'A';
    gradeLabel = '強勁成長';
    tier = 'high_growth';
  } else if (pts >= 1.2) {
    grade = 'B';
    gradeLabel = '穩健獲利';
    tier = 'steady';
  } else if (pts <= -1.5) {
    grade = 'D';
    gradeLabel = '營運承壓';
    tier = 'headwind';
  }

  // 成長率推估合理本益比區間（簡易 PEG 概念）
  const growthRef = epsYoyQ !== null ? Math.max(-10, Math.min(40, epsYoyQ)) : avgYoy3 !== null ? Math.max(-10, Math.min(35, avgYoy3)) : 8;
  const peg = pe !== null && growthRef > 2 ? pe / growthRef : null;
  const fairPeMid = Math.max(10, Math.min(28, 12 + Math.max(0, growthRef) * 0.45));

  return {
    rList,
    rLast,
    rRecent3,
    all3PosYoy,
    all3NegYoy,
    avgYoy3,
    avgYoy12,
    revAccel,
    is12mHigh,
    is12mLow,
    qList,
    q0,
    q1,
    qYoy,
    gmQoq,
    omQoq,
    nmQoq,
    gmYoy,
    omYoy,
    nmYoy,
    revYoyQ,
    epsYoyQ,
    nonOpGap,
    ttmEps,
    epsCount: epsSlice.length,
    epsIsAnnualized,
    pe,
    peg,
    fairPeMid,
    grade,
    gradeLabel,
    tier,
  };
}

export function diagnoseFinancials(code, name, closePrice, holding, finRows, revRows, extraNote = '') {
  if (isEtfSymbol(code)) {
    return `【${code} ${name}】為 ETF 標的，無單一企業月營收與季度財報（毛利率／營益率／EPS），請改以技術面趨勢、三大法人籌碼、成分股結構與歷史配息紀錄評估。`;
  }

  const fp = computeFundamentalProfile(revRows, finRows, closePrice);
  const hasRev = Boolean(fp.rLast);
  const hasFin = fp.qList.length > 0;
  const cleanExtra = String(extraNote || '').trim();

  // 無資料時維持簡潔純段落，避免被 renderAiReportHtml 誤判為垂直表格
  if (!hasRev && !hasFin) {
    const out = [
      `【${code} ${name} 本機財報與營收體質快速診斷】`,
      '目前尚無月營收與季度財報紀錄，請先點「重新抓取」或手動新增季報。',
    ];
    if (holding && holding.shares > 0 && holding.avgCost > 0 && closePrice > 0) {
      const margin = ((closePrice - holding.avgCost) / holding.avgCost) * 100;
      out.push(`本機持股對照：持有 ${holding.shares} 股，均價 ${holding.avgCost.toFixed(2)} 元（安全邊際 ${margin >= 0 ? '+' : ''}${margin.toFixed(2)}%）。`);
    }
    if (cleanExtra) {
      out.push(`已偵測補充紀要（${cleanExtra.slice(0, 60)}${cleanExtra.length > 60 ? '…' : ''}），若需深度解讀法說內容請使用雲端 AI 分析。`);
    }
    return out.join('\n\n');
  }

  const fmtPctSigned = (v, d = 1) => (v !== null && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(d)}%` : '--');
  const fmtPptSigned = (v) => (v !== null && Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(2)} ppt` : '--');
  const fmtNumSafe = (v, d = 2) => (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '--');

  const sections = [];

  // 0. 核心財務體質評級
  const sec0 = [`### 0. 核心財務體質評級與結論摘要（評級：${fp.grade} · ${fp.gradeLabel}）`];
  const coreBullets = [];
  if (fp.rLast) {
    coreBullets.push(`- **最新月營收 (${fp.rLast.ym})**：**${fmtNumSafe(fp.rLast.revenue, 2)} 億元**（YoY ${fmtPctSigned(fp.rLast.yoyPct)} ｜ MoM ${fmtPctSigned(fp.rLast.momPct)}）`);
  }
  if (fp.q0) {
    coreBullets.push(`- **最新季報 (${fp.q0.period})**：毛利率 **${fmtNumSafe(fp.q0.grossMargin, 2)}%** ｜ 營益率 **${fmtNumSafe(fp.q0.operatingMargin, 2)}%** ｜ 淨利率 **${fmtNumSafe(fp.q0.netMargin, 2)}%** ｜ EPS **${fmtNumSafe(fp.q0.eps, 2)} 元**`);
  }
  if (fp.pe !== null) {
    coreBullets.push(`- **估值參考**：${fp.epsIsAnnualized ? '年化推估' : 'TTM'} EPS **${fp.ttmEps.toFixed(2)} 元** → 本益比 **${fp.pe.toFixed(1)} 倍**${fp.peg !== null ? `（簡易 PEG ${fp.peg.toFixed(2)}）` : ''}`);
  } else if (fp.ttmEps !== null && fp.ttmEps <= 0) {
    coreBullets.push(`- **估值參考**：近季累計推估 EPS **${fp.ttmEps.toFixed(2)} 元**（處虧損或損益兩平，不適用 P/E 估值）`);
  }
  if (cleanExtra) {
    coreBullets.push(`- **補充備註**：已留意投資人填入紀要（如需逐句解讀法說會 PDF／展望，可切換雲端 AI 或貼回網頁對話）。`);
  }
  sec0.push(coreBullets.join('\n'));
  sections.push(sec0.join('\n'));

  // 1. 營收動能
  const sec1 = ['### 1. 營收動能（YoY / MoM 與加速度趨勢）'];
  if (fp.rLast) {
    const r0 = fp.rLast;
    sec1.push(`- 最新月營收 (${r0.ym})：**${fmtNumSafe(r0.revenue, 2)} 億元**，年增率 **${fmtPctSigned(r0.yoyPct)}**，月增率 **${fmtPctSigned(r0.momPct)}**${fp.is12mHigh ? '（創近 12 個月新高）' : fp.is12mLow ? '（創近 12 個月新低）' : ''}。`);
    if (fp.all3PosYoy) sec1.push('- 近 3 個月營收連續維持正年增趨勢，營運動能具延續性。');
    else if (fp.all3NegYoy) sec1.push('- 近 3 個月營收連續呈現年減，留意景氣或訂單修正風險。');
    if (fp.avgYoy3 !== null && fp.avgYoy12 !== null) {
      const accelTxt =
        fp.revAccel >= 5
          ? '短線營收成長明顯加速'
          : fp.revAccel <= -8
            ? '短線成長速度較年均趨緩，留意高基期壓力'
            : '短中期成長節奏穩定';
      sec1.push(`- **加速度判讀**：近 3 月平均 YoY **${fmtPctSigned(fp.avgYoy3)}** vs 近 12 月平均 YoY **${fmtPctSigned(fp.avgYoy12)}**（差值 ${fmtPctSigned(fp.revAccel)}，${accelTxt}）。`);
    }
  } else {
    sec1.push('- 尚無月營收資料。');
  }
  sections.push(sec1.join('\n'));

  // 2. 三率與 EPS 獲利品質
  const sec2 = ['### 2. 三率（毛利／營益／淨利）與 EPS 獲利品質'];
  if (fp.q0) {
    const q0 = fp.q0;
    if (fp.qYoy) {
      const yoyParts = [];
      if (fp.revYoyQ !== null) yoyParts.push(`營收 ${fmtPctSigned(fp.revYoyQ)}`);
      if (fp.gmYoy !== null) yoyParts.push(`毛利率 ${fmtPptSigned(fp.gmYoy)}`);
      if (fp.omYoy !== null) yoyParts.push(`營益率 ${fmtPptSigned(fp.omYoy)}`);
      if (fp.nmYoy !== null) yoyParts.push(`淨利率 ${fmtPptSigned(fp.nmYoy)}`);
      if (fp.epsYoyQ !== null) yoyParts.push(`EPS ${fmtPctSigned(fp.epsYoyQ)}`);
      if (yoyParts.length) sec2.push(`- **較去年同季 (${fp.qYoy.period} YoY)**：${yoyParts.join(' ｜ ')}（排除淡旺季效應）`);
    }
    if (fp.q1) {
      const qoqParts = [];
      if (fp.gmQoq !== null) qoqParts.push(`毛利率 ${fmtPptSigned(fp.gmQoq)}`);
      if (fp.omQoq !== null) qoqParts.push(`營益率 ${fmtPptSigned(fp.omQoq)}`);
      if (fp.nmQoq !== null) qoqParts.push(`淨利率 ${fmtPptSigned(fp.nmQoq)}`);
      if (qoqParts.length) sec2.push(`- **較上季 (${fp.q1.period} QoQ)**：${qoqParts.join(' ｜ ')}`);
    }
    if (fp.gmYoy !== null && fp.omYoy !== null && fp.gmYoy > 0 && fp.omYoy > 0) {
      sec2.push('- 同季對比三率正向擴張：毛利率與營益率較去年同期同步走升，本業競爭力轉強。');
    } else if (fp.gmQoq !== null && fp.omQoq !== null && fp.gmQoq > 0 && fp.omQoq > 0) {
      sec2.push('- 較上季毛利率與營益率同步改善，營益槓桿正向顯現。');
    }
    if (fp.qYoy && fp.gmQoq !== null && fp.gmQoq < -1 && fp.gmYoy !== null && fp.gmYoy > 0) {
      sec2.push('- 季減屬淡季波動：雖較上季微降，但較去年同期毛利率仍維持擴張，勿過度解讀單季 QoQ。');
    }
    if (fp.nonOpGap !== null) {
      if (fp.nonOpGap >= 6) {
        sec2.push(`- 獲利品質提醒：淨利率高於營益率 **${fp.nonOpGap.toFixed(2)} ppt**，推估含顯著業外收益／匯兌利益貢獻，估值時宜折價檢視本業常態獲利。`);
      } else if (fp.nonOpGap <= -6) {
        sec2.push(`- 業外／稅負拖累：淨利率低於營益率 **${Math.abs(fp.nonOpGap).toFixed(2)} ppt**，留意匯損、轉投資虧損或高稅率影響。`);
      }
    }
    if (fp.qList.length >= 2) {
      const tableRows = fp.qList.slice(0, 4).map((q) =>
        `| ${q.period} | ${fmtNumSafe(q.revenue, 2)} | ${q.grossMargin !== null && q.grossMargin !== undefined ? `${fmtNumSafe(q.grossMargin, 2)}%` : '--'} | ${q.operatingMargin !== null && q.operatingMargin !== undefined ? `${fmtNumSafe(q.operatingMargin, 2)}%` : '--'} | ${q.netMargin !== null && q.netMargin !== undefined ? `${fmtNumSafe(q.netMargin, 2)}%` : '--'} | ${fmtNumSafe(q.eps, 2)} |`
      );
      sec2.push('');
      sec2.push('| 季度 | 營收(億) | 毛利率 | 營益率 | 淨利率 | EPS(元) |');
      sec2.push('| --- | --- | --- | --- | --- | --- |');
      sec2.push(...tableRows);
    }
  } else {
    sec2.push('- 尚無季度財報資料，請先點「重新抓取」或手動新增季報。');
  }
  sections.push(sec2.join('\n'));

  // 3. 潛在財報警訊
  const warnings = [];
  if (fp.gmYoy !== null && fp.gmYoy <= -3) warnings.push(`毛利率較去年同期下滑 **${Math.abs(fp.gmYoy).toFixed(2)} ppt**，需檢視產品報價與產能利用率。`);
  else if (!fp.qYoy && fp.gmQoq !== null && fp.gmQoq <= -3) warnings.push(`單季毛利率較上季下滑超過 3 個百分點（${fp.gmQoq.toFixed(2)} ppt），留意毛利承壓。`);
  if (fp.omYoy !== null && fp.omYoy <= -3) warnings.push(`營益率年減 **${Math.abs(fp.omYoy).toFixed(2)} ppt**，費用率攀升或本業獲利壓縮。`);
  if (fp.all3NegYoy) warnings.push('月營收連續 3 個月年減，建議追蹤庫存去化與下游客戶拉貨節奏。');
  if (fp.revAccel !== null && fp.revAccel <= -10) warnings.push('近 3 月營收年增率明顯低於近 12 月均值，留意高基期動能鈍化。');
  if (fp.q0 && fp.q0.eps !== null && Number(fp.q0.eps) < 0) warnings.push(`最新單季 (${fp.q0.period}) 呈現虧損（EPS ${fmtNumSafe(fp.q0.eps, 2)} 元），宜控管部位風險。`);
  if (fp.nonOpGap !== null && Math.abs(fp.nonOpGap) >= 8) warnings.push('本業營益率與稅後淨利率差距逾 8 ppt，單季 EPS 可能受一次性業外因素干擾。');

  const sec3 = ['### 3. 潛在財報警訊與追蹤重點'];
  if (warnings.length > 0) sec3.push(warnings.map((w) => `- ⚠️ ${w}`).join('\n'));
  else sec3.push('- 目前未偵測到顯著三率惡化或連續營收年減警訊，後續持續追蹤月營收年增續航力與法說展望。');
  sections.push(sec3.join('\n'));

  // 4. 短、中、長期基本面趨勢判讀
  const shortBias = fp.all3PosYoy || (fp.rLast && fp.rLast.yoyPct > 10) ? '偏多' : fp.all3NegYoy || (fp.rLast && fp.rLast.yoyPct < -10) ? '偏空' : '中性';
  const medBias = fp.gmYoy !== null && fp.omYoy !== null && fp.gmYoy > 0 && fp.omYoy > 0 ? '偏多' : fp.gmYoy !== null && fp.gmYoy <= -3 ? '偏空' : '中性';
  const longBias = fp.grade === 'A' || fp.grade === 'B+' || fp.grade === 'B' ? '偏多' : fp.grade === 'D' ? '偏空' : '中性';
  const sec4H = [
    '### 4. 短、中、長期基本面趨勢判讀',
    '| 週期 | 評估 | 核心觀察重點 |',
    '| --- | --- | --- |',
    `| 短期（1~3 個月） | **${shortBias}** | ${fp.rLast ? `最新月營收 YoY ${fmtPctSigned(fp.rLast.yoyPct)} / MoM ${fmtPctSigned(fp.rLast.momPct)}${fp.all3PosYoy ? '（連3月正年增）' : fp.all3NegYoy ? '（連3月年減）' : ''}` : '尚無月營收資料'} |`,
    `| 中期（2~4 季） | **${medBias}** | ${fp.q0 ? `毛利率 ${fmtNumSafe(fp.q0.grossMargin, 2)}% / 營益率 ${fmtNumSafe(fp.q0.operatingMargin, 2)}% / EPS ${fmtNumSafe(fp.q0.eps, 2)} 元` : '尚無季度財報資料'} |`,
    `| 長期（1~3 年+） | **${longBias}** | 綜合體質評級 **${fp.grade}（${fp.gradeLabel}）**${fp.pe !== null ? `，P/E ${fp.pe.toFixed(1)}x` : ''}，追蹤長線護城河與獲利延續性 |`,
  ];
  sections.push(sec4H.join('\n'));

  // 5. 估值水位與持股建議
  const sec4 = ['### 5. 基本面估值水位與持股操作建議'];
  if (fp.pe !== null) {
    let valDesc = '合理估值區間';
    if (fp.peg !== null) {
      if (fp.peg < 0.8) valDesc = '相對成長率偏低估（PEG < 0.8）';
      else if (fp.peg > 1.8) valDesc = '高於成長率隱含倍數（PEG > 1.8，留意預期修正）';
      else valDesc = '與成長率大致匹配（PEG 合理）';
    } else if (fp.pe < 12) {
      valDesc = '偏低估值區間';
    } else if (fp.pe > 30) {
      valDesc = '高成長高估值區間';
    }
    sec4.push(`- ${fp.epsIsAnnualized ? '年化推估' : '完整 4 季 TTM'} EPS **${fp.ttmEps.toFixed(2)} 元**，現價對應本益比 **${fp.pe.toFixed(1)} 倍**（參考合理中樞約 ${fp.fairPeMid.toFixed(1)}x）— **${valDesc}**。`);
  } else if (fp.ttmEps !== null && fp.ttmEps <= 0) {
    sec4.push('- 目前獲利處於虧損／損益兩平階段，建議改以股價淨值比 (P/B)、現金流與轉盈時點評估。');
  }
  if (holding && holding.shares > 0 && holding.avgCost > 0 && closePrice > 0) {
    const margin = ((closePrice - holding.avgCost) / holding.avgCost) * 100;
    const holdAction =
      margin >= 15
        ? '帳面安全邊際充足，若營收與三率維持擴張可續抱並設移動停利。'
        : margin <= -10 && fp.tier === 'headwind'
          ? '基本面逆風且處套牢區，建議逢反彈評估汰弱留強、忌貿然向下攤平。'
          : '維持成本區紀律防守，密切追蹤下月營收與季報驗證。';
    sec4.push(`- **本機持股對照**：持有 ${holding.shares} 股，均價 ${holding.avgCost.toFixed(2)} 元（安全邊際 **${margin >= 0 ? '+' : ''}${margin.toFixed(2)}%**）— ${holdAction}`);
  }
  sections.push(sec4.join('\n'));

  return sections.join('\n\n');
}

export function diagnoseTechnicalLocal(ctx) {
  const { stockCode, stockName, candles, dailyCandles, tf = 'D', ind, diag, instRows, strategyResults, holding, isEtf = false } = ctx || {};
  const etfFlag = Boolean(isEtf || isEtfSymbol(stockCode));
  const tickOpts = { isEtf: etfFlag };

  const hasValidDailyOverride = Array.isArray(dailyCandles) && dailyCandles.length >= 20 && (tf !== 'D' || dailyCandles.length > (candles?.length || 0));
  const baseCandles = hasValidDailyOverride ? dailyCandles : candles;
  if (!Array.isArray(baseCandles) || baseCandles.length === 0) {
    throw new Error('尚無足夠 K 線資料可供本機技術快速診斷');
  }
  const baseInd = hasValidDailyOverride ? calcAll(baseCandles) : ind;
  const baseDiag = hasValidDailyOverride ? calcQuickDiagnosis(baseCandles, baseInd, instRows) : diag;
  if (!baseDiag || !baseDiag.available) {
    throw new Error('尚無足夠 K 線資料可供本機技術快速診斷');
  }

  const idx = baseCandles.length - 1;
  const curBar = baseCandles[idx];
  const close = baseDiag.close;
  const ma5 = baseInd?.ma5?.[idx] ?? null;
  const ma10 = baseInd?.ma10?.[idx] ?? null;
  const ma20 = baseDiag.ma20 ?? baseInd?.ma20?.[idx] ?? null;
  const ma60 = baseDiag.ma60 ?? baseInd?.ma60?.[idx] ?? null;
  const ma120 = baseInd?.ma120?.[idx] ?? null;
  const ma240 = baseDiag.ma240 ?? baseInd?.ma240?.[idx] ?? null;
  const dif = baseInd?.macd?.dif?.[idx] ?? null;
  const dea = baseInd?.macd?.dea?.[idx] ?? null;
  const hist = baseDiag.macdHist ?? baseInd?.macd?.hist?.[idx] ?? null;
  const prevHist = idx >= 1 ? baseInd?.macd?.hist?.[idx - 1] ?? null : null;
  const kdK = baseDiag.kdK ?? baseInd?.kd?.k?.[idx] ?? null;
  const kdD = baseDiag.kdD ?? baseInd?.kd?.d?.[idx] ?? null;
  const prevK = idx >= 1 ? baseInd?.kd?.k?.[idx - 1] ?? null : null;
  const rsi6 = baseDiag.rsi6 ?? baseInd?.rsi6?.[idx] ?? null;
  const rsi14 = baseDiag.rsi14 ?? baseInd?.rsi14?.[idx] ?? null;
  const bollUpper = baseInd?.boll?.upper?.[idx] ?? null;
  const bollLower = baseInd?.boll?.lower?.[idx] ?? null;
  const bollMid = baseInd?.boll?.middle?.[idx] ?? null;

  const slope20 = calcMaSlopePct(baseInd?.ma20, idx, 5);
  const slope60 = calcMaSlopePct(baseInd?.ma60, idx, 5);
  const shape = getCandleShape(curBar);
  const atr = calcSimpleAtr(baseCandles, 14) || close * 0.025;

  let score = 50;
  const breakdown = [];
  const addFactor = (category, label, value, delta, rule) => {
    score += delta;
    breakdown.push({ category, label, value, delta, rule });
  };

  // 1. 技術面
  let techDelta = 0;
  const techParts = [];
  const holdsMa10 = Boolean(ma10 && close >= ma10);

  if (ma20) {
    const above = close > ma20;
    const bias20 = ((close - ma20) / ma20) * 100;
    let slopeTxt = '走平';
    if (slope20 !== null) {
      if (slope20 > 0.75) slopeTxt = `上揚+${slope20.toFixed(1)}%`;
      else if (slope20 < -0.75) slopeTxt = `下彎${slope20.toFixed(1)}%`;
    }
    let d;
    let rule;
    if (above) {
      if (slope20 !== null && slope20 > 0.75) {
        d = 7;
        rule = '站上且月線上揚（多頭支撐穩固）';
      } else if (slope20 !== null && slope20 < -0.75) {
        d = 3;
        rule = '雖站上但月線仍下彎（留意扣抵反壓）';
      } else {
        d = 5;
        rule = '站上月線偏多';
      }
    } else if (bias20 >= -2.2 && holdsMa10) {
      d = slope20 !== null && slope20 < -0.75 ? -3 : -2;
      rule = '站上 10MA 且貼近月線（蓄勢測試反壓）';
    } else if (bias20 >= -2.2 && (slope20 === null || slope20 >= -0.75)) {
      d = -4;
      rule = '微幅低於走平月線整理';
    } else if (slope20 !== null && slope20 > 0.75) {
      d = -3;
      rule = '短線跌破上揚月線（觀察能否快速站回）';
    } else if (slope20 !== null && slope20 < -0.75 && !holdsMa10) {
      d = -7;
      rule = '跌破且月線下彎蓋頭（偏空壓制）';
    } else {
      d = -5;
      rule = '跌破月線轉弱';
    }
    techDelta += d;
    addFactor(
      '技術面',
      '月線 (20MA) 位階與斜率',
      `${close.toFixed(2)} vs ${ma20.toFixed(2)} (${slopeTxt})`,
      d,
      rule
    );
    techParts.push(above ? `站上月線(${ma20.toFixed(2)},${slopeTxt})` : d >= -3 ? `貼近月線(${ma20.toFixed(2)})` : `低於月線(${ma20.toFixed(2)},${slopeTxt})`);
  }

  if (ma60) {
    const above = close > ma60;
    let slopeTxt = '走平';
    if (slope60 !== null) {
      if (slope60 > 0.5) slopeTxt = `上揚+${slope60.toFixed(1)}%`;
      else if (slope60 < -0.5) slopeTxt = `下彎${slope60.toFixed(1)}%`;
    }
    let d;
    let rule;
    if (above) {
      d = slope60 !== null && slope60 < -0.5 ? 3 : 5;
      rule = '站上季線中期偏多';
    } else if (slope60 !== null && slope60 > 0.5) {
      d = -3;
      rule = '季線仍上揚具中期支撐';
    } else if (holdsMa10 && (slope20 === null || slope20 >= -0.75)) {
      d = -4;
      rule = '短線已止穩站上 10MA，惟上檔季線仍具中期反壓';
    } else {
      d = -6;
      rule = '位於下彎季線下方中期承壓';
    }
    techDelta += d;
    addFactor(
      '技術面',
      '季線 (60MA) 位階與斜率',
      `${close.toFixed(2)} vs ${ma60.toFixed(2)} (${slopeTxt})`,
      d,
      rule
    );
    techParts.push(above ? '守穩季線' : '季線反壓');
  }

  if (ma240 || ma120) {
    const longLabel = ma240 ? '年線 (240MA)' : '半年線 (120MA)';
    const longVal = ma240 || ma120;
    const longBiasPct = ((close - longVal) / longVal) * 100;
    const d = close > longVal ? 2 : longBiasPct >= -3.5 && holdsMa10 ? -1 : -2;
    techDelta += d;
    addFactor('技術面', `長期均線 ${longLabel}`, `${close.toFixed(2)} vs ${longVal.toFixed(2)}`, d, d > 0 ? '位於長均線之上長多架構' : d === -1 ? '略低於長均線整理' : '位於長均線之下反壓較重');
  }

  if (ma5 && ma10 && ma20) {
    const spreadPct = (Math.max(ma5, ma10, ma20) - Math.min(ma5, ma10, ma20)) / Math.min(ma5, ma10, ma20) * 100;
    if (ma5 > ma10 && ma10 > ma20) {
      techDelta += 5;
      addFactor('技術面', '短中均線排列', '5MA > 10MA > 20MA', 5, '短中期均線多頭排列');
      techParts.push('均線多頭排列');
    } else if (ma5 < ma10 && ma10 < ma20 && !holdsMa10) {
      techDelta -= 5;
      addFactor('技術面', '短中均線排列', '5MA < 10MA < 20MA', -5, '短中期均線空頭排列');
      techParts.push('均線空頭排列');
    } else if ((ma5 > ma10 && close >= ma10) || (close > ma5 && close > ma10)) {
      techDelta += 2;
      addFactor('技術面', '短中均線排列', `守穩 10MA (${ma10.toFixed(2)})`, 2, '短均金叉或收盤站穩 10MA 具築底支撐');
      techParts.push(`守穩10MA(${ma10.toFixed(0)})`);
    } else if (ma5 < ma10 && close < ma10) {
      techDelta -= 2;
      addFactor('技術面', '短中均線排列', `短均壓制 (糾結度${spreadPct.toFixed(1)}%)`, -2, '5MA 低於 10MA 且收盤位於 10MA 下方');
    } else {
      addFactor('技術面', '短中均線排列', `均線糾結 (${spreadPct.toFixed(1)}%)`, 0, spreadPct <= 2.5 ? '均線高度糾結、留意變盤方向' : '均線尚未明確發散');
    }
  }

  if (hist !== null && dif !== null && dea !== null) {
    const expanding = prevHist !== null ? Math.abs(hist) >= Math.abs(prevHist) : true;
    let d = 0;
    let rule = 'MACD 多空拉鋸';
    if (dif >= 0 && hist > 0) {
      d = expanding ? 5 : 3;
      rule = expanding ? '零軸上紅柱發散（強勢多頭動能）' : '零軸上紅柱收斂（動能稍緩仍偏多）';
    } else if (dif < 0 && hist > 0) {
      d = prevHist !== null && hist > prevHist ? 3 : 2;
      rule = d >= 3 ? '零軸下柱狀翻紅擴大（空方動能明顯收斂）' : '零軸下翻紅（跌深反彈修復中）';
    } else if (dif >= 0 && hist < 0) {
      d = -2;
      rule = '零軸上綠柱拉回（多頭整理）';
    } else if (dif < 0 && hist < 0) {
      d = expanding ? -5 : -3;
      rule = expanding ? '零軸下綠柱發散（空頭加速）' : '零軸下綠柱收斂（賣壓趨緩）';
    }
    techDelta += d;
    addFactor('技術面', 'MACD (12,26,9) 位階動能', `DIF ${dif.toFixed(2)} / 柱 ${hist >= 0 ? '+' : ''}${hist.toFixed(2)}`, d, rule);
  }

  if (kdK !== null && kdD !== null) {
    const pass = classifyKdPassivation(baseInd?.kd?.k, idx);
    let d = 0;
    let rule = 'KD 中性區';
    if (pass === 'high') {
      d = 4;
      rule = 'KD 連 3 日高檔鈍化（強勢噴出格局）';
      techParts.push('KD 高檔鈍化');
    } else if (pass === 'low') {
      d = -4;
      rule = 'KD 連 3 日低檔鈍化（弱勢探底戒慎）';
      techParts.push('KD 低檔鈍化');
    } else if (kdK > kdD) {
      if (kdK < 35) {
        d = 5;
        rule = '低檔黃金交叉（超跌轉折訊號）';
      } else if (kdK < 82) {
        d = 3;
        rule = '中檔黃金交叉偏多';
      } else {
        d = 1;
        rule = '高檔金叉尚未鈍化（防追高）';
      }
      techParts.push('KD 金叉');
    } else if (kdK < kdD) {
      if (kdK > 70 || (prevK !== null && prevK >= 78)) {
        d = -5;
        rule = '高檔死亡交叉（短線轉折減壓）';
      } else {
        d = -3;
        rule = '死亡交叉回檔修正中';
      }
      techParts.push('KD 死叉');
    }
    techDelta += d;
    addFactor('技術面', 'KD (9,3,3) 位階', `K ${kdK.toFixed(1)} / D ${kdD.toFixed(1)}`, d, rule);
  }

  let appliedOverheatBoll = false;
  if (bollUpper && bollLower && bollMid) {
    const vr = baseDiag.volRatio ?? 1;
    if (close >= bollUpper && shape.isBull && vr >= 1.2 && (!rsi14 || rsi14 <= 76) && (baseDiag.bias20Pct === null || baseDiag.bias20Pct <= 10)) {
      techDelta += 3;
      addFactor('技術面', '布林通道 (20,2)', `突破上軌 ${bollUpper.toFixed(2)}`, 3, '帶量實紅突破布林上軌（趨勢啟動）');
    } else if (close >= bollUpper * 0.995 && ((rsi14 !== null && rsi14 > 76) || (baseDiag.bias20Pct !== null && baseDiag.bias20Pct > 10))) {
      techDelta -= 3;
      appliedOverheatBoll = true;
      addFactor('技術面', '布林上軌 × 過熱修正', `上軌 ${bollUpper.toFixed(2)} / RSI14 ${rsi14 !== null ? rsi14.toFixed(1) : '--'}`, -3, '觸及上軌且正乖離/RSI 過熱，防短線拉回');
    } else if (close <= bollLower && shape.isBear && vr >= 1.2) {
      techDelta -= 4;
      addFactor('技術面', '布林通道 (20,2)', `跌破下軌 ${bollLower.toFixed(2)}`, -4, '帶量長黑跌破布林下軌（恐慌下殺）');
    } else if (close <= bollLower * 1.01 && vr <= 0.95 && ((rsi14 !== null && rsi14 < 28) || (rsi6 !== null && rsi6 < 20))) {
      techDelta += 2;
      addFactor('技術面', '布林下軌超跌修正', `下軌 ${bollLower.toFixed(2)} / RSI14 ${rsi14 !== null ? rsi14.toFixed(1) : '--'}`, 2, '量縮觸及下軌且 RSI 極低，具反彈契機');
    }
  } else if (rsi14 !== null) {
    const d = rsi14 > 78 ? -2 : rsi14 < 25 ? 2 : 0;
    techDelta += d;
    if (d !== 0) {
      addFactor('技術面', 'RSI14 極端值修正', rsi14.toFixed(1), d, d < 0 ? 'RSI > 78 留意追高過熱' : 'RSI < 25 具超跌反彈機會');
    }
  }

  // 策略掃描訊號（含中性拆解 'mixed' 策略與觸發日遠近權重，零耦合私有策略 ID/名稱）
  const strat = analyzeNeutralStrategies(strategyResults, baseCandles);
  if (strat.recentBuy.length > 0) {
    const d = strat.buyDelta;
    techDelta += d;
    addFactor('技術面', '策略掃描多重買點', `${strat.recentBuy.length} 項近期觸發`, d, `命中：${strat.recentBuy.slice(0, 2).join('、')}`);
    techParts.push(`命中買點(${strat.recentBuy.length})`);
  } else if (strat.olderBuy.length > 0) {
    techDelta += 2;
    addFactor('技術面', '策略掃描前期偏多', `${strat.olderBuy.length} 項有效結構`, 2, `參考：${strat.olderBuy.slice(0, 2).join('、')}`);
  }
  if (strat.recentSell.length > 0) {
    const d = strat.sellDelta;
    techDelta += d;
    addFactor('技術面', '策略掃描警戒訊號', `${strat.recentSell.length} 項近期觸發`, d, `警示：${strat.recentSell.slice(0, 2).join('、')}`);
    techParts.push(`觸發警戒(${strat.recentSell.length})`);
  } else if (strat.olderSell.length > 0) {
    techDelta -= 2;
    addFactor('技術面', '策略掃描前期警戒', `${strat.olderSell.length} 項警示未解`, -2, `留意：${strat.olderSell.slice(0, 2).join('、')}`);
  }

  const techStatus = techDelta >= 7 ? 'bull' : techDelta <= -7 ? 'bear' : 'neutral';

  // 2. 量價結構（結合 K 棒實體與影線比例 + 近 20 日突破／築底／跌破）
  let vpDelta = 0;
  const vpParts = [];
  const vr = baseDiag.volRatio;
  const instList = Array.isArray(instRows) ? instRows : [];
  const latestInstTotal = instList.length > 0 ? Number(instList[instList.length - 1]?.total) || 0 : 0;
  const hasPositiveChipSupport = latestInstTotal > 0 || Boolean(baseDiag.inst5d && Number(baseDiag.inst5d.totalLots) > 0);

  if (vr !== null) {
    const isLongUpper = shape.upperRatio >= 0.55 && shape.ampPct >= 2.5;
    const isLongLower = shape.lowerRatio >= 0.52 && shape.ampPct >= 2.0;
    const atHighZone = baseDiag.pos52Pct >= 65 || (baseDiag.bias20Pct !== null && baseDiag.bias20Pct >= 4);

    if (vr >= 1.35 && baseDiag.changePct <= -2.0) {
      vpDelta -= 6;
      addFactor('量價面', '量能比 × K線型態', `量比 ${vr.toFixed(2)}x / ${baseDiag.changePct.toFixed(2)}%`, -6, '放量長黑出貨風險');
      vpParts.push(`放量下跌(量比 ${vr.toFixed(2)}x)`);
    } else if (vr >= 1.35 && (isLongUpper || (shape.isBear && atHighZone))) {
      vpDelta -= 5;
      addFactor('量價面', '量能比 × K線型態', `量比 ${vr.toFixed(2)}x / 上影 ${(shape.upperRatio * 100).toFixed(0)}%`, -5, '放量開高走低／長上影線（高檔換手或出貨警戒）');
      vpParts.push(`放量長上影警戒(量比 ${vr.toFixed(2)}x)`);
    } else if (vr >= 1.3 && baseDiag.changePct >= 1.0 && !shape.isBear && shape.upperRatio < 0.48) {
      vpDelta += 5;
      addFactor('量價面', '量能比 × K線型態', `量比 ${vr.toFixed(2)}x / +${baseDiag.changePct.toFixed(2)}%`, 5, '放量實體紅 K 上攻、買盤動能強');
      vpParts.push(`放量上攻(量比 ${vr.toFixed(2)}x)`);
    } else if (vr >= 1.15 && baseDiag.changePct >= 0.5 && shape.isBull) {
      vpDelta += 3;
      addFactor('量價面', '量能比 × K線型態', `量比 ${vr.toFixed(2)}x / +${baseDiag.changePct.toFixed(2)}%`, 3, '溫和放量收紅，買盤承接正向');
      vpParts.push(`溫和放量收紅(量比 ${vr.toFixed(2)}x)`);
    } else if (isLongLower && (!ma20 || close >= ma20 * 0.985)) {
      vpDelta += 3;
      addFactor('量價面', '量能比 × K線型態', `下影 ${(shape.lowerRatio * 100).toFixed(0)}% / 振幅 ${shape.ampPct.toFixed(1)}%`, 3, '支撐區長下影線低接買盤進場');
      vpParts.push('長下影線承接');
    } else if (vr <= 0.8 && baseDiag.changePct < 0 && (!ma20 || close >= ma20)) {
      vpDelta += 2;
      addFactor('量價面', '量能比 × 漲跌幅', `量比 ${vr.toFixed(2)}x / ${baseDiag.changePct.toFixed(2)}%`, 2, '量縮回測守支撐、惜售換手');
      vpParts.push('量縮守撐');
    } else if (vr <= 0.75 && baseDiag.changePct > 0.5 && ma20 && close < ma20) {
      if (holdsMa10 || hasPositiveChipSupport) {
        addFactor('量價面', '量能比 × 漲跌幅', `量比 ${vr.toFixed(2)}x / +${baseDiag.changePct.toFixed(2)}%`, 0, '量縮沉澱後反彈守短均，惟挑戰上檔壓力仍待補量');
        vpParts.push(`量縮沉澱(量比 ${vr.toFixed(2)}x)`);
      } else {
        vpDelta -= 2;
        addFactor('量價面', '量能比 × 漲跌幅', `量比 ${vr.toFixed(2)}x / +${baseDiag.changePct.toFixed(2)}%`, -2, '短均下方無量弱勢反彈（追價意願薄弱）');
        vpParts.push('弱勢無量反彈');
      }
    } else {
      addFactor('量價面', '量能比 (當日/5日均量)', `${vr.toFixed(2)}x`, 0, '量價呈溫和整理');
      vpParts.push(`量比 ${vr.toFixed(2)}x`);
    }
  }

  // 近 20 日箱型突破／築底支撐／跌破
  if (baseCandles.length >= 20) {
    const prev19 = baseCandles.slice(-20, -1);
    const prevHigh19 = Math.max(...prev19.map((b) => b.high));
    const prevLow19 = Math.min(...prev19.map((b) => b.low));
    const recent5Low = Math.min(...baseCandles.slice(-5).map((b) => b.low));
    const boxPos = prevHigh19 > prevLow19 ? (close - prevLow19) / (prevHigh19 - prevLow19) : 0.5;
    if (close > prevHigh19) {
      if (vr !== null && vr >= 1.15) {
        vpDelta += 4;
        addFactor('量價面', '近 20 日箱型突破', `收 ${close.toFixed(2)} > 前高 ${prevHigh19.toFixed(2)}`, 4, '帶量突破近 20 日高點確認轉強');
        vpParts.push('帶量突破20日高');
      } else if (vr !== null && vr < 0.9) {
        vpDelta -= 1;
        addFactor('量價面', '近 20 日箱型突破', `收 ${close.toFixed(2)} (量比 ${vr.toFixed(2)}x)`, -1, '無量創高留意量價背離');
        vpParts.push('無量創高背離');
      }
    } else if (close < prevLow19) {
      vpDelta -= 4;
      addFactor('量價面', '近 20 日箱型跌破', `收 ${close.toFixed(2)} < 前低 ${prevLow19.toFixed(2)}`, -4, '跌破近 20 日低點（箱型破底警戒）');
      vpParts.push('破20日低點');
    } else if (ma20 && close < ma20 && holdsMa10 && recent5Low > prevLow19 * 1.01 && boxPos >= 0.45) {
      vpDelta += 1;
      addFactor('量價面', '近 20 日箱型築底', `前低 ${roundTwPrice(prevLow19, tickOpts)} 有守 / 低點墊高`, 1, '底部支撐不破且短線低點墊高，區間震盪整理');
      vpParts.push(`守箱底${roundTwPrice(prevLow19, tickOpts)}`);
    }
  }

  if (!appliedOverheatBoll && baseDiag.pos52Pct >= 88 && baseDiag.bias20Pct !== null && baseDiag.bias20Pct > 10) {
    vpDelta -= 3;
    addFactor('量價面', '高檔乖離風險', `52W ${baseDiag.pos52Pct.toFixed(0)}% / 乖離 +${baseDiag.bias20Pct.toFixed(1)}%`, -3, '位於高檔區且正乖離 > 10%，慎防震盪');
    vpParts.push('正乖離偏高');
  }
  const vpStatus = vpDelta >= 3 ? 'bull' : vpDelta <= -3 ? 'bear' : 'neutral';

  // 3. 籌碼面（固定以日線 baseCandles 近 5 日成交量計算法人佔量比 + 連買連賣與單日轉折）
  let chipDelta = 0;
  const chipParts = [];
  const last5Bars = baseCandles.slice(-5);
  const sumVol5Lots = last5Bars.reduce((s, b) => s + ((Number(b.volume) || 0) / 1000), 0);

  if (baseDiag.inst5d) {
    const netLots = baseDiag.inst5d.totalLots || 0;
    const ratioPct = sumVol5Lots > 0 ? (netLots / sumVol5Lots) * 100 : null;
    if (ratioPct !== null) {
      let d = 0;
      let rule = '法人買賣對成交量影響中性';
      if (ratioPct >= 8) { d = 8; rule = '近 5 日法人淨買超佔成交量 ≥ 8%（強吸籌）'; }
      else if (ratioPct >= 2) { d = 4; rule = '近 5 日法人淨買超佔成交量 2%～8%'; }
      else if (ratioPct >= 0.8) { d = 2; rule = '近 5 日法人溫和淨買超 0.8%～2%'; }
      else if (ratioPct <= -8) { d = -8; rule = '近 5 日法人淨賣超佔成交量 ≥ 8%（明顯調節）'; }
      else if (ratioPct <= -2) { d = -4; rule = '近 5 日法人淨賣超佔成交量 2%～8%'; }
      else if (ratioPct <= -0.8) { d = -2; rule = '近 5 日法人溫和淨賣超 0.8%～2%'; }
      chipDelta += d;
      addFactor('籌碼面', '三大法人 5 日淨買賣佔量比', `${netLots >= 0 ? '+' : ''}${Math.round(netLots)} 張 (${ratioPct >= 0 ? '+' : ''}${ratioPct.toFixed(1)}%)`, d, rule);
      chipParts.push(`三大法人近5日淨${netLots >= 0 ? '+' : ''}${Math.round(netLots)}張(佔量${ratioPct >= 0 ? '+' : ''}${ratioPct.toFixed(1)}%)`);
    } else {
      const d = netLots >= 1000 ? 5 : netLots <= -1000 ? -5 : 0;
      chipDelta += d;
      addFactor('籌碼面', '三大法人 5 日淨買賣', `${netLots >= 0 ? '+' : ''}${Math.round(netLots)} 張`, d, '法人 5 日買賣超方向');
      chipParts.push(`三大法人近5日${netLots >= 0 ? '+' : ''}${Math.round(netLots)}張`);
    }

    // 連續買賣天數與末日轉折（優先讀 instRows 逐日明細）
    if (instList.length >= 2) {
      const fStreak = calcStreak(instList, 'foreign');
      const tStreak = calcStreak(instList, 'trust');
      if (fStreak >= 3 && tStreak >= 3) {
        chipDelta += 4;
        addFactor('籌碼面', '外資＋投信連續同買', `外資連${fStreak}買 / 投信連${tStreak}買`, 4, '土洋連續同步買超、籌碼高度安定');
        chipParts.push(`土洋連買`);
      } else if (fStreak <= -3 && tStreak <= -3) {
        chipDelta -= 4;
        addFactor('籌碼面', '外資＋投信連續同賣', `外資連${Math.abs(fStreak)}賣 / 投信連${Math.abs(tStreak)}賣`, -4, '土洋同步連續調節、賣壓沉重');
        chipParts.push(`土洋連賣`);
      } else if (tStreak >= 3) {
        chipDelta += 3;
        addFactor('籌碼面', '投信連續認養買超', `連 ${tStreak} 買`, 3, '內資投信連續卡位買超');
        chipParts.push(`投信連${tStreak}買`);
      } else if (tStreak <= -3) {
        chipDelta -= 3;
        addFactor('籌碼面', '投信連續結帳賣超', `連 ${Math.abs(tStreak)} 賣`, -3, '投信連續調節留意作帳賣壓');
        chipParts.push(`投信連${Math.abs(tStreak)}賣`);
      } else if (fStreak >= 3) {
        chipDelta += 2;
        addFactor('籌碼面', '外資連續買超', `連 ${fStreak} 買`, 2, '外資連續站在買方');
        chipParts.push(`外資連${fStreak}買`);
      } else if (fStreak <= -3) {
        chipDelta -= 2;
        addFactor('籌碼面', '外資連續賣超', `連 ${Math.abs(fStreak)} 賣`, -2, '外資連續提款調節');
        chipParts.push(`外資連${Math.abs(fStreak)}賣`);
      } else if (baseDiag.inst5d.foreignLots > 0 && baseDiag.inst5d.trustLots > 0) {
        chipDelta += 2;
        addFactor('籌碼面', '外資＋投信同買', `外資+${Math.round(baseDiag.inst5d.foreignLots)} / 投信+${Math.round(baseDiag.inst5d.trustLots)}`, 2, '土洋法人同步站在買方');
        chipParts.push('外資投信同買');
      } else if (baseDiag.inst5d.foreignLots < 0 && baseDiag.inst5d.trustLots < 0) {
        chipDelta -= 2;
        addFactor('籌碼面', '外資＋投信同賣', `外資${Math.round(baseDiag.inst5d.foreignLots)} / 投信${Math.round(baseDiag.inst5d.trustLots)}`, -2, '土洋法人同步調節');
      }

      // 最新單日反手轉折或三大法人同步回補偵測
      const recent5Inst = instList.slice(-5);
      if (recent5Inst.length >= 3) {
        const lastDay = recent5Inst[recent5Inst.length - 1];
        const prevDay = recent5Inst[recent5Inst.length - 2];
        const prevDaysSum = recent5Inst.slice(0, -1).reduce((s, r) => s + (Number(r.total) || 0), 0);
        const lastTotal = Number(lastDay.total) || 0;
        const prevTotal = Number(prevDay?.total) || 0;
        const avgVol5Lots = sumVol5Lots / Math.max(1, last5Bars.length);
        const lastDayVolLots = Math.max(1, (Number(curBar?.volume) || 0) / 1000);
        const lastDaySharePct = (lastTotal / lastDayVolLots) * 100;
        const all3BuyToday = Number(lastDay.foreign) > 0 && Number(lastDay.trust) > 0 && Number(lastDay.dealer) > 0;
        const flipThreshold = Math.max(300, avgVol5Lots * 0.05);

        if (prevDaysSum > 0 && lastTotal <= -flipThreshold) {
          chipDelta -= 3;
          addFactor('籌碼面', '最新單日法人反手賣超', `當日 ${Math.round(lastTotal)} 張（前${recent5Inst.length - 1}日+${Math.round(prevDaysSum)}）`, -3, '前幾日買超但最新 1 日反手大賣（籌碼鬆動警訊）');
          chipParts.push('法人末日反手大賣');
        } else if ((prevDaysSum < 0 || prevTotal < 0) && (lastTotal >= flipThreshold || (all3BuyToday && lastDaySharePct >= 8))) {
          const d = all3BuyToday && lastDaySharePct >= 12 ? 3 : 2;
          chipDelta += d;
          addFactor(
            '籌碼面',
            all3BuyToday ? '最新單日三大法人同步轉買' : '最新單日法人轉賣為買',
            `當日 +${Math.round(lastTotal)} 張（佔當日量 ${lastDaySharePct.toFixed(1)}%）`,
            d,
            all3BuyToday ? '調節後最新交易日外資、投信、自營商同步轉買回補' : '前日調節後最新 1 日轉為顯著回補'
          );
          chipParts.push(all3BuyToday ? `末日三法人同步轉買(+${Math.round(lastTotal)}張)` : '法人末日轉買');
        } else if (Math.abs(fStreak) < 3 && Math.abs(tStreak) < 3 && all3BuyToday && lastDaySharePct >= 12) {
          chipDelta += 2;
          addFactor('籌碼面', '最新單日三大法人同步買超', `當日 +${Math.round(lastTotal)} 張（佔量 ${lastDaySharePct.toFixed(1)}%）`, 2, '最新交易日三大法人同步站在買方');
          chipParts.push(`末日三法人同買(+${Math.round(lastTotal)}張)`);
        }
      }
    } else if (baseDiag.inst5d.foreignLots > 0 && baseDiag.inst5d.trustLots > 0) {
      chipDelta += 2;
      addFactor('籌碼面', '外資＋投信同買', `外資+${Math.round(baseDiag.inst5d.foreignLots)} / 投信+${Math.round(baseDiag.inst5d.trustLots)}`, 2, '土洋法人同步站在買方');
      chipParts.push('外資投信同買');
    } else if (baseDiag.inst5d.foreignLots < 0 && baseDiag.inst5d.trustLots < 0) {
      chipDelta -= 2;
      addFactor('籌碼面', '外資＋投信同賣', `外資${Math.round(baseDiag.inst5d.foreignLots)} / 投信${Math.round(baseDiag.inst5d.trustLots)}`, -2, '土洋法人同步調節');
    }
  } else {
    addFactor('籌碼面', '三大法人明細', '無近期資料', 0, '尚未取得法人買賣明細（不加扣分）');
    chipParts.push('暫無三大法人資料');
  }
  const chipStatus = chipDelta >= 4 ? 'bull' : chipDelta <= -4 ? 'bear' : 'neutral';

  score = Math.max(0, Math.min(100, Math.round(score)));
  const stance = score >= 72 ? '偏多積極' : score >= 60 ? '偏多震盪' : score > 40 ? '中性觀望' : '偏空警戒';

  // 4. 真實結構錨點分流定價（10MA/月線/季線/布林上下軌/20日箱底與前高 ＋ 台股標準 Tick Size）
  const slice5 = baseCandles.slice(-5);
  const slice10 = baseCandles.slice(-10);
  const slice20 = baseCandles.slice(-20);
  const slice60 = baseCandles.slice(-60);
  const low5 = Math.min(...slice5.map((b) => b.low));
  const high10 = Math.max(...slice10.map((b) => b.high));
  const low20 = Math.min(...slice20.map((b) => b.low));
  const low60 = Math.min(...slice60.map((b) => b.low));
  const high20 = Math.max(...slice20.map((b) => b.high));
  const high60 = Math.max(...slice60.map((b) => b.high));
  const boxHeight20 = Math.max(atr, high20 - low20);

  let pbHighRaw;
  let pbLowRaw;
  let stopRaw;
  let breakoutRaw;
  let tp1Raw;
  let tp2Raw;

  if (score >= 60) {
    const overheated = baseDiag.bias20Pct !== null && baseDiag.bias20Pct > 8;
    const supPool = (overheated ? [ma10, ma20] : [ma5, ma10, ma20]).filter(
      (v) => Number.isFinite(v) && v >= close - atr * 1.25 && v <= close * 0.996
    );
    const pbAnchor = supPool.length > 0 ? Math.max(...supPool) : close - atr * (overheated ? 0.5 : 0.35);
    pbHighRaw = Math.min(close * 0.996, Math.max(close * 0.91, pbAnchor));
    const lowerPool = [ma10, ma20, low5].filter(
      (v) => Number.isFinite(v) && v >= pbHighRaw - atr * 1.1 && v <= pbHighRaw - atr * 0.2
    );
    pbLowRaw = lowerPool.length > 0 ? Math.max(...lowerPool) : Math.max(pbHighRaw * 0.95, pbHighRaw - atr * 0.75);

    const floorPool = [low20, ma20, ma60, bollLower].filter(
      (v) => Number.isFinite(v) && v > 0 && v < pbLowRaw * 0.99 && v >= pbLowRaw - atr * 1.8
    );
    stopRaw =
      floorPool.length > 0
        ? Math.max(pbLowRaw * 0.88, Math.min(...floorPool) - Math.max(close * 0.004, atr * 0.18))
        : Math.min(pbLowRaw * 0.965, Math.max(pbLowRaw * 0.88, pbLowRaw - atr * 1.0));

    breakoutRaw = high20 > close * 1.008 && high20 <= close * 1.12 ? high20 : Math.max(close * 1.015, close + atr * 0.55);
    const riskUnit = Math.max(atr, pbHighRaw - stopRaw);
    const overheadPool = [ma60, bollUpper, ma120, ma240, high60]
      .filter((v) => Number.isFinite(v) && v >= Math.max(close, breakoutRaw) + atr * 0.45 && v <= close * 1.22)
      .sort((a, b) => a - b);
    tp1Raw = overheadPool[0] || Math.max(close + atr * 1.5, breakoutRaw * 1.02, pbHighRaw + riskUnit * 1.5);
    const measured = high20 + boxHeight20;
    const tp2Pool = [...overheadPool, measured]
      .filter((v) => Number.isFinite(v) && v >= tp1Raw + Math.max(atr * 0.75, tp1Raw * 0.03) && v <= close * 1.32)
      .sort((a, b) => a - b);
    tp2Raw = tp2Pool.length > 0 ? tp2Pool[tp2Pool.length - 1] : Math.max(tp1Raw * 1.055, pbHighRaw + riskUnit * 2.5);
  } else if (score > 40) {
    // 中性觀望／築底與箱型整理：對齊 10MA、近 5 日回測低點、20 日箱底／布林下軌、近 20 日前高與 60MA/120MA
    if (holdsMa10) {
      pbHighRaw = Math.min(close * 0.992, Math.max(close - atr * 1.0, Math.min(ma10 * 1.005, close - atr * 0.25)));
      const low5Anchor = low5 < pbHighRaw - atr * 0.15 && low5 >= low20 ? low5 * 0.995 : pbHighRaw - atr * 0.65;
      pbLowRaw = Math.max(low20 * 1.005, Math.min(pbHighRaw - atr * 0.25, low5Anchor));
    } else {
      const boxFloor = Math.max(low20, bollLower && bollLower > low20 * 0.97 ? bollLower : low20);
      pbLowRaw = Math.max(close * 0.90, Math.min(close * 0.965, boxFloor * 1.003));
      pbHighRaw = Math.min(close * 0.985, Math.max(pbLowRaw + atr * 0.3, Math.min(ma10 || close * 0.98, pbLowRaw + atr * 0.65)));
    }

    const floorCands = [low20, bollLower, ma60].filter(
      (v) => Number.isFinite(v) && v > 0 && v < pbLowRaw * 0.995 && v >= close * 0.86
    );
    stopRaw =
      floorCands.length > 0
        ? Math.min(...floorCands) - Math.max(close * 0.004, atr * 0.15)
        : Math.min(pbLowRaw * 0.965, Math.max(low60 || pbLowRaw * 0.9, pbLowRaw - atr * 0.95));

    const ceilMin = Math.max(close * 1.012, ma20 && ma20 > close ? ma20 * 1.003 : 0);
    const swingCeils = [high10, high20]
      .filter((v) => Number.isFinite(v) && v >= ceilMin && v <= close * 1.12)
      .sort((a, b) => a - b);
    breakoutRaw = swingCeils[0] || Math.max(ceilMin, close + atr * 0.75);

    const overheadCands = [ma60, bollUpper, ma120, ma240, high60]
      .filter((v) => Number.isFinite(v) && v >= breakoutRaw + atr * 0.45 && v <= close * 1.25)
      .sort((a, b) => a - b);
    tp1Raw = overheadCands[0] || Math.max(breakoutRaw * 1.025, breakoutRaw + atr * 1.1);
    const boxMeasured = high20 + boxHeight20;
    const tp2Cands = [...overheadCands, boxMeasured]
      .filter((v) => Number.isFinite(v) && v >= tp1Raw + Math.max(atr * 0.75, tp1Raw * 0.03) && v <= tp1Raw * 1.16)
      .sort((a, b) => a - b);
    tp2Raw = tp2Cands.length > 0 ? tp2Cands[tp2Cands.length - 1] : Math.max(tp1Raw * 1.055, tp1Raw + atr * 1.4);
  } else {
    // 偏空警戒：退守近 20 日低點／布林下軌觀察區，上檔為站回短中期均線確認價與反彈減碼壓力區
    const floorRefs = [low20, bollLower].filter(
      (v) => Number.isFinite(v) && v > 0 && v < close * 0.988 && v >= close * 0.90
    );
    pbHighRaw = floorRefs.length > 0 ? Math.min(close * 0.975, Math.max(...floorRefs)) : Math.max(close * 0.92, close - atr * 0.65);
    pbLowRaw = Math.max(pbHighRaw * 0.955, pbHighRaw - atr * 0.7);
    stopRaw = Math.min(pbLowRaw * 0.965, Math.max(pbLowRaw * 0.92, pbLowRaw - atr * 0.8));

    const reclaimCands = [ma10, ma20, high10]
      .filter((v) => Number.isFinite(v) && v >= close * 1.015 && v <= close * 1.12)
      .sort((a, b) => a - b);
    breakoutRaw = reclaimCands[0] || Math.max(close * 1.025, close + atr * 0.8);

    const resCands = [ma20, ma60, high20, bollUpper]
      .filter((v) => Number.isFinite(v) && v >= breakoutRaw + atr * 0.4 && v <= close * 1.25)
      .sort((a, b) => a - b);
    tp1Raw = resCands[0] || Math.max(breakoutRaw * 1.02, close + atr * 1.5);
    tp2Raw = resCands.find((v) => v >= tp1Raw + atr * 0.7) || Math.max(tp1Raw * 1.055, tp1Raw + atr * 1.4);
  }

  let pullbackHigh = roundTwPrice(pbHighRaw, tickOpts);
  let pullbackLow = roundTwPrice(pbLowRaw, tickOpts);
  if (pullbackLow > pullbackHigh) pullbackLow = pullbackHigh;

  let stopLossPrice = roundTwPrice(stopRaw, tickOpts);
  if (stopLossPrice >= pullbackLow) {
    stopLossPrice = Math.min(stepTwTick(pullbackLow, -1, tickOpts), roundTwPrice(pullbackLow * 0.96, tickOpts));
    if (stopLossPrice >= pullbackLow) stopLossPrice = stepTwTick(pullbackLow, -1, tickOpts);
  }

  let breakoutPrice = roundTwPrice(breakoutRaw, tickOpts);
  if (breakoutPrice <= pullbackHigh) breakoutPrice = stepTwTick(pullbackHigh, 1, tickOpts);

  let takeProfit1 = roundTwPrice(tp1Raw, tickOpts);
  if (takeProfit1 <= pullbackHigh) {
    takeProfit1 = Math.max(stepTwTick(pullbackHigh, 1, tickOpts), roundTwPrice(pullbackHigh * 1.06, tickOpts));
  }
  let takeProfit2 = roundTwPrice(tp2Raw, tickOpts);
  if (takeProfit2 <= takeProfit1) {
    takeProfit2 = Math.max(stepTwTick(takeProfit1, 1, tickOpts), roundTwPrice(takeProfit1 * 1.06, tickOpts));
  }

  let holdLine = '';
  let holdAction = '';
  if (holding && holding.shares > 0 && holding.avgCost > 0) {
    const bufPct = ((close - holding.avgCost) / holding.avgCost) * 100;
    holdLine = `（對照本機持股 ${holding.shares} 股、均價 ${holding.avgCost.toFixed(2)} 元，目前緩衝 ${bufPct >= 0 ? '+' : ''}${bufPct.toFixed(2)}%）`;
    if (bufPct >= 30) {
      holdAction = ` 持股應對：既有部位具深厚成本安全墊（+${bufPct.toFixed(1)}%），操作應以保護獲利為優先；未有效跌破關鍵防守價 ${stopLossPrice} 前可續抱觀察突破力道，反彈遇上檔壓力區再視量能調節。`;
    } else if (score <= 40) {
      holdAction = bufPct < 0 ? ' 持股應對：處套牢區且趨勢偏空，反彈壓力區宜分批減碼降風險、忌盲目攤平。' : ' 持股應對：建議設好移動停利，跌破防守價先行鎖利。';
    } else if (score >= 65 && bufPct >= 10) {
      holdAction = ' 持股應對：帳面獲利緩衝充足，可沿月線移動停利續抱波段。';
    } else if (bufPct < -8) {
      holdAction = ' 持股應對：留意均價解套壓力，站穩轉強價前勿急著加碼。';
    } else {
      holdAction = ' 持股應對：維持成本區紀律防守，依量價變化調整部位。';
    }
  }

  let rationale;
  if (score >= 60) {
    const overheatHint = baseDiag.bias20Pct !== null && baseDiag.bias20Pct > 8 ? '（正乖離偏高，切忌追高，優先等待回測）' : '';
    rationale = `本機依日線 ATR(${atr.toFixed(2)}) 與均線／箱型推算：偏多格局下建議拉回 ${pullbackLow}～${pullbackHigh} 支撐區分批承接${overheatHint}，帶量突破前高 ${breakoutPrice} 再行加碼；分批停利看 ${takeProfit1} / ${takeProfit2}，跌破 ${stopLossPrice} 嚴守紀律停損。${holdAction}`;
  } else if (score > 40) {
    const anchorDesc = holdsMa10
      ? `短線守穩 10MA(${ma10.toFixed(1)}) 與近 20 日底部(${roundTwPrice(low20, tickOpts)})支撐，惟上檔仍受中長期均線與前高反壓，現價不宜追高`
      : '目前處於區間震盪整理、尚未明確表態';
    rationale = `本機依結構支撐與日線 ATR(${atr.toFixed(2)}) 推算：${anchorDesc}；若回測 ${pullbackLow}～${pullbackHigh} 量縮守穩可小量分批承接，須帶量突破 ${breakoutPrice} 才確認波段轉強；上檔壓力／停利看 ${takeProfit1} / ${takeProfit2}，若收盤有效跌破箱底防守價 ${stopLossPrice} 則嚴格執行減碼或停損。${holdAction}`;
  } else {
    const weakTargetTxt = chipDelta > 0 ? '技術均線結構偏空壓制（雖有法人低接買盤仍須防破底）' : '目前均線與籌碼結構同步偏空';
    rationale = `本機依日線 ATR(${atr.toFixed(2)}) 警示：${weakTargetTxt}，空手切忌貿然接刀！${pullbackLow}～${pullbackHigh} 僅作為下檔止穩觀察區；須帶量站回 ${breakoutPrice} 確認止跌轉強，反彈壓力減碼看 ${takeProfit1} / ${takeProfit2}，跌破 ${stopLossPrice} 嚴格執行風控停損。${holdAction}`;
  }

  const tfNote = hasValidDailyOverride ? `（目前檢視 ${tf} K，快診基準已自動對齊日線以避免稀釋法人佔量比）` : '';
  const multiH = calcMultiHorizonMetrics(baseCandles, baseInd, instRows, { kind: 'tech' });

  return {
    decision: {
      stance,
      score,
      summary: `${stockCode} ${stockName} 本機量化評分 ${score} 分（${stance}）。${techParts.join('、') || '技術面整理中'}；${chipParts.join('、')}。${holdLine}${tfNote}`,
      resonance: {
        technical: { status: techStatus, note: techParts.join('；') || '均線與指標中性整理' },
        volumePrice: { status: vpStatus, note: vpParts.join('；') || '量價表現溫和' },
        chips: { status: chipStatus, note: chipParts.join('；') || '籌碼面中性' },
      },
      horizons: multiH.horizons,
      plan: {
        pullbackLow,
        pullbackHigh,
        breakoutPrice,
        takeProfit1,
        takeProfit2,
        stopLossPrice,
        rationale,
      },
      breakdown,
      methodology:
        Array.isArray(strategyResults) && strategyResults.length > 0
          ? '從基準 50 分出發，依日線月/季線位階與斜率、長期均線、均線排列、MACD 零軸動能、KD 位階鈍化、布林通道/RSI、量價 K 棒型態與 20 日箱型、三大法人 5 日佔量比/連買連賣/末日反轉，以及中性解析後之策略掃描訊號逐項加減分；價位依台股標準升降檔位 (Tick Size) 與多空情境推算。'
          : '從基準 50 分出發，依日線月/季線位階與斜率、長期均線、均線排列、MACD 零軸動能、KD 位階鈍化、布林通道/RSI、量價 K 棒型態與 20 日箱型、三大法人 5 日佔量比/連買連賣/末日反轉逐項加減分；價位依台股標準升降檔位 (Tick Size) 與多空情境推算。',
    },
    modelTag: '本機技術快診（免 Key）',
    updatedAt: todayLocalISO(),
    isLocalDiag: true,
  };
}

function detectEtfSubtype(code, name, industry) {
  const txt = `${code || ''} ${name || ''} ${industry || ''}`;
  // 優先排除槓桿／反向（避免 00680L 元大美債20正2 被債券關鍵字誤判）
  if (/正\s*2|反\s*1|槓桿|反向|\b00\d{3,4}[LR]\b/i.test(txt)) return 'leveraged';
  if (/債|美債|公債|投資級|非投等|\b00\d{3,4}[BD]\b/i.test(txt)) return 'bond';
  if (/高股息|高息|優息|填息|息利/.test(txt)) return 'dividend';
  return 'equity';
}

export function diagnoseFundamentalLocal(ctx) {
  const { stockCode, stockName, industry, isEtf, closePrice, revRows, finRows, diag, instRows } = ctx || {};
  const etfMode = Boolean(isEtf || isEtfSymbol(stockCode, industry));
  const close = Number(closePrice) || diag?.close || 0;
  const tickOpts = { isEtf: etfMode };
  const posStr = diag?.pos52Pct !== undefined && diag?.pos52Pct !== null ? `${diag.pos52Pct.toFixed(1)}%` : '--';
  const b20Str = diag?.bias20Pct !== null && diag?.bias20Pct !== undefined ? `${diag.bias20Pct >= 0 ? '+' : ''}${diag.bias20Pct.toFixed(2)}%` : '--';
  const b60Str = diag?.bias60Pct !== null && diag?.bias60Pct !== undefined ? `${diag.bias60Pct >= 0 ? '+' : ''}${diag.bias60Pct.toFixed(2)}%` : '--';

  const instList = Array.isArray(instRows) ? instRows : [];
  const instTotal = diag?.inst5d ? Math.round(diag.inst5d.totalLots || 0) : null;
  const fStreak = calcStreak(instList, 'foreign');
  const tStreak = calcStreak(instList, 'trust');
  const streakNote =
    fStreak >= 3 && tStreak >= 3
      ? `（外資連${fStreak}買、投信連${tStreak}買）`
      : tStreak >= 3
        ? `（投信連${tStreak}買）`
        : fStreak >= 3
          ? `（外資連${fStreak}買）`
          : fStreak <= -3 && tStreak <= -3
            ? `（外資連${Math.abs(fStreak)}賣、投信連${Math.abs(tStreak)}賣）`
            : fStreak <= -3
              ? `（外資連${Math.abs(fStreak)}賣）`
              : '';
  const instTxt = instTotal !== null
    ? `近 5 日三大法人合計 ${instTotal >= 0 ? '+' : ''}${instTotal.toLocaleString('zh-TW')} 張${streakNote}`
    : '暫無三大法人近 5 日明細';

  if (etfMode) {
    const sub = detectEtfSubtype(stockCode, stockName, industry);
    const subLabel =
      sub === 'bond'
        ? '債券型 ETF'
        : sub === 'dividend'
          ? '高股息 ETF'
          : sub === 'leveraged'
            ? '槓桿／反向 ETF'
            : '市值／主題型 ETF';
    const upMult = sub === 'bond' ? 1.07 : sub === 'leveraged' ? 1.18 : sub === 'dividend' ? 1.10 : 1.14;
    const stopFloor = sub === 'bond' ? 0.94 : sub === 'leveraged' ? 0.85 : 0.90;
    const posAdj = diag?.pos52Pct !== undefined && diag?.pos52Pct >= 85 ? -0.025 : diag?.pos52Pct <= 25 ? 0.03 : 0;
    const sugTarget = close > 0 ? roundTwPrice(close * (upMult + posAdj), tickOpts) : null;
    const targetPriceBasis = sugTarget !== null
      ? `基準現價 $${close}｜${subLabel} 基準乘數 ${upMult.toFixed(2)}x${
          posAdj !== 0
            ? `，52 週位階 ${posStr} 調整 ${posAdj > 0 ? '+' : ''}${(posAdj * 100).toFixed(1)}%（合計 ${(upMult + posAdj).toFixed(3)}x）`
            : `（52 週位階 ${posStr}，無位階加減碼）`
        }，按台股檔位取整 → $${sugTarget}`
      : '';
    const maAnchor = diag?.ma60 && diag.ma60 < close ? diag.ma60 * 0.97 : diag?.ma20 && diag.ma20 < close ? diag.ma20 * 0.96 : close * stopFloor;
    const sugStop = close > 0 ? roundTwPrice(Math.min(close * (stopFloor + 0.03), Math.max(close * 0.82, maAnchor)), tickOpts) : null;

    const subThesis =
      sub === 'bond'
        ? '屬債券型 ETF，核心邏輯在於利率下行資本利得與穩定票息收益，留意美債殖利率與新台幣匯率波動。'
        : sub === 'dividend'
          ? '屬高股息型 ETF，核心價值在於現金流殖利率與填息續航力，留意成分股除息前後換股成本。'
          : sub === 'leveraged'
            ? '屬槓桿／反向型交易工具 ETF，具複利耗損特性，僅適合短線波段操作、不宜長期抱單。'
            : '適合作為追蹤一籃子指數／主題之波段或定期配置標的。';

    const etfShortTarget = close > 0 ? roundTwPrice(close * (1 + (upMult - 1) * 0.55), tickOpts) : null;
    const etfLongTarget = close > 0 ? roundTwPrice(close * (1 + (upMult + posAdj - 1) * 1.65), tickOpts) : null;
    const etfShortBias = diag?.bias20Pct !== null && diag?.bias20Pct > 0.5 ? 'bull' : diag?.bias20Pct !== null && diag?.bias20Pct < -2 ? 'bear' : 'neutral';
    const etfMedBias = diag?.bias60Pct !== null && diag?.bias60Pct > 0 ? 'bull' : diag?.bias60Pct !== null && diag?.bias60Pct < -3 ? 'bear' : 'neutral';
    const etfLongBias = sub === 'leveraged' ? 'neutral' : 'bull';

    return {
      outlookObj: {
        thesis: `【本機資料彙整】${stockCode} ${stockName} 屬「${industry || 'ETF'}」商品，現價 ${close || '--'} 元，52 週位階位於 ${posStr}。${subThesis}（實際選股規則與內扣費用請點上方「證交所 ETF e添富」與「MoneyDJ ETF」核對）。`,
        outlook: `目前技術乖離為 20MA ${b20Str}、60MA ${b60Str}；${instTxt}。ETF 表現取決於前十大成分股產業景氣循環與殖利率／折溢價結構，建議同步追蹤籌碼延續性與權重調整日期。`,
        catalysts: sub === 'bond'
          ? `1. 聯準會降息預期升溫與美債殖利率回落。\n2. 配息率維持穩定且匯兌壓力趨緩。\n3. 三大法人連續回補（${instTxt}）。`
          : `1. 前十大權值成分股營收／法說上修動能。\n2. 配息公告殖利率與填息速度。\n3. 三大法人連續買超（${instTxt}）與成交量溫和放大。`,
        risks: `1. 成分產業集中度高、單一權值股或利率匯率波動風險。\n2. 市價與淨值（NAV）大幅溢價時追高風險。\n3. 技術面若帶量跌破季線防守位須控管部位水位。`,
        suggestedTargetPrice: sugTarget,
        suggestedStopLoss: sugStop,
        targetPriceBasis,
        horizons: {
          short: { bias: etfShortBias, timeframe: '1~3個月', summary: `20MA 乖離 ${b20Str}，${instTxt}`, keyLevel: etfShortTarget ? `短目標 $${etfShortTarget}` : '--' },
          medium: { bias: etfMedBias, timeframe: '2~4季', summary: `60MA 乖離 ${b60Str}，52週位階 ${posStr}`, keyLevel: sugTarget ? `中目標 $${sugTarget}` : '--' },
          long: { bias: etfLongBias, timeframe: '1~3年+', summary: sub === 'bond' ? '著眼票息收益與利率循環配置價值' : sub === 'leveraged' ? '槓反具複利耗損，僅建議短線交易' : '著眼長期指數成長與配息再投入', keyLevel: etfLongTarget ? `長目標 $${etfLongTarget}` : '--' },
        },
        horizonTargets: sugTarget !== null ? {
          short: { price: etfShortTarget, basis: `${subLabel}短期(1~3個月)動能推算（${upMult.toFixed(2)}x 增幅之 55%）→ $${etfShortTarget}` },
          medium: { price: sugTarget, basis: targetPriceBasis },
          long: { price: etfLongTarget, basis: `${subLabel}長期(1~3年+)配置推算（中線增幅 1.65x）→ $${etfLongTarget}` },
        } : null,
      },
      modelTag: '本機資料彙整（免 Key）',
      updatedAt: todayLocalISO(),
      isLocalDiag: true,
    };
  }

  const fp = computeFundamentalProfile(revRows, finRows, close);
  const revLine = fp.rLast
    ? `最新月營收 (${fp.rLast.ym}) ${fp.rLast.revenue} 億元，YoY ${fp.rLast.yoyPct !== null ? (fp.rLast.yoyPct >= 0 ? '+' : '') + fp.rLast.yoyPct.toFixed(1) + '%' : '--'}、MoM ${fp.rLast.momPct !== null ? (fp.rLast.momPct >= 0 ? '+' : '') + fp.rLast.momPct.toFixed(1) + '%' : '--'}${fp.all3PosYoy ? '（連續 3 個月正年增）' : fp.all3NegYoy ? '（連續 3 個月年減）' : ''}`
    : '尚無月營收資料';

  let peStr = '--';
  if (fp.pe !== null) {
    peStr = `${fp.pe.toFixed(1)}x（${fp.epsIsAnnualized ? '年化' : 'TTM'} EPS ${fp.ttmEps.toFixed(2)} 元）`;
  } else if (fp.ttmEps !== null && fp.ttmEps <= 0) {
    peStr = `不適用（${fp.epsIsAnnualized ? '年化' : 'TTM'} EPS ${fp.ttmEps.toFixed(2)} 元）`;
  }

  const qLine = fp.q0
    ? `最新單季 (${fp.q0.period}) 營收 ${fp.q0.revenue} 億、毛利率 ${fp.q0.grossMargin ?? '--'}%、營益率 ${fp.q0.operatingMargin ?? '--'}%、淨利率 ${fp.q0.netMargin ?? '--'}%、EPS ${fp.q0.eps ?? '--'} 元（本益比 ${peStr}）`
    : '尚無季度財報資料';

  // 動態推算合理目標價（不再寫死 close * 1.15）
  let sugTarget = null;
  let sugStop = null;
  let targetPriceBasis = '';
  if (close > 0) {
    const tierMult =
      fp.tier === 'high_growth' ? 1.24
      : fp.tier === 'steady' ? 1.16
      : fp.tier === 'headwind' ? 1.07
      : 1.11;
    const technicalTarget = close * tierMult;
    const valTarget = fp.ttmEps !== null && fp.ttmEps > 0 ? fp.ttmEps * fp.fairPeMid : null;
    const usedBlend = Boolean(valTarget && valTarget > close * 1.03 && valTarget < close * 1.55);
    const blendTarget = usedBlend
      ? technicalTarget * 0.55 + valTarget * 0.45
      : technicalTarget;
    sugTarget = roundTwPrice(Math.max(close * 1.04, Math.min(close * 1.45, blendTarget)), tickOpts);

    const stopBasePct = fp.tier === 'headwind' ? 0.94 : fp.tier === 'high_growth' ? 0.90 : 0.92;
    const maAnchor = diag?.ma60 && diag.ma60 < close ? diag.ma60 * 0.97 : diag?.ma20 && diag.ma20 < close ? diag.ma20 * 0.96 : close * (stopBasePct - 0.02);
    sugStop = roundTwPrice(Math.min(close * stopBasePct, Math.max(close * 0.82, maAnchor)), tickOpts);
    if (sugStop >= close) sugStop = stepTwTick(close, -1, tickOpts);
    if (sugTarget <= close) sugTarget = stepTwTick(close, 1, tickOpts);

    const epsLbl = fp.epsIsAnnualized ? '年化' : 'TTM';
    if (usedBlend) {
      targetPriceBasis = `基準現價 $${close}｜基本面 ${fp.grade}（${fp.gradeLabel}）技術目標 ${tierMult.toFixed(2)}x（$${technicalTarget.toFixed(1)}）× 55% ＋ 估值目標（${epsLbl} EPS ${fp.ttmEps.toFixed(2)} × 合理 PE ${fp.fairPeMid.toFixed(1)}x ＝ $${valTarget.toFixed(1)}）× 45% ＝ $${blendTarget.toFixed(1)}，限制區間 +4%～+45% 並按台股檔位取整 → $${sugTarget}`;
    } else {
      const noBlendReason =
        fp.ttmEps === null || fp.ttmEps <= 0
          ? '無正 EPS，未採估值混算'
          : `估值目標 $${valTarget.toFixed(1)}（${epsLbl} EPS ${fp.ttmEps.toFixed(2)} × 合理 PE ${fp.fairPeMid.toFixed(1)}x）超出 +3%～+55% 混合門檻，未採估值混算`;
      targetPriceBasis = `基準現價 $${close}｜基本面 ${fp.grade}（${fp.gradeLabel}）技術目標 ${tierMult.toFixed(2)}x（$${technicalTarget.toFixed(1)}；${noBlendReason}），限制區間 +4%～+45% 並按台股檔位取整 → $${sugTarget}`;
    }
  }

  const tierOutlook =
    fp.tier === 'high_growth'
      ? `基本面評級 **${fp.grade}（${fp.gradeLabel}）**，營收與獲利動能強勁，若後續季報維持三率擴張，具估值上修與波段續攻潛力。`
      : fp.tier === 'steady'
        ? `基本面評級 **${fp.grade}（${fp.gradeLabel}）**，體質穩健，宜關注月營收年增能否維持高檔與法人籌碼續航力。`
        : fp.tier === 'headwind'
          ? `基本面評級 **${fp.grade}（${fp.gradeLabel}）**，營收或獲利面臨逆風，建議保守看待並等待營收 YoY 與毛利率止穩轉折。`
          : `基本面評級 **${fp.grade}（${fp.gradeLabel}）**，處整理／觀察階段，追蹤下季訂單能見度與成本結構變化。`;

  const riskList = [
    `1. 技術位階：現價 52 週位階 ${posStr}（20MA 乖離 ${b20Str}），若正乖離過大須防獲利回吐。`,
    fp.gmYoy !== null && fp.gmYoy <= -2
      ? `2. 毛利率年減警訊：最新季報較去年同期下滑 ${Math.abs(fp.gmYoy).toFixed(2)} ppt，須追蹤報價與產品組合。`
      : fp.gmQoq !== null && fp.gmQoq <= -2
        ? `2. 毛利率季減提醒：最新一季較上季變動 ${fp.gmQoq.toFixed(2)} ppt，留意淡旺季或成本波動。`
        : fp.all3NegYoy
          ? '2. 營收連續 3 個月年減，留意庫存調整與下游客戶需求轉弱。'
          : '2. 留意後續月營收 YoY 是否跌破成長門檻或出現客戶庫存調整。',
    fp.nonOpGap !== null && Math.abs(fp.nonOpGap) >= 7
      ? `3. 獲利品質：淨利率與營益率差距達 ${Math.abs(fp.nonOpGap).toFixed(2)} ppt，防一次性業外波動干擾。`
      : '3. 若帶量跌破月／季線防守價，宜依紀律調整部位。',
  ];

  const catalysts = [
    fp.all3PosYoy
      ? `1. 近 3 個月營收維持正年增${fp.revAccel !== null && fp.revAccel >= 5 ? '且成長加速' : ''}，基本面動能具支撐。`
      : '1. 觀察下月營收能否出現 MoM 與 YoY 同步轉正。',
    instTotal !== null && instTotal > 0
      ? `2. ${instTxt}，法人籌碼偏多。`
      : '2. 觀察外資／投信買盤何時轉為連續淨買超。',
    fp.pe !== null
      ? `3. 目前本益比 ${fp.pe.toFixed(1)}x（動態估值中樞參考 ${fp.fairPeMid.toFixed(1)}x），獲利若上修具重評空間。`
      : '3. 追蹤虧轉盈或新產品放量帶來的評價修復機會。',
  ];

  const shortTarget = close > 0 && sugTarget ? roundTwPrice(close + (sugTarget - close) * 0.55, tickOpts) : null;
  const longTarget = close > 0 && sugTarget ? roundTwPrice(close + (sugTarget - close) * 1.7, tickOpts) : null;
  const shortBias = fp.all3PosYoy || (instTotal !== null && instTotal > 0 && diag?.bias20Pct >= 0) ? 'bull' : fp.all3NegYoy || (diag?.bias20Pct < -4) ? 'bear' : 'neutral';
  const medBias = fp.gmYoy !== null && fp.omYoy !== null && fp.gmYoy > 0 && fp.omYoy > 0 ? 'bull' : fp.gmYoy !== null && fp.gmYoy <= -3 ? 'bear' : 'neutral';
  const longBias = fp.grade === 'A' || fp.grade === 'B+' || fp.grade === 'B' ? 'bull' : fp.grade === 'D' ? 'bear' : 'neutral';

  return {
    outlookObj: {
      thesis: `【本機資料彙整】${stockCode} ${stockName}（產業：${industry || '未分類'}｜體質評級：${fp.grade} ${fp.gradeLabel}），現價 ${close || '--'} 元、52 週位階 ${posStr}。\n• 營運現況：${revLine}。\n• 獲利與估值：${qLine}。`,
      outlook: `${tierOutlook} 目前技術乖離為 20MA ${b20Str}、60MA ${b60Str}；籌碼面 ${instTxt}。建議點擊上方 Goodinfo! / 公開資訊觀測站核對最新法說會展望。`,
      catalysts: catalysts.join('\n'),
      risks: riskList.join('\n'),
      suggestedTargetPrice: sugTarget,
      suggestedStopLoss: sugStop,
      targetPriceBasis,
      horizons: {
        short: { bias: shortBias, timeframe: '1~3個月', summary: revLine, keyLevel: shortTarget ? `短目標 $${shortTarget}` : '--' },
        medium: { bias: medBias, timeframe: '2~4季', summary: `體質評級 ${fp.grade}（${fp.gradeLabel}），${qLine}`, keyLevel: sugTarget ? `中目標 $${sugTarget}` : '--' },
        long: { bias: longBias, timeframe: '1~3年+', summary: tierOutlook.slice(0, 60), keyLevel: longTarget ? `長目標 $${longTarget}` : '--' },
      },
      horizonTargets: sugTarget !== null ? {
        short: { price: shortTarget, basis: `基準現價 $${close}｜短期(1~3個月)動能推算（中期漲幅之 55%），按台股檔位取整 → $${shortTarget}` },
        medium: { price: sugTarget, basis: targetPriceBasis },
        long: { price: longTarget, basis: `基準現價 $${close}｜長期(1~3年+)評價延伸推算（中期漲幅之 1.7x），按台股檔位取整 → $${longTarget}` },
      } : null,
    },
    modelTag: '本機資料彙整（免 Key）',
    updatedAt: todayLocalISO(),
    isLocalDiag: true,
  };
}

const MARKET_NEWS_BULL_RE = /(?:創高|新高|大漲|飆漲|強彈|買超|連買|回補|利多|降息|調升|樂觀|上修|放量走高|資金回流|AI|輝達|法說報喜)/gi;
const MARKET_NEWS_BEAR_RE = /(?:重挫|大跌|暴跌|賣超|連賣|提款|利空|崩跌|通膨|升息|下修|觀望|警報|跌破|修正|衰退|地緣|關稅|匯損)/gi;
const MARKET_NEWS_NEGATE_RE = /(?:無懼|不畏|跌幅收斂|利空出盡|利空不跌|化險為夷|止跌)/;

function analyzeMarketNewsSentiment(newsItems) {
  const items = Array.isArray(newsItems) ? newsItems.slice(0, 12) : [];
  if (items.length === 0) return { status: 'neutral', delta: 0, bullHits: 0, bearHits: 0, note: '尚未載入或無最新台股新聞' };
  let bullPts = 0;
  let bearPts = 0;
  for (let i = 0; i < items.length; i++) {
    const title = String(items[i]?.title || '');
    if (!title) continue;
    const weight = i < 5 ? 1.5 : 1.0;
    const negated = MARKET_NEWS_NEGATE_RE.test(title);
    const bHits = (title.match(MARKET_NEWS_BULL_RE) || []).length;
    const sHits = (title.match(MARKET_NEWS_BEAR_RE) || []).length;
    bullPts += bHits * weight;
    if (!negated) bearPts += sHits * weight;
  }
  const diff = bullPts - bearPts;
  const titles = items.slice(0, 3).map((it) => it.title);
  let status = 'neutral';
  let delta = 0;
  if (diff >= 2.5) {
    status = 'bull';
    delta = 2;
  } else if (diff <= -2.5) {
    status = 'bear';
    delta = -2;
  }
  const tag = status === 'bull' ? '偏多題材居多' : status === 'bear' ? '風險訊息居多' : '多空消息交錯';
  return {
    status,
    delta,
    bullHits: Math.round(bullPts * 10) / 10,
    bearHits: Math.round(bearPts * 10) / 10,
    note: `${tag}（多${bullPts.toFixed(1)}/空${bearPts.toFixed(1)}）｜焦點：${titles.join(' / ')}`,
  };
}

// 免 API Key 本機大盤快速診斷（與 AI 大盤分析輸出同一結構 Schema）
export function diagnoseMarketLocal(ctx) {
  const bundle = ctx?.bundle || {};
  const taiex = bundle.taiex || [];
  const tpex = bundle.tpex || [];
  const txSession = ctx?.txSession === 'after_market' ? 'after_market' : 'position';
  const tx = (txSession === 'after_market' ? bundle.txNight : bundle.txDay) || bundle.txDay || [];
  const bridge = ctx?.bridge || {};

  let score = 50;
  const breakdown = [];
  const addFactor = (category, label, value, delta, rule) => {
    score += delta;
    breakdown.push({ category, label, value, delta, rule });
  };

  const tInd = taiex.length ? calcAll(taiex) : null;
  const tDiag = tInd ? calcQuickDiagnosis(taiex, tInd, []) : null;
  const pInd = tpex.length ? calcAll(tpex) : null;
  const pDiag = pInd ? calcQuickDiagnosis(tpex, pInd, []) : null;
  const txInd = tx.length ? calcAll(tx) : null;
  const txDiag = txInd ? calcQuickDiagnosis(tx, txInd, []) : null;

  // 1. 技術面 ＋ 量價結構 ＋ 權值／櫃買背離 ＋ 台指期動能
  let techDelta = 0;
  const techNotes = [];
  const rs = bundle.relativeStrength || {};

  if (tDiag && tDiag.available) {
    const tIdx = taiex.length - 1;
    const tSlope20 = calcMaSlopePct(tInd?.ma20, tIdx, 5);
    const tSlope60 = calcMaSlopePct(tInd?.ma60, tIdx, 5);
    const tShape = getCandleShape(taiex[tIdx]);

    if (tDiag.ma20) {
      const above = tDiag.close > tDiag.ma20;
      let d = above ? 7 : -7;
      let sTxt = '走平';
      if (tSlope20 !== null) {
        if (tSlope20 > 0.3) { d = above ? 8 : -5; sTxt = `上揚+${tSlope20.toFixed(1)}%`; }
        else if (tSlope20 < -0.3) { d = above ? 5 : -8; sTxt = `下彎${tSlope20.toFixed(1)}%`; }
      }
      techDelta += d;
      addFactor('技術面', '加權月線 (20MA) 與斜率', `${tDiag.close.toFixed(0)} vs ${tDiag.ma20.toFixed(0)} (${sTxt})`, d, above ? '站上月線偏多' : '跌破月線轉弱');
      techNotes.push(above ? `加權站上月線(${tDiag.ma20.toFixed(0)})` : `加權跌破月線(${tDiag.ma20.toFixed(0)})`);
    }
    if (tDiag.ma60) {
      const above = tDiag.close > tDiag.ma60;
      let d = above ? 6 : -7;
      let sTxt = '走平';
      if (tSlope60 !== null) {
        if (tSlope60 > 0.25) { d = above ? 6 : -4; sTxt = `上揚+${tSlope60.toFixed(1)}%`; }
        else if (tSlope60 < -0.25) { d = above ? 4 : -7; sTxt = `下彎${tSlope60.toFixed(1)}%`; }
      }
      techDelta += d;
      addFactor('技術面', '加權季線 (60MA) 與斜率', `${tDiag.close.toFixed(0)} vs ${tDiag.ma60.toFixed(0)} (${sTxt})`, d, above ? '守穩季線中期多頭' : '位於季線下方');
      techNotes.push(above ? `守穩季線(${tDiag.ma60.toFixed(0)})` : `位於季線下方(${tDiag.ma60.toFixed(0)})`);
    }

    const tMa5 = tInd?.ma5?.[tIdx];
    const tMa10 = tInd?.ma10?.[tIdx];
    if (tMa5 && tMa10 && tDiag.ma20) {
      if (tMa5 > tMa10 && tMa10 > tDiag.ma20) {
        techDelta += 3;
        addFactor('技術面', '加權短均線排列', '5MA > 10MA > 20MA', 3, '短中期均線多頭排列');
      } else if (tMa5 < tMa10 && tMa10 < tDiag.ma20) {
        techDelta -= 3;
        addFactor('技術面', '加權短均線排列', '5MA < 10MA < 20MA', -3, '短中期均線空頭排列');
      }
    }

    const tDif = tInd?.macd?.dif?.[tIdx];
    const tHist = tDiag.macdHist;
    if (tDif !== null && tHist !== null) {
      const d = tDif >= 0 && tHist > 0 ? 3 : tDif < 0 && tHist < 0 ? -3 : 0;
      techDelta += d;
      addFactor('技術面', '加權 MACD(12,26,9)', `DIF ${tDif.toFixed(1)} / 柱 ${tHist >= 0 ? '+' : ''}${tHist.toFixed(1)}`, d, d > 0 ? '零軸上翻紅偏多' : d < 0 ? '零軸下翻綠偏空' : 'MACD 多空拉鋸');
    }

    if (tDiag.kdK !== null && tDiag.kdD !== null) {
      const tPass = classifyKdPassivation(tInd?.kd?.k, tIdx);
      let d = 0;
      let rule = 'KD 中性';
      if (tPass === 'high') { d = 4; rule = 'KD 高檔鈍化（強勢多頭）'; }
      else if (tPass === 'low') { d = -4; rule = 'KD 低檔鈍化（弱勢探底）'; }
      else if (tDiag.kdK > tDiag.kdD && tDiag.kdK < 82) { d = 3; rule = 'KD 金叉動能偏多'; }
      else if (tDiag.kdK < tDiag.kdD && tDiag.kdK > 25) { d = -3; rule = 'KD 死叉修正中'; }
      techDelta += d;
      addFactor('技術面', '加權 KD(9,3,3)', `K ${tDiag.kdK.toFixed(1)} / D ${tDiag.kdD.toFixed(1)}`, d, rule);
    }

    if (pDiag && pDiag.available && pDiag.ma20) {
      const pAbove = pDiag.close >= pDiag.ma20;
      const d = pAbove ? 3 : -3;
      techDelta += d;
      addFactor('技術面', '櫃買中小型結構 (20MA)', `${pDiag.close.toFixed(2)} vs ${pDiag.ma20.toFixed(2)}`, d, pAbove ? '櫃買同步站上月線（內資活絡）' : '櫃買落後於月線下方');
      techNotes.push(pAbove ? '櫃買站上月線' : '櫃買落後於月線下方');

      if (tDiag.ma20 && tDiag.close > tDiag.ma20 && !pAbove && rs.diff5dPct !== null && rs.diff5dPct >= 1.5) {
        techDelta -= 2;
        addFactor('技術面', '權值 vs 櫃買背離', `5日強弱差 +${rs.diff5dPct.toFixed(2)}%`, -2, '拉權值出中小型盤（賺指數賠價差警戒）');
        techNotes.push('留意拉權值出中小');
      } else if (pAbove && rs.diff5dPct !== null && rs.diff5dPct <= -1.2) {
        techDelta += 2;
        addFactor('技術面', '櫃買領漲結構', `5日強弱差 ${rs.diff5dPct.toFixed(2)}%`, 2, '中小型股買氣活絡領漲');
      }
    }

    // 大盤量價結構
    if (tDiag.volRatio !== null) {
      let vpD = 0;
      let vpRule = '大盤量價溫和';
      const longUpper = tShape.upperRatio >= 0.55 && tShape.ampPct >= 1.5;
      if (tDiag.volRatio >= 1.35 && tDiag.changePct <= -1.2) {
        vpD = -5;
        vpRule = '大盤爆量長黑（量比≥1.35x且跌≥1.2%）';
        techNotes.push(`爆量下殺(量比${tDiag.volRatio.toFixed(2)}x)`);
      } else if (tDiag.volRatio >= 1.3 && longUpper) {
        vpD = -3;
        vpRule = '大盤放量留長上影線（高檔遇壓）';
        techNotes.push('爆量長上影');
      } else if (tDiag.volRatio >= 1.2 && tDiag.changePct >= 0.8 && tDiag.ma20 && tDiag.close > tDiag.ma20 && !tShape.isBear) {
        vpD = 4;
        vpRule = '帶量長紅站月線（攻擊訊號）';
        techNotes.push(`帶量攻擊(量比${tDiag.volRatio.toFixed(2)}x)`);
      } else if (tDiag.volRatio <= 0.78 && tDiag.changePct < 0 && tDiag.ma20 && tDiag.close > tDiag.ma20) {
        vpD = 2;
        vpRule = '量縮回測仍守月線（良性換手）';
        techNotes.push('量縮回測守月線');
      }
      techDelta += vpD;
      addFactor('量價面', '加權量價結構', `量比 ${tDiag.volRatio.toFixed(2)}x / ${tDiag.changePct >= 0 ? '+' : ''}${tDiag.changePct.toFixed(2)}%`, vpD, vpRule);
    }
    if (tDiag.bias20Pct !== null && tDiag.bias20Pct > 6) {
      techDelta -= 2;
      addFactor('技術面', '月線正乖離過熱', `+${tDiag.bias20Pct.toFixed(1)}%`, -2, '乖離 > +6% 須防短線拉回');
      techNotes.push(`月線正乖離達+${tDiag.bias20Pct.toFixed(1)}%`);
    }
  }

  // 台指期即時／夜盤動能
  if (txDiag && txDiag.available) {
    const txLbl = txSession === 'after_market' ? '台指期夜盤動能' : '台指期日盤動能';
    let txD = 0;
    let txRule = '台指期漲跌溫和';
    if (txDiag.changePct >= 0.9) { txD = 3; txRule = '台指期明顯走強領漲 ≥ +0.9%'; }
    else if (txDiag.changePct <= -0.9) { txD = -3; txRule = '台指期明顯回落 ≤ -0.9%'; }
    techDelta += txD;
    addFactor('技術面', txLbl, `${txDiag.close.toFixed(0)} (${txDiag.changePct >= 0 ? '+' : ''}${txDiag.changePct.toFixed(2)}%)`, txD, txRule);
    if (txSession === 'after_market' || Math.abs(txDiag.changePct) >= 0.9) {
      techNotes.push(`${txLbl}${txDiag.changePct >= 0 ? '+' : ''}${txDiag.changePct.toFixed(2)}%`);
    }
  }
  const techStatus = techDelta >= 7 ? 'bull' : techDelta <= -7 ? 'bear' : 'neutral';

  // 2. 籌碼面
  const instAll = bundle.marketInst || [];
  const inst5 = instAll.slice(-5);
  const sumInst5 = inst5.reduce((s, r) => s + (Number(r.total) || 0), 0);
  const sumForeign5 = inst5.reduce((s, r) => s + (Number(r.foreign) || 0), 0);
  const taiexLast5Turnover = taiex.slice(-5).reduce((s, b) => s + (Number(b.volume) || 0), 0);
  const oiAll = bundle.futuresOi || [];
  const latestOi = oiAll.length ? oiAll[oiAll.length - 1] : null;
  const marginAll = bundle.margin || [];
  const latestMargin = marginAll.length ? marginAll[marginAll.length - 1] : null;

  let chipsScore = 0;
  const chipNotes = [];
  if (inst5.length > 0) {
    let d = 0;
    let rule = '現貨法人買賣超力道中性';
    if (taiexLast5Turnover > 0) {
      const ratioPct = (sumInst5 / taiexLast5Turnover) * 100;
      if (ratioPct >= 1.2) { d = 8; rule = '法人 5 日買超佔大盤成交額 ≥ 1.2%'; }
      else if (ratioPct >= 0.4) { d = 4; rule = '法人 5 日買超佔大盤成交額 0.4%～1.2%'; }
      else if (ratioPct <= -1.2) { d = -8; rule = '法人 5 日賣超佔大盤成交額 ≥ 1.2%'; }
      else if (ratioPct <= -0.4) { d = -4; rule = '法人 5 日賣超佔大盤成交額 0.4%～1.2%'; }
      chipsScore += d;
      addFactor('籌碼面', '三大法人 5 日現貨／成交額比', `${sumInst5 >= 0 ? '+' : ''}${sumInst5.toFixed(1)} 億 (${ratioPct >= 0 ? '+' : ''}${ratioPct.toFixed(2)}%)`, d, rule);
      chipNotes.push(`三大法人近5日現貨 ${sumInst5 >= 0 ? '+' : ''}${sumInst5.toFixed(1)} 億（佔成交額 ${ratioPct >= 0 ? '+' : ''}${ratioPct.toFixed(2)}%，外資 ${sumForeign5 >= 0 ? '+' : ''}${sumForeign5.toFixed(1)} 億）`);
    } else {
      d = sumInst5 > 100 ? 8 : sumInst5 < -100 ? -8 : 0;
      chipsScore += d;
      addFactor('籌碼面', '三大法人近 5 日現貨', `${sumInst5 >= 0 ? '+' : ''}${sumInst5.toFixed(1)} 億`, d, rule);
      chipNotes.push(`三大法人近5日現貨合計 ${sumInst5 >= 0 ? '+' : ''}${sumInst5.toFixed(1)} 億（外資 ${sumForeign5 >= 0 ? '+' : ''}${sumForeign5.toFixed(1)} 億）`);
    }

    const trustStreak = calcStreak(instAll, 'trust');
    if (trustStreak >= 3) {
      chipsScore += 2;
      addFactor('籌碼面', '投信現貨連續護盤', `連 ${trustStreak} 買`, 2, '內資投信連續買超支撐盤面');
    } else if (trustStreak <= -3) {
      chipsScore -= 2;
      addFactor('籌碼面', '投信現貨連續賣超', `連 ${Math.abs(trustStreak)} 賣`, -2, '內資投信連續調節');
    }
  }

  if (latestOi) {
    const oi = latestOi.foreignOiNet;
    const oiSlice = oiAll.slice(-60).map((r) => r.foreignOiNet).filter((v) => Number.isFinite(v));
    const oi5Ago = oiAll.length >= 2 ? oiAll[Math.max(0, oiAll.length - 6)].foreignOiNet : oi;
    const oi5dDiff = oiAll.length >= 2 ? oi - oi5Ago : null;
    const diffTxt = latestOi.foreignOiDiff !== null ? `日${latestOi.foreignOiDiff >= 0 ? '+' : ''}${latestOi.foreignOiDiff}` : '';

    if (oiSlice.length >= 10) {
      const meanOi = oiSlice.reduce((s, v) => s + v, 0) / oiSlice.length;
      const variance = oiSlice.reduce((s, v) => s + (v - meanOi) ** 2, 0) / oiSlice.length;
      const stdOi = Math.sqrt(variance);
      if (stdOi > 200) {
        const z = (oi - meanOi) / stdOi;
        const zDelta = z >= 1.0 ? 5 : z <= -1.0 ? -5 : 0;
        chipsScore += zDelta;
        addFactor(
          '籌碼面',
          `外資期貨 OI 相對位階 (${oiSlice.length}日Z值)`,
          `${oi >= 0 ? '+' : ''}${oi} 口 (均 ${Math.round(meanOi)}, Z=${z >= 0 ? '+' : ''}${z.toFixed(2)})`,
          zDelta,
          zDelta > 0 ? '顯著優於近月均值（避險空單大減或翻多）' : zDelta < 0 ? '空單明顯高於近月均值警戒區' : '落於近月常態避險區間（不誤扣分）'
        );
      } else {
        addFactor('籌碼面', `外資期貨 OI 相對位階 (${oiSlice.length}日)`, `${oi >= 0 ? '+' : ''}${oi} 口`, 0, '近月部位波動平穩，無極端偏離');
      }
      if (oi5dDiff !== null) {
        const momDelta = oi5dDiff >= 4000 ? 4 : oi5dDiff <= -4000 ? -4 : 0;
        chipsScore += momDelta;
        addFactor(
          '籌碼面',
          '外資期貨 OI 近 5 日淨變動',
          `${oi5dDiff >= 0 ? '+' : ''}${oi5dDiff} 口`,
          momDelta,
          momDelta > 0 ? '近 5 日空單回補／多單加碼 ≥ 4,000 口' : momDelta < 0 ? '近 5 日空單大增 ≥ 4,000 口' : '近 5 日增減幅度溫和'
        );
      }
      chipNotes.push(`外資期貨未平倉 ${oi >= 0 ? '+' : ''}${oi} 口（${diffTxt ? diffTxt + '，' : ''}近5日${oi5dDiff !== null ? (oi5dDiff >= 0 ? '+' : '') + oi5dDiff : '--'}口）`);
    } else {
      const d = latestOi.foreignOiDiff !== null
        ? (latestOi.foreignOiDiff >= 2000 ? 3 : latestOi.foreignOiDiff <= -2000 ? -3 : 0)
        : (oi >= 5000 ? 4 : oi <= -35000 ? -4 : 0);
      chipsScore += d;
      addFactor('籌碼面', '外資期貨未平倉 (樣本<10日)', `${oi >= 0 ? '+' : ''}${oi} 口${diffTxt ? ' (' + diffTxt + ')' : ''}`, d, '期貨淨部位與單日增減參考');
      chipNotes.push(`外資期貨未平倉 ${oi >= 0 ? '+' : ''}${oi} 口${diffTxt ? '（' + diffTxt + '）' : ''}`);
    }

    // 外資最新一日現貨＋期貨同步檢核
    if (instAll.length > 0 && latestOi.foreignOiDiff !== null) {
      const latestSpotF = Number(instAll[instAll.length - 1]?.foreign) || 0;
      const latestFutDiff = Number(latestOi.foreignOiDiff) || 0;
      if (latestSpotF >= 100 && latestFutDiff >= 2000) {
        chipsScore += 2;
        addFactor('籌碼面', '外資期現貨同步偏多', `現貨+${latestSpotF.toFixed(0)}億 / 期+${latestFutDiff}口`, 2, '最新一日外資現貨買超且期貨同步偏多');
      } else if (latestSpotF <= -100 && latestFutDiff <= -2000) {
        chipsScore -= 2;
        addFactor('籌碼面', '外資期現貨同步調節', `現貨${latestSpotF.toFixed(0)}億 / 期${latestFutDiff}口`, -2, '最新一日外資現貨賣超且期貨加空');
      }
    }
  }

  if (latestMargin && latestMargin.marginYi !== null) {
    const m5Diff = marginAll.length >= 2
      ? latestMargin.marginYi - marginAll[Math.max(0, marginAll.length - 6)].marginYi
      : latestMargin.marginDiffYi;
    let mDelta = 0;
    let mRule = '融資餘額變動屬正常區間';
    if (tDiag && tDiag.ma20 && m5Diff !== null && Number.isFinite(m5Diff)) {
      if (tDiag.close < tDiag.ma20 && m5Diff > 25) {
        mDelta = -4;
        mRule = '指數跌破月線但 5 日融資反增（散戶硬接籌碼鬆動）';
      } else if (tDiag.close < tDiag.ma20 && m5Diff < -30) {
        mDelta = 2;
        mRule = '指數修正伴隨融資明顯減肥（浮額清洗）';
      } else if (tDiag.close >= tDiag.ma20 && m5Diff > 120) {
        mDelta = -2;
        mRule = '多頭期間 5 日融資急增 > 120 億，留意籌碼凌亂';
      } else if (tDiag.close >= tDiag.ma20 && m5Diff > 0 && m5Diff <= 80) {
        mDelta = 1;
        mRule = '站穩月線且融資溫和增溫';
      }
    }
    chipsScore += mDelta;
    const m5Str = m5Diff !== null && Number.isFinite(m5Diff) ? `，5日${m5Diff >= 0 ? '+' : ''}${m5Diff.toFixed(1)}億` : '';
    const shortStr = latestMargin.shortBalance !== null && latestMargin.shortBalance !== undefined ? `、融券 ${Number(latestMargin.shortBalance).toLocaleString('zh-TW')} 張` : '';
    addFactor('籌碼面', '大盤融資結構', `${latestMargin.marginYi.toFixed(1)} 億（日${latestMargin.marginDiffYi >= 0 ? '+' : ''}${(latestMargin.marginDiffYi ?? 0).toFixed(1)}億${m5Str}）`, mDelta, mRule);
    chipNotes.push(`融資餘額 ${latestMargin.marginYi.toFixed(1)} 億（日${latestMargin.marginDiffYi >= 0 ? '+' : ''}${(latestMargin.marginDiffYi ?? 0).toFixed(1)} 億${m5Str}${shortStr}）`);
  }
  const chipsStatus = chipsScore >= 5 ? 'bull' : chipsScore <= -5 ? 'bear' : 'neutral';

  // 3. 國際與期現價差
  const usMacro = bundle.usMacro || [];
  const usWeights = { TSM: 0.35, '^SOX': 0.30, '^IXIC': 0.20, '^GSPC': 0.10, '^DJI': 0.05 };
  let wSum = 0;
  let wVal = 0;
  for (const u of usMacro) {
    const w = usWeights[u.symbol] ?? 0.1;
    wSum += w;
    wVal += w * (Number(u.changePct) || 0);
  }
  const weightedUsPct = wSum > 0 ? wVal / wSum : 0;

  const basis = bundle.basis;
  let macroScore = 0;
  const macroNotes = [];
  if (usMacro.length > 0) {
    let d = 0;
    let rule = '美股科技與台積電 ADR 加權漲跌溫和';
    if (weightedUsPct >= 1.2) { d = 7; rule = 'TSM/費半領軍加權 ≥ +1.2%'; }
    else if (weightedUsPct >= 0.5) { d = 4; rule = '美股加權漲幅 +0.5%～+1.2%'; }
    else if (weightedUsPct <= -1.2) { d = -7; rule = '美股科技/ADR 重挫 ≤ -1.2%'; }
    else if (weightedUsPct <= -0.5) { d = -4; rule = '美股加權走跌 -0.5%～-1.2%'; }
    macroScore += d;
    addFactor('國際／價差', '美股前夜加權風向 (TSM 35% / SOX 30%)', `${weightedUsPct >= 0 ? '+' : ''}${weightedUsPct.toFixed(2)}%`, d, rule);
    macroNotes.push(`加權前夜 ${weightedUsPct >= 0 ? '+' : ''}${weightedUsPct.toFixed(2)}%（${usMacro.map((u) => `${u.symbol} ${u.changePct >= 0 ? '+' : ''}${u.changePct.toFixed(2)}%`).join('、')}）`);
  }
  if (basis) {
    const bp = Number(basis.pct) || 0;
    const d = bp >= 0.15 ? 3 : bp <= -0.25 ? -3 : 0;
    macroScore += d;
    addFactor('國際／價差', '台指期現貨價差率', `${basis.points >= 0 ? '+' : ''}${basis.points.toFixed(1)} 點 (${bp >= 0 ? '+' : ''}${bp.toFixed(2)}%)`, d, d > 0 ? '正價差 ≥ +0.15%（期貨看多領漲）' : d < 0 ? '深逆價差 ≤ -0.25%（期貨偏保守）' : '價差率處合理範圍');
    macroNotes.push(`期現價差 ${basis.points >= 0 ? '+' : ''}${basis.points.toFixed(1)} 點 (${bp >= 0 ? '+' : ''}${bp.toFixed(2)}%)`);
  }
  const macroStatus = macroScore >= 4 ? 'bull' : macroScore <= -4 ? 'bear' : 'neutral';

  // 4. 新聞熱度與多空極性掃描
  const newsItems = ctx?.newsItems || [];
  const newsSent = analyzeMarketNewsSentiment(newsItems);
  if (newsItems.length > 0) {
    addFactor(
      '消息面',
      '台股頭條多空極性',
      `多${newsSent.bullHits} / 空${newsSent.bearHits}`,
      newsSent.delta,
      newsSent.status === 'bull' ? '頭條偏多題材顯著（保守+2）' : newsSent.status === 'bear' ? '頭條風險訊息居多（保守-2）' : '多空新聞交錯中性'
    );
  }

  // 5. 強弱結構
  let styleCall = '權值與中小型均衡輪動';
  if (rs.diff5dPct !== null && rs.diff5dPct !== undefined) {
    if (rs.diff5dPct >= 1.2) styleCall = '資金集中大型權值股（拉權值盤），留意中小型股追價風險';
    else if (rs.diff5dPct <= -1.2) styleCall = '中小型題材股領漲（櫃買強於加權），有利波段選股操作';
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const stance = score >= 70 ? '偏多積極' : score >= 55 ? '偏多震盪' : score >= 42 ? '中性觀望' : '偏空警戒';
  const recommendedExposureMin = score >= 70 ? 70 : score >= 55 ? 50 : score >= 42 ? 30 : 15;
  const recommendedExposureMax = Math.min(95, recommendedExposureMin + 20);

  const levels = {
    taiex: extractKeyLevels(taiex, 0),
    tpex: extractKeyLevels(tpex, 2),
    tx: extractKeyLevels(tx, 0),
  };

  const planLines = [
    `1. 資金水位：建議配置 ${recommendedExposureMin}%～${recommendedExposureMax}% 持股，其餘保留彈性現金。`,
    `2. 盤勢節奏：${styleCall}。`,
    `3. 風險控管：加權第一支撐看 ${levels.taiex.support1 || '--'} 點，跌破則降至防守下緣水位；上檔壓力先看 ${levels.taiex.resistance1 || '--'} 點。`,
  ];
  if (bridge.available && bridge.holdingCount > 0) {
    const mv = Number(bridge.totalMarketValue) || 0;
    planLines.push(
      `4. 本機部位提醒：目前帳務持有 ${bridge.holdingCount} 檔（市值約 NT$ ${mv.toLocaleString('en-US')}），請對照上述 ${recommendedExposureMin}%～${recommendedExposureMax}% 建議水位動態加減碼並檢視弱勢破線標的。`
    );
  }

  const taiexMultiH = calcMultiHorizonMetrics(taiex, null, bundle.marketInst || [], {
    kind: 'market',
    decimals: 0,
    instUnit: '億',
  });

  return {
    decision: {
      stance,
      score,
      recommendedExposureMin,
      recommendedExposureMax,
      styleCall,
      summary: `加權與大盤籌碼綜合評分 ${score} 分（${stance}）。建議維持 ${recommendedExposureMin}%～${recommendedExposureMax}% 持股水位，並以 ${levels.taiex.support1 || '--'} 點附近作為加權短線多空防守點。`,
      dimensions: {
        technical: { status: techStatus, note: techNotes.join('；') || '待補齊更多K線資料' },
        chips: { status: chipsStatus, note: chipNotes.join('；') || '尚無大盤籌碼資料' },
        macro: { status: macroStatus, note: macroNotes.join('｜') || '尚無美股與價差資料' },
        news: { status: newsSent.status, note: newsSent.note },
      },
      horizons: taiexMultiH.horizons,
      levels,
      actionPlan: planLines.join('\n'),
      breakdown,
      methodology: '自適應量化評分（基準 50 分）：加權均線斜率/排列/MACD/KD 鈍化、台指期日夜盤動能、權值與櫃買背離、法人 5 日現貨佔大盤成交額比與投信連買、外資期貨未平倉 60 日 Z-score（避免常態避險空單誤判）與期現貨同步動向、融資與月線結構、美股加權（TSM 35% / 費半 30% / 那指 20% / S&P 10% / 道瓊 5%）、期現價差及頭條新聞多空極性。',
    },
    modelTag: '本機量化快診（免 Key）',
    updatedAt: todayLocalISO(),
    isLocalDiag: true,
  };
}
