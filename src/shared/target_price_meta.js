// 共用目標價來源與計算依據解析模組（零 DOM 依賴）

export const TARGET_PRICE_SOURCE_META = Object.freeze({
  local: {
    icon: '⚡',
    shortLabel: '本機',
    label: '本機診斷引擎（免 Key）',
    badgeClass: 'tp-src-local',
    isLocal: true,
    isAi: false,
  },
  gemini: {
    icon: '🤖',
    shortLabel: 'Gemini',
    label: 'Gemini AI',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  claude: {
    icon: '🤖',
    shortLabel: 'Claude',
    label: 'Claude AI',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  openai: {
    icon: '🤖',
    shortLabel: 'OpenAI',
    label: 'OpenAI AI',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  ollama: {
    icon: '🦙',
    shortLabel: 'Ollama',
    label: '本機 Ollama AI',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  gemini_web: {
    icon: '💬',
    shortLabel: 'Gemini 網頁',
    label: 'Gemini 網頁版匯入',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  chatgpt_web: {
    icon: '💬',
    shortLabel: 'ChatGPT 網頁',
    label: 'ChatGPT 網頁版匯入',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  claude_web: {
    icon: '💬',
    shortLabel: 'Claude 網頁',
    label: 'Claude 網頁版匯入',
    badgeClass: 'tp-src-ai',
    isLocal: false,
    isAi: true,
  },
  manual: {
    icon: '✏️',
    shortLabel: '手動',
    label: '手動設定（看盤頁筆記）',
    badgeClass: 'tp-src-manual',
    isLocal: false,
    isAi: false,
  },
  ledger_import: {
    icon: '↳',
    shortLabel: '匯入舊筆記',
    label: '自帳務舊筆記匯入',
    badgeClass: 'tp-src-legacy',
    isLocal: false,
    isAi: false,
  },
  legacy_ledger: {
    icon: '📁',
    shortLabel: '舊資料',
    label: '帳務本舊欄位（stock.analysis）',
    badgeClass: 'tp-src-legacy',
    isLocal: false,
    isAi: false,
  },
});

export const PROVIDER_DISPLAY_ORDER = Object.freeze([
  'gemini',
  'claude',
  'openai',
  'ollama',
  'gemini_web',
  'chatgpt_web',
  'claude_web',
  'local',
]);

const NON_PROVIDER_KEYS = new Set(['manual', 'ledger_import', 'legacy_ledger']);

export function normalizeSourceKey(key) {
  const k = String(key || '').trim();
  if (!k) return '';
  return k === 'web' ? 'gemini_web' : k;
}

export function isAiSourceKey(key) {
  const k = normalizeSourceKey(key);
  return Boolean(TARGET_PRICE_SOURCE_META[k]?.isAi);
}

function toPosPrice(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function getMetaOrFallback(sourceKey) {
  const k = normalizeSourceKey(sourceKey);
  if (TARGET_PRICE_SOURCE_META[k]) return TARGET_PRICE_SOURCE_META[k];
  if (k) {
    return {
      icon: '🤖',
      shortLabel: k,
      label: k,
      badgeClass: 'tp-src-ai',
      isLocal: false,
      isAi: true,
    };
  }
  return TARGET_PRICE_SOURCE_META.manual;
}

export function resolveStockAnalysis(stock, notesByCode) {
  const code = String(stock?.code || '').trim();
  if (
    code &&
    notesByCode &&
    typeof notesByCode === 'object' &&
    !Array.isArray(notesByCode) &&
    Object.prototype.hasOwnProperty.call(notesByCode, code) &&
    notesByCode[code] &&
    typeof notesByCode[code] === 'object' &&
    !Array.isArray(notesByCode[code])
  ) {
    return { analysis: notesByCode[code], fromNotes: true };
  }
  const fallback =
    stock && stock.analysis && typeof stock.analysis === 'object' && !Array.isArray(stock.analysis)
      ? stock.analysis
      : {};
  return { analysis: fallback, fromNotes: false };
}

export function getDefaultTargetPriceBasis(sourceKey, modelTag = '') {
  const k = normalizeSourceKey(sourceKey);
  const meta = getMetaOrFallback(k);
  if (k === 'local') {
    return '由「基本面與展望」本機診斷引擎（免 Key）推算：一般個股依基本面評級技術乘數（1.07x～1.24x）與合理本益比估值（TTM／年化 EPS × 10～28x）採 55%／45% 混算（區間限制 +4%～+45%）；ETF 依分類基準乘數與 52 週位階加減碼調整，最後按台股升降檔位取整。（重載看盤頁可顯示本次實際參數算式）';
  }
  if (isAiSourceKey(k)) {
    return `由 ${modelTag || meta.label} 於「基本面與展望」分頁依近半年月營收、近四季財報、52 週位階與 20MA 乖離綜合評估（此筆舊快取尚未記錄拆解算式，重跑「基本面與展望」AI 可自動補上估算依據）。`;
  }
  if (k === 'manual') {
    return '由使用者於看盤頁「基本面與展望 → 個人目標價」手動輸入並儲存。';
  }
  if (k === 'ledger_import') {
    return '自帳務本舊欄位（stock.analysis）匯入至看盤頁研究筆記。';
  }
  return '讀取自帳務本舊欄位（stock.analysis），看盤頁尚未建立此股研究筆記；前往「看盤 → 基本面與展望」儲存或清空目標價後將自動改以看盤頁為準。';
}

export function resolveTargetPriceMeta(stock, notesByCode) {
  const { analysis, fromNotes } = resolveStockAnalysis(stock, notesByCode);
  const targetPrice = toPosPrice(analysis.targetPrice);

  const rawByProv =
    analysis.outlookByProvider &&
    typeof analysis.outlookByProvider === 'object' &&
    !Array.isArray(analysis.outlookByProvider)
      ? analysis.outlookByProvider
      : {};

  const byProv = {};
  for (const [rawKey, val] of Object.entries(rawByProv)) {
    if (!val || typeof val !== 'object' || Array.isArray(val)) continue;
    const nk = normalizeSourceKey(rawKey);
    if (!nk) continue;
    if (!byProv[nk]) byProv[nk] = val;
  }

  const orderedKeys = [
    ...PROVIDER_DISPLAY_ORDER.filter((k) => Boolean(byProv[k])),
    ...Object.keys(byProv).filter((k) => !PROVIDER_DISPLAY_ORDER.includes(k)),
  ];

  const alternatives = [];
  for (const provKey of orderedKeys) {
    const rec = byProv[provKey];
    const tp = toPosPrice(rec.targetPrice);
    if (tp === null) continue;
    const pMeta = getMetaOrFallback(provKey);
    const recModelTag = String(rec.targetPriceModelTag || rec.modelTag || pMeta.label || '').trim();
    const recBasis =
      String(rec.targetPriceBasis || '').trim() || getDefaultTargetPriceBasis(provKey, recModelTag);
    alternatives.push({
      provider: provKey,
      icon: pMeta.icon,
      shortLabel: pMeta.shortLabel,
      label: pMeta.label,
      badgeClass: pMeta.badgeClass,
      modelTag: recModelTag,
      targetPrice: tp,
      targetPriceBasis: recBasis,
      updatedAt: String(rec.updatedAt || '').trim(),
      isLocal: Boolean(pMeta.isLocal),
      isAi: Boolean(pMeta.isAi),
      isActive: false,
    });
  }

  const hasLocalRef = alternatives.some((a) => a.isLocal);
  const hasAiRef = alternatives.some((a) => a.isAi);
  const hasBothLocalAndAi = hasLocalRef && hasAiRef;

  if (targetPrice === null) {
    return {
      targetPrice: null,
      fromNotes,
      sourceKey: '',
      icon: '',
      shortLabel: '',
      label: '',
      badgeClass: '',
      modelTag: '',
      basis: '',
      updatedAt: String(analysis.updatedAt || '').trim(),
      isLocal: false,
      isAi: false,
      hasLocalRef,
      hasAiRef,
      hasBothLocalAndAi,
      alternatives,
    };
  }

  let sourceKey = '';
  if (!fromNotes) {
    sourceKey = 'legacy_ledger';
  } else {
    const explicit = normalizeSourceKey(analysis.targetPriceSource);
    if (explicit) {
      sourceKey = explicit;
    } else {
      const activeProv = normalizeSourceKey(analysis.outlookActiveProvider);
      const activeTp = activeProv && byProv[activeProv] ? toPosPrice(byProv[activeProv].targetPrice) : null;
      if (activeTp !== null && Math.abs(activeTp - targetPrice) < 1e-6) {
        sourceKey = activeProv;
      } else {
        const matchedAlt = alternatives.find((a) => Math.abs(a.targetPrice - targetPrice) < 1e-6);
        sourceKey = matchedAlt ? matchedAlt.provider : 'manual';
      }
    }
  }

  const meta = getMetaOrFallback(sourceKey);
  const matchedEntry = !NON_PROVIDER_KEYS.has(sourceKey) ? byProv[sourceKey] || null : null;
  const modelTag = String(
    analysis.targetPriceModelTag || matchedEntry?.targetPriceModelTag || matchedEntry?.modelTag || meta.label || '',
  ).trim();
  const basis =
    String(analysis.targetPriceBasis || matchedEntry?.targetPriceBasis || '').trim() ||
    getDefaultTargetPriceBasis(sourceKey, modelTag);
  const updatedAt = String(
    analysis.targetPriceUpdatedAt || matchedEntry?.updatedAt || analysis.updatedAt || '',
  ).trim();

  for (const alt of alternatives) {
    if (alt.provider === sourceKey && Math.abs(alt.targetPrice - targetPrice) < 1e-6) {
      alt.isActive = true;
    }
  }

  return {
    targetPrice,
    fromNotes,
    sourceKey,
    icon: meta.icon,
    shortLabel: meta.shortLabel,
    label: meta.label,
    badgeClass: meta.badgeClass,
    modelTag,
    basis,
    updatedAt,
    isLocal: Boolean(meta.isLocal),
    isAi: Boolean(meta.isAi),
    hasLocalRef,
    hasAiRef,
    hasBothLocalAndAi,
    alternatives,
  };
}
