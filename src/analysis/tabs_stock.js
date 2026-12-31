import { todayLocalISO, fetchStockNews } from '../data/index.js';
import { renderGuideBadgeHtml } from '../shared/guide_tour.js';
import { resolveTargetPriceMeta, HORIZON_META, HORIZON_KEYS } from '../shared/target_price_meta.js';
import {
  getEffectiveConfig,
  saveConfig,
  loadAllNotes,
  saveAllNotes,
  formatAiErrorGuide,
  formatUsageBadge,
  renderShareLinkBadgeHtml,
  renderGroundingSourcesHtml,
  renderAiReportHtml,
  renderHorizonsStripHtml,
  buildFinancialPrompt,
  diagnoseFinancials,
  diagnoseTechnicalLocal,
  diagnoseFundamentalLocal,
  runTechnicalDecision,
  runFinancialAnalysis,
  runFinancialFollowUp,
  runFundamentalOutlook,
} from '../ai/index.js';
import { escapeHtml } from '../shared/format.js';
import {
  MANUAL_FIN_KEY,
  fmtNum,
  fmtInt,
  pnlClass,
  showToast,
  loadJsonStorage,
  saveJsonStorage,
  nowLocalDateTimeStr,
  formatShortCacheTime,
  getTechCacheBucket,
  saveTechCacheEntry,
  getFinCacheBucket,
  saveFinCacheEntry,
  getFinQaHistory,
  saveFinQaHistory,
  clearFinQaHistory,
  getOutlookCacheBucket,
  saveOutlookCacheEntry,
  planAutoStockLocalDiag,
  renderProviderCacheBar,
  renderScoreBreakdownHtml,
} from './cache.js';

export const DIRECT_API_PROVIDERS = new Set(['gemini', 'claude', 'openai', 'ollama']);

export function shouldShowFinQaSection({ activeProvider, hasReport, isRunningApiJob = false } = {}) {
  if (isRunningApiJob) return true;
  return Boolean(hasReport && DIRECT_API_PROVIDERS.has(String(activeProvider || '').trim()));
}

export function createStockTabs({
  state,
  charts,
  openGeminiWebModal,
  openKeyConfigModal,
  syncAiQuickToggles,
  isCurrentStockEtf,
  getEffectiveStockBaseCandles,
  getMergedQuarterRows,
  renderActiveTab,
}) {
  const techJobsByCode = new Map();
  const finJobsByCode = new Map();
  const outlookJobsByCode = new Map();
  const pendingPdfByCode = new Map();
  const finExtraDraftByCode = new Map();
  const finQaRuntimeByKey = new Map();
  const finQaKey = (code, prov) => `${code}::${prov}`;
  const newsStateByCode = new Map();
  const expandedFinNotes = new Set();

  let revChart = null;
  let qChart = null;
  let latestFinReportRaw = '';
  let latestFinSources = [];
  let latestFinSearchQueries = [];
  let latestFinShareUrl = '';

  function clearJob(kind, code) {
    if (kind === 'tech') techJobsByCode.delete(code);
    else if (kind === 'financials') finJobsByCode.delete(code);
    else if (kind === 'outlook') outlookJobsByCode.delete(code);
  }

  function getFinExtraDraft(code) {
    return finExtraDraftByCode.get(code);
  }

  function renderQuickDiagnosis() {
    const grid = document.getElementById('quickDiagGrid');
    const d = state.diag;
    if (!d || !d.available) {
      grid.innerHTML = `<div class="col-span-full rounded-2xl card-surface p-4 text-xs text-slate-400">尚無診斷資料，請輸入台股代號查詢。</div>`;
      return;
    }
    const chgSigned = `${d.change >= 0 ? '+' : ''}${d.change.toFixed(2)}`;
    const chgPctSigned = `${d.changePct >= 0 ? '+' : ''}${d.changePct.toFixed(2)}%`;
    const posPct = d.pos52Pct.toFixed(1);
    const b20 = d.bias20Pct !== null ? `${d.bias20Pct >= 0 ? '+' : ''}${d.bias20Pct.toFixed(2)}%` : '--';
    const b60 = d.bias60Pct !== null ? `${d.bias60Pct >= 0 ? '+' : ''}${d.bias60Pct.toFixed(2)}%` : '--';
    const vRatioStr = d.volRatio !== null ? `${d.volRatio.toFixed(2)}x` : '--';
    const instTotal = d.inst5d ? d.inst5d.totalLots : null;
    const holdSub = state.holding && state.holding.shares > 0
      ? `本機持股 ${fmtInt(state.holding.shares)}股｜均價 ${fmtNum(state.holding.avgCost, 2)}`
      : `成交量 ${fmtInt(d.volumeLots)} 張（${d.date}）`;

    const stockLabel = state.bundle ? `${state.bundle.code} ${state.bundle.name}` : state.code;
    const marketTag = state.bundle?.market || 'TWSE';

    grid.innerHTML = `
      <div class="rounded-2xl card-surface p-4">
        <div class="flex items-center justify-between gap-2">
          <span class="text-sm font-bold text-slate-100 truncate">${escapeHtml(stockLabel)}</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-mono shrink-0">${escapeHtml(marketTag)}</span>
        </div>
        <div class="flex items-baseline gap-2 mt-1.5 tabular-nums">
          <span class="text-xl sm:text-2xl font-bold ${pnlClass(d.change)}">${fmtNum(d.close, 2)}</span>
          <span class="text-xs font-semibold ${pnlClass(d.change)}">${chgSigned} (${chgPctSigned})</span>
        </div>
        <div class="text-[11px] text-slate-400 mt-1.5 truncate tabular-nums">${escapeHtml(holdSub)}</div>
      </div>

      <div class="rounded-2xl card-surface p-4">
        <div class="flex items-center justify-between text-xs text-slate-400">
          <span class="inline-flex items-center gap-1">52 週高低點位階 ${renderGuideBadgeHtml('diag-52w', '查看 52 週位階算式')}</span>
          <span class="font-mono font-semibold text-sky-400">${posPct}%</span>
        </div>
        <div class="w-full h-2 rounded-full bg-slate-800 overflow-hidden mt-3">
          <div class="h-full bg-gradient-to-r from-emerald-500 via-sky-500 to-rose-500" style="width:${posPct}%"></div>
        </div>
        <div class="flex justify-between text-[11px] text-slate-400 mt-2 tabular-nums">
          <span>低 ${fmtNum(d.low52, 2)}</span>
          <span>高 ${fmtNum(d.high52, 2)}</span>
        </div>
      </div>

      <div class="rounded-2xl card-surface p-4">
        <div class="text-xs text-slate-400 flex items-center gap-1">20MA 月線 ／ 60MA 季線乖離率 ${renderGuideBadgeHtml('diag-bias', '查看乖離率算式')}</div>
        <div class="flex items-baseline gap-3 mt-1.5 tabular-nums">
          <span class="text-lg font-bold ${pnlClass(d.bias20Pct)}">${b20}</span>
          <span class="text-sm font-semibold ${pnlClass(d.bias60Pct)}">/ ${b60}</span>
        </div>
        <div class="text-[11px] text-slate-400 mt-2 tabular-nums">月線 ${d.ma20 ? fmtNum(d.ma20, 2) : '--'} ｜ 季線 ${d.ma60 ? fmtNum(d.ma60, 2) : '--'}</div>
      </div>

      <div class="rounded-2xl card-surface p-4">
        <div class="text-xs text-slate-400 flex items-center gap-1">量能比（當日 / 5日均量） ${renderGuideBadgeHtml('diag-vol', '查看量能比算式')}</div>
        <div class="text-xl sm:text-2xl font-bold mt-1.5 tabular-nums ${d.volRatio >= 1.5 ? 'rise-text' : 'text-sky-400'}">${vRatioStr}</div>
        <div class="text-[11px] text-slate-400 mt-2 tabular-nums">KD: ${d.kdK ?? '--'}/${d.kdD ?? '--'} ｜ RSI6: ${d.rsi6 ?? '--'}</div>
      </div>

      <div class="rounded-2xl card-surface p-4">
        <div class="flex items-center justify-between gap-2 text-xs text-slate-400">
          <span class="inline-flex items-center gap-1">三大法人近 ${d.inst5d ? d.inst5d.days : 5} 日買賣明細 ${renderGuideBadgeHtml('diag-inst', '查看法人籌碼計算')}</span>
          <span class="font-bold tabular-nums ${pnlClass(instTotal)}">
            ${instTotal !== null ? `淨${instTotal > 0 ? '+' : ''}${fmtInt(instTotal)} 張` : '--'}
          </span>
        </div>
        ${
          d.inst5d
            ? `<div class="mt-2 space-y-1 text-[11px] font-mono tabular-nums">
                <div class="flex items-center justify-between">
                  <span class="text-sky-400">外資</span>
                  <span><span class="rise-text">買${fmtInt(d.inst5d.foreignBuyLots)}</span> / <span class="fall-text">賣${fmtInt(d.inst5d.foreignSellLots)}</span> / <span class="${pnlClass(d.inst5d.foreignLots)} font-semibold">淨${d.inst5d.foreignLots > 0 ? '+' : ''}${fmtInt(d.inst5d.foreignLots)}</span></span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="text-purple-400">投信</span>
                  <span><span class="rise-text">買${fmtInt(d.inst5d.trustBuyLots)}</span> / <span class="fall-text">賣${fmtInt(d.inst5d.trustSellLots)}</span> / <span class="${pnlClass(d.inst5d.trustLots)} font-semibold">淨${d.inst5d.trustLots > 0 ? '+' : ''}${fmtInt(d.inst5d.trustLots)}</span></span>
                </div>
                <div class="flex items-center justify-between">
                  <span class="text-amber-400">自營</span>
                  <span><span class="rise-text">買${fmtInt(d.inst5d.dealerBuyLots)}</span> / <span class="fall-text">賣${fmtInt(d.inst5d.dealerSellLots)}</span> / <span class="${pnlClass(d.inst5d.dealerLots)} font-semibold">淨${d.inst5d.dealerLots > 0 ? '+' : ''}${fmtInt(d.inst5d.dealerLots)}</span></span>
                </div>
              </div>`
            : `<div class="text-[11px] text-slate-500 mt-3">暫無近 5 日三大法人資料</div>`
        }
      </div>
    `;
  }

  function renderPositionCalculator() {
    const entry = parseFloat(document.getElementById('calcEntryPrice').value) || 0;
    const target = parseFloat(document.getElementById('calcTargetPrice').value) || 0;
    const stop = parseFloat(document.getElementById('calcStopPrice').value) || 0;
    const budget = parseFloat(document.getElementById('calcTotalBudget').value) || 0;
    const riskPct = parseFloat(document.getElementById('calcMaxRiskPct').value) || 2;

    const rrEl = document.getElementById('rrRatioBadge');
    const outEl = document.getElementById('calcPositionOutput');

    const rewardPerShare = target - entry;
    const riskPerShare = entry - stop;
    const rr = riskPerShare > 0 && rewardPerShare > 0 ? rewardPerShare / riskPerShare : null;

    if (rr !== null) {
      rrEl.textContent = `賺賠比 R/R ${rr.toFixed(2)} : 1`;
      rrEl.className = `text-[11px] px-2 py-0.5 rounded-full font-mono border ${rr >= 2 ? 'rise-bg' : rr >= 1.2 ? 'bg-sky-500/15 text-sky-400 border-sky-500/30' : 'bg-amber-500/15 text-amber-400 border-amber-500/30'}`;
    } else {
      rrEl.textContent = 'R/R --';
      rrEl.className = 'text-[11px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono';
    }

    if (entry <= 0 || stop <= 0 || entry <= stop || budget <= 0) {
      outEl.innerHTML = `<div class="text-slate-400">請輸入有效「進場價 &gt; 停損價」與總資金，系統將依最大風險控管自動拆為 3 批進場。</div>`;
      return;
    }

    const maxLossAmt = budget * (riskPct / 100);
    const riskAllowedShares = Math.floor(maxLossAmt / riskPerShare);
    const budgetCapShares = Math.floor(budget / entry);
    const suggestedShares = Math.max(0, Math.min(riskAllowedShares, budgetCapShares));
    const estCost = suggestedShares * entry;
    const estLossAmt = suggestedShares * riskPerShare;
    const estRewardAmt = rewardPerShare > 0 ? suggestedShares * rewardPerShare : 0;

    const b1 = Math.round(suggestedShares * 0.3);
    const b2 = Math.round(suggestedShares * 0.4);
    const b3 = Math.max(0, suggestedShares - b1 - b2);

    outEl.innerHTML = `
      <div class="flex justify-between">
        <span class="text-slate-400">停損風險控管上限</span>
        <span class="font-semibold text-amber-400">最多虧損 $${fmtInt(maxLossAmt)}（每股風險 $${fmtNum(riskPerShare, 2)}）</span>
      </div>
      <div class="flex justify-between">
        <span class="text-slate-400">建議總買進股數 / 投入資金</span>
        <span class="font-bold text-sky-400">${fmtInt(suggestedShares)} 股（約 $${fmtInt(estCost)}）</span>
      </div>
      <div class="flex justify-between">
        <span class="text-slate-400">預估達目標獲利 / 觸停損虧損</span>
        <span><span class="rise-text font-semibold">+$${fmtInt(estRewardAmt)}</span> / <span class="fall-text font-semibold">-$${fmtInt(estLossAmt)}</span></span>
      </div>
      <div class="pt-2 border-t border-slate-800 space-y-1">
        <div class="text-slate-300 font-semibold">分 3 批紀律進場建議：</div>
        <div class="flex justify-between text-[11px]"><span>第 1 批（30% 試單）</span><span class="font-mono">${fmtInt(b1)} 股（$${fmtInt(b1 * entry)}）</span></div>
        <div class="flex justify-between text-[11px]"><span>第 2 批（40% 確認轉強）</span><span class="font-mono">${fmtInt(b2)} 股（$${fmtInt(b2 * entry)}）</span></div>
        <div class="flex justify-between text-[11px]"><span>第 3 批（30% 突破前高）</span><span class="font-mono">${fmtInt(b3)} 股（$${fmtInt(b3 * entry)}）</span></div>
      </div>
    `;
  }

  function renderTechTab() {
    const code = state.code;
    const job = techJobsByCode.get(code);
    const btn = document.getElementById('btnRunTechAi');
    const statusBox = document.getElementById('techAiStatusBox');
    const metaEl = document.getElementById('techAiMeta');

    const techBucket = getTechCacheBucket(code);
    const saved = techBucket.activeProvider ? techBucket.byProvider[techBucket.activeProvider] : null;
    const curProv = getEffectiveConfig().provider || 'gemini';
    const hasCurProvCache = Boolean(techBucket.byProvider[curProv]);
    renderProviderCacheBar('techCacheBar', 'tech', techBucket);

    if (job && job.status === 'running') {
      btn.disabled = true;
      btn.textContent = '🤖 AI 分析中...';
      const elapsed = Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000));
      metaEl.textContent = `執行中 (${elapsed}s)...`;
      statusBox.className = 'rounded-xl border border-sky-500/40 bg-sky-500/10 p-3.5 text-xs text-sky-200 whitespace-pre-wrap';
      statusBox.textContent = `⏳ 正在分析 ${code} ${state.bundle?.name || ''} 技術面與籌碼結構（已耗時 ${elapsed} 秒，可先切換其他標的）...`;
    } else if (job && job.status === 'error') {
      btn.disabled = false;
      btn.textContent = hasCurProvCache ? '🔄 重跑 AI 買賣決策（已有快取）' : '🤖 執行 AI 買賣決策分析';
      metaEl.textContent = '呼叫失敗';
      statusBox.className = 'rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 whitespace-pre-wrap';
      statusBox.textContent = job.errorText;
    } else {
      btn.disabled = false;
      btn.textContent = hasCurProvCache ? '🔄 重跑 AI 買賣決策（已有快取）' : '🤖 執行 AI 買賣決策分析';
      statusBox.classList.add('hidden');
    }

    const decEl = document.getElementById('techDecisionCard');
    const planGrid = document.getElementById('techPlanGrid');
    const ratEl = document.getElementById('techPlanRationale');

    if (!saved || !saved.decision) {
      if (!job) metaEl.textContent = '尚未執行技術分析';
      decEl.innerHTML = `<div class="text-slate-400 py-4 text-center">點擊上方「⚡ 本機快速診斷（免 Key）」或「🤖 執行 AI 買賣決策分析」產生多空格局評分與三面向多空燈號。</div>`;
      planGrid.innerHTML = '';
      ratEl.textContent = '（執行本機快速診斷或 AI 分析後自動帶入具體進出場與停損價位，也可先於右側試算器自行輸入試算）';
    } else {
      if (!job) metaEl.textContent = `模型：${saved.modelTag} ｜ 最後更新：${saved.updatedAt}`;
      const dec = saved.decision;
      const score = Number(dec.score) || 0;
      const stance = dec.stance || '中性觀望';
      const stanceCls = /偏多/.test(stance) ? 'rise-bg' : /偏空|警戒/.test(stance) ? 'fall-bg' : 'bg-sky-500/15 text-sky-300 border-sky-500/30';

      const lightBadge = (st, label) => {
        const cls = st === 'bull' ? 'rise-bg' : st === 'bear' ? 'fall-bg' : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
        const txt = st === 'bull' ? '偏多訊號' : st === 'bear' ? '偏空警戒' : '中性觀察';
        return `<div class="flex items-center justify-between gap-2">
          <span class="font-semibold text-slate-200">${label}</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded border font-semibold ${cls}">${txt}</span>
        </div>`;
      };

      const res = dec.resonance || {};
      if (dec.rawReport) {
        decEl.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-bold">${escapeHtml(saved.modelTag || '網頁 AI 分析結果')}</span>
              <span class="text-xs px-2.5 py-0.5 rounded-full border font-semibold bg-violet-500/15 text-violet-300 border-violet-500/35">純文字匯入</span>
            </div>
            <span class="text-[11px] text-slate-400">（純文字未含 JSON 價位，右側試算器維持手動調整）</span>
          </div>
          <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-3.5 text-[13px] leading-7 space-y-2 text-slate-200">${renderAiReportHtml(dec.rawReport)}</div>
          <p class="text-[11px] text-slate-500 pt-1">※ 僅供個人研究參考，不構成投資顧問建議</p>
        `;
      } else {
        decEl.innerHTML = `
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <span class="text-sm font-bold">多空格局判定</span>
              <span class="text-xs px-2.5 py-0.5 rounded-full border font-semibold ${stanceCls}">${escapeHtml(stance)}</span>
            </div>
            <div class="flex items-center gap-2 tabular-nums">
              <span class="text-slate-400">綜合評分</span>
              <span class="text-lg font-bold ${score >= 65 ? 'rise-text' : score <= 40 ? 'fall-text' : 'text-sky-400'}">${score} / 100</span>
            </div>
          </div>
          <div class="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div class="h-full ${score >= 65 ? 'bg-rose-500' : score <= 40 ? 'bg-emerald-500' : 'bg-sky-500'}" style="width:${Math.max(0, Math.min(100, score))}%"></div>
          </div>
          <p class="text-slate-200 leading-relaxed">${escapeHtml(dec.summary || '')}</p>
          <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-1">${lightBadge(res.technical?.status, '技術面')}<div class="text-[11px] text-slate-400">${escapeHtml(res.technical?.note || '--')}</div></div>
            <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-1">${lightBadge(res.volumePrice?.status, '量價面')}<div class="text-[11px] text-slate-400">${escapeHtml(res.volumePrice?.note || '--')}</div></div>
            <div class="rounded-lg border border-slate-800 bg-slate-950/70 p-2.5 space-y-1">${lightBadge(res.chips?.status, '籌碼面')}<div class="text-[11px] text-slate-400">${escapeHtml(res.chips?.note || '--')}</div></div>
          </div>
          ${renderHorizonsStripHtml(dec.horizons, { title: '短、中、長期趨勢並列' })}
          ${renderScoreBreakdownHtml(dec.breakdown, score, dec.methodology)}
          ${renderGroundingSourcesHtml(saved.sources, saved.searchQueries)}
          <p class="text-[11px] text-slate-500 pt-1">※ 僅供個人研究參考，不構成投資顧問建議</p>
        `;
      }

      const pl = dec.plan || {};
      const pbRange = pl.pullbackLow && pl.pullbackHigh ? `${pl.pullbackLow} ~ ${pl.pullbackHigh}` : '--';
      const tpRange = pl.takeProfit1 && pl.takeProfit2 ? `${pl.takeProfit1} / ${pl.takeProfit2}` : (pl.takeProfit1 || '--');
      planGrid.innerHTML = `
        <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5">
          <div class="text-[11px] text-slate-400">拉回低接區間</div>
          <div class="font-bold text-sky-400 mt-0.5">${escapeHtml(pbRange)}</div>
        </div>
        <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5">
          <div class="text-[11px] text-slate-400">帶量突破加碼價</div>
          <div class="font-bold text-amber-400 mt-0.5">${pl.breakoutPrice || '--'}</div>
        </div>
        <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5">
          <div class="text-[11px] text-slate-400">分批停利目標價</div>
          <div class="font-bold rise-text mt-0.5">${escapeHtml(String(tpRange))}</div>
        </div>
        <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-2.5">
          <div class="text-[11px] text-slate-400">紀律停損價</div>
          <div class="font-bold fall-text mt-0.5">${pl.stopLossPrice || '--'}</div>
        </div>
      `;
      ratEl.textContent = pl.rationale || '';
    }

    // 預填試算器預設值（不覆寫使用者手動剛輸過的值，僅當空白或切換個股時更新）
    const entryEl = document.getElementById('calcEntryPrice');
    const targetEl = document.getElementById('calcTargetPrice');
    const stopEl = document.getElementById('calcStopPrice');
    if (!entryEl.dataset.forCode || entryEl.dataset.forCode !== code) {
      const pl = saved?.decision?.plan;
      const d = state.diag;
      entryEl.value = pl?.pullbackHigh || (d?.close ? d.close : '');
      targetEl.value = pl?.takeProfit1 || (d?.close ? Math.round(d.close * 1.12 * 100) / 100 : '');
      stopEl.value = pl?.stopLossPrice || (d?.ma20 ? Math.round(d.ma20 * 0.96 * 100) / 100 : '');
      entryEl.dataset.forCode = code;
    }
    renderPositionCalculator();
  }

  function renderFinAiOutputBox(rawText, expectedCode = null, sources = [], searchQueries = [], shareUrl = '') {
    if (expectedCode && state.code !== expectedCode) return;
    latestFinReportRaw = String(rawText || '');
    latestFinSources = Array.isArray(sources) ? sources : [];
    latestFinSearchQueries = Array.isArray(searchQueries) ? searchQueries : [];
    latestFinShareUrl = String(shareUrl || '').trim();
    const el = document.getElementById('finAiOutputBox');
    const toggleBtn = document.getElementById('btnToggleFinRender');
    if (state.finRenderMode === 'raw') {
      el.className = 'rounded-xl bg-slate-950/80 border border-slate-800 p-4 text-xs leading-relaxed whitespace-pre-wrap font-mono text-slate-200 min-h-[120px]';
      el.textContent = latestFinReportRaw;
      if (toggleBtn) toggleBtn.textContent = '📄 原始純文字';
    } else {
      el.className = 'rounded-xl bg-slate-950/80 border border-slate-800 p-4 text-[13px] leading-7 space-y-2 text-slate-200 min-h-[120px]';
      el.innerHTML = renderAiReportHtml(latestFinReportRaw);
      if (toggleBtn) toggleBtn.textContent = '🎨 彩色排版';
    }
    const shareHtml = renderShareLinkBadgeHtml(latestFinShareUrl);
    const srcHtml = renderGroundingSourcesHtml(latestFinSources, latestFinSearchQueries);
    const srcBox = document.getElementById('finAiSourcesBox');
    if (srcBox) {
      srcBox.innerHTML = srcHtml;
      srcBox.classList.toggle('hidden', !srcHtml);
    }
    const modal = document.getElementById('finReportModal');
    if (modal && !modal.classList.contains('hidden') && (!expectedCode || modal.dataset.stockCode === expectedCode)) {
      document.getElementById('finReportModalMeta').textContent = document.getElementById('finAiMeta').textContent;
      document.getElementById('finReportModalBody').innerHTML = renderAiReportHtml(latestFinReportRaw);
      const modalShare = document.getElementById('finReportModalShareLink');
      if (modalShare) {
        modalShare.innerHTML = shareHtml;
        modalShare.classList.toggle('hidden', !shareHtml);
      }
      const modalSrc = document.getElementById('finReportModalSources');
      if (modalSrc) {
        modalSrc.innerHTML = srcHtml;
        modalSrc.classList.toggle('hidden', !srcHtml);
      }
    }
  }

  function renderFinQaSection(showSection = null) {
    const code = state.code;
    const sectionEl = document.getElementById('finQaSection');
    const threadEl = document.getElementById('finQaThread');
    const btnSend = document.getElementById('btnSendFinQa');
    const savedBadgeEl = document.getElementById('finQaSavedBadge');
    const pdfHintEl = document.getElementById('finQaPdfHint');

    const notesAll = loadAllNotes();
    const note = notesAll[code] || {};
    const finBucket = getFinCacheBucket(note);
    const activeProv = String(finBucket.activeProvider || '').trim();
    const activeRec = (activeProv && finBucket.byProvider[activeProv]) || note.finAi || null;

    let shouldShow = showSection;
    if (shouldShow === null) {
      const job = finJobsByCode.get(code);
      shouldShow = shouldShowFinQaSection({
        activeProvider: activeProv,
        hasReport: Boolean(activeRec && activeRec.summary),
        isRunningApiJob: Boolean(job && job.status === 'running'),
      });
    }

    if (sectionEl) sectionEl.classList.toggle('hidden', !shouldShow);
    if (!shouldShow || !threadEl) return;

    const savedHistory = activeProv ? getFinQaHistory(note, activeProv) : [];
    const rt = activeProv ? finQaRuntimeByKey.get(finQaKey(code, activeProv)) || null : null;
    syncAiQuickToggles();

    if (savedBadgeEl) {
      if (savedHistory.length > 0) {
        const rounds = Math.ceil(savedHistory.length / 2);
        savedBadgeEl.textContent = `💾 已儲存 ${rounds} 輪對話（金庫自動同步）`;
        savedBadgeEl.classList.remove('hidden');
      } else {
        savedBadgeEl.textContent = '';
        savedBadgeEl.classList.add('hidden');
      }
    }

    if (pdfHintEl) {
      const hasAttachedPdf = Boolean(
        pendingPdfByCode.get(code) || rt?.pdfFile || rt?.pdfBase64 || rt?.geminiFileUri
      );
      if (activeRec?.pdfName && !hasAttachedPdf) {
        pdfHintEl.textContent = `📎 原報告曾附帶 PDF（${activeRec.pdfName}）；重新整理後若僅做文字續聊可直接追問，如需重新查核 PDF 原文請先於上方重新選檔。`;
        pdfHintEl.classList.remove('hidden');
      } else {
        pdfHintEl.textContent = '';
        pdfHintEl.classList.add('hidden');
      }
    }

    if (btnSend) {
      btnSend.disabled = Boolean(rt && rt.running);
      btnSend.textContent = rt && rt.running ? '思考中...' : '送出追問';
    }

    const displayHistory =
      rt && rt.running && rt.pendingUserMsg ? [...savedHistory, rt.pendingUserMsg] : savedHistory;

    if (displayHistory.length === 0 && !(rt && (rt.running || rt.errorText))) {
      threadEl.innerHTML = `<div class="text-[11px] text-slate-400 italic px-1">尚未開始追問。可點上方常用問題或直接在下方輸入欄追問（例如請 AI 進一步拆解毛利率、存貨或資本支出）。</div>`;
      return;
    }

    const bubbles = displayHistory.map((item) => {
      const dispTs = formatShortCacheTime(item.ts);
      const tsLabel = dispTs === '--' ? '' : dispTs;
      if (item.role === 'user') {
        return `<div class="flex justify-end">
          <div class="rounded-xl bg-sky-600/20 border border-sky-500/40 px-3.5 py-2 text-xs text-slate-100 max-w-[85%] space-y-1">
            <div class="text-[10px] text-sky-300 font-semibold">🙋 你的追問（${escapeHtml(tsLabel)}）</div>
            <div class="whitespace-pre-wrap leading-relaxed">${escapeHtml(item.text || '')}</div>
          </div>
        </div>`;
      }
      const usageBadge = formatUsageBadge(item.usage);
      const srcHtml = renderGroundingSourcesHtml(item.sources, item.searchQueries);
      return `<div class="rounded-xl bg-slate-950/85 border border-slate-800 p-3.5 space-y-2 text-[13px] leading-7 text-slate-200">
        <div class="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400 border-b border-slate-800/80 pb-1.5">
          <span>🤖 ${escapeHtml(item.modelTag || 'AI')} ｜ ${escapeHtml(tsLabel)}</span>
          ${usageBadge ? `<span class="px-2 py-0.5 rounded bg-amber-500/10 text-amber-300 border border-amber-500/30 font-mono">${escapeHtml(usageBadge)}</span>` : ''}
        </div>
        <div class="space-y-1.5">${renderAiReportHtml(item.text || '')}</div>
        ${srcHtml}
      </div>`;
    });

    if (rt && rt.running) {
      bubbles.push(`<div class="rounded-xl border border-sky-500/40 bg-sky-500/10 px-3.5 py-2.5 text-xs text-sky-200">⏳ AI 正在延續財報與 PDF 上下文深入分析您的追問...</div>`);
    } else if (rt && rt.errorText) {
      bubbles.push(`<div class="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200 whitespace-pre-wrap">${escapeHtml(rt.errorText)}</div>`);
    }
    threadEl.innerHTML = bubbles.join('');
    threadEl.scrollTop = threadEl.scrollHeight;
  }

  function renderFinAiSection() {
    const code = state.code;
    const job = finJobsByCode.get(code);
    const btn = document.getElementById('btnRunFinAi');
    const metaEl = document.getElementById('finAiMeta');

    const notesAll = loadAllNotes();
    const finBucket = getFinCacheBucket(notesAll[code]);
    const curProv = getEffectiveConfig().provider || 'gemini';
    const hasCurProvCache = Boolean(finBucket.byProvider[curProv]);
    renderProviderCacheBar('finCacheBar', 'financials', finBucket);

    if (job && job.status === 'running') {
      btn.disabled = true;
      btn.textContent = '🤖 AI 解讀中...';
      const elapsed = Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000));
      metaEl.textContent = `執行中 (${elapsed}s)...`;
      renderFinAiOutputBox(
        `⏳ 正在解讀 ${code} ${state.bundle?.name || ''} 財報資料（${job.modelTag}${job.pdfInfo}）...\n已耗時 ${elapsed} 秒（含 PDF 時通常需 15～60 秒，可先切換其他標的）。`,
        code
      );
      renderFinQaSection(true);
      return;
    }

    btn.disabled = false;
    btn.textContent = hasCurProvCache ? '🔄 重跑 AI 財報解讀（已有快取）' : '🤖 AI 財報體質解讀';

    if (job && job.status === 'error') {
      metaEl.textContent = '呼叫失敗';
      renderFinAiOutputBox(job.errorText, code);
      renderFinQaSection(false);
      return;
    }

    const activeProv = finBucket.activeProvider || '';
    const finAi = (activeProv && finBucket.byProvider[activeProv]) || notesAll[code]?.finAi;
    const showQa = shouldShowFinQaSection({
      activeProvider: activeProv,
      hasReport: Boolean(finAi && finAi.summary),
      isRunningApiJob: false,
    });
    if (finAi && finAi.summary) {
      const uBadge = formatUsageBadge(finAi.usage);
      metaEl.textContent = `模型：${finAi.model} ｜ 最後更新：${finAi.updatedAt}${uBadge ? ' ｜ ' + uBadge : ''}`;
      renderFinAiOutputBox(finAi.summary, code, finAi.sources || [], finAi.searchQueries || [], finAi.shareUrl || '');
    } else {
      metaEl.textContent = '尚未產生';
      renderFinAiOutputBox('尚未產生解析報告，可點擊「⚡ 本機體質診斷（免 Key）」或設定 API Key 後呼叫「🤖 AI 財報體質解讀」。', code);
    }
    renderFinQaSection(showQa);
  }

  function renderPendingPdfUi(code) {
    if (code !== state.code) return;
    const file = pendingPdfByCode.get(code) || null;
    const inp = document.getElementById('finPdfInp');
    if (inp) inp.value = '';
    const lbl = document.getElementById('finPdfLbl');
    const clr = document.getElementById('btnClearPdf');
    if (file) {
      if (lbl) lbl.textContent = `📎 ${file.name} (${(file.size / 1048576).toFixed(2)} MB)`;
      if (clr) clr.classList.remove('hidden');
    } else {
      if (lbl) lbl.textContent = '📎 上傳財報 PDF（選填，Gemini 50MB / Claude 22MB）';
      if (clr) clr.classList.add('hidden');
    }
  }

  function renderFinancialsTab() {
    const code = state.code;
    const isEtf = isCurrentStockEtf();
    const etfNoticeEl = document.getElementById('finEtfNotice');
    const regBodyEl = document.getElementById('finRegularBody');
    if (etfNoticeEl) etfNoticeEl.classList.toggle('hidden', !isEtf);
    if (regBodyEl) regBodyEl.classList.toggle('hidden', isEtf);
    if (isEtf) {
      if (revChart) {
        try { revChart.destroy(); } catch (_) {}
        revChart = null;
      }
      if (qChart) {
        try { qChart.destroy(); } catch (_) {}
        qChart = null;
      }
      return;
    }

    const revRows = [...(state.bundle?.revenues || [])].slice(-12);
    const qRows = getMergedQuarterRows(code);
    const closePrice = state.diag?.close || 0;

    // 推估本益比徽章
    const epsSlice = qRows.slice(0, 4).filter((q) => Number.isFinite(Number(q.eps)));
    let peText = '推估 P/E --';
    if (epsSlice.length > 0 && closePrice > 0) {
      const rawSum = epsSlice.reduce((s, q) => s + Number(q.eps), 0);
      const ttmEps = epsSlice.length === 4 ? rawSum : (rawSum / epsSlice.length) * 4;
      if (ttmEps > 0) {
        peText = `推估本益比 ${(closePrice / ttmEps).toFixed(1)}x（${epsSlice.length === 4 ? '近4季TTM' : epsSlice.length + '季年化'} EPS ${ttmEps.toFixed(2)} 元）`;
      }
    }
    document.getElementById('finValuationBadge').textContent = peText;

    // 季報表
    const tbody = document.getElementById('finQuarterBody');
    const qSlice = qRows.slice(0, 8);
    tbody.innerHTML = qSlice.length
      ? qSlice
          .map((q) => {
            const noteStr = String(q.note || '--');
            const noteKey = `${code}|${q.period}`;
            const isLong = noteStr.length > 16;
            const isExp = expandedFinNotes.has(noteKey);
            const noteHtml = !isLong
              ? escapeHtml(noteStr)
              : isExp
                ? `<div class="whitespace-normal break-words">${escapeHtml(noteStr)} <span class="text-sky-400 text-[10px] ml-1">收合 ▴</span></div>`
                : `<div class="flex items-center gap-1 max-w-[200px]"><span class="truncate text-slate-400">${escapeHtml(noteStr)}</span><span class="text-[10px] text-sky-400 shrink-0">展開 ▾</span></div>`;
            return `<tr class="hover:bg-slate-800/40">
              <td class="py-1.5 px-2 font-mono font-semibold">${escapeHtml(q.period)}</td>
              <td class="py-1.5 px-2 text-right tabular-nums">${fmtNum(q.revenue, 2)}</td>
              <td class="py-1.5 px-2 text-right tabular-nums">${q.grossMargin !== null ? fmtNum(q.grossMargin, 2) + '%' : '--'}</td>
              <td class="py-1.5 px-2 text-right tabular-nums">${q.operatingMargin !== null ? fmtNum(q.operatingMargin, 2) + '%' : '--'}</td>
              <td class="py-1.5 px-2 text-right tabular-nums">${q.netMargin !== null ? fmtNum(q.netMargin, 2) + '%' : '--'}</td>
              <td class="py-1.5 px-2 text-right tabular-nums font-semibold ${pnlClass(q.eps)}">${fmtNum(q.eps, 2)}</td>
              <td class="py-1.5 px-2 ${isLong ? 'cursor-pointer fin-note-expand' : ''}" data-note-key="${escapeHtml(noteKey)}">${noteHtml}</td>
            </tr>`;
          })
          .join('')
      : `<tr><td colspan="7" class="py-6 text-center text-slate-400">查無季度財報資料（ETF 或資料暫缺，可點右上角「+ 手動補錄季報」）</td></tr>`;

    tbody.querySelectorAll('.fin-note-expand').forEach((cell) => {
      cell.addEventListener('click', () => {
        const k = cell.dataset.noteKey;
        if (expandedFinNotes.has(k)) expandedFinNotes.delete(k);
        else expandedFinNotes.add(k);
        renderFinancialsTab();
      });
    });

    // Chart.js 月營收 & 三率圖
    if (typeof globalThis.Chart !== 'undefined') {
      if (revChart) revChart.destroy();
      revChart = new globalThis.Chart(document.getElementById('chartMonthRevenue'), {
        type: 'bar',
        data: {
          labels: revRows.map((r) => r.ym),
          datasets: [
            { type: 'bar', label: '月營收(億)', data: revRows.map((r) => r.revenue), backgroundColor: 'rgba(14,165,233,0.45)', borderColor: '#0ea5e9', borderWidth: 1, yAxisID: 'y' },
            { type: 'line', label: 'YoY %', data: revRows.map((r) => r.yoyPct), borderColor: '#f43f5e', backgroundColor: '#f43f5e', borderWidth: 2, tension: 0.2, yAxisID: 'y1' },
            { type: 'line', label: 'MoM %', data: revRows.map((r) => r.momPct), borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderWidth: 1.5, borderDash: [4, 3], tension: 0.2, yAxisID: 'y1' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#94a3b8', boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { color: 'rgba(51,65,85,0.3)' } },
            y: { position: 'left', ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.3)' } },
            y1: { position: 'right', ticks: { color: '#fb7185', callback: (v) => `${v}%` }, grid: { drawOnChartArea: false } },
          },
        },
      });

      const qAsc = [...qSlice].reverse();
      if (qChart) qChart.destroy();
      qChart = new globalThis.Chart(document.getElementById('chartQuarterMargins'), {
        type: 'bar',
        data: {
          labels: qAsc.map((q) => q.period),
          datasets: [
            { type: 'bar', label: 'EPS (元)', data: qAsc.map((q) => q.eps), backgroundColor: 'rgba(16,185,129,0.45)', borderColor: '#10b981', borderWidth: 1, yAxisID: 'y' },
            { type: 'line', label: '毛利率 %', data: qAsc.map((q) => q.grossMargin), borderColor: '#f43f5e', backgroundColor: '#f43f5e', borderWidth: 2, yAxisID: 'y1' },
            { type: 'line', label: '營益率 %', data: qAsc.map((q) => q.operatingMargin), borderColor: '#f59e0b', backgroundColor: '#f59e0b', borderWidth: 2, yAxisID: 'y1' },
            { type: 'line', label: '淨利率 %', data: qAsc.map((q) => q.netMargin), borderColor: '#38bdf8', backgroundColor: '#38bdf8', borderWidth: 1.5, yAxisID: 'y1' },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { labels: { color: '#94a3b8', boxWidth: 10, font: { size: 11 } } } },
          scales: {
            x: { ticks: { color: '#94a3b8', font: { size: 10 } }, grid: { color: 'rgba(51,65,85,0.3)' } },
            y: { position: 'left', ticks: { color: '#94a3b8' }, grid: { color: 'rgba(51,65,85,0.3)' } },
            y1: { position: 'right', ticks: { color: '#fb7185', callback: (v) => `${v}%` }, grid: { drawOnChartArea: false } },
          },
        },
      });
    }

    document.getElementById('finExtraInput').value = finExtraDraftByCode.get(code) || '';
    renderPendingPdfUi(code);
    renderFinAiSection();
  }

  function renderAnalysisTab() {
    const code = state.code;
    const market = state.bundle?.market || 'TWSE';
    const isEtf = isCurrentStockEtf();
    const yahooSuffix = market === 'TPEx' ? 'TWO' : 'TW';
    const encCode = encodeURIComponent(code);
    const links = [
      { name: 'Goodinfo! 基本/籌碼', url: `https://goodinfo.tw/tw/StockDetail.asp?STOCK_ID=${encCode}` },
      { name: 'Yahoo 奇摩股市', url: `https://tw.stock.yahoo.com/quote/${encCode}.${yahooSuffix}` },
      { name: '鉅亨網台股', url: `https://www.cnyes.com/twstock/${encCode}` },
      ...(isEtf
        ? [
            { name: '證交所 ETF e添富', url: `https://www.twse.com.tw/zh/ETFortune/etfInfo/${encCode}` },
            { name: 'MoneyDJ ETF 成分/折溢價', url: `https://www.moneydj.com/ETF/X/Basic/Basic0004.xdjhtm?etfid=${encCode}.TW` },
          ]
        : [{ name: '公開資訊觀測站(重訊)', url: `https://mops.twse.com.tw/mops/#/web/t146sb05?companyId=${encCode}` }]),
    ];
    document.getElementById('externalLinksBar').innerHTML = links
      .map(
        (l) => `<a href="${escapeHtml(l.url)}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg bg-slate-950 border border-slate-700 hover:border-sky-500 transition">↗ ${escapeHtml(l.name)}</a>`
      )
      .join('');

    const bridgeStock = state.bridge.stocksByCode[code];
    const importBtn = document.getElementById('btnImportBridgeNote');
    if (bridgeStock && bridgeStock.analysis && (bridgeStock.analysis.thesis || bridgeStock.analysis.outlook)) {
      importBtn.classList.remove('hidden');
    } else {
      importBtn.classList.add('hidden');
    }

    const notesAll = loadAllNotes();
    const note = notesAll[code] || {};
    document.getElementById('noteTargetPrice').value = note.targetPrice ?? '';
    document.getElementById('noteStopPrice').value = note.stopLossPrice ?? '';
    document.getElementById('noteThesis').value = note.thesis || '';
    document.getElementById('noteOutlook').value = note.outlook || '';
    document.getElementById('noteCatalysts').value = note.catalysts || '';
    document.getElementById('noteRisks').value = note.risks || '';
    document.getElementById('noteUpdatedAt').textContent = `最後更新：${note.updatedAt || '--'}`;

    const closePrice = state.diag?.close || 0;
    const tp = Number(note.targetPrice);
    const sl = Number(note.stopLossPrice);
    document.getElementById('noteTargetMargin').innerHTML =
      tp > 0 && closePrice > 0
        ? `現價距目標價空間：<span class="${pnlClass((tp - closePrice) / closePrice)} font-bold">${(((tp - closePrice) / closePrice) * 100 >= 0 ? '+' : '')}${(((tp - closePrice) / closePrice) * 100).toFixed(2)}%</span>`
        : '尚未設定目標價';
    const originBox = document.getElementById('noteTargetOriginBox');
    const quickBar = document.getElementById('noteHorizonQuickBar');
    const outHorizonsBox = document.getElementById('outlookHorizonsBox');
    const targetSourceBadge = document.getElementById('noteTargetSourceBadge');
    const targetBasisToggle = document.getElementById('noteTargetBasisToggle');
    const targetBasisPanel = document.getElementById('noteTargetBasisPanel');
    const stopSourceBadge = document.getElementById('noteStopSourceBadge');
    const stopQuickBar = document.getElementById('noteStopQuickBar');
    const tpMeta = resolveTargetPriceMeta({ code, analysis: bridgeStock?.analysis || null }, notesAll);

    if (targetSourceBadge) {
      if (tpMeta.targetPrice) {
        const hSuffix = tpMeta.horizonShort ? `·${tpMeta.horizonShort}` : '';
        targetSourceBadge.className = `tp-origin-badge ${tpMeta.badgeClass}`;
        targetSourceBadge.textContent = `${tpMeta.icon} ${tpMeta.shortLabel}${hSuffix}`;
      } else if (tpMeta.activeProviderLabel) {
        targetSourceBadge.className = 'tp-compare-chip';
        targetSourceBadge.textContent = '目前來源未設';
      } else {
        targetSourceBadge.className = 'hidden';
        targetSourceBadge.textContent = '';
      }
    }

    const hTargets = tpMeta.activeHorizonTargets;
    const activeProvKey = tpMeta.sourceKey || tpMeta.activeProviderKey || '';
    const applyActiveHorizon = (hk) => {
      const picked = hTargets?.[hk];
      if (!picked || !(Number(picked.price) > 0)) return;
      const freshAll = loadAllNotes();
      const cur = freshAll[code] || {};
      const byProv = cur.outlookByProvider && typeof cur.outlookByProvider === 'object' ? cur.outlookByProvider : {};
      const provEntry = activeProvKey && byProv[activeProvKey] ? byProv[activeProvKey] : null;
      freshAll[code] = {
        ...cur,
        targetPrice: picked.price,
        targetPriceSource: activeProvKey || cur.targetPriceSource || '',
        targetPriceModelTag: provEntry?.targetPriceModelTag || provEntry?.modelTag || cur.targetPriceModelTag || '',
        targetPriceHorizon: hk,
        targetPriceBasis: picked.basis || cur.targetPriceBasis || '',
        targetPriceUpdatedAt: todayLocalISO(),
        updatedAt: todayLocalISO(),
      };
      saveAllNotes(freshAll);
      renderAnalysisTab();
      showToast(`已套用「${HORIZON_META[hk].label}」目標價 $${fmtNum(picked.price, 1)}`, 'success');
    };

    if (quickBar) {
      if (hTargets) {
        quickBar.innerHTML = HORIZON_KEYS.map((hk) => {
          const hm = HORIZON_META[hk];
          const item = hTargets[hk];
          if (item && Number(item.price) > 0) {
            const active = Boolean(tpMeta.targetPrice) && tpMeta.horizonKey === hk;
            const tipAttr = item.basis ? ` title="${escapeHtml(item.basis)}"` : '';
            return `<button type="button" data-note-horizon="${hk}" class="note-horizon-pill${active ? ' is-active' : ''}"${tipAttr}>${hm.shortLabel} $${fmtNum(item.price, 1)}${active ? ' ✓' : ''}</button>`;
          }
          return `<span class="note-horizon-pill opacity-45 cursor-default">${hm.shortLabel} 未設</span>`;
        }).join('');
        quickBar.classList.remove('hidden');
        quickBar.querySelectorAll('[data-note-horizon]').forEach((btn) => {
          btn.addEventListener('click', () => applyActiveHorizon(btn.dataset.noteHorizon));
        });
      } else if (!tpMeta.targetPrice && tpMeta.activeProviderLabel) {
        quickBar.innerHTML = `<span class="text-[11px] text-slate-400">目前來源三期均未設目標價（可手動輸入或展開下方對照切換）</span>`;
        quickBar.classList.remove('hidden');
      } else {
        quickBar.innerHTML = '';
        quickBar.classList.add('hidden');
      }
    }

    if (targetBasisToggle && targetBasisPanel) {
      const hDetails = Array.isArray(tpMeta.activeHorizonDetails) ? tpMeta.activeHorizonDetails : [];
      const hasNoTargetNotes = Array.isArray(tpMeta.noTargetNotes) && tpMeta.noTargetNotes.length > 0;
      const basisHtml = hDetails.length > 0
        ? hDetails
            .map((it) => {
              const isAct = Boolean(tpMeta.targetPrice) && tpMeta.horizonKey === it.key;
              const basisText = it.basis || (it.price ? '未附估算依據' : '未提供說明');
              if (it.price && Number(it.price) > 0) {
                return `<button type="button" class="tp-basis-row${isAct ? ' is-active' : ''}" data-basis-pick-h="${it.key}">
                  <div class="tp-basis-row-head">
                    <span class="tp-basis-row-tag">${escapeHtml(it.shortLabel)}：</span>
                    <span class="tp-basis-row-price tabular-nums">$${fmtNum(it.price, 1)}${isAct ? ' ✓' : ''}</span>
                  </div>
                  <div class="tp-basis-row-text">${escapeHtml(basisText)}</div>
                </button>`;
              }
              return `<div class="tp-basis-row is-disabled">
                <div class="tp-basis-row-head">
                  <span class="tp-basis-row-tag">${escapeHtml(it.shortLabel)}：</span>
                  <span class="tp-basis-row-price text-slate-400">未設</span>
                </div>
                <div class="tp-basis-row-text">${escapeHtml(basisText)}</div>
              </div>`;
            })
            .join('')
        : (tpMeta.targetPrice
            ? (tpMeta.basis ? `<div>${escapeHtml(tpMeta.basis)}</div>` : '')
            : (hasNoTargetNotes
                ? tpMeta.noTargetNotes
                    .map((it) => `<div>• <strong class="text-slate-300">${escapeHtml(it.label)}：</strong>${escapeHtml(it.basis)}</div>`)
                    .join('')
                : (tpMeta.noTargetReason ? `<div>${escapeHtml(tpMeta.noTargetReason)}</div>` : '')));
      if (basisHtml) {
        const wasBasisOpen = !targetBasisPanel.classList.contains('hidden');
        const labelBase = tpMeta.targetPrice || hDetails.some((d) => d.price > 0) ? 'ⓘ 估算依據' : 'ⓘ 未設原因';
        const syncToggleText = (isOpen) => {
          targetBasisToggle.textContent = `${labelBase} ${isOpen ? '▴' : '▾'}`;
          targetBasisToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        };
        syncToggleText(wasBasisOpen);
        targetBasisToggle.classList.remove('hidden');
        targetBasisPanel.innerHTML = basisHtml;
        targetBasisPanel.classList.toggle('hidden', !wasBasisOpen);
        targetBasisPanel.querySelectorAll('[data-basis-pick-h]').forEach((btn) => {
          btn.addEventListener('click', () => applyActiveHorizon(btn.dataset.basisPickH));
        });
        targetBasisToggle.onclick = () => {
          const nextOpen = targetBasisPanel.classList.contains('hidden');
          targetBasisPanel.classList.toggle('hidden', !nextOpen);
          syncToggleText(nextOpen);
        };
      } else {
        targetBasisToggle.classList.add('hidden');
        targetBasisToggle.setAttribute('aria-expanded', 'false');
        targetBasisToggle.onclick = null;
        targetBasisPanel.innerHTML = '';
        targetBasisPanel.classList.add('hidden');
      }
    }

    const stopRef = tpMeta.activeStopLossRef || null;
    if (stopSourceBadge) {
      if (stopRef && sl > 0 && Math.abs(sl - stopRef.price) < 1e-6) {
        stopSourceBadge.className = 'tp-compare-chip is-emerald';
        stopSourceBadge.textContent = `${stopRef.icon} ${stopRef.shortLabel} 建議`;
      } else if (sl > 0) {
        stopSourceBadge.className = 'tp-compare-chip';
        stopSourceBadge.textContent = '已設定';
      } else {
        stopSourceBadge.className = 'hidden';
        stopSourceBadge.textContent = '';
      }
    }

    if (stopQuickBar) {
      if (stopRef && stopRef.price > 0) {
        const isApplied = sl > 0 && Math.abs(sl - stopRef.price) < 1e-6;
        stopQuickBar.innerHTML = `<button type="button" id="btnApplySuggestedStop" class="note-horizon-pill${isApplied ? ' is-active' : ''}">${isApplied ? `建議防守 $${fmtNum(stopRef.price, 1)} ✓` : `套用 ${escapeHtml(stopRef.shortLabel)} 建議 $${fmtNum(stopRef.price, 1)}`}</button>`;
        stopQuickBar.classList.remove('hidden');
        const applyBtn = stopQuickBar.querySelector('#btnApplySuggestedStop');
        if (applyBtn) {
          applyBtn.addEventListener('click', () => {
            const freshAll = loadAllNotes();
            const cur = freshAll[code] || {};
            freshAll[code] = {
              ...cur,
              stopLossPrice: stopRef.price,
              updatedAt: todayLocalISO(),
            };
            saveAllNotes(freshAll);
            renderAnalysisTab();
            showToast(`已套用「${stopRef.shortLabel}」建議停損／觀察價 $${fmtNum(stopRef.price, 1)}`, 'success');
          });
        }
      } else {
        stopQuickBar.innerHTML = '';
        stopQuickBar.classList.add('hidden');
      }
    }

    if (outHorizonsBox) {
      const hHtml = renderHorizonsStripHtml(tpMeta.horizons, { title: '基本面短、中、長期趨勢並列（唯讀檢視，不影響下方手寫筆記）' });
      outHorizonsBox.innerHTML = hHtml;
      outHorizonsBox.classList.toggle('hidden', !hHtml);
    }

    if (originBox) {
      const refs = Array.isArray(tpMeta.allProviderRefs) ? tpMeta.allProviderRefs : [];
      if (refs.length > 0) {
        const wasOpen = Boolean(originBox.open);
        const pricedCount = refs.filter((r) => r.hasAnyPrice).length;
        const unpricedCount = refs.length - pricedCount;
        const countText = `共 ${refs.length} 源：${pricedCount} 源有參考價${unpricedCount > 0 ? `、${unpricedCount} 源未設` : ''}`;
        const rowsHtml = refs
          .map((ref, idx) => {
            const rightHtml = ref.horizonTargets
              ? HORIZON_KEYS.map((hk) => {
                  const hm = HORIZON_META[hk];
                  const hItem = ref.horizonTargets[hk];
                  if (hItem && Number(hItem.price) > 0) {
                    const isCombo = ref.isActive && tpMeta.horizonKey === hk;
                    const tipAttr = hItem.basis ? ` title="${escapeHtml(hItem.basis)}"` : '';
                    return `<button type="button" data-alt-pick-prov="${escapeHtml(ref.provider)}" data-alt-pick-h="${hk}" class="note-horizon-pill${isCombo ? ' is-active' : ''}"${tipAttr}>${hm.shortLabel} $${fmtNum(hItem.price, 1)}${isCombo ? ' ✓' : ''}</button>`;
                  }
                  return `<span class="tp-compare-empty-pill">${hm.shortLabel} 未設</span>`;
                }).join('')
              : (ref.targetPrice
                  ? `<button type="button" data-alt-pick-prov="${escapeHtml(ref.provider)}" data-alt-pick-h="legacy" class="note-horizon-pill${ref.isActive ? ' is-active' : ''}">單價 $${fmtNum(ref.targetPrice, 1)}${ref.isActive ? ' ✓' : ''}</button>`
                  : `<span class="tp-compare-empty-pill">三期均未設</span>`);

            const basisPieces = [];
            if (Array.isArray(ref.noTargetNotes) && ref.noTargetNotes.length > 0) {
              for (const n of ref.noTargetNotes) {
                basisPieces.push(`<div>• <strong>${escapeHtml(n.label)}：</strong>${escapeHtml(n.basis)}</div>`);
              }
            } else if (ref.targetPriceBasis) {
              basisPieces.push(`<div>${escapeHtml(ref.targetPriceBasis)}</div>`);
            }
            const hasBasis = basisPieces.length > 0;
            const statusChips = [];
            if (ref.isActive) statusChips.push('<span class="tp-compare-chip is-emerald">採用中</span>');
            else if (ref.isSelectedProvider) statusChips.push('<span class="tp-compare-chip">目前檢視</span>');
            if (ref.isLegacy) statusChips.push('<span class="tp-compare-chip is-amber">舊格式</span>');

            const tsShort = ref.updatedAt ? ref.updatedAt.slice(5, 16) : '';
            return `<div class="tp-compare-item">
              <div class="tp-compare-row">
                <div class="tp-compare-prov">
                  <span class="font-medium">${ref.icon} ${escapeHtml(ref.shortLabel)}</span>
                  ${statusChips.join('')}
                  ${tsShort ? `<span class="text-[10px] text-slate-500 font-mono">${escapeHtml(tsShort)}</span>` : ''}
                </div>
                <div class="tp-compare-pills">
                  ${rightHtml}
                  ${hasBasis ? `<button type="button" class="tp-compare-basis-btn" data-compare-basis-idx="${idx}" title="檢視此來源說明／估算依據" aria-expanded="false">ⓘ</button>` : ''}
                </div>
              </div>
              ${hasBasis ? `<div class="hidden tp-compare-basis-drawer" data-compare-basis-panel="${idx}">${basisPieces.join('')}</div>` : ''}
            </div>`;
          })
          .join('');

        originBox.innerHTML = `<summary class="tp-compare-summary">📊 各家來源目標價對照（${escapeHtml(countText)}｜點此展開比較與切換）</summary>
          <div class="tp-compare-list">${rowsHtml}</div>`;
        originBox.open = wasOpen;
        originBox.classList.remove('hidden');

        originBox.querySelectorAll('[data-compare-basis-idx]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const idx = btn.dataset.compareBasisIdx;
            const panel = originBox.querySelector(`[data-compare-basis-panel="${idx}"]`);
            if (!panel) return;
            const nextOpen = panel.classList.contains('hidden');
            panel.classList.toggle('hidden', !nextOpen);
            btn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
            btn.classList.toggle('is-open', nextOpen);
          });
        });

        originBox.querySelectorAll('[data-alt-pick-prov]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const pKey = btn.dataset.altPickProv;
            const hk = btn.dataset.altPickH;
            const targetRef = refs.find((r) => r.provider === pKey);
            if (!targetRef) return;
            const isLegacyPick = hk === 'legacy';
            const picked = isLegacyPick
              ? (targetRef.targetPrice ? { price: targetRef.targetPrice, basis: targetRef.targetPriceBasis } : null)
              : targetRef.horizonTargets?.[hk];
            if (!picked || !(Number(picked.price) > 0)) return;
            const freshAll = loadAllNotes();
            const cur = freshAll[code] || {};
            const byProv = cur.outlookByProvider && typeof cur.outlookByProvider === 'object' ? cur.outlookByProvider : {};
            const provEntry = byProv[pKey] || null;
            freshAll[code] = {
              ...cur,
              targetPrice: Number(picked.price),
              targetPriceSource: pKey,
              targetPriceModelTag: provEntry?.targetPriceModelTag || provEntry?.modelTag || targetRef.modelTag || pKey,
              targetPriceHorizon: isLegacyPick ? 'legacy' : hk,
              targetPriceBasis: picked.basis || targetRef.targetPriceBasis || '',
              targetPriceUpdatedAt: provEntry?.updatedAt || todayLocalISO(),
              outlookActiveProvider: pKey,
              horizons: provEntry?.horizons || cur.horizons || null,
              horizonTargets: provEntry?.horizonTargets || cur.horizonTargets || null,
              updatedAt: todayLocalISO(),
            };
            saveAllNotes(freshAll);
            renderAnalysisTab();
            const hLabel = isLegacyPick ? '單一目標價' : HORIZON_META[hk].label;
            showToast(`已切換為 ${targetRef.shortLabel}「${hLabel}」$${fmtNum(picked.price, 1)}`, 'success');
          });
        });
      } else {
        originBox.open = false;
        originBox.innerHTML = '';
        originBox.classList.add('hidden');
      }
    }
    document.getElementById('noteStopMargin').innerHTML =
      sl > 0 && closePrice > 0
        ? `現價距停損緩衝：<span class="${pnlClass((closePrice - sl) / closePrice)} font-bold">${(((closePrice - sl) / closePrice) * 100).toFixed(2)}%</span>`
        : '尚未設定停損價';

    const outlookBucket = getOutlookCacheBucket(note);
    const curProv = getEffectiveConfig().provider || 'gemini';
    const hasCurProvCache = Boolean(outlookBucket.byProvider[curProv]);
    renderProviderCacheBar('outlookCacheBar', 'outlook', outlookBucket);

    const job = outlookJobsByCode.get(code);
    const statusEl = document.getElementById('outlookAiStatus');
    const btnOut = document.getElementById('btnRunOutlookAi');
    if (job && job.status === 'running') {
      btnOut.disabled = true;
      btnOut.textContent = '🤖 AI 研究生成中...';
      statusEl.className = 'rounded-xl border border-sky-500/40 bg-sky-500/10 p-3 text-xs text-sky-200 whitespace-pre-wrap';
      statusEl.textContent = `⏳ 正在整理 ${code} ${state.bundle?.name || ''} 基本面與未來展望...`;
    } else if (job && job.status === 'error') {
      btnOut.disabled = false;
      btnOut.textContent = hasCurProvCache ? '🔄 重跑 AI 基本面展望（已有快取）' : '🤖 AI 生成／更新基本面展望';
      statusEl.className = 'rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-200 whitespace-pre-wrap';
      statusEl.textContent = job.errorText;
    } else {
      btnOut.disabled = false;
      btnOut.textContent = hasCurProvCache ? '🔄 重跑 AI 基本面展望（已有快取）' : '🤖 AI 生成／更新基本面展望';
      statusEl.classList.add('hidden');
    }
    const outSrcBox = document.getElementById('outlookSourcesBox');
    if (outSrcBox) {
      const outSrcHtml = renderGroundingSourcesHtml(note.outlookSources, note.outlookSearchQueries);
      outSrcBox.innerHTML = outSrcHtml;
      outSrcBox.classList.toggle('hidden', !outSrcHtml);
    }
  }

  async function loadStockNews(code, force = false) {
    const cleanCode = String(code || '').trim().toUpperCase();
    if (!cleanCode) return;
    const stockName = state.bundle && state.bundle.code === cleanCode ? state.bundle.name : cleanCode;
    const prev = newsStateByCode.get(cleanCode) || { status: 'idle', data: null, error: '', filterText: '' };
    if (prev.status === 'loading') return;

    newsStateByCode.set(cleanCode, { ...prev, status: 'loading', error: '' });
    if (state.code === cleanCode && state.activeTab === 'news') renderNewsTab();

    const cfg = getEffectiveConfig();
    try {
      const data = await fetchStockNews(cleanCode, stockName, { finmindToken: cfg.finmindToken, force });
      const cur = newsStateByCode.get(cleanCode) || prev;
      newsStateByCode.set(cleanCode, { ...cur, status: 'ready', data, error: '' });
      if (state.code === cleanCode && state.activeTab === 'news') renderNewsTab();
      if (force) showToast(`已更新 ${cleanCode} ${stockName} 最新新聞（共 ${data.items.length} 則）`, 'success');
    } catch (err) {
      const cur = newsStateByCode.get(cleanCode) || prev;
      newsStateByCode.set(cleanCode, { ...cur, status: 'error', error: err.message || '抓取新聞失敗' });
      if (state.code === cleanCode && state.activeTab === 'news') renderNewsTab();
      if (force) showToast(`抓取新聞失敗：${err.message}`, 'error');
    }
  }

  function renderNewsTab() {
    const code = state.code;
    const name = state.bundle && state.bundle.code === code ? state.bundle.name : code;
    const metaEl = document.getElementById('newsMeta');
    const linksEl = document.getElementById('newsExternalLinks');
    const listEl = document.getElementById('newsListContainer');
    const searchEl = document.getElementById('newsSearchInput');

    if (linksEl) {
      const qEnc = encodeURIComponent(name && name !== code ? `${code} ${name}` : code);
      const extNews = [
        { label: 'Yahoo 奇摩股市新聞 ↗', url: `https://tw.stock.yahoo.com/quote/${encodeURIComponent(code)}/news` },
        { label: '鉅亨網個股新聞 ↗', url: `https://www.cnyes.com/search/news?keyword=${encodeURIComponent(code)}` },
        { label: 'Google 新聞搜尋 ↗', url: `https://news.google.com/search?q=${qEnc}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant` },
      ];
      linksEl.innerHTML = extNews
        .map(
          (l) =>
            `<a href="${l.url}" target="_blank" rel="noopener noreferrer" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-sky-500/20 border border-slate-700 hover:border-sky-500/40 text-[11px] transition">${escapeHtml(l.label)}</a>`
        )
        .join('');
    }

    let entry = newsStateByCode.get(code);
    if (!entry && state.bundle && state.bundle.code === code) {
      loadStockNews(code, false);
      entry = newsStateByCode.get(code);
    }

    if (searchEl && entry && searchEl.value !== (entry.filterText || '')) {
      searchEl.value = entry.filterText || '';
    }

    if (!entry || entry.status === 'loading') {
      if (metaEl) metaEl.textContent = `正在抓取 ${code} ${name} 近期新聞...`;
      if (listEl) {
        listEl.innerHTML = `<div class="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-slate-400">⏳ 正在從多方新聞來源抓取並依發布時間由新到舊排序...</div>`;
      }
      return;
    }

    if (entry.status === 'error' && (!entry.data || !entry.data.items.length)) {
      if (metaEl) metaEl.textContent = `${code} ${name} 新聞載入異常：${entry.error}`;
      if (listEl) {
        listEl.innerHTML = `<div class="rounded-xl border border-rose-500/35 bg-rose-500/10 p-5 text-center text-rose-200 space-y-1.5">
          <div class="font-semibold">暫時無法從新聞 API 取得即時清單</div>
          <div class="text-[11px] text-rose-300/80">${escapeHtml(entry.error)}（本機離線或來源限制 CORS 時，可直接點擊上方外部新聞頻道 ↗）</div>
        </div>`;
      }
      return;
    }

    const data = entry.data || { items: [], sourcesUsed: [], fetchedAt: '--', fromCache: false };
    const allItems = Array.isArray(data.items) ? data.items : [];
    const q = String(entry.filterText || '').trim().toLowerCase();
    const filtered = q
      ? allItems.filter(
          (it) =>
            String(it.title || '').toLowerCase().includes(q) ||
            String(it.source || '').toLowerCase().includes(q) ||
            String(it.description || '').toLowerCase().includes(q)
        )
      : allItems;

    const srcSummary = data.sourcesUsed && data.sourcesUsed.length > 0 ? data.sourcesUsed.join('＋') : '多來源備援';
    if (metaEl) {
      metaEl.textContent = `${code} ${name}｜來源：${srcSummary}｜顯示 ${filtered.length} / ${allItems.length} 則（由新到舊）｜更新：${data.fetchedAt || '--'}${data.fromCache ? '（快取）' : ''}`;
    }

    if (filtered.length === 0) {
      if (listEl) {
        listEl.innerHTML = `<div class="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-slate-400">
          ${q ? `找不到包含「${escapeHtml(q)}」的新聞標題或摘要。` : `近期查無 ${escapeHtml(code)} ${escapeHtml(name)} 的公開新聞，可點擊上方「外部新聞頻道直達 ↗」檢視。`}
        </div>`;
      }
      return;
    }

    const nowTs = Date.now();
    const recentCutoff = nowTs - 48 * 3600 * 1000;
    listEl.innerHTML = filtered
      .map((item) => {
        const isRecent = Number(item.publishedTs) >= recentCutoff;
        return `
        <article class="rounded-xl border border-slate-800 bg-slate-900/55 hover:border-sky-500/45 hover:bg-slate-900/85 p-3.5 transition space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">${escapeHtml(item.source || '財經新聞')}</span>
              ${isRecent ? `<span class="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/35 text-[10px] font-bold">NEW</span>` : ''}
            </div>
            <time class="font-mono text-slate-400 tabular-nums">${escapeHtml(item.dateStr || '--')}</time>
          </div>
          <h3 class="text-sm font-semibold leading-snug">
            <a href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer" class="text-slate-100 hover:text-sky-400 transition">
              ${escapeHtml(item.title)} <span class="text-[11px] text-sky-400/80">↗</span>
            </a>
          </h3>
          ${item.description ? `<p class="text-[11px] text-slate-400 leading-relaxed">${escapeHtml(item.description)}</p>` : ''}
        </article>`;
      })
      .join('');
  }

  function runAutoLocalDiagnosis({ fromCache = false, force = false, reason = 'load' } = {}) {
    const code = state.code;
    if (!state.bundle || state.bundle.code !== code || !state.diag?.available) {
      return { anyRan: false, tech: false, financials: false, outlook: false };
    }
    const name = state.bundle.name;
    const isEtf = isCurrentStockEtf();
    const notesAll = loadAllNotes();
    const note = notesAll[code] || {};
    const techBucket = getTechCacheBucket(code);
    const finBucket = getFinCacheBucket(note);
    const outlookBucket = getOutlookCacheBucket(note);
    const plan = planAutoStockLocalDiag({
      fromCache,
      force,
      isEtf,
      reason,
      today: todayLocalISO(),
      techLocalEntry: techBucket.byProvider.local || null,
      finLocalEntry: finBucket.byProvider.local || null,
      outlookLocalEntry: outlookBucket.byProvider.local || null,
    });

    const runningTech = techJobsByCode.get(code)?.status === 'running';
    const runningFin = finJobsByCode.get(code)?.status === 'running';
    const runningOutlook = outlookJobsByCode.get(code)?.status === 'running';
    const saveOpts = { preserveActiveProvider: true, silent: true };

    let ranTech = false;
    let ranFin = false;
    let ranOutlook = false;

    if (plan.tech && !runningTech) {
      try {
        const dailyCandles = typeof getEffectiveStockBaseCandles === 'function' ? getEffectiveStockBaseCandles() : state.activeCandles;
        const result = diagnoseTechnicalLocal({
          stockCode: code,
          stockName: name,
          candles: state.activeCandles,
          dailyCandles,
          tf: state.tf,
          isEtf,
          ind: state.ind,
          diag: state.diag,
          instRows: state.bundle.institutional,
          strategyResults: state.strategyResults || [],
          holding: state.bridge.stocksByCode[code] || null,
        });
        saveTechCacheEntry(code, result, 'local', saveOpts);
        const nextTechBucket = getTechCacheBucket(code);
        const entryEl = document.getElementById('calcEntryPrice');
        if (entryEl && nextTechBucket.activeProvider === 'local') {
          entryEl.dataset.forCode = '';
        }
        ranTech = true;
      } catch (_) {}
    }

    if (plan.financials && !runningFin) {
      try {
        const extraNote = (finExtraDraftByCode.get(code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
        const summary = diagnoseFinancials(
          code,
          name,
          state.diag?.close || 0,
          state.bridge.stocksByCode[code] || null,
          getMergedQuarterRows(code),
          state.bundle.revenues || [],
          extraNote
        );
        saveFinCacheEntry(
          code,
          { summary, model: '本機診斷引擎（免 Key）', updatedAt: nowLocalDateTimeStr() },
          'local',
          saveOpts
        );
        ranFin = true;
      } catch (_) {}
    }

    if (plan.outlook && !runningOutlook) {
      try {
        const res = diagnoseFundamentalLocal({
          stockCode: code,
          stockName: name,
          industry: state.bundle.industry,
          isEtf,
          closePrice: state.diag?.close || 0,
          revRows: state.bundle.revenues || [],
          finRows: getMergedQuarterRows(code),
          diag: state.diag,
          instRows: state.bundle.institutional || [],
        });
        saveOutlookCacheEntry(
          code,
          res.outlookObj || {},
          { modelTag: '本機診斷引擎（免 Key）', updatedAt: res.updatedAt },
          'local',
          { preserveActiveProvider: true, preserveUserFields: true, silent: true }
        );
        ranOutlook = true;
      } catch (_) {}
    }

    return { anyRan: ranTech || ranFin || ranOutlook, tech: ranTech, financials: ranFin, outlook: ranOutlook };
  }

  function refreshExistingStockLocalDiagQuietly() {
    const code = state.code;
    if (!state.bundle || state.bundle.code !== code || !state.diag?.available) {
      return { anyRan: false, tech: false, financials: false, outlook: false };
    }
    const name = state.bundle.name;
    const isEtf = isCurrentStockEtf();
    const notesAll = loadAllNotes();
    const note = notesAll[code] || {};
    const techBucket = getTechCacheBucket(code);
    const finBucket = getFinCacheBucket(note);
    const outlookBucket = getOutlookCacheBucket(note);

    const runningTech = techJobsByCode.get(code)?.status === 'running';
    const runningFin = finJobsByCode.get(code)?.status === 'running';
    const runningOutlook = outlookJobsByCode.get(code)?.status === 'running';
    const saveOpts = { preserveActiveProvider: true, silent: true };

    let ranTech = false;
    let ranFin = false;
    let ranOutlook = false;

    if (techBucket.byProvider.local && !runningTech) {
      try {
        const dailyCandles = typeof getEffectiveStockBaseCandles === 'function' ? getEffectiveStockBaseCandles() : state.activeCandles;
        const result = diagnoseTechnicalLocal({
          stockCode: code,
          stockName: name,
          candles: state.activeCandles,
          dailyCandles,
          tf: state.tf,
          isEtf,
          ind: state.ind,
          diag: state.diag,
          instRows: state.bundle.institutional,
          strategyResults: state.strategyResults || [],
          holding: state.bridge.stocksByCode[code] || null,
        });
        saveTechCacheEntry(code, result, 'local', saveOpts);
        const nextTechBucket = getTechCacheBucket(code);
        const entryEl = document.getElementById('calcEntryPrice');
        if (entryEl && nextTechBucket.activeProvider === 'local') {
          entryEl.dataset.forCode = '';
        }
        ranTech = true;
      } catch (_) {}
    }

    if (!isEtf && finBucket.byProvider.local && !runningFin) {
      try {
        const extraNote = (finExtraDraftByCode.get(code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
        const summary = diagnoseFinancials(
          code,
          name,
          state.diag?.close || 0,
          state.bridge.stocksByCode[code] || null,
          getMergedQuarterRows(code),
          state.bundle.revenues || [],
          extraNote
        );
        saveFinCacheEntry(
          code,
          { summary, model: '本機診斷引擎（免 Key）', updatedAt: nowLocalDateTimeStr() },
          'local',
          saveOpts
        );
        ranFin = true;
      } catch (_) {}
    }

    if (outlookBucket.byProvider.local && !runningOutlook) {
      try {
        const res = diagnoseFundamentalLocal({
          stockCode: code,
          stockName: name,
          industry: state.bundle.industry,
          isEtf,
          closePrice: state.diag?.close || 0,
          revRows: state.bundle.revenues || [],
          finRows: getMergedQuarterRows(code),
          diag: state.diag,
          instRows: state.bundle.institutional || [],
        });
        saveOutlookCacheEntry(
          code,
          res.outlookObj || {},
          { modelTag: '本機診斷引擎（免 Key）', updatedAt: res.updatedAt },
          'local',
          { preserveActiveProvider: true, preserveUserFields: true, silent: true }
        );
        ranOutlook = true;
      } catch (_) {}
    }

    return { anyRan: ranTech || ranFin || ranOutlook, tech: ranTech, financials: ranFin, outlook: ranOutlook };
  }

  function handleRunTechLocalDiag() {
    if (!state.bundle || !state.diag?.available) {
      showToast('請先載入個股 K 線資料', 'warn');
      return;
    }
    const code = state.code;
    const name = state.bundle.name;
    const dailyCandles = typeof getEffectiveStockBaseCandles === 'function' ? getEffectiveStockBaseCandles() : state.activeCandles;
    const result = diagnoseTechnicalLocal({
      stockCode: code,
      stockName: name,
      candles: state.activeCandles,
      dailyCandles,
      tf: state.tf,
      isEtf: isCurrentStockEtf(),
      ind: state.ind,
      diag: state.diag,
      instRows: state.bundle.institutional,
      strategyResults: state.strategyResults || [],
      holding: state.bridge.stocksByCode[code] || null,
    });
    techJobsByCode.delete(code);
    saveTechCacheEntry(code, result, 'local');
    document.getElementById('calcEntryPrice').dataset.forCode = '';
    charts.applyAiPriceLinesToChart();
    renderTechTab();
    showToast(`已完成 ${code} ${name} 本機技術快速診斷（免 Key）！`, 'success');
  }

  async function handleRunTechAi() {
    if (!state.bundle || !state.diag?.available) {
      showToast('請先載入個股 K 線資料', 'warn');
      return;
    }
    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const aiCfg = getEffectiveConfig();
    if (!isDemoMode && aiCfg.provider !== 'ollama' && !aiCfg.apiKey) {
      openGeminiWebModal('tech', { fromMissingKey: true });
      return;
    }
    const code = state.code;
    const name = state.bundle.name;
    const prevJob = techJobsByCode.get(code);
    if (prevJob && prevJob.status === 'running') {
      showToast(`${code} 技術決策分析已在執行中`, 'info');
      return;
    }

    const job = { status: 'running', startedAt: Date.now(), errorText: '', timerId: null };
    techJobsByCode.set(code, job);
    job.timerId = setInterval(() => {
      if (state.code === code && state.activeTab === 'tech') renderTechTab();
    }, 1000);
    renderTechTab();

    try {
      const result = await runTechnicalDecision({
        stockCode: code,
        stockName: name,
        candles: state.activeCandles,
        ind: state.ind,
        diag: state.diag,
        instRows: state.bundle.institutional,
        strategyResults: state.strategyResults,
        holding: state.bridge.stocksByCode[code] || null,
      });
      if (job.timerId) clearInterval(job.timerId);
      techJobsByCode.delete(code);

      saveTechCacheEntry(code, result, aiCfg.provider);

      if (state.code === code) {
        document.getElementById('calcEntryPrice').dataset.forCode = '';
        charts.applyAiPriceLinesToChart();
        renderTechTab();
      }
      showToast(`${code} ${name} AI 買賣決策分析完成！`, 'success');
    } catch (err) {
      if (job.timerId) clearInterval(job.timerId);
      const cfg = getEffectiveConfig();
      techJobsByCode.set(code, { status: 'error', errorText: formatAiErrorGuide(err.message, cfg), timerId: null });
      if (state.code === code && state.activeTab === 'tech') renderTechTab();
      showToast(`${code} AI 技術分析失敗：${err.message}`, 'error');
      if (String(err.message).includes('API Key')) openKeyConfigModal();
    }
  }

  async function handleRunFinAi() {
    if (!state.bundle) return;
    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const cfg = getEffectiveConfig();
    if (!isDemoMode && cfg.provider !== 'ollama' && !cfg.apiKey) {
      openGeminiWebModal('financials', { fromMissingKey: true });
      return;
    }
    const code = state.code;
    const name = state.bundle.name;
    const prevJob = finJobsByCode.get(code);
    if (prevJob && prevJob.status === 'running') {
      showToast(`${code} 財報解析已在執行中`, 'info');
      return;
    }

    const pdfFile = pendingPdfByCode.get(code) || null;
    const extraNote = (finExtraDraftByCode.get(code) ?? document.getElementById('finExtraInput').value).trim();
    const pdfInfo = pdfFile ? ` + ${pdfFile.name}` : '';

    const job = {
      status: 'running',
      startedAt: Date.now(),
      modelTag: `${cfg.provider}:${cfg.model}`,
      pdfInfo,
      errorText: '',
      timerId: null,
    };
    finJobsByCode.set(code, job);
    job.timerId = setInterval(() => {
      if (state.code === code && state.activeTab === 'financials') renderFinAiSection();
    }, 1000);
    renderFinAiSection();

    try {
      const useClaudeCache = cfg.provider === 'claude' && Boolean(document.getElementById('chkFinPromptCache')?.checked);
      const res = await runFinancialAnalysis(
        {
          stockCode: code,
          stockName: name,
          closePrice: state.diag?.close || 0,
          holding: state.bridge.stocksByCode[code] || null,
          revRows: state.bundle.revenues || [],
          finRows: getMergedQuarterRows(code),
        },
        pdfFile,
        extraNote,
        { promptCache: useClaudeCache }
      );
      if (job.timerId) clearInterval(job.timerId);
      finJobsByCode.delete(code);

      const { _sessionMeta, ...persistedFinAi } = res;
      saveFinCacheEntry(
        code,
        {
          ...persistedFinAi,
          basePrompt: _sessionMeta?.basePrompt || '',
          pdfName: _sessionMeta?.pdfName || '',
          qaHistory: [],
        },
        cfg.provider
      );

      const rtKey = finQaKey(code, cfg.provider);
      const prevRt = finQaRuntimeByKey.get(rtKey);
      finQaRuntimeByKey.set(rtKey, {
        basePrompt: _sessionMeta?.basePrompt || '',
        pdfFile,
        pdfBase64: _sessionMeta?.pdfBase64 || null,
        geminiFileUri: _sessionMeta?.geminiFileUri || null,
        pdfName: _sessionMeta?.pdfName || '',
        promptCache: useClaudeCache,
        running: false,
        pendingUserMsg: null,
        errorText: '',
        resetSeq: (prevRt?.resetSeq || 0) + 1,
      });

      if (state.code === code && state.activeTab === 'financials') renderFinAiSection();
      showToast(`${code} ${name} AI 財報解讀完成！`, 'success');
    } catch (err) {
      if (job.timerId) clearInterval(job.timerId);
      finJobsByCode.set(code, {
        status: 'error',
        errorText: formatAiErrorGuide(err.message, cfg),
        timerId: null,
      });
      if (state.code === code && state.activeTab === 'financials') renderFinAiSection();
      showToast(`${code} AI 財報解讀失敗：${err.message}`, 'error');
      if (String(err.message).includes('API Key')) openKeyConfigModal();
    }
  }

  async function handleSendFinQa(e) {
    if (e && e.preventDefault) e.preventDefault();
    if (!state.bundle) return;
    const code = state.code;
    const notesCheck = loadAllNotes();
    const noteCheck = notesCheck[code] || {};
    const bucketCheck = getFinCacheBucket(noteCheck);
    const reportProv = String(bucketCheck.activeProvider || '').trim();
    const activeRec = reportProv ? bucketCheck.byProvider[reportProv] : null;
    if (!DIRECT_API_PROVIDERS.has(reportProv) || !activeRec?.summary) {
      showToast('財報多輪追問僅適用於使用 API 產生的財報解讀報告', 'warn');
      renderFinQaSection(false);
      return;
    }
    const inp = document.getElementById('finQaInput');
    const question = (inp?.value || '').trim();
    if (!question) return;

    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const cfg = getEffectiveConfig();
    if (!isDemoMode && cfg.provider !== 'ollama' && !cfg.apiKey) {
      showToast('多輪追問需要 Gemini / Claude / OpenAI API Key（或本機 Ollama），請先於設定窗填入', 'warn');
      openKeyConfigModal();
      return;
    }

    const rtKey = finQaKey(code, reportProv);
    let rt = finQaRuntimeByKey.get(rtKey);
    if (rt && rt.running) {
      showToast(`${code} 財報追問已在執行中`, 'info');
      return;
    }

    if (!rt) {
      const extraNote = (finExtraDraftByCode.get(code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
      const ctx = {
        stockCode: code,
        stockName: state.bundle.name,
        closePrice: state.diag?.close || 0,
        holding: state.bridge.stocksByCode[code] || null,
        revRows: state.bundle.revenues || [],
        finRows: getMergedQuarterRows(code),
      };
      const pdfFile = pendingPdfByCode.get(code) || null;
      rt = {
        basePrompt: activeRec.basePrompt || buildFinancialPrompt(ctx, extraNote),
        pdfFile,
        pdfBase64: null,
        geminiFileUri: null,
        pdfName: pdfFile ? pdfFile.name : activeRec.pdfName || '',
        promptCache: cfg.provider === 'claude' && Boolean(document.getElementById('chkFinPromptCache')?.checked),
        running: false,
        pendingUserMsg: null,
        errorText: '',
        resetSeq: 0,
      };
      finQaRuntimeByKey.set(rtKey, rt);
    } else if (!rt.basePrompt) {
      const extraNote = (finExtraDraftByCode.get(code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
      const ctx = {
        stockCode: code,
        stockName: state.bundle.name,
        closePrice: state.diag?.close || 0,
        holding: state.bridge.stocksByCode[code] || null,
        revRows: state.bundle.revenues || [],
        finRows: getMergedQuarterRows(code),
      };
      rt.basePrompt = activeRec.basePrompt || buildFinancialPrompt(ctx, extraNote);
    }

    const priorHistory = getFinQaHistory(noteCheck, reportProv);
    const reqSeq = rt.resetSeq;
    const userMsg = { role: 'user', text: question, ts: nowLocalDateTimeStr() };
    rt.running = true;
    rt.pendingUserMsg = userMsg;
    rt.errorText = '';
    if (inp) inp.value = '';
    if (state.code === code && state.activeTab === 'financials') renderFinQaSection();

    try {
      const ans = await runFinancialFollowUp(
        {
          basePrompt: rt.basePrompt,
          initialReport: activeRec.summary,
          pdfFile: rt.pdfFile,
          pdfBase64: rt.pdfBase64,
          geminiFileUri: rt.geminiFileUri,
          promptCache: cfg.provider === 'claude' ? rt.promptCache !== false : false,
          history: priorHistory,
        },
        question
      );
      const curRt = finQaRuntimeByKey.get(rtKey);
      if (!curRt || curRt.resetSeq !== reqSeq) return;
      if (ans.pdfBase64) curRt.pdfBase64 = ans.pdfBase64;
      if (ans.geminiFileUri) curRt.geminiFileUri = ans.geminiFileUri;
      const assistantMsg = {
        role: 'assistant',
        text: ans.answer,
        modelTag: ans.modelTag,
        sources: ans.sources || [],
        searchQueries: ans.searchQueries || [],
        usage: ans.usage || null,
        ts: nowLocalDateTimeStr(),
      };
      const latestNote = loadAllNotes()[code] || {};
      const nextHistory = [...getFinQaHistory(latestNote, reportProv), userMsg, assistantMsg];
      saveFinQaHistory(code, reportProv, nextHistory, {
        basePrompt: curRt.basePrompt,
        ...(curRt.pdfName ? { pdfName: curRt.pdfName } : {}),
      });
      curRt.running = false;
      curRt.pendingUserMsg = null;
      curRt.errorText = '';
      if (state.code === code && state.activeTab === 'financials') renderFinQaSection();
    } catch (err) {
      const curRt = finQaRuntimeByKey.get(rtKey);
      if (!curRt || curRt.resetSeq !== reqSeq) return;
      curRt.running = false;
      curRt.pendingUserMsg = null;
      curRt.errorText = formatAiErrorGuide(err.message, cfg);
      if (state.code === code && inp && !inp.value) inp.value = question;
      if (state.code === code && state.activeTab === 'financials') renderFinQaSection();
      showToast(`${code} 財報追問失敗：${err.message}`, 'error');
    }
  }

  function handleRunOutlookLocalDiag() {
    if (!state.bundle) {
      showToast('請先載入個股資料', 'warn');
      return;
    }
    const code = state.code;
    const name = state.bundle.name;
    const res = diagnoseFundamentalLocal({
      stockCode: code,
      stockName: name,
      industry: state.bundle.industry,
      isEtf: isCurrentStockEtf(),
      closePrice: state.diag?.close || 0,
      revRows: state.bundle.revenues || [],
      finRows: getMergedQuarterRows(code),
      diag: state.diag,
      instRows: state.bundle.institutional || [],
    });
    outlookJobsByCode.delete(code);
    saveOutlookCacheEntry(code, res.outlookObj || {}, { modelTag: '本機診斷引擎（免 Key）', updatedAt: res.updatedAt }, 'local');
    if (state.code === code && state.activeTab === 'analysis') renderAnalysisTab();
    showToast(`已依本機資料產生 ${code} ${name} 研究筆記（免 Key）！`, 'success');
  }

  async function handleRunOutlookAi() {
    if (!state.bundle) return;
    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const aiCfg = getEffectiveConfig();
    if (!isDemoMode && aiCfg.provider !== 'ollama' && !aiCfg.apiKey) {
      openGeminiWebModal('outlook', { fromMissingKey: true });
      return;
    }
    const code = state.code;
    const name = state.bundle.name;
    const prevJob = outlookJobsByCode.get(code);
    if (prevJob && prevJob.status === 'running') return;

    const job = { status: 'running', startedAt: Date.now(), errorText: '' };
    outlookJobsByCode.set(code, job);
    if (state.code === code && state.activeTab === 'analysis') renderAnalysisTab();

    try {
      const notesAll = loadAllNotes();
      const res = await runFundamentalOutlook({
        stockCode: code,
        stockName: name,
        industry: state.bundle.industry,
        isEtf: isCurrentStockEtf(),
        closePrice: state.diag?.close || 0,
        revRows: state.bundle.revenues || [],
        finRows: getMergedQuarterRows(code),
        diag: state.diag,
        existingNote: notesAll[code] || {},
      });
      outlookJobsByCode.delete(code);
      saveOutlookCacheEntry(
        code,
        res.outlookObj || {},
        {
          modelTag: `${aiCfg.provider.toUpperCase()} · ${aiCfg.model}`,
          sources: res.sources || [],
          searchQueries: res.searchQueries || [],
          updatedAt: res.updatedAt,
        },
        aiCfg.provider
      );

      if (state.code === code && state.activeTab === 'analysis') renderAnalysisTab();
      showToast(`${code} ${name} 基本面展望已由 AI 更新並儲存！`, 'success');
    } catch (err) {
      const cfg = getEffectiveConfig();
      outlookJobsByCode.set(code, { status: 'error', errorText: formatAiErrorGuide(err.message, cfg) });
      if (state.code === code && state.activeTab === 'analysis') renderAnalysisTab();
      showToast(`${code} AI 生成展望失敗：${err.message}`, 'error');
      if (String(err.message).includes('API Key')) openKeyConfigModal();
    }
  }

  function bindStockTabEvents() {
    // Tab 1 events
    document.getElementById('btnRunTechLocalDiag')?.addEventListener('click', handleRunTechLocalDiag);
    document.getElementById('btnTechGeminiWeb')?.addEventListener('click', () => openGeminiWebModal('tech'));
    document.getElementById('btnRunTechAi').addEventListener('click', handleRunTechAi);
    document.getElementById('btnApplyAiLinesToChart').addEventListener('click', () => {
      state.showAiLines = true;
      document.getElementById('chkShowAiLines').checked = true;
      charts.applyAiPriceLinesToChart();
      showToast('已將 AI 進出場與停損目標線繪製到 K 線圖！', 'success');
    });
    ['calcEntryPrice', 'calcTargetPrice', 'calcStopPrice', 'calcTotalBudget', 'calcMaxRiskPct'].forEach((id) => {
      document.getElementById(id).addEventListener('input', renderPositionCalculator);
    });

    // Tab 2 events
    document.getElementById('btnEtfGoTech')?.addEventListener('click', () => {
      state.activeTab = 'tech';
      renderActiveTab();
    });
    document.getElementById('btnEtfGoAnalysis')?.addEventListener('click', () => {
      state.activeTab = 'analysis';
      renderActiveTab();
    });
    document.getElementById('btnToggleAddFin').addEventListener('click', () =>
      document.getElementById('formAddManualFin').classList.toggle('hidden')
    );
    document.getElementById('btnCancelManualFin').addEventListener('click', () =>
      document.getElementById('formAddManualFin').classList.add('hidden')
    );
    document.getElementById('formAddManualFin').addEventListener('submit', (e) => {
      e.preventDefault();
      const manualAll = loadJsonStorage(MANUAL_FIN_KEY, {});
      const list = manualAll[state.code] || [];
      const period = document.getElementById('manFinPeriod').value.trim();
      const gmRaw = document.getElementById('manFinGm').value.trim();
      const omRaw = document.getElementById('manFinOm').value.trim();
      const nmRaw = document.getElementById('manFinNm').value.trim();
      const entry = {
        period,
        revenue: parseFloat(document.getElementById('manFinRev').value) || 0,
        grossMargin: gmRaw === '' ? null : parseFloat(gmRaw),
        operatingMargin: omRaw === '' ? null : parseFloat(omRaw),
        netMargin: nmRaw === '' ? null : parseFloat(nmRaw),
        eps: parseFloat(document.getElementById('manFinEps').value) || 0,
        note: document.getElementById('manFinNote').value.trim() || '手動補錄',
      };
      const idx = list.findIndex((x) => x.period === period);
      if (idx !== -1) list[idx] = entry;
      else list.push(entry);
      manualAll[state.code] = list;
      saveJsonStorage(MANUAL_FIN_KEY, manualAll);
      document.getElementById('formAddManualFin').classList.add('hidden');
      e.target.reset();
      renderFinancialsTab();
      showToast(`已儲存 ${state.code} ${period} 財報！`, 'success');
    });

    document.getElementById('finExtraInput').addEventListener('input', (e) => {
      finExtraDraftByCode.set(state.code, e.target.value);
    });
    document.getElementById('finPdfInp').addEventListener('change', (e) => {
      const f = e.target.files[0] || null;
      if (f) pendingPdfByCode.set(state.code, f);
      else pendingPdfByCode.delete(state.code);
      const prefix = `${state.code}::`;
      for (const [k, rt] of finQaRuntimeByKey.entries()) {
        if (!k.startsWith(prefix)) continue;
        rt.pdfFile = f;
        rt.pdfBase64 = null;
        rt.geminiFileUri = null;
        rt.pdfName = f ? f.name : '';
      }
      renderPendingPdfUi(state.code);
      renderFinQaSection();
    });
    document.getElementById('btnClearPdf').addEventListener('click', () => {
      pendingPdfByCode.delete(state.code);
      const prefix = `${state.code}::`;
      for (const [k, rt] of finQaRuntimeByKey.entries()) {
        if (!k.startsWith(prefix)) continue;
        rt.pdfFile = null;
        rt.pdfBase64 = null;
        rt.geminiFileUri = null;
        rt.pdfName = '';
      }
      renderPendingPdfUi(state.code);
      renderFinQaSection();
    });

    document.getElementById('formFinQa')?.addEventListener('submit', handleSendFinQa);
    document.getElementById('btnClearFinQa')?.addEventListener('click', () => {
      const notesAll = loadAllNotes();
      const finBucket = getFinCacheBucket(notesAll[state.code]);
      const activeProv = String(finBucket.activeProvider || '').trim();
      if (activeProv) {
        clearFinQaHistory(state.code, activeProv);
        const rt = finQaRuntimeByKey.get(finQaKey(state.code, activeProv));
        if (rt) {
          rt.running = false;
          rt.pendingUserMsg = null;
          rt.errorText = '';
          rt.resetSeq += 1;
        }
      }
      renderFinQaSection();
      showToast('已清除本檔財報追問對話', 'info');
    });
    document.querySelectorAll('.js-fin-qa-chip').forEach((chip) =>
      chip.addEventListener('click', () => {
        const inp = document.getElementById('finQaInput');
        if (!inp) return;
        inp.value = chip.textContent.trim();
        inp.focus();
      })
    );
    document.querySelectorAll('.js-gemini-search-chk').forEach((chk) =>
      chk.addEventListener('change', (e) => {
        const checked = Boolean(e.target.checked);
        const cur = getEffectiveConfig();
        saveConfig({ ...cur, geminiSearchGrounding: checked });
        const modalChk = document.getElementById('cfgGeminiSearchGrounding');
        if (modalChk) modalChk.checked = checked;
        syncAiQuickToggles();
        showToast(checked ? '已開啟 Gemini Google 連網即時搜尋' : '已關閉 Gemini Google 連網搜尋', 'info');
      })
    );

    document.getElementById('btnLocalFinDiag').addEventListener('click', () => {
      if (!state.bundle) return;
      if (finJobsByCode.get(state.code)?.status === 'running') {
        showToast('AI 解析進行中，請稍候', 'info');
        return;
      }
      finJobsByCode.delete(state.code);
      const extraNote = (finExtraDraftByCode.get(state.code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
      const summary = diagnoseFinancials(
        state.code,
        state.bundle.name,
        state.diag?.close || 0,
        state.bridge.stocksByCode[state.code] || null,
        getMergedQuarterRows(state.code),
        state.bundle.revenues || [],
        extraNote
      );
      saveFinCacheEntry(state.code, { summary, model: '本機診斷引擎（免 Key）', updatedAt: nowLocalDateTimeStr() }, 'local');
      renderFinAiSection();
      showToast('已完成本機財報體質診斷！', 'success');
    });

    document.getElementById('btnFinGeminiWeb')?.addEventListener('click', () => openGeminiWebModal('financials'));
    document.getElementById('btnRunFinAi').addEventListener('click', handleRunFinAi);
    document.getElementById('btnCopyFinPrompt').addEventListener('click', async () => {
      if (!state.bundle) return;
      const prompt = buildFinancialPrompt(
        {
          stockCode: state.code,
          stockName: state.bundle.name,
          closePrice: state.diag?.close || 0,
          holding: state.bridge.stocksByCode[state.code] || null,
          revRows: state.bundle.revenues || [],
          finRows: getMergedQuarterRows(state.code),
        },
        document.getElementById('finExtraInput').value.trim()
      );
      try {
        await navigator.clipboard.writeText(prompt);
        showToast('已複製完整財報 Prompt 到剪貼簿！', 'success');
      } catch (_) {
        showToast('無法存取剪貼簿，請手動複製', 'warn');
      }
    });
    document.getElementById('btnToggleFinRender').addEventListener('click', () => {
      state.finRenderMode = state.finRenderMode === 'rich' ? 'raw' : 'rich';
      renderFinAiOutputBox(latestFinReportRaw, null, latestFinSources, latestFinSearchQueries, latestFinShareUrl);
    });
    document.getElementById('btnExpandFinModal').addEventListener('click', () => {
      const modal = document.getElementById('finReportModal');
      modal.dataset.stockCode = state.code;
      document.getElementById('finReportModalTitle').textContent = `${state.code} ${state.bundle?.name || ''} — 財報深度解析報告`;
      document.getElementById('finReportModalMeta').textContent = document.getElementById('finAiMeta').textContent;
      document.getElementById('finReportModalBody').innerHTML = renderAiReportHtml(latestFinReportRaw);
      const modalShare = document.getElementById('finReportModalShareLink');
      if (modalShare) {
        const shareHtml = renderShareLinkBadgeHtml(latestFinShareUrl);
        modalShare.innerHTML = shareHtml;
        modalShare.classList.toggle('hidden', !shareHtml);
      }
      const modalSrc = document.getElementById('finReportModalSources');
      if (modalSrc) {
        const srcHtml = renderGroundingSourcesHtml(latestFinSources, latestFinSearchQueries);
        modalSrc.innerHTML = srcHtml;
        modalSrc.classList.toggle('hidden', !srcHtml);
      }
      modal.classList.remove('hidden');
    });
    document.getElementById('btnCloseFinReportModal').addEventListener('click', () =>
      document.getElementById('finReportModal').classList.add('hidden')
    );

    // Tab 3 events
    document.getElementById('btnLocalOutlookDiag')?.addEventListener('click', handleRunOutlookLocalDiag);
    document.getElementById('btnOutlookGeminiWeb')?.addEventListener('click', () => openGeminiWebModal('outlook'));
    document.getElementById('btnRunOutlookAi').addEventListener('click', handleRunOutlookAi);
    document.getElementById('btnImportBridgeNote').addEventListener('click', () => {
      const bs = state.bridge.stocksByCode[state.code];
      if (!bs || !bs.analysis) return;
      const notesAll = loadAllNotes();
      const hasLegacyTp = Number(bs.analysis.targetPrice) > 0;
      notesAll[state.code] = {
        ...(notesAll[state.code] || {}),
        ...bs.analysis,
        ...(hasLegacyTp
          ? {
              targetPriceSource: 'ledger_import',
              targetPriceModelTag: '帳務舊筆記',
              targetPriceBasis: '自帳務本舊欄位（stock.analysis）匯入至看盤頁研究筆記',
              targetPriceUpdatedAt: bs.analysis.updatedAt || todayLocalISO(),
            }
          : {}),
      };
      saveAllNotes(notesAll);
      renderAnalysisTab();
      showToast(`已從持股帳務系統匯入 ${state.code} 研究筆記！`, 'success');
    });
    document.getElementById('btnSaveNote').addEventListener('click', () => {
      const notesAll = loadAllNotes();
      const curNote = notesAll[state.code] || {};
      const tp = document.getElementById('noteTargetPrice').value.trim();
      const sl = document.getElementById('noteStopPrice').value.trim();
      const parsedTp = tp ? parseFloat(tp) : null;
      const nextTp = Number.isFinite(parsedTp) && parsedTp > 0 ? parsedTp : null;
      const prevTpRaw = Number(curNote.targetPrice);
      const prevTp = Number.isFinite(prevTpRaw) && prevTpRaw > 0 ? prevTpRaw : null;
      let tpOriginFields;
      if (nextTp === null) {
        tpOriginFields = {
          targetPriceSource: '',
          targetPriceModelTag: '',
          targetPriceBasis: '',
          targetPriceUpdatedAt: '',
          targetPriceHorizon: '',
        };
      } else if (prevTp === null || Math.abs(nextTp - prevTp) > 1e-6) {
        tpOriginFields = {
          targetPriceSource: 'manual',
          targetPriceModelTag: '手動設定',
          targetPriceBasis: '由使用者於看盤頁「個人目標價」欄位手動輸入並儲存',
          targetPriceUpdatedAt: todayLocalISO(),
          targetPriceHorizon: 'manual',
        };
      } else {
        tpOriginFields = {
          targetPriceSource: curNote.targetPriceSource || '',
          targetPriceModelTag: curNote.targetPriceModelTag || '',
          targetPriceBasis: curNote.targetPriceBasis || '',
          targetPriceUpdatedAt: curNote.targetPriceUpdatedAt || curNote.updatedAt || '',
          targetPriceHorizon: curNote.targetPriceHorizon || '',
        };
      }
      notesAll[state.code] = {
        ...curNote,
        targetPrice: nextTp,
        ...tpOriginFields,
        stopLossPrice: sl ? parseFloat(sl) : null,
        thesis: document.getElementById('noteThesis').value.trim(),
        outlook: document.getElementById('noteOutlook').value.trim(),
        catalysts: document.getElementById('noteCatalysts').value.trim(),
        risks: document.getElementById('noteRisks').value.trim(),
        updatedAt: todayLocalISO(),
      };
      saveAllNotes(notesAll);
      renderAnalysisTab();
      showToast(`已儲存 ${state.code} 研究與展望筆記！`, 'success');
    });

    // Tab News events
    document.getElementById('btnRefreshNews').addEventListener('click', () => {
      if (state.code) loadStockNews(state.code, true);
    });
    document.getElementById('newsSearchInput').addEventListener('input', (e) => {
      const code = state.code;
      const cur = newsStateByCode.get(code) || { status: 'idle', data: null, error: '', filterText: '' };
      newsStateByCode.set(code, { ...cur, filterText: e.target.value });
      if (state.activeTab === 'news') renderNewsTab();
    });
  }

  function clearFinQaRuntime() {
    finQaRuntimeByKey.clear();
  }

  return {
    clearJob,
    clearFinQaRuntime,
    getFinExtraDraft,
    renderQuickDiagnosis,
    renderPositionCalculator,
    renderTechTab,
    renderFinAiOutputBox,
    renderFinQaSection,
    renderFinAiSection,
    renderPendingPdfUi,
    renderFinancialsTab,
    renderAnalysisTab,
    loadStockNews,
    renderNewsTab,
    runAutoLocalDiagnosis,
    refreshExistingStockLocalDiagQuietly,
    handleRunTechLocalDiag,
    handleRunTechAi,
    handleRunFinAi,
    handleSendFinQa,
    handleRunOutlookLocalDiag,
    handleRunOutlookAi,
    bindStockTabEvents,
  };
}
