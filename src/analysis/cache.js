import { todayLocalISO } from '../data/index.js';
import { loadAllNotes, saveAllNotes, renderShareLinkBadgeHtml } from '../ai/index.js';
import { escapeHtml } from '../shared/format.js';

export const WATCHLIST_KEY = 'tw_stock_analysis_watchlist_v1';
export const TECH_CACHE_KEY = 'tw_stock_analysis_tech_ai_v1';
export const MANUAL_FIN_KEY = 'tw_stock_analysis_manual_fin_v1';
export const MARKET_AI_CACHE_KEY = 'tw_stock_market_ai_v1';

export const AI_PROVIDER_META = {
  gemini: { label: 'Gemini', icon: '🔵', activeCls: 'bg-sky-500/15 text-sky-300 border-sky-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-sky-500' },
  claude: { label: 'Claude', icon: '🟣', activeCls: 'bg-violet-500/15 text-violet-300 border-violet-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-violet-500' },
  openai: { label: 'OpenAI', icon: '🟢', activeCls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500' },
  ollama: { label: 'Ollama', icon: '🦙', activeCls: 'bg-amber-500/15 text-amber-300 border-amber-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-500' },
  gemini_web: { label: 'Gemini 網頁', icon: '💬', activeCls: 'bg-violet-500/15 text-violet-300 border-violet-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-violet-500' },
  chatgpt_web: { label: 'ChatGPT 網頁', icon: '🗨️', activeCls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500' },
  claude_web: { label: 'Claude 網頁', icon: '🟠', activeCls: 'bg-amber-500/15 text-amber-300 border-amber-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-500' },
  local: { label: '本機診斷', icon: '⚡', activeCls: 'bg-emerald-500/10 text-emerald-300 border-emerald-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500' },
};

export const AI_PROVIDER_ORDER = ['gemini', 'claude', 'openai', 'ollama', 'gemini_web', 'chatgpt_web', 'claude_web', 'local'];
export const MAX_TECH_CACHE_STOCKS = 40;
export const MAX_FIN_QA_HISTORY_ITEMS = 60;

export const fmtNum = (v, d = 2) =>
  Number.isFinite(v) ? Number(v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }) : '--';
export const fmtInt = (v) => (Number.isFinite(v) ? Math.round(v).toLocaleString('zh-TW') : '--');
export const pnlClass = (v) => (!Number.isFinite(v) || Math.abs(v) < 1e-6 ? 'text-slate-400' : v > 0 ? 'rise-text' : 'fall-text');

export function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const colors = {
    info: 'bg-slate-900 text-slate-100 border-slate-700',
    success: 'bg-emerald-950/95 text-emerald-200 border-emerald-700',
    warn: 'bg-amber-950/95 text-amber-200 border-amber-700',
    error: 'bg-rose-950/95 text-rose-200 border-rose-700',
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs shadow-xl transition-all duration-200 ${colors[type] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 3600);
}

export function renderScoreBreakdownHtml(breakdown, score, methodology = '') {
  if (!Array.isArray(breakdown) || breakdown.length === 0) return '';
  const rowsHtml = breakdown
    .map((item) => {
      const d = Number(item.delta) || 0;
      const dCls = d > 0 ? 'rise-text font-semibold' : d < 0 ? 'fall-text font-semibold' : 'text-slate-400';
      const dStr = d > 0 ? `+${d}` : `${d}`;
      return `<tr class="hover:bg-slate-900/50">
        <td class="py-1.5 px-2 text-slate-400 whitespace-nowrap">${escapeHtml(item.category || '')}</td>
        <td class="py-1.5 px-2 text-slate-200 font-medium">${escapeHtml(item.label || '')}</td>
        <td class="py-1.5 px-2 font-mono text-slate-300 tabular-nums">${escapeHtml(String(item.value ?? '--'))}</td>
        <td class="py-1.5 px-2 text-right font-mono tabular-nums ${dCls}">${dStr}</td>
        <td class="py-1.5 px-2 text-slate-400">${escapeHtml(item.rule || '')}</td>
      </tr>`;
    })
    .join('');
  return `
    <details class="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] space-y-2">
      <summary class="cursor-pointer font-semibold text-emerald-300 select-none">ⓘ 查看本次本機量化計分明細（基準 50 分 → ${score} 分，共 ${breakdown.length} 項指標）▾</summary>
      ${methodology ? `<p class="text-slate-400 leading-relaxed pt-1">${escapeHtml(methodology)}</p>` : ''}
      <div class="overflow-x-auto rounded-lg border border-slate-800/80">
        <table class="w-full text-left border-collapse">
          <thead class="bg-slate-900/80 text-slate-400 border-b border-slate-800">
            <tr>
              <th class="py-1.5 px-2">面向</th>
              <th class="py-1.5 px-2">指標</th>
              <th class="py-1.5 px-2">實測數值</th>
              <th class="py-1.5 px-2 text-right">加減分</th>
              <th class="py-1.5 px-2">判定規則</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/60">${rowsHtml}</tbody>
        </table>
      </div>
    </details>
  `;
}

export function loadJsonStorage(key, fallback) {
  try {
    const v = globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked() ? globalThis.TWStockVault : null;
    const raw = v ? v.getItem(key) : null;
    return raw ? JSON.parse(raw) : fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveJsonStorage(key, val, opts) {
  try {
    const v = globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked() ? globalThis.TWStockVault : null;
    if (v) {
      if (opts !== undefined) v.setItem(key, JSON.stringify(val), opts);
      else v.setItem(key, JSON.stringify(val));
    }
  } catch (_) {}
}

const volatileCacheStore = new Map();

export function loadSessionJson(key, fallback) {
  try {
    if (volatileCacheStore.has(key)) {
      return JSON.parse(volatileCacheStore.get(key));
    }
    return fallback;
  } catch (_) {
    return fallback;
  }
}

export function saveSessionJson(key, val) {
  try {
    volatileCacheStore.set(key, JSON.stringify(val));
  } catch (_) {}
}

export function nowLocalDateTimeStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatShortCacheTime(ts) {
  const s = String(ts || '').trim();
  if (!s) return '--';
  const today = todayLocalISO();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{2}:\d{2}))?/);
  if (!m) return s;
  const datePart = `${m[1]}-${m[2]}-${m[3]}`;
  if (datePart === today && m[4]) return `今天 ${m[4]}`;
  if (m[4]) return `${m[2]}/${m[3]} ${m[4]}`;
  return `${m[2]}/${m[3]}`;
}

export function inferProviderKey(record, explicitKey = '') {
  if (explicitKey === 'web') return 'gemini_web';
  if (explicitKey && AI_PROVIDER_META[explicitKey]) return explicitKey;
  if (record && record.provider === 'web') return 'gemini_web';
  if (record && record.provider && AI_PROVIDER_META[record.provider]) return record.provider;
  const tag = String(record?.modelTag || record?.model || '');
  if (/本機|local/i.test(tag)) return 'local';
  if (/chatgpt/i.test(tag)) return 'chatgpt_web';
  if (/(?:claude|anthropic).*(?:網頁|web)|(?:網頁|web).*(?:claude|anthropic)/i.test(tag)) return 'claude_web';
  if (/網頁版|web/i.test(tag)) return 'gemini_web';
  if (/claude|anthropic/i.test(tag)) return 'claude';
  if (/openai|gpt|o1-|o3-|o4-/i.test(tag)) return 'openai';
  if (/ollama|qwen|llama|mistral|gemma/i.test(tag)) return 'ollama';
  if (/gemini/i.test(tag)) return 'gemini';
  return 'gemini';
}

export function stampRecordTimestamp(record, explicitProv = '') {
  const prov = inferProviderKey(record, explicitProv);
  const nowTs = nowLocalDateTimeStr();
  const rawTs = String(record?.updatedAt || '').trim();
  const fullTs = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(rawTs) ? rawTs : nowTs;
  return { ...record, provider: prov, updatedAt: fullTs };
}

export function normalizeProviderBucket(raw) {
  if (!raw || typeof raw !== 'object') return { activeProvider: '', byProvider: {}, lastAccess: 0 };
  if (raw.byProvider && typeof raw.byProvider === 'object') {
    const migrated = {};
    for (const [k, v] of Object.entries(raw.byProvider)) {
      const nk = k === 'web' ? 'gemini_web' : k;
      if (!migrated[nk]) migrated[nk] = { ...v, provider: nk };
    }
    const keys = Object.keys(migrated);
    const rawAct = raw.activeProvider === 'web' ? 'gemini_web' : raw.activeProvider;
    const active = rawAct && migrated[rawAct] ? rawAct : keys[0] || '';
    return { activeProvider: active, byProvider: migrated, lastAccess: Number(raw.lastAccess) || 0 };
  }
  if (raw.decision || raw.summary || raw.thesis || raw.outlook) {
    const prov = inferProviderKey(raw);
    return { activeProvider: prov, byProvider: { [prov]: { ...raw, provider: prov } }, lastAccess: Date.now() };
  }
  return { activeProvider: '', byProvider: {}, lastAccess: 0 };
}

export function loadPersistentOrSessionJson(key, fallback) {
  const v = globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked() ? globalThis.TWStockVault : null;
  if (v) {
    const fromVault = loadJsonStorage(key, null);
    if (fromVault !== null) return fromVault;
    const fromSess = loadSessionJson(key, null);
    if (fromSess !== null) {
      saveJsonStorage(key, fromSess);
      try {
        if (globalThis.sessionStorage) globalThis.sessionStorage.removeItem(key);
      } catch (_) {}
      return fromSess;
    }
    return fallback;
  }
  return loadSessionJson(key, fallback);
}

export function savePersistentAndSessionJson(key, val, opts) {
  const v = globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked() ? globalThis.TWStockVault : null;
  if (v) {
    saveJsonStorage(key, val, opts);
    try {
      if (globalThis.sessionStorage) globalThis.sessionStorage.removeItem(key);
    } catch (_) {}
    return;
  }
  saveSessionJson(key, val);
}

export function loadTechCacheAll() {
  const raw = loadPersistentOrSessionJson(TECH_CACHE_KEY, {});
  return raw && typeof raw === 'object' ? raw : {};
}

export function saveTechCacheAll(all, opts) {
  const keys = Object.keys(all);
  if (keys.length > MAX_TECH_CACHE_STOCKS) {
    keys
      .sort((a, b) => (Number(all[b]?.lastAccess) || 0) - (Number(all[a]?.lastAccess) || 0))
      .slice(MAX_TECH_CACHE_STOCKS)
      .forEach((k) => delete all[k]);
  }
  savePersistentAndSessionJson(TECH_CACHE_KEY, all, opts);
}

export function getTechCacheBucket(code) {
  const all = loadTechCacheAll();
  return normalizeProviderBucket(all[code]);
}

export function getActiveTechCache(code) {
  const b = getTechCacheBucket(code);
  return b.activeProvider ? b.byProvider[b.activeProvider] || null : null;
}

export function saveTechCacheEntry(code, record, explicitProv = '', opts = {}) {
  const all = loadTechCacheAll();
  const bucket = normalizeProviderBucket(all[code]);
  const stamped = stampRecordTimestamp(record, explicitProv);
  const preserveActive = Boolean(opts && opts.preserveActiveProvider);
  const hasActive = Boolean(bucket.activeProvider && bucket.byProvider[bucket.activeProvider]);
  bucket.byProvider[stamped.provider] = stamped;
  if (!preserveActive || !hasActive || bucket.activeProvider === stamped.provider) {
    bucket.activeProvider = stamped.provider;
  }
  bucket.lastAccess = Date.now();
  all[code] = bucket;
  saveTechCacheAll(all, opts && opts.silent ? { silent: true } : undefined);
  return stamped;
}

export function setTechActiveProvider(code, prov) {
  const all = loadTechCacheAll();
  const bucket = normalizeProviderBucket(all[code]);
  if (!bucket.byProvider[prov]) return false;
  bucket.activeProvider = prov;
  bucket.lastAccess = Date.now();
  all[code] = bucket;
  saveTechCacheAll(all);
  return true;
}

export function loadMarketCacheBucket() {
  const raw = loadPersistentOrSessionJson(MARKET_AI_CACHE_KEY, null);
  return normalizeProviderBucket(raw);
}

export function getActiveMarketCache() {
  const b = loadMarketCacheBucket();
  return b.activeProvider ? b.byProvider[b.activeProvider] || null : null;
}

export function saveMarketCacheEntry(record, explicitProv = '', opts = {}) {
  const bucket = loadMarketCacheBucket();
  const stamped = stampRecordTimestamp(record, explicitProv);
  const preserveActive = Boolean(opts && opts.preserveActiveProvider);
  const hasActive = Boolean(bucket.activeProvider && bucket.byProvider[bucket.activeProvider]);
  bucket.byProvider[stamped.provider] = stamped;
  if (!preserveActive || !hasActive || bucket.activeProvider === stamped.provider) {
    bucket.activeProvider = stamped.provider;
  }
  bucket.lastAccess = Date.now();
  savePersistentAndSessionJson(MARKET_AI_CACHE_KEY, bucket, opts && opts.silent ? { silent: true } : undefined);
  return stamped;
}

export function setMarketActiveProvider(prov) {
  const bucket = loadMarketCacheBucket();
  if (!bucket.byProvider[prov]) return false;
  bucket.activeProvider = prov;
  bucket.lastAccess = Date.now();
  savePersistentAndSessionJson(MARKET_AI_CACHE_KEY, bucket);
  return true;
}

export function getFinCacheBucket(note) {
  if (!note || typeof note !== 'object') return { activeProvider: '', byProvider: {} };
  if (note.finAiByProvider && typeof note.finAiByProvider === 'object') {
    const migrated = {};
    for (const [k, v] of Object.entries(note.finAiByProvider)) {
      const nk = k === 'web' ? 'gemini_web' : k;
      if (!migrated[nk]) migrated[nk] = { ...v, provider: nk };
    }
    const keys = Object.keys(migrated);
    const rawAct = note.finAiActiveProvider === 'web' ? 'gemini_web' : note.finAiActiveProvider;
    const active = rawAct && migrated[rawAct] ? rawAct : keys[0] || '';
    return { activeProvider: active, byProvider: migrated };
  }
  if (note.finAi && note.finAi.summary) {
    const prov = inferProviderKey(note.finAi);
    return { activeProvider: prov, byProvider: { [prov]: { ...note.finAi, provider: prov } } };
  }
  return { activeProvider: '', byProvider: {} };
}

export function sanitizeFinQaItem(item) {
  if (!item || typeof item !== 'object') return null;
  const role = item.role === 'assistant' ? 'assistant' : item.role === 'user' ? 'user' : '';
  const text = String(item.text || '');
  if (!role || !text.trim()) return null;
  if (role === 'user') {
    return {
      role: 'user',
      text,
      ts: String(item.ts || ''),
    };
  }
  return {
    role: 'assistant',
    text,
    modelTag: String(item.modelTag || ''),
    sources: Array.isArray(item.sources) ? item.sources : [],
    searchQueries: Array.isArray(item.searchQueries) ? item.searchQueries : [],
    usage: item.usage && typeof item.usage === 'object' ? item.usage : null,
    ts: String(item.ts || ''),
  };
}

export function normalizeFinQaHistory(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const cleaned = [];
  for (const item of raw) {
    const sanitized = sanitizeFinQaItem(item);
    if (sanitized) cleaned.push(sanitized);
  }
  const sliced = cleaned.length > MAX_FIN_QA_HISTORY_ITEMS ? cleaned.slice(-MAX_FIN_QA_HISTORY_ITEMS) : cleaned;
  let startIdx = 0;
  while (startIdx < sliced.length && sliced[startIdx].role === 'assistant') startIdx += 1;
  return startIdx > 0 ? sliced.slice(startIdx) : sliced;
}

function resolveExplicitFinProvider(provider) {
  const p = String(provider || '').trim();
  if (!p) return '';
  if (p === 'web') return 'gemini_web';
  return AI_PROVIDER_META[p] ? p : '';
}

export function getFinQaHistory(note, provider = '') {
  const bucket = getFinCacheBucket(note);
  const prov = provider ? resolveExplicitFinProvider(provider) : bucket.activeProvider;
  const entry = prov ? bucket.byProvider[prov] : null;
  return normalizeFinQaHistory(entry?.qaHistory);
}

export function saveFinQaHistory(code, provider, history, metaPatch = {}) {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getFinCacheBucket(cur);
  const prov = resolveExplicitFinProvider(provider);
  const existing = prov ? bucket.byProvider[prov] : null;
  if (!existing) return null;
  const normalized = normalizeFinQaHistory(history);
  const updatedEntry = {
    ...existing,
    qaHistory: normalized,
  };
  if (metaPatch && typeof metaPatch === 'object') {
    if (metaPatch.basePrompt) updatedEntry.basePrompt = String(metaPatch.basePrompt);
    if (metaPatch.pdfName !== undefined) updatedEntry.pdfName = String(metaPatch.pdfName || '');
  }
  bucket.byProvider[prov] = updatedEntry;
  const nextActive = bucket.activeProvider || prov;
  notesAll[code] = {
    ...cur,
    finAi: bucket.byProvider[nextActive] || updatedEntry,
    finAiByProvider: bucket.byProvider,
    finAiActiveProvider: nextActive,
  };
  saveAllNotes(notesAll);
  return normalized;
}

export function clearFinQaHistory(code, provider = '') {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getFinCacheBucket(cur);
  const prov = provider ? resolveExplicitFinProvider(provider) : bucket.activeProvider;
  if (!prov || !bucket.byProvider[prov]) return false;
  saveFinQaHistory(code, prov, []);
  return true;
}

export function saveFinCacheEntry(code, record, explicitProv = '', opts = {}) {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getFinCacheBucket(cur);
  const stamped = stampRecordTimestamp(record, explicitProv);
  if (record && Object.prototype.hasOwnProperty.call(record, 'qaHistory')) {
    stamped.qaHistory = normalizeFinQaHistory(record.qaHistory);
  } else {
    delete stamped.qaHistory;
  }
  const preserveActive = Boolean(opts && opts.preserveActiveProvider);
  const hasActive = Boolean(bucket.activeProvider && bucket.byProvider[bucket.activeProvider]);
  bucket.byProvider[stamped.provider] = stamped;
  const shouldSwitch = !preserveActive || !hasActive || bucket.activeProvider === stamped.provider;
  const nextActive = shouldSwitch ? stamped.provider : bucket.activeProvider;
  notesAll[code] = {
    ...cur,
    finAi: bucket.byProvider[nextActive] || stamped,
    finAiByProvider: bucket.byProvider,
    finAiActiveProvider: nextActive,
  };
  saveAllNotes(notesAll, opts && opts.silent ? { silent: true } : undefined);
  return stamped;
}

export function setFinActiveProvider(code, prov) {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getFinCacheBucket(cur);
  if (!bucket.byProvider[prov]) return false;
  notesAll[code] = {
    ...cur,
    finAi: bucket.byProvider[prov],
    finAiByProvider: bucket.byProvider,
    finAiActiveProvider: prov,
  };
  saveAllNotes(notesAll);
  return true;
}

export function getOutlookCacheBucket(note) {
  if (!note || typeof note !== 'object') return { activeProvider: '', byProvider: {} };
  if (note.outlookByProvider && typeof note.outlookByProvider === 'object') {
    const migrated = {};
    for (const [k, v] of Object.entries(note.outlookByProvider)) {
      const nk = k === 'web' ? 'gemini_web' : k;
      if (!migrated[nk]) migrated[nk] = { ...v, provider: nk };
    }
    const keys = Object.keys(migrated);
    const rawAct = note.outlookActiveProvider === 'web' ? 'gemini_web' : note.outlookActiveProvider;
    const active = rawAct && migrated[rawAct] ? rawAct : keys[0] || '';
    return { activeProvider: active, byProvider: migrated };
  }
  return { activeProvider: '', byProvider: {} };
}

export function isCacheEntryFromToday(entry, todayStr = todayLocalISO()) {
  const ts = String(entry?.updatedAt || '').trim();
  if (!ts) return false;
  return ts.slice(0, 10) === todayStr;
}

export function planAutoStockLocalDiag({
  fromCache = false,
  force = false,
  isEtf = false,
  reason = 'load',
  today = todayLocalISO(),
  techLocalEntry = null,
  finLocalEntry = null,
  outlookLocalEntry = null,
} = {}) {
  const refreshAll = Boolean(force) || (reason !== 'watchlist_add' && !fromCache);
  const checkFresh = reason === 'watchlist_add';
  const needs = (entry) => {
    if (refreshAll) return true;
    if (!entry) return true;
    if (checkFresh && !isCacheEntryFromToday(entry, today)) return true;
    return false;
  };
  return {
    tech: needs(techLocalEntry),
    financials: !isEtf && needs(finLocalEntry),
    outlook: needs(outlookLocalEntry),
  };
}

export function planAutoMarketLocalDiag({
  fromCache = false,
  force = false,
  marketLocalEntry = null,
} = {}) {
  return {
    ai: Boolean(force) || !fromCache || !marketLocalEntry,
  };
}

export function saveOutlookCacheEntry(code, outlookObj, meta = {}, explicitProv = '', opts = {}) {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getOutlookCacheBucket(cur);
  const o = outlookObj || {};
  const nowTs = nowLocalDateTimeStr();
  const rawTs = String(meta.updatedAt || '').trim();
  const fullTs = /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(rawTs) ? rawTs : nowTs;
  const prov = inferProviderKey({ modelTag: meta.modelTag, provider: explicitProv }, explicitProv);
  const preserveActive = Boolean(opts && opts.preserveActiveProvider);
  const preserveUserFields = Boolean(opts && opts.preserveUserFields);
  const hasActive = Boolean(bucket.activeProvider && bucket.byProvider[bucket.activeProvider]);
  const prevEntry = bucket.byProvider[prov] || null;
  const hasNewTarget =
    o.suggestedTargetPrice !== undefined &&
    o.suggestedTargetPrice !== null &&
    o.suggestedTargetPrice !== '' &&
    Number.isFinite(Number(o.suggestedTargetPrice)) &&
    Number(o.suggestedTargetPrice) > 0;
  const explicitTargetField =
    Object.prototype.hasOwnProperty.call(o, 'suggestedTargetPrice') ||
    Object.prototype.hasOwnProperty.call(o, 'horizonTargets');
  const medFallbackPrice =
    !hasNewTarget &&
    o.horizonTargets &&
    o.horizonTargets.medium &&
    Number.isFinite(Number(o.horizonTargets.medium.price)) &&
    Number(o.horizonTargets.medium.price) > 0
      ? Number(o.horizonTargets.medium.price)
      : null;
  const resolvedEntryTarget = hasNewTarget ? Number(o.suggestedTargetPrice) : medFallbackPrice;
  const hasEntryTarget = resolvedEntryTarget !== null;
  const rawBasis = typeof o.targetPriceBasis === 'string' ? o.targetPriceBasis.trim() : '';
  const fallbackNoTargetBasis =
    !hasEntryTarget && o.horizonTargets && o.horizonTargets.medium && o.horizonTargets.medium.basis
      ? String(o.horizonTargets.medium.basis).trim()
      : '';
  const modelTag = meta.modelTag || AI_PROVIDER_META[prov]?.label || prov;
  const keepsPrevTopTarget =
    !preserveUserFields &&
    !explicitTargetField &&
    cur.targetPrice !== null &&
    cur.targetPrice !== undefined &&
    cur.targetPrice !== '';
  const entry = {
    provider: prov,
    modelTag,
    thesis: preserveUserFields ? (o.thesis || '') : (o.thesis || cur.thesis || ''),
    outlook: preserveUserFields ? (o.outlook || '') : (o.outlook || cur.outlook || ''),
    catalysts: preserveUserFields ? (o.catalysts || '') : (o.catalysts || cur.catalysts || ''),
    risks: preserveUserFields ? (o.risks || '') : (o.risks || cur.risks || ''),
    targetPrice: resolvedEntryTarget,
    targetPriceSource: hasEntryTarget ? prov : '',
    targetPriceModelTag: hasEntryTarget ? modelTag : '',
    targetPriceBasis: rawBasis || fallbackNoTargetBasis || '',
    horizons: o.horizons || null,
    horizonTargets: o.horizonTargets || null,
    stopLossPrice: preserveUserFields ? (o.suggestedStopLoss ?? null) : (o.suggestedStopLoss ?? cur.stopLossPrice ?? null),
    outlookSources: meta.sources || [],
    outlookSearchQueries: meta.searchQueries || [],
    shareUrl: String(meta.shareUrl || '').trim(),
    updatedAt: fullTs,
  };
  bucket.byProvider[prov] = entry;

  const shouldSwitchActive = !preserveActive || !hasActive || bucket.activeProvider === prov;
  const nextActive = shouldSwitchActive ? prov : bucket.activeProvider;

  let shouldUpdateTopLevel = shouldSwitchActive;
  if (shouldUpdateTopLevel && preserveUserFields) {
    const hasFinitePrice = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
    const normText = (v) => String(v ?? '').trim();
    const normPrice = (v) => (hasFinitePrice(v) ? Number(v) : null);
    const curHasUserContent =
      Boolean(normText(cur.thesis)) ||
      Boolean(normText(cur.outlook)) ||
      Boolean(normText(cur.catalysts)) ||
      Boolean(normText(cur.risks)) ||
      hasFinitePrice(cur.targetPrice) ||
      hasFinitePrice(cur.stopLossPrice);
    if (curHasUserContent) {
      const topMatchesPrevEntry = Boolean(
        prevEntry &&
          normText(cur.thesis) === normText(prevEntry.thesis) &&
          normText(cur.outlook) === normText(prevEntry.outlook) &&
          normText(cur.catalysts) === normText(prevEntry.catalysts) &&
          normText(cur.risks) === normText(prevEntry.risks) &&
          normPrice(cur.targetPrice) === normPrice(prevEntry.targetPrice) &&
          normPrice(cur.stopLossPrice) === normPrice(prevEntry.stopLossPrice)
      );
      if (!topMatchesPrevEntry) {
        shouldUpdateTopLevel = false;
      }
    }
  }

  if (!shouldUpdateTopLevel) {
    notesAll[code] = {
      ...cur,
      outlookByProvider: bucket.byProvider,
      outlookActiveProvider: nextActive,
    };
  } else {
    const nextTopTarget = keepsPrevTopTarget ? cur.targetPrice : entry.targetPrice;
    const nextTopSource = keepsPrevTopTarget ? (cur.targetPriceSource || '') : entry.targetPriceSource;
    const nextTopModelTag = keepsPrevTopTarget ? (cur.targetPriceModelTag || '') : entry.targetPriceModelTag;
    const nextTopBasis = keepsPrevTopTarget ? (cur.targetPriceBasis || '') : entry.targetPriceBasis;
    const nextTopUpdatedAt = hasEntryTarget
      ? entry.updatedAt
      : (keepsPrevTopTarget ? (cur.targetPriceUpdatedAt || cur.updatedAt || entry.updatedAt) : '');
    const nextTopHorizon = hasEntryTarget
      ? (['short', 'medium', 'long'].includes(cur.targetPriceHorizon) && bucket.activeProvider === prov ? cur.targetPriceHorizon : 'medium')
      : (keepsPrevTopTarget ? (cur.targetPriceHorizon || '') : '');
    const nextTopHorizonTargets = keepsPrevTopTarget ? (cur.horizonTargets || null) : entry.horizonTargets;

    notesAll[code] = {
      ...cur,
      thesis: entry.thesis,
      outlook: entry.outlook,
      catalysts: entry.catalysts,
      risks: entry.risks,
      targetPrice: nextTopTarget,
      targetPriceSource: nextTopSource,
      targetPriceModelTag: nextTopModelTag,
      targetPriceBasis: nextTopBasis,
      targetPriceUpdatedAt: nextTopUpdatedAt,
      targetPriceHorizon: nextTopHorizon,
      horizons: entry.horizons || cur.horizons || null,
      horizonTargets: nextTopHorizonTargets,
      stopLossPrice: entry.stopLossPrice,
      outlookSources: entry.outlookSources,
      outlookSearchQueries: entry.outlookSearchQueries,
      outlookShareUrl: entry.shareUrl,
      updatedAt: entry.updatedAt,
      outlookByProvider: bucket.byProvider,
      outlookActiveProvider: nextActive,
    };
  }
  saveAllNotes(notesAll, opts && opts.silent ? { silent: true } : undefined);
  return entry;
}

export function setOutlookActiveProvider(code, prov) {
  const notesAll = loadAllNotes();
  const cur = notesAll[code] || {};
  const bucket = getOutlookCacheBucket(cur);
  const entry = bucket.byProvider[prov];
  if (!entry) return false;
  const entryTp = Number(entry.targetPrice);
  const hasEntryTp = Number.isFinite(entryTp) && entryTp > 0;
  notesAll[code] = {
    ...cur,
    thesis: entry.thesis ?? '',
    outlook: entry.outlook ?? '',
    catalysts: entry.catalysts ?? '',
    risks: entry.risks ?? '',
    targetPrice: hasEntryTp ? entryTp : null,
    targetPriceSource: hasEntryTp ? (entry.targetPriceSource || prov) : '',
    targetPriceModelTag: hasEntryTp ? (entry.targetPriceModelTag || entry.modelTag || '') : '',
    targetPriceBasis: entry.targetPriceBasis || '',
    targetPriceUpdatedAt: hasEntryTp ? (entry.updatedAt || '') : '',
    targetPriceHorizon: hasEntryTp ? (entry.horizonTargets ? 'medium' : 'legacy') : '',
    horizons: entry.horizons || null,
    horizonTargets: entry.horizonTargets || null,
    stopLossPrice: entry.stopLossPrice ?? null,
    outlookSources: entry.outlookSources || [],
    outlookSearchQueries: entry.outlookSearchQueries || [],
    outlookShareUrl: entry.shareUrl || '',
    updatedAt: entry.updatedAt || '',
    outlookByProvider: bucket.byProvider,
    outlookActiveProvider: prov,
  };
  saveAllNotes(notesAll);
  return true;
}

export function renderProviderCacheBar(elId, kind, bucket) {
  const el = document.getElementById(elId);
  if (!el) return;
  const byProv = (bucket && bucket.byProvider) || {};
  const keys = AI_PROVIDER_ORDER.filter((k) => Boolean(byProv[k]));
  if (!keys.length) {
    el.classList.add('hidden');
    el.innerHTML = '';
    return;
  }
  const active = bucket.activeProvider;
  const activeShareHtml = active && byProv[active] ? renderShareLinkBadgeHtml(byProv[active].shareUrl) : '';
  const pills = keys
    .map((k) => {
      const meta = AI_PROVIDER_META[k] || { label: k, icon: '🤖', activeCls: 'bg-sky-500/15 text-sky-300 border-sky-500 font-semibold', idleCls: 'bg-slate-900 text-slate-300 border-slate-700 hover:border-sky-500' };
      const rec = byProv[k];
      const isActive = k === active;
      const shortTs = formatShortCacheTime(rec.updatedAt);
      const fullTitle = `${meta.label}｜${rec.modelTag || rec.model || ''}｜最後更新：${rec.updatedAt || '--'}（點擊立即切換，不消耗 Token）`;
      return `<button type="button" data-cache-kind="${kind}" data-cache-prov="${k}" title="${escapeHtml(fullTitle)}"
        class="js-cache-switch-btn inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] transition ${isActive ? meta.activeCls : meta.idleCls}">
        <span>${meta.icon} ${meta.label}</span>
        <span class="text-[10px] font-mono ${isActive ? 'text-slate-200' : 'text-slate-400'}">${escapeHtml(shortTs)}</span>
      </button>`;
    })
    .join('');
  el.className = 'flex flex-wrap items-center gap-1.5 rounded-xl bg-slate-900/70 border border-slate-800 px-3 py-2 text-[11px]';
  el.innerHTML = `<span class="text-slate-400 font-semibold">📦 已存分析（0 Token 切換）：</span>${pills}${activeShareHtml ? `<div class="ml-auto flex items-center">${activeShareHtml}</div>` : ''}`;
}
