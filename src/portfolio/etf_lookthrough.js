import { escapeHtml, todayLocalISO } from '../shared/format.js';
import { lookupStockByCode, lookupStockByName } from '../shared/tw_stocks_dict.js';

export function isEtfHoldingItem(item) {
  if (!item) return false;
  const cat = String(item.category || '').trim().toUpperCase();
  const code = String(item.code || '').trim().toUpperCase();
  return cat === 'ETF' || code.startsWith('00');
}

function normalizeHoldingRow(row) {
  if (!row) return null;
  const code = String(row.code || '').trim().toUpperCase();
  const weight = Number(row.weight);
  if (!code || !Number.isFinite(weight) || weight <= 0) return null;
  let name = String(row.name || '').trim();
  if (!name) {
    const hit = lookupStockByCode(code);
    name = hit ? hit.name : code;
  }
  return { code, name, weight: Math.round(weight * 1000) / 1000 };
}

export function getEffectiveEtfHoldings(etfCode, customMap = {}) {
  const code = String(etfCode || '').trim().toUpperCase();
  if (!code) return null;
  const custom = customMap && typeof customMap === 'object' ? customMap[code] : null;
  if (custom && Array.isArray(custom.holdings) && custom.holdings.length > 0) {
    const holdings = custom.holdings.map(normalizeHoldingRow).filter(Boolean);
    if (holdings.length > 0) {
      return {
        source: 'custom',
        updatedAt: String(custom.updatedAt || ''),
        holdings,
      };
    }
  }
  return null;
}

const SYMBOL_CODE_RE = /^(?:[0-9]{4,6}[A-Z]?|[A-Z]{1,5}(?:\.[A-Z]{1,2})?)$/;

function parseWeightToken(token) {
  const raw = String(token || '').trim().replace(/,/g, '');
  if (!raw) return NaN;
  const hasPct = raw.endsWith('%');
  const numStr = hasPct ? raw.slice(0, -1).trim() : raw;
  if (!/^\d+(?:\.\d+)?$/.test(numStr)) return NaN;
  const val = parseFloat(numStr);
  if (!Number.isFinite(val) || val <= 0 || val > 100) return NaN;
  return val;
}

function splitRowTokens(line) {
  if (line.includes('\t')) {
    return line.split('\t').map((s) => s.trim()).filter(Boolean);
  }
  if (line.includes(',')) {
    return line.split(',').map((s) => s.trim().replace(/^"|"$/g, '')).filter(Boolean);
  }
  return line.split(/\s+/).map((s) => s.trim()).filter(Boolean);
}

export function parseEtfHoldingsText(rawText) {
  const lines = String(rawText || '').replace(/\r/g, '').split('\n');
  const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
  const merged = new Map();
  let skippedLines = 0;
  const NEXT_CODE_ROW_RE = /^(?:[0-9]{4,6}[A-Z]?|[A-Z]{1,5}(?:\.[A-Z]{1,2})?)[\t,\s]+/i;
  const HEADER_WORD_RE = /代號|代碼|成分股|標的|名稱|權重|持股比例|投資比例|股數|權值/;
  const US_STOP_WORDS_RE = /^(TW|OTC|ETF|ADR|KY|DR|USD|TWD|INC|LTD|CORP|PLC|CO|NV|SA|AG|SE)$/i;
  const CODE_STOP_WORDS_RE = /^(TW|OTC|ETF|USD|TWD|NO|CODE|NAME|QTY)$/i;
  const METRIC_CELL_RE = /^(?:[+-]?[\d,.]+%?|--|-|N\/A)$/i;
  const PCT_TOKEN_RE = /^\d+(?:\.\d+)?%$/;

  const isStandaloneCode = (s) =>
    !s.includes('\t') &&
    !s.includes(',') &&
    !/\s/.test(s) &&
    SYMBOL_CODE_RE.test(s.toUpperCase()) &&
    !CODE_STOP_WORDS_RE.test(s.toUpperCase());

  const isStandaloneName = (s) =>
    !s.includes('\t') &&
    !s.includes(',') &&
    !s.includes('%') &&
    !/^[+\d,.%-]+$/.test(s) &&
    !/[(（][A-Za-z0-9.]{1,8}[)）]/.test(s) &&
    !HEADER_WORD_RE.test(s) &&
    !SYMBOL_CODE_RE.test(s.toUpperCase()) &&
    !splitRowTokens(s).some((t) => /^\d+(?:\.\d+)?$/.test(t.replace(/,/g, '')));

  const isNumericMetricsRow = (s) => {
    const toks = splitRowTokens(s);
    if (toks.length < 2) return false;
    if (!toks.every((t) => METRIC_CELL_RE.test(t))) return false;
    if (toks.some((t) => PCT_TOKEN_RE.test(t.replace(/,/g, '')))) return true;
    return toks.length >= 3 && toks.some((t) => Number.isFinite(parseWeightToken(t)));
  };

  // 預整併多行一筆格式（如玩股網實測：股名 \n 代號 \n 數據列）
  const entries = [];
  for (let i = 0; i < nonEmptyLines.length; i++) {
    const cur = nonEmptyLines[i];
    const next = i + 1 < nonEmptyLines.length ? nonEmptyLines[i + 1] : '';
    const next2 = i + 2 < nonEmptyLines.length ? nonEmptyLines[i + 2] : '';

    if (next && next2 && isStandaloneName(cur) && isStandaloneCode(next) && isNumericMetricsRow(next2)) {
      entries.push({ line: next2, presetCode: next.toUpperCase(), presetName: cur });
      i += 2;
      continue;
    }
    if (next && isStandaloneCode(cur) && isNumericMetricsRow(next)) {
      entries.push({ line: next, presetCode: cur.toUpperCase(), presetName: '' });
      i += 1;
      continue;
    }
    if (next && isStandaloneName(cur) && NEXT_CODE_ROW_RE.test(next)) {
      entries.push({ line: next, presetCode: '', presetName: cur });
      i += 1;
      continue;
    }
    entries.push({ line: cur, presetCode: '', presetName: '' });
  }

  for (const entry of entries) {
    const { line, presetCode, presetName } = entry;

    // 先處理「名稱(代號) 權重%」格式
    if (!presetCode) {
      const parenMatch = /^(.+?)[(（]([A-Za-z0-9.]{1,8})[)）][\s,\t]+(\d+(?:\.\d+)?)\s*%?$/.exec(line);
      if (parenMatch) {
        const name = parenMatch[1].trim();
        const code = parenMatch[2].trim().toUpperCase();
        const weight = parseFloat(parenMatch[3]);
        if (SYMBOL_CODE_RE.test(code) && Number.isFinite(weight) && weight > 0 && weight <= 100) {
          const prev = merged.get(code);
          if (prev) prev.weight = Math.round((prev.weight + weight) * 1000) / 1000;
          else merged.set(code, { code, name: name || code, weight: Math.round(weight * 1000) / 1000 });
          continue;
        }
      }
    }

    // 分隔欄位：優先 TSV，次之 CSV，否則以多空白／空白拆解
    const tokens = splitRowTokens(line);

    if (tokens.length < 2) {
      skippedLines++;
      continue;
    }

    // 略過明顯的標題列
    if (!presetCode) {
      const joined = tokens.join(' ');
      const hasHeaderWord = HEADER_WORD_RE.test(joined);
      const hasPctToken = tokens.some((t) => PCT_TOKEN_RE.test(t.replace(/,/g, '')));
      if (hasHeaderWord && !hasPctToken) {
        skippedLines++;
        continue;
      }
    }

    // 先支援單一儲存格內的複合格式：「台積電(2330)」、「2330 台積電」、「台積電 2330」、「台積電2330」、「輝達 NVDA」
    let code = presetCode || '';
    let nameFromCell = presetCode ? presetName : '';
    let codeIdx = -1;
    if (!presetCode) {
      for (let i = 0; i < tokens.length; i++) {
        const tok = tokens[i];
        const cellParen = /^(.+?)[(（]([A-Za-z0-9.]{1,8})[)）]$/.exec(tok);
        if (cellParen && SYMBOL_CODE_RE.test(cellParen[2].toUpperCase())) {
          nameFromCell = cellParen[1].trim();
          code = cellParen[2].toUpperCase();
          codeIdx = i;
          break;
        }
        const cellPair = /^([0-9]{4,6}[A-Z]?)\s+(.+)$/.exec(tok);
        if (cellPair) {
          code = cellPair[1].toUpperCase();
          nameFromCell = cellPair[2].trim();
          codeIdx = i;
          break;
        }
        const cellNameTwCode = /^(.+?)\s+([0-9]{4,6}[A-Z]?)$/.exec(tok);
        if (cellNameTwCode && !/^\d+$/.test(cellNameTwCode[1].trim())) {
          nameFromCell = cellNameTwCode[1].trim();
          code = cellNameTwCode[2].toUpperCase();
          codeIdx = i;
          break;
        }
        const cellNoSpaceTwCode = /^([\u4e00-\u9fff].*?)([0-9]{4,6}[A-Z]?)$/.exec(tok);
        if (cellNoSpaceTwCode && cellNoSpaceTwCode[1].trim()) {
          nameFromCell = cellNoSpaceTwCode[1].trim();
          code = cellNoSpaceTwCode[2].toUpperCase();
          codeIdx = i;
          break;
        }
        const cellNameUsCode = /^(.+?)\s+([A-Z]{2,5}(?:\.[A-Z]{1,2})?)$/.exec(tok);
        if (
          cellNameUsCode &&
          !/^\d+$/.test(cellNameUsCode[1].trim()) &&
          !US_STOP_WORDS_RE.test(cellNameUsCode[2])
        ) {
          nameFromCell = cellNameUsCode[1].trim();
          code = cellNameUsCode[2].toUpperCase();
          codeIdx = i;
          break;
        }
      }

      // 尋找股票代號（跳過純 1~2 位序號）
      if (codeIdx === -1) {
        for (let i = 0; i < tokens.length; i++) {
          const tok = tokens[i].toUpperCase();
          if (i === 0 && /^\d{1,2}$/.test(tok) && tokens.length >= 3) continue;
          if (/^\d{4,6}[A-Z]?$/.test(tok)) {
            codeIdx = i;
            code = tok;
            break;
          }
          if (codeIdx === -1 && /^[A-Z]{1,5}(?:\.[A-Z]{1,2})?$/.test(tok) && !CODE_STOP_WORDS_RE.test(tok)) {
            codeIdx = i;
            code = tok;
          }
        }
      }
    }

    // 尋找權重欄位：優先帶 % 的數字，否則取 (0, 100] 範圍且排除股數/序號（有小數者優先）
    let weightIdx = -1;
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (i === codeIdx) continue;
      if (PCT_TOKEN_RE.test(tokens[i].replace(/,/g, ''))) {
        const w = parseWeightToken(tokens[i]);
        if (Number.isFinite(w)) {
          weightIdx = i;
          break;
        }
      }
    }
    if (weightIdx === -1) {
      let intFallbackIdx = -1;
      for (let i = tokens.length - 1; i >= 0; i--) {
        if (i === codeIdx) continue;
        const cleanTok = tokens[i].replace(/,/g, '');
        if (/^\d+$/.test(cleanTok) && parseInt(cleanTok, 10) > 100) continue;
        if (i === 0 && /^\d{1,2}$/.test(cleanTok) && tokens.length >= 3) continue;
        const w = parseWeightToken(tokens[i]);
        if (!Number.isFinite(w)) continue;
        if (cleanTok.includes('.')) {
          weightIdx = i;
          break;
        }
        if (intFallbackIdx === -1) intFallbackIdx = i;
      }
      if (weightIdx === -1) weightIdx = intFallbackIdx;
    }

    if (weightIdx === -1) {
      skippedLines++;
      continue;
    }

    // 名稱取非代號、非權重、非純數字/股數欄位
    let name = nameFromCell;
    if (!name && !presetCode) {
      for (let i = 0; i < tokens.length; i++) {
        if (i === codeIdx || i === weightIdx) continue;
        if (i === 0 && /^\d{1,2}$/.test(tokens[i])) continue;
        const t = tokens[i];
        if (/^[+\d,.%-]+$/.test(t)) continue;
        name = t;
        break;
      }
    }

    // 玩股網等複製時若股名與代號拆成兩行，補回前一行暫存的股名
    if (!name && codeIdx === 0 && presetName) {
      name = presetName;
    }

    // 若整列無明確代號（如 MoneyDJ 只顯示「股票名稱 投資比例(%) 股數」），嘗試用名稱反查字典
    if (!code && name) {
      const hitByName = lookupStockByName(name);
      if (hitByName && hitByName.code) {
        code = hitByName.code;
        name = hitByName.name || name;
      }
    }

    if (!code) {
      skippedLines++;
      continue;
    }

    const weight = parseWeightToken(tokens[weightIdx]);
    if (!name) {
      const hit = lookupStockByCode(code);
      name = hit ? hit.name : code;
    }

    const prev = merged.get(code);
    if (prev) {
      prev.weight = Math.round((prev.weight + weight) * 1000) / 1000;
      if (prev.name === prev.code && name !== code) prev.name = name;
    } else {
      merged.set(code, { code, name, weight: Math.round(weight * 1000) / 1000 });
    }
  }

  const holdings = Array.from(merged.values()).sort((a, b) => b.weight - a.weight);
  const totalWeight = Math.round(holdings.reduce((s, h) => s + h.weight, 0) * 100) / 100;
  return { holdings, totalWeight, skippedLines };
}

export function computeLookthroughExposure(holdings, customEtfHoldings = {}, threshold = 0.25) {
  const valid = (holdings || []).filter((h) => h && Number(h.marketValue) > 0);
  const totalStockValue = valid.reduce((s, h) => s + Number(h.marketValue), 0);
  if (totalStockValue <= 0) {
    return {
      totalStockValue: 0,
      entries: [],
      heavyItems: [],
      pieItems: [],
      expandedEtfs: [],
      unexpandedEtfs: [],
      otherResidualValue: 0,
    };
  }

  const exposureMap = new Map();
  const expandedEtfs = [];
  const unexpandedEtfs = [];
  let otherResidualValue = 0;

  const ensureEntry = (code, name) => {
    const key = String(code || '').trim().toUpperCase();
    if (!exposureMap.has(key)) {
      exposureMap.set(key, {
        code: key,
        name: String(name || key).trim() || key,
        directValue: 0,
        etfValue: 0,
        totalValue: 0,
        pct: 0,
        directPct: 0,
        etfPct: 0,
        sources: [],
        isUnexpandedEtf: false,
      });
    }
    return exposureMap.get(key);
  };

  for (const h of valid) {
    const mv = Number(h.marketValue) || 0;
    const code = String(h.code || '').trim().toUpperCase();
    const isEtf = isEtfHoldingItem(h);
    const etfInfo = isEtf ? getEffectiveEtfHoldings(code, customEtfHoldings) : null;

    if (isEtf && etfInfo && etfInfo.holdings.length > 0) {
      const rawSumW = etfInfo.holdings.reduce((s, c) => s + c.weight, 0);
      const scale = rawSumW > 100 ? 100 / rawSumW : 1;
      let coveredW = 0;

      for (const comp of etfInfo.holdings) {
        const effW = comp.weight * scale;
        coveredW += effW;
        const val = mv * (effW / 100);
        if (val <= 0) continue;
        const e = ensureEntry(comp.code, comp.name);
        if (e.name === e.code && comp.name && comp.name !== comp.code) e.name = comp.name;
        e.etfValue += val;
        e.totalValue += val;
        e.sources.push({
          etfCode: code,
          etfName: h.name || code,
          weightPct: effW,
          value: val,
          pctOfTotal: val / totalStockValue,
        });
      }

      const residualW = Math.max(0, 100 - coveredW);
      otherResidualValue += mv * (residualW / 100);
      expandedEtfs.push({
        code,
        name: h.name || code,
        marketValue: mv,
        source: etfInfo.source,
        updatedAt: etfInfo.updatedAt,
        coveredWeight: Math.round(coveredW * 100) / 100,
        count: etfInfo.holdings.length,
      });
    } else {
      const e = ensureEntry(code, h.name || code);
      e.directValue += mv;
      e.totalValue += mv;
      if (isEtf) {
        e.isUnexpandedEtf = true;
        unexpandedEtfs.push({ code, name: h.name || code, marketValue: mv });
      }
    }
  }

  const entries = Array.from(exposureMap.values())
    .map((e) => ({
      ...e,
      pct: e.totalValue / totalStockValue,
      directPct: e.directValue / totalStockValue,
      etfPct: e.etfValue / totalStockValue,
      sources: e.sources.sort((a, b) => b.value - a.value),
    }))
    .sort((a, b) => b.totalValue - a.totalValue);

  const heavyItems = entries.filter((e) => e.pct > threshold);

  // 圓餅圖最多保留前 12 大且佔比 >= 1% 的底層標的，其餘與 ETF 未涵蓋成分合併
  const pieItems = [];
  let otherPieValue = otherResidualValue;
  entries.forEach((e, idx) => {
    if (idx < 12 && e.pct >= 0.01) {
      pieItems.push({
        code: e.code,
        label: e.name && e.name !== e.code ? `${e.code} ${e.name}` : e.code,
        value: e.totalValue,
        directValue: e.directValue,
        etfValue: e.etfValue,
        sources: e.sources,
        isUnexpandedEtf: e.isUnexpandedEtf,
        isOther: false,
      });
    } else {
      otherPieValue += e.totalValue;
    }
  });
  if (otherPieValue > 0.5) {
    pieItems.push({
      code: '__OTHER__',
      label: '其他分散成分股',
      value: otherPieValue,
      directValue: 0,
      etfValue: otherPieValue,
      sources: [],
      isOther: true,
    });
  }

  return {
    totalStockValue,
    entries,
    heavyItems,
    pieItems,
    expandedEtfs,
    unexpandedEtfs,
    otherResidualValue,
  };
}

export function createEtfWeightsController(ctx) {
  let activeCode = '';
  let draftRows = [];

  function getHeldEtfs() {
    const summary = ctx.getLatestSummary();
    const list = (summary && summary.stockMetrics) || [];
    return list
      .filter((m) => (m.hasPosition || m.shares > 0) && m.marketValue > 0 && isEtfHoldingItem(m))
      .sort((a, b) => b.marketValue - a.marketValue);
  }

  function getAllSelectableEtfs() {
    const appData = ctx.getAppData();
    const customMap = (appData && appData.etfHoldings) || {};
    const held = getHeldEtfs();
    const seen = new Set();
    const opts = [];

    for (const h of held) {
      const code = String(h.code || '').toUpperCase();
      seen.add(code);
      const info = getEffectiveEtfHoldings(code, customMap);
      const tag = info ? '已設定' : '未設定';
      opts.push({ code, name: h.name || code, tag, held: true });
    }
    for (const code of Object.keys(customMap)) {
      const up = code.toUpperCase();
      if (seen.has(up)) continue;
      seen.add(up);
      const hit = lookupStockByCode(up);
      opts.push({ code: up, name: hit ? hit.name : up, tag: '已設定', held: false });
    }
    return opts;
  }

  function updateSummaryStatus() {
    const appData = ctx.getAppData();
    const customMap = (appData && appData.etfHoldings) || {};
    const info = getEffectiveEtfHoldings(activeCode, customMap);
    const metaEl = document.getElementById('etfWeightsMeta');
    const sumEl = document.getElementById('etfWeightsSum');
    const btnClear = document.getElementById('btnEtfWeightsClear');

    const totalW = Math.round(draftRows.reduce((s, r) => s + (Number(r.weight) || 0), 0) * 100) / 100;
    if (sumEl) {
      const warn = totalW > 100.05 ? '（超過 100%，計算時將自動等比縮放）' : totalW < 100 ? `（其餘 ${(100 - totalW).toFixed(2)}% 視為分散成分股）` : '';
      sumEl.textContent = `目前權重合計：${totalW.toFixed(2)}%${warn}`;
      sumEl.className = `text-[11px] tabular-nums ${totalW > 100.05 ? 'text-amber-400' : 'text-slate-400'}`;
    }

    if (metaEl) {
      if (!activeCode) {
        metaEl.textContent = '請選擇或輸入 ETF 代號';
      } else if (info && info.source === 'custom') {
        metaEl.textContent = `${activeCode}｜已設定 ${info.holdings.length} 檔成分股（更新：${info.updatedAt || '--'}，存於本機金庫）`;
      } else {
        metaEl.textContent = `${activeCode}｜尚未設定成分股比例（點「玩股網成分股（推薦）」或「MoneyDJ（備援）」複製表格貼上，未設定時維持單檔計算）`;
      }
    }

    if (btnClear) btnClear.classList.toggle('hidden', !(customMap && customMap[activeCode]));
  }

  function renderDraftRows() {
    const tbody = document.getElementById('etfWeightsTableBody');
    if (!tbody) return;
    if (!draftRows.length) {
      tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400">尚無成分股明細，請點「+ 新增一列」或貼上表格文字解析帶入。</td></tr>`;
      updateSummaryStatus();
      return;
    }

    tbody.innerHTML = draftRows
      .map(
        (r, idx) => `
      <tr>
        <td class="py-1.5 px-1.5">
          <input type="text" data-etf-row-code="${idx}" value="${escapeHtml(r.code || '')}" placeholder="例：2330"
            class="w-24 rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono uppercase" />
        </td>
        <td class="py-1.5 px-1.5">
          <input type="text" data-etf-row-name="${idx}" value="${escapeHtml(r.name || '')}" placeholder="股名"
            class="w-full min-w-[100px] rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
        </td>
        <td class="py-1.5 px-1.5 text-right">
          <input type="number" step="0.01" min="0" max="100" data-etf-row-weight="${idx}" value="${r.weight ?? ''}" placeholder="0.00"
            class="w-24 text-right rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" />
        </td>
        <td class="py-1.5 px-1.5 text-right">
          <button type="button" data-etf-row-del="${idx}" class="text-rose-500 hover:underline text-xs">刪除</button>
        </td>
      </tr>`
      )
      .join('');

    tbody.querySelectorAll('[data-etf-row-code]').forEach((inp) => {
      inp.addEventListener('change', (e) => {
        const i = Number(e.target.dataset.etfRowCode);
        const code = e.target.value.trim().toUpperCase();
        if (!draftRows[i]) return;
        draftRows[i].code = code;
        e.target.value = code;
        if (!draftRows[i].name || draftRows[i].name === draftRows[i].code) {
          const hit = lookupStockByCode(code);
          if (hit) {
            draftRows[i].name = hit.name;
            const nameInp = tbody.querySelector(`[data-etf-row-name="${i}"]`);
            if (nameInp) nameInp.value = hit.name;
          }
        }
      });
    });
    tbody.querySelectorAll('[data-etf-row-name]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const i = Number(e.target.dataset.etfRowName);
        if (draftRows[i]) draftRows[i].name = e.target.value;
      });
    });
    tbody.querySelectorAll('[data-etf-row-weight]').forEach((inp) => {
      inp.addEventListener('input', (e) => {
        const i = Number(e.target.dataset.etfRowWeight);
        if (draftRows[i]) draftRows[i].weight = parseFloat(e.target.value) || 0;
        updateSummaryStatus();
      });
    });
    tbody.querySelectorAll('[data-etf-row-del]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const i = Number(e.target.dataset.etfRowDel);
        draftRows.splice(i, 1);
        renderDraftRows();
      });
    });

    updateSummaryStatus();
  }

  function updateExternalLinks(code) {
    const safeCode = String(code || '0050').trim().toUpperCase() || '0050';
    const dj = document.getElementById('linkEtfMoneyDj');
    if (dj) dj.href = `https://www.moneydj.com/ETF/X/Basic/Basic0007a.xdjhtm?etfid=${encodeURIComponent(safeCode)}.TW`;
    const wg = document.getElementById('linkEtfWantGoo');
    if (wg) wg.href = `https://www.wantgoo.com/stock/etf/${encodeURIComponent(safeCode.toLowerCase())}/constituent`;
  }

  function applyParsedText(raw) {
    const msgEl = document.getElementById('etfWeightsParseMsg');
    const res = parseEtfHoldingsText(raw);
    if (!res.holdings.length) {
      if (msgEl) {
        msgEl.textContent = '未能辨識出有效的成分股列，請確認格式如「2330 台積電 56.2%」或從玩股網（推薦）／MoneyDJ（備援）／投信表格貼上。';
        msgEl.className = 'text-[11px] text-amber-400';
      }
      return;
    }
    draftRows = res.holdings.map((h) => ({ ...h }));
    renderDraftRows();
    if (msgEl) {
      msgEl.textContent = `已解析 ${res.holdings.length} 檔成分股（權重合計 ${res.totalWeight.toFixed(2)}%${res.skippedLines ? `，略過 ${res.skippedLines} 列` : ''}），請核對後按「儲存至金庫」。`;
      msgEl.className = 'text-[11px] text-emerald-400';
    }
  }

  function loadCode(code) {
    activeCode = String(code || '').trim().toUpperCase();
    const sel = document.getElementById('etfWeightsSelect');
    const customInp = document.getElementById('etfWeightsCodeInput');
    if (sel && Array.from(sel.options).some((o) => o.value === activeCode)) sel.value = activeCode;
    if (customInp) customInp.value = activeCode;
    updateExternalLinks(activeCode);

    const appData = ctx.getAppData();
    const info = getEffectiveEtfHoldings(activeCode, (appData && appData.etfHoldings) || {});
    draftRows = info ? info.holdings.map((h) => ({ ...h })) : [];
    const pasteEl = document.getElementById('etfWeightsPasteInput');
    if (pasteEl) pasteEl.value = '';
    const msgEl = document.getElementById('etfWeightsParseMsg');
    if (msgEl) msgEl.textContent = '';
    renderDraftRows();
  }

  function openModal(preferredCode = '') {
    const modal = document.getElementById('etfWeightsModal');
    if (!modal) return;
    const sel = document.getElementById('etfWeightsSelect');
    const opts = getAllSelectableEtfs();
    if (sel) {
      sel.innerHTML = opts.length
        ? opts
            .map((o) => `<option value="${escapeHtml(o.code)}">${escapeHtml(o.code)} ${escapeHtml(o.name)}（${o.held ? '持有・' : ''}${o.tag}）</option>`)
            .join('')
        : '<option value="">（尚無持有 ETF，請於右側輸入代號）</option>';
    }
    const target = preferredCode
      ? String(preferredCode).trim().toUpperCase()
      : opts[0]
      ? opts[0].code
      : '0050';
    loadCode(target);
    modal.classList.remove('hidden');
  }

  function closeModal() {
    document.getElementById('etfWeightsModal')?.classList.add('hidden');
  }

  function bindEvents() {
    document.getElementById('btnOpenEtfWeights')?.addEventListener('click', () => openModal(''));
    document.getElementById('btnCloseEtfWeightsModal')?.addEventListener('click', closeModal);
    document.getElementById('btnCancelEtfWeights')?.addEventListener('click', closeModal);

    document.getElementById('etfWeightsSelect')?.addEventListener('change', (e) => {
      if (e.target.value) loadCode(e.target.value);
    });
    document.getElementById('btnEtfWeightsLoadCode')?.addEventListener('click', () => {
      const code = document.getElementById('etfWeightsCodeInput')?.value.trim().toUpperCase();
      if (!code) return;
      loadCode(code);
    });
    document.getElementById('btnEtfWeightsAddRow')?.addEventListener('click', () => {
      draftRows.push({ code: '', name: '', weight: 0 });
      renderDraftRows();
    });

    document.getElementById('etfWeightsCodeInput')?.addEventListener('input', (e) => {
      const val = e.target.value.trim().toUpperCase();
      if (val) updateExternalLinks(val);
    });
    document.getElementById('btnEtfWeightsParse')?.addEventListener('click', () => {
      const raw = document.getElementById('etfWeightsPasteInput')?.value || '';
      applyParsedText(raw);
    });
    document.getElementById('btnEtfWeightsPasteClip')?.addEventListener('click', async () => {
      const msgEl = document.getElementById('etfWeightsParseMsg');
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          throw new Error('Clipboard API unavailable');
        }
        const text = await navigator.clipboard.readText();
        const pasteEl = document.getElementById('etfWeightsPasteInput');
        if (pasteEl) pasteEl.value = text || '';
        applyParsedText(text || '');
      } catch (_) {
        if (msgEl) {
          msgEl.textContent = '瀏覽器未允許直接讀取剪貼簿，請點進下方輸入欄按 Ctrl+V 貼上，再點「解析並帶入」。';
          msgEl.className = 'text-[11px] text-amber-400';
        }
        document.getElementById('etfWeightsPasteInput')?.focus();
      }
    });

    document.getElementById('btnEtfWeightsClear')?.addEventListener('click', () => {
      const appData = ctx.getAppData();
      if (!appData.etfHoldings || !appData.etfHoldings[activeCode]) return;
      delete appData.etfHoldings[activeCode];
      ctx.saveState('清除自訂 ETF 成分股比例');
      ctx.recomputeAndRenderAll();
      loadCode(activeCode);
      ctx.showToast(`已清除 ${activeCode} 的自訂成分股權重`, 'info');
    });

    document.getElementById('btnSaveEtfWeights')?.addEventListener('click', () => {
      const code = (document.getElementById('etfWeightsCodeInput')?.value || activeCode).trim().toUpperCase();
      if (!code) {
        ctx.showToast('請先指定 ETF 代號', 'error');
        return;
      }
      const cleaned = draftRows.map(normalizeHoldingRow).filter(Boolean);
      if (!cleaned.length) {
        ctx.showToast('請至少保留一筆權重大於 0 的成分股，或改按「清除自訂」。', 'error');
        return;
      }
      const appData = ctx.getAppData();
      if (!appData.etfHoldings || typeof appData.etfHoldings !== 'object') appData.etfHoldings = {};
      appData.etfHoldings[code] = {
        updatedAt: todayLocalISO(),
        holdings: cleaned.sort((a, b) => b.weight - a.weight),
      };
      ctx.saveState('更新 ETF 成分股比例');
      ctx.recomputeAndRenderAll();
      closeModal();
      ctx.showToast(`已儲存 ${code} 成分股比例（共 ${cleaned.length} 檔）至加密金庫！`, 'success');
    });

    // 集中度提醒區內的快捷「調整 ETF 權重」按鈕（事件委派）
    document.getElementById('concentrationWarning')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-open-etf-weights]');
      if (btn) openModal(btn.dataset.etfCode || '');
    });
  }

  return {
    openModal,
    closeModal,
    bindEvents,
  };
}
