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

export const HORIZON_META = Object.freeze({
  short: { key: 'short', shortLabel: '短', label: '短期', range: '1~3個月' },
  medium: { key: 'medium', shortLabel: '中', label: '中期', range: '2~4季' },
  long: { key: 'long', shortLabel: '長', label: '長期', range: '1~3年+' },
});

export const HORIZON_KEYS = Object.freeze(['short', 'medium', 'long']);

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

function normalizeHorizonTargetsMap(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const out = {};
  let hasAny = false;
  for (const hk of HORIZON_KEYS) {
    const item = raw[hk];
    if (!item) continue;
    const p = typeof item === 'object' ? toPosPrice(item.price ?? item.targetPrice) : toPosPrice(item);
    if (p === null) continue;
    out[hk] = {
      price: p,
      basis: typeof item === 'object' ? String(item.basis || item.note || '').trim() : '',
    };
    hasAny = true;
  }
  return hasAny ? out : null;
}

function extractNoTargetNotes(rawHorizonTargets) {
  const notes = [];
  if (!rawHorizonTargets || typeof rawHorizonTargets !== 'object' || Array.isArray(rawHorizonTargets)) {
    return notes;
  }
  for (const hk of HORIZON_KEYS) {
    const it = rawHorizonTargets[hk];
    if (it && typeof it === 'object' && String(it.basis || it.note || '').trim()) {
      notes.push({
        key: hk,
        label: HORIZON_META[hk].label,
        basis: String(it.basis || it.note).trim(),
      });
    }
  }
  return notes;
}

function buildHorizonDetails(rawHorizonTargets) {
  const details = [];
  if (!rawHorizonTargets || typeof rawHorizonTargets !== 'object' || Array.isArray(rawHorizonTargets)) {
    return details;
  }
  for (const hk of HORIZON_KEYS) {
    const it = rawHorizonTargets[hk];
    if (!it) continue;
    const price = typeof it === 'object' ? toPosPrice(it.price ?? it.targetPrice) : toPosPrice(it);
    const basis = typeof it === 'object' ? String(it.basis || it.note || '').trim() : '';
    if (price === null && !basis) continue;
    details.push({
      key: hk,
      shortLabel: HORIZON_META[hk].shortLabel,
      label: HORIZON_META[hk].label,
      price,
      basis,
    });
  }
  return details;
}

export function resolveTargetPriceMeta(stock, notesByCode, opts = {}) {
  const horizonOverride =
    opts && ['short', 'medium', 'long'].includes(opts.horizonOverride)
      ? opts.horizonOverride
      : null;
  const { analysis, fromNotes } = resolveStockAnalysis(stock, notesByCode);
  let targetPrice = toPosPrice(analysis.targetPrice);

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

  const activeProvHint = normalizeSourceKey(analysis.outlookActiveProvider);
  const alternatives = [];
  const allProviderRefs = [];
  for (const provKey of orderedKeys) {
    const rec = byProv[provKey];
    const hTargets = normalizeHorizonTargetsMap(rec.horizonTargets);
    // 僅以明確目標價或中期目標作為代表價，不可拿短期／長期參考價冒充中期價
    const tp = toPosPrice(rec.targetPrice) ?? (hTargets?.medium?.price || null);
    const hasAnyPrice = Boolean(tp !== null || hTargets);
    const pMeta = getMetaOrFallback(provKey);
    const recModelTag = String(rec.targetPriceModelTag || rec.modelTag || pMeta.label || '').trim();
    const rawRecBasis = String(rec.targetPriceBasis || '').trim();
    const recBasis = rawRecBasis || (hasAnyPrice ? getDefaultTargetPriceBasis(provKey, recModelTag) : '');
    const updatedAt = String(rec.updatedAt || '').trim();
    const noTargetNotes = extractNoTargetNotes(rec.horizonTargets);
    const stopLossPrice = toPosPrice(rec.stopLossPrice);

    allProviderRefs.push({
      provider: provKey,
      icon: pMeta.icon,
      shortLabel: pMeta.shortLabel,
      label: pMeta.label,
      badgeClass: pMeta.badgeClass,
      modelTag: recModelTag,
      targetPrice: tp,
      targetPriceBasis: recBasis,
      updatedAt,
      horizonTargets: hTargets,
      noTargetNotes,
      hasAnyPrice,
      stopLossPrice,
      isLegacy: !hTargets && tp !== null,
      isLocal: Boolean(pMeta.isLocal),
      isAi: Boolean(pMeta.isAi),
      isActive: false,
      isSelectedProvider: provKey === activeProvHint,
    });

    if (!hasAnyPrice) continue;
    alternatives.push({
      provider: provKey,
      icon: pMeta.icon,
      shortLabel: pMeta.shortLabel,
      label: pMeta.label,
      badgeClass: pMeta.badgeClass,
      modelTag: recModelTag,
      targetPrice: tp,
      targetPriceBasis: recBasis,
      updatedAt,
      horizonTargets: hTargets,
      isLegacy: !hTargets,
      isLocal: Boolean(pMeta.isLocal),
      isAi: Boolean(pMeta.isAi),
      isActive: false,
    });
  }

  const hasLocalRef = alternatives.some((a) => a.isLocal);
  const hasAiRef = alternatives.some((a) => a.isAi);
  const hasBothLocalAndAi = hasLocalRef && hasAiRef;
  const fallbackHorizons =
    (activeProvHint && byProv[activeProvHint]?.horizons) || analysis.horizons || null;
  const activeProvStopPrice = activeProvHint && byProv[activeProvHint] ? toPosPrice(byProv[activeProvHint].stopLossPrice) : null;
  const activeStopLossMeta = activeProvHint ? getMetaOrFallback(activeProvHint) : null;
  const activeStopLossRef = activeProvStopPrice
    ? {
        price: activeProvStopPrice,
        provider: activeProvHint,
        icon: activeStopLossMeta.icon,
        shortLabel: activeStopLossMeta.shortLabel,
        label: activeStopLossMeta.label,
      }
    : null;

  if (targetPrice === null) {
    const activeProvEntry = activeProvHint ? byProv[activeProvHint] || null : null;
    const activeProvMeta = activeProvHint ? getMetaOrFallback(activeProvHint) : null;
    const activeProviderLabel = activeProvEntry
      ? String(activeProvEntry.targetPriceModelTag || activeProvEntry.modelTag || activeProvMeta.label || activeProvHint).trim()
      : '';
    const rawActiveHT = activeProvEntry?.horizonTargets || analysis.horizonTargets || null;
    const activeHorizonTargets = normalizeHorizonTargetsMap(rawActiveHT);
    const activeHorizonDetails = buildHorizonDetails(rawActiveHT);
    const noTargetNotes = extractNoTargetNotes(rawActiveHT);
    const noTargetReason = String(analysis.targetPriceBasis || activeProvEntry?.targetPriceBasis || '').trim();

    // 若呼叫端指定全域視角（如持股總表「看短／看長」）且目前作用中來源該期有正價，直接套用該期
    if (horizonOverride && activeHorizonTargets && activeHorizonTargets[horizonOverride] && activeProvHint) {
      const hMeta = HORIZON_META[horizonOverride];
      for (const alt of alternatives) {
        if (alt.provider === activeProvHint) alt.isActive = true;
      }
      for (const ref of allProviderRefs) {
        if (ref.provider === activeProvHint) ref.isActive = true;
      }
      return {
        targetPrice: activeHorizonTargets[horizonOverride].price,
        fromNotes,
        sourceKey: activeProvHint,
        activeProviderKey: activeProvHint,
        icon: activeProvMeta.icon,
        shortLabel: activeProvMeta.shortLabel,
        label: activeProvMeta.label,
        badgeClass: activeProvMeta.badgeClass,
        modelTag: activeProviderLabel || activeProvMeta.label,
        basis: activeHorizonTargets[horizonOverride].basis || noTargetReason || getDefaultTargetPriceBasis(activeProvHint, activeProviderLabel),
        updatedAt: String(activeProvEntry?.updatedAt || analysis.updatedAt || '').trim(),
        horizonKey: horizonOverride,
        horizonShort: hMeta.shortLabel,
        horizonLabel: `${hMeta.label} · ${hMeta.range}`,
        activeHorizonTargets,
        activeHorizonDetails,
        activeProviderLabel,
        noTargetReason,
        noTargetNotes,
        horizons: fallbackHorizons,
        isGlobalOverride: true,
        isLocal: Boolean(activeProvMeta.isLocal),
        isAi: Boolean(activeProvMeta.isAi),
        hasLocalRef,
        hasAiRef,
        hasBothLocalAndAi,
        alternatives,
        allProviderRefs,
        activeStopLossRef,
      };
    }

    return {
      targetPrice: null,
      fromNotes,
      sourceKey: '',
      activeProviderKey: activeProvHint || '',
      icon: '',
      shortLabel: '',
      label: '',
      badgeClass: '',
      modelTag: '',
      basis: '',
      updatedAt: String(analysis.updatedAt || '').trim(),
      horizonKey: '',
      horizonShort: '',
      horizonLabel: '',
      activeHorizonTargets,
      activeHorizonDetails,
      activeProviderLabel,
      noTargetReason,
      noTargetNotes,
      horizons: fallbackHorizons,
      isGlobalOverride: false,
      isLocal: false,
      isAi: false,
      hasLocalRef,
      hasAiRef,
      hasBothLocalAndAi,
      alternatives,
      allProviderRefs,
      activeStopLossRef,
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
  const rawActiveHTPos = matchedEntry?.horizonTargets || analysis.horizonTargets || null;
  const activeHorizonTargets = normalizeHorizonTargetsMap(rawActiveHTPos);
  const activeHorizonDetails = buildHorizonDetails(rawActiveHTPos);
  const storedHorizon = ['short', 'medium', 'long', 'manual'].includes(analysis.targetPriceHorizon)
    ? analysis.targetPriceHorizon
    : (sourceKey === 'manual' ? 'manual' : (activeHorizonTargets ? 'medium' : 'legacy'));

  let horizonKey = storedHorizon;
  let modelTag = String(
    analysis.targetPriceModelTag || matchedEntry?.targetPriceModelTag || matchedEntry?.modelTag || meta.label || '',
  ).trim();
  let basis =
    String(analysis.targetPriceBasis || matchedEntry?.targetPriceBasis || '').trim() ||
    getDefaultTargetPriceBasis(sourceKey, modelTag);
  const updatedAt = String(
    analysis.targetPriceUpdatedAt || matchedEntry?.updatedAt || analysis.updatedAt || '',
  ).trim();

  let isGlobalOverride = false;
  if (horizonOverride && activeHorizonTargets && activeHorizonTargets[horizonOverride]) {
    targetPrice = activeHorizonTargets[horizonOverride].price;
    basis = activeHorizonTargets[horizonOverride].basis || basis;
    horizonKey = horizonOverride;
    isGlobalOverride = true;
  } else if (
    !horizonOverride &&
    activeHorizonTargets &&
    ['short', 'medium', 'long'].includes(storedHorizon) &&
    activeHorizonTargets[storedHorizon]
  ) {
    if (Math.abs(activeHorizonTargets[storedHorizon].price - targetPrice) < 1e-6) {
      basis = activeHorizonTargets[storedHorizon].basis || basis;
    }
  }

  const hMeta = HORIZON_META[horizonKey] || null;
  const horizonShort = hMeta ? hMeta.shortLabel : (horizonKey === 'manual' ? '手' : '');
  const horizonLabel = hMeta
    ? `${hMeta.label} · ${hMeta.range}`
    : (horizonKey === 'manual' ? '手動設定' : '舊快取 · 單一目標');
  const horizons = matchedEntry?.horizons || fallbackHorizons || null;

  for (const alt of alternatives) {
    if (alt.provider === sourceKey) {
      alt.isActive = true;
    }
  }
  for (const ref of allProviderRefs) {
    if (ref.provider === sourceKey) {
      ref.isActive = true;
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
    horizonKey,
    horizonShort,
    horizonLabel,
    activeHorizonTargets,
    activeHorizonDetails,
    horizons,
    isGlobalOverride,
    isLocal: Boolean(meta.isLocal),
    isAi: Boolean(meta.isAi),
    hasLocalRef,
    hasAiRef,
    hasBothLocalAndAi,
    alternatives,
    allProviderRefs,
    activeStopLossRef,
  };
}
