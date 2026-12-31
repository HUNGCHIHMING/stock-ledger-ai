import { escapeHtml } from '../shared/format.js';
import { normalizeActionPlanText, sanitizeShareUrl } from './parser.js';

export { escapeHtml };

export function renderShareLinkBadgeHtml(shareUrl, label = '開啟原對話分享頁（互動圖表）') {
  let safeUrl = '';
  try {
    safeUrl = sanitizeShareUrl(shareUrl);
  } catch (_) {
    return '';
  }
  if (!safeUrl) return '';
  return `<a href="${escapeHtml(safeUrl)}" target="_blank" rel="noopener noreferrer" class="ai-share-link-btn">🔗 ${escapeHtml(label)} ↗</a>`;
}

export function renderGroundingSourcesHtml(sources, searchQueries = []) {
  const safeSources = (Array.isArray(sources) ? sources : []).filter(
    (s) => s && typeof s.url === 'string' && /^https?:\/\//i.test(s.url.trim())
  );
  if (safeSources.length === 0) return '';
  const qList = (Array.isArray(searchQueries) ? searchQueries : []).map((q) => String(q || '').trim()).filter(Boolean);
  const qLine = qList.length
    ? `<div class="text-[10px] text-slate-400">搜尋關鍵字：${qList.map((q) => `<code class="px-1 py-0.5 rounded bg-slate-800 text-sky-300 mx-0.5">${escapeHtml(q)}</code>`).join('')}</div>`
    : '';
  const chips = safeSources
    .map(
      (s) => `<a href="${escapeHtml(s.url.trim())}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-sky-300 transition">${escapeHtml(s.title || s.url)} ↗</a>`
    )
    .join('');
  return `
      <div class="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 space-y-2 text-[11px]">
        <div class="font-semibold text-sky-300">🌐 Google 連網引用來源（${safeSources.length}）</div>
        ${qLine}
        <div class="flex flex-wrap gap-1.5">${chips}</div>
      </div>
    `;
}

export function highlightInlineSemantics(escapedLine) {
  let s = escapedLine;
  s = s.replace(/\\\(([^()]+?(?:\([^()]*\)[^()]*?)*)\\\)/g, (_, inner) => {
    const formatted = formatLatexFormulaToText(inner);
    return `<span class="ai-report-inline-formula">${formatted}</span>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong class="font-bold text-white bg-slate-800/90 px-1 rounded">$1</strong>');
  s = s.replace(/`([^`]+)`/g, '<code class="px-1 py-0.5 rounded bg-slate-800 font-mono text-[11px] text-sky-400">$1</code>');
  s = s.replace(/(\+[0-9]+(?:\.[0-9]+)?(?:\s*%|(?:\s*ppt)|(?:\s*個百分點)|(?:\s*元)|(?:\s*倍)))/g, '<span class="rise-text font-semibold tabular-nums">$1</span>');
  s = s.replace(/([-−][0-9]+(?:\.[0-9]+)?(?:\s*%|(?:\s*ppt)|(?:\s*個百分點)|(?:\s*元)))/g, '<span class="fall-text font-semibold tabular-nums">$1</span>');
  s = s.replace(/((?:年增|季增|成長|調升|創高|創歷史新高)[^，。、；<]{0,6}\s*[0-9]+(?:\.[0-9]+)?%?)/g, '<span class="rise-text font-semibold">$1</span>');
  s = s.replace(/((?:年減|季減|下滑|衰退|承壓|下修|跌破)[^，。、；<]{0,6}\s*[0-9]+(?:\.[0-9]+)?%?)/g, '<span class="fall-text font-semibold">$1</span>');
  s = s.replace(/(?<!["=\-])(加碼|買進|強力買進|逢低佈局|偏多|三率正向擴張)(?![^<]*>)/g, '<span class="inline-block px-1.5 py-0.2 rounded text-[11px] font-semibold rise-bg border mx-0.5">$1</span>');
  s = s.replace(/(?<!["=\-])(減碼|停損|賣出|毛利率異常承壓警示|風險提示|高估值區間|謹慎|警戒)(?![^<]*>)/g, '<span class="inline-block px-1.5 py-0.2 rounded text-[11px] font-semibold bg-amber-500/15 text-amber-400 border border-amber-500/35 mx-0.5">$1</span>');
  s = s.replace(/(?<!["=\-])(續抱|持有(?!人|者|股|期間|成本|比例|比重|數量)|觀察|偏低估值區間|合理成長估值區間)(?![^<]*>)/g, '<span class="inline-block px-1.5 py-0.2 rounded text-[11px] font-semibold bg-sky-500/15 text-sky-400 border border-sky-500/30 mx-0.5">$1</span>');
  s = s.replace(/(?<!["=\-])(毛利率|營益率|淨利率|EPS|本益比|P\/E|ROE|ROA|自由現金流|目標價|停損價|殖利率|營收|TTM)(?![^<]*>)/g, '<span class="text-cyan-300 font-medium">$1</span>');
  return s;
}

export function headingToneClasses(title) {
  if (/短、中、長期|多週期/.test(title)) {
    return 'border-l-4 border-cyan-500 bg-cyan-500/10 text-cyan-300';
  }
  if (/風險|警訊|警示|停損|承壓|下修|隱憂|地雷/.test(title)) {
    return 'border-l-4 border-amber-500 bg-amber-500/10 text-amber-300';
  }
  if (/利多|催化|亮點|成長|動能|優勢|結論|摘要/.test(title)) {
    return 'border-l-4 border-rose-500 bg-rose-500/10 text-rose-300';
  }
  if (/操作|建議|策略|目標|估值|安全邊際/.test(title)) {
    return 'border-l-4 border-violet-500 bg-violet-500/10 text-violet-300';
  }
  return 'border-l-4 border-sky-500 bg-sky-500/10 text-sky-300';
}

const HORIZON_DISPLAY_DEFS = [
  { key: 'short', label: '短期', fallbackTf: '1~4週' },
  { key: 'medium', label: '中期', fallbackTf: '1~3個月' },
  { key: 'long', label: '長期', fallbackTf: '6~12個月+' },
];

export function renderHorizonsStripHtml(horizons, opts = {}) {
  if (!horizons || typeof horizons !== 'object') return '';
  const cards = [];
  for (const def of HORIZON_DISPLAY_DEFS) {
    const item = horizons[def.key];
    if (!item || typeof item !== 'object') continue;
    const bias = item.bias === 'bull' ? 'bull' : item.bias === 'bear' ? 'bear' : 'neutral';
    const badgeCls =
      bias === 'bull'
        ? 'rise-bg border'
        : bias === 'bear'
          ? 'fall-bg border'
          : 'bg-amber-500/15 text-amber-300 border border-amber-500/35';
    const badgeTxt = bias === 'bull' ? '偏多' : bias === 'bear' ? '偏空' : '中性';
    const tfTxt = item.timeframe || def.fallbackTf;
    const summary = String(item.summary || '--').trim();
    const keyLevel = String(item.keyLevel || '').trim();
    cards.push(
      `<div class="horizon-card">
        <div class="horizon-card-head">
          <span class="horizon-card-title">${escapeHtml(def.label)}<span class="horizon-card-tf">（${escapeHtml(tfTxt)}）</span></span>
          <span class="text-[10px] px-1.5 py-0.5 rounded font-semibold ${badgeCls}">${badgeTxt}</span>
        </div>
        <p class="horizon-card-summary">${escapeHtml(summary)}</p>
        ${keyLevel ? `<div class="horizon-card-level tabular-nums">${escapeHtml(keyLevel)}</div>` : ''}
      </div>`,
    );
  }
  if (cards.length === 0) return '';
  const heading = opts && opts.title ? `<div class="horizon-strip-title">${escapeHtml(opts.title)}</div>` : '';
  return `<div class="horizon-strip">${heading}<div class="horizon-strip-grid">${cards.join('')}</div></div>`;
}

const VERTICAL_TABLE_FIRST_HEADERS = /^(?:項目|評估項目|月份|季度|因素|指標|風險項目|追蹤項目|估值方式|本益比|操作|觀察項目|日期|年度|期別|類別|維度|策略|情境|評分項目|指標名稱)$/;
const VERTICAL_TABLE_HEADER_HINT = /^(?:項目|評估項目|數值|評價|核心原因|月份|季度|營收(?:[（(][^）)]+[）)])?|YoY|MoM|毛利率|營益率|營業利益率|淨利率|EPS|對毛利率影響|風險程度|分析|重要性|推算股價|相對.+|股數|說明|目前狀況|我的判斷|理想觀察方向|正面訊號|負面訊號|估值方式|本益比|日期|年度|期別|數值|指標|數值／評價|備註|趨勢|結果|原因|條件|目標|區間|比重|權重|成本|市值|報酬率|損益|單位|變化|增減)$/;
const VERTICAL_TABLE_DATA_TOKEN = /^(?:\d{4}[\/\-]\d{1,2}(?:[\/\-]\d{1,2})?|\d{2}[\/\-]\d{1,2}|\d{4}Q[1-4]|\d{2}Q[1-4]|[+\-−]?\$?(?:NT\$)?\d[\d,]*(?:\.\d+)?\s*(?:%|倍|元|億|萬|張|股|點|ppt)?)$/i;

function isCiteLine(str) {
  const t = String(str || '').trim();
  if (!t) return false;
  if (/^\+\d+$/.test(t)) return true;
  if (/^(?:[a-z0-9-]+\.)+[a-z]{2,12}$/i.test(t) && t.length <= 42) return true;
  return false;
}

function isShortSourceName(str) {
  const t = String(str || '').trim();
  return Boolean(t) && t.length <= 32 && !/[。！？!?；;\t|]/.test(t) && !/^\d/.test(t);
}

function readBalancedBraceGroup(str, openIdx) {
  if (str[openIdx] !== '{') return null;
  let depth = 0;
  for (let i = openIdx; i < str.length; i++) {
    if (str[i] === '{' && str[i - 1] !== '\\') depth++;
    else if (str[i] === '}' && str[i - 1] !== '\\') {
      depth--;
      if (depth === 0) {
        return { content: str.slice(openIdx + 1, i), endIdx: i };
      }
    }
  }
  return null;
}

function replaceLatexFracs(expr) {
  let s = String(expr || '');
  let guard = 0;
  while (guard++ < 16) {
    const idx = s.search(/\\d?frac\s*\{/);
    if (idx === -1) break;
    const match = s.slice(idx).match(/^\\d?frac\s*/);
    const openNum = idx + match[0].length;
    const numGrp = readBalancedBraceGroup(s, openNum);
    if (!numGrp) break;
    let openDen = numGrp.endIdx + 1;
    while (openDen < s.length && /\s/.test(s[openDen])) openDen++;
    const denGrp = readBalancedBraceGroup(s, openDen);
    if (!denGrp) break;
    const numTxt = replaceLatexFracs(numGrp.content).trim();
    const denTxt = replaceLatexFracs(denGrp.content).trim();
    const wrapIfExpr = (t) => (/[+\-−]/.test(t) && !/^\(.*\)$/.test(t) ? `(${t})` : t);
    const replacement = `${wrapIfExpr(numTxt)} ÷ ${wrapIfExpr(denTxt)}`;
    s = s.slice(0, idx) + replacement + s.slice(denGrp.endIdx + 1);
  }
  return s;
}

export function formatLatexFormulaToText(rawExpr) {
  let s = String(rawExpr || '').trim();
  if (!s) return '';
  s = s.replace(/^\\\[\s*/, '').replace(/\s*\\\]$/, '');
  s = s.replace(/^\\\(\s*/, '').replace(/\s*\\\)$/, '');
  s = s.replace(/^\$\$\s*/, '').replace(/\s*\$\$$/, '');
  s = replaceLatexFracs(s);

  // 展開常見文字包裹命令，保留內文
  const wrapCmdRe = /\\(?:text|mathrm|mathbf|textbf|operatorname)\s*\{/;
  let guard = 0;
  while (guard++ < 20) {
    const m = s.match(wrapCmdRe);
    if (!m) break;
    const start = m.index;
    const openIdx = start + m[0].length - 1;
    const grp = readBalancedBraceGroup(s, openIdx);
    if (!grp) break;
    s = s.slice(0, start) + grp.content + s.slice(grp.endIdx + 1);
  }

  s = s
    .replace(/\\left\s*([(\[{|])/g, '$1')
    .replace(/\\right\s*([)\]}|])/g, '$1')
    .replace(/\\left\s*\\([{}])/g, '$1')
    .replace(/\\right\s*\\([{}])/g, '$1')
    .replace(/\\times\b/g, '×')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\div\b/g, '÷')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\pm\b/g, '±')
    .replace(/\\mp\b/g, '∓')
    .replace(/\\(?:ge|geq)\b/g, '≥')
    .replace(/\\(?:le|leq)\b/g, '≤')
    .replace(/\\(?:neq|ne)\b/g, '≠')
    .replace(/\\(?:rightarrow|to)\b/g, '→')
    .replace(/\\Rightarrow\b/g, '⇒')
    .replace(/\\leftarrow\b/g, '←')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\&/g, '&')
    .replace(/\\_/g, '_')
    .replace(/\\(?:,|;|!|(?:quad|qquad)\b)/g, ' ')
    .replace(/\\\\/g, ' ');

  // 整理運算子前後空白（保留小數與負號黏合）
  s = s
    .replace(/\s*([=+÷×≈≥≤≠→⇒←])\s*/g, ' $1 ')
    .replace(/([A-Za-z0-9\u4e00-\u9fff)%])([−-])([A-Za-z0-9\u4e00-\u9fff(])/g, '$1 $2 $3')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s;
}

export function isConcatenatedChartAxisNoise(line) {
  const t = String(line || '').trim();
  if (!t || t.length < 9) return false;
  if (/[。！？，、；：!?]/.test(t)) return false;
  if (/(?:\d{2,4}Q[1-4]){3,}/i.test(t)) return true;
  if (/(?:\d{2,4}\/\d{2}){3,}/.test(t)) return true;
  if (/^(?:[+\-−]?\d+(?:\.\d+)?(?:%|億|萬|元|倍|點)){3,}$/.test(t)) return true;
  return false;
}

function isNoiseLine(str) {
  const t = String(str || '').trim();
  return t === '展開圖表' || t === '收合圖表' || isConcatenatedChartAxisNoise(t);
}

function isPotentialTableHeaderToken(str) {
  const t = String(str || '').trim();
  if (!t || t.length > 16) return false;
  if (/[。！？!?：:\t|]/.test(t)) return false;
  if (VERTICAL_TABLE_DATA_TOKEN.test(t)) return false;
  if (isNoiseLine(t) || isCiteLine(t)) return false;
  if (/^(?:[-*•]|#|\d+[.\-]\s)/.test(t)) return false;
  return VERTICAL_TABLE_HEADER_HINT.test(t);
}

function renderHtmlTable(headRows, bodyRows) {
  const headHtml =
    Array.isArray(headRows) && headRows.length > 0
      ? `<thead class="bg-slate-900 text-slate-300 border-b border-slate-800">
          <tr>${headRows.map((c) => `<th class="py-2 px-2.5 font-semibold">${highlightInlineSemantics(escapeHtml(c))}</th>`).join('')}</tr>
        </thead>`
      : '';
  const bodyHtml = bodyRows
    .map(
      (r) =>
        `<tr class="hover:bg-slate-900/40">${r.map((c) => `<td class="py-1.5 px-2.5">${highlightInlineSemantics(escapeHtml(c))}</td>`).join('')}</tr>`
    )
    .join('');
  return `
            <div class="overflow-x-auto my-2.5 rounded-xl border border-slate-800">
              <table class="w-full text-xs text-left border-collapse">
                ${headHtml}
                <tbody class="divide-y divide-slate-800/80 tabular-nums">
                  ${bodyHtml}
                </tbody>
              </table>
            </div>`;
}

function looksLikeTsvDataRow(cells) {
  if (!Array.isArray(cells) || cells.length < 2) return false;
  return cells.slice(1).some((c) => /(?:^|[NT$\s+\-−])\d[\d,]*(?:\.\d+)?\s*(?:%|億|萬|元|倍|張|股|點)?$/i.test(String(c || '').trim()));
}

function tryConsumeVerticalTable(lines, startIdx) {
  const first = (lines[startIdx] || '').trim();
  if (!VERTICAL_TABLE_FIRST_HEADERS.test(first)) return null;

  let colCount = 1;
  while (colCount < 6 && startIdx + colCount < lines.length) {
    const cand = (lines[startIdx + colCount] || '').trim();
    if (!isPotentialTableHeaderToken(cand)) break;
    colCount++;
  }
  if (colCount < 2) return null;

  const headers = [];
  for (let c = 0; c < colCount; c++) {
    headers.push((lines[startIdx + c] || '').trim());
  }

  let cursor = startIdx + colCount;
  const rows = [];
  while (cursor + colCount <= lines.length) {
    const chunk = [];
    let valid = true;
    for (let c = 0; c < colCount; c++) {
      const cell = (lines[cursor + c] || '').trim();
      if (!cell || isNoiseLine(cell) || isCiteLine(cell) || /^#{1,6}\s/.test(cell) || /^\d{1,2}[-.]\d{1,2}\.?\s/.test(cell) || /^\d{1,2}\.\s+/.test(cell) || /^【.+】/.test(cell)) {
        valid = false;
        break;
      }
      if (c === 0) {
        if (cell.length > 24 || /[。！？!?：:]$/.test(cell)) {
          valid = false;
          break;
        }
        // 遇到 ChatGPT 引用膠囊（例：Newtalk新聞\n+1）立刻結束表格
        const nextLine = (lines[cursor + 1] || '').trim();
        if (isShortSourceName(cell) && /^\+\d+$/.test(nextLine)) {
          valid = false;
          break;
        }
        // 若下一筆開頭看起來是新表格首欄且之後緊接其他表頭，停止目前表格
        if (rows.length >= 2 && VERTICAL_TABLE_FIRST_HEADERS.test(cell)) {
          if (nextLine && isPotentialTableHeaderToken(nextLine) && cell !== headers[0]) {
            valid = false;
            break;
          }
        }
      } else {
        if (cell.length > 55 || (cell.includes('。') && cell.length > 24)) {
          valid = false;
          break;
        }
      }
      chunk.push(cell);
    }
    if (!valid) break;
    rows.push(chunk);
    cursor += colCount;
  }

  if (rows.length < 2) return null;
  return { headers, rows, nextIdx: cursor };
}

export function renderAiReportHtml(rawText) {
  const cleanedRaw = String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\uE000[^\uE001]*\uE001/g, '')
    .replace(/[\uE000-\uF8FF]/g, '');
  const lines = cleanedRaw.split('\n');
  const out = [];
  let i = 0;
  let listItems = [];
  const flushList = () => {
    if (listItems.length > 0) {
      out.push(`<ul class="space-y-1.5 pl-1 my-1.5">${listItems.join('')}</ul>`);
      listItems = [];
    }
  };

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || isNoiseLine(trimmed)) {
      flushList();
      i++;
      continue;
    }

    // 0. Display LaTeX 數學式區塊（支援單行與跨空行之 \[ ... \] 或 $$ ... $$）
    if (trimmed.startsWith('\\[')) {
      if (trimmed.includes('\\]') && trimmed.length > 2) {
        flushList();
        const formula = formatLatexFormulaToText(trimmed);
        if (formula) out.push(`<div class="ai-report-formula">${escapeHtml(formula)}</div>`);
        i++;
        continue;
      }
      let closeIdx = -1;
      const limit = Math.min(lines.length, i + 21);
      for (let k = i + 1; k < limit; k++) {
        if (lines[k].trim().includes('\\]')) {
          closeIdx = k;
          break;
        }
      }
      if (closeIdx !== -1) {
        flushList();
        const innerLines = [];
        const firstRest = trimmed.slice(2).trim();
        if (firstRest) innerLines.push(firstRest);
        for (let k = i + 1; k < closeIdx; k++) {
          const lt = lines[k].trim();
          if (lt) innerLines.push(lt);
        }
        const closeLine = lines[closeIdx].trim();
        const lastPart = closeLine.replace(/\\\].*$/, '').trim();
        if (lastPart) innerLines.push(lastPart);
        const formula = formatLatexFormulaToText(innerLines.join(' '));
        if (formula) out.push(`<div class="ai-report-formula">${escapeHtml(formula)}</div>`);
        i = closeIdx + 1;
        continue;
      }
    }

    if (trimmed.startsWith('$$')) {
      if (trimmed.endsWith('$$') && trimmed.length > 4) {
        flushList();
        const formula = formatLatexFormulaToText(trimmed);
        if (formula) out.push(`<div class="ai-report-formula">${escapeHtml(formula)}</div>`);
        i++;
        continue;
      }
      let closeIdx = -1;
      const limit = Math.min(lines.length, i + 21);
      for (let k = i + 1; k < limit; k++) {
        if (lines[k].trim().includes('$$')) {
          closeIdx = k;
          break;
        }
      }
      if (closeIdx !== -1) {
        flushList();
        const innerLines = [];
        const firstRest = trimmed.slice(2).trim();
        if (firstRest) innerLines.push(firstRest);
        for (let k = i + 1; k < closeIdx; k++) {
          const lt = lines[k].trim();
          if (lt) innerLines.push(lt);
        }
        const closeLine = lines[closeIdx].trim();
        const lastPart = closeLine.replace(/\$\$.*$/, '').trim();
        if (lastPart) innerLines.push(lastPart);
        const formula = formatLatexFormulaToText(innerLines.join(' '));
        if (formula) out.push(`<div class="ai-report-formula">${escapeHtml(formula)}</div>`);
        i = closeIdx + 1;
        continue;
      }
    }

    // 1. Markdown 管線表格（支援有/無外框管線）
    if (
      (trimmed.startsWith('|') && trimmed.includes('|', 1)) ||
      (trimmed.includes('|') && i + 1 < lines.length && /^[\s:|\-]{3,}$/.test(lines[i + 1].trim()) && lines[i + 1].includes('-'))
    ) {
      flushList();
      const tblLines = [];
      while (i < lines.length) {
        const lt = lines[i].trim();
        if (!lt || (!lt.includes('|') && !/^[\s:|\-]{3,}$/.test(lt))) break;
        tblLines.push(lt);
        i++;
      }
      const parsedRows = tblLines
        .filter((ln) => !/^\|?[\s:|\-]+\|?$/.test(ln) || !ln.includes('-'))
        .map((ln) => ln.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
      if (parsedRows.length > 0) {
        out.push(renderHtmlTable(parsedRows[0], parsedRows.slice(1)));
      }
      continue;
    }

    // 2. TSV 表格（ChatGPT 展開圖表複製下來的 Tab 分隔資料）
    if (trimmed.includes('\t')) {
      const tsvRows = [];
      let j = i;
      while (j < lines.length && lines[j].trim().includes('\t')) {
        tsvRows.push(lines[j].trim().split('\t').map((c) => c.trim()));
        j++;
      }
      if (tsvRows.length >= 2) {
        flushList();
        const firstIsData = looksLikeTsvDataRow(tsvRows[0]);
        if (firstIsData) {
          out.push(renderHtmlTable(null, tsvRows));
        } else {
          out.push(renderHtmlTable(tsvRows[0], tsvRows.slice(1)));
        }
        i = j;
        continue;
      }
    }

    // 3. ChatGPT 網頁搜尋引用膠囊（例：Newtalk新聞\n+1、toalpha.tw\n+1 或獨立網域）
    if (isShortSourceName(trimmed) && i + 1 < lines.length && /^\+\d+$/.test(lines[i + 1].trim())) {
      flushList();
      const plusTag = lines[i + 1].trim();
      out.push(`<div class="ai-report-cite-chip">📎 來源：${escapeHtml(trimmed)} (${escapeHtml(plusTag)})</div>`);
      i += 2;
      continue;
    }
    if (isCiteLine(trimmed)) {
      flushList();
      out.push(`<div class="ai-report-cite-chip">📎 來源：${escapeHtml(trimmed)}</div>`);
      i++;
      continue;
    }

    // 4. 標題層級（主標題 vs 次標題）
    const mdSubHead = trimmed.match(/^#{4,6}\s+(.+)$/);
    const mdHead = !mdSubHead ? trimmed.match(/^#{1,3}\s+(.+)$/) : null;
    const bracketHead = trimmed.match(/^【(.+)】(.*)$/);
    const subNumHead = trimmed.match(/^(\d{1,2}[-.]\d{1,2}\.?\s+[^：:。\n]{2,45})[：:]?\s*$/);
    const numHead = !subNumHead ? trimmed.match(/^(\d{1,2}\.\s+[^：:。\n]{2,45})[：:]?\s*$/) : null;
    const specialHead = /^(?:最終投資結論|我建議下一步做的分析)$/.test(trimmed);

    if (mdSubHead || subNumHead) {
      flushList();
      const subTitle = (mdSubHead ? mdSubHead[1] : subNumHead[1]).replace(/\*\*/g, '');
      out.push(`<div class="ai-report-subhead">${escapeHtml(subTitle)}</div>`);
      i++;
      continue;
    }
    if (mdHead || bracketHead || numHead || specialHead) {
      flushList();
      const titleText = mdHead
        ? mdHead[1]
        : bracketHead
          ? `${bracketHead[1]}${bracketHead[2] ? ' ' + bracketHead[2] : ''}`
          : numHead
            ? numHead[1]
            : trimmed;
      const cleanTitle = titleText.replace(/\*\*/g, '');
      out.push(`<div class="mt-3 mb-1.5 px-3 py-1.5 rounded-r-lg font-bold text-[13px] ${headingToneClasses(cleanTitle)}">${escapeHtml(cleanTitle)}</div>`);
      i++;
      continue;
    }

    // 5. ChatGPT DIL 垂直逐行表格（非空行版本）
    const vTbl = tryConsumeVerticalTable(lines, i);
    if (vTbl) {
      flushList();
      out.push(renderHtmlTable(vTbl.headers, vTbl.rows));
      i = vTbl.nextIdx;
      continue;
    }

    if (/^(⚠️|❌|✅|⏳|👉)/.test(trimmed)) {
      flushList();
      let boxCls = 'bg-slate-900/70 border-slate-700';
      if (trimmed.startsWith('⚠️')) boxCls = 'bg-amber-500/10 border-amber-500/40 text-amber-300';
      else if (trimmed.startsWith('❌')) boxCls = 'bg-rose-500/10 border-rose-500/40 text-rose-300';
      else if (trimmed.startsWith('✅')) boxCls = 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300';
      else if (trimmed.startsWith('⏳')) boxCls = 'bg-sky-500/10 border-sky-500/40 text-sky-300';
      out.push(`<div class="px-3 py-2 rounded-lg border text-xs leading-relaxed ${boxCls}">${highlightInlineSemantics(escapeHtml(trimmed))}</div>`);
      i++;
      continue;
    }

    const bullet = trimmed.match(/^(?:[-*•]|([1-9]\.))\s+(.+)$/);
    if (bullet) {
      const marker = bullet[1]
        ? `<span class="inline-flex items-center justify-center w-4 h-4 rounded-full bg-sky-500/20 text-sky-400 text-[10px] font-bold shrink-0 mt-1">${bullet[1].replace('.', '')}</span>`
        : `<span class="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 mt-2.5"></span>`;
      listItems.push(`<li class="flex items-start gap-2">${marker}<span class="flex-1">${highlightInlineSemantics(escapeHtml(bullet[2]))}</span></li>`);
      i++;
      continue;
    }

    flushList();
    out.push(`<p class="leading-7">${highlightInlineSemantics(escapeHtml(trimmed))}</p>`);
    i++;
  }
  flushList();
  return out.join('');
}

export function renderStructuredPlanHtml(rawInput) {
  const normalized = normalizeActionPlanText(rawInput);
  if (!normalized) {
    return '<div class="ai-plan-content"><p class="ai-plan-p text-slate-400">--</p></div>';
  }
  const lines = normalized.split('\n');
  const out = [];
  let listType = null;
  let listItems = [];

  const flushList = () => {
    if (listItems.length === 0) {
      listType = null;
      return;
    }
    if (listType === 'ol') {
      out.push(`<ol class="ai-plan-ol">${listItems.join('')}</ol>`);
    } else {
      out.push(`<ul class="ai-plan-ul">${listItems.join('')}</ul>`);
    }
    listItems = [];
    listType = null;
  };

  const pushOrdered = (badgeText, bodyText) => {
    if (listType !== 'ol') {
      flushList();
      listType = 'ol';
    }
    listItems.push(
      `<li class="ai-plan-item"><span class="ai-plan-num-badge">${escapeHtml(badgeText)}</span><span class="flex-1">${highlightInlineSemantics(escapeHtml(bodyText))}</span></li>`
    );
  };

  const pushUnordered = (bodyText) => {
    if (listType !== 'ul') {
      flushList();
      listType = 'ul';
    }
    listItems.push(
      `<li class="ai-plan-item"><span class="ai-plan-dot"></span><span class="flex-1">${highlightInlineSemantics(escapeHtml(bodyText))}</span></li>`
    );
  };

  const handleBodySegment = (seg) => {
    const t = String(seg || '').trim();
    if (!t) return;
    const ordMatch = t.match(/^(?:(\d{1,2})[.、)）]|([一二三四五六七八九十]+)[、.)）])\s*(.+)$/);
    if (ordMatch) {
      pushOrdered(ordMatch[1] || ordMatch[2], ordMatch[3]);
      return;
    }
    const bulMatch = t.match(/^[-*•▪▸]\s*(.+)$/);
    if (bulMatch) {
      pushUnordered(bulMatch[1]);
      return;
    }
    flushList();
    out.push(`<p class="ai-plan-p whitespace-pre-line">${highlightInlineSemantics(escapeHtml(t))}</p>`);
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushList();
      continue;
    }

    const mdHead = trimmed.match(/^#{1,4}\s+(.+)$/);
    if (mdHead) {
      flushList();
      const title = mdHead[1].replace(/\*\*/g, '').trim();
      out.push(`<div class="ai-plan-heading">${escapeHtml(title)}</div>`);
      continue;
    }

    const bracketHead = trimmed.match(/^【([^】]+)】(.*)$/);
    if (bracketHead) {
      flushList();
      const title = bracketHead[1].replace(/\*\*/g, '').trim();
      out.push(`<div class="ai-plan-heading">${escapeHtml(title)}</div>`);
      const rest = bracketHead[2].replace(/^[\s：:]+/, '').trim();
      if (rest) handleBodySegment(rest);
      continue;
    }

    const ordMatch = trimmed.match(/^(?:(\d{1,2})[.、)）]|([一二三四五六七八九十]+)[、.)）])\s*(.+)$/);
    if (ordMatch) {
      pushOrdered(ordMatch[1] || ordMatch[2], ordMatch[3]);
      continue;
    }

    const bulMatch = trimmed.match(/^[-*•▪▸]\s+(.+)$/);
    if (bulMatch) {
      pushUnordered(bulMatch[1]);
      continue;
    }

    const shortHead = trimmed.match(/^([^。！？\n]{2,22})[：:]\s*$/);
    if (shortHead) {
      flushList();
      out.push(`<div class="ai-plan-heading">${escapeHtml(shortHead[1].replace(/\*\*/g, '').trim())}</div>`);
      continue;
    }

    flushList();
    out.push(`<p class="ai-plan-p whitespace-pre-line">${highlightInlineSemantics(escapeHtml(trimmed))}</p>`);
  }

  flushList();
  return `<div class="ai-plan-content">${out.join('')}</div>`;
}
