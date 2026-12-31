import { escapeHtml } from '../shared/format.js';
import { todayLocalISO, PRICE_TX_TYPES, CREDIT_TX_TYPES } from './engine.js';
import { fetchWithTimeout, fetchJsonWithProxyFallback } from './prices.js';

export function createDrawerManager(ctx) {
  const syncDivRunning = new Set();

  function syncEditTxFormMode(type) {
    const isDiv = type === '配息';
    const needsPrice = PRICE_TX_TYPES.has(type);
    const isCredit = CREDIT_TX_TYPES.has(type);

    document.getElementById('wrapEditTxPrice')?.classList.toggle('hidden', !needsPrice);
    document.getElementById('wrapEditTxShares')?.classList.toggle('hidden', isDiv);
    document.getElementById('wrapEditTxDividend')?.classList.toggle('hidden', !isDiv);
    document.querySelectorAll('.edit-tx-credit-field').forEach((el) => {
      el.classList.toggle('hidden', !isCredit);
    });
    const feeLbl = document.getElementById('lblEditTxFee');
    const taxLbl = document.getElementById('lblEditTxTax');
    if (feeLbl) feeLbl.textContent = isDiv ? '匯款手續費' : '手續費';
    if (taxLbl) taxLbl.textContent = isDiv ? '補充保費 / 所得稅' : '證交稅';
    const priceInp = document.getElementById('editTxPrice');
    if (priceInp) priceInp.min = needsPrice ? '0.01' : '0';
  }

  function openDrawer(code) {
    ctx.uiState.drawerCode = code;
    document.getElementById('drawerBackdrop').classList.remove('hidden');
    document.getElementById('stockDrawer').classList.remove('translate-x-full');
    const safeTab = ['tx', 'dividend', 'chart'].includes(ctx.uiState.drawerTab) ? ctx.uiState.drawerTab : 'tx';
    switchDrawerTab(safeTab);
  }

  function closeDrawer() {
    ctx.uiState.drawerCode = null;
    document.getElementById('drawerBackdrop').classList.add('hidden');
    document.getElementById('stockDrawer').classList.add('translate-x-full');
    document.getElementById('drawerEditTxWrap').classList.add('hidden');
  }

  function switchDrawerTab(tab) {
    const nextTab = ['tx', 'dividend', 'chart'].includes(tab) ? tab : 'tx';
    ctx.uiState.drawerTab = nextTab;
    document.querySelectorAll('.drawer-tab').forEach((btn) => {
      const active = btn.dataset.drawerTab === nextTab;
      btn.className = `drawer-tab py-2.5 px-3 border-b-2 transition ${
        active ? 'border-sky-500 text-sky-500 font-semibold' : 'border-transparent text-slate-500 dark:text-slate-400'
      }`;
    });
    document.querySelectorAll('.drawer-panel').forEach((p) => p.classList.add('hidden'));
    const panel = document.getElementById(`drawerPanel-${nextTab}`);
    if (panel) panel.classList.remove('hidden');
    renderDrawerContent();
  }

  function renderDrawerContent() {
    const { uiState, fmtInt, fmtNum, fmtSigned, fmtPct, pnlClass, showToast } = ctx;
    const appData = ctx.getAppData();
    const latestSummary = ctx.getLatestSummary();
    const code = uiState.drawerCode;
    if (!code || !latestSummary) return;
    const stock = appData.stocks.find((s) => s.code === code);
    const m = latestSummary.stockMetrics.find((x) => x.code === code);
    if (!stock || !m) return;

    const isEtf = String(stock.category || '').toUpperCase().includes('ETF') || String(stock.code || '').trim().toUpperCase().startsWith('00');
    document.getElementById('drawerTitle').textContent = `${stock.code} ${stock.name}`;
    document.getElementById('drawerMarketBadge').textContent = stock.market;
    document.getElementById('drawerCategoryInput').value = stock.category;
    document.getElementById('drawerLinkTech').href = `analysis.html?code=${encodeURIComponent(code)}&tab=tech`;
    const linkFinEl = document.getElementById('drawerLinkFin');
    const etfHintEl = document.getElementById('drawerEtfNoFinHint');
    if (linkFinEl) {
      linkFinEl.href = `analysis.html?code=${encodeURIComponent(code)}&tab=financials`;
      linkFinEl.classList.toggle('hidden', isEtf);
    }
    if (etfHintEl) etfHintEl.classList.toggle('hidden', !isEtf);
    document.getElementById('drawerLinkAna').href = `analysis.html?code=${encodeURIComponent(code)}&tab=analysis`;

    const hasPos = m.hasPosition || m.shares > 0;
    const posTags = [];
    if ((m.spotShares ?? m.shares) > 0) posTags.push(`<span class="pos-tag-spot">現 ${fmtInt(m.spotShares ?? m.shares)}</span>`);
    if (m.marginShares > 0) posTags.push(`<span class="pos-tag-margin">資 ${fmtInt(m.marginShares)}</span>`);
    if (m.shortShares > 0) posTags.push(`<span class="pos-tag-short">券 ${fmtInt(m.shortShares)}</span>`);
    let maintPill = '';
    if (m.maintenanceRatio !== null && m.maintenanceRatio !== undefined) {
      const mr = m.maintenanceRatio * 100;
      const mCls = mr < 130 ? 'maint-pill-danger' : mr < 140 ? 'maint-pill-warn' : 'maint-pill-safe';
      maintPill = `<span class="${mCls}">維持率 ${mr.toFixed(1)}%${mr < 130 ? ' 追繳' : ''}</span>`;
    }
    document.getElementById('drawerSummaryPills').innerHTML = `
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">現價 ${fmtNum(m.currentPrice, 2)}</span>
      ${posTags.length ? posTags.join('') : `<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">持股 0</span>`}
      ${maintPill}
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">${m.shortShares > 0 && m.shares <= 0 ? '放空均價' : '均價'} ${hasPos ? fmtNum(m.avgCost, 2) : '--'}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass(m.unrealizedPnl)}">未實現 ${hasPos ? fmtSigned(m.unrealizedPnl) : '--'}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass(m.realizedPnl)}">已實現 ${fmtSigned(m.realizedPnl)}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass(m.xirr)}">XIRR ${fmtPct(m.xirr, 2)} <button type="button" class="help-tip-btn" data-help-tip="xirr-stock" aria-label="什麼是 XIRR">?</button></span>
    `;

    if (uiState.drawerTab === 'tx') {
      const txs = appData.transactions
        .filter((t) => t.code === code)
        .sort((a, b) => (a.date > b.date ? -1 : a.date < b.date ? 1 : 0));

      const txBadgeCls = (type) => {
        if (type === '買進') return 'rise-bg border';
        if (type === '賣出') return 'fall-bg border';
        if (type === '融資買進' || type === '融資賣出' || type === '現金償還') return 'pos-tag-margin';
        if (type === '融券賣出' || type === '融券買進') return 'pos-tag-short';
        return 'bg-sky-500/15 text-sky-400';
      };

      document.getElementById('drawerTxBody').innerHTML = txs
        .map(
          (tx) => `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
          <td class="py-2 px-1.5 font-mono">${escapeHtml(tx.date)}</td>
          <td class="py-2 px-1.5">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${txBadgeCls(tx.type)}">${escapeHtml(tx.type)}</span>
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">${tx.price > 0 ? fmtNum(tx.price, 2) : '--'}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">${tx.shares > 0 ? fmtInt(tx.shares) : '--'}</td>
          <td class="py-2 px-1.5 text-right tabular-nums text-slate-400">${fmtInt((tx.fee || 0) + (tx.tax || 0) + (tx.incomeTax || 0) + (tx.wireFee || 0) + (tx.borrowFee || 0) + (tx.interest && tx.type !== '融券買進' ? tx.interest : 0))}</td>
          <td class="py-2 px-1.5 text-right tabular-nums font-semibold ${pnlClass(tx.netCashflow)}">${fmtSigned(tx.netCashflow)}</td>
          <td class="py-2 px-1.5 text-right whitespace-nowrap">
            <button type="button" data-edit-tx="${escapeHtml(tx.id)}" class="text-sky-400 hover:underline mr-2">編輯</button>
            <button type="button" data-del-tx="${escapeHtml(tx.id)}" class="text-rose-500 hover:underline">刪除</button>
          </td>
        </tr>`
        )
        .join('');

      document.querySelectorAll('[data-edit-tx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tx = appData.transactions.find((t) => t.id === btn.dataset.editTx);
          if (!tx) return;
          document.getElementById('drawerEditTxWrap').classList.remove('hidden');
          document.getElementById('editTxId').value = tx.id;
          document.getElementById('editTxDate').value = tx.date;
          document.getElementById('editTxType').value = tx.type;
          syncEditTxFormMode(tx.type);
          const isDiv = tx.type === '配息';
          const needsPrice = PRICE_TX_TYPES.has(tx.type);
          const divEl = document.getElementById('editTxDividend');
          if (isDiv) {
            const wf = tx.wireFee ?? tx.fee ?? 0;
            const incTax = tx.incomeTax ?? tx.tax ?? 0;
            const grossDiv = tx.dividend || Math.max(0, (Number(tx.netCashflow) || 0) + (Number(incTax) || 0) + (Number(wf) || 0));
            document.getElementById('editTxPrice').value = '';
            document.getElementById('editTxShares').value = 0;
            if (divEl) divEl.value = grossDiv;
            document.getElementById('editTxFee').value = wf;
            document.getElementById('editTxTax').value = incTax;
            document.getElementById('editTxNet').value = tx.netCashflow;
          } else {
            document.getElementById('editTxPrice').value = needsPrice ? (tx.price || '') : '';
            document.getElementById('editTxShares').value = tx.shares;
            if (divEl) divEl.value = 0;
            document.getElementById('editTxFee').value = tx.fee ?? 0;
            document.getElementById('editTxTax').value = tx.tax ?? 0;
            document.getElementById('editTxNet').value = tx.netCashflow;
          }
          const ml = document.getElementById('editTxMarginLoan');
          const sm = document.getElementById('editTxShortMargin');
          const sc = document.getElementById('editTxShortCollateral');
          const it = document.getElementById('editTxInterest');
          if (ml) ml.value = tx.marginLoan || '';
          if (sm) sm.value = tx.shortMargin || '';
          if (sc) sc.value = tx.shortCollateral || '';
          if (it) it.value = tx.interest || '';
        });
      });

      document.querySelectorAll('[data-del-tx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.delTx;
          const tx = appData.transactions.find((t) => t.id === id);
          appData.transactions = appData.transactions.filter((t) => t.id !== id);
          ctx.saveState('刪除交易明細', `${stock.code} ${stock.name} ${tx ? `${tx.date} ${tx.type} ${tx.shares}股` : id}`);
          ctx.recomputeAndRenderAll();
          showToast('已刪除該筆交易並重算指標', 'info');
        });
      });
    } else if (uiState.drawerTab === 'dividend') {
      renderDrawerDividendTab(stock, m);
    } else if (uiState.drawerTab === 'chart') {
      ctx.charts.renderDrawerTrajectoryChart(stock, m);
    }
  }

  function renderDrawerDividendTab(stock, m) {
    const appData = ctx.getAppData();
    const { fmtInt, fmtNum, fmtSigned, pnlClass } = ctx;
    if (!stock.dividendInfo) {
      stock.dividendInfo = {
        frequency: String(stock.category || '').toUpperCase().includes('ETF') || String(stock.code || '').startsWith('00') ? '季配/半年配' : '年配',
        nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' },
        history: [],
        updatedAt: todayLocalISO(),
      };
    }
    const info = stock.dividendInfo;
    const next = info.nextDividend || {};
    const todayIso = todayLocalISO();

    document.getElementById('divFreqBadge').textContent = info.frequency || '未設定';
    const statusEl = document.getElementById('divStatusBadge');
    statusEl.textContent = next.status || '待公告';
    statusEl.className = `px-2 py-0.5 rounded-full border font-semibold ${
      next.status === '已公告'
        ? 'rise-bg'
        : next.status === '預估'
          ? 'bg-amber-500/15 text-amber-400 border-amber-500/30'
          : 'bg-slate-200 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700'
    }`;

    let countdownText = '';
    if (next.exDate) {
      const d1 = new Date(todayIso + 'T00:00:00Z');
      const d2 = new Date(next.exDate + 'T00:00:00Z');
      const diffDays = Math.round((d2 - d1) / 86400000);
      if (diffDays === 0) countdownText = ' (今日除息)';
      else if (diffDays === 1) countdownText = ' (明日除息)';
      else if (diffDays > 1) countdownText = ` (${diffDays} 天後)`;
      else countdownText = ' (已過)';
    }

    const cashDiv = Number(next.cashDividend);
    const stockDiv = Number(next.stockDividend) || 0;
    const estCash = m.shares > 0 && Number.isFinite(cashDiv) && cashDiv > 0 ? m.shares * cashDiv : null;
    const estShares = m.shares > 0 && stockDiv > 0 ? (m.shares * stockDiv) / 10 : null;
    const singleYield = m.currentPrice > 0 && Number.isFinite(cashDiv) && cashDiv > 0 ? cashDiv / m.currentPrice : null;

    document.getElementById('divNextSummaryGrid').innerHTML = `
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">除權息日</div>
        <div class="font-bold mt-0.5 font-mono">${next.exDate ? escapeHtml(next.exDate) : '待公告'}<span class="text-sky-400 font-sans text-[11px]">${countdownText}</span></div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">發放日</div>
        <div class="font-bold mt-0.5 font-mono">${next.payDate ? escapeHtml(next.payDate) : '待公告'}</div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">每股配息 / 配股</div>
        <div class="font-bold mt-0.5">
          ${Number.isFinite(cashDiv) && next.cashDividend !== null ? `<span class="rise-text">$${fmtNum(cashDiv, 2)}</span>` : '--'}
          ${stockDiv > 0 ? ` + <span class="text-purple-400">${fmtNum(stockDiv, 2)}股利</span>` : ''}
          ${singleYield !== null ? `<span class="text-[11px] text-slate-400 font-normal ml-1">(${(singleYield * 100).toFixed(2)}%)</span>` : ''}
        </div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">依現有 ${fmtInt(m.shares)} 股預估</div>
        <div class="font-bold mt-0.5 text-sky-400">
          ${estCash !== null ? `$${fmtInt(estCash)}` : '--'}
          ${estShares !== null ? ` + ${fmtInt(estShares)}股` : ''}
        </div>
      </div>
    `;
    document.getElementById('divNextNote').textContent = next.note || '';

    document.getElementById('nextDivFreq').value = info.frequency || '';
    document.getElementById('nextDivStatus').value = next.status || '待公告';
    document.getElementById('nextDivExDate').value = next.exDate || '';
    document.getElementById('nextDivPayDate').value = next.payDate || '';
    document.getElementById('nextDivCash').value = next.cashDividend ?? '';
    document.getElementById('nextDivStock').value = next.stockDividend ?? 0;
    document.getElementById('nextDivNoteInput').value = next.note || '';

    document.getElementById('divHistUpdatedAt').textContent = `更新日期：${info.updatedAt || '--'}`;
    const hist = [...(info.history || [])].sort((a, b) => (a.exDate > b.exDate ? -1 : 1));
    document.getElementById('divPublicHistoryBody').innerHTML = hist.length
      ? hist
          .map((h, idx) => {
            const yld = m.currentPrice > 0 && Number(h.cash) > 0 ? (Number(h.cash) / m.currentPrice) * 100 : null;
            return `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="py-1.5 px-1.5 font-medium">${escapeHtml(h.period || '--')}</td>
            <td class="py-1.5 px-1.5 font-mono">${escapeHtml(h.exDate || '--')}</td>
            <td class="py-1.5 px-1.5 font-mono text-slate-400">${escapeHtml(h.payDate || '--')}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums rise-text font-semibold">${Number(h.cash) > 0 ? '$' + fmtNum(h.cash, 2) : '--'}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-purple-400">${Number(h.stock) > 0 ? fmtNum(h.stock, 2) : '0'}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-slate-400">${yld !== null ? yld.toFixed(2) + '%' : '--'}</td>
            <td class="py-1.5 px-1.5 text-right">
              <button type="button" data-del-divhist="${escapeHtml(h.exDate + '|' + (h.period || idx))}" class="text-rose-500 hover:underline">刪除</button>
            </td>
          </tr>`;
          })
          .join('')
      : `<tr><td colspan="7" class="py-4 text-center text-slate-400">尚無公開歷史配息紀錄（可手動新增或點擊線上同步）</td></tr>`;

    document.querySelectorAll('[data-del-divhist]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.delDivhist;
        info.history = (info.history || []).filter((h, idx) => `${h.exDate}|${h.period || idx}` !== key);
        info.updatedAt = todayLocalISO();
        ctx.saveState('刪除公開配息紀錄', `移除 ${stock.code} ${stock.name} 公開配息紀錄`);
        ctx.recomputeAndRenderAll();
      });
    });

    const accTxs = appData.transactions
      .filter((t) => t.code === stock.code && (t.type === '配息' || t.type === '配股'))
      .sort((a, b) => (a.date > b.date ? -1 : 1));
    const accCash = accTxs.filter((t) => t.type === '配息').reduce((s, t) => s + (Number(t.netCashflow) || 0), 0);
    const accStock = accTxs.filter((t) => t.type === '配股').reduce((s, t) => s + (Number(t.shares) || 0), 0);
    document.getElementById('divAccountTotalSummary').textContent = `實領現金 $${fmtInt(accCash)} ｜ 累計配股 ${fmtInt(accStock)} 股`;

    document.getElementById('divAccountActualBody').innerHTML = accTxs.length
      ? accTxs
          .map(
            (t) => `
          <tr>
            <td class="py-1.5 px-1.5 font-mono">${escapeHtml(t.date)}</td>
            <td class="py-1.5 px-1.5"><span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px]">${escapeHtml(t.type)}</span></td>
            <td class="py-1.5 px-1.5 text-right tabular-nums">${t.type === '配息' ? '$' + fmtInt(t.dividend || t.netCashflow) : fmtInt(t.shares) + ' 股'}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-slate-400">${fmtInt((t.incomeTax || 0) + (t.wireFee || 0))}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums font-semibold ${pnlClass(t.netCashflow)}">${t.type === '配息' ? fmtSigned(t.netCashflow) : '--'}</td>
          </tr>`
          )
          .join('')
      : `<tr><td colspan="5" class="py-4 text-center text-slate-400">本帳戶尚無此標的配股配息入帳紀錄</td></tr>`;

    const divSyncBtn = document.getElementById('btnSyncStockDividends');
    if (divSyncBtn) {
      const isSyncing = syncDivRunning.has(stock.code);
      divSyncBtn.disabled = isSyncing;
      divSyncBtn.textContent = isSyncing ? '⏳ 同步股利中...' : '🔄 線上同步配股配息';
    }
  }

  async function syncStockDividendsFromWeb(stock) {
    const { uiState, showToast } = ctx;
    const targetCode = stock.code;
    const targetName = stock.name;
    if (syncDivRunning.has(targetCode)) return;
    syncDivRunning.add(targetCode);
    if (uiState.drawerCode === targetCode && uiState.drawerTab === 'dividend') {
      const btn = document.getElementById('btnSyncStockDividends');
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ 同步股利中...';
      }
    }
    try {
      const fmUrl = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockDividend&data_id=${encodeURIComponent(targetCode)}&start_date=2019-01-01`;
      const twseDivUrl = `https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL`;
      const [fmRes, twseRes] = await Promise.allSettled([
        fetchWithTimeout(fmUrl, 9000).then((t) => JSON.parse(t)),
        fetchJsonWithProxyFallback(twseDivUrl),
      ]);

      if (!stock.dividendInfo) {
        stock.dividendInfo = { frequency: '年配', nextDividend: { status: '待公告' }, history: [], updatedAt: todayLocalISO() };
      }
      let mergedCount = 0;
      const existingEx = new Set((stock.dividendInfo.history || []).map((h) => h.exDate));

      if (fmRes.status === 'fulfilled' && fmRes.value && Array.isArray(fmRes.value.data)) {
        for (const row of fmRes.value.data) {
          const exDate = row.CashExDividendTradingDate || row.StockExDividendTradingDate || '';
          if (!exDate || existingEx.has(exDate)) continue;
          const cash = Number(row.CashEarningsDistribution || 0) + Number(row.CashStatutorySurplus || 0);
          const stk = Number(row.StockEarningsDistribution || 0) + Number(row.StockStatutorySurplus || 0);
          if (cash > 0 || stk > 0) {
            stock.dividendInfo.history.push({
              period: row.year || exDate.slice(0, 4),
              exDate,
              payDate: row.CashDividendPaymentDate || '',
              cash: Math.round(cash * 1000) / 1000,
              stock: Math.round(stk * 1000) / 1000,
            });
            existingEx.add(exDate);
            mergedCount++;
          }
        }
      }

      if (twseRes.status === 'fulfilled' && Array.isArray(twseRes.value.data)) {
        const match = twseRes.value.data.find((r) => String(r.Code || '').trim() === targetCode);
        if (match && match.Date) {
          const rawD = String(match.Date).trim();
          let exIso = rawD;
          if (/^\d{7}$/.test(rawD)) {
            const yr = parseInt(rawD.slice(0, 3), 10) + 1911;
            exIso = `${yr}-${rawD.slice(3, 5)}-${rawD.slice(5, 7)}`;
          }
          const cash = parseFloat(match.CashDividend || 0) || 0;
          stock.dividendInfo.nextDividend = {
            exDate: exIso,
            payDate: stock.dividendInfo.nextDividend?.payDate || null,
            cashDividend: cash,
            stockDividend: parseFloat(match.StockDividend || 0) || 0,
            status: '已公告',
            note: '同步自 TWSE 除權除息預告表',
          };
        }
      }

      stock.dividendInfo.updatedAt = todayLocalISO();
      ctx.saveState('同步個股配股配息', `${targetCode} ${targetName} 新增 ${mergedCount} 筆歷史股利`);
      ctx.recomputeAndRenderAll();
      showToast(`${targetCode} ${targetName} 股利同步完成（新增 ${mergedCount} 筆歷史紀錄）`, 'success');
    } catch (_) {
      showToast(`${targetCode} ${targetName} 線上同步股利失敗（可能受網路或 CORS 限制），請使用下方表單手動維護。`, 'warn');
    } finally {
      syncDivRunning.delete(targetCode);
      if (uiState.drawerCode === targetCode && uiState.drawerTab === 'dividend') {
        const btn = document.getElementById('btnSyncStockDividends');
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔄 線上同步配股配息';
        }
      }
    }
  }

  function bindDrawerEvents() {
    const { uiState, showToast } = ctx;

    document.getElementById('btnCloseDrawer').addEventListener('click', closeDrawer);
    document.getElementById('drawerBackdrop').addEventListener('click', closeDrawer);
    document.querySelectorAll('.drawer-tab').forEach((btn) =>
      btn.addEventListener('click', () => switchDrawerTab(btn.dataset.drawerTab))
    );
    document.getElementById('drawerCategoryInput').addEventListener('change', (e) => {
      const appData = ctx.getAppData();
      const st = appData.stocks.find((s) => s.code === uiState.drawerCode);
      const val = e.target.value.trim();
      if (st && val) {
        st.category = val;
        ctx.saveState('修改標的分類', `${st.code} ${st.name} 分類改為「${val}」`);
        ctx.recomputeAndRenderAll();
        showToast(`已更新 ${st.code} 分類為「${val}」`, 'success');
      }
    });
    document.getElementById('btnCancelEditTx').addEventListener('click', () =>
      document.getElementById('drawerEditTxWrap').classList.add('hidden')
    );
    document.getElementById('editTxType')?.addEventListener('change', (e) => {
      syncEditTxFormMode(e.target.value);
    });
    const syncDivEditNet = () => {
      if (document.getElementById('editTxType')?.value !== '配息') return;
      const gross = parseFloat(document.getElementById('editTxDividend')?.value) || 0;
      const wf = parseFloat(document.getElementById('editTxFee')?.value) || 0;
      const incTax = parseFloat(document.getElementById('editTxTax')?.value) || 0;
      const netEl = document.getElementById('editTxNet');
      if (netEl) netEl.value = Math.max(0, gross - incTax - wf);
    };
    ['editTxDividend', 'editTxFee', 'editTxTax'].forEach((id) => {
      document.getElementById(id)?.addEventListener('input', syncDivEditNet);
    });
    document.getElementById('btnSaveEditTx').addEventListener('click', () => {
      const appData = ctx.getAppData();
      const id = document.getElementById('editTxId').value;
      const tx = appData.transactions.find((t) => t.id === id);
      if (!tx) return;
      const nextDate = document.getElementById('editTxDate').value;
      const nextType = document.getElementById('editTxType').value;
      const nextPrice = parseFloat(document.getElementById('editTxPrice').value);
      const nextShares = parseFloat(document.getElementById('editTxShares').value) || 0;
      const nextFee = Math.max(0, parseFloat(document.getElementById('editTxFee').value) || 0);
      const nextTax = Math.max(0, parseFloat(document.getElementById('editTxTax').value) || 0);
      const nextNet = parseFloat(document.getElementById('editTxNet').value) || 0;

      if (PRICE_TX_TYPES.has(nextType)) {
        if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
          showToast('成交價格必須大於 0', 'error');
          document.getElementById('editTxPrice')?.focus();
          return;
        }
        if (!Number.isFinite(nextShares) || nextShares <= 0) {
          showToast('股數必須大於 0', 'error');
          document.getElementById('editTxShares')?.focus();
          return;
        }
        tx.price = nextPrice;
        tx.shares = nextShares;
        tx.fee = nextFee;
        tx.tax = nextTax;
        tx.dividend = 0;
        tx.incomeTax = 0;
        tx.wireFee = 0;
        tx.netCashflow = nextNet;
      } else if (nextType === '配息') {
        tx.price = 0;
        tx.shares = 0;
        tx.fee = 0;
        tx.tax = 0;
        tx.dividend = Math.max(0, parseFloat(document.getElementById('editTxDividend')?.value) || 0);
        tx.wireFee = nextFee;
        tx.incomeTax = nextTax;
        tx.netCashflow = nextNet;
      } else {
        if (nextType === '配股' && (!Number.isFinite(nextShares) || nextShares <= 0)) {
          showToast('配股股數必須大於 0', 'error');
          document.getElementById('editTxShares')?.focus();
          return;
        }
        tx.price = 0;
        tx.shares = nextShares;
        tx.fee = nextFee;
        tx.tax = nextTax;
        tx.dividend = 0;
        tx.incomeTax = 0;
        tx.wireFee = 0;
        tx.netCashflow = nextNet;
      }

      tx.date = nextDate;
      tx.type = nextType;
      const mlRaw = document.getElementById('editTxMarginLoan')?.value ?? '';
      const smRaw = document.getElementById('editTxShortMargin')?.value ?? '';
      const scRaw = document.getElementById('editTxShortCollateral')?.value ?? '';
      const itRaw = document.getElementById('editTxInterest')?.value ?? '';
      if (mlRaw !== '') tx.marginLoan = parseFloat(mlRaw) || 0;
      if (smRaw !== '') tx.shortMargin = parseFloat(smRaw) || 0;
      if (scRaw !== '') tx.shortCollateral = parseFloat(scRaw) || 0;
      if (itRaw !== '') tx.interest = parseFloat(itRaw) || 0;
      document.getElementById('drawerEditTxWrap').classList.add('hidden');
      ctx.saveState('編輯交易明細', `${tx.code} ${tx.name} (${tx.date} ${tx.type})`);
      ctx.recomputeAndRenderAll();
      showToast('已更新交易明細並重算指標', 'success');
    });

    // Drawer Dividend tab events
    document.getElementById('btnToggleEditNextDiv').addEventListener('click', () => {
      document.getElementById('formEditNextDiv').classList.toggle('hidden');
    });
    document.getElementById('btnCancelNextDiv').addEventListener('click', () => {
      document.getElementById('formEditNextDiv').classList.add('hidden');
    });
    document.getElementById('formEditNextDiv').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const st = appData.stocks.find((s) => s.code === uiState.drawerCode);
      if (!st) return;
      if (!st.dividendInfo) st.dividendInfo = { frequency: '年配', nextDividend: {}, history: [], updatedAt: todayLocalISO() };
      st.dividendInfo.frequency = document.getElementById('nextDivFreq').value.trim() || '年配';
      const cashRaw = document.getElementById('nextDivCash').value.trim();
      const stkRaw = document.getElementById('nextDivStock').value.trim();
      st.dividendInfo.nextDividend = {
        exDate: document.getElementById('nextDivExDate').value || null,
        payDate: document.getElementById('nextDivPayDate').value || null,
        cashDividend: cashRaw === '' ? null : parseFloat(cashRaw),
        stockDividend: stkRaw === '' ? 0 : parseFloat(stkRaw),
        status: document.getElementById('nextDivStatus').value,
        note: document.getElementById('nextDivNoteInput').value.trim(),
      };
      st.dividendInfo.updatedAt = todayLocalISO();
      document.getElementById('formEditNextDiv').classList.add('hidden');
      ctx.saveState('更新下次除權息預告', `${st.code} ${st.name} (${st.dividendInfo.nextDividend.status})`);
      ctx.recomputeAndRenderAll();
      showToast('已更新下次除權息預告！', 'success');
    });
    document.getElementById('formAddDivHistory').addEventListener('submit', (e) => {
      e.preventDefault();
      const appData = ctx.getAppData();
      const st = appData.stocks.find((s) => s.code === uiState.drawerCode);
      if (!st) return;
      if (!st.dividendInfo) st.dividendInfo = { frequency: '年配', nextDividend: { status: '待公告' }, history: [], updatedAt: todayLocalISO() };
      st.dividendInfo.history.push({
        period: document.getElementById('addDivPeriod').value.trim(),
        exDate: document.getElementById('addDivExDate').value,
        payDate: document.getElementById('addDivPayDate').value || '',
        cash: parseFloat(document.getElementById('addDivCash').value) || 0,
        stock: parseFloat(document.getElementById('addDivStock').value) || 0,
      });
      st.dividendInfo.updatedAt = todayLocalISO();
      document.getElementById('addDivPeriod').value = '';
      document.getElementById('addDivCash').value = '';
      document.getElementById('addDivStock').value = '0';
      ctx.saveState('新增公開歷史股利', `${st.code} ${st.name} 新增股利紀錄`);
      ctx.recomputeAndRenderAll();
      showToast('已新增公開歷史配股配息紀錄！', 'success');
    });
    document.getElementById('btnSyncStockDividends').addEventListener('click', () => {
      const appData = ctx.getAppData();
      const st = appData.stocks.find((s) => s.code === uiState.drawerCode);
      if (st) syncStockDividendsFromWeb(st);
    });
    document.getElementById('btnOpenDivInferFromDrawer')?.addEventListener('click', () => {
      if (uiState.drawerCode && ctx.openDividendInferModal) {
        ctx.openDividendInferModal(uiState.drawerCode);
      }
    });
  }

  return {
    openDrawer,
    closeDrawer,
    switchDrawerTab,
    renderDrawerContent,
    renderDrawerDividendTab,
    syncStockDividendsFromWeb,
    bindDrawerEvents,
  };
}
