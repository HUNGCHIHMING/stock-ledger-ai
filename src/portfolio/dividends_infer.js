import { escapeHtml, todayLocalISO } from '../shared/format.js';
import { createPositionMachine, isEtfCategory, sortTransactionsChronological, parseISODays } from './engine.js';
import { shiftIsoDate } from './nav_backfill.js';
import { fetchWithTimeout } from './prices.js';

const AI_CFG_KEY = 'tw_stock_ai_config_v1';

export function normalizeDividendEvents(rawRecords, fallbackCode = '') {
  const events = [];
  const seen = new Set();

  for (const row of rawRecords || []) {
    if (!row) continue;
    // 相容 FinMind TaiwanStockDividend 原始格式與本機 stock.dividendInfo.history 格式
    const isFinmind = 'CashExDividendTradingDate' in row || 'StockExDividendTradingDate' in row || 'CashEarningsDistribution' in row;
    const cashPerShare = isFinmind
      ? Math.round(((Number(row.CashEarningsDistribution) || 0) + (Number(row.CashStatutorySurplus) || 0)) * 10000) / 10000
      : Math.round((Number(row.cash ?? row.cashDividend ?? row.cashPerShare) || 0) * 10000) / 10000;
    const stockPerShare = isFinmind
      ? Math.round(((Number(row.StockEarningsDistribution) || 0) + (Number(row.StockStatutorySurplus) || 0)) * 10000) / 10000
      : Math.round((Number(row.stock ?? row.stockDividend ?? row.stockPerShare) || 0) * 10000) / 10000;

    const cashExDate = String(isFinmind ? (row.CashExDividendTradingDate || '') : (row.cashExDate || row.exDate || '')).slice(0, 10);
    const stockExDate = String(isFinmind ? (row.StockExDividendTradingDate || '') : (row.stockExDate || row.exDate || '')).slice(0, 10);
    const cashPayDate = String(isFinmind ? (row.CashDividendPaymentDate || '') : (row.payDate || '')).slice(0, 10);
    const period = String(row.year || row.period || (cashExDate || stockExDate).slice(0, 4)).trim();
    const code = String(row.stock_id || row.code || fallbackCode || '').trim().toUpperCase();

    if (cashPerShare > 0 && /^\d{4}-\d{2}-\d{2}$/.test(cashExDate)) {
      const k = `${code}|配息|${cashExDate}`;
      if (!seen.has(k)) {
        seen.add(k);
        events.push({
          code,
          kind: '配息',
          period,
          exDate: cashExDate,
          payDate: /^\d{4}-\d{2}-\d{2}$/.test(cashPayDate) ? cashPayDate : '',
          perShare: cashPerShare,
        });
      }
    }
    if (stockPerShare > 0 && /^\d{4}-\d{2}-\d{2}$/.test(stockExDate)) {
      const k = `${code}|配股|${stockExDate}`;
      if (!seen.has(k)) {
        seen.add(k);
        events.push({
          code,
          kind: '配股',
          period,
          exDate: stockExDate,
          payDate: '',
          perShare: stockPerShare,
        });
      }
    }
  }

  return events.sort((a, b) => (a.exDate < b.exDate ? -1 : a.exDate > b.exDate ? 1 : (a.kind === '配股' ? -1 : 1)));
}

export function inferHistoricalDividends(appData, divRecordsByCode = {}, options = {}) {
  const {
    wireFee = 10,
    deductHealthIndiv = true,
    deductHealthEtf = false,
    todayISO = todayLocalISO(),
  } = options || {};

  const txByCode = new Map();
  for (const tx of (appData && appData.transactions) || []) {
    if (!tx || !tx.code) continue;
    const code = String(tx.code).trim().toUpperCase();
    if (!txByCode.has(code)) txByCode.set(code, []);
    txByCode.get(code).push(tx);
  }

  const stockMap = new Map(((appData && appData.stocks) || []).map((s) => [String(s.code || '').trim().toUpperCase(), s]));
  const results = [];

  for (const [code, rawTxs] of txByCode.entries()) {
    const txs = sortTransactionsChronological(rawTxs);
    const firstTrade = txs.find((t) => ['買進', '融資買進', '配股', '融券賣出'].includes(t.type));
    if (!firstTrade || !firstTrade.date) continue;

    const stock = stockMap.get(code) || { code, name: txs[0].name || code, category: code.startsWith('00') ? 'ETF' : '個股', market: 'TWSE' };
    const isEtf = isEtfCategory(stock.category, code);

    const rawDivs = divRecordsByCode[code] || (stock.dividendInfo && stock.dividendInfo.history) || [];
    const divEvents = normalizeDividendEvents(rawDivs, code).filter(
      (ev) => ev.exDate > firstTrade.date && ev.exDate <= todayISO
    );
    if (!divEvents.length) continue;

    const existingDivTxs = txs.filter((t) => t.type === '配息' || t.type === '配股');

    // 以雙指針方式推進：遇到除權息事件前，先將所有 date < exDate（除權息前一日收盤）之交易套用
    // 同日除權與除息共用同一份「前一日收盤持股」，避免同日配股提早滾入同日配息
    const machine = createPositionMachine('avg');
    let txIdx = 0;
    const pendingBonusTxs = [];

    const flushPendingBonusBefore = (targetDate) => {
      pendingBonusTxs.sort((a, b) => (a.date < b.date ? -1 : 1));
      while (pendingBonusTxs.length > 0 && pendingBonusTxs[0].date < targetDate) {
        machine.applyTx(pendingBonusTxs.shift());
      }
    };

    for (const ev of divEvents) {
      flushPendingBonusBefore(ev.exDate);
      while (txIdx < txs.length && txs[txIdx].date < ev.exDate) {
        machine.applyTx(txs[txIdx]);
        txIdx++;
      }

      const eligibleLongShares = Math.max(0, Math.round((machine.state.spotShares + machine.state.marginShares) * 1e6) / 1e6);
      const shortSharesAtEx = Math.max(0, Math.round(machine.state.shortShares * 1e6) / 1e6);
      if (eligibleLongShares <= 0 && shortSharesAtEx <= 0) continue;

      const winStart = shiftIsoDate(ev.exDate, -5);
      const winEnd = shiftIsoDate(ev.payDate || shiftIsoDate(ev.exDate, 45), 35);
      const alreadyRecorded = existingDivTxs.some(
        (t) => t.type === ev.kind && t.date >= winStart && t.date <= winEnd
      );

      const estimatedPayDate = !ev.payDate;
      const recordDate = ev.kind === '配息' ? (ev.payDate || shiftIsoDate(ev.exDate, 28)) : ev.exDate;
      const pendingPay = recordDate > todayISO;

      if (ev.kind === '配息') {
        const grossDividend = Math.round(eligibleLongShares * ev.perShare);
        const shouldHealth = (isEtf ? deductHealthEtf : deductHealthIndiv) && grossDividend >= 20000;
        const incomeTax = shouldHealth ? Math.floor(grossDividend * 0.0211) : 0;
        const wf = grossDividend > 0 ? Math.max(0, Number(wireFee) || 0) : 0;
        const netCashflow = Math.max(0, grossDividend - incomeTax - wf);
        const shortCompensationWarning = shortSharesAtEx > 0 ? Math.round(shortSharesAtEx * ev.perShare) : 0;

        if (grossDividend > 0 || shortCompensationWarning > 0) {
          results.push({
            id: `infer-${code}-div-${ev.exDate}`,
            code,
            name: stock.name,
            category: stock.category,
            market: stock.market,
            kind: '配息',
            period: ev.period,
            exDate: ev.exDate,
            payDate: ev.payDate,
            recordDate,
            estimatedPayDate,
            pendingPay,
            perShare: ev.perShare,
            eligibleShares: eligibleLongShares,
            shortSharesAtEx,
            shortCompensationWarning,
            grossDividend,
            incomeTax,
            wireFee: wf,
            shares: 0,
            netCashflow,
            alreadyRecorded,
            checked: eligibleLongShares > 0 && !alreadyRecorded && !pendingPay,
          });
        }
      } else if (ev.kind === '配股') {
        const bonusShares = Math.floor(eligibleLongShares * (ev.perShare / 10));
        if (bonusShares > 0) {
          results.push({
            id: `infer-${code}-stk-${ev.exDate}`,
            code,
            name: stock.name,
            category: stock.category,
            market: stock.market,
            kind: '配股',
            period: ev.period,
            exDate: ev.exDate,
            payDate: '',
            recordDate: ev.exDate,
            estimatedPayDate: false,
            pendingPay: false,
            perShare: ev.perShare,
            eligibleShares: eligibleLongShares,
            shortSharesAtEx,
            shortCompensationWarning: 0,
            grossDividend: 0,
            incomeTax: 0,
            wireFee: 0,
            shares: bonusShares,
            netCashflow: 0,
            alreadyRecorded,
            checked: !alreadyRecorded,
          });

          // 若帳上尚未記錄此筆配股，暫存至下一個除權息日後滾入，支援跨年複利除權息且不影響同日除息
          if (!alreadyRecorded) {
            pendingBonusTxs.push({ date: ev.exDate, type: '配股', shares: bonusShares, netCashflow: 0 });
          }
        }
      }
    }
  }

  return results.sort((a, b) => (a.exDate > b.exDate ? -1 : a.exDate < b.exDate ? 1 : a.code.localeCompare(b.code)));
}

export function createDividendInferController(ctx) {
  let lastRawByCode = {};
  let currentItems = [];
  let isFetching = false;

  function getFinmindToken() {
    try {
      const Vault = ctx.getVault();
      if (!Vault || !Vault.isUnlocked()) return '';
      const sessObj = Vault.getSessionSecret ? Vault.getSessionSecret('ai_keys') : null;
      if (sessObj && sessObj.finmindToken) return String(sessObj.finmindToken).trim();
      const raw = Vault.getItem(AI_CFG_KEY);
      const obj = raw ? JSON.parse(raw) : null;
      return obj && obj.finmindToken ? String(obj.finmindToken).trim() : '';
    } catch (_) {
      return '';
    }
  }

  function getInferOptions() {
    const wfRaw = document.getElementById('divInferWireFee')?.value;
    const wireFee = wfRaw !== undefined && wfRaw !== '' ? Math.max(0, Number(wfRaw) || 0) : 10;
    const deductHealthIndiv = Boolean(document.getElementById('divInferHealthIndiv')?.checked ?? true);
    const deductHealthEtf = Boolean(document.getElementById('divInferHealthEtf')?.checked ?? false);
    return { wireFee, deductHealthIndiv, deductHealthEtf, todayISO: todayLocalISO() };
  }

  function renderRows() {
    const { fmtInt, fmtNum } = ctx;
    const hideExisting = Boolean(document.getElementById('divInferHideRecorded')?.checked ?? false);
    const tbody = document.getElementById('divInferTableBody');
    const summaryEl = document.getElementById('divInferSummary');
    const commitBtn = document.getElementById('btnDivInferCommit');
    if (!tbody) return;

    const visible = hideExisting ? currentItems.filter((it) => !it.alreadyRecorded) : currentItems;
    const selected = currentItems.filter((it) => it.checked && !it.alreadyRecorded);
    const selCash = selected.filter((it) => it.kind === '配息').reduce((s, it) => s + (Number(it.netCashflow) || 0), 0);
    const selShares = selected.filter((it) => it.kind === '配股').reduce((s, it) => s + (Number(it.shares) || 0), 0);

    if (summaryEl) {
      summaryEl.textContent = `共推算 ${currentItems.length} 筆 ｜ 已勾選 ${selected.length} 筆待寫入（現金淨額 $${fmtInt(selCash)}、配股 ${fmtInt(selShares)} 股）`;
    }
    if (commitBtn) {
      commitBtn.disabled = selected.length === 0;
      commitBtn.textContent = selected.length > 0 ? `✅ 寫入勾選紀錄 (${selected.length} 筆)` : '✅ 寫入勾選紀錄';
    }

    if (!visible.length) {
      tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400">${isFetching ? '正在查詢歷年除權息資料...' : '沒有符合條件的歷史配息配股推算項目'}</td></tr>`;
      return;
    }

    tbody.innerHTML = visible
      .map((it) => {
        const badge = it.alreadyRecorded
          ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-400 text-[10px]">已入帳</span>'
          : it.pendingPay
          ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px]">待發放</span>'
          : '<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px]">可補錄</span>';
        const shortWarn = it.shortCompensationWarning > 0
          ? `<div class="text-[10px] text-amber-400">⚠ 融券 ${fmtInt(it.shortSharesAtEx)} 股須注意息權補償约 $${fmtInt(it.shortCompensationWarning)}</div>`
          : '';
        const estTag = it.estimatedPayDate ? '<span class="text-[10px] text-amber-400 ml-1" title="查無發放日，暫以除息日+28天估算">估</span>' : '';
        return `
        <tr class="${it.alreadyRecorded ? 'row-dimmed' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}">
          <td class="py-2 px-1.5 text-center">
            <input type="checkbox" data-infer-chk="${escapeHtml(it.id)}" ${it.checked ? 'checked' : ''} ${it.alreadyRecorded ? 'disabled' : ''} class="rounded text-sky-500" />
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <div class="font-semibold">${escapeHtml(it.code)} ${escapeHtml(it.name)}</div>
            <div class="text-[10px] text-slate-400 font-mono">除 ${escapeHtml(it.exDate)} ${badge}</div>
            ${shortWarn}
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${it.kind === '配息' ? 'bg-sky-500/15 text-sky-400' : 'bg-purple-500/15 text-purple-400'}">${escapeHtml(it.kind)}</span>
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <input type="date" data-infer-date="${escapeHtml(it.id)}" value="${escapeHtml(it.recordDate)}" ${it.alreadyRecorded ? 'disabled' : ''}
              class="rounded px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px]" />${estTag}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">${fmtInt(it.eligibleShares)}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">${it.kind === '配息' ? '$' + fmtNum(it.perShare, 3) : fmtNum(it.perShare, 2) + '元股'}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">
            ${it.kind === '配息'
              ? `$${fmtInt(it.grossDividend)}`
              : `<input type="number" min="0" step="1" data-infer-shares="${escapeHtml(it.id)}" value="${it.shares}" ${it.alreadyRecorded ? 'disabled' : ''} class="w-16 text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" /> 股`}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">
            ${it.kind === '配息'
              ? `<input type="number" min="0" step="1" data-infer-tax="${escapeHtml(it.id)}" value="${it.incomeTax}" ${it.alreadyRecorded ? 'disabled' : ''} class="infer-inp-tax text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" /> / <input type="number" min="0" step="1" data-infer-wf="${escapeHtml(it.id)}" value="${it.wireFee}" ${it.alreadyRecorded ? 'disabled' : ''} class="infer-inp-wf text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" />`
              : '--'}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums font-semibold ${it.kind === '配息' ? 'rise-text' : 'text-purple-400'}">
            ${it.kind === '配息' ? '$' + fmtInt(it.netCashflow) : `${fmtInt(it.shares)} 股`}
          </td>
        </tr>`;
      })
      .join('');

    tbody.querySelectorAll('[data-infer-chk]').forEach((chk) => {
      chk.addEventListener('change', (e) => {
        const it = currentItems.find((x) => x.id === e.target.dataset.inferChk);
        if (it) it.checked = e.target.checked;
        renderRows();
      });
    });
    tbody.querySelectorAll('[data-infer-date]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const it = currentItems.find((x) => x.id === e.target.dataset.inferDate);
        if (it && e.target.value) {
          it.recordDate = e.target.value;
          it.estimatedPayDate = false;
        }
      });
    });
    tbody.querySelectorAll('[data-infer-tax]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const it = currentItems.find((x) => x.id === e.target.dataset.inferTax);
        if (it) {
          it.incomeTax = Math.max(0, Number(e.target.value) || 0);
          it.netCashflow = Math.max(0, it.grossDividend - it.incomeTax - it.wireFee);
          renderRows();
        }
      });
    });
    tbody.querySelectorAll('[data-infer-wf]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const it = currentItems.find((x) => x.id === e.target.dataset.inferWf);
        if (it) {
          it.wireFee = Math.max(0, Number(e.target.value) || 0);
          it.netCashflow = Math.max(0, it.grossDividend - it.incomeTax - it.wireFee);
          renderRows();
        }
      });
    });
    tbody.querySelectorAll('[data-infer-shares]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const it = currentItems.find((x) => x.id === e.target.dataset.inferShares);
        if (it) {
          it.shares = Math.max(0, Math.floor(Number(e.target.value) || 0));
          renderRows();
        }
      });
    });
  }

  function recomputeFromCache() {
    currentItems = inferHistoricalDividends(ctx.getAppData(), lastRawByCode, getInferOptions());
    renderRows();
  }

  async function openDividendInferModal(targetCode = '') {
    const modal = document.getElementById('dividendInferModal');
    const statusEl = document.getElementById('divInferStatus');
    if (!modal) return;
    modal.classList.remove('hidden');

    const appData = ctx.getAppData();
    const txByCode = new Map();
    for (const tx of appData.transactions || []) {
      if (!tx || !tx.code) continue;
      const c = String(tx.code).trim().toUpperCase();
      if (targetCode && c !== targetCode.toUpperCase()) continue;
      if (!txByCode.has(c) || tx.date < txByCode.get(c)) txByCode.set(c, tx.date);
    }

    const codes = Array.from(txByCode.keys());
    if (codes.length === 0) {
      currentItems = [];
      if (statusEl) statusEl.textContent = '目前尚無買賣紀錄可供推算配息配股。';
      renderRows();
      return;
    }

    isFetching = true;
    lastRawByCode = {};
    if (statusEl) statusEl.textContent = `正在查詢 ${codes.length} 檔標的之歷年除權息資料...`;
    renderRows();

    const token = getFinmindToken();
    const demo = globalThis.TWStockDemo;
    const isDemoMode = Boolean(demo && typeof demo.isActive === 'function' && demo.isActive());
    const stockMap = new Map((appData.stocks || []).map((s) => [String(s.code || '').trim().toUpperCase(), s]));
    let webOk = 0;
    let fallbackLocal = 0;

    let cursor = 0;
    const worker = async () => {
      while (cursor < codes.length) {
        const code = codes[cursor++];
        const startDate = txByCode.get(code) || '2015-01-01';
        const st = stockMap.get(code);
        if (isDemoMode) {
          if (st && st.dividendInfo && Array.isArray(st.dividendInfo.history) && st.dividendInfo.history.length > 0) {
            lastRawByCode[code] = st.dividendInfo.history;
            fallbackLocal++;
          } else {
            lastRawByCode[code] = [];
          }
          continue;
        }
        try {
          const params = new URLSearchParams({
            dataset: 'TaiwanStockDividend',
            data_id: code,
            start_date: startDate,
          });
          if (token) params.set('token', token);
          const text = await fetchWithTimeout(`https://api.finmindtrade.com/api/v4/data?${params.toString()}`, 9000);
          const json = JSON.parse(text);
          if (json && Array.isArray(json.data) && json.data.length > 0) {
            lastRawByCode[code] = json.data;
            webOk++;
            continue;
          }
          // 若線上回傳空資料，使用本機歷史股利
          if (st && st.dividendInfo && Array.isArray(st.dividendInfo.history) && st.dividendInfo.history.length > 0) {
            lastRawByCode[code] = st.dividendInfo.history;
            fallbackLocal++;
          } else {
            lastRawByCode[code] = [];
            webOk++;
          }
        } catch (_) {
          if (st && st.dividendInfo && Array.isArray(st.dividendInfo.history) && st.dividendInfo.history.length > 0) {
            lastRawByCode[code] = st.dividendInfo.history;
            fallbackLocal++;
          } else {
            lastRawByCode[code] = [];
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, codes.length) }, () => worker()));
    isFetching = false;
    recomputeFromCache();
    if (statusEl) {
      statusEl.textContent = isDemoMode
        ? `示範模式：已使用內建離線歷年除權息資料完成 ${codes.length} 檔推算。`
        : `已完成 ${codes.length} 檔查詢（線上 FinMind ${webOk} 檔${fallbackLocal ? `、回退本機股利紀錄 ${fallbackLocal} 檔` : ''}）。`;
    }
  }

  function closeModal() {
    document.getElementById('dividendInferModal')?.classList.add('hidden');
  }

  function commitSelected() {
    const appData = ctx.getAppData();
    const toAdd = currentItems.filter((it) => it.checked && !it.alreadyRecorded);
    if (!toAdd.length) return;

    const stockMap = new Map((appData.stocks || []).map((s) => [String(s.code || '').trim().toUpperCase(), s]));
    const nowTs = Date.now();
    let addedCount = 0;

    for (let i = 0; i < toAdd.length; i++) {
      const it = toAdd[i];
      if (it.kind === '配息') {
        appData.transactions.push({
          id: `tx-divinf-${nowTs}-${i}`,
          code: it.code,
          name: it.name,
          category: it.category,
          market: it.market,
          date: it.recordDate,
          type: '配息',
          price: 0,
          shares: 0,
          discount: 0.18,
          feeBefore: 0,
          fee: 0,
          tax: 0,
          dividend: it.grossDividend,
          incomeTax: it.incomeTax,
          wireFee: it.wireFee,
          netCashflow: it.netCashflow,
          note: `推算除息日 ${it.exDate}（${it.eligibleShares}股 × ${it.perShare}）`,
        });
      } else {
        appData.transactions.push({
          id: `tx-stkinf-${nowTs}-${i}`,
          code: it.code,
          name: it.name,
          category: it.category,
          market: it.market,
          date: it.recordDate,
          type: '配股',
          price: 0,
          shares: it.shares,
          discount: 0.18,
          feeBefore: 0,
          fee: 0,
          tax: 0,
          dividend: 0,
          incomeTax: 0,
          wireFee: 0,
          netCashflow: 0,
          note: `推算除權日 ${it.exDate}（${it.eligibleShares}股 × ${it.perShare}元股）`,
        });
      }

      // 同步寫入本機 dividendInfo.history
      const st = stockMap.get(it.code);
      if (st) {
        if (!st.dividendInfo) {
          st.dividendInfo = { frequency: isEtfCategory(st.category, st.code) ? '季配/半年配' : '年配', nextDividend: { status: '待公告' }, history: [], updatedAt: todayLocalISO() };
        }
        const existsHist = (st.dividendInfo.history || []).some((h) => h.exDate === it.exDate);
        if (!existsHist) {
          st.dividendInfo.history.push({
            period: it.period || it.exDate.slice(0, 4),
            exDate: it.exDate,
            payDate: it.payDate || '',
            cash: it.kind === '配息' ? it.perShare : 0,
            stock: it.kind === '配股' ? it.perShare : 0,
          });
          st.dividendInfo.updatedAt = todayLocalISO();
        }
      }
      addedCount++;
    }

    ctx.saveState('推算補錄歷史配息配股');
    ctx.recomputeAndRenderAll();
    closeModal();
    ctx.showToast(`已批次補錄 ${addedCount} 筆歷史配息／配股紀錄！`, 'success');
  }

  function bindEvents() {
    document.getElementById('btnCloseDivInferModal')?.addEventListener('click', closeModal);
    document.getElementById('btnDivInferCommit')?.addEventListener('click', commitSelected);
    document.getElementById('btnDivInferSelectAll')?.addEventListener('click', () => {
      currentItems.forEach((it) => { if (!it.alreadyRecorded) it.checked = true; });
      renderRows();
    });
    document.getElementById('btnDivInferSelectNone')?.addEventListener('click', () => {
      currentItems.forEach((it) => { it.checked = false; });
      renderRows();
    });
    ['divInferWireFee', 'divInferHealthIndiv', 'divInferHealthEtf'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', recomputeFromCache);
    });
    document.getElementById('divInferHideRecorded')?.addEventListener('change', renderRows);
  }

  return {
    openDividendInferModal,
    closeModal,
    bindEvents,
  };
}
