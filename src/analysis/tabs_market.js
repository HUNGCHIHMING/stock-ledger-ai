import {
  fetchMarketBundle,
  fetchMarketHistoryBackfill,
  getRequiredHistoryStartDate,
  fetchMarketNews,
} from '../data/index.js';
import { calcAll, calcQuickDiagnosis } from '../indicators/index.js';
import { renderGuideBadgeHtml } from '../shared/guide_tour.js';
import {
  getEffectiveConfig,
  formatAiErrorGuide,
  renderGroundingSourcesHtml,
  renderAiReportHtml,
  renderStructuredPlanHtml,
  renderHorizonsStripHtml,
  buildMarketPrompt,
  diagnoseMarketLocal,
  runMarketAnalysis,
} from '../ai/index.js';
import { escapeHtml } from '../shared/format.js';
import {
  fmtNum,
  fmtInt,
  pnlClass,
  showToast,
  loadMarketCacheBucket,
  saveMarketCacheEntry,
  planAutoMarketLocalDiag,
  renderProviderCacheBar,
  renderScoreBreakdownHtml,
} from './cache.js';
import { MKT_META } from './charts.js';

export function createMarketTabs({
  state,
  marketState,
  charts,
  getMarketRawCandles,
  openGeminiWebModal,
  openKeyConfigModal,
  syncAppModeUi,
}) {
  let marketSyncRunId = 0;
  let marketSyncAbortCtrl = null;

  function setMarketSyncBanner(visible, text = '') {
    const bar = document.getElementById('marketHistorySyncBar');
    const txtEl = document.getElementById('marketHistorySyncText');
    if (!bar) return;
    if (!visible) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    if (txtEl && text) txtEl.textContent = text;
  }

  function cancelMarketHistorySync() {
    marketSyncRunId++;
    if (marketSyncAbortCtrl) {
      try {
        marketSyncAbortCtrl.abort();
      } catch (_) {}
      marketSyncAbortCtrl = null;
    }
    setMarketSyncBanner(false);
  }

  function updateMarketHeaderSub() {
    const b = marketState.bundle;
    if (!b) return;
    const latestTaiex = b?.taiex?.[b.taiex.length - 1];
    const firstTaiex = b?.taiex?.[0];
    const span = firstTaiex && latestTaiex ? `｜ 區間 ${firstTaiex.time}~${latestTaiex.time}` : '';
    document.getElementById('headerStockSub').textContent = `台股大盤戰情室（加權 / 櫃買 / 台指期）｜ 最新交易日 ${latestTaiex?.time || '--'}${span} (${b.fromCache ? '本日快取' : '即時抓取'})`;
  }

  async function ensureMarketHistoryForRange() {
    if (state.appMode !== 'market' || !marketState.bundle) return;
    const targetKeys = marketState.viewMode === 'grid' ? ['taiex', 'tpex', 'tx'] : [marketState.selectedKey];
    const loadedMap = marketState.bundle.fullHistoryLoadedByKey || {};
    const pendingKeys = targetKeys.filter((k) => {
      const candles = getMarketRawCandles(k);
      if (!candles.length) return false;
      const latest = candles[candles.length - 1].time;
      const earliest = candles[0].time;
      const targetStart = getRequiredHistoryStartDate(marketState.range, latest);
      if (!targetStart) return false;
      if (loadedMap[k]) return false;
      return targetStart === 'ALL' || earliest > targetStart;
    });

    if (pendingKeys.length === 0) {
      setMarketSyncBanner(false);
      return;
    }

    cancelMarketHistorySync();
    const runId = marketSyncRunId;
    const ctrl = new AbortController();
    marketSyncAbortCtrl = ctrl;
    const cfg = getEffectiveConfig();
    const rangeLabel = String(marketState.range || '').toUpperCase() === 'ALL' ? '全部' : marketState.range;

    try {
      for (const k of pendingKeys) {
        if (runId !== marketSyncRunId || state.appMode !== 'market') return;
        const meta = MKT_META[k] || { name: k };
        const curCandles = getMarketRawCandles(k);
        if (!curCandles.length) continue;
        const targetStart = getRequiredHistoryStartDate(marketState.range, curCandles[curCandles.length - 1].time);
        if (!targetStart) continue;

        setMarketSyncBanner(true, `⏳ 正在分批同步${meta.name}歷史資料（${rangeLabel}，已載入至 ${curCandles[0].time.slice(0, 7)}）...`);
        const res = await fetchMarketHistoryBackfill(k, marketState.bundle, targetStart, {
          finmindToken: cfg.finmindToken,
          signal: ctrl.signal,
          onProgress: (prog) => {
            if (runId !== marketSyncRunId || !marketState.bundle) return;
            if (k === 'tx') {
              marketState.bundle.txDay = prog.txDay || marketState.bundle.txDay;
              marketState.bundle.txNight = prog.txNight || marketState.bundle.txNight;
            } else {
              marketState.bundle[k] = prog.candles || marketState.bundle[k];
            }
            setMarketSyncBanner(true, `⏳ 正在分批同步${meta.name}歷史資料（${rangeLabel}，已載入至 ${String(prog.earliestDate || '').slice(0, 7)}）...`);
            updateMarketHeaderSub();
            renderMarketIndexCards();
            charts.renderMarketCharts();
          },
        });
        if (runId !== marketSyncRunId || !marketState.bundle) return;
        if (k === 'tx') {
          marketState.bundle.txDay = res.txDay || marketState.bundle.txDay;
          marketState.bundle.txNight = res.txNight || marketState.bundle.txNight;
        } else if (Array.isArray(res.candles) && res.candles.length > 0) {
          marketState.bundle[k] = res.candles;
        }
        marketState.bundle.fullHistoryLoadedByKey = Object.assign({}, marketState.bundle.fullHistoryLoadedByKey, {
          [k]: Boolean(res.fullHistoryLoaded),
        });
        updateMarketHeaderSub();
        renderMarketIndexCards();
        charts.renderMarketCharts();

        if (res.rateLimited) {
          showToast(`FinMind API 達請求上限，${meta.name}已保留目前已載入資料`, 'warn');
          break;
        }
        if (res.error && !res.aborted) {
          showToast(`${meta.name}歷史資料補抓中斷：${res.error}`, 'warn');
        }
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      if (runId === marketSyncRunId) {
        showToast(`大盤歷史資料同步失敗：${err?.message || String(err)}`, 'warn');
      }
    } finally {
      if (runId === marketSyncRunId) {
        marketSyncAbortCtrl = null;
        setMarketSyncBanner(false);
      }
    }
  }

  function updateMarketSegmentedControls() {
    document.querySelectorAll('.mkt-view-btn').forEach((b) => {
      const active = b.dataset.mktView === marketState.viewMode;
      b.className = `mkt-view-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });
    document.querySelectorAll('.mkt-tf-btn').forEach((b) => {
      const active = b.dataset.mktTf === marketState.tf;
      b.className = `mkt-tf-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });
    document.querySelectorAll('.mkt-range-btn').forEach((b) => {
      const active = b.dataset.mktRange === marketState.range;
      b.className = `mkt-range-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });
    document.querySelectorAll('.mkt-tx-session-btn').forEach((b) => {
      const active = b.dataset.txSession === marketState.txSession;
      b.className = `mkt-tx-session-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-amber-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });
    document.querySelectorAll('.mkt-sub-btn').forEach((b) => {
      const active = b.dataset.mktSub === marketState.subMode;
      b.className = `mkt-sub-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });
    document.querySelectorAll('.mkt-panel-tab').forEach((b) => {
      const active = b.dataset.mktTab === marketState.activeTab;
      b.className = `mkt-panel-tab py-3 px-2 whitespace-nowrap transition ${active ? 'tab-btn-active' : 'tab-btn-inactive'}`;
    });
    document.querySelectorAll('.mkt-tab-content').forEach((p) => p.classList.add('hidden'));
    const curPanel = document.getElementById(`mkt-panel-${marketState.activeTab}`);
    if (curPanel) curPanel.classList.remove('hidden');

    document.querySelectorAll('.mkt-news-cat-btn').forEach((b) => {
      const active = b.dataset.mktNewsCat === marketState.newsFilter;
      b.className = `mkt-news-cat-btn px-2.5 py-1 rounded-md transition ${active ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'}`;
    });

    const singlePanel = document.getElementById('marketSingleChartPanel');
    const gridPanel = document.getElementById('marketGridChartPanel');
    const overlayCtrl = document.getElementById('mktOverlayControls');
    if (singlePanel) singlePanel.classList.toggle('hidden', marketState.viewMode !== 'single');
    if (gridPanel) gridPanel.classList.toggle('hidden', marketState.viewMode !== 'grid');
    if (overlayCtrl) overlayCtrl.classList.toggle('hidden', marketState.viewMode !== 'single');
  }

  function renderMarketUsMacroBar() {
    const el = document.getElementById('marketUsMacroBar');
    if (!el) return;
    const list = marketState.bundle?.usMacro || [];
    if (list.length === 0) {
      el.innerHTML = `<span class="text-slate-400 font-medium">🌎 美股前夜風向（美股四大指數／台積電 ADR）：尚無資料或查詢逾時</span>`;
      return;
    }
    const chips = list
      .map((u) => {
        const bg = u.changePct > 0 ? 'rise-bg' : u.changePct < 0 ? 'fall-bg' : 'bg-slate-800 text-slate-300 border-slate-700';
        const sign = u.changePct >= 0 ? '+' : '';
        const diffSign = u.change >= 0 ? '+' : '';
        const tip = `${u.label} (${u.symbol}) 昨收 ${fmtNum(u.close, 2)}，漲跌 ${diffSign}${fmtNum(u.change, 2)} (${sign}${u.changePct.toFixed(2)}%)｜交易日 ${u.date}`;
        return `
          <div title="${escapeHtml(tip)}" class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900/90 border border-slate-800 tabular-nums">
            <span class="font-semibold text-slate-200">${escapeHtml(u.label)}</span>
            <span class="text-[10px] font-mono text-slate-400">${escapeHtml(u.symbol)}</span>
            <span class="font-bold text-slate-100">${fmtNum(u.close, 2)}</span>
            <span class="px-1.5 py-0.5 rounded border text-[11px] font-semibold ${bg}">${sign}${u.changePct.toFixed(2)}%</span>
          </div>`;
      })
      .join('');
    const refDate = list[0]?.date || '--';
    el.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span class="text-slate-300 font-semibold">🌎 美股前夜風向：</span>
        ${chips}
      </div>
      <span class="text-[11px] text-slate-400 font-mono tabular-nums">美股最近收盤 ${escapeHtml(refDate)}</span>
    `;
  }

  function renderMarketIndexCards() {
    const el = document.getElementById('marketIndexCards');
    if (!el) return;
    if (!marketState.bundle) {
      el.innerHTML = `<div class="col-span-full rounded-2xl card-surface p-4 text-xs text-slate-400">正在載入加權指數、櫃買指數與台指期資料...</div>`;
      return;
    }
    const keys = ['taiex', 'tpex', 'tx'];
    el.innerHTML = keys
      .map((k) => {
        const meta = MKT_META[k];
        const raw = getMarketRawCandles(k);
        const selected = marketState.selectedKey === k;
        if (!raw.length) {
          return `
            <button type="button" data-pick-mkt="${k}" class="text-left rounded-2xl card-surface p-4 transition ${selected ? 'ring-2 ring-sky-500 bg-sky-500/5' : 'hover:border-slate-600'}">
              <div class="flex items-center justify-between">
                <span class="text-sm font-bold text-slate-200">${meta.name}</span>
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 font-mono">${meta.code}</span>
              </div>
              <div class="text-xs text-slate-400 mt-3">暫無報價資料（${k === 'tx' ? (marketState.txSession === 'after_market' ? '夜盤' : '日盤') : 'FinMind'}）</div>
            </button>`;
        }
        const ind = calcAll(raw);
        const diag = calcQuickDiagnosis(raw, ind, []);
        const last = raw[raw.length - 1];
        const chg = diag?.change || 0;
        const chgPct = diag?.changePct || 0;
        const sign = chg >= 0 ? '+' : '';
        const d = meta.decimals;
        const volText =
          k === 'tx'
            ? `成交量 ${fmtInt(last.volume)} 口 ｜ OI ${fmtInt(last.openInterest || 0)}（${last.contractDate}）`
            : `成交金額 ${fmtNum(last.volume, 1)} 億元（${last.time}）`;
        const maBadge =
          diag?.ma20 && diag?.ma60
            ? diag.close >= diag.ma20 && diag.close >= diag.ma60
              ? '<span class="px-1.5 py-0.5 rounded rise-bg border text-[10px] font-semibold">站上月／季線</span>'
              : diag.close >= diag.ma20
              ? '<span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[10px]">月線之上</span>'
              : '<span class="px-1.5 py-0.5 rounded fall-bg border text-[10px] font-semibold">位於月線下</span>'
            : '';
        const txTag = k === 'tx' ? ` (${marketState.txSession === 'after_market' ? '夜盤' : '日盤'})` : '';
        return `
          <button type="button" data-pick-mkt="${k}" class="text-left rounded-2xl card-surface p-4 transition ${selected ? 'ring-2 ring-sky-500 bg-sky-500/10' : 'hover:border-slate-600'}">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2">
                <span class="text-sm sm:text-base font-bold text-slate-100">${meta.name}${txTag}</span>
                ${selected ? '<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-600 text-white font-semibold">主圖檢視中</span>' : ''}
              </div>
              ${maBadge}
            </div>
            <div class="flex items-baseline gap-2.5 mt-2 tabular-nums">
              <span class="text-2xl font-bold ${pnlClass(chg)}">${fmtNum(last.close, d)}</span>
              <span class="text-xs font-semibold ${pnlClass(chg)}">${sign}${chg.toFixed(d)} (${sign}${chgPct.toFixed(2)}%)</span>
            </div>
            <div class="flex items-center justify-between gap-2 text-[11px] text-slate-400 mt-2 tabular-nums">
              <span class="truncate">${escapeHtml(volText)}</span>
              <span class="font-mono shrink-0">20MA乖離 ${diag?.bias20Pct !== null ? (diag.bias20Pct >= 0 ? '+' : '') + diag.bias20Pct.toFixed(2) + '%' : '--'}</span>
            </div>
          </button>`;
      })
      .join('');

    el.querySelectorAll('[data-pick-mkt]').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.selectedKey = b.dataset.pickMkt;
        if (marketState.viewMode === 'grid') marketState.viewMode = 'single';
        renderMarketView();
        ensureMarketHistoryForRange();
      })
    );
  }

  function renderMarketDiagGrid() {
    const el = document.getElementById('marketDiagGrid');
    if (!el) return;
    const b = marketState.bundle;
    if (!b) {
      el.innerHTML = '';
      return;
    }

    const basis = b.basis;
    const basisCard = basis
      ? `
        <div class="rounded-2xl card-surface p-4">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span class="inline-flex items-center gap-1">期現貨正逆價差 ${renderGuideBadgeHtml('market-basis', '查看正逆價差算式')}</span>
            <span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300">${basis.points >= 0 ? '正價差' : '逆價差'}</span>
          </div>
          <div class="flex items-baseline gap-2 mt-1.5 tabular-nums">
            <span class="text-xl font-bold ${pnlClass(basis.points)}">${basis.points >= 0 ? '+' : ''}${basis.points.toFixed(1)}</span>
            <span class="text-xs font-semibold ${pnlClass(basis.points)}">(${basis.pct >= 0 ? '+' : ''}${basis.pct.toFixed(2)}%)</span>
          </div>
          <div class="text-[11px] text-slate-400 mt-2 tabular-nums">台指 ${fmtNum(basis.txClose, 0)} vs 加權 ${fmtNum(basis.taiexClose, 0)}（${basis.date}）</div>
        </div>`
      : `<div class="rounded-2xl card-surface p-4"><div class="text-xs text-slate-400">期現貨正逆價差</div><div class="text-xs text-slate-500 mt-3">暫無同步日期資料</div></div>`;

    const rs = b.relativeStrength || {};
    const d5 = rs.diff5dPct;
    const styleLabel =
      d5 === null ? '--' : d5 >= 1.2 ? '大型權值領先' : d5 <= -1.2 ? '中小型股強勢' : '結構均衡輪動';
    const rsCard = `
      <div class="rounded-2xl card-surface p-4">
        <div class="flex items-center justify-between text-xs text-slate-400">
          <span>權值 vs 櫃買強弱 (5D)</span>
          <span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">${styleLabel}</span>
        </div>
        <div class="flex items-baseline gap-2 mt-1.5 tabular-nums">
          <span class="text-lg font-bold ${pnlClass(rs.taiex5dPct)}">加權 ${rs.taiex5dPct !== null ? (rs.taiex5dPct >= 0 ? '+' : '') + rs.taiex5dPct.toFixed(2) + '%' : '--'}</span>
          <span class="text-xs font-semibold ${pnlClass(rs.tpex5dPct)}">vs 櫃買 ${rs.tpex5dPct !== null ? (rs.tpex5dPct >= 0 ? '+' : '') + rs.tpex5dPct.toFixed(2) + '%' : '--'}</span>
        </div>
        <div class="text-[11px] text-slate-400 mt-2 tabular-nums">20D 差值：${rs.diff20dPct !== null ? (rs.diff20dPct >= 0 ? '+' : '') + rs.diff20dPct.toFixed(2) + '%' : '--'}（正值＝權值偏強）</div>
      </div>`;

    const inst5 = (b.marketInst || []).slice(-5);
    const sumInst = inst5.reduce(
      (acc, r) => {
        acc.fNet += r.foreign; acc.tNet += r.trust; acc.dNet += r.dealer; acc.total += r.total;
        return acc;
      },
      { fNet: 0, tNet: 0, dNet: 0, total: 0 }
    );
    const fmtYi = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
    const instCard = `
      <div class="rounded-2xl card-surface p-4">
        <div class="flex items-center justify-between gap-2 text-xs text-slate-400">
          <span>三大法人近 ${inst5.length || 5} 日現貨</span>
          <span class="font-bold tabular-nums ${pnlClass(sumInst.total)}">${inst5.length ? `${fmtYi(sumInst.total)} 億` : '--'}</span>
        </div>
        ${
          inst5.length
            ? `<div class="mt-2 space-y-1 text-[11px] font-mono tabular-nums">
                <div class="flex justify-between"><span class="text-sky-400">外資</span><span class="${pnlClass(sumInst.fNet)} font-semibold">${fmtYi(sumInst.fNet)} 億</span></div>
                <div class="flex justify-between"><span class="text-purple-400">投信</span><span class="${pnlClass(sumInst.tNet)} font-semibold">${fmtYi(sumInst.tNet)} 億</span></div>
                <div class="flex justify-between"><span class="text-amber-400">自營</span><span class="${pnlClass(sumInst.dNet)} font-semibold">${fmtYi(sumInst.dNet)} 億</span></div>
              </div>`
            : `<div class="text-[11px] text-slate-500 mt-3">暫無三大法人現貨統計</div>`
        }
      </div>`;

    const latestOi = (b.futuresOi || []).slice(-1)[0] || null;
    const oiCard = latestOi
      ? `
        <div class="rounded-2xl card-surface p-4">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span class="inline-flex items-center gap-1">外資台指期未平倉 ${renderGuideBadgeHtml('market-oi', '查看期貨未平倉說明')}</span>
            <span class="font-mono text-[10px] text-slate-400">${escapeHtml(latestOi.date)}</span>
          </div>
          <div class="flex items-baseline gap-2 mt-1.5 tabular-nums">
            <span class="text-xl font-bold ${pnlClass(latestOi.foreignOiNet)}">${latestOi.foreignOiNet >= 0 ? '+' : ''}${fmtInt(latestOi.foreignOiNet)} 口</span>
            <span class="text-xs font-semibold ${pnlClass(latestOi.foreignOiDiff)}">${latestOi.foreignOiDiff !== null ? `日${latestOi.foreignOiDiff >= 0 ? '+' : ''}${fmtInt(latestOi.foreignOiDiff)}` : ''}</span>
          </div>
          <div class="text-[11px] text-slate-400 mt-2 tabular-nums">投信 ${fmtInt(latestOi.trustOiNet)} 口 ｜ 自營 ${fmtInt(latestOi.dealerOiNet)} 口</div>
        </div>`
      : `<div class="rounded-2xl card-surface p-4"><div class="text-xs text-slate-400">外資台指期未平倉</div><div class="text-xs text-slate-500 mt-3">暫無期貨未平倉資料</div></div>`;

    const latestM = (b.margin || []).slice(-1)[0] || null;
    const marginCard = latestM
      ? `
        <div class="rounded-2xl card-surface p-4">
          <div class="flex items-center justify-between text-xs text-slate-400">
            <span>大盤融資餘額</span>
            <span class="font-mono text-[10px] text-slate-400">${escapeHtml(latestM.date)}</span>
          </div>
          <div class="flex items-baseline gap-2 mt-1.5 tabular-nums">
            <span class="text-xl font-bold text-slate-100">${latestM.marginYi !== null ? fmtNum(latestM.marginYi, 1) + ' 億' : '--'}</span>
            <span class="text-xs font-semibold ${pnlClass(latestM.marginDiffYi)}">${latestM.marginDiffYi !== null ? `${latestM.marginDiffYi >= 0 ? '+' : ''}${latestM.marginDiffYi.toFixed(1)} 億` : ''}</span>
          </div>
          <div class="text-[11px] text-slate-400 mt-2 tabular-nums">融券餘額 ${latestM.shortBalance !== null ? fmtInt(latestM.shortBalance) + ' 張' : '--'}</div>
        </div>`
      : `<div class="rounded-2xl card-surface p-4"><div class="text-xs text-slate-400">大盤融資餘額</div><div class="text-xs text-slate-500 mt-3">暫無融資融券資料</div></div>`;

    el.innerHTML = `${basisCard}${rsCard}${instCard}${oiCard}${marginCard}`;
  }

  function renderMarketAiTab() {
    const statusBox = document.getElementById('mktAiStatusBox');
    const card = document.getElementById('mktDecisionCard');
    const metaEl = document.getElementById('mktAiMeta');
    if (!card || !metaEl) return;

    const job = marketState.aiJob;
    if (statusBox) {
      if (job && job.status === 'running') {
        const sec = Math.max(0, Math.floor((Date.now() - job.startedAt) / 1000));
        statusBox.className = 'rounded-xl border border-sky-500/40 bg-sky-500/10 p-3.5 text-xs text-sky-200 whitespace-pre-wrap';
        statusBox.textContent = `⏳ AI 正在綜合分析三指數、期現籌碼與台股新聞...（已等待 ${sec} 秒）`;
      } else if (job && job.status === 'error') {
        statusBox.className = 'rounded-xl border border-rose-500/45 bg-rose-500/10 p-3.5 text-xs text-rose-200 whitespace-pre-wrap';
        statusBox.textContent = job.errorText;
      } else {
        statusBox.className = 'hidden';
      }
    }

    const mktBucket = loadMarketCacheBucket();
    const cached = mktBucket.activeProvider ? mktBucket.byProvider[mktBucket.activeProvider] : null;
    const curProv = getEffectiveConfig().provider || 'gemini';
    const hasCurProvCache = Boolean(mktBucket.byProvider[curProv]);
    renderProviderCacheBar('mktCacheBar', 'market', mktBucket);
    const mktBtn = document.getElementById('btnRunMarketAi');
    if (mktBtn && (!job || job.status !== 'running')) {
      mktBtn.textContent = hasCurProvCache ? '🔄 重跑 AI 大盤分析（已有快取）' : '🤖 執行 AI 大盤分析';
    }

    if (!cached || !cached.decision) {
      metaEl.textContent = '尚未產生大盤分析';
      card.innerHTML = `<div class="text-slate-400 py-4 text-center">點擊上方「⚡ 本機快速診斷（免 Key）」或「🤖 執行 AI 大盤分析」產生大盤多空溫度計、建議持股水位與三指數關鍵支撐壓力位。</div>`;
      return;
    }

    const d = cached.decision;
    metaEl.textContent = `${cached.modelTag || 'AI'} ｜ 最後更新：${cached.updatedAt || '--'}`;
    if (d.rawReport) {
      card.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2">
            <span class="px-2.5 py-1 rounded-lg border font-bold bg-violet-500/15 text-violet-300 border-violet-500/35">${escapeHtml(cached.modelTag || '網頁 AI 大盤研判')}</span>
            <span class="text-xs text-slate-400">純文字匯入模式</span>
          </div>
        </div>
        <div class="rounded-xl bg-slate-950/75 border border-slate-800 p-4 text-[13px] leading-7 space-y-2 text-slate-200">${renderAiReportHtml(d.rawReport)}</div>
        <p class="text-[11px] text-slate-500 pt-1">※ 僅供個人研究參考，不構成投資顧問建議</p>
      `;
      return;
    }
    const score = Number(d.score) || 0;
    const scoreCls = score >= 65 ? 'rise-text' : score <= 40 ? 'fall-text' : 'text-amber-400';
    const stanceCls = /偏多/.test(d.stance) ? 'rise-bg' : /偏空/.test(d.stance) ? 'fall-bg' : 'bg-amber-500/15 text-amber-300 border-amber-500/35';

    const dims = d.dimensions || {};
    const dimItems = [
      { key: 'technical', label: '技術面位階（三指數）' },
      { key: 'chips', label: '法人與期貨融資籌碼' },
      { key: 'macro', label: '美股 ADR 與期現價差' },
      { key: 'news', label: '台股頭條與消息面' },
    ];
    const lightBadge = (st) => {
      if (st === 'bull') return `<span class="px-1.5 py-0.5 rounded rise-bg border text-[10px] font-semibold">偏多</span>`;
      if (st === 'bear') return `<span class="px-1.5 py-0.5 rounded fall-bg border text-[10px] font-semibold">警戒</span>`;
      return `<span class="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700 text-[10px]">中性</span>`;
    };

    const lv = d.levels || {};
    const bridgeHoldLine =
      state.bridge.available && state.bridge.holdingCount > 0
        ? `<div class="text-[11px] text-emerald-300 mt-1 tabular-nums">💼 本機帳務目前持有 ${state.bridge.holdingCount} 檔（市值 NT$ ${fmtInt(state.bridge.totalMarketValue)}）</div>`
        : '';

    card.innerHTML = `
      <div class="grid grid-cols-1 md:grid-cols-12 gap-3.5 items-stretch">
        <div class="md:col-span-7 rounded-xl bg-slate-950/70 border border-slate-800 p-4 space-y-2.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2.5">
              <span class="px-2.5 py-1 rounded-lg border font-bold ${stanceCls}">${escapeHtml(d.stance || '--')}</span>
              <span class="text-2xl font-bold tabular-nums ${scoreCls}">${score} <span class="text-xs text-slate-400 font-normal">/ 100 分</span></span>
            </div>
            <span class="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">${escapeHtml(d.styleCall || '風格均衡')}</span>
          </div>
          <div class="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
            <div class="h-full bg-gradient-to-r from-emerald-500 via-amber-400 to-rose-500" style="width:${Math.max(0, Math.min(100, score))}%"></div>
          </div>
          <p class="text-slate-200 leading-relaxed">${escapeHtml(d.summary || '--')}</p>
        </div>

        <div class="md:col-span-5 rounded-xl bg-slate-950/70 border border-slate-800 p-4 flex flex-col justify-between">
          <div>
            <div class="text-slate-400">建議持股水位區間</div>
            <div class="text-2xl font-bold text-sky-400 mt-1 tabular-nums">${d.recommendedExposureMin ?? '--'}% ～ ${d.recommendedExposureMax ?? '--'}%</div>
            <div class="text-[11px] text-slate-400 mt-1">保留 ${Math.max(0, 100 - (Number(d.recommendedExposureMax) || 50))}%～${Math.max(0, 100 - (Number(d.recommendedExposureMin) || 30))}% 現金機動彈性</div>
            ${bridgeHoldLine}
          </div>
          <div class="grid grid-cols-3 gap-2 pt-3 mt-3 border-t border-slate-800 tabular-nums text-[11px]">
            <div>
              <div class="text-slate-400">加權支撐／壓力</div>
              <div class="text-sky-300 font-mono font-semibold">${lv.taiex?.support1 ?? '--'} / ${lv.taiex?.resistance1 ?? '--'}</div>
            </div>
            <div>
              <div class="text-slate-400">櫃買支撐／壓力</div>
              <div class="text-sky-300 font-mono font-semibold">${lv.tpex?.support1 ?? '--'} / ${lv.tpex?.resistance1 ?? '--'}</div>
            </div>
            <div>
              <div class="text-slate-400">台指期支撐／壓力</div>
              <div class="text-sky-300 font-mono font-semibold">${lv.tx?.support1 ?? '--'} / ${lv.tx?.resistance1 ?? '--'}</div>
            </div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        ${dimItems
          .map((item) => {
            const r = dims[item.key] || {};
            return `
            <div class="rounded-xl bg-slate-950/70 border border-slate-800 p-3 space-y-1.5">
              <div class="flex items-center justify-between gap-2">
                <span class="font-semibold text-slate-200">${item.label}</span>
                ${lightBadge(r.status)}
              </div>
              <p class="text-[11px] text-slate-400 leading-relaxed">${escapeHtml(r.note || '--')}</p>
            </div>`;
          })
          .join('')}
      </div>

      ${renderHorizonsStripHtml(d.horizons, { title: '短、中、長期大盤趨勢並列' })}

      <div class="rounded-xl bg-slate-950/70 border border-slate-800 p-3.5 space-y-2">
        <div class="font-bold text-slate-200">具體盤勢與部位執行建議</div>
        <div id="mktActionPlanBody" class="text-slate-300 leading-relaxed">${renderStructuredPlanHtml(d.actionPlan)}</div>
      </div>
      ${renderScoreBreakdownHtml(d.breakdown, score, d.methodology)}
      ${renderGroundingSourcesHtml(cached.sources, cached.searchQueries)}
      <p class="text-[11px] text-slate-500 pt-1">※ 僅供個人研究參考，不構成投資顧問建議</p>
    `;
  }

  function renderMarketNewsTab() {
    const metaEl = document.getElementById('mktNewsMeta');
    const listEl = document.getElementById('mktNewsListContainer');
    if (!listEl) return;

    if (marketState.newsStatus === 'idle') {
      loadMarketNews(false);
      return;
    }
    if (marketState.newsStatus === 'loading') {
      if (metaEl) metaEl.textContent = '正在從鉅亨網抓取最新台股與大盤新聞...';
      listEl.innerHTML = `<div class="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-slate-400">⏳ 載入台股新聞中...</div>`;
      return;
    }
    if (marketState.newsStatus === 'error') {
      if (metaEl) metaEl.textContent = `台股新聞讀取失敗：${marketState.newsError || '網路或服務異常'}`;
      listEl.innerHTML = `<div class="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-rose-200">無法取得台股新聞：${escapeHtml(marketState.newsError || '請稍後重試')}</div>`;
      return;
    }

    const data = marketState.newsData || { items: [] };
    const allItems = data.items || [];
    const q = marketState.newsSearch.trim().toLowerCase();
    const cat = marketState.newsFilter;
    const filtered = allItems.filter((it) => {
      if (cat !== 'all' && it.categoryTag !== cat) return false;
      if (q) {
        return (
          String(it.title || '').toLowerCase().includes(q) ||
          String(it.description || '').toLowerCase().includes(q) ||
          String(it.source || '').toLowerCase().includes(q)
        );
      }
      return true;
    });

    if (metaEl) {
      const srcStr = data.sourcesUsed && data.sourcesUsed.length ? data.sourcesUsed.join('＋') : '鉅亨網';
      metaEl.textContent = `來源：${srcStr}｜顯示 ${filtered.length} / ${allItems.length} 則（由新到舊）｜更新：${data.fetchedAt || '--'}${data.fromCache ? '（快取）' : ''}`;
    }

    if (filtered.length === 0) {
      listEl.innerHTML = `<div class="rounded-xl border border-slate-800 bg-slate-900/50 p-6 text-center text-slate-400">找不到符合條件的台股新聞，可切換分類或清除篩選條件。</div>`;
      return;
    }

    const recentCutoff = Date.now() - 48 * 3600 * 1000;
    listEl.innerHTML = filtered
      .map((item) => {
        const isRecent = Number(item.publishedTs) >= recentCutoff;
        return `
        <article class="rounded-xl border border-slate-800 bg-slate-900/55 hover:border-sky-500/45 hover:bg-slate-900/85 p-3.5 transition space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div class="flex flex-wrap items-center gap-2">
              <span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">${escapeHtml(item.categoryTag || '大盤焦點')}</span>
              <span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">${escapeHtml(item.source || '鉅亨網')}</span>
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

  function renderMarketActiveTab() {
    updateMarketSegmentedControls();
    if (marketState.activeTab === 'ai') renderMarketAiTab();
    else if (marketState.activeTab === 'news') renderMarketNewsTab();
  }

  function renderMarketView() {
    if (state.appMode !== 'market') return;
    syncAppModeUi();
    updateMarketSegmentedControls();

    const b = marketState.bundle;
    const banner = document.getElementById('marketDataBanner');
    if (b && b.warnings && b.warnings.length > 0 && banner) {
      banner.classList.remove('hidden');
      document.getElementById('marketDataBannerText').textContent = `資料提示：${b.warnings.join('；')}`;
    } else if (banner) {
      banner.classList.add('hidden');
    }

    document.title = '大盤戰情室 (加權 / 櫃買 / 台指期) - 台股 AI 技術看盤與決策系統';
    if (b) {
      updateMarketHeaderSub();
    }

    renderMarketUsMacroBar();
    renderMarketIndexCards();
    renderMarketDiagGrid();
    charts.renderMarketCharts();
    renderMarketActiveTab();
  }

  function runAutoMarketLocalDiagnosis({ fromCache = false, force = false } = {}) {
    if (!marketState.bundle) return false;
    if (marketState.aiJob && marketState.aiJob.status === 'running') return false;
    const mktBucket = loadMarketCacheBucket();
    const plan = planAutoMarketLocalDiag({
      fromCache,
      force,
      marketLocalEntry: mktBucket.byProvider.local || null,
    });
    if (!plan.ai) return false;
    try {
      const res = diagnoseMarketLocal({
        bundle: marketState.bundle,
        txSession: marketState.txSession,
        newsItems: marketState.newsData?.items || [],
        bridge: state.bridge,
      });
      saveMarketCacheEntry(res, 'local', { preserveActiveProvider: true, silent: true });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function loadMarketData(force = false) {
    if (marketState.loading && !force) return;
    if (force) cancelMarketHistorySync();
    marketState.loading = true;
    if (state.appMode === 'market') {
      document.getElementById('headerStockSub').textContent = '正在抓取加權指數、櫃買指數、台指期與大盤籌碼...';
    }
    const cfg = getEffectiveConfig();
    try {
      marketState.bundle = await fetchMarketBundle({ finmindToken: cfg.finmindToken, force });
      runAutoMarketLocalDiagnosis({
        fromCache: Boolean(marketState.bundle?.fromCache),
        force: Boolean(force),
      });
      if (state.appMode === 'market') {
        renderMarketView();
        ensureMarketHistoryForRange();
        if (force) showToast('已更新大盤三指數與籌碼最新資料！', 'success');
      }
    } catch (err) {
      const banner = document.getElementById('marketDataBanner');
      if (banner) {
        banner.classList.remove('hidden');
        document.getElementById('marketDataBannerText').textContent = err.message;
      }
      showToast(err.message, 'error');
    } finally {
      marketState.loading = false;
    }
  }

  function refreshExistingMarketLocalDiagQuietly() {
    if (!marketState.bundle) return false;
    if (marketState.aiJob && marketState.aiJob.status === 'running') return false;
    const mktBucket = loadMarketCacheBucket();
    if (!mktBucket.byProvider.local) return false;
    try {
      const res = diagnoseMarketLocal({
        bundle: marketState.bundle,
        txSession: marketState.txSession,
        newsItems: marketState.newsData?.items || [],
        bridge: state.bridge,
      });
      saveMarketCacheEntry(res, 'local', { preserveActiveProvider: true, silent: true });
      if (state.appMode === 'market' && mktBucket.activeProvider === 'local') {
        charts.applyMarketAiPriceLines();
        if (marketState.activeTab === 'ai') renderMarketAiTab();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  async function loadMarketNews(force = false) {
    if (marketState.newsStatus === 'loading' && !force) return;
    marketState.newsStatus = 'loading';
    if (state.appMode === 'market' && marketState.activeTab === 'news') renderMarketNewsTab();
    try {
      const res = await fetchMarketNews({ force });
      marketState.newsStatus = 'ready';
      marketState.newsData = res;
      marketState.newsError = '';
      refreshExistingMarketLocalDiagQuietly();
      if (state.appMode === 'market' && marketState.activeTab === 'news') renderMarketNewsTab();
      if (force) showToast(`已更新台股大盤新聞（共 ${res.items.length} 則）`, 'success');
    } catch (err) {
      marketState.newsStatus = 'error';
      marketState.newsError = err.message || '抓取失敗';
      if (state.appMode === 'market' && marketState.activeTab === 'news') renderMarketNewsTab();
    }
  }

  function handleRunMarketLocalDiag() {
    if (!marketState.bundle) {
      showToast('請先等待大盤資料載入完成', 'warn');
      return;
    }
    const res = diagnoseMarketLocal({
      bundle: marketState.bundle,
      txSession: marketState.txSession,
      newsItems: marketState.newsData?.items || [],
      bridge: state.bridge,
    });
    saveMarketCacheEntry(res, 'local');
    marketState.aiJob = null;
    charts.applyMarketAiPriceLines();
    renderMarketAiTab();
    showToast('已完成本機大盤快速診斷（免 Key）！', 'success');
  }

  async function handleRunMarketAi() {
    if (!marketState.bundle) {
      showToast('請先等待大盤資料載入完成', 'warn');
      return;
    }
    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const aiCfg = getEffectiveConfig();
    if (!isDemoMode && aiCfg.provider !== 'ollama' && !aiCfg.apiKey) {
      openGeminiWebModal('market', { fromMissingKey: true });
      return;
    }
    if (marketState.aiJob && marketState.aiJob.status === 'running') {
      showToast('AI 大盤分析正在執行中', 'info');
      return;
    }
    const timerId = setInterval(() => {
      if (state.appMode === 'market' && marketState.activeTab === 'ai') renderMarketAiTab();
    }, 1000);
    marketState.aiJob = { status: 'running', startedAt: Date.now(), errorText: '', timerId };
    renderMarketAiTab();

    try {
      const res = await runMarketAnalysis({
        bundle: marketState.bundle,
        txSession: marketState.txSession,
        newsItems: marketState.newsData?.items || [],
        bridge: state.bridge,
      });
      clearInterval(timerId);
      marketState.aiJob = null;
      saveMarketCacheEntry(res, aiCfg.provider);
      charts.applyMarketAiPriceLines();
      renderMarketAiTab();
      showToast('AI 大盤綜合分析完成！', 'success');
    } catch (err) {
      clearInterval(timerId);
      const cfg = getEffectiveConfig();
      marketState.aiJob = { status: 'error', errorText: formatAiErrorGuide(err.message, cfg), timerId: null };
      if (state.appMode === 'market' && marketState.activeTab === 'ai') renderMarketAiTab();
      showToast(`AI 大盤分析失敗：${err.message}`, 'error');
      if (String(err.message).includes('API Key')) openKeyConfigModal();
    }
  }

  function bindMarketEvents() {
    document.getElementById('btnRetryMarketFetch')?.addEventListener('click', () => loadMarketData(true));
    document.querySelectorAll('.mkt-view-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.viewMode = b.dataset.mktView;
        updateMarketSegmentedControls();
        charts.renderMarketCharts();
        ensureMarketHistoryForRange();
      })
    );
    document.querySelectorAll('.mkt-tf-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.tf = b.dataset.mktTf;
        updateMarketSegmentedControls();
        charts.renderMarketCharts();
      })
    );
    document.querySelectorAll('.mkt-range-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.range = b.dataset.mktRange;
        updateMarketSegmentedControls();
        charts.renderMarketCharts();
        ensureMarketHistoryForRange();
      })
    );
    document.getElementById('btnStopMarketSync')?.addEventListener('click', () => {
      cancelMarketHistorySync();
      showToast('已停止大盤歷史資料同步，保留目前已載入區間', 'info');
    });
    document.querySelectorAll('.mkt-tx-session-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.txSession = b.dataset.txSession;
        renderMarketView();
        ensureMarketHistoryForRange();
      })
    );
    document.querySelectorAll('.mkt-sub-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.subMode = b.dataset.mktSub;
        updateMarketSegmentedControls();
        charts.renderMarketCharts();
      })
    );
    ['chkMktShowMa', 'chkMktShowBoll', 'chkMktShowAiLines'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', (e) => {
        if (id === 'chkMktShowMa') marketState.showMa = e.target.checked;
        if (id === 'chkMktShowBoll') marketState.showBoll = e.target.checked;
        if (id === 'chkMktShowAiLines') marketState.showAiLines = e.target.checked;
        charts.renderMarketCharts();
      });
    });
    document.querySelectorAll('[data-zoom-mkt]').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.selectedKey = b.dataset.zoomMkt;
        marketState.viewMode = 'single';
        renderMarketView();
        ensureMarketHistoryForRange();
      })
    );
    document.querySelectorAll('.mkt-panel-tab').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.activeTab = b.dataset.mktTab;
        renderMarketActiveTab();
      })
    );
    document.querySelectorAll('.mkt-news-cat-btn').forEach((b) =>
      b.addEventListener('click', () => {
        marketState.newsFilter = b.dataset.mktNewsCat;
        renderMarketNewsTab();
        updateMarketSegmentedControls();
      })
    );
    document.getElementById('mktNewsSearchInput')?.addEventListener('input', (e) => {
      marketState.newsSearch = e.target.value;
      renderMarketNewsTab();
    });
    document.getElementById('btnRefreshMktNews')?.addEventListener('click', () => loadMarketNews(true));
    document.getElementById('btnRunMarketLocalDiag')?.addEventListener('click', handleRunMarketLocalDiag);
    document.getElementById('btnMarketGeminiWeb')?.addEventListener('click', () => openGeminiWebModal('market'));
    document.getElementById('btnRunMarketAi')?.addEventListener('click', handleRunMarketAi);
    document.getElementById('btnApplyMktLinesToChart')?.addEventListener('click', () => {
      marketState.showAiLines = true;
      const chk = document.getElementById('chkMktShowAiLines');
      if (chk) chk.checked = true;
      if (marketState.viewMode !== 'single') {
        marketState.viewMode = 'single';
        updateMarketSegmentedControls();
        charts.renderMarketCharts();
      } else {
        charts.applyMarketAiPriceLines();
      }
      showToast('已將支撐／壓力價位線繪製到大盤 K 線圖！', 'success');
    });
    document.getElementById('btnCopyMarketPrompt')?.addEventListener('click', async () => {
      if (!marketState.bundle) {
        showToast('請先等待大盤資料載入完成', 'warn');
        return;
      }
      const prompt = buildMarketPrompt({
        bundle: marketState.bundle,
        txSession: marketState.txSession,
        newsItems: marketState.newsData?.items || [],
        bridge: state.bridge,
      });
      try {
        await navigator.clipboard.writeText(prompt);
        showToast('已複製大盤完整 Prompt 到剪貼簿！', 'success');
      } catch (_) {
        showToast('無法存取剪貼簿，請手動複製', 'warn');
      }
    });
  }

  return {
    updateMarketSegmentedControls,
    renderMarketUsMacroBar,
    renderMarketIndexCards,
    renderMarketDiagGrid,
    renderMarketAiTab,
    renderMarketNewsTab,
    renderMarketActiveTab,
    renderMarketView,
    loadMarketData,
    loadMarketNews,
    cancelMarketHistorySync,
    ensureMarketHistoryForRange,
    runAutoMarketLocalDiagnosis,
    refreshExistingMarketLocalDiagQuietly,
    handleRunMarketLocalDiag,
    handleRunMarketAi,
    bindMarketEvents,
  };
}
