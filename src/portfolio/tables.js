import { escapeHtml } from '../shared/format.js';
import { renderGuideBadgeHtml } from '../shared/guide_tour.js';
import { resolveStockAnalysis, resolveTargetPriceMeta } from '../shared/target_price_meta.js';
import {
  lookupStockByCode,
  lookupStockByName,
  searchStocksByCode,
  searchStocksByName,
  registerDynamicStocks,
} from '../shared/tw_stocks_dict.js';
import {
  todayLocalISO,
  calcTradeFees,
  inferDefaultCategoryByCode,
  isEtfCategory,
  estimateMarginRepayFifo,
  getCumulativeCapitalIn,
  calcAnnualStats,
  calcLoanStateAtDate,
  parseISODays,
  filterDayTradesByRange,
  calcDayTradePeriodSeries,
  PRICE_TX_TYPES,
  DEFAULT_MARGIN_RATE_PCT,
  DEFAULT_SHORT_RATE_PCT,
  DEFAULT_BORROW_FEE_RATE,
} from './engine.js';

export function createTablesManager(ctx) {
  let isSyncingSymbolInput = false;
  let editingLoanId = null;
  let latestTargetFootStats = null;

  function renderCodeDatalist(prefix = '') {
    const dl = document.getElementById('stockDatalist');
    if (!dl) return;
    const appData = ctx.getAppData();
    const p = String(prefix || '').trim().toUpperCase();
    const seen = new Set();
    const opts = [];
    for (const s of appData.stocks || []) {
      if (!p || s.code.startsWith(p) || s.name.toUpperCase().includes(p)) {
        seen.add(s.code);
        opts.push(`<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} ${escapeHtml(s.name)} (${escapeHtml(s.category)}・庫存)</option>`);
      }
    }
    for (const d of searchStocksByCode(p, 40)) {
      if (seen.has(d.code)) continue;
      seen.add(d.code);
      opts.push(`<option value="${escapeHtml(d.code)}">${escapeHtml(d.code)} ${escapeHtml(d.name)} (${escapeHtml(d.market)} ${escapeHtml(d.category)})</option>`);
      if (opts.length >= 60) break;
    }
    dl.innerHTML = opts.join('');
  }

  function renderNameDatalist(keyword = '') {
    const dl = document.getElementById('stockNameDatalist');
    if (!dl) return;
    const appData = ctx.getAppData();
    const k = String(keyword || '').trim().toUpperCase();
    const seen = new Set();
    const opts = [];
    for (const s of appData.stocks || []) {
      if (!k || s.name.toUpperCase().includes(k) || s.code.startsWith(k)) {
        seen.add(s.code);
        opts.push(`<option value="${escapeHtml(s.name)}">${escapeHtml(s.code)} ${escapeHtml(s.name)} (${escapeHtml(s.category)}・庫存)</option>`);
      }
    }
    for (const d of searchStocksByName(k, 40)) {
      if (seen.has(d.code)) continue;
      seen.add(d.code);
      opts.push(`<option value="${escapeHtml(d.name)}">${escapeHtml(d.code)} ${escapeHtml(d.name)} (${escapeHtml(d.market)} ${escapeHtml(d.category)})</option>`);
      if (opts.length >= 60) break;
    }
    dl.innerHTML = opts.join('');
  }

  function renderDayTradeDatalist(keyword = '') {
    const dl = document.getElementById('dtStockDatalist');
    if (!dl) return;
    const appData = ctx.getAppData();
    const k = String(keyword || '').trim().toUpperCase();
    const seen = new Set();
    const opts = [];
    for (const s of appData.stocks || []) {
      if (!k || s.code.startsWith(k) || s.name.toUpperCase().includes(k)) {
        seen.add(s.code);
        opts.push(`<option value="${escapeHtml(s.code)}">${escapeHtml(s.code)} ${escapeHtml(s.name)}</option>`);
      }
    }
    const matches = /^[0-9]/.test(k) ? searchStocksByCode(k, 30) : searchStocksByName(k, 30);
    for (const d of matches) {
      if (seen.has(d.code)) continue;
      seen.add(d.code);
      opts.push(`<option value="${escapeHtml(d.code)}">${escapeHtml(d.code)} ${escapeHtml(d.name)} (${escapeHtml(d.market)})</option>`);
      if (opts.length >= 45) break;
    }
    dl.innerHTML = opts.join('');
  }

  function populateStockDatalistAndCategoryFilter() {
    const appData = ctx.getAppData();
    const uiState = ctx.uiState;
    renderCodeDatalist(document.getElementById('txCode')?.value || '');
    renderNameDatalist(document.getElementById('txName')?.value || '');
    renderDayTradeDatalist(document.getElementById('dtCodeOrName')?.value || '');

    const sel = document.getElementById('selectCategoryFilter');
    const cats = Array.from(new Set(appData.stocks.map((s) => s.category || '個股')));
    const cur = uiState.categoryFilter;
    sel.innerHTML = `<option value="ALL">全部分類 (${appData.stocks.length})</option>` +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    sel.value = cats.includes(cur) || cur === 'ALL' ? cur : 'ALL';
  }

  function renderStockTable() {
    const appData = ctx.getAppData();
    const latestSummary = ctx.getLatestSummary();
    const { uiState, fmtInt, fmtNum, fmtSigned, fmtPct, pnlClass, showToast } = ctx;
    const q = uiState.searchQuery.trim().toLowerCase();
    const stockMap = new Map(appData.stocks.map((st) => [st.code, st]));
    const notesByCode = (typeof ctx.getNotesByCode === 'function' ? ctx.getNotesByCode() : null) || {};

    let rows = latestSummary.stockMetrics.filter((m) => {
      if (uiState.holdingOnly && !(m.hasPosition || m.shares > 0)) return false;
      if (uiState.categoryFilter !== 'ALL' && m.category !== uiState.categoryFilter) return false;
      if (q) {
        const st = stockMap.get(m.code) || {};
        const { analysis: ana } = resolveStockAnalysis(st, notesByCode);
        const text = `${m.code} ${m.name} ${m.category} ${ana.thesis || ''} ${ana.outlook || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });

    const dir = uiState.sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const va = a[uiState.sortKey];
      const vb = b[uiState.sortKey];
      if (typeof va === 'string' || typeof vb === 'string') {
        return String(va || '').localeCompare(String(vb || '')) * dir;
      }
      const na = va === null || va === undefined ? -Infinity : Number(va);
      const nb = vb === null || vb === undefined ? -Infinity : Number(vb);
      return (na - nb) * dir;
    });

    const tbody = document.getElementById('stockTableBody');
    const tfoot = document.getElementById('stockTableFoot');
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="11" class="py-10 text-center text-slate-400">沒有符合條件的標的</td></tr>`;
      if (tfoot) tfoot.innerHTML = '';
      return;
    }

    const horizonOverride =
      uiState.targetView && ['short', 'medium', 'long'].includes(uiState.targetView)
        ? uiState.targetView
        : null;

    const footAgg = {
      count: rows.length,
      totalNetValue: 0,
      totalCostBase: 0,
      totalUnrealized: 0,
      totalRealized: 0,
      totalDividends: 0,
      totalPnl: 0,
      totalBuyCost: 0,
      targetCount: 0,
      reachedCount: 0,
      weightedUpsideNum: 0,
      weightedUpsideDen: 0,
      weightedItems: [],
    };

    const renderMiniHorizonsLine = (horizons) => {
      if (!horizons || typeof horizons !== 'object') return '';
      const defs = [
        { k: 'short', l: '短' },
        { k: 'medium', l: '中' },
        { k: 'long', l: '長' },
      ];
      const parts = [];
      for (const d of defs) {
        const it = horizons[d.k];
        if (!it || typeof it !== 'object') continue;
        const b = it.bias === 'bull' ? 'bull' : it.bias === 'bear' ? 'bear' : 'neutral';
        const txt = b === 'bull' ? '偏多' : b === 'bear' ? '偏空' : '中性';
        parts.push(`<span class="tp-horizon-dot-item"><span class="tp-horizon-dot is-${b}"></span><span>${d.l}${txt}</span></span>`);
      }
      if (!parts.length) return '';
      return `<div class="tp-horizons-mini-row">${parts.join('<span class="tp-horizons-mini-sep">·</span>')}</div>`;
    };

    tbody.innerHTML = rows
      .map((m) => {
        const st = stockMap.get(m.code) || {};
        const hasPos = m.hasPosition || m.shares > 0;
        const tpMeta = resolveTargetPriceMeta(st, notesByCode, { horizonOverride });
        const effTarget = tpMeta.targetPrice;
        let effProgressPct = m.targetProgressPct;
        if (effTarget && m.currentPrice > 0) {
          const base =
            m.stopLossPrice && m.stopLossPrice < effTarget
              ? m.stopLossPrice
              : (m.avgCost > 0 && m.avgCost < effTarget ? m.avgCost : 0);
          effProgressPct =
            effTarget > base
              ? Math.max(0, Math.min(120, ((m.currentPrice - base) / (effTarget - base)) * 100))
              : (m.currentPrice >= effTarget ? 100 : 0);
        }

        // 累加表尾小計
        if (hasPos) {
          footAgg.totalNetValue += Number(m.marketValue) || 0;
          footAgg.totalCostBase += Number(m.costBasis) || 0;
          footAgg.totalUnrealized += Number(m.unrealizedPnl) || 0;
        }
        footAgg.totalRealized += Number(m.realizedPnl) || 0;
        footAgg.totalDividends += Number(m.totalDividends) || 0;
        footAgg.totalPnl += Number(m.totalPnl) || 0;
        footAgg.totalBuyCost += Number(m.totalBuyCost) || 0;
        if (effTarget && m.currentPrice > 0) {
          footAgg.targetCount += 1;
          if (m.currentPrice >= effTarget) footAgg.reachedCount += 1;
          if (hasPos && m.marketValue > 0) {
            const upside = (effTarget - m.currentPrice) / m.currentPrice;
            const contrib = m.marketValue * upside;
            footAgg.weightedUpsideNum += contrib;
            footAgg.weightedUpsideDen += m.marketValue;
            footAgg.weightedItems.push({
              code: m.code,
              name: m.name,
              marketValue: m.marketValue,
              currentPrice: m.currentPrice,
              effTarget,
              upside,
              contrib,
            });
          }
        }

        const tpOriginBtn =
          effTarget && tpMeta && tpMeta.sourceKey
            ? `<button type="button" class="tp-origin-badge ${tpMeta.badgeClass}" data-target-origin-code="${escapeHtml(m.code)}" aria-label="查看 ${escapeHtml(m.code)} 目標價來源與算式">${tpMeta.icon} ${escapeHtml(tpMeta.shortLabel)}</button>`
            : '';
        const horizonLabel = tpMeta.horizonShort ? `(${escapeHtml(tpMeta.horizonShort)})` : '';
        const upsidePct = effTarget && m.currentPrice > 0 ? ((effTarget - m.currentPrice) / m.currentPrice) * 100 : null;
        let alertBadge = '';
        if (effTarget && m.currentPrice >= effTarget) {
          alertBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded rise-bg border font-semibold">🎯 達目標價</span>`;
        } else if (m.stopLossPrice && m.shares > 0 && m.currentPrice <= m.stopLossPrice) {
          alertBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 font-semibold">⚠ 觸及停損</span>`;
        }

        let maintBadge = '';
        if (m.maintenanceRatio !== null && m.maintenanceRatio !== undefined) {
          const mr = m.maintenanceRatio * 100;
          const mCls = mr < 130 ? 'maint-pill-danger' : mr < 140 ? 'maint-pill-warn' : 'maint-pill-safe';
          maintBadge = `<span class="${mCls}">維持 ${mr.toFixed(0)}%${mr < 130 ? '!' : ''}</span>`;
        }

        const nextDiv = st.dividendInfo && st.dividendInfo.nextDividend;
        const todayIso = todayLocalISO();
        let divBadge = '';
        if (nextDiv && nextDiv.status === '已公告' && nextDiv.exDate && nextDiv.exDate >= todayIso) {
          const cashVal = Number(nextDiv.cashDividend) || 0;
          divBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-medium whitespace-nowrap">💰 ${escapeHtml(String(nextDiv.exDate).slice(5))} 除息 ${cashVal > 0 ? '$' + cashVal : ''}</span>`;
        }

        const progHtml =
          (effTarget && effProgressPct !== null) || divBadge || maintBadge
            ? `<div class="flex items-center flex-wrap gap-1.5">
                ${effTarget && effProgressPct !== null ? `<div class="flex-1 min-w-[52px] max-w-[72px] h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div class="h-full ${m.currentPrice >= effTarget ? 'bg-rose-500' : 'bg-sky-500'}" style="width:${Math.min(100, Math.max(0, effProgressPct)).toFixed(0)}%"></div></div><span class="text-[10px] tabular-nums text-slate-400${tpMeta.isGlobalOverride ? ' tp-horizon-override-lbl' : ''}">目標${horizonLabel} ${fmtNum(effTarget, 1)}</span>${tpOriginBtn}${upsidePct !== null && m.currentPrice < effTarget ? `<span class="text-[10px] tabular-nums ${pnlClass(upsidePct)}">${upsidePct >= 0 ? '+' : ''}${upsidePct.toFixed(1)}%</span>` : ''}` : ''}
                ${maintBadge}${alertBadge}${divBadge}
              </div>`
            : '';
        const miniHorizonsHtml = renderMiniHorizonsLine(tpMeta.horizons);

        const hasCreditPos = (m.marginShares || 0) > 0 || (m.shortShares || 0) > 0;
        const posBadgesHtml = hasCreditPos
          ? `<div class="flex flex-wrap justify-end gap-1 mt-0.5">
              ${(m.spotShares || 0) > 0 ? `<span class="pos-tag-spot">現 ${fmtInt(m.spotShares)}</span>` : ''}
              ${(m.marginShares || 0) > 0 ? `<span class="pos-tag-margin">資 ${fmtInt(m.marginShares)}</span>` : ''}
              ${(m.shortShares || 0) > 0 ? `<span class="pos-tag-short">券 -${fmtInt(m.shortShares)}</span>` : ''}
            </div>`
          : '';

        return `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/45 cursor-pointer transition stock-row" data-code="${escapeHtml(m.code)}">
          <td class="py-2.5 px-2 whitespace-nowrap">
            <div class="font-bold">${escapeHtml(m.code)} <span class="font-medium">${escapeHtml(m.name)}</span></div>
            <div class="text-[10px] text-slate-400 flex items-center gap-1.5 mt-0.5">
              <span>${escapeHtml(m.market)} ・ ${m.txCount} 筆明細</span>
              <a href="analysis.html?code=${encodeURIComponent(m.code)}&tab=tech"
                class="stock-analysis-link px-1.5 py-0.2 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 border border-sky-500/30 font-medium">📈 看盤</a>
            </div>
          </td>
          <td class="py-2.5 px-2 whitespace-nowrap">
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">${escapeHtml(m.category)}</span>
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums inline-price-cell">
            <input type="number" step="0.01" value="${m.currentPrice}" data-inline-price="${escapeHtml(m.code)}"
              class="inline-price-input w-20 text-right rounded px-1.5 py-1 bg-slate-100/70 dark:bg-slate-800/80 border border-transparent hover:border-slate-400 focus:border-sky-500 focus:outline-none tabular-nums font-medium" />
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-medium">
            <div>${m.shares > 0 ? fmtInt(m.shares) : (m.shortShares > 0 ? '-' + fmtInt(m.shortShares) : '0')}</div>
            ${posBadgesHtml}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums">${hasPos ? fmtNum(m.avgCost, 2) : '--'}</td>
          <td class="py-2.5 px-2 text-right tabular-nums font-medium">${hasPos ? '$' + fmtInt(m.marketValue) : '--'}</td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass(m.unrealizedPnl)}">
            ${hasPos ? `<div>${fmtSigned(m.unrealizedPnl)}</div><div class="text-[10px]">${fmtPct(m.unrealizedRoi, 2)}</div>` : '--'}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass(m.realizedPnl)}">
            <div>${fmtSigned(m.realizedPnl)}</div>
            ${m.totalDividends > 0 ? `<div class="text-[10px] text-sky-400">息 $${fmtInt(m.totalDividends)}</div>` : ''}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold ${pnlClass(m.totalPnl)}">
            <div>${fmtSigned(m.totalPnl)}</div>
            <div class="text-[10px] font-normal">${fmtPct(m.totalRoi, 2)}</div>
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass(m.xirr)}">${fmtPct(m.xirr, 2)}</td>
          <td class="py-2.5 px-2 max-w-[260px]">
            ${progHtml || '<div class="text-[11px] text-slate-400">尚未設定目標價</div>'}
            ${miniHorizonsHtml}
          </td>
        </tr>`;
      })
      .join('');

    if (tfoot) {
      const unrealPct = footAgg.totalCostBase > 0 ? footAgg.totalUnrealized / footAgg.totalCostBase : null;
      const totalRoi = footAgg.totalBuyCost > 0 ? footAgg.totalPnl / footAgg.totalBuyCost : null;
      const weightedUpside =
        footAgg.weightedUpsideDen > 0 ? footAgg.weightedUpsideNum / footAgg.weightedUpsideDen : null;
      const viewLabelMap = { short: '看短（1～3 月）', medium: '看中（2～4 季）', long: '看長（1～3 年+）' };
      latestTargetFootStats = {
        viewKey: horizonOverride || 'stock',
        viewLabel: horizonOverride ? viewLabelMap[horizonOverride] : '各股設定',
        count: footAgg.count,
        targetCount: footAgg.targetCount,
        reachedCount: footAgg.reachedCount,
        weightedUpsideNum: footAgg.weightedUpsideNum,
        weightedUpsideDen: footAgg.weightedUpsideDen,
        weightedUpside,
        items: footAgg.weightedItems.slice().sort((a, b) => b.marketValue - a.marketValue),
      };
      tfoot.innerHTML = `
        <tr>
          <td class="py-2.5 px-2 whitespace-nowrap font-semibold">小計（共 ${footAgg.count} 檔）</td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap">$${fmtInt(footAgg.totalNetValue)}</td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass(footAgg.totalUnrealized)}">
            <div>${fmtSigned(footAgg.totalUnrealized)}</div>
            ${unrealPct !== null ? `<div class="text-[10px] font-normal">${fmtPct(unrealPct, 2)}</div>` : ''}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass(footAgg.totalRealized)}">
            <div>${fmtSigned(footAgg.totalRealized)}</div>
            ${footAgg.totalDividends > 0 ? `<div class="text-[10px] font-normal text-sky-400">息 $${fmtInt(footAgg.totalDividends)}</div>` : ''}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass(footAgg.totalPnl)}">
            <div>${fmtSigned(footAgg.totalPnl)}</div>
            ${totalRoi !== null ? `<div class="text-[10px] font-normal">${fmtPct(totalRoi, 2)}</div>` : ''}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums text-slate-400">--</td>
          <td class="py-2.5 px-2 whitespace-nowrap text-[11px]">
            ${footAgg.targetCount > 0
              ? `<span>達標 ${footAgg.reachedCount}/${footAgg.targetCount} 檔</span><span class="opacity-50 mx-1.5">｜</span><span class="text-slate-400">淨值加權空間</span> <span class="tabular-nums font-semibold ${pnlClass(weightedUpside)}">${weightedUpside !== null ? fmtPct(weightedUpside, 2) : '--'}</span> ${renderGuideBadgeHtml('stock-weighted-upside', '查看淨值加權空間實數算式')}`
              : `<span class="text-slate-400">無目標價設定</span> ${renderGuideBadgeHtml('stock-weighted-upside', '查看淨值加權空間說明')}`}
          </td>
        </tr>
      `;
    }

    tbody.querySelectorAll('.stock-row').forEach((tr) => {
      tr.addEventListener('click', (e) => {
        if (e.target.closest?.('.tp-origin-badge')) return;
        ctx.drawer.openDrawer(tr.dataset.code);
      });
    });

    tbody.querySelectorAll('.stock-analysis-link, .inline-price-cell').forEach((el) => {
      el.addEventListener('click', (e) => e.stopPropagation());
    });

    tbody.querySelectorAll('.inline-price-input').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const code = e.target.dataset.inlinePrice;
        const nextPrice = parseFloat(e.target.value);
        if (!Number.isFinite(nextPrice) || nextPrice < 0) return;
        const st = appData.stocks.find((s) => s.code === code);
        if (st && st.currentPrice !== nextPrice) {
          st.currentPrice = nextPrice;
          ctx.saveState('手動修改現價');
          ctx.recomputeAndRenderAll();
          showToast(`已更新 ${st.code} ${st.name} 現價為 ${nextPrice}`, 'success');
        }
      });
    });
  }

  function resolveDtPresetDates(preset, todayIso) {
    if (!preset || preset === 'ALL') return { from: '', to: '' };
    if (preset === 'MTD') return { from: `${todayIso.slice(0, 7)}-01`, to: todayIso };
    if (preset === 'YTD') return { from: `${todayIso.slice(0, 4)}-01-01`, to: todayIso };
    const d = new Date(`${todayIso}T00:00:00Z`);
    if (preset === '3M') {
      d.setUTCMonth(d.getUTCMonth() - 3);
      return { from: d.toISOString().slice(0, 10), to: todayIso };
    }
    if (preset === '1Y') {
      d.setUTCFullYear(d.getUTCFullYear() - 1);
      return { from: d.toISOString().slice(0, 10), to: todayIso };
    }
    return { from: '', to: '' };
  }

  function renderDayTradeTab() {
    const appData = ctx.getAppData();
    const { uiState, fmtSigned, pnlClass, showToast } = ctx;
    const allList = appData.dayTrades || [];
    const dateFiltered = filterDayTradesByRange(allList, {
      from: uiState.dtDateFrom,
      to: uiState.dtDateTo,
    });

    const fromInp = document.getElementById('dtFilterFrom');
    const toInp = document.getElementById('dtFilterTo');
    const badgeEl = document.getElementById('dtFilterSummaryBadge');
    const clearDtBtn = document.getElementById('btnClearDtDateFilter');
    if (fromInp && fromInp.value !== (uiState.dtDateFrom || '')) fromInp.value = uiState.dtDateFrom || '';
    if (toInp && toInp.value !== (uiState.dtDateTo || '')) toInp.value = uiState.dtDateTo || '';
    const hasDateFilter = Boolean(uiState.dtDateFrom || uiState.dtDateTo);
    if (clearDtBtn) clearDtBtn.classList.toggle('hidden', !hasDateFilter);
    if (badgeEl) {
      if (hasDateFilter) {
        let s = uiState.dtDateFrom || '最早';
        let e = uiState.dtDateTo || '最新';
        if (uiState.dtDateFrom && uiState.dtDateTo && uiState.dtDateFrom > uiState.dtDateTo) {
          s = uiState.dtDateTo;
          e = uiState.dtDateFrom;
        }
        badgeEl.textContent = `${s} ~ ${e}：共 ${dateFiltered.length} / 全期 ${allList.length} 筆`;
      } else {
        badgeEl.textContent = `全部期間：共 ${allList.length} 筆`;
      }
    }

    const totalCount = dateFiltered.length;
    const winCount = dateFiltered.filter((d) => Number(d.netPnl) > 0).length;
    const winRate = totalCount > 0 ? winCount / totalCount : 0;
    const totalPnl = dateFiltered.reduce((s, d) => s + (Number(d.netPnl) || 0), 0);
    const avgPnl = totalCount > 0 ? totalPnl / totalCount : 0;
    const maxWin = dateFiltered.reduce((mx, d) => Math.max(mx, Number(d.netPnl) || 0), 0);
    const maxLoss = dateFiltered.reduce((mn, d) => Math.min(mn, Number(d.netPnl) || 0), 0);

    const cards = [
      { t: '總當沖筆數', v: `${totalCount} 筆`, cls: '' },
      { t: '當沖整體勝率', v: `${(winRate * 100).toFixed(1)}%`, cls: winRate >= 0.5 ? 'rise-text' : 'fall-text' },
      { t: '累計當沖淨損益', v: fmtSigned(totalPnl), cls: pnlClass(totalPnl) },
      { t: '平均單筆損益', v: fmtSigned(avgPnl), cls: pnlClass(avgPnl) },
      { t: '單筆最佳 / 最差', v: `${fmtSigned(maxWin)} / ${fmtSigned(maxLoss)}`, cls: 'text-sm sm:text-base' },
    ];
    document.getElementById('dtKpiGrid').innerHTML = cards
      .map(
        (c) => `
      <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div class="text-xs text-slate-500 dark:text-slate-400">${c.t}</div>
        <div class="text-lg sm:text-xl font-bold mt-1 tabular-nums ${c.cls}">${c.v}</div>
      </div>`
      )
      .join('');

    const byStock = new Map();
    for (const dt of dateFiltered) {
      const key = dt.code ? `${dt.code} ${dt.name}` : dt.name;
      if (!byStock.has(key)) byStock.set(key, { key, count: 0, wins: 0, netPnl: 0 });
      const rec = byStock.get(key);
      const pnl = Number(dt.netPnl) || 0;
      rec.count += 1;
      if (pnl > 0) rec.wins += 1;
      rec.netPnl += pnl;
    }
    const agg = Array.from(byStock.values()).sort((a, b) => b.netPnl - a.netPnl);
    ctx.charts.renderDayTradeChart(agg);

    const trendSeries = calcDayTradePeriodSeries(dateFiltered, {
      period: uiState.dtTrendPeriod || 'month',
      fillEmpty: true,
    });
    ctx.charts.renderDayTradeTrendChart(trendSeries, uiState.dtTrendPeriod || 'month');

    const filtered = filterDayTradesByRange(dateFiltered, { query: uiState.dtSearch })
      .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

    const subEl = document.getElementById('dtTableSubtotal');
    if (subEl) {
      const tCnt = filtered.length;
      const tWins = filtered.filter((d) => Number(d.netPnl) > 0).length;
      const tWr = tCnt > 0 ? ((tWins / tCnt) * 100).toFixed(1) : '0.0';
      const tPnl = filtered.reduce((s, d) => s + (Number(d.netPnl) || 0), 0);
      subEl.innerHTML = `顯示 ${tCnt} 筆 ｜ 勝率 ${tWr}% ｜ 淨損益 <span class="font-semibold ${pnlClass(tPnl)}">${fmtSigned(tPnl)}</span>`;
    }

    document.getElementById('dtTableBody').innerHTML = filtered.length
      ? filtered
          .map(
            (d) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-2 px-2 font-mono">${escapeHtml(d.date)}</td>
        <td class="py-2 px-2 font-mono">${escapeHtml(d.code || '--')}</td>
        <td class="py-2 px-2 font-medium">${escapeHtml(d.name)}</td>
        <td class="py-2 px-2 text-right tabular-nums font-semibold ${pnlClass(d.netPnl)}">${fmtSigned(d.netPnl)}</td>
        <td class="py-2 px-2">
          <span class="text-[10px] px-2 py-0.5 rounded-full ${d.linkedToLedger ? 'bg-slate-100 dark:bg-slate-800 text-slate-400' : 'bg-sky-500/15 text-sky-400'}">
            ${d.linkedToLedger ? '僅供統計（已計入個股明細）' : '計入帳上淨值'}
          </span>
        </td>
        <td class="py-2 px-2 text-right">
          <button type="button" data-del-dt="${escapeHtml(d.id)}" class="text-rose-500 hover:underline text-xs">刪除</button>
        </td>
      </tr>`
          )
          .join('')
      : `<tr><td colspan="6" class="py-8 text-center text-slate-400">所選時間範圍或搜尋條件下無當沖紀錄</td></tr>`;

    document.querySelectorAll('[data-del-dt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delDt;
        appData.dayTrades = appData.dayTrades.filter((x) => x.id !== id);
        ctx.saveState('刪除當沖紀錄');
        ctx.recomputeAndRenderAll();
        showToast('已刪除該筆當沖紀錄', 'info');
      });
    });
  }

  function renderLoanLedgerSection() {
    const appData = ctx.getAppData();
    const latestSummary = ctx.getLatestSummary();
    const { fmtInt, showToast } = ctx;
    const loanState = calcLoanStateAtDate(appData, todayLocalISO());
    const loans = loanState.loans;

    // 資金水位摘要列
    const strip = document.getElementById('loanSummaryStrip');
    if (strip) {
      strip.innerHTML = `
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">累計實拿撥款</div>
          <div class="font-bold tabular-nums mt-0.5">$${fmtInt(loanState.disbursedCash)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">目前總剩餘貸款</div>
          <div class="font-bold tabular-nums mt-0.5 text-amber-500">$${fmtInt(loanState.totalLoanBalance)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">累計已繳款</div>
          <div class="font-bold tabular-nums mt-0.5">$${fmtInt(loanState.totalBankPayments)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">帳上可用現金</div>
          <div class="font-bold tabular-nums mt-0.5 text-sky-400">$${fmtInt(latestSummary ? latestSummary.cashBalance : 0)}</div>
        </div>`;
    }

    // 轉貸代償結清舊借款下拉選單
    const settleSel = document.getElementById('loanSettledId');
    if (settleSel) {
      const curSettle = settleSel.value;
      const candidates = loans.filter((l) => l.id !== editingLoanId && !l.isSettled);
      settleSel.innerHTML = `<option value="">無（新借款／增貸）</option>` +
        candidates.map((l) => `<option value="${escapeHtml(l.id)}">結清：${escapeHtml(l.name)}（餘額 $${fmtInt(l.currentBalance)}）</option>`).join('');
      if (candidates.some((l) => l.id === curSettle)) settleSel.value = curSettle;
    }

    // 每月繳款對應借款下拉選單
    const mpLoanSel = document.getElementById('mpLoanId');
    if (mpLoanSel) {
      const curVal = mpLoanSel.value;
      mpLoanSel.innerHTML = loans.length > 0
        ? loans.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}${l.isSettled ? ' (已結清)' : ` (餘 $${fmtInt(l.currentBalance)})`}</option>`).join('') +
          `<option value="__ALL__">全戶合計總餘額覆寫</option>`
        : `<option value="">（尚未建立借款）</option>`;
      if (curVal && Array.from(mpLoanSel.options).some((o) => o.value === curVal)) mpLoanSel.value = curVal;
    }

    const loanBody = document.getElementById('loanListBody');
    if (!loanBody) return;
    if (loans.length === 0) {
      loanBody.innerHTML = `<tr><td colspan="6" class="py-3 text-center text-slate-400">尚無借款紀錄（若使用純自有資金可略過，直接於下方「資金入金／出金」記帳）</td></tr>`;
      return;
    }

    loanBody.innerHTML = loans
      .map(
        (l) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 ${l.isSettled ? 'row-dimmed' : ''}">
        <td class="py-1.5 px-2 font-mono text-slate-400 whitespace-nowrap">${escapeHtml(l.date || '期初')}</td>
        <td class="py-1.5 px-2 font-medium">
          ${escapeHtml(l.name)}
          ${l.isSettled ? '<span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-400">已轉貸結清</span>' : ''}
          ${l.note ? `<div class="text-[10px] text-slate-400">${escapeHtml(l.note)}</div>` : ''}
        </td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt(l.principal)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums text-sky-400">$${fmtInt(l.netCashIn)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums font-semibold ${l.currentBalance > 0 ? 'text-amber-500' : 'text-slate-400'}">$${fmtInt(l.currentBalance)}</td>
        <td class="py-1.5 px-2 text-right whitespace-nowrap">
          <button type="button" data-edit-loan="${escapeHtml(l.id)}" class="text-sky-400 hover:underline mr-2">編輯</button>
          <button type="button" data-del-loan="${escapeHtml(l.id)}" class="text-rose-500 hover:underline">刪除</button>
        </td>
      </tr>`
      )
      .join('');

    loanBody.querySelectorAll('[data-edit-loan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const l = (appData.loanConfig.loans || []).find((x) => x.id === btn.dataset.editLoan);
        if (!l) return;
        editingLoanId = l.id;
        document.getElementById('loanDate').value = l.date || '';
        document.getElementById('loanName').value = l.name || '';
        document.getElementById('loanPrincipal').value = l.principal || '';
        document.getElementById('loanNetCashIn').value = l.netCashIn ?? l.principal ?? '';
        document.getElementById('loanNote').value = l.note || '';
        renderLoanLedgerSection();
        const settleEl = document.getElementById('loanSettledId');
        if (settleEl) settleEl.value = l.settledLoanId || '';
        const submitBtn = document.getElementById('btnSubmitLoan');
        if (submitBtn) submitBtn.textContent = '更新借款';
        document.getElementById('btnCancelEditLoan')?.classList.remove('hidden');
      });
    });

    loanBody.querySelectorAll('[data-del-loan]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delLoan;
        appData.loanConfig.loans = (appData.loanConfig.loans || []).filter((l) => l.id !== id);
        appData.loanConfig.bankDisbursement = appData.loanConfig.loans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
        if (editingLoanId === id) resetLoanForm();
        ctx.saveState('刪除借款紀錄');
        ctx.recomputeAndRenderAll();
        showToast('已刪除該筆借款並重算全部指標', 'info');
      });
    });
  }

  function resetLoanForm() {
    editingLoanId = null;
    document.getElementById('loanDate').value = todayLocalISO();
    document.getElementById('loanName').value = '';
    document.getElementById('loanPrincipal').value = '';
    document.getElementById('loanNetCashIn').value = '';
    document.getElementById('loanSettledId').value = '';
    document.getElementById('loanNote').value = '';
    const submitBtn = document.getElementById('btnSubmitLoan');
    if (submitBtn) submitBtn.textContent = '+ 新增借款';
    document.getElementById('btnCancelEditLoan')?.classList.add('hidden');
  }

  function renderLedgerTab() {
    const appData = ctx.getAppData();
    const latestSummary = ctx.getLatestSummary();
    const { fmtInt, fmtSigned, fmtPct, pnlClass, showToast } = ctx;

    renderLoanLedgerSection();

    const loanNameMap = new Map(((appData.loanConfig && appData.loanConfig.loans) || []).map((l) => [l.id, l.name]));
    const mps = [...(appData.monthlyPayments || [])].sort((a, b) => (a.date > b.date ? -1 : 1));
    document.getElementById('mpTableBody').innerHTML = mps
      .map((mp) => {
        const loanLabel = mp.loanId === '__ALL__'
          ? '全戶覆寫'
          : (loanNameMap.get(mp.loanId) || (loanNameMap.size <= 1 ? (Array.from(loanNameMap.values())[0] || '--') : '--'));
        return `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-1.5 px-2 font-mono">${escapeHtml(mp.date)}</td>
        <td class="py-1.5 px-2 text-slate-400 truncate loan-label-cell">${escapeHtml(loanLabel)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt(mp.amount)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">${mp.balance !== null && mp.balance !== undefined ? '$' + fmtInt(mp.balance) : '--'}</td>
        <td class="py-1.5 px-2 text-right">
          <button type="button" data-del-mp="${escapeHtml(mp.id)}" class="text-rose-500 hover:underline">刪除</button>
        </td>
      </tr>`;
      })
      .join('');

    document.querySelectorAll('[data-del-mp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delMp;
        appData.monthlyPayments = appData.monthlyPayments.filter((m) => m.id !== id);
        ctx.saveState('刪除每月繳款');
        ctx.recomputeAndRenderAll();
      });
    });

    // 資金入金/出金表格
    const cfs = [...(appData.capitalFlows || [])].sort((a, b) => (a.date > b.date ? -1 : 1));
    const netCapIn = getCumulativeCapitalIn(cfs);
    document.getElementById('capitalFlowSummaryBadge').textContent = `累計自有淨入金 ${fmtSigned(netCapIn)} 元`;
    document.getElementById('cfTableBody').innerHTML = cfs.length
      ? cfs
          .map((cf) => {
            const signedAmt = cf.type === '出金' ? -Math.abs(Number(cf.amount) || 0) : Math.abs(Number(cf.amount) || 0);
            return `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="py-1.5 px-2 font-mono">${escapeHtml(cf.date)}</td>
            <td class="py-1.5 px-2">
              <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${cf.type === '出金' ? 'fall-bg border' : 'rise-bg border'}">${escapeHtml(cf.type)}</span>
            </td>
            <td class="py-1.5 px-2 text-right tabular-nums font-semibold ${pnlClass(signedAmt)}">${fmtSigned(signedAmt)}</td>
            <td class="py-1.5 px-2 text-slate-400">${escapeHtml(cf.note || '--')}</td>
            <td class="py-1.5 px-2 text-right">
              <button type="button" data-del-cf="${escapeHtml(cf.id)}" class="text-rose-500 hover:underline">刪除</button>
            </td>
          </tr>`;
          })
          .join('')
      : `<tr><td colspan="5" class="py-4 text-center text-slate-400">尚無自有資金入金或出金紀錄</td></tr>`;

    document.querySelectorAll('[data-del-cf]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delCf;
        appData.capitalFlows = (appData.capitalFlows || []).filter((c) => c.id !== id);
        ctx.saveState('刪除資金進出紀錄');
        ctx.recomputeAndRenderAll();
        showToast('已刪除該筆資金紀錄並重算全部指標', 'info');
      });
    });

    const annualRows = calcAnnualStats(appData, latestSummary);
    const annualTitleEl = document.getElementById('annualStatsTitle');
    if (annualTitleEl) {
      const firstYear = annualRows.length > 0 && annualRows[0].year ? annualRows[0].year : '';
      annualTitleEl.textContent = firstYear
        ? `全年度績效統計（${firstYear}–至今，自動動態計算）`
        : '全年度績效統計（自動動態計算）';
    }
    const totDiv = annualRows.reduce((s, r) => s + r.annualDividends, 0);
    const totCap = annualRows.reduce((s, r) => s + r.annualCapitalIn, 0);
    const lastRow = annualRows[annualRows.length - 1];
    document.getElementById('annualStatsBody').innerHTML = annualRows
      .map(
        (a) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-1.5 px-2 font-mono font-semibold whitespace-nowrap">${escapeHtml(a.year)}${a.isLive ? '<span class="ml-1 text-[10px] px-1 py-0.5 rounded bg-sky-500/15 text-sky-400">即時</span>' : ''}</td>
        <td class="py-1.5 px-2 font-mono text-slate-400 whitespace-nowrap">${escapeHtml(a.date)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt(a.totalNav)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums font-medium ${pnlClass(a.netProfitAfterLoan)}">${fmtSigned(a.netProfitAfterLoan)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${a.annualCapitalIn ? 'text-sky-400 font-medium' : 'text-slate-400'}">${a.annualCapitalIn ? fmtSigned(a.annualCapitalIn) : '--'}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass(a.annualNavDiff)}">${fmtSigned(a.annualNavDiff)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass(a.annualProfitDiff)}">${fmtSigned(a.annualProfitDiff)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass(a.annualReturnPct)}">${fmtPct(a.annualReturnPct, 2)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums text-sky-400">$${fmtInt(a.annualDividends)}</td>
      </tr>`
      )
      .join('') + (lastRow ? `
      <tr class="border-t-2 border-slate-300 dark:border-slate-700 font-semibold bg-slate-50/70 dark:bg-slate-900/50">
        <td class="py-2 px-2" colspan="2">累計 (${annualRows[0].year}–${lastRow.year})</td>
        <td class="py-2 px-2 text-right tabular-nums">$${fmtInt(lastRow.totalNav)}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass(lastRow.netProfitAfterLoan)}">${fmtSigned(lastRow.netProfitAfterLoan)}</td>
        <td class="py-2 px-2 text-right tabular-nums text-sky-400">${totCap ? fmtSigned(totCap) : '--'}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass(lastRow.totalNav - (latestSummary.bankDisbursement || 0) - totCap)}">${fmtSigned(lastRow.totalNav - (latestSummary.bankDisbursement || 0) - totCap)}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass(lastRow.netProfitAfterLoan)}">${fmtSigned(lastRow.netProfitAfterLoan)}</td>
        <td class="py-2 px-2 text-right tabular-nums">--</td>
        <td class="py-2 px-2 text-right tabular-nums text-sky-400">$${fmtInt(totDiv)}</td>
      </tr>` : '');
  }

  function autoFillCreditDefaultsFromPosition(force = false) {
    const type = document.getElementById('txType').value;
    const code = document.getElementById('txCode').value.trim().toUpperCase();
    const shares = parseFloat(document.getElementById('txShares').value) || 0;
    const date = document.getElementById('txDate').value || todayLocalISO();
    const latestSummary = ctx.getLatestSummary();
    const m = latestSummary ? latestSummary.stockMetrics.find((x) => x.code === code) : null;
    const rateEl = document.getElementById('txMarginRate');
    const loanEl = document.getElementById('txMarginLoan');
    const intEl = document.getElementById('txInterest');
    const smEl = document.getElementById('txShortMargin');
    const scEl = document.getElementById('txShortCollateral');

    if (type === '融資賣出' || type === '現金償還') {
      if (m && m.marginShares > 0 && shares > 0) {
        const est = estimateMarginRepayFifo(
          m.marginLots,
          shares,
          date,
          Number(rateEl.value) > 0 ? Number(rateEl.value) : null
        );
        if (force || !loanEl.value) {
          loanEl.value = est.repaidLoan;
        }
        if (force || !intEl.value) {
          intEl.value = est.estimatedInterest;
        }
      }
    } else if (type === '融券買進') {
      if (m && m.shortShares > 0 && shares > 0) {
        const frac = Math.min(1, shares / m.shortShares);
        if (force || !smEl.value) smEl.value = Math.round(m.shortMarginBalance * frac);
        if (force || !scEl.value) scEl.value = Math.round(m.shortCollateralBalance * frac);
        if (force || !intEl.value) {
          const coverDays = parseISODays(date);
          let estInt = 0;
          if (coverDays !== null && Array.isArray(m.shortLots)) {
            for (const lot of m.shortLots) {
              const ld = parseISODays(lot.date);
              if (ld === null) continue;
              const held = Math.max(0, coverDays - ld);
              const base = (lot.unitMargin + lot.unitCollateral) * lot.shares * frac;
              estInt += base * ((Number(lot.rate) || DEFAULT_SHORT_RATE_PCT) / 100) * (held / 365);
            }
          }
          intEl.value = Math.round(estInt);
        }
      }
    }
  }

  function recalcTxFormFields() {
    const type = document.getElementById('txType').value;
    const code = (document.getElementById('txCode')?.value || '').trim().toUpperCase();
    const name = (document.getElementById('txName')?.value || '').trim();
    const date = (document.getElementById('txDate')?.value || '').trim();
    const category = document.getElementById('txCategory').value.trim() || '個股';
    const market = document.getElementById('txMarket').value || 'TWSE';
    const price = parseFloat(document.getElementById('txPrice').value) || 0;
    const shares = parseFloat(document.getElementById('txShares').value) || 0;
    const discount = parseFloat(document.getElementById('txDiscount').value) || 0.18;
    const minFeeRaw = parseFloat(document.getElementById('txMinFee').value);
    const minFee = Number.isFinite(minFeeRaw) && minFeeRaw >= 0 ? minFeeRaw : 20;
    const isDayTrade = type === '賣出' && document.getElementById('txIsDayTrade').checked;
    const dividend = parseFloat(document.getElementById('txDividend').value) || 0;
    const incomeTax = parseFloat(document.getElementById('txIncomeTax').value) || 0;
    const wireFee = parseFloat(document.getElementById('txWireFee').value) || 0;

    const ratioRaw = document.getElementById('txMarginRatio')?.value;
    const loanRaw = document.getElementById('txMarginLoan')?.value;
    const smRaw = document.getElementById('txShortMargin')?.value;
    const scRaw = document.getElementById('txShortCollateral')?.value;
    const bfRaw = document.getElementById('txBorrowFee')?.value;
    const intRaw = document.getElementById('txInterest')?.value;

    const res = calcTradeFees({
      type,
      code,
      name,
      date,
      price,
      shares,
      discount,
      minFee,
      category,
      market,
      isDayTrade,
      dividend,
      incomeTax,
      wireFee,
      marginRatio: ratioRaw ? parseFloat(ratioRaw) / 100 : null,
      marginLoan: loanRaw !== undefined && loanRaw !== '' ? parseFloat(loanRaw) : null,
      shortMargin: smRaw !== undefined && smRaw !== '' ? parseFloat(smRaw) : null,
      shortCollateral: scRaw !== undefined && scRaw !== '' ? parseFloat(scRaw) : null,
      borrowFeeRate: DEFAULT_BORROW_FEE_RATE,
      borrowFee: bfRaw !== undefined && bfRaw !== '' ? parseFloat(bfRaw) : null,
      interest: intRaw ? parseFloat(intRaw) : 0,
      fee: type === '現金償還' ? (parseFloat(document.getElementById('txFee').value) || 0) : null,
    });
    document.getElementById('txFeeBefore').value = res.feeBefore.toFixed(2);
    document.getElementById('txFee').value = res.fee.toFixed(2);
    document.getElementById('txTax').value = res.tax.toFixed(2);
    document.getElementById('txNetCashflow').value = res.netCashflow.toFixed(2);

    const taxHintEl = document.getElementById('txTaxRateHint');
    if (taxHintEl) {
      taxHintEl.textContent = res.taxRateReason || '';
    }

    const hintEl = document.getElementById('txCreditCalcHint');
    if (hintEl) {
      if (type === '融資買進') {
        hintEl.textContent = `自動試算融資 $${ctx.fmtInt(res.marginLoan)} 元（自備款 $${ctx.fmtInt(Math.max(0, price * shares - res.marginLoan))} + 手續費 $${ctx.fmtInt(res.fee)}）`;
      } else if (type === '融資賣出') {
        const rateLabel = res.taxRate === 0 ? '0%' : `${(res.taxRate * 100).toFixed(1)}%`;
        hintEl.textContent = `償還融資本金 $${ctx.fmtInt(res.marginLoan)} + 利息 $${ctx.fmtInt(res.interest)}（利息依 FIFO 融資批次 × 動用天數÷365 試算，與 AVG／FIFO 成本法無關；指定沖銷批次請以券商對帳單為準，稅率 ${rateLabel}）`;
      } else if (type === '現金償還') {
        hintEl.textContent = `現償本金 $${ctx.fmtInt(res.marginLoan)} + 利息 $${ctx.fmtInt(res.interest)}（利息依 FIFO 融資批次試算，與成本法無關；填股數則對應轉現股，股數為 0 且部分還款僅降融資負債）`;
      } else if (type === '融券賣出') {
        hintEl.textContent = `繳交保證金 $${ctx.fmtInt(res.shortMargin)}｜鎖定擔保品 $${ctx.fmtInt(res.shortCollateral)}（已扣借券費 $${ctx.fmtInt(res.borrowFee)}）`;
      } else if (type === '融券買進') {
        hintEl.textContent = `退回保證金 $${ctx.fmtInt(res.shortMargin)} + 擔保品 $${ctx.fmtInt(res.shortCollateral)} - 回補價金手續費 + 利息 $${ctx.fmtInt(res.interest)}`;
      } else {
        hintEl.textContent = '';
      }
    }
  }

  function toggleTxFormVisibility() {
    const type = document.getElementById('txType').value;
    const isDiv = type === '配息';
    const needsPrice = PRICE_TX_TYPES.has(type);
    const isCredit = ['融資買進', '融資賣出', '現金償還', '融券賣出', '融券買進'].includes(type);
    document.getElementById('txTradeFields').classList.toggle('hidden', isDiv);
    document.getElementById('txDivFields').classList.toggle('hidden', !isDiv);
    document.getElementById('wrapTxDayTrade').classList.toggle('hidden', type !== '賣出');

    const wrapPrice = document.getElementById('wrapTxPrice');
    const txPriceEl = document.getElementById('txPrice');
    if (wrapPrice) wrapPrice.classList.toggle('hidden', !needsPrice);
    if (txPriceEl) {
      txPriceEl.required = needsPrice;
      txPriceEl.min = needsPrice ? '0.01' : '0';
      if (!needsPrice) txPriceEl.value = '';
    }

    const creditWrap = document.getElementById('txCreditFields');
    if (creditWrap) creditWrap.classList.toggle('hidden', !isCredit);
    document.getElementById('wrapMarginRatio')?.classList.toggle('hidden', type !== '融資買進' && type !== '融券賣出');
    document.getElementById('wrapMarginLoan')?.classList.toggle('hidden', !['融資買進', '融資賣出', '現金償還'].includes(type));
    document.getElementById('wrapMarginRate')?.classList.toggle('hidden', !['融資買進', '融資賣出', '現金償還'].includes(type));
    document.getElementById('wrapShortMargin')?.classList.toggle('hidden', !['融券賣出', '融券買進'].includes(type));
    document.getElementById('wrapShortCollateral')?.classList.toggle('hidden', type !== '融券買進');
    document.getElementById('wrapBorrowFee')?.classList.toggle('hidden', type !== '融券賣出');
    document.getElementById('wrapCreditInterest')?.classList.toggle('hidden', !['融資賣出', '現金償還', '融券買進'].includes(type));

    const ratioLbl = document.getElementById('lblMarginRatio');
    const ratioInp = document.getElementById('txMarginRatio');
    if (ratioLbl && ratioInp) {
      if (type === '融資買進') {
        ratioLbl.textContent = '融資成數 (%)';
        const market = document.getElementById('txMarket').value;
        ratioInp.placeholder = market === 'TPEx' ? '50' : '60';
      } else if (type === '融券賣出') {
        ratioLbl.textContent = '保證金成數 (%)';
        ratioInp.placeholder = '90';
      }
    }
    const loanLbl = document.getElementById('lblMarginLoan');
    if (loanLbl) {
      loanLbl.textContent = type === '融資買進' ? '融資金額 (留空自動算)' : '償還融資本金';
    }
    const smLbl = document.getElementById('lblShortMargin');
    if (smLbl) {
      smLbl.textContent = type === '融券賣出' ? '保證金 (留空自動算)' : '退回融券保證金';
    }
    const intLbl = document.getElementById('lblCreditInterest');
    if (intLbl) {
      intLbl.textContent = type === '融券買進' ? '保證金/擔保品利息 (+)' : '融資利息支出 (-)';
    }

    recalcTxFormFields();
  }

  function applyResolvedSymbol(entry) {
    if (!entry) return;
    const appData = ctx.getAppData();
    const existing = appData.stocks.find((s) => s.code === entry.code);
    isSyncingSymbolInput = true;
    try {
      document.getElementById('txCode').value = entry.code;
      document.getElementById('txName').value = existing ? existing.name : entry.name;
      document.getElementById('txCategory').value = existing ? existing.category : entry.category;
      document.getElementById('txMarket').value = existing ? existing.market : entry.market;
      if (existing && existing.currentPrice > 0 && !Number(document.getElementById('txPrice').value)) {
        document.getElementById('txPrice').value = existing.currentPrice;
      }
    } finally {
      isSyncingSymbolInput = false;
    }
    autoFillCreditDefaultsFromPosition(false);
    toggleTxFormVisibility();
  }

  function bindTableAndFormEvents() {
    const { uiState, fmtInt, fmtSigned, showToast } = ctx;

    // Stock Table controls
    document.getElementById('btnFilterHolding').addEventListener('click', () => {
      uiState.holdingOnly = true;
      ctx.saveState();
      ctx.updateSegmentedButtons();
      renderStockTable();
    });
    document.getElementById('btnFilterAllStocks').addEventListener('click', () => {
      uiState.holdingOnly = false;
      ctx.saveState();
      ctx.updateSegmentedButtons();
      renderStockTable();
    });
    document.querySelectorAll('.stock-target-view-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.targetView = btn.dataset.targetView || 'stock';
        ctx.updateSegmentedButtons();
        renderStockTable();
      });
    });

    document.getElementById('selectCategoryFilter').addEventListener('change', (e) => {
      uiState.categoryFilter = e.target.value;
      renderStockTable();
    });
    const searchInput = document.getElementById('inputStockSearch');
    const clearBtn = document.getElementById('btnClearStockSearch');
    searchInput.addEventListener('input', (e) => {
      uiState.searchQuery = e.target.value;
      clearBtn.classList.toggle('hidden', !uiState.searchQuery);
      renderStockTable();
    });
    clearBtn.addEventListener('click', () => {
      searchInput.value = '';
      uiState.searchQuery = '';
      clearBtn.classList.add('hidden');
      renderStockTable();
    });

    document.querySelectorAll('#tab-stocks th[data-sort]').forEach((th) => {
      th.addEventListener('click', () => {
        const key = th.dataset.sort;
        if (uiState.sortKey === key) uiState.sortDir = uiState.sortDir === 'desc' ? 'asc' : 'desc';
        else {
          uiState.sortKey = key;
          uiState.sortDir = key === 'code' ? 'asc' : 'desc';
        }
        renderStockTable();
      });
    });

    // 開啟歷史配息推算彈窗按鈕
    document.getElementById('btnOpenDivInferFromStocks')?.addEventListener('click', () => {
      if (ctx.openDividendInferModal) ctx.openDividendInferModal('');
    });
    document.getElementById('btnOpenDivInferFromLedger')?.addEventListener('click', () => {
      if (ctx.openDividendInferModal) ctx.openDividendInferModal('');
    });

    // Offline import panel & drag-drop
    document.getElementById('btnToggleOfflineImport').addEventListener('click', () => {
      document.getElementById('offlineImportPanel').classList.toggle('hidden');
    });
    document.getElementById('inputPriceFiles').addEventListener('change', (e) => {
      if (e.target.files.length) ctx.prices.handleOfflinePriceFiles(e.target.files);
      e.target.value = '';
    });
    const dropZone = document.getElementById('priceDropZone');
    ['dragenter', 'dragover'].forEach((ev) =>
      dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropZone.classList.add('border-sky-500');
      })
    );
    ['dragleave', 'drop'].forEach((ev) =>
      dropZone.addEventListener(ev, (e) => {
        e.preventDefault();
        dropZone.classList.remove('border-sky-500');
      })
    );
    dropZone.addEventListener('drop', (e) => {
      if (e.dataTransfer.files.length) ctx.prices.handleOfflinePriceFiles(e.dataTransfer.files);
    });

    // Day trade form, range filter, trend period & search
    document.getElementById('dtDate').value = todayLocalISO();
    document.querySelectorAll('.dt-range-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.dtRange || 'ALL';
        const { from, to } = resolveDtPresetDates(preset, todayLocalISO());
        uiState.dtRangePreset = preset;
        uiState.dtDateFrom = from;
        uiState.dtDateTo = to;
        ctx.updateSegmentedButtons();
        renderDayTradeTab();
      });
    });
    const handleDtDateChange = () => {
      uiState.dtDateFrom = document.getElementById('dtFilterFrom')?.value || '';
      uiState.dtDateTo = document.getElementById('dtFilterTo')?.value || '';
      uiState.dtRangePreset = uiState.dtDateFrom || uiState.dtDateTo ? 'CUSTOM' : 'ALL';
      ctx.updateSegmentedButtons();
      renderDayTradeTab();
    };
    document.getElementById('dtFilterFrom')?.addEventListener('change', handleDtDateChange);
    document.getElementById('dtFilterTo')?.addEventListener('change', handleDtDateChange);
    document.getElementById('btnClearDtDateFilter')?.addEventListener('click', () => {
      uiState.dtRangePreset = 'ALL';
      uiState.dtDateFrom = '';
      uiState.dtDateTo = '';
      ctx.updateSegmentedButtons();
      renderDayTradeTab();
    });
    document.querySelectorAll('.dt-trend-period-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        uiState.dtTrendPeriod = btn.dataset.dtPeriod === 'year' ? 'year' : 'month';
        ctx.saveState();
        ctx.updateSegmentedButtons();
        renderDayTradeTab();
      });
    });
    document.getElementById('inputDtSearch').addEventListener('input', (e) => {
      uiState.dtSearch = e.target.value;
      renderDayTradeTab();
    });
    document.getElementById('dtCodeOrName').addEventListener('input', (e) => {
      renderDayTradeDatalist(e.target.value);
    });
    document.getElementById('formAddDayTrade').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const date = document.getElementById('dtDate').value;
      const q = document.getElementById('dtCodeOrName').value.trim();
      const netPnl = parseFloat(document.getElementById('dtNetPnl').value);
      const linked = document.getElementById('dtLinked').checked;
      if (!date || !q || !Number.isFinite(netPnl)) return;

      const matchedExisting = appData.stocks.find((s) => s.code === q.toUpperCase() || s.name === q);
      const matchedDict = matchedExisting || lookupStockByCode(q) || lookupStockByName(q);
      const code = matchedDict ? matchedDict.code : (/^[0-9A-Z]+$/i.test(q) ? q.toUpperCase() : '');
      const name = matchedDict ? matchedDict.name : q;
      appData.dayTrades.push({
        id: `dt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        date,
        code,
        name,
        netPnl,
        linkedToLedger: linked,
        note: linked ? '已含於個股買賣明細' : '獨立當沖損益',
      });
      ctx.saveState('新增當沖紀錄');
      document.getElementById('dtNetPnl').value = '';
      ctx.recomputeAndRenderAll();
      showToast('已新增當沖紀錄！', 'success');
    });

    // Add Transaction form — 代號 ⇄ 股名雙向自動帶入
    document.getElementById('txDate').value = todayLocalISO();
    const handleCodeInput = (e) => {
      if (isSyncingSymbolInput) return;
      const raw = e.target.value;
      renderCodeDatalist(raw);
      const cleaned = raw.trim().toUpperCase().split(/[\s|()（）]+/)[0];
      const appData = ctx.getAppData();
      const existing = appData.stocks.find((s) => s.code === cleaned);
      const dictHit = existing || lookupStockByCode(cleaned);
      if (dictHit) {
        applyResolvedSymbol(dictHit);
        return;
      }
      if (cleaned.startsWith('00')) {
        document.getElementById('txCategory').value = inferDefaultCategoryByCode(cleaned);
      }
      recalcTxFormFields();
    };
    document.getElementById('txCode').addEventListener('input', handleCodeInput);
    document.getElementById('txCode').addEventListener('change', handleCodeInput);

    const handleNameInput = (e) => {
      if (isSyncingSymbolInput) return;
      const raw = e.target.value;
      renderNameDatalist(raw);
      const trimmed = raw.trim();
      if (!trimmed) return;
      const appData = ctx.getAppData();
      const existing = appData.stocks.find((s) => s.name === trimmed || s.name.replace(/\s+/g, '') === trimmed.replace(/\s+/g, ''));
      const dictHit = existing || lookupStockByName(trimmed);
      if (dictHit) {
        applyResolvedSymbol(dictHit);
      }
    };
    document.getElementById('txName').addEventListener('input', handleNameInput);
    document.getElementById('txName').addEventListener('change', handleNameInput);

    document.getElementById('txType').addEventListener('change', () => {
      ['txMarginLoan', 'txShortMargin', 'txShortCollateral', 'txBorrowFee', 'txInterest'].forEach((id) => {
        const el = document.getElementById(id);
        if (el) el.value = '';
      });
      autoFillCreditDefaultsFromPosition(true);
      toggleTxFormVisibility();
    });

    ['txCategory', 'txMarket', 'txDate', 'txPrice', 'txShares', 'txDiscount', 'txMinFee', 'txIsDayTrade', 'txDividend', 'txIncomeTax', 'txWireFee', 'txMarginRatio', 'txMarginLoan', 'txMarginRate', 'txShortMargin', 'txShortCollateral', 'txBorrowFee', 'txInterest'].forEach((id) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        if (id === 'txShares' || id === 'txDate' || id === 'txMarginRate') {
          const type = document.getElementById('txType').value;
          if (['融資賣出', '現金償還', '融券買進'].includes(type)) autoFillCreditDefaultsFromPosition(true);
        }
        toggleTxFormVisibility();
      });
      el.addEventListener('change', () => toggleTxFormVisibility());
    });
    document.getElementById('btnRecalcTxForm').addEventListener('click', () => {
      autoFillCreditDefaultsFromPosition(true);
      recalcTxFormFields();
    });

    document.getElementById('formAddTx').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const code = document.getElementById('txCode').value.trim().toUpperCase();
      const name = document.getElementById('txName').value.trim() || code;
      const category = document.getElementById('txCategory').value.trim() || (code.startsWith('00') ? 'ETF' : '個股');
      const market = document.getElementById('txMarket').value;
      const type = document.getElementById('txType').value;
      const date = document.getElementById('txDate').value;
      if (!code || !date) return;

      const isPriceType = PRICE_TX_TYPES.has(type);
      const price = parseFloat(document.getElementById('txPrice').value);
      const shares = type === '配息' ? 0 : parseFloat(document.getElementById('txShares').value) || 0;
      if (isPriceType && (!Number.isFinite(price) || price <= 0)) {
        showToast('成交價格必須大於 0', 'error');
        document.getElementById('txPrice')?.focus();
        return;
      }
      if ((isPriceType || type === '配股') && (!Number.isFinite(shares) || shares <= 0)) {
        showToast('股數必須大於 0', 'error');
        document.getElementById('txShares')?.focus();
        return;
      }

      const safePrice = isPriceType ? price : 0;
      let st = appData.stocks.find((s) => s.code === code);
      if (!st) {
        st = {
          code,
          name,
          category,
          market,
          currentPrice: safePrice,
          analysis: {
            thesis: '',
            outlook: '',
            catalysts: '',
            risks: '',
            targetPrice: null,
            stopLossPrice: null,
            updatedAt: todayLocalISO(),
          },
          dividendInfo: {
            frequency: isEtfCategory(category, code) ? '季配/半年配' : '年配',
            nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
            history: [],
            updatedAt: todayLocalISO(),
          },
          financialReports: {
            quarterly: [],
            annual: [],
            aiAnalysis: { summary: '', model: '', updatedAt: '' },
            updatedAt: todayLocalISO(),
          },
        };
        appData.stocks.push(st);
        registerDynamicStocks([st], true);
      } else if (safePrice > 0 && st.currentPrice <= 0) {
        st.currentPrice = safePrice;
      }

      const discount = parseFloat(document.getElementById('txDiscount').value) || 0.18;
      const minFeeRaw = parseFloat(document.getElementById('txMinFee').value);
      const minFee = Number.isFinite(minFeeRaw) && minFeeRaw >= 0 ? minFeeRaw : 20;
      const loanRaw = document.getElementById('txMarginLoan')?.value;
      const smRaw = document.getElementById('txShortMargin')?.value;
      const scRaw = document.getElementById('txShortCollateral')?.value;
      const bfRaw = document.getElementById('txBorrowFee')?.value;
      const intRaw = document.getElementById('txInterest')?.value;
      const ratioRaw = document.getElementById('txMarginRatio')?.value;

      const autoRes = calcTradeFees({
        type,
        code,
        name: st.name,
        date,
        price: safePrice,
        shares,
        discount,
        minFee,
        category,
        market,
        isDayTrade: type === '賣出' && document.getElementById('txIsDayTrade').checked,
        dividend: parseFloat(document.getElementById('txDividend').value) || 0,
        incomeTax: parseFloat(document.getElementById('txIncomeTax').value) || 0,
        wireFee: parseFloat(document.getElementById('txWireFee').value) || 0,
        marginRatio: ratioRaw ? parseFloat(ratioRaw) / 100 : null,
        marginLoan: loanRaw !== undefined && loanRaw !== '' ? parseFloat(loanRaw) : null,
        shortMargin: smRaw !== undefined && smRaw !== '' ? parseFloat(smRaw) : null,
        shortCollateral: scRaw !== undefined && scRaw !== '' ? parseFloat(scRaw) : null,
        borrowFeeRate: DEFAULT_BORROW_FEE_RATE,
        borrowFee: bfRaw !== undefined && bfRaw !== '' ? parseFloat(bfRaw) : null,
        interest: intRaw ? parseFloat(intRaw) : 0,
        fee: type === '現金償還' ? (parseFloat(document.getElementById('txFee').value) || 0) : null,
      });

      const newTx = {
        id: `tx-${Date.now()}`,
        code,
        name: st.name,
        date,
        type,
        price: safePrice,
        shares,
        discount,
        minFee,
        feeBefore: parseFloat(document.getElementById('txFeeBefore').value) || 0,
        fee: parseFloat(document.getElementById('txFee').value) || 0,
        tax: parseFloat(document.getElementById('txTax').value) || 0,
        dividend: type === '配息' ? parseFloat(document.getElementById('txDividend').value) || 0 : 0,
        incomeTax: type === '配息' ? parseFloat(document.getElementById('txIncomeTax').value) || 0 : 0,
        wireFee: type === '配息' ? parseFloat(document.getElementById('txWireFee').value) || 0 : 0,
        netCashflow: parseFloat(document.getElementById('txNetCashflow').value) || 0,
      };
      if (['融資買進', '融資賣出', '現金償還'].includes(type)) {
        newTx.marginLoan = Math.round((autoRes.marginLoan || 0) * 100) / 100;
        newTx.marginRate = parseFloat(document.getElementById('txMarginRate')?.value) || DEFAULT_MARGIN_RATE_PCT;
        if (autoRes.interest) newTx.interest = Math.round(autoRes.interest * 100) / 100;
      }
      if (['融券賣出', '融券買進'].includes(type)) {
        newTx.shortMargin = Math.round((autoRes.shortMargin || 0) * 100) / 100;
        newTx.shortCollateral = Math.round((autoRes.shortCollateral || 0) * 100) / 100;
        if (autoRes.borrowFee) newTx.borrowFee = Math.round(autoRes.borrowFee * 100) / 100;
        if (autoRes.interest) newTx.interest = Math.round(autoRes.interest * 100) / 100;
      }

      appData.transactions.push(newTx);
      ctx.saveState('新增交易明細', null, { skipBackfillTrigger: true });
      ctx.recomputeAndRenderAll();
      showToast(`已新增 ${code} ${st.name} ${type}明細！`, 'success');
      if (typeof ctx.syncAfterLedgerChange === 'function') {
        void ctx.syncAfterLedgerChange({ reason: 'add_tx', forceSnapshot: true, warnOnFail: true });
      }
    });

    // Multi-loan ledger form events
    document.getElementById('loanDate').value = todayLocalISO();
    const syncRefiNetCash = () => {
      const principal = parseFloat(document.getElementById('loanPrincipal').value) || 0;
      const settleId = document.getElementById('loanSettledId').value;
      const netEl = document.getElementById('loanNetCashIn');
      if (!netEl) return;
      if (settleId) {
        const loanState = calcLoanStateAtDate(ctx.getAppData(), todayLocalISO());
        const target = loanState.loans.find((l) => l.id === settleId);
        const payoff = target ? target.currentBalance : 0;
        netEl.value = Math.max(0, Math.round(principal - payoff));
      } else if (!netEl.value || Number(netEl.dataset.autoMirrored) === 1) {
        netEl.value = principal > 0 ? Math.round(principal) : '';
        netEl.dataset.autoMirrored = '1';
      }
    };
    document.getElementById('loanPrincipal').addEventListener('input', syncRefiNetCash);
    document.getElementById('loanSettledId').addEventListener('change', syncRefiNetCash);
    document.getElementById('loanNetCashIn').addEventListener('input', (e) => {
      e.target.dataset.autoMirrored = '0';
    });
    document.getElementById('btnCancelEditLoan')?.addEventListener('click', () => {
      resetLoanForm();
      renderLoanLedgerSection();
    });

    document.getElementById('formAddLoan')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      if (!Array.isArray(appData.loanConfig.loans)) appData.loanConfig.loans = [];
      const date = document.getElementById('loanDate').value || '';
      const name = document.getElementById('loanName').value.trim() || `借款 #${appData.loanConfig.loans.length + 1}`;
      const principal = parseFloat(document.getElementById('loanPrincipal').value) || 0;
      const netRaw = document.getElementById('loanNetCashIn').value.trim();
      const netCashIn = netRaw === '' ? principal : (parseFloat(netRaw) || 0);
      const settledLoanId = document.getElementById('loanSettledId').value || null;
      const note = document.getElementById('loanNote').value.trim();
      if (principal <= 0) return;

      if (editingLoanId) {
        const idx = appData.loanConfig.loans.findIndex((l) => l.id === editingLoanId);
        if (idx !== -1) {
          appData.loanConfig.loans[idx] = { id: editingLoanId, date, name, principal, netCashIn, settledLoanId, note };
        }
        showToast(`已更新借款「${name}」`, 'success');
      } else {
        appData.loanConfig.loans.push({
          id: `loan-${Date.now()}`,
          date,
          name,
          principal,
          netCashIn,
          settledLoanId,
          note,
        });
        showToast(`已新增借款「${name}」（實拿 $${fmtInt(netCashIn)}）`, 'success');
      }
      appData.loanConfig.bankDisbursement = appData.loanConfig.loans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
      resetLoanForm();
      ctx.saveState('更新借款帳本');
      ctx.recomputeAndRenderAll();
    });

    // Monthly payments
    document.getElementById('mpDate').value = todayLocalISO();
    document.getElementById('formAddPayment').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const date = document.getElementById('mpDate').value;
      const loanId = document.getElementById('mpLoanId')?.value || '';
      const amount = parseFloat(document.getElementById('mpAmount').value);
      const balRaw = document.getElementById('mpBalance').value.trim();
      const balance = balRaw === '' ? null : parseFloat(balRaw);
      if (!date || !Number.isFinite(amount)) return;
      appData.monthlyPayments.push({ id: `mp-${Date.now()}`, date, loanId, amount, balance });
      ctx.saveState('新增每月繳款');
      document.getElementById('mpAmount').value = '';
      document.getElementById('mpBalance').value = '';
      ctx.recomputeAndRenderAll();
      showToast('已新增每月繳款紀錄', 'success');
    });

    // Capital flows (自有資金入金/出金)
    document.getElementById('cfDate').value = todayLocalISO();
    document.getElementById('formAddCapitalFlow').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const date = document.getElementById('cfDate').value;
      const type = document.getElementById('cfType').value;
      const amount = parseFloat(document.getElementById('cfAmount').value);
      const note = document.getElementById('cfNote').value.trim();
      if (!date || !Number.isFinite(amount) || amount <= 0) return;
      if (!Array.isArray(appData.capitalFlows)) appData.capitalFlows = [];
      appData.capitalFlows.push({ id: `cf-${Date.now()}`, date, type, amount, note });
      ctx.saveState('新增資金進出紀錄');
      document.getElementById('cfAmount').value = '';
      document.getElementById('cfNote').value = '';
      ctx.recomputeAndRenderAll();
      showToast(`已新增${type}紀錄 $${fmtInt(amount)}，全部指標已重算！`, 'success');
    });
  }

  return {
    populateStockDatalistAndCategoryFilter,
    renderStockTable,
    getLatestTargetFootStats: () => latestTargetFootStats,
    renderDayTradeTab,
    renderLedgerTab,
    recalcTxFormFields,
    toggleTxFormVisibility,
    bindTableAndFormEvents,
  };
}
