import { todayLocalISO } from '../shared/format.js';
import { normalizeHorizonsObject, normalizeHorizonTargets } from '../indicators/horizons.js';

export function sanitizeShareUrl(rawUrl) {
  const s = String(rawUrl ?? '')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!s) return '';
  if (/\s/.test(s)) {
    throw new Error('分享連結格式無效，請貼上以 https:// 開頭的對話分享網址，或留空');
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch (_) {
    throw new Error('分享連結格式無效，請貼上以 https:// 開頭的對話分享網址，或留空');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('分享連結格式無效，請貼上以 https:// 開頭的對話分享網址，或留空');
  }
  return parsed.href;
}

export function sanitizeExternalReplyText(rawText) {
  return String(rawText ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\uE000[^\uE001]*\uE001/g, '')
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/\n{4,}/g, '\n\n')
    .trim();
}

function repairLenientJsonString(raw) {
  const src = String(raw || '');
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        continue;
      }
      if (ch === '\n') {
        out += '\\n';
        continue;
      }
      if (ch === '\r') {
        out += '\\r';
        continue;
      }
      if (ch === '\t') {
        out += '\\t';
        continue;
      }
      out += ch;
      continue;
    }

    // 字串外部：跳過單行 // 與區塊 /* ... */ 註解
    if (ch === '/' && next === '/') {
      i += 2;
      while (i < src.length && src[i] !== '\n') i++;
      out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i++;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    out += ch;
  }

  // 修復尾隨逗號與 bare 數字中的千分位逗號（例如 : 3,845, -> : 3845,）
  let repaired = out;
  for (let pass = 0; pass < 3; pass++) {
    repaired = repaired.replace(/([:\[,]\s*-?\d{1,3}),(\d{3})(?=[,}\]\s]|$)/g, '$1$2');
  }
  repaired = repaired.replace(/,\s*([}\]])/g, '$1');
  return repaired;
}

function tryCloseTruncatedJson(raw) {
  let s = repairLenientJsonString(raw).trim();
  if (!s.startsWith('{')) {
    const startIdx = s.indexOf('{');
    if (startIdx === -1) return null;
    s = s.slice(startIdx);
  }
  const stack = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      stack.push('}');
    } else if (ch === '[') {
      stack.push(']');
    } else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) {
        stack.pop();
      }
    }
  }
  if (inString) s += '"';
  // 安全裁掉尾端殘留的逗號或未完成 key/value 片段
  const attemptClose = (base, closers) => {
    const trimmed = base.replace(/,\s*$/, '').replace(/:\s*$/, ': null');
    try {
      const parsed = JSON.parse(trimmed + closers);
      if (parsed && typeof parsed === 'object') return parsed;
    } catch (_) {}
    return null;
  };
  const closers = stack.reverse().join('');
  let parsed = attemptClose(s, closers);
  if (parsed) return parsed;

  // 若仍在最後一個欄位處截斷（如 "foo": "半截... 或 "foo": 12.），往回退到上一個完整分隔符再補齊
  const lastComma = s.lastIndexOf(',');
  if (lastComma > 0) {
    const cut = s.slice(0, lastComma);
    const reStack = [];
    let str = false;
    let esc = false;
    for (let i = 0; i < cut.length; i++) {
      const ch = cut[i];
      if (str) {
        if (esc) esc = false;
        else if (ch === '\\') esc = true;
        else if (ch === '"') str = false;
        continue;
      }
      if (ch === '"') str = true;
      else if (ch === '{') reStack.push('}');
      else if (ch === '[') reStack.push(']');
      else if (ch === '}' || ch === ']') {
        if (reStack.length > 0 && reStack[reStack.length - 1] === ch) reStack.pop();
      }
    }
    parsed = attemptClose(cut, reStack.reverse().join(''));
    if (parsed) return parsed;
  }
  return null;
}

function extractBalancedJsonCandidates(text) {
  const candidates = [];
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      if (depth > 0) inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth++;
    } else if (ch === '}' && depth > 0) {
      depth--;
      if (depth === 0 && start !== -1) {
        candidates.push(text.slice(start, i + 1));
        start = -1;
      }
    }
  }
  return candidates;
}

export function tryParseLenientJson(raw) {
  const s = sanitizeExternalReplyText(raw);
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch (_) {}

  const repaired = repairLenientJsonString(s);
  try {
    return JSON.parse(repaired);
  } catch (_) {}

  // 若包含中文全形雙引號（“ ”），轉換為標準 ASCII 雙引號後重試
  if (/[“”]/.test(s)) {
    const quoteFixed = repairLenientJsonString(s.replace(/[“”]/g, '"'));
    try {
      return JSON.parse(quoteFixed);
    } catch (_) {}
  }

  return null;
}

export function extractJsonObject(rawText) {
  const cleaned = sanitizeExternalReplyText(rawText);
  const candidates = [];
  const fencedBlocks = [];

  // 1. 收集所有程式碼區塊（由後往前優先，因 JSON 匯入區通常位於回覆末尾）
  const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRe.exec(cleaned)) !== null) {
    if (m[1]) fencedBlocks.push(m[1].trim());
  }
  // 支援未閉合的末尾 ```json 區塊（常見於超長回覆被截斷）
  const openFenceMatch = cleaned.match(/```(?:json)?\s*(\{[\s\S]*)$/i);
  if (openFenceMatch && openFenceMatch[1]) {
    fencedBlocks.push(openFenceMatch[1].trim());
  }
  for (let i = fencedBlocks.length - 1; i >= 0; i--) {
    candidates.push(fencedBlocks[i]);
  }

  // 2. 全文與所有頂層平衡 { ... } 區塊（由後往前，避免前言中的 { ... } 干擾）
  const balanced = extractBalancedJsonCandidates(cleaned);
  for (let i = balanced.length - 1; i >= 0; i--) {
    candidates.push(balanced[i]);
  }
  candidates.push(cleaned);

  for (const c of candidates) {
    const parsed = tryParseLenientJson(c);
    if (parsed && typeof parsed === 'object') return parsed;
    const cs = c.indexOf('{');
    const ce = c.lastIndexOf('}');
    if (cs !== -1 && ce > cs) {
      const sub = tryParseLenientJson(c.slice(cs, ce + 1));
      if (sub && typeof sub === 'object') return sub;
    }
  }

  // 3. 最後防線：若 fenced 區塊被截斷，嘗試安全補齊結尾括號
  for (let i = fencedBlocks.length - 1; i >= 0; i--) {
    const closed = tryCloseTruncatedJson(fencedBlocks[i]);
    if (closed && typeof closed === 'object') return closed;
  }

  throw new Error('AI 回傳非合法 JSON 格式，請重新執行');
}

export function normalizeActionPlanText(input) {
  let raw = '';
  if (Array.isArray(input)) {
    raw = input
      .map((item) => {
        if (item === null || item === undefined) return '';
        if (typeof item === 'object') {
          const head = item.title || item.heading || item.label || '';
          const body = item.text || item.content || item.detail || item.description || '';
          if (head && body) return `【${String(head).trim()}】\n${String(body).trim()}`;
          return String(head || body).trim();
        }
        return String(item).trim();
      })
      .filter(Boolean)
      .join('\n');
  } else if (input !== null && input !== undefined) {
    raw = String(input);
  }
  if (!raw.trim()) return '';

  let s = raw
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\n')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');

  // 將黏在同一行的【標題】、編號條列與項目符號安全拆行（避免拆斷小數與百分比）
  s = s.replace(/([^\n])([ \t]*)(【[^】\n]{1,28}】)/g, (m, prev, ws, head) => {
    if (/[。；！？.!?;）】)]/.test(prev) || ws.length > 0) {
      return `${prev}\n${head}`;
    }
    return m;
  });
  s = s.replace(/([^\n])([ \t]*)((?:\d{1,2}[.、)）]|[一二三四五六七八九十]+[、.)）])\s*(?=[^\d%]))/g, (m, prev, ws, item) => {
    if (/[。；！？;）】):：]/.test(prev) || ws.length >= 1) {
      return `${prev}\n${item}`;
    }
    return m;
  });
  s = s.replace(/([^\n])([ \t]*)([•▪▸]\s*)/g, (m, prev, ws, bullet) => {
    if (/[。；！？.!?;）】):：]/.test(prev) || ws.length > 0) {
      return `${prev}\n${bullet}`;
    }
    return m;
  });

  return s.replace(/\n{3,}/g, '\n\n').trim();
}

const WEB_SOURCE_META = Object.freeze({
  gemini_web: { provider: 'gemini_web', label: 'Gemini 網頁版' },
  chatgpt_web: { provider: 'chatgpt_web', label: 'ChatGPT 網頁版' },
  claude_web: { provider: 'claude_web', label: 'Claude 網頁版' },
});

export function parseExternalReply(kind, rawText, sourceKey = 'gemini_web') {
  const cleaned = sanitizeExternalReplyText(rawText);
  const meta = WEB_SOURCE_META[sourceKey] || WEB_SOURCE_META.gemini_web;
  const srcLabel = meta.label;
  const provKey = meta.provider;
  if (!cleaned) {
    throw new Error(`請先貼上 ${srcLabel} 的回覆內容`);
  }
  if (/^https?:\/\/\S+$/i.test(cleaned)) {
    throw new Error('偵測到您貼上的是對話連結網址，請直接複製 AI 回覆的完整文字內容後再貼入（純本機離線架構不會連線讀取外部對話網址）');
  }
  const updatedAt = todayLocalISO();

  if (kind === 'financials') {
    return {
      summary: cleaned,
      model: `${srcLabel}（貼回匯入）`,
      provider: provKey,
      updatedAt,
    };
  }

  let parsed = null;
  try {
    parsed = extractJsonObject(cleaned);
  } catch (_) {
    parsed = null;
  }

  if (kind === 'tech') {
    if (parsed && typeof parsed === 'object' && (parsed.stance || parsed.plan || parsed.score !== undefined)) {
      const normH = normalizeHorizonsObject(parsed.horizons, 'tech');
      if (normH) parsed.horizons = normH;
      else delete parsed.horizons;
      return {
        decision: parsed,
        modelTag: `${srcLabel}（貼回匯入）`,
        provider: provKey,
        updatedAt,
        isWebImport: true,
      };
    }
    return {
      decision: {
        stance: '網頁分析報告',
        score: null,
        summary: `已匯入 ${srcLabel} 純文字回覆（未偵測到 JSON 價位結構，可直接閱讀下方完整分析內容）`,
        resonance: {},
        plan: {},
        rawReport: cleaned,
      },
      modelTag: `${srcLabel}（純文字匯入）`,
      provider: provKey,
      updatedAt,
      isWebImport: true,
    };
  }

  if (kind === 'market') {
    if (parsed && typeof parsed === 'object' && (parsed.stance || parsed.levels || parsed.score !== undefined)) {
      if (parsed.actionPlan !== undefined && parsed.actionPlan !== null) {
        parsed.actionPlan = normalizeActionPlanText(parsed.actionPlan);
      }
      if (typeof parsed.summary === 'string') {
        parsed.summary = parsed.summary
          .replace(/\\r\\n/g, '\n')
          .replace(/\\n/g, '\n')
          .replace(/\\r/g, '\n')
          .replace(/\r\n/g, '\n')
          .trim();
      }
      const normH = normalizeHorizonsObject(parsed.horizons, 'market');
      if (normH) parsed.horizons = normH;
      else delete parsed.horizons;
      return {
        decision: parsed,
        modelTag: `${srcLabel}（貼回匯入）`,
        provider: provKey,
        updatedAt,
        isLocalDiag: false,
        isWebImport: true,
      };
    }
    return {
      decision: {
        stance: '網頁分析報告',
        score: null,
        styleCall: '純文字匯入',
        summary: `已匯入 ${srcLabel} 純文字大盤研判（未偵測到 JSON 價位結構，可直接閱讀下方完整內容）`,
        dimensions: {},
        levels: {},
        actionPlan: '',
        rawReport: cleaned,
      },
      modelTag: `${srcLabel}（純文字匯入）`,
      provider: provKey,
      updatedAt,
      isLocalDiag: false,
      isWebImport: true,
    };
  }

  if (kind === 'outlook') {
    if (parsed && typeof parsed === 'object' && (parsed.thesis || parsed.outlook || parsed.catalysts || parsed.risks)) {
      const normH = normalizeHorizonsObject(parsed.horizons, 'outlook');
      if (normH) parsed.horizons = normH;
      else delete parsed.horizons;
      const normHT = normalizeHorizonTargets(parsed.horizonTargets);
      if (normHT) parsed.horizonTargets = normHT;
      else delete parsed.horizonTargets;
      return {
        outlookObj: parsed,
        modelTag: `${srcLabel}（貼回匯入）`,
        provider: provKey,
        updatedAt,
      };
    }
    return {
      outlookObj: {
        outlook: cleaned,
      },
      modelTag: `${srcLabel}（純文字匯入）`,
      provider: provKey,
      updatedAt,
    };
  }

  throw new Error(`不支援的匯入類型：${kind}`);
}

function escapeRegExp(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function clipAdvisorText(str, maxLen = 72) {
  const s = String(str || '')
    .replace(/[`*_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '';
  return s.length > maxLen ? `${s.slice(0, maxLen - 1).trim()}…` : s;
}

function extractAdvisorPriceToken(text) {
  const s = String(text || '').replace(/\s*[／/]\s*/g, '/');
  const pairMatch = s.match(/\$?\s*(\d+(?:\.\d+)?)\s*\/\s*\$?\s*(\d+(?:\.\d+)?)/);
  if (pairMatch) {
    const raw = `$${pairMatch[1]}/$${pairMatch[2]}`;
    return raw.length > 24 ? raw.slice(0, 24) : raw;
  }
  const singleUsd = s.match(/\$\s*(\d+(?:\.\d+)?)/);
  if (singleUsd) {
    const raw = `$${singleUsd[1]}`;
    return raw.length > 24 ? raw.slice(0, 24) : raw;
  }
  if (/免費/.test(s) && !/待確認|不等於免費|不是免費|非免費/.test(s)) {
    return '免費';
  }
  return '';
}

function isAdvisorIdBoundary(ch) {
  return !ch || !/[A-Za-z0-9._:-]/.test(ch);
}

export function parseModelAdvisorReply(rawText, allowedModelIds = []) {
  const cleaned = sanitizeExternalReplyText(rawText);
  if (!cleaned) {
    throw new Error('請先貼上網頁 AI 的回覆內容');
  }

  const allowedByLower = new Map();
  for (const rawId of allowedModelIds || []) {
    const exact = String(rawId || '').trim();
    if (!exact) continue;
    const key = exact.toLowerCase();
    if (!allowedByLower.has(key)) allowedByLower.set(key, exact);
  }
  if (allowedByLower.size === 0) {
    throw new Error('目前沒有可比對的可用模型清單，請先載入模型');
  }

  const sortedIds = Array.from(allowedByLower.values()).sort((a, b) => b.length - a.length);
  const sortedPatterns = sortedIds.map((id) => ({ id, re: new RegExp(escapeRegExp(id), 'gi') }));

  const resolveAllowedId = (val) => {
    const key = String(val || '')
      .trim()
      .replace(/^[`"'「『【(\[]+|[`"'」』】)\],.;:，。；：]+$/g, '')
      .trim()
      .toLowerCase();
    return allowedByLower.get(key) || '';
  };

  const findIdsInText = (text) => {
    const src = String(text || '');
    if (!src) return [];
    const hits = [];
    const occupied = [];
    for (const { id, re } of sortedPatterns) {
      re.lastIndex = 0;
      let m;
      while ((m = re.exec(src)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (!isAdvisorIdBoundary(src[start - 1]) || !isAdvisorIdBoundary(src[end])) continue;
        if (occupied.some(([s, e]) => start < e && end > s)) continue;
        occupied.push([start, end]);
        hits.push({ id, pos: start });
      }
    }
    hits.sort((a, b) => a.pos - b.pos);
    const out = [];
    const seen = new Set();
    for (const h of hits) {
      if (!seen.has(h.id)) {
        seen.add(h.id);
        out.push(h.id);
      }
    }
    return out;
  };

  const buildNormalizedResult = (rawPrimary, rawPicks, rawAvoid, rawModels, source) => {
    const picks = {};
    for (const role of ['daily', 'deep', 'budget']) {
      const id = resolveAllowedId(rawPicks && rawPicks[role]);
      if (id) picks[role] = id;
    }
    let primary = resolveAllowedId(rawPrimary);
    if (!primary && picks.daily) primary = picks.daily;

    const chosenSet = new Set([primary, picks.daily, picks.deep, picks.budget].filter(Boolean));
    const avoid = [];
    const avoidSeen = new Set();
    for (const a of Array.isArray(rawAvoid) ? rawAvoid : []) {
      const id = resolveAllowedId(a);
      if (id && !chosenSet.has(id) && !avoidSeen.has(id)) {
        avoidSeen.add(id);
        avoid.push(id);
      }
    }

    const models = {};
    if (rawModels && typeof rawModels === 'object') {
      for (const [k, v] of Object.entries(rawModels)) {
        const id = resolveAllowedId(k);
        if (!id || !v || typeof v !== 'object') continue;
        const price = clipAdvisorText(v.price || '', 24);
        const note = clipAdvisorText(v.note || '', 72);
        if (price || note) {
          models[id] = { price, note };
        }
      }
    }

    const hitCount =
      (primary ? 1 : 0) +
      Object.keys(picks).length +
      avoid.length +
      Object.keys(models).length;
    if (hitCount === 0) return null;

    return {
      primary,
      picks,
      avoid,
      models,
      source,
      updatedAt: new Date().toISOString(),
    };
  };

  // Track A: JSON block preferred
  let parsedJson = null;
  try {
    parsedJson = extractJsonObject(cleaned);
  } catch (_) {}
  if (
    parsedJson &&
    typeof parsedJson === 'object' &&
    ('primary' in parsedJson || 'picks' in parsedJson || 'avoid' in parsedJson || 'models' in parsedJson)
  ) {
    const jsonRes = buildNormalizedResult(
      parsedJson.primary,
      parsedJson.picks,
      parsedJson.avoid,
      parsedJson.models,
      'json'
    );
    if (jsonRes) return jsonRes;
  }

  // Track B: Plaintext / Markdown table fallback
  let section = 'comparison';
  let primary = '';
  const picks = {};
  const avoidSet = new Set();
  const models = {};
  let pendingPickRole = '';

  const lines = cleaned.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Detect section transitions (only on headings or standalone section labels, never inside table/bullet rows)
    const isPipeRow = line.includes('|') && /^\|?.+\|.+\|?$/.test(line);
    const isTabRow = !isPipeRow && line.includes('\t');
    const isBulletLine = /^[-*•・]\s*/.test(line);
    const isHeadingCandidate =
      !isPipeRow &&
      !isTabRow &&
      !isBulletLine &&
      (line.startsWith('#') || /^(?:\d+[\.\、\)]\s*|\*\*\d+[\.\、\)]\s*)/.test(line) || line.length <= 36);
    if (isHeadingCandidate) {
      if (/(?:一句話總結|總結推薦|只固定選一個|固定選一個)/.test(line)) {
        section = 'summary';
        pendingPickRole = '';
        const ids = findIdsInText(line);
        if (ids.length > 0 && !primary) primary = ids[0];
        continue;
      }
      if (/(?:應避開|不優先|建議避開|避開的模型|避開的項目)/.test(line)) {
        section = 'avoid';
        pendingPickRole = '';
        continue;
      }
      if (/(?:情境首選|三個情境|推薦配置|實際配置)/.test(line)) {
        section = 'picks';
        pendingPickRole = '';
        continue;
      }
      if (/(?:比較表|模型列表|精簡比較)/.test(line)) {
        section = 'comparison';
        pendingPickRole = '';
        continue;
      }
    }

    // Markdown table row (| col1 | col2 | ...) or TSV row
    if (isPipeRow || isTabRow) {
      const cells = (isPipeRow ? line.replace(/^\|/, '').replace(/\|$/, '').split('|') : line.split('\t')).map((c) =>
        c.trim()
      );
      if (cells.length >= 2 && cells.every((c) => /^[:\-\s]+$/.test(c))) continue;
      const firstId = resolveAllowedId(cells[0]);
      if (firstId) {
        if (section === 'avoid') {
          avoidSet.add(firstId);
          const reason = clipAdvisorText(cells.slice(1).filter((c) => !/^(?:不優先|避開|僅簡單任務)$/.test(c)).join('；'), 68);
          if (reason && !models[firstId]?.note) {
            models[firstId] = { price: models[firstId]?.price || '', note: reason };
          }
        } else {
          let price = '';
          const noteParts = [];
          for (const cell of cells.slice(1)) {
            const cleanCell = cell.replace(/[`*]+/g, '').trim();
            if (!cleanCell) continue;
            if (!price && /(\$|免費)/.test(cleanCell)) {
              const p = extractAdvisorPriceToken(cleanCell);
              if (p) {
                price = p;
                const leftover = cleanCell.replace(/\(?\s*(?:待確認|標準|短上下文|已成為標準價)?[^)]*\)?/, '').trim();
                if (!/^\$?\s*\d+(?:\.\d+)?\s*[／/]\s*\$?\s*\d+(?:\.\d+)?/.test(cleanCell) && leftover && !/^(?:\$|免費)/.test(leftover)) {
                  noteParts.push(leftover);
                }
                continue;
              }
            }
            if (/^待確認/.test(cleanCell)) continue;
            noteParts.push(cleanCell);
          }
          const existing = models[firstId] || { price: '', note: '' };
          models[firstId] = {
            price: existing.price || price,
            note: existing.note || clipAdvisorText(noteParts.join('｜'), 68),
          };
        }
        continue;
      }
    }

    // Role picks (bullet or heading)
    let matchedRole = '';
    if (/(?:日常高\s*CP|日常主力|第一推薦|技術面\s*JSON\s*與\s*盤勢)/.test(line)) matchedRole = 'daily';
    else if (/(?:財報.*PDF|PDF.*精讀|深度研究首選|深度財報)/.test(line)) matchedRole = 'deep';
    else if (/(?:最省錢|免費額度優先|最低成本|省錢首選)/.test(line)) matchedRole = 'budget';

    if (matchedRole) {
      const ids = findIdsInText(line);
      if (ids.length > 0 && !picks[matchedRole]) {
        picks[matchedRole] = ids[0];
        pendingPickRole = '';
      } else if (!picks[matchedRole]) {
        pendingPickRole = matchedRole;
      }
      continue;
    }

    if (pendingPickRole && !picks[pendingPickRole]) {
      const ids = findIdsInText(line);
      if (ids.length > 0) {
        picks[pendingPickRole] = ids[0];
        pendingPickRole = '';
        continue;
      }
    }

    if (section === 'summary' && !primary) {
      const ids = findIdsInText(line);
      if (ids.length > 0) {
        primary = ids[0];
        continue;
      }
    }

    if (section === 'avoid' && /^[-*•・]/.test(line)) {
      const colonIdx = line.search(/[：:]/);
      const subjectPart = colonIdx !== -1 ? line.slice(0, colonIdx) : line;
      const subjectIds = findIdsInText(subjectPart);
      if (subjectIds.length > 0) {
        for (const sid of subjectIds) {
          avoidSet.add(sid);
          if (colonIdx !== -1) {
            const reason = clipAdvisorText(line.slice(colonIdx + 1), 68);
            if (reason && !models[sid]?.note) {
              models[sid] = { price: models[sid]?.price || '', note: reason };
            }
          }
        }
      }
    }
  }

  const fallbackRes = buildNormalizedResult(primary, picks, Array.from(avoidSet), models, 'fallback');
  if (!fallbackRes) {
    throw new Error('未能從回覆中辨識出目前清單內的模型建議，請確認貼入完整的網頁 AI 回覆（含比較表或末尾 JSON 區塊）。');
  }
  return fallbackRes;
}
