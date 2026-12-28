import { aggregateCandles } from '../data/index.js';
import { calcAll, calcQuickDiagnosis } from '../indicators/index.js';
import { escapeHtml } from '../shared/format.js';
import { getUiPrefs, getRiseFallColors } from '../shared/ui_prefs.js';
import {
  fmtNum,
  fmtInt,
  pnlClass,
  getActiveTechCache,
  getActiveMarketCache,
} from './cache.js';

export const MKT_META = {
  taiex: { code: 'TAIEX', name: '加權指數', unit: '點', volUnit: '億', decimals: 2, badge: 'TWSE 大盤' },
  tpex: { code: 'TPEx', name: '櫃買指數', unit: '點', volUnit: '億', decimals: 2, badge: 'OTC 中小型' },
  tx: { code: 'TX', name: '台指期近月', unit: '點', volUnit: '口', decimals: 0, badge: 'TAIFEX 期貨' },
};

export function filterCandlesByRange(candles, rangeKey) {
  if (!candles.length) return [];
  const key = String(rangeKey || '').trim().toUpperCase();
  if (key === 'ALL' || key === '全部') return [...candles];
  const lastTime = candles[candles.length - 1].time;
  const d = new Date(lastTime + 'T00:00:00Z');
  const monthsMap = { '1M': 1, '3M': 3, '6M': 6, '1Y': 12, '3Y': 36, '5Y': 60, '10Y': 120 };
  const m = monthsMap[key] || 6;
  d.setUTCMonth(d.getUTCMonth() - m);
  const cutoff = d.toISOString().slice(0, 10);
  const sliced = candles.filter((c) => c.time >= cutoff);
  if (key === '1M') {
    return sliced.length >= 15 ? sliced : candles.slice(-Math.min(candles.length, 22));
  }
  return sliced.length >= 15 ? sliced : candles.slice(-Math.min(candles.length, 60));
}

export function mapSeriesAligned(candles, arr) {
  if (!Array.isArray(candles)) return [];
  return candles.map((c, i) => {
    const raw = arr ? arr[i] : null;
    if (raw !== null && raw !== undefined && raw !== '') {
      const val = Number(raw);
      if (Number.isFinite(val)) return { time: c.time, value: val };
    }
    return { time: c.time };
  });
}

export function mapHistogramAligned(candles, arr, colorFn) {
  if (!Array.isArray(candles)) return [];
  return candles.map((c, i) => {
    const raw = arr ? arr[i] : null;
    if (raw !== null && raw !== undefined && raw !== '') {
      const val = Number(raw);
      if (Number.isFinite(val)) {
        return {
          time: c.time,
          value: val,
          color: typeof colorFn === 'function' ? colorFn(val, c, i) : undefined,
        };
      }
    }
    return { time: c.time };
  });
}

export function classifyKdZone(kVal) {
  if (kVal === null || kVal === undefined || kVal === '') return null;
  const n = Number(kVal);
  if (!Number.isFinite(n)) return null;
  if (n >= 80) return 'overbought';
  if (n <= 20) return 'oversold';
  return 'neutral';
}

export function mapKdSeriesAligned(
  candles,
  kArr,
  colors = { overbought: '#f43f5e', oversold: '#10b981', neutral: '#38bdf8' }
) {
  if (!Array.isArray(candles)) return [];
  return candles.map((c, i) => {
    const raw = kArr ? kArr[i] : null;
    const zone = classifyKdZone(raw);
    if (!zone) return { time: c.time };
    return {
      time: c.time,
      value: Number(raw),
      color: colors[zone] || '#38bdf8',
    };
  });
}

function createKdSubchartBandPrimitive({ overboughtFill, oversoldFill }) {
  let seriesRef = null;
  const view = {
    zOrder() {
      return 'bottom';
    },
    renderer() {
      return {
        draw(target) {
          if (!seriesRef || typeof seriesRef.priceToCoordinate !== 'function') return;
          target.useBitmapCoordinateSpace(({ context, bitmapSize, verticalPixelRatio }) => {
            const y100 = seriesRef.priceToCoordinate(100);
            const y80 = seriesRef.priceToCoordinate(80);
            const y20 = seriesRef.priceToCoordinate(20);
            const y0 = seriesRef.priceToCoordinate(0);
            const w = bitmapSize.width;
            const h = bitmapSize.height;
            if (y80 !== null && y80 !== undefined && Number.isFinite(y80)) {
              const top = y100 !== null && y100 !== undefined && Number.isFinite(y100) ? Math.max(0, y100 * verticalPixelRatio) : 0;
              const bot = Math.min(h, Math.max(0, y80 * verticalPixelRatio));
              if (bot > top) {
                context.fillStyle = overboughtFill;
                context.fillRect(0, top, w, bot - top);
              }
            }
            if (y20 !== null && y20 !== undefined && Number.isFinite(y20)) {
              const top = Math.max(0, y20 * verticalPixelRatio);
              const bot = y0 !== null && y0 !== undefined && Number.isFinite(y0) ? Math.min(h, y0 * verticalPixelRatio) : h;
              if (bot > top) {
                context.fillStyle = oversoldFill;
                context.fillRect(0, top, w, bot - top);
              }
            }
          });
        },
      };
    },
  };
  return {
    attached({ series }) {
      seriesRef = series;
    },
    detached() {
      seriesRef = null;
    },
    paneViews() {
      return [view];
    },
  };
}

function createMainKdHighlightPrimitive({ candles, kValues, overboughtFill, oversoldFill, overboughtEdge, oversoldEdge }) {
  let chartRef = null;
  const view = {
    zOrder() {
      return 'bottom';
    },
    renderer() {
      return {
        draw(target) {
          if (!chartRef || !Array.isArray(candles) || !Array.isArray(kValues) || !candles.length) return;
          const ts = chartRef.timeScale();
          if (!ts || typeof ts.getVisibleLogicalRange !== 'function' || typeof ts.logicalToCoordinate !== 'function') return;
          const vr = ts.getVisibleLogicalRange();
          if (!vr) return;
          const fromIdx = Math.max(0, Math.floor(vr.from) - 1);
          const toIdx = Math.min(candles.length - 1, Math.ceil(vr.to) + 1);
          if (fromIdx > toIdx) return;

          target.useBitmapCoordinateSpace(({ context, bitmapSize, horizontalPixelRatio, verticalPixelRatio }) => {
            const h = bitmapSize.height;
            const w = bitmapSize.width;
            const edgeH = Math.max(2, Math.round(3 * verticalPixelRatio));
            let stepPx = 0;
            for (let i = fromIdx; i < toIdx; i++) {
              const x0 = ts.logicalToCoordinate(i);
              const x1 = ts.logicalToCoordinate(i + 1);
              if (x0 !== null && x1 !== null && Number.isFinite(x0) && Number.isFinite(x1) && x1 > x0) {
                stepPx = x1 - x0;
                break;
              }
            }
            if (!(stepPx > 0)) {
              const span = Math.max(1, vr.to - vr.from);
              stepPx = (w / horizontalPixelRatio) / span;
            }
            const halfStep = stepPx / 2;

            let i = fromIdx;
            while (i <= toIdx) {
              const zone = classifyKdZone(kValues[i]);
              if (zone !== 'overbought' && zone !== 'oversold') {
                i++;
                continue;
              }
              const startIdx = i;
              while (i + 1 <= toIdx && classifyKdZone(kValues[i + 1]) === zone) {
                i++;
              }
              const endIdx = i;
              const xStart = ts.logicalToCoordinate(startIdx);
              const xEnd = ts.logicalToCoordinate(endIdx);
              if (xStart !== null && xEnd !== null && Number.isFinite(xStart) && Number.isFinite(xEnd)) {
                const left = Math.max(0, Math.floor((xStart - halfStep) * horizontalPixelRatio));
                const right = Math.min(w, Math.ceil((xEnd + halfStep) * horizontalPixelRatio));
                if (right > left) {
                  context.fillStyle = zone === 'overbought' ? overboughtFill : oversoldFill;
                  context.fillRect(left, 0, right - left, h);
                  context.fillStyle = zone === 'overbought' ? overboughtEdge : oversoldEdge;
                  if (zone === 'overbought') {
                    context.fillRect(left, 0, right - left, edgeH);
                  } else {
                    context.fillRect(left, Math.max(0, h - edgeH), right - left, edgeH);
                  }
                }
              }
              i++;
            }
          });
        },
      };
    },
  };
  return {
    attached({ chart }) {
      chartRef = chart;
    },
    detached() {
      chartRef = null;
    },
    paneViews() {
      return [view];
    },
  };
}

function attachKdReferenceLines(series) {
  if (!series || typeof series.createPriceLine !== 'function') return;
  const lineStyleDashed = globalThis.LightweightCharts?.LineStyle?.Dashed ?? 2;
  const lineStyleDotted = globalThis.LightweightCharts?.LineStyle?.Dotted ?? 1;
  try {
    series.createPriceLine({
      price: 80,
      color: 'rgba(244, 63, 94, 0.72)',
      lineWidth: 1,
      lineStyle: lineStyleDashed,
      axisLabelVisible: true,
      title: '超買 80',
    });
    series.createPriceLine({
      price: 20,
      color: 'rgba(16, 185, 129, 0.72)',
      lineWidth: 1,
      lineStyle: lineStyleDashed,
      axisLabelVisible: true,
      title: '超賣 20',
    });
    series.createPriceLine({
      price: 50,
      color: 'rgba(148, 163, 184, 0.28)',
      lineWidth: 1,
      lineStyle: lineStyleDotted,
      axisLabelVisible: false,
      title: '',
    });
  } catch (_) {}
}

function syncInitialVisibleRange(mainC, subC, visibleCandles) {
  if (!visibleCandles || !visibleCandles.length || !mainC || !subC) return;
  const from = visibleCandles[0].time;
  const to = visibleCandles[visibleCandles.length - 1].time;
  try {
    mainC.timeScale().setVisibleRange({ from, to });
    const logical =
      typeof mainC.timeScale().getVisibleLogicalRange === 'function'
        ? mainC.timeScale().getVisibleLogicalRange()
        : null;
    if (logical && typeof subC.timeScale().setVisibleLogicalRange === 'function') {
      subC.timeScale().setVisibleLogicalRange(logical);
    } else {
      subC.timeScale().setVisibleRange({ from, to });
    }
  } catch (_) {}
}

export function createAnalysisCharts({ state, marketState, getMarketRawCandles, getPluginChartMarkers }) {
  function getChartThemePalette() {
    const prefs = getUiPrefs();
    const isDark = prefs.theme === 'dark';
    const rf = getRiseFallColors(prefs);
    return {
      bg: isDark ? '#0b1120' : '#ffffff',
      text: isDark ? '#94a3b8' : '#475569',
      grid: isDark ? 'rgba(51,65,85,0.28)' : 'rgba(148,163,184,0.24)',
      gridSoft: isDark ? 'rgba(51,65,85,0.24)' : 'rgba(148,163,184,0.2)',
      border: isDark ? '#1e293b' : '#cbd5e1',
      rise: rf.rise,
      fall: rf.fall,
      riseAlpha: rf.riseAlpha,
      fallAlpha: rf.fallAlpha,
      kdOverboughtLine: '#f43f5e',
      kdOversoldLine: '#10b981',
      kdNeutralLine: '#38bdf8',
      kdOverboughtFill: isDark ? 'rgba(244,63,94,0.14)' : 'rgba(225,29,72,0.10)',
      kdOversoldFill: isDark ? 'rgba(16,185,129,0.14)' : 'rgba(5,150,105,0.10)',
      kdOverboughtEdge: 'rgba(244,63,94,0.75)',
      kdOversoldEdge: 'rgba(16,185,129,0.75)',
    };
  }

  let mainChart = null;
  let subChart = null;
  let candleSeries = null;
  let subPrimarySeries = null;
  let aiPriceLines = [];
  let syncingRange = false;
  let syncingCrosshair = false;

  let mktMainChart = null;
  let mktSubChart = null;
  let mktCandleSeries = null;
  let mktSubPrimarySeries = null;
  let mktAiPriceLines = [];
  let mktSyncingRange = false;
  let mktSyncingCrosshair = false;
  let mktGridCharts = [];

  function updateCrosshairReadout(barIdx) {
    const barEl = document.getElementById('chartCrosshairBar');
    const candles = state.activeCandles;
    const ind = state.ind;
    if (!barEl || !candles.length || !ind) return;
    const i = barIdx >= 0 && barIdx < candles.length ? barIdx : candles.length - 1;
    const c = candles[i];
    const parts = [
      `<span class="text-slate-200">${c.time}</span>`,
      `O:<span class="text-slate-200">${c.open}</span> H:<span class="text-slate-200">${c.high}</span> L:<span class="text-slate-200">${c.low}</span> C:<span class="${c.close >= c.open ? 'rise-text' : 'fall-text'}">${c.close}</span>`,
      `量:${fmtInt(c.volume / 1000)}張`,
    ];
    if (ind.ma5[i] !== null) parts.push(`<span style="color:#f59e0b">MA5:${ind.ma5[i].toFixed(2)}</span>`);
    if (ind.ma10[i] !== null) parts.push(`<span style="color:#38bdf8">MA10:${ind.ma10[i].toFixed(2)}</span>`);
    if (ind.ma20[i] !== null) parts.push(`<span style="color:#a855f7">MA20:${ind.ma20[i].toFixed(2)}</span>`);
    if (ind.ma60[i] !== null) parts.push(`<span style="color:#22c55e">MA60:${ind.ma60[i].toFixed(2)}</span>`);
    if (ind.ma240 && ind.ma240[i] !== null) parts.push(`<span style="color:#eab308">MA240:${ind.ma240[i].toFixed(2)}</span>`);
    if (ind.kd.k[i] !== null) {
      const kZone = classifyKdZone(ind.kd.k[i]);
      const kCls = kZone === 'overbought' ? ' class="rise-text font-semibold"' : kZone === 'oversold' ? ' class="fall-text font-semibold"' : '';
      parts.push(`<span${kCls}>K:${ind.kd.k[i]}</span> D:${ind.kd.d[i]}`);
    }
    if (ind.macd.dif[i] !== null) parts.push(`DIF:${ind.macd.dif[i].toFixed(2)}`);
    barEl.innerHTML = parts.join(' ｜ ');
    if (state.subMode === 'inst') updateInstCrosshairReadout(i);
  }

  function updateInstCrosshairReadout(barIdx) {
    const el = document.getElementById('instCrosshairBar');
    if (!el || !state.bundle) return;
    const rows = state.bundle.institutional || [];
    if (rows.length === 0) {
      el.innerHTML = `<span class="text-slate-500">暫無三大法人買賣張數明細（請檢視網路連線或 FinMind 額度）</span>`;
      return;
    }
    const candles = state.activeCandles || [];
    const targetDate = barIdx >= 0 && barIdx < candles.length ? candles[barIdx].time : null;
    const row = (targetDate && rows.find((r) => r.date === targetDate)) || rows[rows.length - 1];
    const fmtSigned = (v) => `<span class="${pnlClass(v)} font-semibold">${v > 0 ? '+' : ''}${fmtInt(v)}</span>`;
    el.innerHTML = `
      <span class="text-slate-200 font-semibold">📅 ${escapeHtml(row.date)}</span>
      <span><span class="text-sky-400">外資</span> 買 <span class="rise-text">${fmtInt(row.foreignBuy)}</span> / 賣 <span class="fall-text">${fmtInt(row.foreignSell)}</span> / 淨 ${fmtSigned(row.foreign)}</span>
      <span><span class="text-purple-400">投信</span> 買 <span class="rise-text">${fmtInt(row.trustBuy)}</span> / 賣 <span class="fall-text">${fmtInt(row.trustSell)}</span> / 淨 ${fmtSigned(row.trust)}</span>
      <span><span class="text-amber-400">自營商</span> 買 <span class="rise-text">${fmtInt(row.dealerBuy)}</span> / 賣 <span class="fall-text">${fmtInt(row.dealerSell)}</span> / 淨 ${fmtSigned(row.dealer)}</span>
      <span><span class="text-slate-300">合計</span> 買 <span class="rise-text">${fmtInt(row.totalBuy)}</span> / 賣 <span class="fall-text">${fmtInt(row.totalSell)}</span> / 淨 ${fmtSigned(row.total)} 張</span>
    `;
  }

  function renderInstRecentTable() {
    const tbody = document.getElementById('instRecentTableBody');
    if (!tbody || !state.bundle) return;
    const rows = (state.bundle.institutional || []).slice(-5).reverse();
    if (rows.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="py-2 text-center text-slate-500">無近期三大法人資料</td></tr>`;
      return;
    }
    const cell = (buy, sell, net) =>
      `<span class="rise-text">${fmtInt(buy)}</span> / <span class="fall-text">${fmtInt(sell)}</span> / <span class="${pnlClass(net)} font-semibold">${net > 0 ? '+' : ''}${fmtInt(net)}</span>`;
    tbody.innerHTML = rows
      .map(
        (r) => `
      <tr>
        <td class="py-1 pr-3 text-slate-300">${escapeHtml(r.date)}</td>
        <td class="py-1 px-2 text-right">${cell(r.foreignBuy, r.foreignSell, r.foreign)}</td>
        <td class="py-1 px-2 text-right">${cell(r.trustBuy, r.trustSell, r.trust)}</td>
        <td class="py-1 px-2 text-right">${cell(r.dealerBuy, r.dealerSell, r.dealer)}</td>
        <td class="py-1 pl-2 text-right">${cell(r.totalBuy, r.totalSell, r.total)}</td>
      </tr>`
      )
      .join('');
  }

  function applyAiPriceLinesToChart() {
    if (!candleSeries || !globalThis.LightweightCharts) return;
    for (const pl of aiPriceLines) {
      try {
        candleSeries.removePriceLine(pl);
      } catch (_) {}
    }
    aiPriceLines = [];
    if (!state.showAiLines) return;

    const savedTech = getActiveTechCache(state.code);
    const cached = savedTech?.decision?.plan;
    if (!cached) return;

    const specs = [
      { price: Number(cached.pullbackLow), color: '#38bdf8', title: '低接下緣' },
      { price: Number(cached.pullbackHigh), color: '#0ea5e9', title: '低接上緣' },
      { price: Number(cached.breakoutPrice), color: '#f97316', title: '突破加碼' },
      { price: Number(cached.takeProfit1), color: '#fb7185', title: '停利1' },
      { price: Number(cached.takeProfit2), color: '#f43f5e', title: '停利2' },
      { price: Number(cached.stopLossPrice), color: '#10b981', title: '紀律停損' },
    ];
    for (const sp of specs) {
      if (Number.isFinite(sp.price) && sp.price > 0) {
        try {
          const line = candleSeries.createPriceLine({
            price: sp.price,
            color: sp.color,
            lineWidth: 1,
            lineStyle: globalThis.LightweightCharts.LineStyle ? globalThis.LightweightCharts.LineStyle.Dashed : 2,
            axisLabelVisible: true,
            title: `${sp.title} ${sp.price}`,
          });
          aiPriceLines.push(line);
        } catch (_) {}
      }
    }
  }

  function renderCharts() {
    const mainWrap = document.getElementById('mainChartWrap');
    const subWrap = document.getElementById('subChartWrap');
    if (mainChart) {
      try { mainChart.remove(); } catch (_) {}
      mainChart = null;
    }
    if (subChart) {
      try { subChart.remove(); } catch (_) {}
      subChart = null;
    }
    candleSeries = null;
    subPrimarySeries = null;
    aiPriceLines = [];

    if (!state.bundle || state.activeCandles.length === 0) return;

    const allCandles = state.activeCandles;
    const ind = state.ind;
    updateCrosshairReadout(allCandles.length - 1);

    if (typeof globalThis.LightweightCharts === 'undefined') {
      mainWrap.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">無法載入 TradingView Lightweight Charts（離線或資源受限），下方技術指標數值與 AI 分析仍正常運作。</div>`;
      subWrap.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">副圖需載入 Lightweight Charts 顯示</div>`;
      return;
    }

    mainWrap.innerHTML = '';
    subWrap.innerHTML = '';

    const pal = getChartThemePalette();
    const commonOpts = {
      layout: { background: { color: pal.bg }, textColor: pal.text },
      grid: { vertLines: { color: pal.grid }, horzLines: { color: pal.grid } },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: pal.border, minimumWidth: 72 },
      timeScale: { borderColor: pal.border, timeVisible: false },
    };

    mainChart = globalThis.LightweightCharts.createChart(mainWrap, {
      ...commonOpts,
      width: mainWrap.clientWidth || 900,
      height: mainWrap.clientHeight || 400,
    });

    candleSeries = mainChart.addCandlestickSeries({
      upColor: pal.rise,
      downColor: pal.fall,
      borderUpColor: pal.rise,
      borderDownColor: pal.fall,
      wickUpColor: pal.rise,
      wickDownColor: pal.fall,
    });
    candleSeries.setData(allCandles);

    if (state.subMode === 'kd' && typeof candleSeries.attachPrimitive === 'function') {
      try {
        candleSeries.attachPrimitive(
          createMainKdHighlightPrimitive({
            candles: allCandles,
            kValues: ind.kd.k,
            overboughtFill: pal.kdOverboughtFill,
            oversoldFill: pal.kdOversoldFill,
            overboughtEdge: pal.kdOverboughtEdge,
            oversoldEdge: pal.kdOversoldEdge,
          })
        );
      } catch (_) {}
    }

    const visibleCandles = filterCandlesByRange(allCandles, state.range);
    const mapSeries = (arr) => mapSeriesAligned(allCandles, arr);

    if (state.showMa) {
      const maConfigs = [
        { arr: ind.ma5, color: '#f59e0b', title: 'MA5' },
        { arr: ind.ma10, color: '#38bdf8', title: 'MA10' },
        { arr: ind.ma20, color: '#a855f7', title: 'MA20' },
        { arr: ind.ma60, color: '#22c55e', title: 'MA60' },
        { arr: ind.ma120, color: '#94a3b8', title: 'MA120' },
        { arr: ind.ma240 || [], color: '#eab308', title: 'MA240' },
      ];
      for (const mc of maConfigs) {
        const s = mainChart.addLineSeries({ color: mc.color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
        s.setData(mapSeries(mc.arr));
      }
    }

    if (state.showBoll) {
      for (const lineCfg of [
        { arr: ind.boll.upper, color: 'rgba(56,189,248,0.65)' },
        { arr: ind.boll.middle, color: 'rgba(56,189,248,0.4)' },
        { arr: ind.boll.lower, color: 'rgba(56,189,248,0.65)' },
      ]) {
        const s = mainChart.addLineSeries({ color: lineCfg.color, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
        s.setData(mapSeries(lineCfg.arr));
      }
    }

    if (state.showSignals) {
      const pluginMarkers = typeof getPluginChartMarkers === 'function' ? getPluginChartMarkers() : [];
      const rawMarkers = [];
      for (const r of state.strategyResults || []) {
        for (const mk of r.markers || []) rawMarkers.push(mk);
      }
      for (const mk of pluginMarkers || []) rawMarkers.push(mk);
      if (rawMarkers.length > 0) {
        const grouped = new Map();
        for (const mk of rawMarkers) {
          if (!mk || !mk.time) continue;
          const slotKey = `${mk.time}|${mk.position}`;
          if (!grouped.has(slotKey)) {
            grouped.set(slotKey, { primary: { ...mk }, texts: new Set([mk.text]) });
          } else {
            const g = grouped.get(slotKey);
            g.texts.add(mk.text);
            if (mk.shape === 'arrowUp' || mk.shape === 'arrowDown') {
              g.primary = { ...mk };
            }
          }
        }
        const markers = Array.from(grouped.values()).map((g) => {
          const extraCount = g.texts.size - 1;
          return extraCount > 0 ? { ...g.primary, text: `${g.primary.text} (+${extraCount})` } : g.primary;
        });
        markers.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
        if (markers.length && typeof candleSeries.setMarkers === 'function') {
          candleSeries.setMarkers(markers);
        }
      }
    }

    applyAiPriceLinesToChart();

    subChart = globalThis.LightweightCharts.createChart(subWrap, {
      ...commonOpts,
      width: subWrap.clientWidth || 900,
      height: subWrap.clientHeight || 170,
    });

    const subHintEl = document.getElementById('subChartHint');
    const kdColors = {
      overbought: pal.kdOverboughtLine,
      oversold: pal.kdOversoldLine,
      neutral: pal.kdNeutralLine,
    };

    if (state.subMode === 'vol') {
      if (subHintEl) subHintEl.textContent = '副圖與主圖時間軸及十字游標同步連動';
      subPrimarySeries = subChart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceLineVisible: false });
      subPrimarySeries.setData(
        allCandles.map((c) => ({
          time: c.time,
          value: Math.round(c.volume / 1000),
          color: c.close >= c.open ? pal.riseAlpha : pal.fallAlpha,
        }))
      );
      const vm5 = subChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      vm5.setData(mapSeriesAligned(allCandles, ind.volMa5.map((v) => (v !== null ? Math.round(v / 1000) : null))));
      const vm20 = subChart.addLineSeries({ color: '#38bdf8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false });
      vm20.setData(mapSeriesAligned(allCandles, ind.volMa20.map((v) => (v !== null ? Math.round(v / 1000) : null))));
    } else if (state.subMode === 'macd') {
      if (subHintEl) subHintEl.textContent = 'MACD (12, 26, 9) 與主圖時間軸精準對齊連動';
      subPrimarySeries = subChart.addHistogramSeries({ priceLineVisible: false });
      subPrimarySeries.setData(
        mapHistogramAligned(allCandles, ind.macd.hist, (v) => (v >= 0 ? pal.riseAlpha : pal.fallAlpha))
      );
      const sDif = subChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false });
      sDif.setData(mapSeries(ind.macd.dif));
      const sDea = subChart.addLineSeries({ color: '#f59e0b', lineWidth: 1.5, priceLineVisible: false });
      sDea.setData(mapSeries(ind.macd.dea));
    } else if (state.subMode === 'kd') {
      if (subHintEl) subHintEl.textContent = 'KD (9, 3, 3)｜紅區 K≥80 超買、綠區 K≤20 超賣（主圖 K 線同步標記背景區間）';
      subPrimarySeries = subChart.addLineSeries({
        color: pal.kdNeutralLine,
        lineWidth: 1.75,
        priceLineVisible: false,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      subPrimarySeries.setData(mapKdSeriesAligned(allCandles, ind.kd.k, kdColors));
      if (typeof subPrimarySeries.attachPrimitive === 'function') {
        try {
          subPrimarySeries.attachPrimitive(
            createKdSubchartBandPrimitive({
              overboughtFill: pal.kdOverboughtFill,
              oversoldFill: pal.kdOversoldFill,
            })
          );
        } catch (_) {}
      }
      attachKdReferenceLines(subPrimarySeries);
      const sD = subChart.addLineSeries({ color: '#f59e0b', lineWidth: 1.35, priceLineVisible: false });
      sD.setData(mapSeries(ind.kd.d));
    } else if (state.subMode === 'rsi') {
      if (subHintEl) subHintEl.textContent = 'RSI (6, 14) 與主圖時間軸精準對齊連動';
      subPrimarySeries = subChart.addLineSeries({ color: '#a855f7', lineWidth: 1.5, priceLineVisible: false });
      subPrimarySeries.setData(mapSeries(ind.rsi6));
      const sR14 = subChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false });
      sR14.setData(mapSeries(ind.rsi14));
    } else if (state.subMode === 'inst') {
      if (subHintEl) subHintEl.textContent = '三大法人買賣明細（單位：張）與主圖同步連動';
      const instMap = new Map((state.bundle.institutional || []).map((r) => [r.date, r]));
      if (state.instSubMode === 'all_net') {
        subPrimarySeries = subChart.addHistogramSeries({ priceLineVisible: false });
        subPrimarySeries.setData(
          allCandles.map((c) => {
            const val = instMap.get(c.time)?.total || 0;
            return {
              time: c.time,
              value: val,
              color: val >= 0 ? pal.riseAlpha : pal.fallAlpha,
            };
          })
        );
        const sForeign = subChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
        sForeign.setData(allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.foreign || 0 })));
        const sTrust = subChart.addLineSeries({ color: '#a855f7', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
        sTrust.setData(allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.trust || 0 })));
        const sDealer = subChart.addLineSeries({ color: '#f97316', lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false });
        sDealer.setData(allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.dealer || 0 })));
      } else {
        const keyMap = {
          foreign: { buy: 'foreignBuy', sell: 'foreignSell', net: 'foreign' },
          trust: { buy: 'trustBuy', sell: 'trustSell', net: 'trust' },
          dealer: { buy: 'dealerBuy', sell: 'dealerSell', net: 'dealer' },
        };
        const keys = keyMap[state.instSubMode] || keyMap.foreign;
        subPrimarySeries = subChart.addHistogramSeries({ priceLineVisible: false });
        subPrimarySeries.setData(
          allCandles.map((c) => ({
            time: c.time,
            value: instMap.get(c.time)?.[keys.buy] || 0,
            color: pal.riseAlpha,
          }))
        );
        const sSell = subChart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
        sSell.setData(
          allCandles.map((c) => ({
            time: c.time,
            value: -(instMap.get(c.time)?.[keys.sell] || 0),
            color: pal.fallAlpha,
          }))
        );
        const sNet = subChart.addLineSeries({ color: '#facc15', lineWidth: 1.8, priceLineVisible: false });
        sNet.setData(allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.[keys.net] || 0 })));
      }
      updateInstCrosshairReadout(allCandles.length - 1);
      renderInstRecentTable();
    }

    syncInitialVisibleRange(mainChart, subChart, visibleCandles);

    const timeIndexMap = new Map(allCandles.map((c, idx) => [c.time, idx]));
    try {
      mainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range && subChart && !syncingRange) {
          syncingRange = true;
          try { subChart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          syncingRange = false;
        }
      });
      subChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range && mainChart && !syncingRange) {
          syncingRange = true;
          try { mainChart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          syncingRange = false;
        }
      });
      mainChart.subscribeCrosshairMove((param) => {
        if (syncingCrosshair) return;
        syncingCrosshair = true;
        try {
          if (param && param.time && timeIndexMap.has(param.time)) {
            updateCrosshairReadout(timeIndexMap.get(param.time));
            if (subChart && subPrimarySeries && typeof subChart.setCrosshairPosition === 'function') {
              try { subChart.setCrosshairPosition(NaN, param.time, subPrimarySeries); } catch (_) {}
            }
          } else {
            updateCrosshairReadout(allCandles.length - 1);
            if (subChart && typeof subChart.clearCrosshairPosition === 'function') {
              try { subChart.clearCrosshairPosition(); } catch (_) {}
            }
          }
        } finally {
          syncingCrosshair = false;
        }
      });
      subChart.subscribeCrosshairMove((param) => {
        if (syncingCrosshair) return;
        syncingCrosshair = true;
        try {
          if (param && param.time && timeIndexMap.has(param.time)) {
            updateCrosshairReadout(timeIndexMap.get(param.time));
            if (mainChart && candleSeries && typeof mainChart.setCrosshairPosition === 'function') {
              try { mainChart.setCrosshairPosition(NaN, param.time, candleSeries); } catch (_) {}
            }
          } else {
            updateCrosshairReadout(allCandles.length - 1);
            if (mainChart && typeof mainChart.clearCrosshairPosition === 'function') {
              try { mainChart.clearCrosshairPosition(); } catch (_) {}
            }
          }
        } finally {
          syncingCrosshair = false;
        }
      });
    } catch (_) {}
  }

  function destroyMarketCharts() {
    if (mktMainChart) {
      try { mktMainChart.remove(); } catch (_) {}
      mktMainChart = null;
    }
    if (mktSubChart) {
      try { mktSubChart.remove(); } catch (_) {}
      mktSubChart = null;
    }
    mktCandleSeries = null;
    mktSubPrimarySeries = null;
    mktAiPriceLines = [];
    for (const item of mktGridCharts) {
      if (item.main) { try { item.main.remove(); } catch (_) {} }
      if (item.vol) { try { item.vol.remove(); } catch (_) {} }
    }
    mktGridCharts = [];
  }

  function updateMarketCrosshairReadout(barIdx) {
    const barEl = document.getElementById('marketCrosshairBar');
    const candles = marketState.activeCandles || [];
    const ind = marketState.ind;
    if (!barEl || !candles.length || !ind) return;
    const i = barIdx >= 0 && barIdx < candles.length ? barIdx : candles.length - 1;
    const c = candles[i];
    const meta = MKT_META[marketState.selectedKey] || MKT_META.taiex;
    const d = meta.decimals;
    const volStr = marketState.selectedKey === 'tx' ? `${fmtInt(c.volume)}口` : `${fmtNum(c.volume, 1)}億`;
    const parts = [
      `<span class="text-slate-200">${c.time}</span>`,
      `O:<span class="text-slate-200">${fmtNum(c.open, d)}</span> H:<span class="text-slate-200">${fmtNum(c.high, d)}</span> L:<span class="text-slate-200">${fmtNum(c.low, d)}</span> C:<span class="${c.close >= c.open ? 'rise-text' : 'fall-text'}">${fmtNum(c.close, d)}</span>`,
      `量:${volStr}`,
    ];
    if (ind.ma5[i] !== null) parts.push(`<span style="color:#f59e0b">MA5:${ind.ma5[i].toFixed(d)}</span>`);
    if (ind.ma10[i] !== null) parts.push(`<span style="color:#38bdf8">MA10:${ind.ma10[i].toFixed(d)}</span>`);
    if (ind.ma20[i] !== null) parts.push(`<span style="color:#a855f7">MA20:${ind.ma20[i].toFixed(d)}</span>`);
    if (ind.ma60[i] !== null) parts.push(`<span style="color:#22c55e">MA60:${ind.ma60[i].toFixed(d)}</span>`);
    if (ind.kd.k[i] !== null) {
      const kZone = classifyKdZone(ind.kd.k[i]);
      const kCls = kZone === 'overbought' ? ' class="rise-text font-semibold"' : kZone === 'oversold' ? ' class="fall-text font-semibold"' : '';
      parts.push(`<span${kCls}>K:${ind.kd.k[i]}</span> D:${ind.kd.d[i]}`);
    }
    if (ind.macd.dif[i] !== null) parts.push(`DIF:${ind.macd.dif[i].toFixed(1)}`);
    barEl.innerHTML = parts.join(' ｜ ');
  }

  function applyMarketAiPriceLines() {
    if (!mktCandleSeries || !globalThis.LightweightCharts) return;
    for (const pl of mktAiPriceLines) {
      try { mktCandleSeries.removePriceLine(pl); } catch (_) {}
    }
    mktAiPriceLines = [];
    if (!marketState.showAiLines) return;

    const aiCache = getActiveMarketCache();
    const levels = aiCache?.decision?.levels?.[marketState.selectedKey];
    if (!levels) return;

    const specs = [
      { price: Number(levels.resistance2), color: '#f43f5e', title: '壓力2' },
      { price: Number(levels.resistance1), color: '#fb7185', title: '壓力1' },
      { price: Number(levels.support1), color: '#38bdf8', title: '支撐1' },
      { price: Number(levels.support2), color: '#10b981', title: '支撐2' },
    ];
    for (const sp of specs) {
      if (Number.isFinite(sp.price) && sp.price > 0) {
        try {
          const line = mktCandleSeries.createPriceLine({
            price: sp.price,
            color: sp.color,
            lineWidth: 1,
            lineStyle: globalThis.LightweightCharts.LineStyle ? globalThis.LightweightCharts.LineStyle.Dashed : 2,
            axisLabelVisible: true,
            title: `${sp.title} ${sp.price}`,
          });
          mktAiPriceLines.push(line);
        } catch (_) {}
      }
    }
  }

  function renderMarketSingleChart() {
    const mainWrap = document.getElementById('marketMainChartWrap');
    const subWrap = document.getElementById('marketSubChartWrap');
    const banner = document.getElementById('marketChartBanner');
    if (!mainWrap || !subWrap) return;

    const meta = MKT_META[marketState.selectedKey] || MKT_META.taiex;
    const raw = getMarketRawCandles(marketState.selectedKey);
    marketState.activeCandles = aggregateCandles(raw, marketState.tf);
    marketState.ind = calcAll(marketState.activeCandles);
    marketState.diag = calcQuickDiagnosis(marketState.activeCandles, marketState.ind, []);

    if (banner) {
      const first = marketState.activeCandles[0];
      const last = marketState.activeCandles[marketState.activeCandles.length - 1];
      const chg = marketState.diag?.change || 0;
      const chgPct = marketState.diag?.changePct || 0;
      const d = meta.decimals;
      const txTag = marketState.selectedKey === 'tx' ? ` (${marketState.txSession === 'after_market' ? '夜盤' : '日盤'})` : '';
      const spanTag = first && last ? `${first.time} ~ ${last.time}（${marketState.activeCandles.length} 根）` : last?.time || '--';
      banner.innerHTML = last
        ? `
          <div class="flex flex-wrap items-center gap-2.5">
            <span class="text-base sm:text-lg font-bold text-slate-100">${meta.code} ${meta.name}${txTag}</span>
            <span class="text-[11px] px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-mono">${meta.badge}</span>
            <span class="text-[11px] text-slate-400 font-mono">${spanTag}</span>
          </div>
          <div class="flex items-baseline gap-2 tabular-nums">
            <span class="text-lg sm:text-xl font-bold ${pnlClass(chg)}">${fmtNum(last.close, d)}</span>
            <span class="text-xs font-semibold ${pnlClass(chg)}">${chg >= 0 ? '+' : ''}${chg.toFixed(d)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span>
          </div>`
        : `<span class="text-sm text-slate-400">${meta.name}：尚無可用 K 線資料</span>`;
    }

    const allCandles = marketState.activeCandles;
    if (!allCandles.length) {
      mainWrap.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">尚無 ${meta.name} K 線資料</div>`;
      subWrap.innerHTML = '';
      return;
    }

    const ind = marketState.ind;
    updateMarketCrosshairReadout(allCandles.length - 1);

    if (typeof globalThis.LightweightCharts === 'undefined') {
      mainWrap.innerHTML = `<div class="h-full flex items-center justify-center text-xs text-slate-400">LightweightCharts 尚未載入</div>`;
      return;
    }

    mainWrap.innerHTML = '';
    subWrap.innerHTML = '';

    const pal = getChartThemePalette();
    const isMarginMode = marketState.subMode === 'mkt_margin';
    const commonOpts = {
      layout: { background: { color: pal.bg }, textColor: pal.text },
      grid: { vertLines: { color: pal.grid }, horzLines: { color: pal.grid } },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: pal.border, minimumWidth: 72 },
      timeScale: { borderColor: pal.border, timeVisible: false },
    };

    mktMainChart = globalThis.LightweightCharts.createChart(mainWrap, {
      ...commonOpts,
      ...(isMarginMode
        ? {
            leftPriceScale: {
              visible: true,
              borderVisible: false,
              ticksVisible: false,
              textColor: 'rgba(0,0,0,0)',
              minimumWidth: 62,
            },
          }
        : {}),
      width: mainWrap.clientWidth || 900,
      height: mainWrap.clientHeight || 400,
    });
    mktCandleSeries = mktMainChart.addCandlestickSeries({
      upColor: pal.rise,
      downColor: pal.fall,
      borderUpColor: pal.rise,
      borderDownColor: pal.fall,
      wickUpColor: pal.rise,
      wickDownColor: pal.fall,
    });
    mktCandleSeries.setData(allCandles);

    if (marketState.subMode === 'kd' && typeof mktCandleSeries.attachPrimitive === 'function') {
      try {
        mktCandleSeries.attachPrimitive(
          createMainKdHighlightPrimitive({
            candles: allCandles,
            kValues: ind.kd.k,
            overboughtFill: pal.kdOverboughtFill,
            oversoldFill: pal.kdOversoldFill,
            overboughtEdge: pal.kdOverboughtEdge,
            oversoldEdge: pal.kdOversoldEdge,
          })
        );
      } catch (_) {}
    }

    const visibleCandles = filterCandlesByRange(allCandles, marketState.range);
    const mapSeries = (arr) => mapSeriesAligned(allCandles, arr);

    if (marketState.showMa) {
      for (const mc of [
        { arr: ind.ma5, color: '#f59e0b' },
        { arr: ind.ma10, color: '#38bdf8' },
        { arr: ind.ma20, color: '#a855f7' },
        { arr: ind.ma60, color: '#22c55e' },
        { arr: ind.ma120, color: '#94a3b8' },
        { arr: ind.ma240 || [], color: '#eab308' },
      ]) {
        const s = mktMainChart.addLineSeries({ color: mc.color, lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false });
        s.setData(mapSeries(mc.arr));
      }
    }

    if (marketState.showBoll) {
      for (const lc of [
        { arr: ind.boll.upper, color: 'rgba(56,189,248,0.65)' },
        { arr: ind.boll.middle, color: 'rgba(56,189,248,0.4)' },
        { arr: ind.boll.lower, color: 'rgba(56,189,248,0.65)' },
      ]) {
        const s = mktMainChart.addLineSeries({ color: lc.color, lineWidth: 1, lineStyle: 2, priceLineVisible: false, lastValueVisible: false });
        s.setData(mapSeries(lc.arr));
      }
    }

    applyMarketAiPriceLines();

    mktSubChart = globalThis.LightweightCharts.createChart(subWrap, {
      ...commonOpts,
      width: subWrap.clientWidth || 900,
      height: subWrap.clientHeight || 170,
    });

    const subHint = document.getElementById('mktSubChartHint');
    const kdColors = {
      overbought: pal.kdOverboughtLine,
      oversold: pal.kdOversoldLine,
      neutral: pal.kdNeutralLine,
    };
    if (marketState.subMode === 'vol') {
      if (subHint) subHint.textContent = marketState.selectedKey === 'tx' ? '台指期成交口數 (含 5/20 日均量)' : '成交金額（億元，含 5/20 日均量）';
      mktSubPrimarySeries = mktSubChart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceLineVisible: false });
      mktSubPrimarySeries.setData(
        allCandles.map((c) => ({
          time: c.time,
          value: Math.round(c.volume * 100) / 100,
          color: c.close >= c.open ? pal.riseAlpha : pal.fallAlpha,
        }))
      );
      mktSubChart.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(mapSeries(ind.volMa5));
      mktSubChart.addLineSeries({ color: '#38bdf8', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(mapSeries(ind.volMa20));
    } else if (marketState.subMode === 'macd') {
      if (subHint) subHint.textContent = 'MACD (12, 26, 9) 與主圖時間軸精準對齊連動';
      mktSubPrimarySeries = mktSubChart.addHistogramSeries({ priceLineVisible: false });
      mktSubPrimarySeries.setData(
        mapHistogramAligned(allCandles, ind.macd.hist, (v) => (v >= 0 ? pal.riseAlpha : pal.fallAlpha))
      );
      mktSubChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false }).setData(mapSeries(ind.macd.dif));
      mktSubChart.addLineSeries({ color: '#f59e0b', lineWidth: 1.5, priceLineVisible: false }).setData(mapSeries(ind.macd.dea));
    } else if (marketState.subMode === 'kd') {
      if (subHint) subHint.textContent = 'KD (9, 3, 3)｜紅區 K≥80 超買、綠區 K≤20 超賣（主圖 K 線同步標記背景區間）';
      mktSubPrimarySeries = mktSubChart.addLineSeries({
        color: pal.kdNeutralLine,
        lineWidth: 1.75,
        priceLineVisible: false,
        autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }),
      });
      mktSubPrimarySeries.setData(mapKdSeriesAligned(allCandles, ind.kd.k, kdColors));
      if (typeof mktSubPrimarySeries.attachPrimitive === 'function') {
        try {
          mktSubPrimarySeries.attachPrimitive(
            createKdSubchartBandPrimitive({
              overboughtFill: pal.kdOverboughtFill,
              oversoldFill: pal.kdOversoldFill,
            })
          );
        } catch (_) {}
      }
      attachKdReferenceLines(mktSubPrimarySeries);
      mktSubChart.addLineSeries({ color: '#f59e0b', lineWidth: 1.35, priceLineVisible: false }).setData(mapSeries(ind.kd.d));
    } else if (marketState.subMode === 'rsi') {
      if (subHint) subHint.textContent = 'RSI (6, 14) 與主圖時間軸精準對齊連動';
      mktSubPrimarySeries = mktSubChart.addLineSeries({ color: '#a855f7', lineWidth: 1.5, priceLineVisible: false });
      mktSubPrimarySeries.setData(mapSeries(ind.rsi6));
      mktSubChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false }).setData(mapSeries(ind.rsi14));
    } else if (marketState.subMode === 'mkt_inst') {
      if (subHint) subHint.textContent = '大盤三大法人現貨合計買賣超（億元，紅柱正/綠柱負 ＋ 外資/投信/自營線）';
      const instMap = new Map((marketState.bundle?.marketInst || []).map((r) => [r.date, r]));
      mktSubPrimarySeries = mktSubChart.addHistogramSeries({ priceLineVisible: false });
      mktSubPrimarySeries.setData(
        allCandles.map((c) => {
          const v = instMap.get(c.time)?.total || 0;
          return { time: c.time, value: v, color: v >= 0 ? pal.riseAlpha : pal.fallAlpha };
        })
      );
      mktSubChart.addLineSeries({ color: '#38bdf8', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false }).setData(
        allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.foreign || 0 }))
      );
      mktSubChart.addLineSeries({ color: '#a855f7', lineWidth: 1.5, priceLineVisible: false, lastValueVisible: false }).setData(
        allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.trust || 0 }))
      );
      mktSubChart.addLineSeries({ color: '#f97316', lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false }).setData(
        allCandles.map((c) => ({ time: c.time, value: instMap.get(c.time)?.dealer || 0 }))
      );
    } else if (marketState.subMode === 'mkt_fut_oi') {
      if (subHint) subHint.textContent = '台指期外資未平倉淨口數（口）';
      const oiMap = new Map((marketState.bundle?.futuresOi || []).map((r) => [r.date, r]));
      mktSubPrimarySeries = mktSubChart.addHistogramSeries({ priceLineVisible: false });
      mktSubPrimarySeries.setData(
        allCandles.map((c) => {
          const v = oiMap.get(c.time)?.foreignOiNet ?? 0;
          return { time: c.time, value: v, color: v >= 0 ? pal.riseAlpha : pal.fallAlpha };
        })
      );
    } else if (marketState.subMode === 'mkt_margin') {
      if (subHint) subHint.textContent = '大盤融資餘額日增減（億元紅/綠柱）＋ 總融資水位（黃線）';
      const mMap = new Map((marketState.bundle?.margin || []).map((r) => [r.date, r]));
      mktSubPrimarySeries = mktSubChart.addHistogramSeries({ priceLineVisible: false });
      mktSubPrimarySeries.setData(
        allCandles.map((c) => {
          const diff = mMap.get(c.time)?.marginDiffYi ?? 0;
          return { time: c.time, value: diff, color: diff >= 0 ? pal.riseAlpha : pal.fallAlpha };
        })
      );
      const sBal = mktSubChart.addLineSeries({ color: '#facc15', lineWidth: 1.5, priceLineVisible: false, priceScaleId: 'left' });
      mktSubChart.applyOptions({ leftPriceScale: { visible: true, borderColor: pal.border, minimumWidth: 62 } });
      sBal.setData(mapSeriesAligned(allCandles, allCandles.map((c) => mMap.get(c.time)?.marginYi ?? null)));
    }

    syncInitialVisibleRange(mktMainChart, mktSubChart, visibleCandles);

    const timeIndexMap = new Map(allCandles.map((c, idx) => [c.time, idx]));
    try {
      mktMainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range && mktSubChart && !mktSyncingRange) {
          mktSyncingRange = true;
          try { mktSubChart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          mktSyncingRange = false;
        }
      });
      mktSubChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
        if (range && mktMainChart && !mktSyncingRange) {
          mktSyncingRange = true;
          try { mktMainChart.timeScale().setVisibleLogicalRange(range); } catch (_) {}
          mktSyncingRange = false;
        }
      });
      mktMainChart.subscribeCrosshairMove((param) => {
        if (mktSyncingCrosshair) return;
        mktSyncingCrosshair = true;
        try {
          if (param && param.time && timeIndexMap.has(param.time)) {
            updateMarketCrosshairReadout(timeIndexMap.get(param.time));
            if (mktSubChart && mktSubPrimarySeries && typeof mktSubChart.setCrosshairPosition === 'function') {
              try { mktSubChart.setCrosshairPosition(NaN, param.time, mktSubPrimarySeries); } catch (_) {}
            }
          } else {
            updateMarketCrosshairReadout(allCandles.length - 1);
            if (mktSubChart && typeof mktSubChart.clearCrosshairPosition === 'function') {
              try { mktSubChart.clearCrosshairPosition(); } catch (_) {}
            }
          }
        } finally {
          mktSyncingCrosshair = false;
        }
      });
      mktSubChart.subscribeCrosshairMove((param) => {
        if (mktSyncingCrosshair) return;
        mktSyncingCrosshair = true;
        try {
          if (param && param.time && timeIndexMap.has(param.time)) {
            updateMarketCrosshairReadout(timeIndexMap.get(param.time));
            if (mktMainChart && mktCandleSeries && typeof mktMainChart.setCrosshairPosition === 'function') {
              try { mktMainChart.setCrosshairPosition(NaN, param.time, mktCandleSeries); } catch (_) {}
            }
          } else {
            updateMarketCrosshairReadout(allCandles.length - 1);
            if (mktMainChart && typeof mktMainChart.clearCrosshairPosition === 'function') {
              try { mktMainChart.clearCrosshairPosition(); } catch (_) {}
            }
          }
        } finally {
          mktSyncingCrosshair = false;
        }
      });
    } catch (_) {}
  }

  function renderMarketGridCharts() {
    const slots = [
      { key: 'taiex', headId: 'gridHeadTaiex', mainId: 'gridMainTaiex', volId: 'gridVolTaiex' },
      { key: 'tpex', headId: 'gridHeadTpex', mainId: 'gridMainTpex', volId: 'gridVolTpex' },
      { key: 'tx', headId: 'gridHeadTx', mainId: 'gridMainTx', volId: 'gridVolTx' },
    ];
    const pal = getChartThemePalette();
    const commonOpts = {
      layout: { background: { color: pal.bg }, textColor: pal.text },
      grid: { vertLines: { color: pal.gridSoft }, horzLines: { color: pal.gridSoft } },
      crosshair: { mode: 1 },
      rightPriceScale: { borderColor: pal.border, minimumWidth: 64 },
      timeScale: { borderColor: pal.border, timeVisible: false },
    };

    for (const s of slots) {
      const meta = MKT_META[s.key];
      const raw = getMarketRawCandles(s.key);
      const candles = aggregateCandles(raw, marketState.tf);
      const ind = calcAll(candles);
      const diag = calcQuickDiagnosis(candles, ind, []);
      const headEl = document.getElementById(s.headId);
      const mainEl = document.getElementById(s.mainId);
      const volEl = document.getElementById(s.volId);

      if (headEl) {
        const last = candles[candles.length - 1];
        const chgPct = diag?.changePct || 0;
        const d = meta.decimals;
        const txTag = s.key === 'tx' ? (marketState.txSession === 'after_market' ? '(夜盤)' : '(日盤)') : '';
        headEl.innerHTML = last
          ? `<span>${meta.name}${txTag}</span> <span class="${pnlClass(chgPct)} font-mono ml-1.5">${fmtNum(last.close, d)} (${chgPct >= 0 ? '+' : ''}${chgPct.toFixed(2)}%)</span>`
          : `<span>${meta.name}${txTag}（無資料）</span>`;
      }
      if (!mainEl || !volEl) continue;
      mainEl.innerHTML = '';
      volEl.innerHTML = '';
      if (!candles.length || typeof globalThis.LightweightCharts === 'undefined') continue;

      const mc = globalThis.LightweightCharts.createChart(mainEl, {
        ...commonOpts,
        width: mainEl.clientWidth || 420,
        height: mainEl.clientHeight || 230,
      });
      const cs = mc.addCandlestickSeries({
        upColor: pal.rise, downColor: pal.fall, borderUpColor: pal.rise, borderDownColor: pal.fall, wickUpColor: pal.rise, wickDownColor: pal.fall,
      });
      cs.setData(candles);
      const mapS = (arr) => mapSeriesAligned(candles, arr);
      mc.addLineSeries({ color: '#f59e0b', lineWidth: 1, priceLineVisible: false, lastValueVisible: false }).setData(mapS(ind.ma5));
      mc.addLineSeries({ color: '#a855f7', lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false }).setData(mapS(ind.ma20));
      mc.addLineSeries({ color: '#22c55e', lineWidth: 1.2, priceLineVisible: false, lastValueVisible: false }).setData(mapS(ind.ma60));

      const vc = globalThis.LightweightCharts.createChart(volEl, {
        ...commonOpts,
        width: volEl.clientWidth || 420,
        height: volEl.clientHeight || 95,
      });
      const vs = vc.addHistogramSeries({ priceFormat: { type: 'volume' }, priceLineVisible: false });
      vs.setData(
        candles.map((c) => ({
          time: c.time,
          value: Math.round(c.volume * 100) / 100,
          color: c.close >= c.open ? pal.riseAlpha : pal.fallAlpha,
        }))
      );

      const vis = filterCandlesByRange(candles, marketState.range);
      syncInitialVisibleRange(mc, vc, vis);

      let syncGrid = false;
      try {
        mc.timeScale().subscribeVisibleLogicalRangeChange((r) => {
          if (r && !syncGrid) { syncGrid = true; try { vc.timeScale().setVisibleLogicalRange(r); } catch (_) {} syncGrid = false; }
        });
        vc.timeScale().subscribeVisibleLogicalRangeChange((r) => {
          if (r && !syncGrid) { syncGrid = true; try { mc.timeScale().setVisibleLogicalRange(r); } catch (_) {} syncGrid = false; }
        });
      } catch (_) {}

      mktGridCharts.push({ main: mc, vol: vc, mainEl, volEl });
    }
  }

  function renderMarketCharts() {
    destroyMarketCharts();
    if (!marketState.bundle) return;
    if (marketState.viewMode === 'grid') {
      renderMarketGridCharts();
    } else {
      renderMarketSingleChart();
    }
  }

  function resizeStockCharts() {
    if (mainChart) {
      const mw = document.getElementById('mainChartWrap');
      if (mw) try { mainChart.resize(mw.clientWidth, mw.clientHeight); } catch (_) {}
    }
    if (subChart) {
      const sw = document.getElementById('subChartWrap');
      if (sw) try { subChart.resize(sw.clientWidth, sw.clientHeight); } catch (_) {}
    }
  }

  function resizeMarketCharts() {
    if (mktMainChart) {
      const mw = document.getElementById('marketMainChartWrap');
      if (mw && mw.clientWidth > 0) try { mktMainChart.resize(mw.clientWidth, mw.clientHeight); } catch (_) {}
    }
    if (mktSubChart) {
      const sw = document.getElementById('marketSubChartWrap');
      if (sw && sw.clientWidth > 0) try { mktSubChart.resize(sw.clientWidth, sw.clientHeight); } catch (_) {}
    }
    for (const item of mktGridCharts) {
      if (item.main && item.mainEl && item.mainEl.clientWidth > 0) {
        try { item.main.resize(item.mainEl.clientWidth, item.mainEl.clientHeight); } catch (_) {}
      }
      if (item.vol && item.volEl && item.volEl.clientWidth > 0) {
        try { item.vol.resize(item.volEl.clientWidth, item.volEl.clientHeight); } catch (_) {}
      }
    }
  }

  return {
    updateCrosshairReadout,
    updateInstCrosshairReadout,
    renderInstRecentTable,
    applyAiPriceLinesToChart,
    renderCharts,
    destroyMarketCharts,
    updateMarketCrosshairReadout,
    applyMarketAiPriceLines,
    renderMarketSingleChart,
    renderMarketGridCharts,
    renderMarketCharts,
    resizeStockCharts,
    resizeMarketCharts,
  };
}
