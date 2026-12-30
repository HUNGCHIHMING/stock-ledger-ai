import { escapeHtml } from '../shared/format.js';
import { getRiseFallColors } from '../shared/ui_prefs.js';
import { renderGuideBadgeHtml } from '../shared/guide_tour.js';
import {
  todayLocalISO,
  calcNavPeriodDeltas,
  calcDrawdownSeries,
  getEffectiveNavSnapshots,
  calcRealizedTrendSeries,
} from './engine.js';
import { isEtfHoldingItem, computeLookthroughExposure } from './etf_lookthrough.js';

export function createChartsManager(ctx) {
  const charts = {};

  function chartGridColors() {
    const isDark = typeof document !== 'undefined' && document.documentElement
      ? document.documentElement.classList.contains('dark')
      : ctx.uiState.theme === 'dark';
    const rf = getRiseFallColors();
    return {
      text: isDark ? '#94a3b8' : '#475569',
      grid: isDark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)',
      bg: isDark ? '#111827' : '#ffffff',
      rise: rf.rise,
      fall: rf.fall,
    };
  }

  function destroyChart(key) {
    if (charts[key]) {
      charts[key].destroy();
      charts[key] = null;
    }
  }

  function destroyAllCharts() {
    for (const k of Object.keys(charts)) {
      destroyChart(k);
    }
  }

  function renderDashboard() {
    const appData = ctx.getAppData();
    const s = ctx.getLatestSummary();
    const { uiState, fmtInt, fmtSigned, fmtPct, pnlClass } = ctx;
    const capText = s.totalNetCapitalIn ? ` ＋ 增資 $${fmtInt(s.totalNetCapitalIn)}` : '';
    const hasCredit = (s.totalMarginLoan || 0) > 0 || (s.totalShortMarketValue || 0) > 0;
    const mrPct = s.overallMaintenanceRatio !== null && s.overallMaintenanceRatio !== undefined
      ? (s.overallMaintenanceRatio * 100).toFixed(1)
      : null;
    const mrCls = mrPct === null
      ? ''
      : Number(mrPct) < 130
      ? 'maint-pill-danger'
      : Number(mrPct) < 140
      ? 'maint-pill-warn'
      : 'maint-pill-safe';
    const creditSub = hasCredit
      ? ` ｜ <span class="${mrCls}">整戶維持率 ${mrPct ? mrPct + '%' : '--'}${mrPct && Number(mrPct) < 130 ? ' 追繳' : ''}</span>`
      : '';
    const kpiCards = [
      {
        title: `現有持股帳面淨權益 ${renderGuideBadgeHtml('kpi-equity', '查看淨權益算式')}`,
        value: `$${fmtInt(s.totalStockValue)}`,
        valueCls: '',
        sub: `目前持有 ${s.holdingCount} 檔標的（已扣預估稅費與融資負債）${creditSub}`,
      },
      {
        title: `累計總收益（已實現＋未實現） ${renderGuideBadgeHtml('kpi-pnl', '查看累計總收益算式')}`,
        value: fmtSigned(s.totalCombinedPnl),
        valueCls: pnlClass(s.totalCombinedPnl),
        sub: `已實現含息 <span class="${pnlClass(s.totalRealizedPnl)}">${fmtSigned(s.totalRealizedPnl)}</span> ｜ 未實現 <span class="${pnlClass(s.totalUnrealizedPnl)}">${fmtSigned(s.totalUnrealizedPnl)}</span>`,
      },
      {
        title: `整體投資報酬率 ${renderGuideBadgeHtml('kpi-roi', '查看報酬率算式')}`,
        value: fmtPct(s.overallRoi, 2, true),
        valueCls: pnlClass(s.overallRoi),
        sub: `累計繳款 $${fmtInt(s.totalBankPayments)} ＋ 餘款 $${fmtInt(s.latestLoanBalance)}${capText}（股利 $${fmtInt(s.totalDividends)}）`,
      },
      {
        title: `整體股票 XIRR 年化 <button type="button" class="help-tip-btn" data-help-tip="xirr-portfolio" aria-label="什麼是 XIRR">?</button> ${renderGuideBadgeHtml('kpi-xirr', '查看 XIRR 實數說明')}`,
        value: fmtPct(s.stockXirr, 2, true),
        valueCls: pnlClass(s.stockXirr),
        sub: `自有資金 XIRR：<span class="font-semibold ${pnlClass(s.equityXirr)}">${fmtPct(s.equityXirr, 2, true)}</span>`,
      },
    ];

    document.getElementById('kpiGrid').innerHTML = kpiCards
      .map(
        (c) => `
      <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">${c.title}</div>
        <div class="text-xl sm:text-2xl font-bold mt-1.5 tabular-nums ${c.valueCls}">${c.value}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-relaxed tabular-nums">${c.sub}</div>
      </div>`
      )
      .join('');

    const allScopeBtn = document.querySelector('.rank-scope-btn[data-scope="all"]');
    if (allScopeBtn) {
      allScopeBtn.textContent = `全部標的 (${(appData.stocks || []).length})`;
    }

    const deltas = calcNavPeriodDeltas(appData, s, todayLocalISO());
    const dInfo = deltas.daily;
    const wInfo = deltas.weekly;
    const badgeClsFor = (val) => (!Number.isFinite(val) || Math.abs(val) < 0.5 ? 'bg-slate-200 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700' : val > 0 ? 'rise-bg' : 'fall-bg');

    let dailyCardHtml = '';
    if (dInfo.available) {
      const baseTag =
        dInfo.mode === 'prevCloseEst'
          ? '依即時昨收價估算 1 日變動'
          : `基準 ${dInfo.baseDate} (週${dInfo.baseWeekday})`;
      const hasCapDelta = Math.abs(dInfo.capDelta || 0) >= 1;
      const dPrimary = hasCapDelta ? dInfo.pureDiff : dInfo.diff;
      const capNote = hasCapDelta
        ? ` ｜ 含資金進出總變動 <span class="${pnlClass(dInfo.diff)} font-semibold">${fmtSigned(dInfo.diff)}</span>（進出 ${fmtSigned(dInfo.capDelta)}）`
        : '';
      const snapNote = dInfo.mode === 'prevCloseEst' && dInfo.lastSnapDate
        ? ` ｜ 距上次快照(${dInfo.lastSnapDate.slice(5)}) <span class="${pnlClass(dInfo.lastSnapDiff)}">${fmtSigned(dInfo.lastSnapDiff)}</span>`
        : dInfo.mode === 'lastSnap'
          ? '（跨日快照，點「更新持股最新價」即切為昨收對比）'
          : '';
      dailyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-slate-500 dark:text-slate-400 font-medium">今日 vs 昨日收盤淨值差異</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-mono">${escapeHtml(baseTag)}</span>
          </div>
          <div class="flex items-baseline gap-2.5 mt-1.5">
            <span class="text-lg sm:text-xl font-bold tabular-nums ${pnlClass(dPrimary)}">${fmtSigned(dPrimary)}</span>
            <span class="text-xs px-2 py-0.5 rounded-full border font-semibold tabular-nums ${badgeClsFor(dPrimary)}">${fmtPct(dInfo.pct, 2, true)}</span>
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            今日 $${fmtInt(dInfo.curNav)} vs ${dInfo.mode === 'prevCloseEst' ? '昨收估算' : '前收'} $${fmtInt(dInfo.baseNav)}${capNote}${snapNote}
          </div>
        </div>`;
    } else {
      dailyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm">
          <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">今日 vs 昨日收盤淨值差異</div>
          <div class="text-lg font-bold mt-1.5 text-slate-400">--</div>
          <div class="text-[11px] text-slate-400 mt-1.5">尚無昨日收盤快照或昨收價資料</div>
        </div>`;
    }

    let weeklyCardHtml = '';
    if (wInfo.available) {
      const wTag = `${wInfo.latestDate.slice(5)} (${wInfo.latestWeekday}) vs ${wInfo.prevDate.slice(5)} (${wInfo.prevWeekday})`;
      const hasWCapDelta = Math.abs(wInfo.capDelta || 0) >= 1;
      const wPrimary = hasWCapDelta ? wInfo.pureDiff : wInfo.diff;
      const capNote = hasWCapDelta
        ? ` ｜ 含資金進出總變動 <span class="${pnlClass(wInfo.diff)} font-semibold">${fmtSigned(wInfo.diff)}</span>（進出 ${fmtSigned(wInfo.capDelta)}）`
        : '';
      const wtdNote = wInfo.wtdDiff !== null && wInfo.wtdDiff !== undefined
        ? ` ｜ 本週至今 <span class="${pnlClass(wInfo.wtdDiff)} font-semibold">${fmtSigned(wInfo.wtdDiff)}</span> (<span class="${pnlClass(wInfo.wtdPct)}">${fmtPct(wInfo.wtdPct, 2, true)}</span>)`
        : '';
      weeklyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-slate-500 dark:text-slate-400 font-medium">週五收盤 vs 上週五淨值差異</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-mono">${escapeHtml(wTag)}${wInfo.isCurrentWeekLive ? ' (本週)' : ''}</span>
          </div>
          <div class="flex items-baseline gap-2.5 mt-1.5">
            <span class="text-lg sm:text-xl font-bold tabular-nums ${pnlClass(wPrimary)}">${fmtSigned(wPrimary)}</span>
            <span class="text-xs px-2 py-0.5 rounded-full border font-semibold tabular-nums ${badgeClsFor(wPrimary)}">${fmtPct(wInfo.pct, 2, true)}</span>
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            $${fmtInt(wInfo.latestNav)} vs $${fmtInt(wInfo.prevNav)}${capNote}${wtdNote}
          </div>
        </div>`;
    } else {
      weeklyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm">
          <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">週五收盤 vs 上週五淨值差異</div>
          <div class="text-lg font-bold mt-1.5 text-slate-400">--</div>
          <div class="text-[11px] text-slate-400 mt-1.5">需要至少兩週收盤快照紀錄</div>
        </div>`;
    }
    document.getElementById('navDeltaStrip').innerHTML = dailyCardHtml + weeklyCardHtml;

    const effectiveSnaps = getEffectiveNavSnapshots(appData);
    const navSubtitleEl = document.getElementById('navChartSubtitle');
    if (navSubtitleEl) {
      const firstSnap = effectiveSnaps.find((sn) => /^\d{4}/.test(String(sn.date || '')));
      const firstSnapYear = firstSnap ? String(firstSnap.date).slice(0, 4) : '';
      navSubtitleEl.textContent = firstSnapYear
        ? `結合 ${firstSnapYear} 年至今每週淨值紀錄與後續淨值快照（右軸可疊加歷史回撤 %）`
        : '結合歷年淨值紀錄與後續淨值快照（右軸可疊加歷史回撤 %）';
    }
    const ddResSummary = calcDrawdownSeries(effectiveSnaps, uiState.navRange);
    const mddBadge = document.getElementById('mddBadge');
    mddBadge.textContent = ddResSummary.points.length
      ? `區間最大回撤 ${fmtPct(ddResSummary.maxDrawdownPct, 2, false)} (${fmtInt(ddResSummary.maxDrawdownAmt)}元)`
      : '最大回撤 --';
    mddBadge.className = 'text-xs px-2.5 py-0.5 rounded-full border font-medium tabular-nums fall-bg';

    if (typeof globalThis.Chart === 'undefined') return;
    renderChartNavHistory(ddResSummary);
    renderChartAllocation();
    renderChartRealizedTrend();
    renderChartPnlRank();
  }

  function renderChartNavHistory(precomputedDd) {
    const appData = ctx.getAppData();
    const { uiState, fmtInt, fmtPct } = ctx;
    const ddRes = precomputedDd || calcDrawdownSeries(getEffectiveNavSnapshots(appData), uiState.navRange);
    const badge = document.getElementById('mddBadge');
    badge.textContent = ddRes.points.length
      ? `區間最大回撤 ${fmtPct(ddRes.maxDrawdownPct, 2, false)} (${fmtInt(ddRes.maxDrawdownAmt)}元)`
      : '最大回撤 --';
    badge.className = 'text-xs px-2.5 py-0.5 rounded-full border font-medium tabular-nums fall-bg';

    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;

    const c = chartGridColors();
    const labels = ddRes.points.map((p) => p.date);
    const navs = ddRes.points.map((p) => p.totalNav);
    const profits = ddRes.points.map((p) => p.netProfit);
    const dds = ddRes.points.map((p) => Number((p.ddPct * 100).toFixed(2)));

    const datasets = [
      {
        label: '總資產淨值',
        data: navs,
        borderColor: '#38bdf8',
        backgroundColor: 'rgba(56, 189, 248, 0.14)',
        fill: true,
        borderWidth: 2,
        pointRadius: ddRes.points.length > 180 ? 0 : 2,
        tension: 0.2,
        yAxisID: 'y',
      },
      {
        label: '扣除餘款後純獲利',
        data: profits,
        borderColor: '#f43f5e',
        backgroundColor: 'rgba(244, 63, 94, 0.08)',
        fill: true,
        borderWidth: 2,
        pointRadius: ddRes.points.length > 180 ? 0 : 2,
        tension: 0.2,
        yAxisID: 'y',
      },
    ];

    if (uiState.showDrawdown) {
      datasets.push({
        label: '歷史回撤 %',
        data: dds,
        borderColor: '#f59e0b',
        backgroundColor: 'rgba(245, 158, 11, 0.12)',
        fill: true,
        borderWidth: 1.5,
        borderDash: [4, 3],
        pointRadius: 0,
        tension: 0.15,
        yAxisID: 'y1',
      });
    }

    destroyChart('nav');
    charts.nav = new ChartCtor(document.getElementById('chartNavHistory'), {
      type: 'line',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.text, usePointStyle: true, boxWidth: 8 } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const idx = items && items[0] ? items[0].dataIndex : -1;
                const pt = idx >= 0 ? ddRes.points[idx] : null;
                if (!pt) return '';
                return pt.source === 'tx_replay'
                  ? `${pt.date}（歷史交易推算）`
                  : pt.source === 'hist_fill'
                  ? `${pt.date}（歷史收盤回補）`
                  : `${pt.date}（實際快照）`;
              },
              label: (tooltipCtx) =>
                tooltipCtx.dataset.yAxisID === 'y1'
                  ? `${tooltipCtx.dataset.label}: ${tooltipCtx.parsed.y.toFixed(2)}%`
                  : `${tooltipCtx.dataset.label}: $${fmtInt(tooltipCtx.parsed.y)}`,
            },
          },
        },
        scales: {
          x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } },
          y: {
            position: 'left',
            ticks: { color: c.text, callback: (v) => `${Math.round(v / 10000)}萬` },
            grid: { color: c.grid },
          },
          y1: {
            display: uiState.showDrawdown,
            position: 'right',
            max: 0,
            ticks: { color: '#f59e0b', callback: (v) => `${v}%` },
            grid: { drawOnChartArea: false },
          },
        },
      },
    });
  }

  function renderChartAllocation() {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const appData = ctx.getAppData();
    const s = ctx.getLatestSummary();
    const { uiState, fmtInt } = ctx;
    const holdings = s.stockMetrics.filter((m) => (m.hasPosition || m.shares > 0) && m.marketValue > 0);
    const palette = ['#f43f5e', '#38bdf8', '#f59e0b', '#a855f7', '#ec4899', '#6366f1', '#14b8a6', '#84cc16', '#64748b', '#06b6d4', '#eab308', '#fb7185', '#475569'];

    const lt = computeLookthroughExposure(holdings, (appData && appData.etfHoldings) || {}, 0.25);
    const hasAnyEtf = holdings.some(isEtfHoldingItem);
    const etfBtn = document.getElementById('btnOpenEtfWeights');
    if (etfBtn) {
      etfBtn.classList.toggle('hidden', !(hasAnyEtf || uiState.allocMode === 'lookthrough'));
    }

    const subtitleEl = document.getElementById('allocSubtitle');
    let items = [];
    if (uiState.allocMode === 'category') {
      const map = new Map();
      holdings.forEach((h) => map.set(h.category, (map.get(h.category) || 0) + h.marketValue));
      items = Array.from(map.entries()).map(([label, value]) => ({ label, value }));
      if (subtitleEl) subtitleEl.textContent = '持股市值與資金配置結構';
    } else if (uiState.allocMode === 'cash') {
      items = holdings.map((h) => ({ label: `${h.code} ${h.name}`, value: h.marketValue }));
      if (s.cashBalance > 0) items.push({ label: '帳上保留現金', value: s.cashBalance });
      if (subtitleEl) subtitleEl.textContent = '持股市值與資金配置結構';
    } else if (uiState.allocMode === 'lookthrough') {
      items = lt.pieItems.map((it) => ({ ...it }));
      if (subtitleEl) {
        if (lt.expandedEtfs.length > 0) {
          const unexp = lt.unexpandedEtfs.length > 0 ? `（另有 ${lt.unexpandedEtfs.length} 檔 ETF 未設成分股）` : '';
          subtitleEl.textContent = `已穿透 ${lt.expandedEtfs.length} 檔 ETF 計算實際個股佔比${unexp}`;
        } else {
          subtitleEl.textContent = hasAnyEtf
            ? '所持 ETF 尚未設定成分股權重，請點右上「ETF 成分股比例」設定'
            : '目前無 ETF 持股，顯示直接持股市值配置';
        }
      }
    } else {
      items = holdings.map((h) => ({ label: `${h.code} ${h.name}`, value: h.marketValue }));
      if (subtitleEl) subtitleEl.textContent = '持股市值與資金配置結構';
    }
    if (uiState.allocMode !== 'lookthrough') {
      items.sort((a, b) => b.value - a.value);
    }

    const total = items.reduce((acc, it) => acc + it.value, 0);
    const warnBox = document.getElementById('concentrationWarning');
    if (lt.heavyItems.length > 0 && uiState.allocMode !== 'category') {
      const hasExpanded = lt.expandedEtfs.length > 0;
      const parts = lt.heavyItems.map((e) => {
        const pctStr = `${(e.pct * 100).toFixed(1)}%`;
        const label = e.name && e.name !== e.code ? `${e.code} ${e.name}` : e.code;
        if (e.isUnexpandedEtf) {
          return `${escapeHtml(label)} (${pctStr}，未設成分股)`;
        }
        if (e.etfValue > 0) {
          const srcParts = [];
          if (e.directValue > 0.5) srcParts.push(`直接 ${(e.directPct * 100).toFixed(1)}%`);
          e.sources.forEach((src) => {
            srcParts.push(`${escapeHtml(src.etfCode)} ${(src.pctOfTotal * 100).toFixed(1)}%`);
          });
          return `${escapeHtml(label)} (${pctStr}：${srcParts.join(' ＋ ')})`;
        }
        return `${escapeHtml(label)} (${pctStr})`;
      });
      const adjustBtn = hasAnyEtf
        ? ` <button type="button" data-open-etf-weights="1" data-etf-code="${escapeHtml((lt.unexpandedEtfs[0] && lt.unexpandedEtfs[0].code) || (lt.expandedEtfs[0] && lt.expandedEtfs[0].code) || '')}" class="underline hover:text-amber-300 ml-1 font-semibold">調整 ETF 權重</button>`
        : '';
      warnBox.classList.remove('hidden');
      warnBox.innerHTML = `⚠ 集中度提醒${hasExpanded ? '（含 ETF 穿透）' : ''}：${parts.join('、')} 佔持股總市值超過 25%${adjustBtn}`;
    } else {
      warnBox.classList.add('hidden');
    }

    const c = chartGridColors();
    destroyChart('alloc');
    charts.alloc = new ChartCtor(document.getElementById('chartAllocation'), {
      type: 'doughnut',
      data: {
        labels: items.map((i) => i.label),
        datasets: [
          {
            data: items.map((i) => Math.round(i.value)),
            backgroundColor: items.map((i, idx) => (i.label === '帳上保留現金' || i.isOther ? '#475569' : palette[idx % palette.length])),
            borderColor: c.bg,
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '62%',
        plugins: {
          legend: { position: 'right', labels: { color: c.text, boxWidth: 11, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) => {
                const val = tooltipCtx.parsed;
                const pct = total > 0 ? ((val / total) * 100).toFixed(1) : '0.0';
                const item = items[tooltipCtx.dataIndex];
                const base = ` ${tooltipCtx.label}: $${fmtInt(val)} (${pct}%)`;
                if (item && uiState.allocMode === 'lookthrough' && !item.isOther && item.etfValue > 0) {
                  const detailParts = [];
                  if (item.directValue > 0.5) detailParts.push(`直接 $${fmtInt(item.directValue)}`);
                  (item.sources || []).forEach((src) => detailParts.push(`${src.etfCode} $${fmtInt(src.value)}`));
                  return [base, `   └ ${detailParts.join(' ＋ ')}`];
                }
                return base;
              },
            },
          },
        },
      },
    });
  }

  function renderChartRealizedTrend() {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const appData = ctx.getAppData();
    const { uiState, fmtSigned } = ctx;
    const series = calcRealizedTrendSeries(appData, {
      period: uiState.realizedPeriod,
      costMethod: uiState.costMethod,
      todayISO: todayLocalISO(),
      maxMonths: 24,
      extendToCurrentMonth: true,
    });

    const c = chartGridColors();
    destroyChart('realized');
    charts.realized = new ChartCtor(document.getElementById('chartRealizedTrend'), {
      type: 'bar',
      data: {
        labels: series.labels,
        datasets: [
          { label: '現金股利', data: series.div, backgroundColor: '#38bdf8' },
          { label: '波段已實現價差', data: series.wave, backgroundColor: '#f43f5e' },
          { label: '當沖淨損益', data: series.dt, backgroundColor: '#f59e0b' },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.text, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) => `${tooltipCtx.dataset.label}: ${fmtSigned(tooltipCtx.parsed.y)} 元`,
            },
          },
        },
        scales: {
          x: { stacked: true, ticks: { color: c.text }, grid: { color: c.grid } },
          y: {
            stacked: true,
            ticks: { color: c.text, callback: (v) => `${Math.round(v / 10000)}萬` },
            grid: { color: c.grid },
          },
        },
      },
    });
  }

  function renderChartPnlRank() {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const { uiState, fmtSigned } = ctx;
    let list = [...ctx.getLatestSummary().stockMetrics];
    if (uiState.rankScope === 'holding') list = list.filter((m) => m.hasPosition || m.shares > 0);
    list.sort((a, b) => b.totalPnl - a.totalPnl);

    const wrap = document.getElementById('chartRankWrap');
    wrap.style.height = `${Math.max(260, list.length * 24 + 60)}px`;

    const c = chartGridColors();
    destroyChart('rank');
    charts.rank = new ChartCtor(document.getElementById('chartPnlRank'), {
      type: 'bar',
      data: {
        labels: list.map((m) => `${m.code} ${m.name}`),
        datasets: [
          {
            label: '累計總損益',
            data: list.map((m) => Math.round(m.totalPnl)),
            backgroundColor: list.map((m) => (m.totalPnl >= 0 ? 'rgba(244, 63, 94, 0.85)' : 'rgba(16, 185, 129, 0.85)')),
            borderRadius: 4,
          },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) => `累計總損益: ${fmtSigned(tooltipCtx.parsed.x)} 元`,
            },
          },
        },
        scales: {
          x: {
            ticks: { color: c.text, callback: (v) => `${Math.round(v / 10000)}萬` },
            grid: { color: c.grid },
          },
          y: { ticks: { color: c.text, font: { size: 11 } }, grid: { display: false } },
        },
      },
    });
  }

  function renderDayTradeChart(agg) {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const { fmtInt, fmtSigned } = ctx;
    const c = chartGridColors();
    destroyChart('dt');
    charts.dt = new ChartCtor(document.getElementById('chartDayTrade'), {
      type: 'bar',
      data: {
        labels: agg.map((a) => `${a.key} (${a.count}次)`),
        datasets: [
          {
            type: 'bar',
            label: '累計淨損益',
            data: agg.map((a) => Math.round(a.netPnl)),
            backgroundColor: agg.map((a) => (a.netPnl >= 0 ? 'rgba(244, 63, 94, 0.85)' : 'rgba(16, 185, 129, 0.85)')),
            borderRadius: 4,
            yAxisID: 'y',
          },
          {
            type: 'line',
            label: '勝率 %',
            data: agg.map((a) => Number(((a.wins / a.count) * 100).toFixed(1))),
            borderColor: '#f59e0b',
            backgroundColor: '#f59e0b',
            borderWidth: 2,
            pointRadius: 4,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.text, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) =>
                tooltipCtx.dataset.yAxisID === 'y1'
                  ? `勝率: ${tooltipCtx.parsed.y}%`
                  : `累計損益: ${fmtSigned(tooltipCtx.parsed.y)} 元`,
            },
          },
        },
        scales: {
          x: { ticks: { color: c.text, font: { size: 11 } }, grid: { color: c.grid } },
          y: { position: 'left', ticks: { color: c.text, callback: (v) => `${fmtInt(v)}` }, grid: { color: c.grid } },
          y1: { position: 'right', min: 0, max: 100, ticks: { color: '#f59e0b', callback: (v) => `${v}%` }, grid: { drawOnChartArea: false } },
        },
      },
    });
  }

  function renderDayTradeTrendChart(series, period = 'month') {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const canvas = document.getElementById('chartDayTradeTrend');
    if (!canvas) return;
    const { fmtInt, fmtSigned } = ctx;
    const c = chartGridColors();
    const labels = series && Array.isArray(series.labels) ? series.labels : [];
    const netPnls = series && Array.isArray(series.netPnls) ? series.netPnls : [];
    const cumPnls = series && Array.isArray(series.cumPnls) ? series.cumPnls : [];
    const counts = series && Array.isArray(series.counts) ? series.counts : [];
    const winRates = series && Array.isArray(series.winRates) ? series.winRates : [];

    destroyChart('dtTrend');
    charts.dtTrend = new ChartCtor(canvas, {
      type: 'bar',
      data: {
        labels,
        datasets: [
          {
            type: 'bar',
            label: period === 'year' ? '年度淨損益' : '當月淨損益',
            data: netPnls,
            backgroundColor: netPnls.map((v) => (v >= 0 ? 'rgba(244, 63, 94, 0.85)' : 'rgba(16, 185, 129, 0.85)')),
            borderRadius: 4,
            yAxisID: 'y',
          },
          {
            type: 'line',
            label: '累計淨損益',
            data: cumPnls,
            borderColor: '#38bdf8',
            backgroundColor: '#38bdf8',
            borderWidth: 2,
            pointRadius: labels.length > 36 ? 0 : 3,
            tension: 0.2,
            yAxisID: 'y1',
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { labels: { color: c.text, boxWidth: 10 } },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) => `${tooltipCtx.dataset.label}: ${fmtSigned(tooltipCtx.parsed.y)} 元`,
              afterBody: (items) => {
                const idx = items && items[0] ? items[0].dataIndex : -1;
                if (idx < 0 || idx >= counts.length) return '';
                const cnt = counts[idx] || 0;
                const wr = winRates[idx];
                return cnt > 0
                  ? `當期筆數：${cnt} 筆 ｜ 勝率：${wr !== null && wr !== undefined ? wr.toFixed(1) + '%' : '--'}`
                  : '當期無交易';
              },
            },
          },
        },
        scales: {
          x: { ticks: { color: c.text, font: { size: 11 }, maxTicksLimit: 18 }, grid: { color: c.grid } },
          y: { position: 'left', ticks: { color: c.text, callback: (v) => `${fmtInt(v)}` }, grid: { color: c.grid } },
          y1: { position: 'right', ticks: { color: '#38bdf8', callback: (v) => `${fmtInt(v)}` }, grid: { drawOnChartArea: false } },
        },
      },
    });
  }

  function renderDrawerTrajectoryChart(stock, m) {
    const ChartCtor = globalThis.Chart;
    if (typeof ChartCtor === 'undefined') return;
    const appData = ctx.getAppData();
    const { fmtInt, fmtNum } = ctx;
    const txs = appData.transactions
      .filter((t) => t.code === stock.code)
      .sort((a, b) => (a.date < b.date ? -1 : 1));

    const buys = [];
    const sells = [];
    const divs = [];
    const stockDivs = [];
    const allDatesSet = new Set();

    for (const tx of txs) {
      allDatesSet.add(tx.date);
      if (tx.type === '買進' || tx.type === '融資買進' || tx.type === '融券買進') {
        buys.push({ x: tx.date, y: tx.price, shares: tx.shares, cf: tx.netCashflow, txType: tx.type });
      } else if (tx.type === '賣出' || tx.type === '融資賣出' || tx.type === '融券賣出') {
        sells.push({ x: tx.date, y: tx.price, shares: tx.shares, cf: tx.netCashflow, txType: tx.type });
      } else if (tx.type === '配息') {
        divs.push({ x: tx.date, y: m.currentPrice || m.avgCost || 0, div: tx.netCashflow });
      } else if (tx.type === '配股') {
        stockDivs.push({ x: tx.date, y: m.currentPrice || m.avgCost || 0, shares: tx.shares });
      }
    }
    const today = todayLocalISO();
    if (m.currentPrice > 0) allDatesSet.add(today);
    const labels = Array.from(allDatesSet).sort();

    const c = chartGridColors();
    const datasets = [
      {
        label: '買進價位',
        data: buys,
        borderColor: '#f43f5e',
        backgroundColor: '#f43f5e',
        pointStyle: 'triangle',
        pointRadius: 7,
        showLine: false,
      },
      {
        label: '賣出價位',
        data: sells,
        borderColor: '#10b981',
        backgroundColor: '#10b981',
        pointStyle: 'triangle',
        pointRotation: 180,
        pointRadius: 7,
        showLine: false,
      },
      {
        label: '現金配息日',
        data: divs,
        borderColor: '#38bdf8',
        backgroundColor: '#38bdf8',
        pointStyle: 'circle',
        pointRadius: 5,
        showLine: false,
      },
      {
        label: '配股日',
        data: stockDivs,
        borderColor: '#a855f7',
        backgroundColor: '#a855f7',
        pointStyle: 'rectRot',
        pointRadius: 6,
        showLine: false,
      },
    ];

    const addRefLine = (label, val, color) => {
      if (!val || val <= 0 || labels.length === 0) return;
      datasets.push({
        label: `${label} (${fmtNum(val, 2)})`,
        data: labels.map((d) => ({ x: d, y: val })),
        borderColor: color,
        borderWidth: 1.5,
        borderDash: [5, 4],
        pointRadius: 0,
        showLine: true,
        fill: false,
      });
    };
    if (m.shares > 0) addRefLine('平均持有成本', m.avgCost, '#f59e0b');
    addRefLine('目前現價', m.currentPrice, '#94a3b8');
    if (m.targetPrice) addRefLine('目標價', m.targetPrice, '#fb7185');
    if (m.stopLossPrice) addRefLine('停損觀察價', m.stopLossPrice, '#34d399');

    destroyChart('traj');
    charts.traj = new ChartCtor(document.getElementById('chartStockTrajectory'), {
      type: 'scatter',
      data: { labels, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { labels: { color: c.text, usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
          tooltip: {
            callbacks: {
              label: (tooltipCtx) => {
                const raw = tooltipCtx.raw || {};
                if (raw.shares && (tooltipCtx.dataset.label === '買進價位' || tooltipCtx.dataset.label === '賣出價位')) {
                  return `${tooltipCtx.dataset.label} $${fmtNum(raw.y, 2)} × ${fmtInt(raw.shares)}股`;
                }
                if (raw.div) return `配息日 ${raw.x}：淨收 $${fmtInt(raw.div)}`;
                return `${tooltipCtx.dataset.label}：$${fmtNum(raw.y, 2)}`;
              },
            },
          },
        },
        scales: {
          x: { type: 'category', labels, ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } },
          y: { ticks: { color: c.text }, grid: { color: c.grid } },
        },
      },
    });
  }

  return {
    chartGridColors,
    destroyChart,
    destroyAllCharts,
    renderDashboard,
    renderChartNavHistory,
    renderChartAllocation,
    renderChartRealizedTrend,
    renderChartPnlRank,
    renderDayTradeChart,
    renderDayTradeTrendChart,
    renderDrawerTrajectoryChart,
  };
}
