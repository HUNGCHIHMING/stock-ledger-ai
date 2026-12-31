/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
  // src/shared/format.js
  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function todayLocalISO(date = /* @__PURE__ */ new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  // src/shared/target_price_meta.js
  var TARGET_PRICE_SOURCE_META = Object.freeze({
    local: {
      icon: "⚡",
      shortLabel: "本機",
      label: "本機診斷引擎（免 Key）",
      badgeClass: "tp-src-local",
      isLocal: true,
      isAi: false
    },
    gemini: {
      icon: "🤖",
      shortLabel: "Gemini",
      label: "Gemini AI",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    claude: {
      icon: "🤖",
      shortLabel: "Claude",
      label: "Claude AI",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    openai: {
      icon: "🤖",
      shortLabel: "OpenAI",
      label: "OpenAI AI",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    ollama: {
      icon: "🦙",
      shortLabel: "Ollama",
      label: "本機 Ollama AI",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    gemini_web: {
      icon: "💬",
      shortLabel: "Gemini 網頁",
      label: "Gemini 網頁版匯入",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    chatgpt_web: {
      icon: "💬",
      shortLabel: "ChatGPT 網頁",
      label: "ChatGPT 網頁版匯入",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    claude_web: {
      icon: "💬",
      shortLabel: "Claude 網頁",
      label: "Claude 網頁版匯入",
      badgeClass: "tp-src-ai",
      isLocal: false,
      isAi: true
    },
    manual: {
      icon: "✏️",
      shortLabel: "手動",
      label: "手動設定（看盤頁筆記）",
      badgeClass: "tp-src-manual",
      isLocal: false,
      isAi: false
    },
    ledger_import: {
      icon: "↳",
      shortLabel: "匯入舊筆記",
      label: "自帳務舊筆記匯入",
      badgeClass: "tp-src-legacy",
      isLocal: false,
      isAi: false
    },
    legacy_ledger: {
      icon: "📁",
      shortLabel: "舊資料",
      label: "帳務本舊欄位（stock.analysis）",
      badgeClass: "tp-src-legacy",
      isLocal: false,
      isAi: false
    }
  });
  var HORIZON_META = Object.freeze({
    short: { key: "short", shortLabel: "短", label: "短期", range: "1~3個月" },
    medium: { key: "medium", shortLabel: "中", label: "中期", range: "2~4季" },
    long: { key: "long", shortLabel: "長", label: "長期", range: "1~3年+" }
  });
  var HORIZON_KEYS = Object.freeze(["short", "medium", "long"]);
  var PROVIDER_DISPLAY_ORDER = Object.freeze([
    "gemini",
    "claude",
    "openai",
    "ollama",
    "gemini_web",
    "chatgpt_web",
    "claude_web",
    "local"
  ]);
  var NON_PROVIDER_KEYS = /* @__PURE__ */ new Set(["manual", "ledger_import", "legacy_ledger"]);
  function normalizeSourceKey(key) {
    const k = String(key || "").trim();
    if (!k) return "";
    return k === "web" ? "gemini_web" : k;
  }
  function isAiSourceKey(key) {
    const k = normalizeSourceKey(key);
    return Boolean(TARGET_PRICE_SOURCE_META[k]?.isAi);
  }
  function toPosPrice(v) {
    if (v === null || v === void 0 || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  function getMetaOrFallback(sourceKey) {
    const k = normalizeSourceKey(sourceKey);
    if (TARGET_PRICE_SOURCE_META[k]) return TARGET_PRICE_SOURCE_META[k];
    if (k) {
      return {
        icon: "🤖",
        shortLabel: k,
        label: k,
        badgeClass: "tp-src-ai",
        isLocal: false,
        isAi: true
      };
    }
    return TARGET_PRICE_SOURCE_META.manual;
  }
  function resolveStockAnalysis(stock, notesByCode) {
    const code = String(stock?.code || "").trim();
    if (code && notesByCode && typeof notesByCode === "object" && !Array.isArray(notesByCode) && Object.prototype.hasOwnProperty.call(notesByCode, code) && notesByCode[code] && typeof notesByCode[code] === "object" && !Array.isArray(notesByCode[code])) {
      return { analysis: notesByCode[code], fromNotes: true };
    }
    const fallback = stock && stock.analysis && typeof stock.analysis === "object" && !Array.isArray(stock.analysis) ? stock.analysis : {};
    return { analysis: fallback, fromNotes: false };
  }
  function getDefaultTargetPriceBasis(sourceKey, modelTag = "") {
    const k = normalizeSourceKey(sourceKey);
    const meta = getMetaOrFallback(k);
    if (k === "local") {
      return "由「基本面與展望」本機診斷引擎（免 Key）推算：一般個股依基本面評級技術乘數（1.07x～1.24x）與合理本益比估值（TTM／年化 EPS × 10～28x）採 55%／45% 混算（區間限制 +4%～+45%）；ETF 依分類基準乘數與 52 週位階加減碼調整，最後按台股升降檔位取整。（重載看盤頁可顯示本次實際參數算式）";
    }
    if (isAiSourceKey(k)) {
      return `由 ${modelTag || meta.label} 於「基本面與展望」分頁依近半年月營收、近四季財報、52 週位階與 20MA 乖離綜合評估（此筆舊快取尚未記錄拆解算式，重跑「基本面與展望」AI 可自動補上估算依據）。`;
    }
    if (k === "manual") {
      return "由使用者於看盤頁「基本面與展望 → 個人目標價」手動輸入並儲存。";
    }
    if (k === "ledger_import") {
      return "自帳務本舊欄位（stock.analysis）匯入至看盤頁研究筆記。";
    }
    return "讀取自帳務本舊欄位（stock.analysis），看盤頁尚未建立此股研究筆記；前往「看盤 → 基本面與展望」儲存或清空目標價後將自動改以看盤頁為準。";
  }
  function normalizeHorizonTargetsMap(raw) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const out = {};
    let hasAny = false;
    for (const hk of HORIZON_KEYS) {
      const item = raw[hk];
      if (!item) continue;
      const p = typeof item === "object" ? toPosPrice(item.price ?? item.targetPrice) : toPosPrice(item);
      if (p === null) continue;
      out[hk] = {
        price: p,
        basis: typeof item === "object" ? String(item.basis || item.note || "").trim() : ""
      };
      hasAny = true;
    }
    return hasAny ? out : null;
  }
  function extractNoTargetNotes(rawHorizonTargets) {
    const notes = [];
    if (!rawHorizonTargets || typeof rawHorizonTargets !== "object" || Array.isArray(rawHorizonTargets)) {
      return notes;
    }
    for (const hk of HORIZON_KEYS) {
      const it = rawHorizonTargets[hk];
      if (it && typeof it === "object" && String(it.basis || it.note || "").trim()) {
        notes.push({
          key: hk,
          label: HORIZON_META[hk].label,
          basis: String(it.basis || it.note).trim()
        });
      }
    }
    return notes;
  }
  function buildHorizonDetails(rawHorizonTargets) {
    const details = [];
    if (!rawHorizonTargets || typeof rawHorizonTargets !== "object" || Array.isArray(rawHorizonTargets)) {
      return details;
    }
    for (const hk of HORIZON_KEYS) {
      const it = rawHorizonTargets[hk];
      if (!it) continue;
      const price = typeof it === "object" ? toPosPrice(it.price ?? it.targetPrice) : toPosPrice(it);
      const basis = typeof it === "object" ? String(it.basis || it.note || "").trim() : "";
      if (price === null && !basis) continue;
      details.push({
        key: hk,
        shortLabel: HORIZON_META[hk].shortLabel,
        label: HORIZON_META[hk].label,
        price,
        basis
      });
    }
    return details;
  }
  function resolveTargetPriceMeta(stock, notesByCode, opts = {}) {
    const horizonOverride = opts && ["short", "medium", "long"].includes(opts.horizonOverride) ? opts.horizonOverride : null;
    const { analysis, fromNotes } = resolveStockAnalysis(stock, notesByCode);
    let targetPrice = toPosPrice(analysis.targetPrice);
    const rawByProv = analysis.outlookByProvider && typeof analysis.outlookByProvider === "object" && !Array.isArray(analysis.outlookByProvider) ? analysis.outlookByProvider : {};
    const byProv = {};
    for (const [rawKey, val] of Object.entries(rawByProv)) {
      if (!val || typeof val !== "object" || Array.isArray(val)) continue;
      const nk = normalizeSourceKey(rawKey);
      if (!nk) continue;
      if (!byProv[nk]) byProv[nk] = val;
    }
    const orderedKeys = [
      ...PROVIDER_DISPLAY_ORDER.filter((k) => Boolean(byProv[k])),
      ...Object.keys(byProv).filter((k) => !PROVIDER_DISPLAY_ORDER.includes(k))
    ];
    const activeProvHint = normalizeSourceKey(analysis.outlookActiveProvider);
    const alternatives = [];
    const allProviderRefs = [];
    for (const provKey of orderedKeys) {
      const rec = byProv[provKey];
      const hTargets = normalizeHorizonTargetsMap(rec.horizonTargets);
      const tp = toPosPrice(rec.targetPrice) ?? (hTargets?.medium?.price || null);
      const hasAnyPrice = Boolean(tp !== null || hTargets);
      const pMeta = getMetaOrFallback(provKey);
      const recModelTag = String(rec.targetPriceModelTag || rec.modelTag || pMeta.label || "").trim();
      const rawRecBasis = String(rec.targetPriceBasis || "").trim();
      const recBasis = rawRecBasis || (hasAnyPrice ? getDefaultTargetPriceBasis(provKey, recModelTag) : "");
      const updatedAt2 = String(rec.updatedAt || "").trim();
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
        updatedAt: updatedAt2,
        horizonTargets: hTargets,
        noTargetNotes,
        hasAnyPrice,
        stopLossPrice,
        isLegacy: !hTargets && tp !== null,
        isLocal: Boolean(pMeta.isLocal),
        isAi: Boolean(pMeta.isAi),
        isActive: false,
        isSelectedProvider: provKey === activeProvHint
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
        updatedAt: updatedAt2,
        horizonTargets: hTargets,
        isLegacy: !hTargets,
        isLocal: Boolean(pMeta.isLocal),
        isAi: Boolean(pMeta.isAi),
        isActive: false
      });
    }
    const hasLocalRef = alternatives.some((a) => a.isLocal);
    const hasAiRef = alternatives.some((a) => a.isAi);
    const hasBothLocalAndAi = hasLocalRef && hasAiRef;
    const fallbackHorizons = activeProvHint && byProv[activeProvHint]?.horizons || analysis.horizons || null;
    const activeProvStopPrice = activeProvHint && byProv[activeProvHint] ? toPosPrice(byProv[activeProvHint].stopLossPrice) : null;
    const activeStopLossMeta = activeProvHint ? getMetaOrFallback(activeProvHint) : null;
    const activeStopLossRef = activeProvStopPrice ? {
      price: activeProvStopPrice,
      provider: activeProvHint,
      icon: activeStopLossMeta.icon,
      shortLabel: activeStopLossMeta.shortLabel,
      label: activeStopLossMeta.label
    } : null;
    if (targetPrice === null) {
      const activeProvEntry = activeProvHint ? byProv[activeProvHint] || null : null;
      const activeProvMeta = activeProvHint ? getMetaOrFallback(activeProvHint) : null;
      const activeProviderLabel = activeProvEntry ? String(activeProvEntry.targetPriceModelTag || activeProvEntry.modelTag || activeProvMeta.label || activeProvHint).trim() : "";
      const rawActiveHT = activeProvEntry?.horizonTargets || analysis.horizonTargets || null;
      const activeHorizonTargets2 = normalizeHorizonTargetsMap(rawActiveHT);
      const activeHorizonDetails2 = buildHorizonDetails(rawActiveHT);
      const noTargetNotes = extractNoTargetNotes(rawActiveHT);
      const noTargetReason = String(analysis.targetPriceBasis || activeProvEntry?.targetPriceBasis || "").trim();
      if (horizonOverride && activeHorizonTargets2 && activeHorizonTargets2[horizonOverride] && activeProvHint) {
        const hMeta2 = HORIZON_META[horizonOverride];
        for (const alt of alternatives) {
          if (alt.provider === activeProvHint) alt.isActive = true;
        }
        for (const ref of allProviderRefs) {
          if (ref.provider === activeProvHint) ref.isActive = true;
        }
        return {
          targetPrice: activeHorizonTargets2[horizonOverride].price,
          fromNotes,
          sourceKey: activeProvHint,
          activeProviderKey: activeProvHint,
          icon: activeProvMeta.icon,
          shortLabel: activeProvMeta.shortLabel,
          label: activeProvMeta.label,
          badgeClass: activeProvMeta.badgeClass,
          modelTag: activeProviderLabel || activeProvMeta.label,
          basis: activeHorizonTargets2[horizonOverride].basis || noTargetReason || getDefaultTargetPriceBasis(activeProvHint, activeProviderLabel),
          updatedAt: String(activeProvEntry?.updatedAt || analysis.updatedAt || "").trim(),
          horizonKey: horizonOverride,
          horizonShort: hMeta2.shortLabel,
          horizonLabel: `${hMeta2.label} · ${hMeta2.range}`,
          activeHorizonTargets: activeHorizonTargets2,
          activeHorizonDetails: activeHorizonDetails2,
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
          activeStopLossRef
        };
      }
      return {
        targetPrice: null,
        fromNotes,
        sourceKey: "",
        activeProviderKey: activeProvHint || "",
        icon: "",
        shortLabel: "",
        label: "",
        badgeClass: "",
        modelTag: "",
        basis: "",
        updatedAt: String(analysis.updatedAt || "").trim(),
        horizonKey: "",
        horizonShort: "",
        horizonLabel: "",
        activeHorizonTargets: activeHorizonTargets2,
        activeHorizonDetails: activeHorizonDetails2,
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
        activeStopLossRef
      };
    }
    let sourceKey = "";
    if (!fromNotes) {
      sourceKey = "legacy_ledger";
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
          sourceKey = matchedAlt ? matchedAlt.provider : "manual";
        }
      }
    }
    const meta = getMetaOrFallback(sourceKey);
    const matchedEntry = !NON_PROVIDER_KEYS.has(sourceKey) ? byProv[sourceKey] || null : null;
    const rawActiveHTPos = matchedEntry?.horizonTargets || analysis.horizonTargets || null;
    const activeHorizonTargets = normalizeHorizonTargetsMap(rawActiveHTPos);
    const activeHorizonDetails = buildHorizonDetails(rawActiveHTPos);
    const storedHorizon = ["short", "medium", "long", "manual"].includes(analysis.targetPriceHorizon) ? analysis.targetPriceHorizon : sourceKey === "manual" ? "manual" : activeHorizonTargets ? "medium" : "legacy";
    let horizonKey = storedHorizon;
    let modelTag = String(
      analysis.targetPriceModelTag || matchedEntry?.targetPriceModelTag || matchedEntry?.modelTag || meta.label || ""
    ).trim();
    let basis = String(analysis.targetPriceBasis || matchedEntry?.targetPriceBasis || "").trim() || getDefaultTargetPriceBasis(sourceKey, modelTag);
    const updatedAt = String(
      analysis.targetPriceUpdatedAt || matchedEntry?.updatedAt || analysis.updatedAt || ""
    ).trim();
    let isGlobalOverride = false;
    if (horizonOverride && activeHorizonTargets && activeHorizonTargets[horizonOverride]) {
      targetPrice = activeHorizonTargets[horizonOverride].price;
      basis = activeHorizonTargets[horizonOverride].basis || basis;
      horizonKey = horizonOverride;
      isGlobalOverride = true;
    } else if (!horizonOverride && activeHorizonTargets && ["short", "medium", "long"].includes(storedHorizon) && activeHorizonTargets[storedHorizon]) {
      if (Math.abs(activeHorizonTargets[storedHorizon].price - targetPrice) < 1e-6) {
        basis = activeHorizonTargets[storedHorizon].basis || basis;
      }
    }
    const hMeta = HORIZON_META[horizonKey] || null;
    const horizonShort = hMeta ? hMeta.shortLabel : horizonKey === "manual" ? "手" : "";
    const horizonLabel = hMeta ? `${hMeta.label} · ${hMeta.range}` : horizonKey === "manual" ? "手動設定" : "舊快取 · 單一目標";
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
      activeStopLossRef
    };
  }

  // src/portfolio/engine.js
  var TX_TYPE_ORDER = {
    買進: 0,
    融資買進: 0,
    融券賣出: 0,
    現金償還: 1,
    配股: 2,
    賣出: 3,
    融資賣出: 3,
    融券買進: 3,
    配息: 4
  };
  var CREDIT_TX_TYPES = /* @__PURE__ */ new Set(["融資買進", "融資賣出", "現金償還", "融券賣出", "融券買進"]);
  var PRICE_TX_TYPES = /* @__PURE__ */ new Set(["買進", "賣出", "融資買進", "融資賣出", "融券賣出", "融券買進"]);
  var DEFAULT_MARGIN_RATE_PCT = 6.45;
  var DEFAULT_SHORT_RATE_PCT = 0.2;
  var DEFAULT_BORROW_FEE_RATE = 8e-4;
  var MARGIN_INTEREST_LOT_POLICY = "fifo";
  function parseISODays(iso) {
    const parts = String(iso || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 864e5);
  }
  function estimateMarginRepayFifo(marginLots, shares, sellDateISO, overrideRate = null) {
    const qty = Math.max(0, Number(shares) || 0);
    const lots = Array.isArray(marginLots) ? marginLots : [];
    if (qty <= 0 || lots.length === 0) {
      return { repaidLoan: 0, estimatedInterest: 0, lotPolicy: MARGIN_INTEREST_LOT_POLICY };
    }
    const sellDays = parseISODays(sellDateISO);
    const customRate = Number(overrideRate) > 0 ? Number(overrideRate) : null;
    const totalLotShares = lots.reduce((s, l) => s + Math.max(0, Number(l && l.shares) || 0), 0);
    const closingAll = totalLotShares > 0 && qty >= totalLotShares - 1e-6;
    let rem = qty;
    let totalLoan = 0;
    let totalInt = 0;
    for (const lot of lots) {
      if (!lot) continue;
      const lotShares = Math.max(0, Number(lot.shares) || 0);
      const lotLoan = Math.max(0, Number(lot.loan) || 0);
      let loanPart = 0;
      if (closingAll) {
        loanPart = lotLoan;
      } else if (lotShares <= 1e-8 && lotLoan > 1e-6) {
        loanPart = lotLoan;
      } else if (rem > 1e-8 && lotShares > 1e-8) {
        const take = Math.min(rem, lotShares);
        loanPart = lotLoan * (take / lotShares);
        rem -= take;
      }
      if (loanPart > 0) {
        totalLoan += loanPart;
        if (sellDays !== null && lot.date) {
          const ld = parseISODays(lot.date);
          if (ld !== null) {
            const heldDays = Math.max(0, sellDays - ld);
            const rate = customRate || (Number(lot.rate) > 0 ? Number(lot.rate) : DEFAULT_MARGIN_RATE_PCT);
            totalInt += loanPart * (rate / 100) * (heldDays / 365);
          }
        }
      }
      if (!closingAll && rem <= 1e-8) break;
    }
    return {
      repaidLoan: Math.round(totalLoan),
      estimatedInterest: Math.round(totalInt),
      lotPolicy: MARGIN_INTEREST_LOT_POLICY
    };
  }
  var BOND_ETF_EXEMPT_END = "2036-12-31";
  var ACTIVE_BOND_ETF_EXEMPT_START = "2027-01-01";
  function isEtfCategory(category = "", code = "") {
    const cat = String(category || "").trim().toUpperCase();
    const c = String(code || "").trim().toUpperCase();
    return cat.includes("ETF") || c.startsWith("00");
  }
  function inferDefaultCategoryByCode(code = "") {
    const c = String(code || "").trim().toUpperCase();
    if (/^00\d{3,4}[LR]$/.test(c)) return "槓反ETF";
    if (/^00\d{3,4}D$/.test(c)) return "主動債券ETF";
    if (/^00\d{3,4}B$/.test(c)) return "債券ETF";
    if (c.startsWith("00")) return "ETF";
    return "個股";
  }
  function classifyTwTaxInstrument({ code = "", name = "", category = "" } = {}) {
    const c = String(code || "").trim().toUpperCase();
    const n = String(name || "").trim();
    const cat = String(category || "").trim();
    const combined = `${cat} ${n}`;
    const isEtf = isEtfCategory(cat, c);
    if (/^00\d{3,4}[LR]$/.test(c) || cat === "槓反ETF" || /(正\s*2|反\s*1|槓桿|反向)/i.test(combined)) {
      return "leveraged_etf";
    }
    const isConvertibleOrBalanced = /(可轉債|平衡|多重資產|股債)/i.test(combined);
    const hasBondKeyword = /(債|美債|公債|投資級|非投等|金融債|公司債|市政債|短債|長債|國庫券)/i.test(combined);
    if (/^00\d{3,4}D$/.test(c) || cat === "主動債券ETF" || isEtf && /主動/i.test(combined) && hasBondKeyword && !isConvertibleOrBalanced) {
      return "active_bond_etf";
    }
    if (/^00\d{3,4}B$/.test(c) || /^(債券ETF|公司債|金融債|債券|公司債\/金融債)$/i.test(cat) || isEtf && !/主動/i.test(combined) && hasBondKeyword && !isConvertibleOrBalanced) {
      return "bond_etf";
    }
    if (isEtf) {
      return "etf";
    }
    return "stock";
  }
  function resolveTwSecuritiesTaxRate({
    code = "",
    name = "",
    category = "個股",
    tradeDate = "",
    isDayTrade = false,
    creditSell = false
  } = {}) {
    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(String(tradeDate || "").trim()) ? String(tradeDate).trim() : todayLocalISO();
    const kind = classifyTwTaxInstrument({ code, name, category });
    if (kind === "leveraged_etf") {
      return {
        rate: 1e-3,
        kind,
        reason: "槓桿／反向 ETF 不適用免稅（0.1%）"
      };
    }
    if (kind === "active_bond_etf") {
      if (dateStr >= ACTIVE_BOND_ETF_EXEMPT_START && dateStr <= BOND_ETF_EXEMPT_END) {
        return {
          rate: 0,
          kind,
          reason: "主動式債券 ETF 2027/1/1～2036/12/31 免徵證交稅（0%）"
        };
      }
      return {
        rate: 1e-3,
        kind,
        reason: "主動式債券 ETF（2026/12/31 前或屆期後課 0.1%）"
      };
    }
    if (kind === "bond_etf") {
      if (dateStr <= BOND_ETF_EXEMPT_END) {
        return {
          rate: 0,
          kind,
          reason: "公司債／金融債／被動式債券 ETF 免徵證交稅至 2036/12/31（0%）"
        };
      }
      return {
        rate: 1e-3,
        kind,
        reason: "債券 ETF 免稅期後適用 0.1%"
      };
    }
    if (kind === "etf") {
      return {
        rate: 1e-3,
        kind,
        reason: "一般 ETF 固定 0.1%（不因當沖升至 0.15%）"
      };
    }
    if (isDayTrade && !creditSell) {
      return {
        rate: 15e-4,
        kind,
        reason: "個股現股當沖減半稅率 0.15%"
      };
    }
    return {
      rate: 3e-3,
      kind,
      reason: creditSell ? "信用賣出固定 0.3%" : "一般個股證交稅 0.3%"
    };
  }
  function calcTwFee(gross, disc, minF) {
    const feeBefore = gross * 1425e-6;
    const fee = gross > 0 ? Math.max(Math.floor(feeBefore * disc + 1e-9), minF) : 0;
    return { feeBefore, fee };
  }
  function calcTwTax(gross, taxRate) {
    return gross > 0 ? Math.floor(gross * taxRate + 1e-9) : 0;
  }
  function calcTradeFees(params) {
    const {
      type = "買進",
      code = "",
      name = "",
      date = "",
      price = 0,
      shares = 0,
      discount = 0.18,
      minFee = 20,
      category = "個股",
      market = "TWSE",
      isDayTrade = false,
      dividend = 0,
      incomeTax = 0,
      wireFee = 0,
      marginRatio = null,
      marginLoan = null,
      shortMargin = null,
      shortCollateral = null,
      borrowFeeRate = null,
      borrowFee = null,
      interest = 0,
      fee: manualFee = null
    } = params || {};
    const p = Number(price) || 0;
    const sh = Number(shares) || 0;
    const disc = Number(discount) > 0 ? Number(discount) : 0.18;
    const minF = Number(minFee) >= 0 ? Number(minFee) : 20;
    if (type === "買進" || type === "賣出") {
      const gross = p * sh;
      const { feeBefore, fee } = calcTwFee(gross, disc, minF);
      let tax = 0;
      let taxRate = 0;
      let taxRateReason = "";
      if (type === "賣出" && gross > 0) {
        const taxMeta = resolveTwSecuritiesTaxRate({
          code,
          name,
          category,
          tradeDate: date,
          isDayTrade,
          creditSell: false
        });
        taxRate = taxMeta.rate;
        taxRateReason = taxMeta.reason;
        tax = calcTwTax(gross, taxRate);
      }
      const netCashflow = type === "買進" ? -(gross + fee) : gross - fee - tax;
      return {
        feeBefore,
        fee,
        tax,
        taxRate,
        taxRateReason,
        marginLoan: 0,
        shortMargin: 0,
        shortCollateral: 0,
        borrowFee: 0,
        interest: 0,
        netCashflow
      };
    }
    if (type === "融資買進") {
      const gross = p * sh;
      const { feeBefore, fee } = calcTwFee(gross, disc, minF);
      const defaultRatio = market === "TPEx" ? 0.5 : 0.6;
      const ratio = Number(marginRatio) > 0 ? Number(marginRatio) : defaultRatio;
      const hasExplicitLoan = marginLoan !== void 0 && marginLoan !== null && marginLoan !== "";
      const loan = hasExplicitLoan ? Math.max(0, Number(marginLoan) || 0) : gross >= 1e3 ? Math.floor(gross * ratio / 1e3) * 1e3 : Math.floor(gross * ratio);
      const netCashflow = -(gross - loan + fee);
      return {
        feeBefore,
        fee,
        tax: 0,
        marginLoan: loan,
        shortMargin: 0,
        shortCollateral: 0,
        borrowFee: 0,
        interest: 0,
        netCashflow
      };
    }
    if (type === "融資賣出") {
      const gross = p * sh;
      const { feeBefore, fee } = calcTwFee(gross, disc, minF);
      const taxMeta = resolveTwSecuritiesTaxRate({
        code,
        name,
        category,
        tradeDate: date,
        isDayTrade: false,
        creditSell: true
      });
      const tax = calcTwTax(gross, taxMeta.rate);
      const repaidLoan = Math.max(0, Number(marginLoan) || 0);
      const intAmt = Math.max(0, Number(interest) || 0);
      const netCashflow = gross - fee - tax - repaidLoan - intAmt;
      return {
        feeBefore,
        fee,
        tax,
        taxRate: taxMeta.rate,
        taxRateReason: taxMeta.reason,
        marginLoan: repaidLoan,
        shortMargin: 0,
        shortCollateral: 0,
        borrowFee: 0,
        interest: intAmt,
        netCashflow
      };
    }
    if (type === "現金償還") {
      const repaidLoan = Math.max(0, Number(marginLoan) || 0);
      const intAmt = Math.max(0, Number(interest) || 0);
      const f = manualFee !== void 0 && manualFee !== null && manualFee !== "" ? Math.max(0, Number(manualFee) || 0) : 0;
      const netCashflow = -(repaidLoan + intAmt + f);
      return {
        feeBefore: 0,
        fee: f,
        tax: 0,
        marginLoan: repaidLoan,
        shortMargin: 0,
        shortCollateral: 0,
        borrowFee: 0,
        interest: intAmt,
        netCashflow
      };
    }
    if (type === "融券賣出") {
      const gross = p * sh;
      const { feeBefore, fee } = calcTwFee(gross, disc, minF);
      const taxMeta = resolveTwSecuritiesTaxRate({
        code,
        name,
        category,
        tradeDate: date,
        isDayTrade: false,
        creditSell: true
      });
      const tax = calcTwTax(gross, taxMeta.rate);
      const bRate = borrowFeeRate !== void 0 && borrowFeeRate !== null && borrowFeeRate !== "" && Number.isFinite(Number(borrowFeeRate)) && Number(borrowFeeRate) >= 0 ? Number(borrowFeeRate) : DEFAULT_BORROW_FEE_RATE;
      const hasExplicitBFee = borrowFee !== void 0 && borrowFee !== null && borrowFee !== "";
      const bFee = hasExplicitBFee ? Math.max(0, Number(borrowFee) || 0) : Math.floor(gross * bRate + 1e-9);
      const collateral = Math.max(0, gross - fee - tax - bFee);
      const mRatio = Number(marginRatio) > 0 ? Number(marginRatio) : 0.9;
      const hasExplicitDeposit = shortMargin !== void 0 && shortMargin !== null && shortMargin !== "";
      const deposit = hasExplicitDeposit ? Math.max(0, Number(shortMargin) || 0) : gross >= 100 ? Math.ceil(gross * mRatio / 100) * 100 : Math.ceil(gross * mRatio);
      const netCashflow = -deposit;
      return {
        feeBefore,
        fee,
        tax,
        taxRate: taxMeta.rate,
        taxRateReason: taxMeta.reason,
        marginLoan: 0,
        shortMargin: deposit,
        shortCollateral: collateral,
        borrowFee: bFee,
        interest: 0,
        netCashflow
      };
    }
    if (type === "融券買進") {
      const gross = p * sh;
      const { feeBefore, fee } = calcTwFee(gross, disc, minF);
      const releasedDeposit = Math.max(0, Number(shortMargin) || 0);
      const releasedCollateral = Math.max(0, Number(shortCollateral) || 0);
      const intCredit = Number(interest) || 0;
      const netCashflow = releasedDeposit + releasedCollateral - (gross + fee) + intCredit;
      return {
        feeBefore,
        fee,
        tax: 0,
        marginLoan: 0,
        shortMargin: releasedDeposit,
        shortCollateral: releasedCollateral,
        borrowFee: 0,
        interest: intCredit,
        netCashflow
      };
    }
    if (type === "配息") {
      const netCashflow = (Number(dividend) || 0) - (Number(incomeTax) || 0) - (Number(wireFee) || 0);
      return {
        feeBefore: 0,
        fee: 0,
        tax: 0,
        marginLoan: 0,
        shortMargin: 0,
        shortCollateral: 0,
        borrowFee: 0,
        interest: 0,
        netCashflow
      };
    }
    return {
      feeBefore: 0,
      fee: 0,
      tax: 0,
      marginLoan: 0,
      shortMargin: 0,
      shortCollateral: 0,
      borrowFee: 0,
      interest: 0,
      netCashflow: 0
    };
  }
  function sortTransactionsChronological(txs) {
    return [...txs || []].sort((a, b) => {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      const oa = TX_TYPE_ORDER[a.type] ?? 9;
      const ob = TX_TYPE_ORDER[b.type] ?? 9;
      if (oa !== ob) return oa - ob;
      return String(a.id || "").localeCompare(String(b.id || ""));
    });
  }
  function createPositionMachine(costMethod = "avg") {
    const state = {
      costMethod,
      // 現股池
      spotShares: 0,
      spotCostBasis: 0,
      spotLots: [],
      // 融資池（marginCostLots 僅供 FIFO 成本基礎計算；marginLots 獨立按先進先出追蹤融資動用本金、天數與利率，不受成本法切換影響）
      marginShares: 0,
      marginFullCost: 0,
      marginLoanBalance: 0,
      marginCostLots: [],
      marginLots: [],
      // 融券池
      shortShares: 0,
      shortMarginBalance: 0,
      shortCollateralBalance: 0,
      shortLots: [],
      // 累積統計
      realizedTradePnl: 0,
      totalDividends: 0,
      totalBuyCost: 0,
      totalSellProceeds: 0,
      lastPrice: 0,
      // 追蹤該標的最近一次成交紀錄使用之手續費折數與最低手續費（供未實現預估稅費動態沿用）
      lastFeeDiscount: null,
      lastMinFee: null
    };
    function consumeMarginCostLotsFifo(qty) {
      let rem = qty;
      let soldFullCost = 0;
      while (rem > 1e-8 && state.marginCostLots.length > 0) {
        const head = state.marginCostLots[0];
        const take = Math.min(rem, head.shares);
        soldFullCost += take * head.unitFullCost;
        head.shares -= take;
        rem -= take;
        if (head.shares <= 1e-8) state.marginCostLots.shift();
      }
      return soldFullCost;
    }
    function previewMarginLoanFifoByShares(qty) {
      let rem = Math.max(0, Number(qty) || 0);
      let autoLoan = 0;
      for (const lot of state.marginLots) {
        if (rem <= 1e-8) break;
        if (lot.shares <= 1e-8) continue;
        const take = Math.min(rem, lot.shares);
        autoLoan += lot.loan * (take / lot.shares);
        rem -= take;
      }
      return autoLoan;
    }
    function applyMarginLoanRepaymentFifo(sharesToConsume, repaidLoan, closingAll) {
      if (closingAll) {
        state.marginLots = [];
        return;
      }
      let remShares = Math.max(0, Number(sharesToConsume) || 0);
      if (remShares > 1e-8) {
        for (const lot of state.marginLots) {
          if (remShares <= 1e-8) break;
          if (lot.shares <= 1e-8) continue;
          const take = Math.min(remShares, lot.shares);
          lot.shares = Math.max(0, lot.shares - take);
          remShares -= take;
        }
      }
      let remLoan = Math.max(0, Number(repaidLoan) || 0);
      if (remLoan > 1e-8) {
        for (const lot of state.marginLots) {
          if (remLoan <= 1e-8) break;
          if (lot.loan <= 1e-8) continue;
          const pay = Math.min(remLoan, lot.loan);
          lot.loan = Math.max(0, lot.loan - pay);
          remLoan -= pay;
        }
      }
      state.marginLots = state.marginLots.filter((l) => l.shares > 1e-8 || l.loan > 1e-6);
    }
    function applyTx(tx) {
      if (!tx) return { cashflowDelta: 0, realizedDelta: 0 };
      const cf = Number(tx.netCashflow) || 0;
      let effectiveCf = cf;
      const txShares = Number(tx.shares) || 0;
      const txPrice = Number(tx.price) || 0;
      const txFee = Number(tx.fee) || 0;
      const txTax = Number(tx.tax) || 0;
      const txBorrowFee = Number(tx.borrowFee) || 0;
      const prevRealized = state.realizedTradePnl;
      const prevDiv = state.totalDividends;
      if (PRICE_TX_TYPES.has(tx.type)) {
        if (tx.discount !== void 0 && tx.discount !== null && tx.discount !== "") {
          const dVal = Number(tx.discount);
          if (Number.isFinite(dVal) && dVal > 0) state.lastFeeDiscount = dVal;
        }
        if (tx.minFee !== void 0 && tx.minFee !== null && tx.minFee !== "") {
          const mVal = Number(tx.minFee);
          if (Number.isFinite(mVal) && mVal >= 0) state.lastMinFee = mVal;
        }
      }
      if (tx.type === "買進") {
        const cost = Math.abs(cf);
        state.totalBuyCost += cost;
        if (costMethod === "fifo") {
          state.spotLots.push({ shares: txShares, unitCost: txShares > 0 ? cost / txShares : 0 });
        } else {
          state.spotCostBasis += cost;
        }
        state.spotShares += txShares;
        if (txPrice > 0) state.lastPrice = txPrice;
        else if (txShares > 0 && cost > 0) state.lastPrice = cost / txShares;
      } else if (tx.type === "賣出") {
        state.totalSellProceeds += cf;
        if (costMethod === "fifo") {
          let rem = txShares;
          let soldCost = 0;
          while (rem > 1e-8 && state.spotLots.length > 0) {
            const head = state.spotLots[0];
            const take = Math.min(rem, head.shares);
            soldCost += take * head.unitCost;
            head.shares -= take;
            rem -= take;
            if (head.shares <= 1e-8) state.spotLots.shift();
          }
          state.realizedTradePnl += cf - soldCost;
          state.spotShares = Math.max(0, state.spotShares - txShares);
        } else {
          const avg = state.spotShares > 0 ? state.spotCostBasis / state.spotShares : 0;
          const soldShares = Math.min(txShares, state.spotShares);
          const soldCost = avg * soldShares;
          state.realizedTradePnl += cf - soldCost;
          state.spotCostBasis = Math.max(0, state.spotCostBasis - soldCost);
          state.spotShares = Math.max(0, state.spotShares - txShares);
        }
        if (Math.abs(state.spotShares) < 1e-6) {
          state.spotShares = 0;
          state.spotCostBasis = 0;
          state.spotLots = [];
        }
        if (txPrice > 0) state.lastPrice = txPrice;
      } else if (tx.type === "融資買進") {
        const outCash = Math.abs(cf);
        const hasExplicitLoan = tx.marginLoan !== void 0 && tx.marginLoan !== null && tx.marginLoan !== "" && Number(tx.marginLoan) >= 0;
        const loan = hasExplicitLoan ? Number(tx.marginLoan) : Math.max(0, txPrice * txShares + txFee - outCash);
        const fullCost = outCash + loan;
        const rate = Number(tx.marginRate) > 0 ? Number(tx.marginRate) : DEFAULT_MARGIN_RATE_PCT;
        const unitFullCost = txShares > 0 ? fullCost / txShares : 0;
        state.totalBuyCost += outCash;
        state.marginShares += txShares;
        state.marginFullCost += fullCost;
        state.marginLoanBalance += loan;
        if (costMethod === "fifo") {
          state.marginCostLots.push({ shares: txShares, unitFullCost });
        }
        state.marginLots.push({
          shares: txShares,
          unitFullCost,
          loan,
          date: tx.date || "",
          rate
        });
        if (txPrice > 0) state.lastPrice = txPrice;
      } else if (tx.type === "融資賣出") {
        const prevShares = state.marginShares;
        const soldShares = Math.min(txShares, prevShares);
        let soldFullCost = 0;
        if (costMethod === "fifo") {
          soldFullCost = consumeMarginCostLotsFifo(txShares);
        } else {
          const avgFull = prevShares > 0 ? state.marginFullCost / prevShares : 0;
          soldFullCost = avgFull * soldShares;
        }
        const autoLoan = previewMarginLoanFifoByShares(soldShares);
        const nextSharesRaw = Math.max(0, prevShares - txShares);
        const closingAll = nextSharesRaw < 1e-6;
        const hasExplicitLoan = tx.marginLoan !== void 0 && tx.marginLoan !== null && tx.marginLoan !== "" && Number(tx.marginLoan) > 0;
        const declaredLoan = hasExplicitLoan ? Number(tx.marginLoan) : 0;
        const repaidLoan = closingAll ? state.marginLoanBalance : hasExplicitLoan ? Math.min(state.marginLoanBalance, declaredLoan) : Math.min(state.marginLoanBalance, autoLoan);
        if (!hasExplicitLoan && repaidLoan > 0 && txPrice * txShares > 0) {
          const grossNetBeforeLoan = txPrice * txShares - txFee - txTax - Math.max(0, Number(tx.interest) || 0);
          if (cf > grossNetBeforeLoan - repaidLoan * 0.5) {
            effectiveCf = cf - repaidLoan;
          }
        } else if (hasExplicitLoan && closingAll && Math.abs(repaidLoan - declaredLoan) > 1e-6) {
          effectiveCf = cf - (repaidLoan - declaredLoan);
        }
        applyMarginLoanRepaymentFifo(soldShares, repaidLoan, closingAll);
        state.totalSellProceeds += effectiveCf;
        state.realizedTradePnl += effectiveCf + repaidLoan - soldFullCost;
        state.marginFullCost = Math.max(0, state.marginFullCost - soldFullCost);
        state.marginLoanBalance = Math.max(0, state.marginLoanBalance - repaidLoan);
        state.marginShares = closingAll ? 0 : nextSharesRaw;
        if (closingAll) {
          state.marginFullCost = 0;
          state.marginLoanBalance = 0;
          state.marginCostLots = [];
          state.marginLots = [];
        }
        if (txPrice > 0) state.lastPrice = txPrice;
      } else if (tx.type === "現金償還") {
        const outCash = Math.abs(cf);
        state.totalBuyCost += outCash;
        const prevShares = state.marginShares;
        const prevLoan = state.marginLoanBalance;
        const hasExplicitLoan = tx.marginLoan !== void 0 && tx.marginLoan !== null && tx.marginLoan !== "" && Number(tx.marginLoan) > 0;
        const explicitLoanVal = hasExplicitLoan ? Number(tx.marginLoan) : 0;
        const isPartialPrincipalOnly = txShares <= 0 && hasExplicitLoan && explicitLoanVal < prevLoan - 1e-6;
        const moveShares = isPartialPrincipalOnly ? 0 : txShares > 0 ? Math.min(txShares, prevShares) : prevShares;
        const autoLoanForMove = moveShares > 0 ? previewMarginLoanFifoByShares(moveShares) : prevLoan;
        const rawRepaidLoan = hasExplicitLoan ? Math.min(prevLoan, explicitLoanVal) : Math.min(prevLoan, autoLoanForMove);
        const loanCleared = prevLoan - rawRepaidLoan <= 1e-6;
        const effectiveMoveShares = loanCleared && prevShares > 0 ? prevShares : moveShares;
        const closingAll = prevShares > 0 && (loanCleared || Math.abs(prevShares - effectiveMoveShares) < 1e-6);
        const repaidLoan = closingAll ? prevLoan : rawRepaidLoan;
        let movedFullCost = 0;
        if (effectiveMoveShares > 0) {
          if (costMethod === "fifo") {
            movedFullCost = consumeMarginCostLotsFifo(effectiveMoveShares);
            state.spotLots.push({ shares: effectiveMoveShares, unitCost: movedFullCost / effectiveMoveShares });
          } else {
            const avgFull = prevShares > 0 ? state.marginFullCost / prevShares : 0;
            movedFullCost = avgFull * effectiveMoveShares;
            state.spotCostBasis += movedFullCost;
          }
          state.spotShares += effectiveMoveShares;
          state.marginFullCost = Math.max(0, state.marginFullCost - movedFullCost);
          state.marginShares = closingAll ? 0 : Math.max(0, prevShares - effectiveMoveShares);
        }
        applyMarginLoanRepaymentFifo(effectiveMoveShares, repaidLoan, closingAll);
        state.marginLoanBalance = Math.max(0, prevLoan - repaidLoan);
        if (closingAll || state.marginShares < 1e-6) {
          state.marginShares = 0;
          state.marginFullCost = 0;
          state.marginLoanBalance = 0;
          state.marginCostLots = [];
          state.marginLots = [];
        }
        const hasExplicitInterest = tx.interest !== void 0 && tx.interest !== null && tx.interest !== "" && Number(tx.interest) >= 0;
        const interestPaid = hasExplicitInterest ? Number(tx.interest) : Math.max(0, outCash - repaidLoan);
        state.realizedTradePnl -= interestPaid;
      } else if (tx.type === "融券賣出") {
        const deposit = Math.abs(cf);
        const hasExplicitColl = tx.shortCollateral !== void 0 && tx.shortCollateral !== null && tx.shortCollateral !== "" && Number(tx.shortCollateral) > 0;
        const collateral = hasExplicitColl ? Number(tx.shortCollateral) : Math.max(0, txPrice * txShares - txFee - txTax - txBorrowFee);
        const rate = Number(tx.shortRate) > 0 ? Number(tx.shortRate) : DEFAULT_SHORT_RATE_PCT;
        state.totalBuyCost += deposit;
        state.shortShares += txShares;
        state.shortMarginBalance += deposit;
        state.shortCollateralBalance += collateral;
        state.shortLots.push({
          shares: txShares,
          unitMargin: txShares > 0 ? deposit / txShares : 0,
          unitCollateral: txShares > 0 ? collateral / txShares : 0,
          date: tx.date || "",
          rate
        });
        if (txPrice > 0) state.lastPrice = txPrice;
      } else if (tx.type === "融券買進") {
        const prevShares = state.shortShares;
        const coverShares = Math.min(txShares, prevShares);
        let releasedMargin = 0;
        let releasedCollateral = 0;
        if (costMethod === "fifo") {
          let rem = txShares;
          while (rem > 1e-8 && state.shortLots.length > 0) {
            const head = state.shortLots[0];
            const take = Math.min(rem, head.shares);
            releasedMargin += take * head.unitMargin;
            releasedCollateral += take * head.unitCollateral;
            head.shares -= take;
            rem -= take;
            if (head.shares <= 1e-8) state.shortLots.shift();
          }
        } else {
          const frac = prevShares > 0 ? coverShares / prevShares : 0;
          releasedMargin = state.shortMarginBalance * frac;
          releasedCollateral = state.shortCollateralBalance * frac;
          if (prevShares > 0 && coverShares < prevShares) {
            const remainRatio = (prevShares - coverShares) / prevShares;
            state.shortLots = state.shortLots.map((l) => ({ ...l, shares: l.shares * remainRatio }));
          }
        }
        const nextSharesRaw = Math.max(0, prevShares - txShares);
        const closingAll = nextSharesRaw < 1e-6;
        if (closingAll) {
          releasedMargin = state.shortMarginBalance;
          releasedCollateral = state.shortCollateralBalance;
        }
        const hasExplicitShortMargin = tx.shortMargin !== void 0 && tx.shortMargin !== null && tx.shortMargin !== "" && Number(tx.shortMargin) > 0;
        const hasExplicitShortColl = tx.shortCollateral !== void 0 && tx.shortCollateral !== null && tx.shortCollateral !== "" && Number(tx.shortCollateral) > 0;
        if (!hasExplicitShortMargin && !hasExplicitShortColl && (releasedMargin > 0 || releasedCollateral > 0) && txPrice * txShares > 0) {
          if (cf < -(txPrice * txShares) * 0.5) {
            effectiveCf = cf + releasedMargin + releasedCollateral;
          }
        }
        state.totalSellProceeds += effectiveCf;
        state.realizedTradePnl += effectiveCf - releasedMargin;
        state.shortMarginBalance = closingAll ? 0 : Math.max(0, state.shortMarginBalance - releasedMargin);
        state.shortCollateralBalance = closingAll ? 0 : Math.max(0, state.shortCollateralBalance - releasedCollateral);
        state.shortShares = closingAll ? 0 : nextSharesRaw;
        if (closingAll) state.shortLots = [];
        if (txPrice > 0) state.lastPrice = txPrice;
      } else if (tx.type === "配股") {
        if (txShares > 0) {
          const totalLong = state.spotShares + state.marginShares;
          if (state.spotShares > 0 && state.marginShares > 0 && totalLong > 0) {
            const toMargin = Math.floor(txShares * (state.marginShares / totalLong));
            const toSpot = txShares - toMargin;
            if (costMethod === "fifo" && toSpot > 0) {
              const fSpot = (state.spotShares + toSpot) / state.spotShares;
              state.spotLots = state.spotLots.map((l) => ({ shares: l.shares * fSpot, unitCost: l.unitCost / fSpot }));
            }
            if (toMargin > 0) {
              const fMargin = (state.marginShares + toMargin) / state.marginShares;
              if (costMethod === "fifo") {
                state.marginCostLots = state.marginCostLots.map((l) => ({ shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
              }
              state.marginLots = state.marginLots.map((l) => ({ ...l, shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
            }
            state.spotShares += toSpot;
            state.marginShares += toMargin;
          } else if (state.marginShares > 0 && state.spotShares <= 0) {
            const fMargin = (state.marginShares + txShares) / state.marginShares;
            if (costMethod === "fifo") {
              state.marginCostLots = state.marginCostLots.map((l) => ({ shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
            }
            state.marginLots = state.marginLots.map((l) => ({ ...l, shares: l.shares * fMargin, unitFullCost: l.unitFullCost / fMargin }));
            state.marginShares += txShares;
          } else {
            if (costMethod === "fifo") {
              if (state.spotShares > 0) {
                const factor = (state.spotShares + txShares) / state.spotShares;
                state.spotLots = state.spotLots.map((l) => ({ shares: l.shares * factor, unitCost: l.unitCost / factor }));
              } else {
                state.spotLots.push({ shares: txShares, unitCost: 0 });
              }
            }
            state.spotShares += txShares;
          }
        }
      } else if (tx.type === "配息") {
        state.totalDividends += cf;
        state.totalSellProceeds += cf;
      }
      return {
        cashflowDelta: effectiveCf,
        realizedDelta: state.realizedTradePnl - prevRealized + (state.totalDividends - prevDiv)
      };
    }
    function finalize() {
      if (costMethod === "fifo") {
        state.spotCostBasis = state.spotLots.reduce((s, l) => s + l.shares * l.unitCost, 0);
        state.marginFullCost = state.marginCostLots.reduce((s, l) => s + l.shares * l.unitFullCost, 0);
      }
      state.spotShares = Math.abs(state.spotShares) < 1e-6 ? 0 : Math.round(state.spotShares * 1e6) / 1e6;
      state.marginShares = Math.abs(state.marginShares) < 1e-6 ? 0 : Math.round(state.marginShares * 1e6) / 1e6;
      state.shortShares = Math.abs(state.shortShares) < 1e-6 ? 0 : Math.round(state.shortShares * 1e6) / 1e6;
      if (state.spotShares === 0) state.spotCostBasis = 0;
      if (state.marginShares === 0) {
        state.marginFullCost = 0;
        state.marginLoanBalance = 0;
        state.marginCostLots = [];
        state.marginLots = [];
      }
      if (state.shortShares === 0) {
        state.shortMarginBalance = 0;
        state.shortCollateralBalance = 0;
        state.shortLots = [];
      }
      return state;
    }
    function calcAccruedMarginInterest(todayISO) {
      const todayDays = parseISODays(todayISO);
      if (todayDays === null || state.marginLots.length === 0) return 0;
      let total = 0;
      for (const lot of state.marginLots) {
        if (lot.loan <= 0 || !lot.date) continue;
        const lotDays = parseISODays(lot.date);
        if (lotDays === null) continue;
        const heldDays = Math.max(0, todayDays - lotDays);
        const rate = Number(lot.rate) > 0 ? Number(lot.rate) : DEFAULT_MARGIN_RATE_PCT;
        total += lot.loan * (rate / 100) * (heldDays / 365);
      }
      return Math.round(total);
    }
    function estimateEquityAtPrice(price, stockOrIsEtf, todayISO = null, feeOpts = null) {
      const px = Number(price) || 0;
      const optDisc = feeOpts && Number(feeOpts.discount) > 0 ? Number(feeOpts.discount) : null;
      const optMinF = feeOpts && feeOpts.minFee !== void 0 && feeOpts.minFee !== null && feeOpts.minFee !== "" && Number(feeOpts.minFee) >= 0 ? Number(feeOpts.minFee) : null;
      const effDisc = optDisc ?? (state.lastFeeDiscount > 0 ? state.lastFeeDiscount : 0.18);
      const effMinFee = optMinF ?? (state.lastMinFee !== null && state.lastMinFee >= 0 ? state.lastMinFee : 20);
      const taxRate = stockOrIsEtf && typeof stockOrIsEtf === "object" ? resolveTwSecuritiesTaxRate({
        code: stockOrIsEtf.code,
        name: stockOrIsEtf.name,
        category: stockOrIsEtf.category,
        tradeDate: todayISO || todayLocalISO(),
        isDayTrade: false,
        creditSell: false
      }).rate : stockOrIsEtf ? 1e-3 : 3e-3;
      let spotGross = 0;
      let spotLiq = 0;
      let spotEstFeeBefore = 0;
      let spotEstFee = 0;
      let spotEstTax = 0;
      if (state.spotShares > 0 && px > 0) {
        spotGross = px * state.spotShares;
        const sf = calcTwFee(spotGross, effDisc, effMinFee);
        spotEstFeeBefore = sf.feeBefore;
        spotEstFee = sf.fee;
        spotEstTax = calcTwTax(spotGross, taxRate);
        spotLiq = spotGross - spotEstFee - spotEstTax;
      }
      let marginGross = 0;
      let marginLiq = 0;
      let marginEstFeeBefore = 0;
      let marginEstFee = 0;
      let marginEstTax = 0;
      let marginAccruedInterest = 0;
      let marginNetEquity = 0;
      if (state.marginShares > 0 && px > 0) {
        marginGross = px * state.marginShares;
        const mf = calcTwFee(marginGross, effDisc, effMinFee);
        marginEstFeeBefore = mf.feeBefore;
        marginEstFee = mf.fee;
        marginEstTax = calcTwTax(marginGross, taxRate);
        marginLiq = marginGross - marginEstFee - marginEstTax;
        marginAccruedInterest = todayISO ? calcAccruedMarginInterest(todayISO) : 0;
        marginNetEquity = marginLiq - state.marginLoanBalance - marginAccruedInterest;
      }
      let shortGross = 0;
      let shortEstBuyFee = 0;
      let shortCoverCost = 0;
      let shortNetEquity = 0;
      if (state.shortShares > 0 && px > 0) {
        shortGross = px * state.shortShares;
        shortEstBuyFee = calcTwFee(shortGross, effDisc, effMinFee).fee;
        shortCoverCost = shortGross + shortEstBuyFee;
        shortNetEquity = state.shortMarginBalance + state.shortCollateralBalance - shortCoverCost;
      }
      const maintNumerator = state.marginShares * px + state.shortCollateralBalance + state.shortMarginBalance;
      const maintDenominator = state.marginLoanBalance + state.shortShares * px;
      const maintenanceRatio = px > 0 && maintDenominator > 0 ? maintNumerator / maintDenominator : null;
      return {
        estFeeDiscount: effDisc,
        estMinFee: effMinFee,
        estFeeBefore: spotEstFeeBefore + marginEstFeeBefore,
        estFee: spotEstFee + marginEstFee + shortEstBuyFee,
        estTax: spotEstTax + marginEstTax,
        spotNetEquity: spotLiq,
        marginNetEquity,
        marginAccruedInterest,
        shortGross,
        shortNetEquity,
        shortCoverCost,
        marketValue: spotLiq + marginNetEquity + shortNetEquity,
        spotUnrealizedPnl: state.spotShares > 0 ? spotLiq - state.spotCostBasis : 0,
        marginUnrealizedPnl: state.marginShares > 0 ? marginLiq - state.marginFullCost - marginAccruedInterest : 0,
        shortUnrealizedPnl: state.shortShares > 0 ? state.shortCollateralBalance - shortCoverCost : 0,
        maintNumerator,
        maintDenominator,
        maintenanceRatio
      };
    }
    return {
      state,
      applyTx,
      finalize,
      calcAccruedMarginInterest,
      estimateEquityAtPrice
    };
  }
  function normalizeLoans(loanConfig) {
    const cfg = loanConfig || {};
    if (Array.isArray(cfg.loans) && cfg.loans.length > 0) {
      return cfg.loans.map((l, idx) => ({
        id: String(l.id || `loan-${idx + 1}`),
        date: String(l.date || "").trim(),
        name: String(l.name || `借款 #${idx + 1}`).trim(),
        principal: Number(l.principal) || 0,
        netCashIn: l.netCashIn !== void 0 && l.netCashIn !== null && l.netCashIn !== "" ? Number(l.netCashIn) || 0 : Number(l.principal) || 0,
        settledLoanId: l.settledLoanId ? String(l.settledLoanId).trim() : null,
        note: String(l.note || "").trim()
      }));
    }
    const legacyDisb = Number(cfg.bankDisbursement) || 0;
    if (legacyDisb > 0) {
      return [
        {
          id: "loan-legacy",
          date: "",
          name: "初始銀行借款",
          principal: legacyDisb,
          netCashIn: legacyDisb,
          settledLoanId: null,
          note: ""
        }
      ];
    }
    return [];
  }
  function calcLoanStateAtDate(data, upToDateISO = null) {
    const allLoans = normalizeLoans(data && data.loanConfig);
    const activeLoans = allLoans.filter((l) => !upToDateISO || !l.date || l.date <= upToDateISO);
    const payments = [...data && data.monthlyPayments || []].filter((p) => p && (!upToDateISO || !p.date || p.date <= upToDateISO)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id || "").localeCompare(String(b.id || "")));
    const disbursedCash = activeLoans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
    const totalBankPayments = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const settledMap = /* @__PURE__ */ new Map();
    for (const l of activeLoans) {
      if (l.settledLoanId) {
        const prevDate = settledMap.get(l.settledLoanId) || "";
        if (!prevDate || l.date && l.date >= prevDate) {
          settledMap.set(l.settledLoanId, l.date || "9999-12-31");
        }
      }
    }
    if (activeLoans.length === 0) {
      let fallbackBal = 0;
      for (let i = payments.length - 1; i >= 0; i--) {
        if (payments[i].balance !== null && payments[i].balance !== void 0 && payments[i].balance !== "") {
          fallbackBal = Number(payments[i].balance) || 0;
          break;
        }
      }
      return {
        loans: [],
        disbursedCash: 0,
        totalLoanBalance: fallbackBal,
        totalBankPayments
      };
    }
    const firstLoanId = activeLoans[0].id;
    const legacyTargetLoan = activeLoans.find((l) => l.id === "loan-legacy") || activeLoans[0];
    const perLoanStates = activeLoans.map((loan) => {
      const isSettled = settledMap.has(loan.id);
      const settledDate = isSettled ? settledMap.get(loan.id) : null;
      let balance = isSettled ? 0 : Number(loan.principal) || 0;
      let lastBalanceDate = loan.date || "";
      for (let i = payments.length - 1; i >= 0; i--) {
        const mp = payments[i];
        if (mp.balance === null || mp.balance === void 0 || mp.balance === "") continue;
        const belongs = mp.loanId === loan.id || !mp.loanId && (activeLoans.length === 1 || loan.id === legacyTargetLoan.id || loan.id === firstLoanId);
        if (!belongs) continue;
        if (isSettled && settledDate && mp.date <= settledDate) {
          balance = 0;
          break;
        }
        balance = Number(mp.balance) || 0;
        lastBalanceDate = mp.date || "";
        break;
      }
      return {
        ...loan,
        isSettled,
        settledDate,
        currentBalance: Math.max(0, balance),
        lastBalanceDate
      };
    });
    let totalLoanBalance = perLoanStates.reduce((s, l) => s + l.currentBalance, 0);
    for (let i = payments.length - 1; i >= 0; i--) {
      const mp = payments[i];
      if (mp.loanId === "__ALL__" && mp.balance !== null && mp.balance !== void 0 && mp.balance !== "") {
        const latestPerLoanDate = perLoanStates.reduce((mx, l) => l.lastBalanceDate > mx ? l.lastBalanceDate : mx, "");
        if (!latestPerLoanDate || mp.date >= latestPerLoanDate) {
          totalLoanBalance = Number(mp.balance) || 0;
        }
        break;
      }
    }
    return {
      loans: perLoanStates,
      disbursedCash,
      totalLoanBalance,
      totalBankPayments
    };
  }
  function calcXIRR(cashflows) {
    if (!Array.isArray(cashflows) || cashflows.length < 2) return null;
    const grouped = /* @__PURE__ */ new Map();
    for (const cf of cashflows) {
      if (!cf || !cf.date) continue;
      const amt = Number(cf.amount);
      if (!Number.isFinite(amt) || Math.abs(amt) < 1e-9) continue;
      grouped.set(cf.date, (grouped.get(cf.date) || 0) + amt);
    }
    const entries = Array.from(grouped.entries()).map(([date, amount]) => ({ day: parseISODays(date), date, amount })).filter((e) => e.day !== null && Math.abs(e.amount) >= 1e-9).sort((a, b) => a.day - b.day);
    if (entries.length < 2) return null;
    let hasPos = false;
    let hasNeg = false;
    for (const e of entries) {
      if (e.amount > 0) hasPos = true;
      if (e.amount < 0) hasNeg = true;
    }
    if (!hasPos || !hasNeg) return null;
    const t0 = entries[0].day;
    const maxDays = entries[entries.length - 1].day - t0;
    if (maxDays <= 0) return null;
    const years = entries.map((e) => (e.day - t0) / 365);
    const amounts = entries.map((e) => e.amount);
    function npv(r) {
      if (r <= -0.999999) return NaN;
      const base = 1 + r;
      let sum = 0;
      for (let i = 0; i < amounts.length; i++) {
        sum += amounts[i] / Math.pow(base, years[i]);
      }
      return sum;
    }
    function dnpv(r) {
      if (r <= -0.999999) return NaN;
      const base = 1 + r;
      let sum = 0;
      for (let i = 0; i < amounts.length; i++) {
        if (years[i] === 0) continue;
        sum -= years[i] * amounts[i] / Math.pow(base, years[i] + 1);
      }
      return sum;
    }
    const guesses = [0.1, 0, 0.25, -0.2, 0.6, -0.5, 1.5, -0.85];
    for (const g of guesses) {
      let r = g;
      for (let iter = 0; iter < 100; iter++) {
        const f = npv(r);
        if (!Number.isFinite(f)) break;
        if (Math.abs(f) < 1e-5) {
          if (r > -0.9999 && r < 50) return r;
          break;
        }
        const df = dnpv(r);
        if (!Number.isFinite(df) || Math.abs(df) < 1e-12) break;
        let next = r - f / df;
        if (!Number.isFinite(next)) break;
        if (next <= -0.9999) next = (r - 0.9999) / 2;
        if (next > 100) next = 100;
        if (Math.abs(next - r) < 1e-7 && Math.abs(npv(next)) < 1e-3) {
          if (next > -0.9999 && next < 50) return next;
          break;
        }
        r = next;
      }
    }
    const grid = [-0.99, -0.9, -0.7, -0.5, -0.3, -0.1, 0, 0.1, 0.3, 0.6, 1, 2, 5, 15, 40];
    for (let i = 0; i < grid.length - 1; i++) {
      let lo = grid[i];
      let hi = grid[i + 1];
      let flo = npv(lo);
      let fhi = npv(hi);
      if (!Number.isFinite(flo) || !Number.isFinite(fhi)) continue;
      if (flo * fhi <= 0) {
        for (let k = 0; k < 80; k++) {
          const mid = (lo + hi) / 2;
          const fmid = npv(mid);
          if (!Number.isFinite(fmid)) break;
          if (Math.abs(fmid) < 1e-5 || Math.abs(hi - lo) < 1e-7) return mid;
          if (flo * fmid <= 0) {
            hi = mid;
            fhi = fmid;
          } else {
            lo = mid;
            flo = fmid;
          }
        }
      }
    }
    return null;
  }
  function calcStockMetrics(stock, stockTxs, stockDayTrades, costMethod, todayISO, notesByCode = null) {
    const sortedTxs = sortTransactionsChronological(stockTxs);
    const machine = createPositionMachine(costMethod);
    const cashflows = [];
    for (const tx of sortedTxs) {
      const res = machine.applyTx(tx);
      const effCf = res.cashflowDelta;
      if (tx.type !== "配股" && Math.abs(effCf) > 1e-9) {
        cashflows.push({ date: tx.date, amount: effCf });
      }
    }
    const st = machine.finalize();
    let linkedDayTradePnl = 0;
    let unlinkedDayTradePnl = 0;
    for (const dt of stockDayTrades || []) {
      const pnl = Number(dt.netPnl) || 0;
      if (dt.linkedToLedger) linkedDayTradePnl += pnl;
      else {
        unlinkedDayTradePnl += pnl;
        cashflows.push({ date: dt.date, amount: pnl });
      }
    }
    const currentPrice = Number(stock.currentPrice) || 0;
    const eq = machine.estimateEquityAtPrice(currentPrice, stock, todayISO);
    const longShares = st.spotShares + st.marginShares;
    const hasPosition = longShares > 0 || st.shortShares > 0;
    if (hasPosition && currentPrice > 0) {
      cashflows.push({ date: todayISO, amount: eq.marketValue });
    }
    const totalLongCostBasis = st.spotCostBasis + st.marginFullCost;
    const costBasis = longShares > 0 ? totalLongCostBasis : st.shortShares > 0 ? st.shortMarginBalance : 0;
    const avgCost = longShares > 0 ? totalLongCostBasis / longShares : st.shortShares > 0 ? st.shortCollateralBalance / st.shortShares : 0;
    const shortAvgPrice = st.shortShares > 0 ? st.shortCollateralBalance / st.shortShares : 0;
    const unrealizedPnl = eq.spotUnrealizedPnl + eq.marginUnrealizedPnl + eq.shortUnrealizedPnl;
    const equityCostBase = st.spotCostBasis + Math.max(0, st.marginFullCost - st.marginLoanBalance) + st.shortMarginBalance;
    const roiBase = longShares > 0 && st.marginShares === 0 && st.shortShares === 0 ? st.spotCostBasis : equityCostBase;
    const unrealizedRoi = hasPosition && roiBase > 0 ? unrealizedPnl / roiBase : 0;
    const realizedPnl = st.realizedTradePnl + st.totalDividends + unlinkedDayTradePnl;
    const waveRealizedPnl = st.realizedTradePnl - linkedDayTradePnl;
    const dayTradePnl = linkedDayTradePnl + unlinkedDayTradePnl;
    const totalPnl = realizedPnl + unrealizedPnl;
    const totalRoi = st.totalBuyCost > 0 ? totalPnl / st.totalBuyCost : 0;
    const xirr = calcXIRR(cashflows);
    const { analysis: ana } = resolveStockAnalysis(stock, notesByCode);
    const targetPriceMeta = resolveTargetPriceMeta(stock, notesByCode);
    const targetPrice = targetPriceMeta.targetPrice;
    const stopLossPrice = Number(ana.stopLossPrice) > 0 ? Number(ana.stopLossPrice) : null;
    const targetUpsidePct = targetPrice && currentPrice > 0 ? (targetPrice - currentPrice) / currentPrice : null;
    const stopLossBufferPct = stopLossPrice && currentPrice > 0 ? (currentPrice - stopLossPrice) / currentPrice : null;
    const costMarginPct = avgCost > 0 && currentPrice > 0 ? (currentPrice - avgCost) / avgCost : null;
    let targetProgressPct = null;
    if (targetPrice && currentPrice > 0) {
      const base = stopLossPrice && stopLossPrice < targetPrice ? stopLossPrice : avgCost > 0 && avgCost < targetPrice ? avgCost : 0;
      targetProgressPct = targetPrice > base ? Math.max(0, Math.min(120, (currentPrice - base) / (targetPrice - base) * 100)) : currentPrice >= targetPrice ? 100 : 0;
    }
    return {
      code: stock.code,
      name: stock.name,
      category: stock.category,
      market: stock.market,
      currentPrice,
      shares: longShares,
      spotShares: st.spotShares,
      marginShares: st.marginShares,
      shortShares: st.shortShares,
      hasPosition,
      marginLoanBalance: st.marginLoanBalance,
      marginAccruedInterest: eq.marginAccruedInterest,
      marginInterestPolicy: MARGIN_INTEREST_LOT_POLICY,
      marginLots: st.marginLots.map((l) => ({ ...l })),
      shortMarginBalance: st.shortMarginBalance,
      shortCollateralBalance: st.shortCollateralBalance,
      shortMarketValue: eq.shortGross,
      shortAvgPrice,
      shortLots: st.shortLots.map((l) => ({ ...l })),
      maintNumerator: eq.maintNumerator,
      maintDenominator: eq.maintDenominator,
      maintenanceRatio: eq.maintenanceRatio,
      costBasis,
      avgCost,
      estFeeDiscount: eq.estFeeDiscount,
      estMinFee: eq.estMinFee,
      estFeeBefore: eq.estFeeBefore,
      estFee: eq.estFee,
      estTax: eq.estTax,
      marketValue: eq.marketValue,
      unrealizedPnl,
      unrealizedRoi,
      realizedTradePnl: st.realizedTradePnl,
      waveRealizedPnl,
      dayTradePnl,
      linkedDayTradePnl,
      unlinkedDayTradePnl,
      totalDividends: st.totalDividends,
      realizedPnl,
      totalPnl,
      totalBuyCost: st.totalBuyCost,
      totalSellProceeds: st.totalSellProceeds + unlinkedDayTradePnl,
      totalRoi,
      xirr,
      targetPrice,
      targetPriceMeta,
      stopLossPrice,
      targetUpsidePct,
      stopLossBufferPct,
      costMarginPct,
      targetProgressPct,
      cashflows,
      txCount: sortedTxs.length
    };
  }
  function getCumulativeCapitalIn(capitalFlows, upToDateISO) {
    let sum = 0;
    for (const cf of capitalFlows || []) {
      if (upToDateISO && cf.date && cf.date > upToDateISO) continue;
      const amt = Number(cf.amount) || 0;
      sum += cf.type === "出金" ? -Math.abs(amt) : Math.abs(amt);
    }
    return sum;
  }
  function calcPortfolioSummary(data, costMethod = "avg", todayISO = todayLocalISO(), notesByCode = null) {
    const stocksList = data.stocks || [];
    const knownCodes = new Set(stocksList.map((s) => s.code));
    const codeByName = new Map(stocksList.filter((s) => s && s.name).map((s) => [s.name, s.code]));
    const txByCode = /* @__PURE__ */ new Map();
    for (const tx of data.transactions || []) {
      if (!txByCode.has(tx.code)) txByCode.set(tx.code, []);
      txByCode.get(tx.code).push(tx);
    }
    const dtByCode = /* @__PURE__ */ new Map();
    const orphanDayTrades = [];
    for (const dt of data.dayTrades || []) {
      if (!dt) continue;
      let resolvedCode = null;
      if (dt.code && knownCodes.has(dt.code)) resolvedCode = dt.code;
      else if (!dt.code && dt.name && codeByName.has(dt.name)) resolvedCode = codeByName.get(dt.name);
      if (resolvedCode) {
        if (!dtByCode.has(resolvedCode)) dtByCode.set(resolvedCode, []);
        dtByCode.get(resolvedCode).push(dt);
      } else {
        orphanDayTrades.push(dt);
      }
    }
    const stockMetrics = stocksList.map(
      (st) => calcStockMetrics(st, txByCode.get(st.code) || [], dtByCode.get(st.code) || [], costMethod, todayISO, notesByCode)
    );
    let totalBuyCost = 0;
    let totalSellAndDiv = 0;
    let totalStockValue = 0;
    let totalUnrealizedPnl = 0;
    let totalRealizedPnl = 0;
    let totalDividends = 0;
    let totalWaveRealizedPnl = 0;
    let totalLinkedDayTradePnl = 0;
    let totalUnlinkedDayTradePnl = 0;
    let totalMarginLoan = 0;
    let totalMarginAccruedInterest = 0;
    let totalShortMarketValue = 0;
    let totalShortMargin = 0;
    let totalShortCollateral = 0;
    let maintNum = 0;
    let maintDen = 0;
    const allStockCashflows = [];
    for (const m of stockMetrics) {
      totalBuyCost += m.totalBuyCost;
      totalSellAndDiv += m.totalSellProceeds;
      totalStockValue += m.marketValue;
      totalUnrealizedPnl += m.unrealizedPnl;
      totalRealizedPnl += m.realizedPnl;
      totalDividends += m.totalDividends;
      totalWaveRealizedPnl += m.waveRealizedPnl;
      totalLinkedDayTradePnl += m.linkedDayTradePnl;
      totalUnlinkedDayTradePnl += m.unlinkedDayTradePnl;
      totalMarginLoan += m.marginLoanBalance || 0;
      totalMarginAccruedInterest += m.marginAccruedInterest || 0;
      totalShortMarketValue += m.shortMarketValue || 0;
      totalShortMargin += m.shortMarginBalance || 0;
      totalShortCollateral += m.shortCollateralBalance || 0;
      maintNum += m.maintNumerator || 0;
      maintDen += m.maintDenominator || 0;
      for (const cf of m.cashflows) {
        allStockCashflows.push(cf);
      }
    }
    for (const dt of orphanDayTrades) {
      const pnl = Number(dt.netPnl) || 0;
      if (dt.linkedToLedger) {
        totalLinkedDayTradePnl += pnl;
      } else {
        totalUnlinkedDayTradePnl += pnl;
        totalRealizedPnl += pnl;
        totalSellAndDiv += pnl;
        if (dt.date && Math.abs(pnl) > 1e-9) {
          allStockCashflows.push({ date: dt.date, amount: pnl });
        }
      }
    }
    const totalDayTradePnl = (data.dayTrades || []).reduce((s, d) => s + (Number(d.netPnl) || 0), 0);
    const loanState = calcLoanStateAtDate(data, todayISO);
    const bankDisbursement = loanState.disbursedCash;
    const totalBankPayments = loanState.totalBankPayments;
    const latestLoanBalance = loanState.totalLoanBalance;
    const cashBalance = bankDisbursement - totalBankPayments - totalBuyCost + totalSellAndDiv;
    const totalNetCapitalIn = getCumulativeCapitalIn(data.capitalFlows || []);
    const adjCashBalance = cashBalance + totalNetCapitalIn;
    const totalNav = adjCashBalance + totalStockValue;
    const netProfitAfterLoan = totalNav - latestLoanBalance - totalNetCapitalIn;
    const capitalDenominator = totalBankPayments + latestLoanBalance + Math.max(0, totalNetCapitalIn);
    const overallRoi = capitalDenominator > 0 ? netProfitAfterLoan / capitalDenominator : 0;
    const overallMaintenanceRatio = maintDen > 0 ? maintNum / maintDen : null;
    const stockXirr = calcXIRR(allStockCashflows);
    const payments = [...data.monthlyPayments || []].sort((a, b) => a.date < b.date ? -1 : 1);
    const equityCashflows = payments.filter((p) => Number(p.amount) > 0).map((p) => ({ date: p.date, amount: -Number(p.amount) }));
    for (const cf of data.capitalFlows || []) {
      const amt = Number(cf.amount) || 0;
      if (amt > 0 && cf.date) {
        equityCashflows.push({ date: cf.date, amount: cf.type === "出金" ? amt : -amt });
      }
    }
    equityCashflows.push({ date: todayISO, amount: totalNav - latestLoanBalance });
    const equityXirr = calcXIRR(equityCashflows);
    return {
      todayISO,
      costMethod,
      stockMetrics,
      totalBuyCost,
      totalSellAndDiv,
      totalStockValue,
      totalUnrealizedPnl,
      totalRealizedPnl,
      totalDividends,
      totalWaveRealizedPnl,
      totalDayTradePnl,
      totalLinkedDayTradePnl,
      totalUnlinkedDayTradePnl,
      totalCombinedPnl: totalRealizedPnl + totalUnrealizedPnl,
      totalMarginLoan,
      totalMarginAccruedInterest,
      marginInterestPolicy: MARGIN_INTEREST_LOT_POLICY,
      totalShortMarketValue,
      totalShortMargin,
      totalShortCollateral,
      overallMaintenanceRatio,
      bankDisbursement,
      totalBankPayments,
      latestLoanBalance,
      loanStates: loanState.loans,
      totalNetCapitalIn,
      cashBalance: adjCashBalance,
      totalNav,
      netProfitAfterLoan,
      overallRoi,
      stockXirr,
      equityXirr,
      holdingCount: stockMetrics.filter((m) => m.hasPosition).length
    };
  }
  function synthesizeHistoricalNavSnapshots(data, cutoffDate) {
    const eventDates = /* @__PURE__ */ new Set();
    for (const tx of data.transactions || []) {
      if (tx && tx.date && tx.date < cutoffDate) eventDates.add(tx.date);
    }
    for (const dt of data.dayTrades || []) {
      if (dt && dt.date && !dt.linkedToLedger && dt.date < cutoffDate) eventDates.add(dt.date);
    }
    for (const mp of data.monthlyPayments || []) {
      if (mp && mp.date && mp.date < cutoffDate) eventDates.add(mp.date);
    }
    for (const cf of data.capitalFlows || []) {
      if (cf && cf.date && cf.date < cutoffDate) eventDates.add(cf.date);
    }
    for (const l of normalizeLoans(data.loanConfig)) {
      if (l.date && l.date < cutoffDate) eventDates.add(l.date);
    }
    const dates = Array.from(eventDates).sort();
    if (!dates.length) return [];
    const stockMeta = new Map(
      (data.stocks || []).map((st) => [
        st.code,
        {
          isEtf: st.category === "ETF" || String(st.code || "").startsWith("00"),
          fallbackPrice: Number(st.currentPrice) || 0
        }
      ])
    );
    const txByDate = /* @__PURE__ */ new Map();
    for (const tx of data.transactions || []) {
      if (!tx || !tx.date || tx.date >= cutoffDate) continue;
      if (!txByDate.has(tx.date)) txByDate.set(tx.date, []);
      txByDate.get(tx.date).push(tx);
    }
    const dtByDate = /* @__PURE__ */ new Map();
    for (const dt of data.dayTrades || []) {
      if (!dt || !dt.date || dt.linkedToLedger || dt.date >= cutoffDate) continue;
      if (!dtByDate.has(dt.date)) dtByDate.set(dt.date, []);
      dtByDate.get(dt.date).push(dt);
    }
    const cfByDate = /* @__PURE__ */ new Map();
    for (const cf of data.capitalFlows || []) {
      if (!cf || !cf.date || cf.date >= cutoffDate) continue;
      if (!cfByDate.has(cf.date)) cfByDate.set(cf.date, []);
      cfByDate.get(cf.date).push(cf);
    }
    const machines = /* @__PURE__ */ new Map();
    const getM = (code) => {
      if (!machines.has(code)) machines.set(code, createPositionMachine("avg"));
      return machines.get(code);
    };
    let unlinkedDayTradePnl = 0;
    let cumCapitalIn = 0;
    let prevNav = null;
    const out = [];
    for (const d of dates) {
      const dayTxs = sortTransactionsChronological(txByDate.get(d) || []);
      for (const tx of dayTxs) {
        getM(tx.code).applyTx(tx);
      }
      for (const dt of dtByDate.get(d) || []) {
        unlinkedDayTradePnl += Number(dt.netPnl) || 0;
      }
      for (const cf of cfByDate.get(d) || []) {
        const amt = Number(cf.amount) || 0;
        cumCapitalIn += cf.type === "出金" ? -Math.abs(amt) : Math.abs(amt);
      }
      let totalBuyCost = 0;
      let totalSellAndDiv = 0;
      let totalStockValue = 0;
      for (const [code, m] of machines.entries()) {
        const st = m.state;
        totalBuyCost += st.totalBuyCost;
        totalSellAndDiv += st.totalSellProceeds;
        const hasPos = st.spotShares > 1e-6 || st.marginShares > 1e-6 || st.shortShares > 1e-6;
        if (!hasPos) continue;
        const meta = stockMeta.get(code) || { isEtf: String(code || "").startsWith("00"), fallbackPrice: 0 };
        const longShares = st.spotShares + st.marginShares;
        const px = st.lastPrice > 0 ? st.lastPrice : longShares > 0 && st.spotCostBasis + st.marginFullCost > 0 ? (st.spotCostBasis + st.marginFullCost) / longShares : meta.fallbackPrice;
        if (px > 0) {
          totalStockValue += m.estimateEquityAtPrice(px, meta.isEtf, d).marketValue;
        }
      }
      const loanState = calcLoanStateAtDate(data, d);
      const cashBalance = loanState.disbursedCash - loanState.totalBankPayments - totalBuyCost + totalSellAndDiv + unlinkedDayTradePnl;
      const totalNav = Math.round((cashBalance + cumCapitalIn + totalStockValue) * 100) / 100;
      const netProfit = Math.round((totalNav - loanState.totalLoanBalance - cumCapitalIn) * 100) / 100;
      const weeklyDelta = prevNav !== null ? Math.round((totalNav - prevNav) * 100) / 100 : 0;
      prevNav = totalNav;
      out.push({
        date: d,
        totalNav,
        loanBalance: Math.round(loanState.totalLoanBalance * 100) / 100,
        netProfit,
        weeklyDelta,
        capitalInAtDate: cumCapitalIn,
        source: "tx_replay"
      });
    }
    return out;
  }
  function getEffectiveNavSnapshots(data) {
    const flows = data.capitalFlows || [];
    const sorted = [...data.navSnapshots || []].sort((a, b) => a.date < b.date ? -1 : 1);
    const realSnaps = sorted.map((sn) => {
      if (sn.source === "excel") {
        const cumCap = getCumulativeCapitalIn(flows, sn.date);
        const effNav = (Number(sn.totalNav) || 0) + cumCap;
        const loan = Number(sn.loanBalance || 0);
        return {
          ...sn,
          totalNav: Math.round(effNav * 100) / 100,
          netProfit: Math.round((effNav - loan - cumCap) * 100) / 100,
          capitalInAtDate: cumCap
        };
      }
      return { ...sn };
    });
    const hasExcelHistory = realSnaps.some((s) => s.source === "excel");
    if (!hasExcelHistory) {
      const cutoffDate = realSnaps.length > 0 ? realSnaps[0].date : "9999-12-31";
      const synthetic = synthesizeHistoricalNavSnapshots(data, cutoffDate);
      if (synthetic.length > 0) {
        return [...synthetic, ...realSnaps];
      }
    }
    return realSnaps;
  }
  function getWeekMondayISO(isoDate) {
    const d = /* @__PURE__ */ new Date(isoDate + "T00:00:00Z");
    if (Number.isNaN(d.getTime())) return isoDate;
    const dow = d.getUTCDay();
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    d.setUTCDate(d.getUTCDate() + diffToMon);
    return d.toISOString().slice(0, 10);
  }
  function getWeekdayZh(isoDate) {
    const d = /* @__PURE__ */ new Date(isoDate + "T00:00:00Z");
    if (Number.isNaN(d.getTime())) return "";
    return ["日", "一", "二", "三", "四", "五", "六"][d.getUTCDay()];
  }
  function calcNavPeriodDeltas(data, summary, todayISO = todayLocalISO()) {
    const snaps = getEffectiveNavSnapshots(data).filter((s) => s.source !== "tx_replay");
    const todayNav = Number(summary && summary.totalNav) || 0;
    const flows = data.capitalFlows || [];
    let prevSnap = null;
    for (let i = snaps.length - 1; i >= 0; i--) {
      if (snaps[i].date < todayISO) {
        prevSnap = snaps[i];
        break;
      }
    }
    const todayDow = (/* @__PURE__ */ new Date(todayISO + "T00:00:00Z")).getUTCDay();
    const dayGap = prevSnap ? Math.round((Date.parse(todayISO + "T00:00:00Z") - Date.parse(prevSnap.date + "T00:00:00Z")) / 864e5) : Infinity;
    const isPrevTradingDay = dayGap === 1 || todayDow === 1 && dayGap <= 3 || todayDow === 6 && dayGap === 1 || todayDow === 0 && dayGap <= 2;
    const holdings = (summary && summary.stockMetrics || []).filter((m) => m.hasPosition || m.shares > 0);
    const stockMap = new Map((data.stocks || []).map((s) => [s.code, s]));
    const hasAllPrevClose = holdings.length > 0 && holdings.every((m) => {
      const st = stockMap.get(m.code);
      return st && Number(st.prevClose) > 0 && st.prevCloseDate === todayISO;
    });
    let daily = { available: false };
    if (!isPrevTradingDay && hasAllPrevClose) {
      let estPrevStockVal = 0;
      for (const m of holdings) {
        const st = stockMap.get(m.code);
        const prevPx = Number(st.prevClose);
        const spotSh = m.spotShares !== void 0 ? m.spotShares : m.shares;
        const marginSh = m.marginShares || 0;
        const shortSh = m.shortShares || 0;
        const effDisc = m.estFeeDiscount > 0 ? m.estFeeDiscount : 0.18;
        const effMinFee = m.estMinFee !== void 0 && m.estMinFee !== null && m.estMinFee >= 0 ? m.estMinFee : 20;
        const taxRate = resolveTwSecuritiesTaxRate({
          code: st.code,
          name: st.name,
          category: st.category,
          tradeDate: todayISO,
          isDayTrade: false,
          creditSell: false
        }).rate;
        if (spotSh > 0) {
          const g = prevPx * spotSh;
          estPrevStockVal += g - calcTwFee(g, effDisc, effMinFee).fee - calcTwTax(g, taxRate);
        }
        if (marginSh > 0) {
          const g = prevPx * marginSh;
          const liq = g - calcTwFee(g, effDisc, effMinFee).fee - calcTwTax(g, taxRate);
          estPrevStockVal += liq - (m.marginLoanBalance || 0) - (m.marginAccruedInterest || 0);
        }
        if (shortSh > 0) {
          const g = prevPx * shortSh;
          const coverCost = g + calcTwFee(g, effDisc, effMinFee).fee;
          estPrevStockVal += (m.shortMarginBalance || 0) + (m.shortCollateralBalance || 0) - coverCost;
        }
      }
      const estPrevNav = (Number(summary && summary.cashBalance) || 0) + estPrevStockVal;
      const diff = todayNav - estPrevNav;
      const pct = estPrevNav > 0 ? diff / estPrevNav : null;
      daily = {
        available: true,
        mode: "prevCloseEst",
        baseDate: null,
        baseNav: estPrevNav,
        curNav: todayNav,
        diff,
        pct,
        pureDiff: diff,
        capDelta: 0,
        lastSnapDate: prevSnap ? prevSnap.date : null,
        lastSnapDiff: prevSnap ? todayNav - prevSnap.totalNav : null
      };
    } else if (prevSnap) {
      const baseNav = Number(prevSnap.totalNav) || 0;
      const diff = todayNav - baseNav;
      const capDelta = getCumulativeCapitalIn(flows, todayISO) - getCumulativeCapitalIn(flows, prevSnap.date);
      const pureDiff = diff - capDelta;
      const pct = baseNav > 0 ? pureDiff / baseNav : null;
      const rawPct = baseNav > 0 ? diff / baseNav : null;
      daily = {
        available: true,
        mode: isPrevTradingDay ? "prevDaySnap" : "lastSnap",
        baseDate: prevSnap.date,
        baseWeekday: getWeekdayZh(prevSnap.date),
        baseNav,
        curNav: todayNav,
        diff,
        pct,
        rawPct,
        pureDiff,
        capDelta
      };
    }
    const byWeek = /* @__PURE__ */ new Map();
    for (const s of snaps) {
      const mon = getWeekMondayISO(s.date);
      const prev = byWeek.get(mon);
      if (!prev || s.date >= prev.date) {
        byWeek.set(mon, { weekMon: mon, date: s.date, totalNav: Number(s.totalNav) || 0, isLive: false });
      }
    }
    const curWeekMon = getWeekMondayISO(todayISO);
    if (todayDow === 5 || todayDow === 6 || todayDow === 0) {
      const existingCur = byWeek.get(curWeekMon);
      byWeek.set(curWeekMon, {
        weekMon: curWeekMon,
        date: existingCur && todayDow !== 5 ? existingCur.date : todayISO,
        totalNav: todayNav,
        isLive: true
      });
    }
    const weekKeys = Array.from(byWeek.keys()).filter((mon) => todayDow === 5 || todayDow === 6 || todayDow === 0 ? mon <= curWeekMon : mon < curWeekMon).sort();
    let weekly = { available: false };
    if (weekKeys.length >= 2) {
      const latestWeek = byWeek.get(weekKeys[weekKeys.length - 1]);
      const prevWeek = byWeek.get(weekKeys[weekKeys.length - 2]);
      const isCurrentWeekLive = latestWeek.weekMon === curWeekMon;
      const diff = latestWeek.totalNav - prevWeek.totalNav;
      const capEndISO = isCurrentWeekLive ? todayISO : latestWeek.date;
      const capDelta = getCumulativeCapitalIn(flows, capEndISO) - getCumulativeCapitalIn(flows, prevWeek.date);
      const pureDiff = diff - capDelta;
      const pct = prevWeek.totalNav > 0 ? pureDiff / prevWeek.totalNav : null;
      const rawPct = prevWeek.totalNav > 0 ? diff / prevWeek.totalNav : null;
      const isWeekdayBeforeFri = todayDow >= 1 && todayDow <= 4;
      const wtdCapDelta = isWeekdayBeforeFri ? getCumulativeCapitalIn(flows, todayISO) - getCumulativeCapitalIn(flows, latestWeek.date) : 0;
      const wtdDiff = isWeekdayBeforeFri ? todayNav - latestWeek.totalNav - wtdCapDelta : null;
      const wtdPct = isWeekdayBeforeFri && latestWeek.totalNav > 0 ? wtdDiff / latestWeek.totalNav : null;
      weekly = {
        available: true,
        latestDate: latestWeek.date,
        latestWeekday: getWeekdayZh(latestWeek.date),
        latestNav: latestWeek.totalNav,
        prevDate: prevWeek.date,
        prevWeekday: getWeekdayZh(prevWeek.date),
        prevNav: prevWeek.totalNav,
        diff,
        pct,
        rawPct,
        pureDiff,
        capDelta,
        isCurrentWeekLive,
        wtdDiff,
        wtdPct
      };
    }
    return { daily, weekly };
  }
  function calcDrawdownSeries(snapshots, rangeKey = "ALL", todayISO = todayLocalISO()) {
    const sorted = [...snapshots || []].sort((a, b) => a.date < b.date ? -1 : 1);
    if (sorted.length === 0) {
      return { points: [], maxDrawdownPct: 0, maxDrawdownAmt: 0, peakDate: null, troughDate: null };
    }
    const refDay = parseISODays(sorted[sorted.length - 1].date) || parseISODays(todayISO);
    const daysMap = { "3M": 92, "6M": 183, "1Y": 366, "3Y": 1096 };
    const cutoff = daysMap[rangeKey] ? refDay - daysMap[rangeKey] : -Infinity;
    const filtered = sorted.filter((s) => (parseISODays(s.date) ?? 0) >= cutoff);
    let peak = -Infinity;
    let peakDate = null;
    let maxDrawdownPct = 0;
    let maxDrawdownAmt = 0;
    let mddPeakDate = null;
    let mddTroughDate = null;
    const points = filtered.map((s) => {
      const nav = Number(s.totalNav) || 0;
      if (nav > peak) {
        peak = nav;
        peakDate = s.date;
      }
      const ddAmt = nav - peak;
      const ddPct = peak > 0 ? ddAmt / peak : 0;
      if (ddPct < maxDrawdownPct) {
        maxDrawdownPct = ddPct;
        maxDrawdownAmt = ddAmt;
        mddPeakDate = peakDate;
        mddTroughDate = s.date;
      }
      return {
        ...s,
        ddPct,
        ddAmt
      };
    });
    return { points, maxDrawdownPct, maxDrawdownAmt, peakDate: mddPeakDate, troughDate: mddTroughDate };
  }
  function calcAnnualStats(data, summary) {
    const snapshots = getEffectiveNavSnapshots(data);
    const todayISO = summary && summary.todayISO || todayLocalISO();
    const curYear = todayISO.slice(0, 4);
    const yearEndSnap = /* @__PURE__ */ new Map();
    for (const sn of snapshots) {
      const y = String(sn.date || "").slice(0, 4);
      if (y) yearEndSnap.set(y, sn);
    }
    const divByYear = /* @__PURE__ */ new Map();
    for (const tx of data.transactions || []) {
      if (tx.type === "配息" && tx.date) {
        const y = tx.date.slice(0, 4);
        divByYear.set(y, (divByYear.get(y) || 0) + (Number(tx.netCashflow) || 0));
      }
    }
    const payByYear = /* @__PURE__ */ new Map();
    for (const mp of data.monthlyPayments || []) {
      if (mp.date) {
        const y = mp.date.slice(0, 4);
        payByYear.set(y, (payByYear.get(y) || 0) + (Number(mp.amount) || 0));
      }
    }
    const yearsSet = new Set(yearEndSnap.keys());
    if (summary) yearsSet.add(curYear);
    const years = Array.from(yearsSet).sort();
    const firstYearNum = years.length > 0 ? Number(years[0]) : NaN;
    const beforeFirstYearISO = Number.isFinite(firstYearNum) ? `${String(firstYearNum - 1).padStart(4, "0")}-12-31` : null;
    let prevDisbursed = calcLoanStateAtDate(data, beforeFirstYearISO).disbursedCash;
    let prevCumCap = beforeFirstYearISO ? getCumulativeCapitalIn(data.capitalFlows || [], beforeFirstYearISO) : 0;
    const rows = [];
    let prevNav = prevDisbursed + prevCumCap;
    let prevProfit = 0;
    for (let i = 0; i < years.length; i++) {
      const y = years[i];
      const snap = yearEndSnap.get(y);
      const isCurrentYear = y === curYear && summary;
      const totalNav = isCurrentYear ? summary.totalNav : snap ? Number(snap.totalNav) || 0 : prevNav;
      const refDate = isCurrentYear ? todayISO : snap ? snap.date : `${y}-12-31`;
      const loanAtRef = calcLoanStateAtDate(data, refDate);
      const loanBalance = isCurrentYear ? summary.latestLoanBalance : snap && snap.loanBalance !== void 0 ? Number(snap.loanBalance) || 0 : loanAtRef.totalLoanBalance;
      const cumDisbUpToYear = isCurrentYear ? summary.bankDisbursement ?? loanAtRef.disbursedCash : loanAtRef.disbursedCash;
      const cumCapUpToYear = isCurrentYear ? summary.totalNetCapitalIn ?? getCumulativeCapitalIn(data.capitalFlows || [], refDate) : getCumulativeCapitalIn(data.capitalFlows || [], refDate);
      const netProfitAfterLoan = isCurrentYear ? summary.netProfitAfterLoan : totalNav - loanBalance - cumCapUpToYear;
      const yearCapIn = Math.round((cumCapUpToYear - prevCumCap) * 100) / 100;
      const yearLoanIn = Math.round((cumDisbUpToYear - prevDisbursed) * 100) / 100;
      const annualNavDiff = totalNav - prevNav - yearCapIn - yearLoanIn;
      const annualProfitDiff = i === 0 ? netProfitAfterLoan : netProfitAfterLoan - prevProfit;
      const baseCapital = prevNav + Math.max(0, yearCapIn) + Math.max(0, yearLoanIn);
      const annualReturnPct = baseCapital > 0 ? annualNavDiff / baseCapital : 0;
      rows.push({
        year: y,
        date: refDate,
        isLive: Boolean(isCurrentYear),
        totalNav: Math.round(totalNav * 100) / 100,
        loanBalance: Math.round(loanBalance * 100) / 100,
        netProfitAfterLoan: Math.round(netProfitAfterLoan * 100) / 100,
        annualCapitalIn: yearCapIn,
        annualLoanIn: yearLoanIn,
        annualNavDiff: Math.round(annualNavDiff * 100) / 100,
        annualProfitDiff: Math.round(annualProfitDiff * 100) / 100,
        annualReturnPct,
        annualDividends: Math.round((divByYear.get(y) || 0) * 100) / 100,
        annualPayments: Math.round((payByYear.get(y) || 0) * 100) / 100
      });
      prevNav = totalNav;
      prevProfit = netProfitAfterLoan;
      prevDisbursed = cumDisbUpToYear;
      prevCumCap = cumCapUpToYear;
    }
    return rows;
  }
  function diagnoseFinancials(stock, metrics) {
    const fin = stock && stock.financialReports || {};
    const qList = [...fin.quarterly || []].sort((a, b) => a.period > b.period ? -1 : 1);
    const aList = [...fin.annual || []].sort((a, b) => a.period > b.period ? -1 : 1);
    if (qList.length === 0 && aList.length === 0) {
      return `【${stock.code} ${stock.name} 本機財報體質診斷】
目前尚無財報／季報資料，請先點擊「🔄 線上同步季報」或手動補錄季報後再執行診斷。`;
    }
    const lines = [];
    lines.push(`【${stock.code} ${stock.name} 本機財報體質診斷（${todayLocalISO()}）】`);
    if (qList.length > 0) {
      const latest = qList[0];
      const prev = qList[1];
      lines.push(`
1. 最新單季表現（${latest.period}）：`);
      lines.push(`• 單季營收 ${Number(latest.revenue || 0).toLocaleString("zh-TW")} 億元 ｜ EPS ${Number(latest.eps || 0).toFixed(2)} 元`);
      const gmStr = latest.grossMargin !== null && latest.grossMargin !== void 0 ? `${Number(latest.grossMargin).toFixed(2)}%` : "--";
      const omStr = latest.operatingMargin !== null && latest.operatingMargin !== void 0 ? `${Number(latest.operatingMargin).toFixed(2)}%` : "--";
      const nmStr = latest.netMargin !== null && latest.netMargin !== void 0 ? `${Number(latest.netMargin).toFixed(2)}%` : "--";
      lines.push(`• 獲利三率：毛利率 ${gmStr} ／ 營益率 ${omStr} ／ 淨利率 ${nmStr}`);
      if (prev) {
        const revQoq = prev.revenue > 0 ? (latest.revenue - prev.revenue) / prev.revenue * 100 : null;
        const epsQoq = prev.eps !== 0 && prev.eps !== null ? (latest.eps - prev.eps) / Math.abs(prev.eps) * 100 : null;
        const gmDiff = (latest.grossMargin ?? null) !== null && (prev.grossMargin ?? null) !== null ? latest.grossMargin - prev.grossMargin : null;
        const omDiff = (latest.operatingMargin ?? null) !== null && (prev.operatingMargin ?? null) !== null ? latest.operatingMargin - prev.operatingMargin : null;
        lines.push(`
2. 季對季動能（對比 ${prev.period}）：`);
        const qoqParts = [];
        if (revQoq !== null) qoqParts.push(`營收 QoQ ${revQoq >= 0 ? "+" : ""}${revQoq.toFixed(1)}%`);
        if (epsQoq !== null) qoqParts.push(`EPS QoQ ${epsQoq >= 0 ? "+" : ""}${epsQoq.toFixed(1)}%`);
        if (gmDiff !== null) qoqParts.push(`毛利率 ${gmDiff >= 0 ? "+" : ""}${gmDiff.toFixed(2)} ppt`);
        if (omDiff !== null) qoqParts.push(`營益率 ${omDiff >= 0 ? "+" : ""}${omDiff.toFixed(2)} ppt`);
        lines.push(`• ${qoqParts.join(" ｜ ")}`);
        if (gmDiff !== null && gmDiff <= -3) {
          lines.push(`⚠️ 毛利率異常承壓警示：單季毛利率下滑 ${Math.abs(gmDiff).toFixed(2)} 個百分點，須追蹤產品組合、良率爬坡或原料成本變化。`);
        } else if (gmDiff !== null && omDiff !== null && gmDiff > 0 && omDiff > 0 && (revQoq === null || revQoq > 0)) {
          lines.push(`✅ 三率與營收正向擴張：營收、毛利率與營益率同步走升，具強勢營運槓桿效應。`);
        }
      }
      const epsSlice = qList.slice(0, 4).filter((q) => Number.isFinite(Number(q.eps)));
      if (epsSlice.length > 0 && metrics && metrics.currentPrice > 0) {
        const rawSum = epsSlice.reduce((s, q) => s + Number(q.eps), 0);
        const ttmEps = epsSlice.length === 4 ? rawSum : rawSum / epsSlice.length * 4;
        const pe = ttmEps > 0 ? metrics.currentPrice / ttmEps : null;
        lines.push(`
3. 估值與持股對照：`);
        lines.push(`• 近 ${epsSlice.length} 季推估年化 EPS：${ttmEps.toFixed(2)} 元${epsSlice.length < 4 ? "（依已公佈季數年化）" : "（TTM）"}`);
        if (pe !== null) {
          lines.push(`• 以現價 ${metrics.currentPrice} 元計，推估本益比約 ${pe.toFixed(1)} 倍${pe < 12 ? "（偏低估值區間）" : pe > 30 ? "（高成長高估值區間，須留意回檔波動）" : "（合理成長估值區間）"}`);
        }
        if (metrics.shares > 0 && metrics.avgCost > 0) {
          const costDiff = (metrics.currentPrice - metrics.avgCost) / metrics.avgCost * 100;
          lines.push(`• 目前持股 ${metrics.shares.toLocaleString("zh-TW")} 股，平均成本 ${metrics.avgCost.toFixed(2)} 元（現價距均價 ${costDiff >= 0 ? "+" : ""}${costDiff.toFixed(2)}%）`);
        }
      }
    }
    if (aList.length > 0) {
      const a0 = aList[0];
      lines.push(`
4. 年度參考（${a0.period}）：營收 ${Number(a0.revenue || 0).toLocaleString("zh-TW")} 億 ｜ EPS ${Number(a0.eps || 0).toFixed(2)} 元${a0.note ? `（${a0.note}）` : ""}`);
    }
    return lines.join("\n");
  }
  function generateContinuousMonths(startMonth, endMonth) {
    const sm = /^(\d{4})-(\d{2})$/.exec(String(startMonth || "").trim());
    const em = /^(\d{4})-(\d{2})$/.exec(String(endMonth || "").trim());
    if (!sm || !em) return [];
    let y = parseInt(sm[1], 10);
    let m = parseInt(sm[2], 10);
    const ey = parseInt(em[1], 10);
    const emNum = parseInt(em[2], 10);
    if (m < 1 || m > 12 || emNum < 1 || emNum > 12) return [];
    if (y > ey || y === ey && m > emNum) return [];
    const out = [];
    while (y < ey || y === ey && m <= emNum) {
      out.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
      m++;
      if (m > 12) {
        m = 1;
        y++;
      }
    }
    return out;
  }
  function calcRealizedTrendSeries(data, options = {}) {
    const {
      period = "year",
      costMethod = "avg",
      todayISO = todayLocalISO(),
      maxMonths = 24,
      extendToCurrentMonth = true
    } = options || {};
    const isYear = period === "year";
    const keyFn = (d) => isYear ? String(d).slice(0, 4) : String(d).slice(0, 7);
    const keyRe = isYear ? /^\d{4}$/ : /^\d{4}-\d{2}$/;
    const buckets = /* @__PURE__ */ new Map();
    const ensure = (k) => {
      if (!buckets.has(k)) buckets.set(k, { div: 0, wave: 0, dt: 0 });
      return buckets.get(k);
    };
    const transactions = data && Array.isArray(data.transactions) ? data.transactions : [];
    const dayTrades = data && Array.isArray(data.dayTrades) ? data.dayTrades : [];
    const txByCode = /* @__PURE__ */ new Map();
    for (const tx of transactions) {
      if (!tx || !tx.date || String(tx.date).length < 7) continue;
      const k = keyFn(tx.date);
      if (!keyRe.test(k)) continue;
      if (!txByCode.has(tx.code)) txByCode.set(tx.code, []);
      txByCode.get(tx.code).push(tx);
    }
    for (const [, txs] of txByCode.entries()) {
      const sorted = sortTransactionsChronological(txs);
      const m = createPositionMachine(costMethod);
      for (const tx of sorted) {
        const k = keyFn(tx.date);
        const prevReal = m.state.realizedTradePnl;
        const prevDiv = m.state.totalDividends;
        m.applyTx(tx);
        const dReal = m.state.realizedTradePnl - prevReal;
        const dDiv = m.state.totalDividends - prevDiv;
        if (dReal !== 0) ensure(k).wave += dReal;
        if (dDiv !== 0) ensure(k).div += dDiv;
      }
    }
    for (const dt2 of dayTrades) {
      if (!dt2 || !dt2.date || String(dt2.date).length < 7) continue;
      const k = keyFn(dt2.date);
      if (!keyRe.test(k)) continue;
      const pnl = Number(dt2.netPnl) || 0;
      const b = ensure(k);
      b.dt += pnl;
      if (dt2.linkedToLedger) b.wave -= pnl;
    }
    const rawKeys = Array.from(buckets.keys()).filter((k) => keyRe.test(k)).sort();
    if (rawKeys.length === 0) {
      return { labels: [], div: [], wave: [], dt: [], rows: [] };
    }
    let keys = [];
    if (isYear) {
      const startYear = parseInt(rawKeys[0], 10);
      const endYear = parseInt(rawKeys[rawKeys.length - 1], 10);
      for (let y = startYear; y <= endYear; y++) {
        keys.push(String(y).padStart(4, "0"));
      }
    } else {
      const startMonth = rawKeys[0];
      const latestDataMonth = rawKeys[rawKeys.length - 1];
      const curMonth = todayISO && /^\d{4}-\d{2}/.test(String(todayISO)) ? String(todayISO).slice(0, 7) : "";
      let endMonth = latestDataMonth;
      if (extendToCurrentMonth && curMonth && curMonth > latestDataMonth) {
        const gapMonths = generateContinuousMonths(latestDataMonth, curMonth).length - 1;
        if (!Number.isFinite(maxMonths) || maxMonths <= 0 || gapMonths < maxMonths) {
          endMonth = curMonth;
        }
      }
      keys = generateContinuousMonths(startMonth, endMonth);
      if (Number.isFinite(maxMonths) && maxMonths > 0 && keys.length > maxMonths) {
        keys = keys.slice(-maxMonths);
      }
    }
    const div = keys.map((k) => Math.round(buckets.get(k)?.div || 0));
    const wave = keys.map((k) => Math.round(buckets.get(k)?.wave || 0));
    const dt = keys.map((k) => Math.round(buckets.get(k)?.dt || 0));
    const rows = keys.map((k, i) => ({ period: k, div: div[i], wave: wave[i], dt: dt[i] }));
    return { labels: keys, div, wave, dt, rows };
  }
  function filterDayTradesByRange(dayTrades, { from = "", to = "", query = "" } = {}) {
    let start = String(from || "").trim().slice(0, 10);
    let end = String(to || "").trim().slice(0, 10);
    if (start && end && start > end) {
      const tmp = start;
      start = end;
      end = tmp;
    }
    const q = String(query || "").trim().toLowerCase();
    return (dayTrades || []).filter((d) => {
      if (!d) return false;
      const dt = String(d.date || "").trim().slice(0, 10);
      if (start && (!dt || dt < start)) return false;
      if (end && (!dt || dt > end)) return false;
      if (q) {
        const hay = `${d.code || ""} ${d.name || ""} ${dt}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }
  function calcDayTradePeriodSeries(dayTrades, { period = "month", fillEmpty = true } = {}) {
    const isYear = period === "year";
    const buckets = /* @__PURE__ */ new Map();
    const validDates = [];
    for (const dt of dayTrades || []) {
      if (!dt || !dt.date) continue;
      const dStr = String(dt.date).trim().slice(0, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dStr)) continue;
      validDates.push(dStr);
      const key = isYear ? dStr.slice(0, 4) : dStr.slice(0, 7);
      if (!buckets.has(key)) buckets.set(key, { netPnl: 0, count: 0, wins: 0 });
      const b = buckets.get(key);
      const pnl = Number(dt.netPnl) || 0;
      b.netPnl += pnl;
      b.count += 1;
      if (pnl > 0) b.wins += 1;
    }
    const rawKeys = Array.from(buckets.keys()).sort();
    if (rawKeys.length === 0) {
      return { labels: [], netPnls: [], cumPnls: [], counts: [], wins: [], winRates: [] };
    }
    let keys;
    if (!fillEmpty) {
      keys = rawKeys;
    } else if (isYear) {
      const startYear = parseInt(rawKeys[0], 10);
      const endYear = parseInt(rawKeys[rawKeys.length - 1], 10);
      keys = [];
      for (let y = startYear; y <= endYear; y++) {
        keys.push(String(y).padStart(4, "0"));
      }
    } else {
      keys = generateContinuousMonths(rawKeys[0], rawKeys[rawKeys.length - 1]);
    }
    const netPnls = [];
    const cumPnls = [];
    const counts = [];
    const wins = [];
    const winRates = [];
    let running = 0;
    for (const k of keys) {
      const b = buckets.get(k) || { netPnl: 0, count: 0, wins: 0 };
      const pnl = Math.round(b.netPnl);
      running += pnl;
      netPnls.push(pnl);
      cumPnls.push(running);
      counts.push(b.count);
      wins.push(b.wins);
      winRates.push(b.count > 0 ? Number((b.wins / b.count * 100).toFixed(1)) : null);
    }
    return { labels: keys, netPnls, cumPnls, counts, wins, winRates };
  }

  // src/portfolio/nav_backfill.js
  var HIST_PRICE_CACHE_KEY = "tw_stock_hist_price_cache_v1";
  var AI_CFG_KEY = "tw_stock_ai_config_v1";
  function shiftIsoDate(isoDate, deltaDays) {
    const ms = Date.parse(String(isoDate || "") + "T00:00:00Z");
    if (!Number.isFinite(ms)) return isoDate;
    return new Date(ms + deltaDays * 864e5).toISOString().slice(0, 10);
  }
  function hasWeekdayBetween(startIsoExclusive, endIsoInclusive) {
    const sMs = Date.parse(String(startIsoExclusive || "") + "T00:00:00Z");
    const eMs = Date.parse(String(endIsoInclusive || "") + "T00:00:00Z");
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) return false;
    const maxSteps = Math.min(14, Math.floor((eMs - sMs) / 864e5));
    for (let i = 1; i <= maxSteps; i++) {
      const dow = new Date(sMs + i * 864e5).getUTCDay();
      if (dow >= 1 && dow <= 5) return true;
    }
    return (eMs - sMs) / 864e5 > 14;
  }
  function hashStringFnv1a(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }
  function computeHistBackfillPlan(data, todayISO = todayLocalISO()) {
    const realSnaps = (data.navSnapshots || []).filter((s) => s && s.date && s.source !== "tx_replay");
    if (realSnaps.some((s) => s.source === "excel")) {
      return { needed: false, reason: "excel_history" };
    }
    const histTxs = (data.transactions || []).filter((t) => t && t.date && t.date < todayISO);
    const histDts = (data.dayTrades || []).filter((d) => d && d.date && !d.linkedToLedger && d.date < todayISO);
    const histMps = (data.monthlyPayments || []).filter((m) => m && m.date && m.date < todayISO);
    const histCfs = (data.capitalFlows || []).filter((c) => c && c.date && c.date < todayISO);
    const histLoans = normalizeLoans(data.loanConfig).filter((l) => l.date && l.date < todayISO);
    const allDates = [];
    for (const t of histTxs) allDates.push(t.date);
    for (const d of histDts) allDates.push(d.date);
    for (const m of histMps) allDates.push(m.date);
    for (const c of histCfs) allDates.push(c.date);
    for (const l of histLoans) allDates.push(l.date);
    allDates.sort();
    if (!allDates.length) return { needed: false, reason: "no_hist_events" };
    const minEventDate = allDates[0];
    const yesterdayISO = shiftIsoDate(todayISO, -1);
    if (minEventDate > yesterdayISO) return { needed: false, reason: "only_today" };
    const fpPayload = JSON.stringify({
      bank: Number((data.loanConfig || {}).bankDisbursement) || 0,
      loans: normalizeLoans(data.loanConfig).map((l) => [l.id, l.date, l.principal, l.netCashIn, l.settledLoanId || ""]),
      tx: [...histTxs].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.id || "").localeCompare(String(b.id || ""))).map((t) => [t.date, t.code, t.type, Number(t.shares) || 0, Number(t.price) || 0, Number(t.netCashflow) || 0, Number(t.marginLoan) || 0, Number(t.shortMargin) || 0, Number(t.shortCollateral) || 0]),
      dt: [...histDts].map((d) => [d.date, d.code || "", Number(d.netPnl) || 0]).sort(),
      mp: [...histMps].map((m) => [m.date, m.loanId || "", Number(m.amount) || 0, m.balance ?? ""]).sort(),
      cf: [...histCfs].map((c) => [c.date, c.type || "", Number(c.amount) || 0]).sort()
    });
    const fingerprint = hashStringFnv1a(fpPayload);
    const sortedTxs = sortTransactionsChronological(histTxs);
    const stockState = /* @__PURE__ */ new Map();
    for (const tx of sortedTxs) {
      const code = String(tx.code || "").trim().toUpperCase();
      if (!code) continue;
      if (!stockState.has(code)) {
        stockState.set(code, { longShares: 0, shortShares: 0, startDate: null, lastHeldDate: null });
      }
      const st = stockState.get(code);
      const sh = Number(tx.shares) || 0;
      if (tx.type === "買進" || tx.type === "融資買進" || tx.type === "配股") {
        if (st.startDate === null) st.startDate = tx.date;
        st.longShares += sh;
        st.lastHeldDate = tx.date;
      } else if (tx.type === "賣出" || tx.type === "融資賣出") {
        st.longShares = Math.max(0, st.longShares - sh);
        st.lastHeldDate = tx.date;
        if (Math.abs(st.longShares) < 1e-6) st.longShares = 0;
      } else if (tx.type === "融券賣出") {
        if (st.startDate === null) st.startDate = tx.date;
        st.shortShares += sh;
        st.lastHeldDate = tx.date;
      } else if (tx.type === "融券買進") {
        st.shortShares = Math.max(0, st.shortShares - sh);
        st.lastHeldDate = tx.date;
        if (Math.abs(st.shortShares) < 1e-6) st.shortShares = 0;
      }
    }
    const stockWindows = {};
    for (const [code, st] of stockState.entries()) {
      if (!st.startDate) continue;
      const stillOpen = st.longShares > 1e-6 || st.shortShares > 1e-6;
      const endDate = stillOpen ? yesterdayISO : st.lastHeldDate || st.startDate;
      stockWindows[code] = {
        startDate: shiftIsoDate(st.startDate, -7),
        endDate: endDate > yesterdayISO ? yesterdayISO : endDate
      };
    }
    const existingHistSnaps = realSnaps.filter((s) => s.date < todayISO).sort((a, b) => a.date < b.date ? -1 : 1);
    const earliestSnapDate = existingHistSnaps.length ? existingHistSnaps[0].date : null;
    const latestHistSnapDate = existingHistSnaps.length ? existingHistSnaps[existingHistSnaps.length - 1].date : null;
    const meta = data.histFillMeta || null;
    const oldestMovedEarlier = !earliestSnapDate || minEventDate < earliestSnapDate;
    const ledgerChanged = !meta || meta.fingerprint !== fingerprint;
    const hasGap = (!latestHistSnapDate || hasWeekdayBetween(latestHistSnapDate, yesterdayISO)) && (!meta || meta.lastGapCheckDate !== todayISO);
    const needed = oldestMovedEarlier || ledgerChanged || hasGap;
    return {
      needed,
      reason: oldestMovedEarlier ? "oldest_moved" : ledgerChanged ? "ledger_changed" : hasGap ? "missing_days" : "up_to_date",
      minEventDate,
      maxFillDate: yesterdayISO,
      fingerprint,
      stockWindows,
      oldestMovedEarlier,
      ledgerChanged,
      hasGap
    };
  }
  function reconstructDailyNavSnapshots(data, priceHistoryByCode = {}, todayISO = todayLocalISO()) {
    const yesterdayISO = shiftIsoDate(todayISO, -1);
    const existingReal = (data.navSnapshots || []).filter(
      (s) => s && s.date && s.source !== "hist_fill" && s.source !== "tx_replay"
    );
    const realDateSet = new Set(existingReal.map((s) => s.date));
    const eventDateSet = /* @__PURE__ */ new Set();
    for (const tx of data.transactions || []) {
      if (tx && tx.date && tx.date < todayISO) eventDateSet.add(tx.date);
    }
    for (const dt of data.dayTrades || []) {
      if (dt && dt.date && !dt.linkedToLedger && dt.date < todayISO) eventDateSet.add(dt.date);
    }
    for (const mp of data.monthlyPayments || []) {
      if (mp && mp.date && mp.date < todayISO) eventDateSet.add(mp.date);
    }
    for (const cf of data.capitalFlows || []) {
      if (cf && cf.date && cf.date < todayISO) eventDateSet.add(cf.date);
    }
    for (const l of normalizeLoans(data.loanConfig)) {
      if (l.date && l.date < todayISO) eventDateSet.add(l.date);
    }
    const sortedEvents = Array.from(eventDateSet).sort();
    if (!sortedEvents.length) {
      return {
        mergedSnapshots: [...existingReal].sort((a, b) => a.date < b.date ? -1 : 1),
        addedCount: 0,
        filledFrom: "",
        filledTo: ""
      };
    }
    const minEventDate = sortedEvents[0];
    const tradingDateSet = /* @__PURE__ */ new Set();
    for (const code of Object.keys(priceHistoryByCode || {})) {
      const map = priceHistoryByCode[code] || {};
      for (const d of Object.keys(map)) {
        if (d >= minEventDate && d <= yesterdayISO) tradingDateSet.add(d);
      }
    }
    const timelineSet = /* @__PURE__ */ new Set([...eventDateSet, ...tradingDateSet]);
    const timeline = Array.from(timelineSet).filter((d) => d >= minEventDate && d <= yesterdayISO).sort();
    const stockMeta = new Map(
      (data.stocks || []).map((st) => [
        String(st.code || "").trim().toUpperCase(),
        {
          isEtf: st.category === "ETF" || String(st.code || "").startsWith("00"),
          fallbackPrice: Number(st.currentPrice) || 0
        }
      ])
    );
    const txByDate = /* @__PURE__ */ new Map();
    for (const tx of data.transactions || []) {
      if (!tx || !tx.date || tx.date >= todayISO) continue;
      if (!txByDate.has(tx.date)) txByDate.set(tx.date, []);
      txByDate.get(tx.date).push(tx);
    }
    const dtByDate = /* @__PURE__ */ new Map();
    for (const dt of data.dayTrades || []) {
      if (!dt || !dt.date || dt.linkedToLedger || dt.date >= todayISO) continue;
      if (!dtByDate.has(dt.date)) dtByDate.set(dt.date, []);
      dtByDate.get(dt.date).push(dt);
    }
    const cfByDate = /* @__PURE__ */ new Map();
    for (const cf of data.capitalFlows || []) {
      if (!cf || !cf.date || cf.date >= todayISO) continue;
      if (!cfByDate.has(cf.date)) cfByDate.set(cf.date, []);
      cfByDate.get(cf.date).push(cf);
    }
    const priorCloseByCode = /* @__PURE__ */ new Map();
    for (const [code, map] of Object.entries(priceHistoryByCode || {})) {
      let bestD = "";
      let bestP = 0;
      for (const [d, p] of Object.entries(map || {})) {
        if (d <= minEventDate && d > bestD && Number(p) > 0) {
          bestD = d;
          bestP = Number(p);
        }
      }
      if (bestP > 0) priorCloseByCode.set(code, bestP);
    }
    const machines = /* @__PURE__ */ new Map();
    const lastMktPrice = new Map(priorCloseByCode);
    const getM = (code) => {
      if (!machines.has(code)) machines.set(code, createPositionMachine("avg"));
      return machines.get(code);
    };
    let unlinkedDayTradePnl = 0;
    let cumCapitalIn = 0;
    const generated = [];
    for (const d of timeline) {
      const dayTxs = sortTransactionsChronological(txByDate.get(d) || []);
      for (const tx of dayTxs) {
        const code = String(tx.code || "").trim().toUpperCase();
        if (!code) continue;
        getM(code).applyTx(tx);
      }
      for (const dt of dtByDate.get(d) || []) {
        unlinkedDayTradePnl += Number(dt.netPnl) || 0;
      }
      for (const cf of cfByDate.get(d) || []) {
        const amt = Number(cf.amount) || 0;
        cumCapitalIn += cf.type === "出金" ? -Math.abs(amt) : Math.abs(amt);
      }
      let totalBuyCost = 0;
      let totalSellAndDiv = 0;
      let totalStockValue = 0;
      for (const [code, m] of machines.entries()) {
        const st = m.state;
        totalBuyCost += st.totalBuyCost;
        totalSellAndDiv += st.totalSellProceeds;
        const mktP = Number((priceHistoryByCode[code] || {})[d]);
        if (Number.isFinite(mktP) && mktP > 0) lastMktPrice.set(code, mktP);
        const hasPos = st.spotShares > 1e-6 || st.marginShares > 1e-6 || st.shortShares > 1e-6;
        if (!hasPos) continue;
        const meta = stockMeta.get(code) || { isEtf: code.startsWith("00"), fallbackPrice: 0 };
        const longShares = st.spotShares + st.marginShares;
        const px = (lastMktPrice.get(code) || 0) > 0 ? lastMktPrice.get(code) : st.lastPrice > 0 ? st.lastPrice : longShares > 0 && st.spotCostBasis + st.marginFullCost > 0 ? (st.spotCostBasis + st.marginFullCost) / longShares : meta.fallbackPrice;
        if (px > 0) {
          totalStockValue += m.estimateEquityAtPrice(px, meta.isEtf, d).marketValue;
        }
      }
      if (!realDateSet.has(d)) {
        const loanState = calcLoanStateAtDate(data, d);
        const cashBalance = loanState.disbursedCash - loanState.totalBankPayments - totalBuyCost + totalSellAndDiv + unlinkedDayTradePnl;
        const totalNav = Math.round((cashBalance + cumCapitalIn + totalStockValue) * 100) / 100;
        const netProfit = Math.round((totalNav - loanState.totalLoanBalance - cumCapitalIn) * 100) / 100;
        generated.push({
          date: d,
          totalNav,
          loanBalance: Math.round(loanState.totalLoanBalance * 100) / 100,
          netProfit,
          weeklyDelta: 0,
          capitalInAtDate: cumCapitalIn,
          source: "hist_fill"
        });
      }
    }
    const merged = [...generated, ...existingReal].sort((a, b) => a.date < b.date ? -1 : 1);
    for (let i = 0; i < merged.length; i++) {
      if (merged[i].source === "hist_fill") {
        merged[i].weeklyDelta = i > 0 ? Math.round(((Number(merged[i].totalNav) || 0) - (Number(merged[i - 1].totalNav) || 0)) * 100) / 100 : 0;
      }
    }
    return {
      mergedSnapshots: merged,
      addedCount: generated.length,
      filledFrom: generated.length ? generated[0].date : "",
      filledTo: generated.length ? generated[generated.length - 1].date : ""
    };
  }
  function createNavBackfillController(ctx2) {
    let isBackfillingHist = false;
    let pendingBackfillReason = "";
    let backfillDebounceTimer = null;
    function getFinmindTokenFromVault() {
      try {
        const Vault = ctx2.getVault();
        if (!Vault || !Vault.isUnlocked()) return "";
        const sessObj = Vault.getSessionSecret ? Vault.getSessionSecret("ai_keys") : null;
        if (sessObj && sessObj.finmindToken) return String(sessObj.finmindToken).trim();
        const raw = Vault.getItem(AI_CFG_KEY);
        const obj = raw ? JSON.parse(raw) : null;
        return obj && obj.finmindToken ? String(obj.finmindToken).trim() : "";
      } catch (_) {
        return "";
      }
    }
    async function fetchFinmindDailyClose(code, startDate, endDate, token = "") {
      const demo = globalThis.TWStockDemo;
      if (demo && typeof demo.isActive === "function" && demo.isActive()) {
        return demo.getHistCloseSeries(code, startDate, endDate);
      }
      const params = new URLSearchParams({
        dataset: "TaiwanStockPrice",
        data_id: code,
        start_date: startDate,
        end_date: endDate
      });
      if (token) params.set("token", token);
      const url = `https://api.finmindtrade.com/api/v4/data?${params.toString()}`;
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 12e3);
      try {
        const resp = await fetch(url, { signal: ctrl.signal });
        if (resp.status === 402 || resp.status === 429) {
          const err = new Error(`FinMind HTTP ${resp.status}`);
          err.rateLimited = true;
          throw err;
        }
        if (!resp.ok) throw new Error(`FinMind HTTP ${resp.status}`);
        const json = await resp.json();
        if (json && Number(json.status) === 402) {
          const err = new Error("FinMind rate limited");
          err.rateLimited = true;
          throw err;
        }
        const rows = Array.isArray(json && json.data) ? json.data : [];
        const out = {};
        for (const r of rows) {
          const d = String(r.date || "").slice(0, 10);
          const c = Number(r.close);
          if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(c) && c > 0) {
            out[d] = c;
          }
        }
        return out;
      } finally {
        clearTimeout(timer);
      }
    }
    function scheduleAutoHistBackfill(reason = "ledger_change") {
      if (backfillDebounceTimer) clearTimeout(backfillDebounceTimer);
      backfillDebounceTimer = setTimeout(() => {
        backfillDebounceTimer = null;
        maybeAutoBackfillHistoricalNav(reason);
      }, 450);
    }
    async function maybeAutoBackfillHistoricalNav(reason = "boot") {
      const demo = globalThis.TWStockDemo;
      if (demo && typeof demo.isActive === "function" && demo.isActive()) return;
      const Vault = ctx2.getVault();
      if (!Vault || !Vault.isUnlocked()) return;
      const appData2 = ctx2.getAppData();
      if (!appData2) return;
      const today = todayLocalISO();
      const plan = computeHistBackfillPlan(appData2, today);
      if (!plan.needed) return;
      if (isBackfillingHist) {
        pendingBackfillReason = reason;
        return;
      }
      isBackfillingHist = true;
      try {
        const token = getFinmindTokenFromVault();
        const priceCache = ctx2.readVaultJsonSafe(HIST_PRICE_CACHE_KEY, {});
        const windows = { ...plan.stockWindows };
        const codes = Object.keys(windows);
        if (codes.length === 0) {
          windows.TAIEX = { startDate: plan.minEventDate, endDate: plan.maxFillDate };
        }
        const fetchJobs = [];
        for (const [code, win] of Object.entries(windows)) {
          const cached = priceCache[code];
          const covered = cached && cached.minDate && cached.maxDate && cached.minDate <= win.startDate && cached.maxDate >= win.endDate;
          if (!covered) {
            const reqStart = cached && cached.minDate && cached.minDate < win.startDate ? cached.minDate : win.startDate;
            const reqEnd = cached && cached.maxDate && cached.maxDate > win.endDate ? cached.maxDate : win.endDate;
            fetchJobs.push({ code, startDate: reqStart, endDate: reqEnd });
          }
        }
        let fetchedSuccessCount = 0;
        let rateLimited = false;
        let networkFailedAll = fetchJobs.length > 0;
        const CONCURRENCY = 3;
        let cursor = 0;
        const worker = async () => {
          while (cursor < fetchJobs.length && !rateLimited && Vault.isUnlocked()) {
            const job = fetchJobs[cursor++];
            try {
              const map = await fetchFinmindDailyClose(job.code, job.startDate, job.endDate, token);
              networkFailedAll = false;
              const prevPrices = priceCache[job.code] && priceCache[job.code].prices || {};
              const mergedPrices = { ...prevPrices, ...map };
              priceCache[job.code] = {
                minDate: job.startDate,
                maxDate: job.endDate,
                prices: mergedPrices,
                updatedAt: today
              };
              if (Object.keys(map).length > 0) fetchedSuccessCount++;
            } catch (err) {
              if (err && err.rateLimited) {
                rateLimited = true;
                networkFailedAll = false;
              }
            }
          }
        };
        if (fetchJobs.length > 0) {
          await Promise.all(Array.from({ length: Math.min(CONCURRENCY, fetchJobs.length) }, () => worker()));
          if (!Vault.isUnlocked()) return;
          if (fetchedSuccessCount > 0) {
            ctx2.writeVaultJsonSafe(HIST_PRICE_CACHE_KEY, priceCache);
          }
        } else {
          networkFailedAll = false;
        }
        const priceHistoryByCode = {};
        let totalPriceDays = 0;
        for (const code of Object.keys(windows)) {
          const p = priceCache[code] && priceCache[code].prices || {};
          const cnt = Object.keys(p).length;
          if (cnt > 0) {
            priceHistoryByCode[code] = p;
            totalPriceDays += cnt;
          }
        }
        if (networkFailedAll && totalPriceDays === 0) return;
        if (!Vault.isUnlocked()) return;
        const latestAppData = ctx2.getAppData();
        const res = reconstructDailyNavSnapshots(latestAppData, priceHistoryByCode, today);
        latestAppData.navSnapshots = res.mergedSnapshots;
        latestAppData.histFillMeta = {
          fingerprint: plan.fingerprint,
          minEventDate: plan.minEventDate,
          lastGapCheckDate: rateLimited ? latestAppData.histFillMeta && latestAppData.histFillMeta.lastGapCheckDate || "" : today,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        ctx2.saveState(
          "自動回補歷史每日淨值",
          `自動補齊 ${res.filledFrom || plan.minEventDate}～${res.filledTo || plan.maxFillDate} 共 ${res.addedCount} 個交易日歷史淨值`,
          { skipBackfillTrigger: true }
        );
        ctx2.recomputeAndRenderAll();
        if (res.addedCount > 0) {
          ctx2.showToast(
            `📈 已自動回補 ${res.filledFrom}～${res.filledTo} 共 ${res.addedCount} 個交易日歷史淨值走勢${rateLimited ? "（部分標的待下次開啟續補）" : ""}`,
            rateLimited ? "warn" : "success"
          );
        }
      } finally {
        isBackfillingHist = false;
        if (pendingBackfillReason) {
          const nextReason = pendingBackfillReason;
          pendingBackfillReason = "";
          scheduleAutoHistBackfill(nextReason);
        }
      }
    }
    return {
      scheduleAutoHistBackfill,
      maybeAutoBackfillHistoricalNav,
      fetchFinmindDailyClose,
      getFinmindTokenFromVault
    };
  }

  // src/shared/tw_stocks_dict.js
  var DEFAULT_SEED_DICT = `
2330|台積電|T
2317|鴻海|T
2454|聯發科|T
0050|元大台灣50|E
`;
  var FLAG_META = {
    T: { market: "TWSE", category: "個股" },
    E: { market: "TWSE", category: "ETF" },
    O: { market: "TPEx", category: "個股" },
    OE: { market: "TPEx", category: "ETF" }
  };
  var codeMap = /* @__PURE__ */ new Map();
  var nameMap = /* @__PURE__ */ new Map();
  var allEntries = [];
  function inferEtfLabel(code, fallbackCat = "ETF") {
    const c = String(code || "").trim().toUpperCase();
    if (/^00\d{3,4}[LR]$/.test(c)) return "槓反ETF";
    if (/^00\d{3,4}D$/.test(c)) return "主動債券ETF";
    if (/^00\d{3,4}B$/.test(c)) return "債券ETF";
    return fallbackCat || (c.startsWith("00") ? "ETF" : "個股");
  }
  function addEntry(entry, overwrite = false) {
    const code = String(entry && entry.code || "").trim().toUpperCase();
    const name = String(entry && entry.name || "").trim().replace(/\|/g, "");
    if (!code || !name) return;
    const market = entry.market === "TPEx" ? "TPEx" : "TWSE";
    const rawCat = entry.category || "";
    const category = rawCat && rawCat !== "ETF" ? rawCat : inferEtfLabel(code, rawCat || (code.startsWith("00") ? "ETF" : "個股"));
    const norm = { code, name, market, category };
    if (codeMap.has(code)) {
      if (!overwrite) return;
      const idx = allEntries.findIndex((e) => e.code === code);
      if (idx !== -1) allEntries[idx] = norm;
    } else {
      allEntries.push(norm);
    }
    codeMap.set(code, norm);
    nameMap.set(name.toUpperCase(), norm);
    nameMap.set(name.replace(/\s+/g, "").toUpperCase(), norm);
  }
  function importCompactDict(compactStr, overwrite = true) {
    if (typeof compactStr !== "string" || !compactStr.trim()) return 0;
    let added = 0;
    for (const line of compactStr.split("\n")) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const [code, name, flag] = trimmed.split("|");
      if (!code || !name) continue;
      const meta = FLAG_META[flag] || FLAG_META.T;
      addEntry({ code, name, market: meta.market, category: meta.category }, overwrite);
      added++;
    }
    return added;
  }
  function exportCompactDict() {
    return [...allEntries].sort((a, b) => a.code.localeCompare(b.code)).map((e) => {
      const isEtf = String(e.category || "").toUpperCase().includes("ETF") || e.code.startsWith("00");
      const flag = e.market === "TPEx" ? isEtf ? "OE" : "O" : isEtf ? "E" : "T";
      return `${e.code}|${e.name}|${flag}`;
    }).join("\n");
  }
  importCompactDict(DEFAULT_SEED_DICT, false);
  function registerDynamicStocks(entries, overwrite = true) {
    if (!Array.isArray(entries)) return 0;
    let countAdded = 0;
    for (const item of entries) {
      if (!item || !item.code || !item.name) continue;
      addEntry(item, overwrite);
      countAdded++;
    }
    return countAdded;
  }
  function isEligibleSymbolCode(code) {
    const c = String(code || "").trim().toUpperCase();
    return /^\d{4}$/.test(c) || /^00\d{3,4}[A-Z]?$/.test(c);
  }
  function parseFinMindStockInfo(rows) {
    const seen = /* @__PURE__ */ new Map();
    if (!Array.isArray(rows)) return [];
    for (const r of rows) {
      const code = String(r && (r.stock_id ?? r.code) || "").trim().toUpperCase();
      const name = String(r && (r.stock_name ?? r.name) || "").trim().replace(/\|/g, "");
      if (!code || !name || !isEligibleSymbolCode(code)) continue;
      const market = String(r && r.type || "").toLowerCase() === "tpex" ? "TPEx" : "TWSE";
      const industry = String(r && r.industry_category || "");
      const isEtf = code.startsWith("00") || /ETF/i.test(industry);
      if (!seen.has(code)) {
        seen.set(code, { code, name, market, category: isEtf ? "ETF" : "個股" });
      }
    }
    return Array.from(seen.values());
  }
  async function fetchJsonWithTimeout(url, timeoutMs = 1e4) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      return JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }
  async function fetchMarketSymbolDict(opts = {}) {
    const demo = globalThis.TWStockDemo;
    if (demo && typeof demo.isActive === "function" && demo.isActive()) {
      const demoEntries = typeof demo.getSymbolDict === "function" ? demo.getSymbolDict() : [];
      if (demoEntries.length > 0) registerDynamicStocks(demoEntries, true);
      return {
        count: demoEntries.length,
        compact: demoEntries.length > 0 ? exportCompactDict() : "",
        source: "demo"
      };
    }
    const token = String(opts && opts.token || "").trim();
    const entriesMap = /* @__PURE__ */ new Map();
    try {
      const params = new URLSearchParams({ dataset: "TaiwanStockInfo" });
      if (token) params.set("token", token);
      const json = await fetchJsonWithTimeout(`https://api.finmindtrade.com/api/v4/data?${params.toString()}`, 1e4);
      if (json && Array.isArray(json.data) && json.data.length > 0) {
        for (const e of parseFinMindStockInfo(json.data)) {
          entriesMap.set(e.code, e);
        }
      }
    } catch (_) {
    }
    if (entriesMap.size === 0) {
      const [twseRes, tpexRes] = await Promise.allSettled([
        fetchJsonWithTimeout("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL", 9e3),
        fetchJsonWithTimeout("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes", 9e3)
      ]);
      if (twseRes.status === "fulfilled" && Array.isArray(twseRes.value)) {
        for (const row of twseRes.value) {
          const code = String(row.Code || "").trim().toUpperCase();
          const name = String(row.Name || "").trim().replace(/\|/g, "");
          if (!code || !name || !isEligibleSymbolCode(code)) continue;
          entriesMap.set(code, { code, name, market: "TWSE", category: code.startsWith("00") ? "ETF" : "個股" });
        }
      }
      if (tpexRes.status === "fulfilled" && Array.isArray(tpexRes.value)) {
        for (const row of tpexRes.value) {
          const code = String(row.SecuritiesCompanyCode || "").trim().toUpperCase();
          const name = String(row.CompanyName || "").trim().replace(/\|/g, "");
          if (!code || !name || !isEligibleSymbolCode(code)) continue;
          entriesMap.set(code, { code, name, market: "TPEx", category: code.startsWith("00") ? "ETF" : "個股" });
        }
      }
    }
    const entries = Array.from(entriesMap.values());
    if (entries.length > 0) {
      registerDynamicStocks(entries, true);
    }
    return {
      count: entries.length,
      compact: entries.length > 0 ? exportCompactDict() : ""
    };
  }
  function lookupStockByCode(rawCode) {
    const raw = String(rawCode || "").trim().toUpperCase();
    if (!raw) return null;
    const token = raw.split(/[\s|()（）]+/)[0];
    return codeMap.get(token) || codeMap.get(raw) || null;
  }
  function lookupStockByName(rawName) {
    const raw = String(rawName || "").trim();
    if (!raw) return null;
    const exact = nameMap.get(raw.toUpperCase()) || nameMap.get(raw.replace(/\s+/g, "").toUpperCase());
    if (exact) return exact;
    const mParen = raw.match(/[(（]([0-9A-Za-z]{4,6})[)）]/);
    if (mParen) {
      const byCode = codeMap.get(mParen[1].toUpperCase());
      if (byCode) return byCode;
    }
    const firstTok = raw.split(/[\s|]+/)[0].toUpperCase();
    if (/^[0-9A-Z]{4,6}$/.test(firstTok) && codeMap.has(firstTok)) {
      return codeMap.get(firstTok);
    }
    const stripped = raw.replace(/\s*[（(][^）)]*[）)]\s*$/, "").trim();
    if (stripped && stripped !== raw) {
      return nameMap.get(stripped.toUpperCase()) || nameMap.get(stripped.replace(/\s+/g, "").toUpperCase()) || null;
    }
    return null;
  }
  function searchStocksByCode(prefix, limit = 40) {
    const p = String(prefix || "").trim().toUpperCase();
    if (!p) return allEntries.slice(0, limit);
    const starts = [];
    const includes = [];
    for (const e of allEntries) {
      if (e.code.startsWith(p)) starts.push(e);
      else if (e.code.includes(p) || e.name.toUpperCase().includes(p)) includes.push(e);
      if (starts.length >= limit) break;
    }
    return starts.concat(includes).slice(0, limit);
  }
  function searchStocksByName(keyword, limit = 40) {
    const k = String(keyword || "").trim().toUpperCase();
    if (!k) return allEntries.slice(0, limit);
    const exact = [];
    const starts = [];
    const includes = [];
    for (const e of allEntries) {
      const nm = e.name.toUpperCase();
      if (nm === k) exact.push(e);
      else if (nm.startsWith(k)) starts.push(e);
      else if (nm.includes(k) || e.code.startsWith(k)) includes.push(e);
      if (exact.length + starts.length >= limit) break;
    }
    return exact.concat(starts, includes).slice(0, limit);
  }
  function getDictSize() {
    return allEntries.length;
  }

  // src/portfolio/batch_import.js
  function normalizeImportDate(raw) {
    if (raw === null || raw === void 0 || raw === "") return null;
    if (raw instanceof Date && !isNaN(raw.getTime())) {
      const y2 = raw.getFullYear();
      const m2 = String(raw.getMonth() + 1).padStart(2, "0");
      const d2 = String(raw.getDate()).padStart(2, "0");
      return `${y2}-${m2}-${d2}`;
    }
    if (typeof raw === "number" && Number.isFinite(raw) && raw >= 2e4 && raw <= 8e4) {
      const utc = new Date(Math.round((raw - 25569) * 864e5));
      if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
    }
    const s = String(raw).trim();
    if (/^\d{5}(\.\d+)?$/.test(s)) {
      const num = parseFloat(s);
      if (num >= 2e4 && num <= 8e4) {
        const utc = new Date(Math.round((num - 25569) * 864e5));
        if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
      }
    }
    let y;
    let m;
    let d;
    const m1 = s.match(/^(\d{3,4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:[\sT].*)?$/);
    const mZh = !m1 ? s.match(/^(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?(?:\s.*)?$/) : null;
    if (m1 || mZh) {
      const hit = m1 || mZh;
      y = parseInt(hit[1], 10);
      m = parseInt(hit[2], 10);
      d = parseInt(hit[3], 10);
      if (y < 1900) y += 1911;
    } else {
      const m2 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
      if (!m2) return null;
      y = parseInt(m2[1], 10);
      m = parseInt(m2[2], 10);
      d = parseInt(m2[3], 10);
    }
    if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    const dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
    return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  function parseImportNumber(raw) {
    if (raw === null || raw === void 0) return NaN;
    if (typeof raw === "number") return Number.isFinite(raw) ? raw : NaN;
    let s = String(raw).replace(/[\u2212\uFF0D]/g, "-").replace(/TWD|元|[,\s$NT＋+]/gi, "").trim();
    const paren = s.match(/^[（(]([^()]+)[)）]$/);
    if (paren) s = `-${paren[1]}`;
    if (!s || s === "-" || s === "--") return NaN;
    const n = Number(s);
    return Number.isFinite(n) ? n : NaN;
  }
  function parseImportBool(raw) {
    if (typeof raw === "boolean") return raw;
    if (typeof raw === "number") return raw === 1;
    return /^(true|1|y|yes|是|已含|已計入|連動|已連動|v|✓)$/i.test(String(raw ?? "").trim());
  }
  function parseDelimitedRows(text, delimiter) {
    const rows = [];
    let row = [];
    let cur = "";
    let inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '"') {
        if (inQ && text[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQ = !inQ;
        }
      } else if (ch === delimiter && !inQ) {
        row.push(cur.trim());
        cur = "";
      } else if (ch === "\n" && !inQ) {
        row.push(cur.trim());
        if (row.some((c) => c !== "")) rows.push(row);
        row = [];
        cur = "";
      } else {
        cur += ch;
      }
    }
    row.push(cur.trim());
    if (row.some((c) => c !== "")) rows.push(row);
    return rows;
  }
  function stripCommentLines(cleanText) {
    const lines = cleanText.split("\n");
    const kept = [];
    let inQ = false;
    for (const line of lines) {
      if (!inQ) {
        const t = line.trim();
        if (t.length === 0 || t.startsWith("#")) continue;
      }
      kept.push(line);
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '"') {
          if (inQ && line[i + 1] === '"') i++;
          else inQ = !inQ;
        }
      }
    }
    return kept.join("\n");
  }
  function detectTabularDelimiter(cleanText) {
    const sampleLines = cleanText.split("\n").slice(0, 8);
    let tabCount = 0;
    let commaCount = 0;
    let linesWithTab = 0;
    for (const line of sampleLines) {
      let inQ = false;
      let rowHasTab = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (ch === '"') {
          if (inQ && line[i + 1] === '"') i++;
          else inQ = !inQ;
        } else if (!inQ) {
          if (ch === "	") {
            tabCount++;
            rowHasTab = true;
          } else if (ch === ",") {
            commaCount++;
          }
        }
      }
      if (rowHasTab) linesWithTab++;
    }
    if (tabCount > 0 && (tabCount >= commaCount || linesWithTab === sampleLines.length)) {
      return "	";
    }
    return ",";
  }
  function parseClipboardTabular(rawText) {
    const normalized = String(rawText ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const trimmed = normalized.trim();
    if (!trimmed) return { format: "EMPTY", delimiter: null, rows: [] };
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed);
        const arr = Array.isArray(parsed) ? parsed : parsed.transactions || parsed.dayTrades || parsed.rows || [];
        if (Array.isArray(arr)) {
          return { format: "JSON", delimiter: null, rows: arr };
        }
      } catch (_) {
      }
    }
    const clean = stripCommentLines(normalized);
    if (!clean.trim()) return { format: "EMPTY", delimiter: null, rows: [] };
    const delimiter = detectTabularDelimiter(clean);
    const rows = parseDelimitedRows(clean, delimiter);
    return {
      format: delimiter === "	" ? "TSV" : "CSV",
      delimiter,
      rows
    };
  }
  function parseTabularText(rawText) {
    const res = parseClipboardTabular(rawText);
    if (res.format === "JSON") {
      const clean = stripCommentLines(
        String(rawText ?? "").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
      );
      if (!clean.trim()) return [];
      return parseDelimitedRows(clean, detectTabularDelimiter(clean));
    }
    return res.rows;
  }
  function normHeaderToken(h) {
    return String(h ?? "").replace(/（[^）]*）|\([^)]*\)/g, "").replace(/[\s*_／\/\-]+/g, "").toLowerCase();
  }
  function resolveAliasColMap(headerRow, aliasGroups) {
    const map = {};
    let matched = 0;
    headerRow.forEach((cell, idx) => {
      const tok = normHeaderToken(cell);
      if (!tok) return;
      for (const [key, aliases] of Object.entries(aliasGroups)) {
        if (aliases.some((a) => tok === normHeaderToken(a))) {
          if (map[key] === void 0) {
            map[key] = idx;
            matched++;
          }
          break;
        }
      }
    });
    return { map, matched };
  }
  var TX_COL_ALIASES = {
    date: ["交易日期", "日期", "成交日期", "date", "tradeDate"],
    code: ["股票代號", "代號", "股號", "證券代號", "code", "stockId", "symbol", "ticker"],
    name: ["股名", "股票名稱", "名稱", "證券名稱", "name"],
    category: ["類別", "分類", "category"],
    market: ["市場別", "市場", "market"],
    type: ["交易類型", "類型", "買賣別", "類別操作", "type", "action", "side"],
    price: ["成交價格", "成交價", "單價", "價格", "price"],
    shares: ["股數", "成交股數", "數量", "shares", "qty", "quantity"],
    discount: ["手續費折數", "折數", "discount"],
    minFee: ["最低手續費", "低消", "minFee"],
    isDayTrade: ["當沖減半稅", "當沖減半", "當沖", "isDayTrade"],
    feeBefore: ["折扣前手續費", "原手續費", "feeBefore"],
    fee: ["折扣後手續費", "手續費", "fee"],
    tax: ["證交稅", "交易稅", "稅額", "tax"],
    dividend: ["現金股利總額", "現金股利", "股利", "配息金額", "dividend"],
    incomeTax: ["所得稅補充保費", "所得稅與補充保費", "所得稅", "補充保費", "二代健保", "incomeTax"],
    wireFee: ["匯款手續費", "匯費", "wireFee"],
    netCashflow: ["淨現金流", "交割金額", "淨額", "netCashflow"],
    marginLoan: ["融資金額", "償還融資", "融資本金", "marginLoan"],
    shortMargin: ["融券保證金", "保證金", "shortMargin"],
    shortCollateral: ["融券擔保品", "擔保品", "shortCollateral"],
    borrowFee: ["借券費", "標借費", "borrowFee"],
    interest: ["融資利息", "融券利息", "利息", "interest"]
  };
  var DT_COL_ALIASES = {
    date: ["交易日期", "日期", "date"],
    code: ["股票代號", "代號", "股號", "code", "symbol", "ticker"],
    name: ["股名", "股票名稱", "名稱", "name"],
    codeOrName: ["股票代號或股名", "代號或股名", "標的", "codeOrName"],
    netPnl: ["當沖淨損益", "淨損益", "損益", "netPnl", "pnl", "p&l", "profit"],
    linkedToLedger: ["已含於個股明細", "已另記於個股明細", "連動個股明細", "連動", "不重複計入淨值", "linkedToLedger", "linked"],
    note: ["備註", "說明", "note"]
  };
  function normalizeTxType(raw) {
    const s = String(raw ?? "").trim().toLowerCase();
    if (!s) return null;
    if (["融資買進", "資買", "融資買", "margin_buy", "marginbuy"].includes(s)) return "融資買進";
    if (["融資賣出", "資賣", "融資賣", "margin_sell", "marginsell"].includes(s)) return "融資賣出";
    if (["現金償還", "現償", "融資現償", "repay", "margin_repay"].includes(s)) return "現金償還";
    if (["融券賣出", "券賣", "融券賣", "放空", "short_sell", "shortsell"].includes(s)) return "融券賣出";
    if (["融券買進", "券買", "融券回補", "回補", "short_cover", "shortcover"].includes(s)) return "融券買進";
    if (["買進", "買", "buy", "b"].includes(s) || s.includes("買") && !s.includes("賣")) return "買進";
    if (["賣出", "賣", "sell", "s", "當沖賣出", "現股當沖賣"].includes(s) || s.includes("賣") && !s.includes("買")) return "賣出";
    if (["配息", "現金股利", "股息", "除息", "dividend", "cash"].includes(s)) return "配息";
    if (["配股", "股票股利", "除權", "stock_dividend", "stock"].includes(s)) return "配股";
    return null;
  }
  function normalizeImportMarket(raw, fallback = "TWSE") {
    const s = String(raw ?? "").trim();
    if (!s) return fallback;
    if (/tpex|otc|上櫃/i.test(s)) return "TPEx";
    if (/twse|tse|上市/i.test(s)) return "TWSE";
    return fallback;
  }
  function buildTxSignature(tx) {
    return [
      String(tx.date || ""),
      String(tx.code || "").toUpperCase(),
      String(tx.type || ""),
      Math.round((Number(tx.price) || 0) * 100),
      Math.round((Number(tx.shares) || 0) * 100),
      Math.round(Number(tx.netCashflow) || 0),
      Math.round((Number(tx.dividend) || 0) * 100)
    ].join("|");
  }
  function buildDayTradeSignature(dt) {
    const idPart = String(dt.code || dt.name || "").trim().toUpperCase();
    return `${dt.date}|${idPart}|${Math.round(Number(dt.netPnl) || 0)}`;
  }
  function parseBatchTransactionsRows(input, existingStocks = [], existingTxs = []) {
    const stockMap = new Map((existingStocks || []).map((s) => [String(s.code || "").toUpperCase(), s]));
    const existingSigCounts = /* @__PURE__ */ new Map();
    for (const tx of existingTxs || []) {
      const sig = buildTxSignature(tx);
      existingSigCounts.set(sig, (existingSigCounts.get(sig) || 0) + 1);
    }
    const validRows = [];
    const errors = [];
    let duplicateCount = 0;
    if (!Array.isArray(input) || input.length === 0) {
      return { validRows, duplicateCount, errors };
    }
    const isObjectList = !Array.isArray(input[0]) && typeof input[0] === "object" && input[0] !== null;
    let records = [];
    if (isObjectList) {
      records = input.map((obj, idx) => {
        const keys = Object.keys(obj);
        const { map } = resolveAliasColMap(keys, TX_COL_ALIASES);
        const get = (field) => {
          if (Object.prototype.hasOwnProperty.call(obj, field)) return obj[field];
          const colIdx = map[field];
          return colIdx !== void 0 ? obj[keys[colIdx]] : void 0;
        };
        return { rowNum: idx + 1, raw: obj, get };
      });
    } else {
      const { map, matched } = resolveAliasColMap(input[0], TX_COL_ALIASES);
      const hasHeader = matched >= 2;
      const startIdx = hasHeader ? 1 : 0;
      const colOrder = hasHeader ? null : normalizeTxType(input[0][3]) ? ["date", "code", "name", "type", "price", "shares", "discount", "isDayTrade", "fee", "tax", "dividend", "incomeTax", "wireFee", "netCashflow"] : ["date", "code", "name", "category", "market", "type", "price", "shares", "discount", "minFee", "isDayTrade", "fee", "tax", "dividend", "incomeTax", "wireFee", "netCashflow"];
      for (let i = startIdx; i < input.length; i++) {
        const arr = input[i] || [];
        if (!arr.some((c) => String(c ?? "").trim() !== "")) continue;
        const get = (field) => {
          const idx = hasHeader ? map[field] : colOrder.indexOf(field);
          return idx !== void 0 && idx >= 0 ? arr[idx] : void 0;
        };
        records.push({ rowNum: i + 1, raw: arr, get });
      }
    }
    for (const rec of records) {
      const { rowNum, raw, get } = rec;
      const date = normalizeImportDate(get("date"));
      const code = String(get("code") ?? "").trim().toUpperCase();
      const rawType = String(get("type") ?? "").trim();
      const type = normalizeTxType(rawType);
      if (!date) {
        errors.push({ rowNum, message: `無法辨識交易日期「${get("date") ?? ""}」`, raw });
        continue;
      }
      if (!code || !/^[0-9A-Z]+$/i.test(code)) {
        errors.push({ rowNum, message: `股票代號無效「${get("code") ?? ""}」`, raw });
        continue;
      }
      if (!type) {
        errors.push({ rowNum, message: `無法辨識交易類型「${rawType}」（限：買進/賣出/融資買進/融資賣出/現金償還/融券賣出/融券買進/配息/配股）`, raw });
        continue;
      }
      const existSt = stockMap.get(code);
      const name = String(get("name") ?? "").trim() || (existSt ? existSt.name : code);
      const category = String(get("category") ?? "").trim() || (existSt ? existSt.category : inferDefaultCategoryByCode(code));
      const market = normalizeImportMarket(get("market"), existSt ? existSt.market : "TWSE");
      const priceVal = parseImportNumber(get("price"));
      const sharesVal = parseImportNumber(get("shares"));
      const discVal = parseImportNumber(get("discount"));
      const minFeeVal = parseImportNumber(get("minFee"));
      const isDayTrade = parseImportBool(get("isDayTrade")) || /當沖/.test(rawType);
      const feeBeforeVal = parseImportNumber(get("feeBefore"));
      const feeVal = parseImportNumber(get("fee"));
      const taxVal = parseImportNumber(get("tax"));
      const divVal = parseImportNumber(get("dividend"));
      const incTaxVal = parseImportNumber(get("incomeTax"));
      const wireVal = parseImportNumber(get("wireFee"));
      const netCfVal = parseImportNumber(get("netCashflow"));
      const marginLoanVal = parseImportNumber(get("marginLoan"));
      const shortMarginVal = parseImportNumber(get("shortMargin"));
      const shortCollateralVal = parseImportNumber(get("shortCollateral"));
      const borrowFeeVal = parseImportNumber(get("borrowFee"));
      const interestVal = parseImportNumber(get("interest"));
      const price = Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : 0;
      const shares = Number.isFinite(sharesVal) && sharesVal >= 0 ? sharesVal : 0;
      const discount = Number.isFinite(discVal) && discVal > 0 ? discVal : 0.18;
      const minFee = Number.isFinite(minFeeVal) && minFeeVal >= 0 ? minFeeVal : 20;
      const dividend = Number.isFinite(divVal) && divVal >= 0 ? divVal : 0;
      const incomeTax = Number.isFinite(incTaxVal) && incTaxVal >= 0 ? incTaxVal : 0;
      const wireFee = type === "配息" ? Number.isFinite(wireVal) && wireVal >= 0 ? wireVal : 10 : 0;
      const isPriceType = ["買進", "賣出", "融資買進", "融資賣出", "融券賣出", "融券買進"].includes(type);
      if (isPriceType && (price <= 0 || shares <= 0)) {
        errors.push({ rowNum, message: `${type} 紀錄必須填寫大於 0 的成交價格與股數`, raw });
        continue;
      }
      if (type === "配股" && shares <= 0) {
        errors.push({ rowNum, message: "配股紀錄必須填寫大於 0 的配發股數", raw });
        continue;
      }
      if (type === "配息" && dividend <= 0 && !Number.isFinite(netCfVal)) {
        errors.push({ rowNum, message: "配息紀錄必須填寫現金股利總額或淨現金流", raw });
        continue;
      }
      const autoCalc = calcTradeFees({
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
        isDayTrade: type === "賣出" && isDayTrade,
        dividend,
        incomeTax,
        wireFee,
        marginLoan: Number.isFinite(marginLoanVal) ? marginLoanVal : null,
        shortMargin: Number.isFinite(shortMarginVal) ? shortMarginVal : null,
        shortCollateral: Number.isFinite(shortCollateralVal) ? shortCollateralVal : null,
        borrowFee: Number.isFinite(borrowFeeVal) ? borrowFeeVal : null,
        interest: Number.isFinite(interestVal) ? interestVal : 0,
        fee: Number.isFinite(feeVal) ? feeVal : null
      });
      const finalFeeBefore = Number.isFinite(feeBeforeVal) ? feeBeforeVal : autoCalc.feeBefore;
      const finalFee = Number.isFinite(feeVal) ? feeVal : autoCalc.fee;
      const finalTax = Number.isFinite(taxVal) ? taxVal : autoCalc.tax;
      let finalNetCf = autoCalc.netCashflow;
      if (Number.isFinite(netCfVal)) {
        finalNetCf = netCfVal;
      } else if (type === "買進" && Number.isFinite(feeVal)) {
        finalNetCf = -(price * shares + finalFee);
      } else if (type === "賣出" && (Number.isFinite(feeVal) || Number.isFinite(taxVal))) {
        finalNetCf = price * shares - finalFee - finalTax;
      } else if (type === "融資買進" && Number.isFinite(feeVal)) {
        finalNetCf = -(price * shares - autoCalc.marginLoan + finalFee);
      } else if (type === "融資賣出" && (Number.isFinite(feeVal) || Number.isFinite(taxVal))) {
        finalNetCf = price * shares - finalFee - finalTax - autoCalc.marginLoan - autoCalc.interest;
      } else if (type === "融券買進" && Number.isFinite(feeVal)) {
        finalNetCf = autoCalc.shortMargin + autoCalc.shortCollateral - (price * shares + finalFee) + autoCalc.interest;
      } else if (type === "配息" && Number.isFinite(netCfVal) === false) {
        finalNetCf = dividend - incomeTax - wireFee;
      }
      const txObj = {
        code,
        name,
        category,
        market,
        date,
        type,
        price: isPriceType ? price : 0,
        shares: type === "配息" ? 0 : shares,
        discount: Math.round(discount * 1e4) / 1e4,
        minFee: Math.round(minFee * 100) / 100,
        feeBefore: Math.round(finalFeeBefore * 100) / 100,
        fee: Math.round(finalFee * 100) / 100,
        tax: Math.round(finalTax * 100) / 100,
        dividend: type === "配息" ? Math.round(dividend * 100) / 100 : 0,
        incomeTax: type === "配息" ? Math.round(incomeTax * 100) / 100 : 0,
        wireFee: type === "配息" ? Math.round(wireFee * 100) / 100 : 0,
        netCashflow: Math.round(finalNetCf * 100) / 100
      };
      if (["融資買進", "融資賣出", "現金償還"].includes(type)) {
        txObj.marginLoan = Math.round((autoCalc.marginLoan || 0) * 100) / 100;
        if (autoCalc.interest) txObj.interest = Math.round(autoCalc.interest * 100) / 100;
      }
      if (["融券賣出", "融券買進"].includes(type)) {
        txObj.shortMargin = Math.round((autoCalc.shortMargin || 0) * 100) / 100;
        txObj.shortCollateral = Math.round((autoCalc.shortCollateral || 0) * 100) / 100;
        if (autoCalc.borrowFee) txObj.borrowFee = Math.round(autoCalc.borrowFee * 100) / 100;
        if (autoCalc.interest) txObj.interest = Math.round(autoCalc.interest * 100) / 100;
      }
      const sig = buildTxSignature(txObj);
      const remaining = existingSigCounts.get(sig) || 0;
      const isDuplicate = remaining > 0;
      if (isDuplicate) {
        duplicateCount++;
        existingSigCounts.set(sig, remaining - 1);
      }
      validRows.push({ rowNum, isDuplicate, tx: txObj });
    }
    return { validRows, duplicateCount, errors };
  }
  function parseBatchDayTradeRows(input, existingStocks = [], existingDayTrades = []) {
    const stockList = existingStocks || [];
    const existingSigCounts = /* @__PURE__ */ new Map();
    for (const dt of existingDayTrades || []) {
      const sig = buildDayTradeSignature(dt);
      existingSigCounts.set(sig, (existingSigCounts.get(sig) || 0) + 1);
    }
    const validRows = [];
    const errors = [];
    let duplicateCount = 0;
    if (!Array.isArray(input) || input.length === 0) {
      return { validRows, duplicateCount, errors };
    }
    const isObjectList = !Array.isArray(input[0]) && typeof input[0] === "object" && input[0] !== null;
    let records = [];
    if (isObjectList) {
      records = input.map((obj, idx) => {
        const keys = Object.keys(obj);
        const { map } = resolveAliasColMap(keys, DT_COL_ALIASES);
        const get = (field) => {
          if (Object.prototype.hasOwnProperty.call(obj, field)) return obj[field];
          const colIdx = map[field];
          return colIdx !== void 0 ? obj[keys[colIdx]] : void 0;
        };
        return { rowNum: idx + 1, raw: obj, get };
      });
    } else {
      const { map, matched } = resolveAliasColMap(input[0], DT_COL_ALIASES);
      const hasHeader = matched >= 2;
      const startIdx = hasHeader ? 1 : 0;
      let colOrder = null;
      if (!hasHeader) {
        const col2IsNum = Number.isFinite(parseImportNumber(input[0][2]));
        colOrder = col2IsNum ? ["date", "codeOrName", "netPnl", "linkedToLedger", "note"] : ["date", "code", "name", "netPnl", "linkedToLedger", "note"];
      }
      for (let i = startIdx; i < input.length; i++) {
        const arr = input[i] || [];
        if (!arr.some((c) => String(c ?? "").trim() !== "")) continue;
        const get = (field) => {
          const idx = hasHeader ? map[field] : colOrder.indexOf(field);
          return idx !== void 0 && idx >= 0 ? arr[idx] : void 0;
        };
        records.push({ rowNum: i + 1, raw: arr, get });
      }
    }
    for (const rec of records) {
      const { rowNum, raw, get } = rec;
      const date = normalizeImportDate(get("date"));
      const rawCode = String(get("code") ?? "").trim().toUpperCase();
      const rawName = String(get("name") ?? "").trim();
      const rawQuery = String(get("codeOrName") ?? "").trim();
      const q = rawCode || rawName || rawQuery;
      const netPnl = parseImportNumber(get("netPnl"));
      if (!date) {
        errors.push({ rowNum, message: `無法辨識交易日期「${get("date") ?? ""}」`, raw });
        continue;
      }
      if (!q) {
        errors.push({ rowNum, message: "缺少股票代號或股名", raw });
        continue;
      }
      if (!Number.isFinite(netPnl)) {
        errors.push({ rowNum, message: `當沖淨損益無效「${get("netPnl") ?? ""}」`, raw });
        continue;
      }
      const matchedSt = stockList.find(
        (s) => rawCode && s.code === rawCode || rawName && s.name === rawName || s.code === q.toUpperCase() || s.name === q
      );
      const code = rawCode || (matchedSt ? matchedSt.code : /^[0-9A-Z]+$/i.test(q) ? q.toUpperCase() : "");
      const name = rawName || (matchedSt ? matchedSt.name : q);
      const linked = parseImportBool(get("linkedToLedger"));
      const noteRaw = String(get("note") ?? "").trim();
      const dtObj = {
        date,
        code,
        name,
        netPnl,
        linkedToLedger: linked,
        note: noteRaw || (linked ? "已含於個股買賣明細" : "獨立當沖損益")
      };
      const sig = buildDayTradeSignature(dtObj);
      const remaining = existingSigCounts.get(sig) || 0;
      const isDuplicate = remaining > 0;
      if (isDuplicate) {
        duplicateCount++;
        existingSigCounts.set(sig, remaining - 1);
      }
      validRows.push({ rowNum, isDuplicate, dayTrade: dtObj });
    }
    return { validRows, duplicateCount, errors };
  }
  var TX_TEMPLATE_HEADERS = [
    "交易日期",
    "股票代號",
    "股名",
    "類別",
    "市場別",
    "交易類型",
    "成交價格",
    "股數",
    "手續費折數",
    "最低手續費",
    "當沖減半稅",
    "折扣後手續費",
    "證交稅",
    "現金股利總額",
    "所得稅補充保費",
    "匯款手續費",
    "淨現金流",
    "融資金額",
    "融券保證金",
    "融券擔保品",
    "借券費",
    "融資利息"
  ];
  var TX_TEMPLATE_SAMPLE_ROWS = [
    ["2026-06-15", "2330", "台積電", "個股", "TWSE", "買進", 1050, 1e3, 0.18, 20, "否", "", "", "", "", "", "", "", "", "", "", ""],
    ["2026-06-20", "2330", "台積電", "個股", "TWSE", "賣出", 1120, 500, 0.18, 20, "否", "", "", "", "", "", "", "", "", "", "", ""],
    ["2026-07-02", "0050", "元大台灣50", "ETF", "TWSE", "買進", 192.5, 2e3, 0.18, 20, "否", "", "", "", "", "", "", "", "", "", "", ""],
    ["2026-07-10", "2317", "鴻海", "個股", "TWSE", "賣出", 215, 1e3, 0.18, 20, "是", "", "", "", "", "", "", "", "", "", "", ""],
    ["2026-08-18", "2330", "台積電", "個股", "TWSE", "配息", "", "", "", "", "", "", "", 4500, 0, 10, "", "", "", "", "", ""],
    ["2026-09-05", "2454", "聯發科", "個股", "TWSE", "配股", "", 50, "", "", "", "", "", "", "", "", 0, "", "", "", "", ""]
  ];
  var DT_TEMPLATE_HEADERS = ["交易日期", "股票代號", "股名", "當沖淨損益", "已含於個股明細", "備註"];
  var DT_TEMPLATE_SAMPLE_ROWS = [
    ["2026-07-03", "2330", "台積電", 4200, "否", "早盤突破加碼當沖"],
    ["2026-07-10", "2317", "鴻海", -1850, "是", "已含於個股明細減半稅"],
    ["2026-07-15", "0050", "元大台灣50", 2600, "否", "獨立當沖紀錄"]
  ];
  function csvCell(v) {
    let s = String(v ?? "");
    if (/^[\t\r\n ]*[=+\-@|]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s.trim())) {
      s = "'" + s;
    }
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }
  function buildCsvWithBom(headers, rows) {
    const lines = [];
    if (Array.isArray(headers) && headers.length > 0) {
      lines.push(headers.map(csvCell).join(","));
    }
    for (const r of Array.isArray(rows) ? rows : []) {
      if (Array.isArray(r)) lines.push(r.map(csvCell).join(","));
    }
    return "\uFEFF" + lines.join("\r\n");
  }
  function downloadTemplateCsv(filename, headers, sampleRows) {
    const csvContent = buildCsvWithBom(headers, sampleRows);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
  function downloadTemplateXlsx(filename, sheetName, headers, sampleRows, guideRows, showToast2) {
    const XLSX = globalThis.XLSX;
    if (typeof XLSX === "undefined") {
      if (typeof showToast2 === "function") showToast2("SheetJS 元件未載入，改以下載 CSV 範本", "warn");
      downloadTemplateCsv(filename.replace(/\.xlsx$/i, ".csv"), headers, sampleRows);
      return;
    }
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...sampleRows]), sheetName);
    if (guideRows && guideRows.length) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guideRows), "欄位說明");
    }
    XLSX.writeFile(wb, filename);
  }
  var MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
  var MAX_SHEET_ROWS = 20001;
  var MAX_SHEET_COLS = 64;
  var MAX_SHEET_COUNT = 20;
  async function readUploadedTabularFile(file, opts = {}) {
    if (!file) throw new Error("未選擇檔案");
    if (Number(file.size) > MAX_UPLOAD_BYTES) {
      throw new Error("檔案大小超過 15 MB 上限，請拆分後再匯入");
    }
    const XLSX = globalThis.XLSX;
    const mode = opts && (opts.mode === "dt" || opts.mode === "tx") ? opts.mode : "";
    const lower = (file.name || "").toLowerCase();
    if (/\.(xlsx|xls|ods|numbers)$/i.test(lower)) {
      if (typeof XLSX === "undefined") throw new Error("SheetJS 未載入，無法讀取試算表檔");
      const buf = await file.arrayBuffer();
      if (lower.endsWith(".numbers")) {
        const head = new Uint8Array(buf.slice(0, 2));
        if (head.length < 2 || head[0] !== 80 || head[1] !== 75) {
          throw new Error("無法讀取 .numbers 檔案（請確認在 Mac Numbers 儲存為「單一檔案」格式，或直接框選複製貼上）");
        }
      }
      let wb;
      try {
        wb = XLSX.read(buf, { type: "array", sheetRows: MAX_SHEET_ROWS });
      } catch (err) {
        if (lower.endsWith(".numbers")) {
          throw new Error(`無法讀取 .numbers 檔案（請確認在 Mac Numbers 儲存為「單一檔案」格式，或直接框選複製貼上）：${err.message}`);
        }
        throw err;
      }
      if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
        throw new Error("試算表檔案沒有工作表");
      }
      if (wb.SheetNames.length > MAX_SHEET_COUNT) {
        throw new Error(`試算表工作表數量超過 ${MAX_SHEET_COUNT} 張上限`);
      }
      const nonEmptySheets = [];
      for (const sName of wb.SheetNames) {
        const sheet = wb.Sheets[sName];
        if (!sheet) continue;
        if (sheet["!ref"] && XLSX.utils && typeof XLSX.utils.decode_range === "function") {
          const range = XLSX.utils.decode_range(sheet["!ref"]);
          const colCount = range.e.c - range.s.c + 1;
          if (colCount > MAX_SHEET_COLS) {
            throw new Error(`工作表「${sName}」欄數 (${colCount}) 超過 ${MAX_SHEET_COLS} 欄上限`);
          }
        }
        const mat = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: "" });
        const hasContent = mat.some((r) => Array.isArray(r) && r.some((c) => String(c ?? "").trim() !== ""));
        if (hasContent) nonEmptySheets.push({ name: sName, data: mat });
      }
      let chosen = null;
      if (mode && nonEmptySheets.length > 0) {
        const preferredNames = mode === "dt" ? ["當沖紀錄", "當沖", "daytrades"] : ["交易明細", "交易紀錄", "transactions"];
        chosen = nonEmptySheets.find((s) => {
          const norm = String(s.name || "").trim().toLowerCase();
          return preferredNames.includes(norm);
        }) || null;
        if (!chosen) {
          const aliases = mode === "dt" ? DT_COL_ALIASES : TX_COL_ALIASES;
          chosen = nonEmptySheets.find((s) => {
            const sampleRows = s.data.slice(0, 10);
            return sampleRows.some((row) => {
              if (!Array.isArray(row)) return false;
              const { map } = resolveAliasColMap(row, aliases);
              if (mode === "dt") return map.date !== void 0 && map.netPnl !== void 0;
              return map.date !== void 0 && map.code !== void 0 && map.type !== void 0;
            });
          }) || null;
        }
      }
      if (!chosen && nonEmptySheets.length > 0) {
        chosen = nonEmptySheets[0];
      }
      return {
        kind: "matrix",
        format: lower.slice(lower.lastIndexOf(".") + 1).toUpperCase(),
        sheetName: chosen ? chosen.name : "",
        data: chosen ? chosen.data : []
      };
    }
    const rawBytes = new Uint8Array(await file.arrayBuffer());
    let text = new TextDecoder("utf-8").decode(rawBytes);
    if (text.includes("�")) {
      try {
        const big5Text = new TextDecoder("big5").decode(rawBytes);
        if (!big5Text.includes("�")) text = big5Text;
      } catch (_) {
      }
    }
    if (lower.endsWith(".json") || text.trim().startsWith("{") || text.trim().startsWith("[")) {
      const parsed = JSON.parse(text);
      const arr = Array.isArray(parsed) ? parsed : mode === "dt" ? parsed.data?.dayTrades || parsed.dayTrades || parsed.data?.transactions || parsed.transactions || parsed.rows || [] : parsed.data?.transactions || parsed.transactions || parsed.data?.dayTrades || parsed.dayTrades || parsed.rows || [];
      if (!Array.isArray(arr)) throw new Error("JSON 必須為陣列或含 transactions / dayTrades 陣列");
      return { kind: "json", format: "JSON", data: arr };
    }
    const tabRes = parseClipboardTabular(text);
    return { kind: "text", format: tabRes.format, text, data: tabRes.rows };
  }
  function createBatchImportController(cfg, showToast2) {
    let pendingResult = null;
    let uploadedInput = null;
    let detectedSourceLabel = "";
    let isCommitting = false;
    const btnSingle = document.getElementById(cfg.btnSingleId);
    const btnBatch = document.getElementById(cfg.btnBatchId);
    const formEl = document.getElementById(cfg.formId);
    const panelEl = document.getElementById(cfg.panelId);
    const fileInp = document.getElementById(cfg.fileInpId);
    const pasteBtn = cfg.pasteBtnId ? document.getElementById(cfg.pasteBtnId) : null;
    const textEl = document.getElementById(cfg.textId);
    const skipChk = document.getElementById(cfg.skipChkId);
    const parseBtn = document.getElementById(cfg.parseBtnId);
    const commitBtn = document.getElementById(cfg.commitBtnId);
    const previewEl = document.getElementById(cfg.previewId);
    const activeCls = "px-2.5 py-1 rounded-md font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs transition";
    const idleCls = "px-2.5 py-1 rounded-md font-medium text-slate-500 dark:text-slate-400 transition";
    function switchMode(mode) {
      const isBatch = mode === "batch";
      formEl.classList.toggle("hidden", isBatch);
      panelEl.classList.toggle("hidden", !isBatch);
      btnSingle.className = isBatch ? idleCls : activeCls;
      btnBatch.className = isBatch ? activeCls : idleCls;
      if (isBatch && globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) {
        const warnId = `${cfg.panelId}_demoWarn`;
        if (!document.getElementById(warnId)) {
          const warn = document.createElement("div");
          warn.id = warnId;
          warn.className = "rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 mb-2";
          warn.textContent = "⚠ 線上示範環境（明文暫存於分頁記憶體），僅供測試範例檔，請勿匯入真實個人帳務";
          panelEl.insertBefore(warn, panelEl.firstChild);
        }
      }
    }
    function renderPreview() {
      if (!pendingResult) {
        previewEl.classList.add("hidden");
        commitBtn.disabled = true;
        return;
      }
      const skipDup = skipChk.checked;
      const targetRows = skipDup ? pendingResult.validRows.filter((r) => !r.isDuplicate) : pendingResult.validRows;
      commitBtn.disabled = targetRows.length === 0;
      const errs = pendingResult.errors || [];
      const fmtBadgeHtml = detectedSourceLabel ? `<span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 font-medium">${escapeHtml(detectedSourceLabel)}</span>` : "";
      const summaryHtml = `
      <div class="flex flex-wrap items-center gap-2 text-[11px]">
        ${fmtBadgeHtml}
        <span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold">可匯入 ${targetRows.length} 筆</span>
        <span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400">重複 ${pendingResult.duplicateCount} 筆（${skipDup ? "已略過" : "將一併寫入"}）</span>
        ${errs.length > 0 ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-400">格式錯誤 ${errs.length} 筆</span>` : ""}
      </div>
    `;
      const errHtml = errs.length > 0 ? `<div class="max-h-24 overflow-y-auto text-[11px] text-rose-400 space-y-0.5">${errs.slice(0, 8).map((er) => `<div>第 ${er.rowNum} 列：${escapeHtml(er.message)}</div>`).join("")}${errs.length > 8 ? `<div>…其餘 ${errs.length - 8} 筆錯誤</div>` : ""}</div>` : "";
      const rowsHtml = pendingResult.validRows.length > 0 ? `<div class="overflow-x-auto max-h-40"><table class="w-full text-[11px] text-left border-collapse">
          <thead class="border-b border-slate-200 dark:border-slate-700 text-slate-400">${cfg.previewHeadHtml}</thead>
          <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800">${pendingResult.validRows.slice(0, 10).map((r) => cfg.previewRowHtml(r, skipDup)).join("")}</tbody>
        </table>${pendingResult.validRows.length > 10 ? `<div class="text-[10px] text-slate-400 pt-1">僅顯示前 10 筆，共解析 ${pendingResult.validRows.length} 筆</div>` : ""}</div>` : "";
      previewEl.innerHTML = summaryHtml + errHtml + rowsHtml;
      previewEl.classList.remove("hidden");
    }
    function runParse() {
      const rawText = textEl.value.trim();
      let input = uploadedInput;
      if (!input || rawText) {
        if (rawText) {
          const parsed = parseClipboardTabular(rawText);
          input = parsed.rows;
          detectedSourceLabel = parsed.format === "TSV" ? "TSV (Tab 分隔)" : parsed.format === "CSV" ? "CSV (逗號分隔)" : parsed.format === "JSON" ? "JSON" : "";
        } else {
          input = [];
          detectedSourceLabel = "";
        }
      }
      if (!input || input.length === 0) {
        pendingResult = { validRows: [], duplicateCount: 0, errors: [{ rowNum: 1, message: "沒有可解析的資料，請貼上多列資料或上傳檔案" }] };
        renderPreview();
        return null;
      }
      pendingResult = cfg.parseFn(input);
      renderPreview();
      return detectedSourceLabel;
    }
    btnSingle.addEventListener("click", () => switchMode("single"));
    btnBatch.addEventListener("click", () => switchMode("batch"));
    textEl.addEventListener("input", () => {
      uploadedInput = null;
    });
    textEl.addEventListener("paste", () => {
      uploadedInput = null;
      setTimeout(() => {
        if (textEl.value.trim()) runParse();
      }, 0);
    });
    if (pasteBtn) {
      pasteBtn.addEventListener("click", async () => {
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
            throw new Error("clipboard_unavailable");
          }
          const clipText = await navigator.clipboard.readText();
          if (!clipText || !clipText.trim()) {
            textEl.focus();
            showToast2("剪貼簿目前是空的，請先在 Google Sheets / Numbers / Excel 框選並複製資料列。", "warn");
            return;
          }
          uploadedInput = null;
          textEl.value = clipText;
          const label = runParse();
          showToast2(`已從剪貼簿貼上並解析（${label || "純文字"}）`, "info");
        } catch (_) {
          textEl.focus();
          showToast2("瀏覽器未授權直接讀取剪貼簿，請在輸入欄按 Ctrl+V（macOS ⌘+V）貼上，貼上後將自動解析。", "info");
        }
      });
    }
    fileInp.addEventListener("change", async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const res = await readUploadedTabularFile(f, { mode: cfg.mode });
        uploadedInput = res.data;
        detectedSourceLabel = res.kind === "matrix" ? `試算表檔 (${res.format || "SHEET"}${res.sheetName ? ` / ${res.sheetName}` : ""})` : res.format === "TSV" ? "TSV (Tab 分隔)" : res.format === "CSV" ? "CSV (逗號分隔)" : res.format || "";
        textEl.value = "";
        pendingResult = cfg.parseFn(res.data);
        renderPreview();
        showToast2(`已解析檔案「${f.name}」`, "info");
      } catch (err) {
        showToast2(`讀取檔案失敗：${err.message}`, "error");
      }
      e.target.value = "";
    });
    skipChk.addEventListener("change", renderPreview);
    parseBtn.addEventListener("click", runParse);
    commitBtn.addEventListener("click", async () => {
      if (isCommitting || !pendingResult) return;
      const skipDup = skipChk.checked;
      const rows = skipDup ? pendingResult.validRows.filter((r) => !r.isDuplicate) : pendingResult.validRows;
      if (rows.length === 0) return;
      pendingResult = null;
      uploadedInput = null;
      detectedSourceLabel = "";
      textEl.value = "";
      previewEl.classList.add("hidden");
      commitBtn.disabled = true;
      const maybePromise = cfg.onCommit(rows);
      if (maybePromise && typeof maybePromise.then === "function") {
        isCommitting = true;
        const origHtml = commitBtn.innerHTML;
        commitBtn.disabled = true;
        commitBtn.textContent = cfg.committingLabel || "⏳ 匯入並更新最新行情中...";
        try {
          await maybePromise;
        } finally {
          isCommitting = false;
          commitBtn.innerHTML = origHtml;
          const hasValidPending = Boolean(
            pendingResult && (skipChk.checked ? pendingResult.validRows.filter((r) => !r.isDuplicate) : pendingResult.validRows).length > 0
          );
          commitBtn.disabled = !hasValidPending;
        }
      }
    });
  }
  function bindBatchImportControllers(ctx2) {
    const { fmtInt: fmtInt2, fmtNum: fmtNum2, fmtSigned: fmtSigned2, pnlClass: pnlClass2, showToast: showToast2 } = ctx2;
    createBatchImportController({
      mode: "dt",
      btnSingleId: "btnDtModeSingle",
      btnBatchId: "btnDtModeBatch",
      formId: "formAddDayTrade",
      panelId: "dtBatchPanel",
      fileInpId: "inputDtBatchFile",
      pasteBtnId: "btnDtBatchPaste",
      textId: "dtBatchText",
      skipChkId: "chkDtBatchSkipDup",
      parseBtnId: "btnDtBatchParse",
      commitBtnId: "btnDtBatchCommit",
      previewId: "dtBatchPreview",
      parseFn: (input) => {
        const appData2 = ctx2.getAppData();
        return parseBatchDayTradeRows(input, appData2.stocks, appData2.dayTrades);
      },
      previewHeadHtml: '<tr><th class="py-1 pr-2">日期</th><th class="py-1 pr-2">標的</th><th class="py-1 pr-2 text-right">淨損益</th><th class="py-1 pr-2">口徑</th><th class="py-1">狀態</th></tr>',
      previewRowHtml: (r, skipDup) => {
        const d = r.dayTrade;
        const dimCls = r.isDuplicate && skipDup ? "opacity-45 line-through" : "";
        const status = r.isDuplicate ? skipDup ? "略過重複" : "重複仍匯入" : "新增";
        return `<tr class="${dimCls}"><td class="py-1 pr-2 font-mono">${escapeHtml(d.date)}</td><td class="py-1 pr-2">${escapeHtml(d.code)} ${escapeHtml(d.name)}</td><td class="py-1 pr-2 text-right tabular-nums ${pnlClass2(d.netPnl)}">${fmtSigned2(d.netPnl)}</td><td class="py-1 pr-2">${d.linkedToLedger ? "已含個股" : "獨立"}</td><td class="py-1">${status}</td></tr>`;
      },
      onCommit: (rows) => {
        const appData2 = ctx2.getAppData();
        const ts = Date.now();
        rows.forEach((r, idx) => {
          appData2.dayTrades.push({ id: `dt-${ts}-${idx}`, ...r.dayTrade });
        });
        ctx2.saveState("批次匯入當沖紀錄", `批次匯入 ${rows.length} 筆當沖紀錄`);
        ctx2.recomputeAndRenderAll();
        showToast2(`已成功批次匯入 ${rows.length} 筆當沖紀錄！`, "success");
      }
    }, showToast2);
    createBatchImportController({
      mode: "tx",
      btnSingleId: "btnTxModeSingle",
      btnBatchId: "btnTxModeBatch",
      formId: "formAddTx",
      panelId: "txBatchPanel",
      fileInpId: "inputTxBatchFile",
      pasteBtnId: "btnTxBatchPaste",
      textId: "txBatchText",
      skipChkId: "chkTxBatchSkipDup",
      parseBtnId: "btnTxBatchParse",
      commitBtnId: "btnTxBatchCommit",
      previewId: "txBatchPreview",
      committingLabel: "⏳ 匯入並更新最新行情中...",
      parseFn: (input) => {
        const appData2 = ctx2.getAppData();
        return parseBatchTransactionsRows(input, appData2.stocks, appData2.transactions);
      },
      previewHeadHtml: '<tr><th class="py-1 pr-2">日期</th><th class="py-1 pr-2">標的</th><th class="py-1 pr-2">類型</th><th class="py-1 pr-2 text-right">股數/價</th><th class="py-1 pr-2 text-right">淨現金流</th><th class="py-1">狀態</th></tr>',
      previewRowHtml: (r, skipDup) => {
        const t = r.tx;
        const dimCls = r.isDuplicate && skipDup ? "opacity-45 line-through" : "";
        const status = r.isDuplicate ? skipDup ? "略過重複" : "重複仍匯入" : "新增";
        const qtyTxt = t.type === "配息" ? `股利$${fmtInt2(t.dividend)}` : `${fmtInt2(t.shares)}@${fmtNum2(t.price, 2)}`;
        return `<tr class="${dimCls}"><td class="py-1 pr-2 font-mono">${escapeHtml(t.date)}</td><td class="py-1 pr-2">${escapeHtml(t.code)} ${escapeHtml(t.name)}</td><td class="py-1 pr-2">${escapeHtml(t.type)}</td><td class="py-1 pr-2 text-right tabular-nums">${qtyTxt}</td><td class="py-1 pr-2 text-right tabular-nums ${pnlClass2(t.netCashflow)}">${fmtSigned2(t.netCashflow)}</td><td class="py-1">${status}</td></tr>`;
      },
      onCommit: (rows) => {
        const appData2 = ctx2.getAppData();
        const ts = Date.now();
        const addedStocks = [];
        rows.forEach((r, idx) => {
          const t = r.tx;
          let st = appData2.stocks.find((s) => s.code === t.code);
          if (!st) {
            st = {
              code: t.code,
              name: t.name,
              category: t.category,
              market: t.market,
              currentPrice: t.price > 0 ? t.price : 0,
              analysis: { thesis: "", outlook: "", catalysts: "", risks: "", targetPrice: null, stopLossPrice: null, updatedAt: todayLocalISO() },
              dividendInfo: { frequency: isEtfCategory(t.category, t.code) ? "季配/半年配" : "年配", nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: "待公告", note: "" }, history: [], updatedAt: todayLocalISO() },
              financialReports: { quarterly: [], annual: [], aiAnalysis: { summary: "", model: "", updatedAt: "" }, updatedAt: todayLocalISO() }
            };
            appData2.stocks.push(st);
            addedStocks.push(st);
          } else if (t.price > 0 && st.currentPrice <= 0) {
            st.currentPrice = t.price;
          }
          appData2.transactions.push({
            id: `tx-${ts}-${idx}`,
            code: t.code,
            name: st.name,
            date: t.date,
            type: t.type,
            price: t.price,
            shares: t.shares,
            discount: t.discount,
            feeBefore: t.feeBefore,
            fee: t.fee,
            tax: t.tax,
            dividend: t.dividend,
            incomeTax: t.incomeTax,
            wireFee: t.wireFee,
            netCashflow: t.netCashflow,
            ...t.marginLoan ? { marginLoan: t.marginLoan } : {},
            ...t.shortMargin ? { shortMargin: t.shortMargin } : {},
            ...t.shortCollateral ? { shortCollateral: t.shortCollateral } : {},
            ...t.borrowFee ? { borrowFee: t.borrowFee } : {},
            ...t.interest ? { interest: t.interest } : {}
          });
        });
        if (addedStocks.length > 0) {
          registerDynamicStocks(addedStocks, true);
        }
        ctx2.saveState("批次匯入交易明細", `批次匯入 ${rows.length} 筆交易／配息／配股`, { skipBackfillTrigger: true });
        ctx2.recomputeAndRenderAll();
        if (typeof ctx2.syncAfterLedgerChange === "function") {
          const latestSummary2 = typeof ctx2.getLatestSummary === "function" ? ctx2.getLatestSummary() : null;
          const hasOpenPositions = Boolean(
            latestSummary2 && Array.isArray(latestSummary2.stockMetrics) && latestSummary2.stockMetrics.some((m) => m.hasPosition || m.shares > 0 || (m.shortShares || 0) > 0)
          );
          if (hasOpenPositions) {
            showToast2(`已批次匯入 ${rows.length} 筆交易明細，正在更新最新行情…`, "info");
          } else {
            showToast2(`已成功批次匯入 ${rows.length} 筆交易明細！`, "success");
          }
          return ctx2.syncAfterLedgerChange({ reason: "batch_import", forceSnapshot: true, warnOnFail: true });
        }
        showToast2(`已成功批次匯入 ${rows.length} 筆交易明細！`, "success");
      }
    }, showToast2);
    function closeExampleTemplatesModal() {
      document.getElementById("exampleTemplatesModal")?.classList.add("hidden");
    }
    function ensureExampleTemplatesModal() {
      let modal = document.getElementById("exampleTemplatesModal");
      if (modal) return modal;
      modal = document.createElement("div");
      modal.id = "exampleTemplatesModal";
      modal.className = "hidden fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.setAttribute("aria-label", "下載批次匯入範例範本");
      modal.innerHTML = '<div class="w-full max-w-xl rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden text-xs text-slate-100"><div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3"><div><h3 id="exampleTemplatesModalTitle" class="text-base font-bold">📥 下載範例範本</h3><p class="text-[11px] text-slate-400 mt-0.5">點擊即可直接下載檔案（相容 Excel / LibreOffice / Mac Numbers / Google Sheets）</p></div><button type="button" id="btnCloseExampleTemplatesModal" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700">✕</button></div><div id="exampleTemplatesModalBody" class="p-5 space-y-4"></div><div class="px-5 py-3 border-t border-slate-800 bg-slate-900/60 text-[11px] text-slate-400 leading-relaxed">💡 瀏覽器基於安全限制無法直接喚起作業系統檔案總管；離線正式版的所有範本檔案也同步放在解壓目錄下的 <span class="font-mono text-sky-300">example/</span> 子資料夾中。</div></div>';
      document.body.appendChild(modal);
      modal.addEventListener("click", (e) => {
        if (e.target === modal) closeExampleTemplatesModal();
      });
      modal.querySelector("#btnCloseExampleTemplatesModal")?.addEventListener("click", closeExampleTemplatesModal);
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !modal.classList.contains("hidden")) closeExampleTemplatesModal();
      });
      return modal;
    }
    function openExampleTemplatesModal(mode = "tx") {
      const isDt = mode === "dt";
      const base = isDt ? "day_trading" : "individual_stock_trading";
      const modal = ensureExampleTemplatesModal();
      const titleEl = modal.querySelector("#exampleTemplatesModalTitle");
      const bodyEl = modal.querySelector("#exampleTemplatesModalBody");
      if (titleEl) {
        titleEl.textContent = isDt ? "📥 下載當沖紀錄範例範本" : "📥 下載交易明細範例範本";
      }
      const blankFormats = [
        { ext: "xlsx", label: "Excel (.xlsx)", cls: "bg-sky-600 hover:bg-sky-500 text-white" },
        { ext: "csv", label: "CSV (UTF-8 BOM)", cls: "bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/40" },
        { ext: "ods", label: "LibreOffice (.ods)", cls: "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100" },
        { ext: "xls", label: "舊版 Excel (.xls)", cls: "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100" },
        { ext: "numbers", label: "Mac Numbers", cls: "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100" },
        { ext: "json", label: "JSON (.json)", cls: "bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100" }
      ];
      const sampleFormats = [
        { ext: "xlsx", label: "示範資料 (.xlsx)" },
        { ext: "ods", label: "示範資料 (.ods)" },
        { ext: "csv", label: "示範資料 (.csv)" },
        { ext: "json", label: "示範資料 (.json)" }
      ];
      if (bodyEl) {
        bodyEl.innerHTML = '<div class="space-y-2"><div class="font-semibold text-slate-200">1. 空白標準範本（直接填入自己的紀錄）</div><div class="grid grid-cols-2 sm:grid-cols-3 gap-2">' + blankFormats.map((f) => {
          const fname = `${base}.${f.ext}`;
          if (f.ext === "xlsx" || f.ext === "csv") {
            return `<button type="button" data-gen-template="${isDt ? "dt" : "tx"}:${f.ext}" class="px-3 py-2 rounded-lg font-semibold text-center transition ${f.cls}">${escapeHtml(f.label)}</button>`;
          }
          return `<a href="./example/${encodeURIComponent(fname)}" download="${escapeHtml(fname)}" class="px-3 py-2 rounded-lg font-semibold text-center transition block ${f.cls}">${escapeHtml(f.label)}</a>`;
        }).join("") + '</div></div><div class="space-y-2 pt-2 border-t border-slate-800"><div class="font-semibold text-slate-200">2. 含多筆示範資料的完整範例（測試批次匯入用）</div><div class="grid grid-cols-2 sm:grid-cols-4 gap-2">' + sampleFormats.map((f) => {
          const fname = `${base}_example.${f.ext}`;
          return `<a href="./example/${encodeURIComponent(fname)}" download="${escapeHtml(fname)}" class="px-2.5 py-2 rounded-lg font-medium text-center bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition block">${escapeHtml(f.label)}</a>`;
        }).join("") + "</div></div>";
        bodyEl.querySelectorAll("[data-gen-template]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const [kind, ext] = String(btn.dataset.genTemplate || "").split(":");
            if (kind === "dt") {
              if (ext === "csv") downloadTemplateCsv("day_trading.csv", DT_TEMPLATE_HEADERS, DT_TEMPLATE_SAMPLE_ROWS);
              else downloadTemplateXlsx("day_trading.xlsx", "當沖紀錄", DT_TEMPLATE_HEADERS, DT_TEMPLATE_SAMPLE_ROWS, null, showToast2);
            } else {
              if (ext === "csv") downloadTemplateCsv("individual_stock_trading.csv", TX_TEMPLATE_HEADERS, TX_TEMPLATE_SAMPLE_ROWS);
              else downloadTemplateXlsx("individual_stock_trading.xlsx", "交易明細", TX_TEMPLATE_HEADERS, TX_TEMPLATE_SAMPLE_ROWS, null, showToast2);
            }
            showToast2(`已下載 ${kind === "dt" ? "當沖紀錄" : "交易明細"} ${ext.toUpperCase()} 標準範本`, "success");
          });
        });
      }
      modal.classList.remove("hidden");
    }
    document.getElementById("btnOpenDtExamples")?.addEventListener("click", (e) => {
      e.preventDefault();
      openExampleTemplatesModal("dt");
    });
    document.getElementById("btnOpenTxExamples")?.addEventListener("click", (e) => {
      e.preventDefault();
      openExampleTemplatesModal("tx");
    });
  }

  // src/portfolio/prices.js
  async function fetchWithTimeout(url, ms = 9e3) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), ms);
    try {
      const resp = await fetch(url, { signal: ctrl.signal });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      return await resp.text();
    } finally {
      clearTimeout(timer);
    }
  }
  async function fetchJsonDirectWithValidator(targetUrl, validator = (j) => Array.isArray(j) && j.length > 0, timeoutMs = 8e3) {
    const text = await fetchWithTimeout(targetUrl, timeoutMs);
    const json = JSON.parse(text);
    if (validator(json)) return { data: json, source: "直連官方" };
    throw new Error("官方端點回傳格式不符或尚無資料");
  }
  var VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
  var MAX_OFFLINE_PRICE_FILE_BYTES = 15 * 1024 * 1024;
  function safeJsonReviver(key, value) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return void 0;
    return value;
  }
  function parseTwseMisPrice(row) {
    if (!row) return NaN;
    const z = parseFloat(String(row.z || "").replace(/,/g, ""));
    if (Number.isFinite(z) && z > 0) return z;
    for (const field of [row.b, row.a]) {
      if (!field || field === "-") continue;
      const first = String(field).split("_").map((v) => parseFloat(String(v).replace(/,/g, ""))).find((n) => Number.isFinite(n) && n > 0);
      if (Number.isFinite(first) && first > 0) return first;
    }
    const y = parseFloat(String(row.y || "").replace(/,/g, ""));
    return Number.isFinite(y) && y > 0 ? y : NaN;
  }
  function parseCsvLine(line) {
    const res = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') inQuotes = !inQuotes;
      else if (ch === "," && !inQuotes) {
        res.push(cur.trim());
        cur = "";
      } else cur += ch;
    }
    res.push(cur.trim());
    return res;
  }
  async function fetchPricesFromCnyes(stocks) {
    const out = /* @__PURE__ */ new Map();
    const prevMap = /* @__PURE__ */ new Map();
    const validStocks = stocks.filter((s) => s && VALID_STOCK_CODE_RE.test(String(s.code || "").trim().toUpperCase()));
    if (!validStocks.length) return { map: out, prevMap, channel: "" };
    const symbols = validStocks.map((s) => `TWS:${encodeURIComponent(String(s.code).trim().toUpperCase())}:STOCK`).join(",");
    const url = `https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${symbols}`;
    const res = await fetchJsonDirectWithValidator(
      url,
      (j) => j && Array.isArray(j.data) && j.data.length > 0,
      7e3
    );
    for (const row of res.data.data) {
      const sym = String(row["0"] || "");
      const code = sym.includes(":") ? sym.split(":")[1].trim() : sym.trim();
      const last = parseFloat(row["6"]);
      const prevClose = parseFloat(row["21"]);
      const p = Number.isFinite(last) && last > 0 ? last : prevClose;
      if (code && Number.isFinite(p) && p > 0) {
        out.set(code, p);
        if (Number.isFinite(prevClose) && prevClose > 0) prevMap.set(code, prevClose);
      }
    }
    return { map: out, prevMap, channel: res.source };
  }
  async function fetchPricesFromTwseMis(stocks) {
    const out = /* @__PURE__ */ new Map();
    const prevMap = /* @__PURE__ */ new Map();
    if (!stocks.length) return { map: out, prevMap, channel: "" };
    const exCh = stocks.map((s) => `${s.market === "TPEx" ? "otc" : "tse"}_${s.code}.tw`).join("|");
    const url = `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=${encodeURIComponent(exCh)}&json=1&delay=0`;
    const res = await fetchJsonDirectWithValidator(
      url,
      (j) => j && Array.isArray(j.msgArray) && j.msgArray.length > 0,
      8e3
    );
    for (const row of res.data.msgArray) {
      const code = String(row.c || "").trim();
      const p = parseTwseMisPrice(row);
      const y = parseFloat(String(row.y || "").replace(/,/g, ""));
      if (code && Number.isFinite(p) && p > 0) {
        out.set(code, p);
        if (Number.isFinite(y) && y > 0) prevMap.set(code, y);
      }
    }
    return { map: out, prevMap, channel: res.source };
  }
  async function fetchPricesFromYahoo(stocks) {
    const out = /* @__PURE__ */ new Map();
    const prevMap = /* @__PURE__ */ new Map();
    if (!stocks.length) return { map: out, prevMap, channel: "" };
    const channels = /* @__PURE__ */ new Set();
    const tasks = stocks.map(async (st) => {
      const primary = st.market === "TPEx" ? "TWO" : "TW";
      const secondary = primary === "TW" ? "TWO" : "TW";
      for (const suffix of [primary, secondary]) {
        try {
          const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(st.code)}.${suffix}?interval=1d&range=5d`;
          const res = await fetchJsonDirectWithValidator(
            url,
            (j) => j && j.chart && Array.isArray(j.chart.result) && j.chart.result.length > 0,
            7e3
          );
          const meta = res.data.chart.result[0]?.meta || {};
          const p = parseFloat(meta.regularMarketPrice || meta.previousClose || meta.chartPreviousClose);
          const pc = parseFloat(meta.chartPreviousClose || meta.previousClose);
          if (Number.isFinite(p) && p > 0) {
            out.set(st.code, p);
            if (Number.isFinite(pc) && pc > 0) prevMap.set(st.code, pc);
            channels.add(res.source);
            return;
          }
        } catch (_) {
        }
      }
    });
    await Promise.allSettled(tasks);
    return { map: out, prevMap, channel: Array.from(channels).join("/") || "直連" };
  }
  function createPricesManager(ctx2) {
    let isFetchingPrices = false;
    let pendingFetchOpts = null;
    let pendingResolvers = [];
    const fetchers = ctx2 && ctx2.priceFetchers || {};
    const fetchCnyes = fetchers.cnyes || fetchPricesFromCnyes;
    const fetchTwseMis = fetchers.twseMis || fetchPricesFromTwseMis;
    const fetchYahoo = fetchers.yahoo || fetchPricesFromYahoo;
    const fetchEodJson = fetchers.fetchJsonDirectWithValidator || fetchJsonDirectWithValidator;
    function setPriceSyncBanner(visible, text = "") {
      if (typeof document === "undefined") return;
      const banner = document.getElementById("dashboardPriceSyncBanner");
      if (!banner) return;
      const textEl = document.getElementById("dashboardPriceSyncText");
      if (visible) {
        if (textEl && text) textEl.textContent = text;
        banner.classList.remove("hidden");
      } else {
        banner.classList.add("hidden");
      }
    }
    function applyPriceMap(priceMap, sourceLabel, prevCloseMap = null, opts = {}) {
      const autoSnapshot = opts.autoSnapshot !== false;
      const isAuto = Boolean(opts.isAuto);
      const forceSnapshot = Boolean(opts.forceSnapshot);
      const appData2 = ctx2.getAppData();
      const { fmtInt: fmtInt2, fmtSigned: fmtSigned2 } = ctx2;
      let updated = 0;
      let changed = false;
      const today = todayLocalISO();
      for (const st of appData2.stocks) {
        const p = priceMap.get(st.code);
        if (Number.isFinite(p) && p > 0) {
          if (Math.abs((Number(st.currentPrice) || 0) - p) > 1e-6) changed = true;
          st.currentPrice = p;
          if (prevCloseMap && prevCloseMap.has(st.code)) {
            const pc = prevCloseMap.get(st.code);
            if (Number.isFinite(pc) && pc > 0) {
              if (Math.abs((Number(st.prevClose) || 0) - pc) > 1e-6 || st.prevCloseDate !== today) changed = true;
              st.prevClose = pc;
              st.prevCloseDate = today;
            }
          }
          updated++;
        }
      }
      if (updated > 0) {
        const hasTodaySnap = appData2.navSnapshots.some((x) => x.date === today);
        if (isAuto && !forceSnapshot && !changed && hasTodaySnap) {
          ctx2.recomputeAndRenderAll();
          return { updated, changed: false, snapshotted: false, snap: appData2.navSnapshots.find((x) => x.date === today) || null };
        }
        let snapInfo = null;
        if (autoSnapshot) {
          snapInfo = ctx2.storage.upsertTodayNavSnapshotData(isAuto ? "auto_price" : "price_sync");
          ctx2.saveState("更新股價並快照");
        } else {
          ctx2.saveState("更新收盤價");
        }
        ctx2.recomputeAndRenderAll();
        return { updated, changed, snapshotted: Boolean(snapInfo), snap: snapInfo ? snapInfo.snap : null };
      }
      return { updated: 0, changed: false, snapshotted: false, snap: null };
    }
    async function handleFetchLatestPrices(opts = {}) {
      const isPlainOpts = Boolean(opts && typeof opts === "object" && !(typeof Event !== "undefined" && opts instanceof Event));
      const isAuto = Boolean(isPlainOpts && opts.auto);
      const forceSnapshot = Boolean(isPlainOpts && opts.forceSnapshot);
      const warnOnFail = Boolean(isPlainOpts && opts.warnOnFail);
      const Vault = ctx2.getVault();
      if (!Vault || !Vault.isUnlocked()) {
        return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
      }
      if (isFetchingPrices) {
        pendingFetchOpts = pendingFetchOpts ? {
          auto: Boolean(pendingFetchOpts.auto && isAuto),
          forceSnapshot: Boolean(pendingFetchOpts.forceSnapshot || forceSnapshot),
          warnOnFail: Boolean(pendingFetchOpts.warnOnFail || warnOnFail)
        } : { auto: isAuto, forceSnapshot, warnOnFail };
        return new Promise((resolve) => {
          pendingResolvers.push(resolve);
        });
      }
      const btn = typeof document !== "undefined" ? document.getElementById("btnFetchPrices") : null;
      const appData2 = ctx2.getAppData();
      const latestSummary2 = ctx2.getLatestSummary();
      const holdingCodes = new Set(
        (latestSummary2 && latestSummary2.stockMetrics || []).filter((m) => m.hasPosition || m.shares > 0 || (m.shortShares || 0) > 0).map((m) => m.code)
      );
      const maybeRefreshEmptySnap = () => {
        if (forceSnapshot && appData2.navSnapshots.some((x) => x.date === todayLocalISO())) {
          const snapInfo = ctx2.storage.upsertTodayNavSnapshotData("auto_price");
          ctx2.saveState("更新股價並快照");
          ctx2.recomputeAndRenderAll();
          return { updated: 0, changed: false, snapshotted: true, snap: snapInfo ? snapInfo.snap : null, skipped: true, failed: false };
        }
        return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
      };
      if (isAuto && holdingCodes.size === 0) {
        return maybeRefreshEmptySnap();
      }
      const targetStocks = holdingCodes.size > 0 ? appData2.stocks.filter((s) => holdingCodes.has(s.code)) : [...appData2.stocks];
      if (!targetStocks.length) {
        return maybeRefreshEmptySnap();
      }
      const demo = globalThis.TWStockDemo;
      if (demo && typeof demo.isActive === "function" && demo.isActive()) {
        const rDemo = demo.getLatestPrices(targetStocks);
        const applied = applyPriceMap(rDemo.map, "示範模擬收盤價", rDemo.prevMap, { autoSnapshot: true, isAuto, forceSnapshot });
        if (!isAuto && typeof ctx2.showToast === "function") {
          ctx2.showToast("示範模式：已套用內建模擬收盤價（正式離線版支援即時報價）。", "info");
        }
        return { ...applied, skipped: false, failed: false };
      }
      isFetchingPrices = true;
      const origHtml = btn ? btn.innerHTML : "";
      if (btn) btn.disabled = true;
      const setStatus = (btnText, bannerText) => {
        if (btn) btn.textContent = btnText;
        setPriceSyncBanner(true, bannerText);
      };
      setPriceSyncBanner(true, "正在抓取最新行情並重算總覽…");
      let result = { updated: 0, changed: false, snapshotted: false, snap: null, skipped: false, failed: false };
      try {
        const priceMap = /* @__PURE__ */ new Map();
        const prevCloseMap = /* @__PURE__ */ new Map();
        const layerLogs = [];
        const mergeHits = (resMap, resPrevMap, label) => {
          let hit = 0;
          for (const st of targetStocks) {
            if (!priceMap.has(st.code) && resMap.has(st.code)) {
              priceMap.set(st.code, resMap.get(st.code));
              if (resPrevMap && resPrevMap.has(st.code)) {
                prevCloseMap.set(st.code, resPrevMap.get(st.code));
              }
              hit++;
            }
          }
          if (hit > 0) layerLogs.push(`${label} ${hit}檔`);
        };
        const remaining = () => targetStocks.filter((s) => !priceMap.has(s.code));
        if (remaining().length > 0) {
          setStatus(
            isAuto ? "⏳ 自動更新股價 [1/3]..." : "⏳ [1/3] 鉅亨網即時報價...",
            "正在抓取最新行情並重算總覽（[1/3] 鉅亨網即時報價）…"
          );
          try {
            const r1 = await fetchCnyes(remaining());
            mergeHits(r1.map, r1.prevMap, "鉅亨網");
          } catch (_) {
          }
        }
        if (remaining().length > 0) {
          setStatus(
            isAuto ? "⏳ 自動更新股價 [2/3]..." : "⏳ [2/3] TWSE MIS 官方即時...",
            "正在抓取最新行情並重算總覽（[2/3] TWSE MIS 官方即時）…"
          );
          try {
            const r2 = await fetchTwseMis(remaining());
            mergeHits(r2.map, r2.prevMap, "TWSE MIS");
          } catch (_) {
          }
        }
        if (remaining().length > 0) {
          setStatus(
            isAuto ? "⏳ 自動更新股價 [3/3]..." : "⏳ [3/3] Yahoo Finance 補抓...",
            "正在抓取最新行情並重算總覽（[3/3] Yahoo Finance 補抓）…"
          );
          try {
            const r3 = await fetchYahoo(remaining());
            mergeHits(r3.map, r3.prevMap, "Yahoo");
          } catch (_) {
          }
        }
        if (remaining().length > 0) {
          setStatus("⏳ 盤後官方收盤檔備援...", "正在抓取最新行情並重算總覽（盤後官方收盤檔備援）…");
          const twseUrl = "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL";
          const tpexUrl = "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes";
          const [twseRes, tpexRes] = await Promise.allSettled([
            fetchEodJson(twseUrl),
            fetchEodJson(tpexUrl)
          ]);
          const eodMap = /* @__PURE__ */ new Map();
          const learnedEntries = [];
          if (twseRes.status === "fulfilled") {
            for (const row of twseRes.value.data) {
              const code = String(row.Code || "").trim();
              const name = String(row.Name || "").trim();
              const close = parseFloat(String(row.ClosingPrice || "").replace(/,/g, ""));
              if (code && Number.isFinite(close) && close > 0) eodMap.set(code, close);
              if (code && name && (/^\d{4}$/.test(code) || /^00\d{3,4}[A-Z]?$/.test(code))) {
                learnedEntries.push({ code, name, market: "TWSE", category: code.startsWith("00") ? "ETF" : "個股" });
              }
            }
          }
          if (tpexRes.status === "fulfilled") {
            for (const row of tpexRes.value.data) {
              const code = String(row.SecuritiesCompanyCode || "").trim();
              const name = String(row.CompanyName || "").trim();
              const close = parseFloat(String(row.Close || "").replace(/,/g, ""));
              if (code && Number.isFinite(close) && close > 0) eodMap.set(code, close);
              if (code && name && (/^\d{4}$/.test(code) || /^00\d{3,4}[A-Z]?$/.test(code))) {
                learnedEntries.push({ code, name, market: "TPEx", category: code.startsWith("00") ? "ETF" : "個股" });
              }
            }
          }
          if (learnedEntries.length > 0) {
            registerDynamicStocks(learnedEntries, true);
            ctx2.writeVaultJsonSafe("tw_stock_symbol_dict_v1", {
              updatedAt: todayLocalISO(),
              count: learnedEntries.length,
              compact: exportCompactDict()
            });
          }
          mergeHits(eodMap, null, "官方盤後檔");
        }
        if (!Vault.isUnlocked()) {
          return { updated: 0, changed: false, snapshotted: false, snap: null, skipped: true, failed: false };
        }
        const sourceSummary = layerLogs.join(" + ") || "即時報價";
        const res = applyPriceMap(priceMap, sourceSummary, prevCloseMap, { autoSnapshot: true, isAuto, forceSnapshot });
        const missed = remaining();
        result = { ...res, skipped: false, failed: false, missedCount: missed.length };
        if (res.updated > 0 && missed.length === 0) {
          if (res.snapshotted && res.snap) {
            ctx2.showToast(
              `${isAuto ? "已自動" : "已"}更新 ${res.updated} 檔庫存股價並完成今日快照（淨值 $${ctx2.fmtInt(res.snap.totalNav)}｜${sourceSummary}）`,
              "success"
            );
          } else if (!isAuto) {
            ctx2.showToast(`庫存 ${res.updated} 檔股價與今日淨值快照皆已是最新（${sourceSummary}）`, "info");
          }
        } else if (res.updated > 0) {
          if (res.snapshotted || !isAuto) {
            ctx2.showToast(
              `已更新 ${res.updated}/${targetStocks.length} 檔庫存股價${res.snap ? `並完成快照（$${ctx2.fmtInt(res.snap.totalNav)}）` : ""}；未取得：${missed.map((s) => s.code).join(", ")}`,
              "warn"
            );
          }
        } else {
          throw new Error("三層即時與盤後皆未取得有效價格");
        }
      } catch (_) {
        result = { updated: 0, changed: false, snapshotted: false, snap: null, skipped: false, failed: true };
        if (!isAuto) {
          ctx2.showToast(
            "線上自動抓價受網路或瀏覽器 CORS 限制，已開啟離線匯入區（亦可執行 update_prices.bat / update_prices.command / update_prices.sh / update_prices.py 直連即時抓價）",
            "warn"
          );
          ctx2.switchTab("stocks");
          document.getElementById("offlineImportPanel")?.classList.remove("hidden");
        } else if (warnOnFail) {
          ctx2.showToast(
            "交易資料已儲存，但即時行情更新失敗（可能離線或報價源受限），總覽目前顯示為成交價／舊收盤價，請稍後點擊「⚡ 更新股價並快照」。",
            "warn"
          );
        }
      } finally {
        isFetchingPrices = false;
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = origHtml;
        }
        if (pendingFetchOpts) {
          const nextOpts = pendingFetchOpts;
          const waiters = pendingResolvers;
          pendingFetchOpts = null;
          pendingResolvers = [];
          handleFetchLatestPrices(nextOpts).then((nextRes) => {
            for (const resolve of waiters) resolve(nextRes);
          });
        } else {
          setPriceSyncBanner(false);
        }
      }
      return result;
    }
    async function handleOfflinePriceFiles(fileList) {
      const priceMap = /* @__PURE__ */ new Map();
      const learnedEntries = [];
      for (const file of fileList) {
        if (Number(file.size) > MAX_OFFLINE_PRICE_FILE_BYTES) {
          ctx2.showToast(`檔案「${file.name}」超過 15 MB 上限，已略過`, "warn");
          continue;
        }
        const text = await file.text();
        const trimmed = text.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          try {
            const json = JSON.parse(trimmed, safeJsonReviver);
            if (json && json.prices && typeof json.prices === "object") {
              for (const [k, v] of Object.entries(json.prices)) {
                const p = parseFloat(v);
                if (Number.isFinite(p) && p > 0) priceMap.set(k.trim(), p);
              }
            } else if (Array.isArray(json)) {
              for (const row of json) {
                const code = String(row.Code || row.SecuritiesCompanyCode || row.code || "").trim().toUpperCase();
                const name = String(row.Name || row.CompanyName || row.name || "").trim();
                const close = parseFloat(String(row.ClosingPrice || row.Close || row.close || row.price || "").replace(/,/g, ""));
                if (code && Number.isFinite(close) && close > 0) priceMap.set(code, close);
                if (code && name && isEligibleSymbolCode(code)) {
                  const mkt = row.SecuritiesCompanyCode || row.CompanyName ? "TPEx" : "TWSE";
                  learnedEntries.push({ code, name, market: mkt, category: code.startsWith("00") ? "ETF" : "個股" });
                }
              }
            }
            continue;
          } catch (_) {
          }
        }
        const lines = trimmed.split(/\r?\n/);
        let codeIdx = -1;
        let nameIdx = -1;
        let closeIdx = -1;
        for (const line of lines) {
          if (!line.trim()) continue;
          const cols = parseCsvLine(line).map((c) => c.replace(/^"|"$/g, "").trim());
          if (codeIdx === -1) {
            const ci = cols.findIndex((c) => ["證券代號", "代號", "Code", "SecuritiesCompanyCode"].includes(c));
            const pi = cols.findIndex((c) => ["收盤價", "收盤", "ClosingPrice", "Close", "成交價"].includes(c));
            const ni = cols.findIndex((c) => ["證券名稱", "名稱", "Name", "CompanyName"].includes(c));
            if (ci !== -1 && pi !== -1) {
              codeIdx = ci;
              closeIdx = pi;
              nameIdx = ni;
              continue;
            }
          }
          const cVal = (codeIdx !== -1 ? cols[codeIdx] : cols[0] || "").replace(/^="?|"?$/g, "").trim().toUpperCase();
          const pRaw = (closeIdx !== -1 ? cols[closeIdx] : cols[1] || "").replace(/,/g, "");
          const pVal = parseFloat(pRaw);
          if (/^[0-9A-Z]{4,6}$/.test(cVal) && Number.isFinite(pVal) && pVal > 0) {
            priceMap.set(cVal, pVal);
            if (nameIdx !== -1 && cols[nameIdx] && isEligibleSymbolCode(cVal)) {
              const mkt = /tpex|otc|上櫃/i.test(file.name || "") ? "TPEx" : "TWSE";
              learnedEntries.push({ code: cVal, name: cols[nameIdx].trim(), market: mkt, category: cVal.startsWith("00") ? "ETF" : "個股" });
            }
          }
        }
      }
      if (learnedEntries.length > 0) {
        registerDynamicStocks(learnedEntries, true);
        ctx2.writeVaultJsonSafe("tw_stock_symbol_dict_v1", {
          updatedAt: todayLocalISO(),
          count: learnedEntries.length,
          compact: exportCompactDict()
        });
      }
      const res = applyPriceMap(priceMap, "離線檔案匯入", null, { autoSnapshot: true, isAuto: false });
      if (res.updated > 0) {
        ctx2.showToast(
          `離線匯入完成：共更新 ${res.updated} 檔收盤價${res.snap ? `並完成今日快照（$${ctx2.fmtInt(res.snap.totalNav)}）` : ""}！`,
          "success"
        );
      } else {
        ctx2.showToast("檔案中未解析到符合現有標的的收盤價，請確認格式。", "warn");
      }
    }
    return {
      applyPriceMap,
      handleFetchLatestPrices,
      handleOfflinePriceFiles,
      isFetching: () => isFetchingPrices
    };
  }

  // src/shared/version.js
  var APP_VERSION = "v1.2.0";
  var APP_VERSION_NUM = "1.2.0";
  var APP_BUILD_DATE = "2026-12-31" ? "2026-12-31" : "dev";
  var APP_NAME = "stock-ledger-ai";
  var APP_AUTHOR = "Alan";
  var APP_EMAIL = "";
  var APP_REPO_OWNER = "HUNGCHIHMING";
  var APP_REPO_NAME = "stock-ledger-ai";
  var APP_REPO_URL = `https://github.com/${APP_REPO_OWNER}/${APP_REPO_NAME}`;
  var APP_RELEASES_URL = `${APP_REPO_URL}/releases`;
  var APP_SECURITY_URL = `${APP_REPO_URL}/security/advisories/new`;
  var APP_LATEST_RELEASE_API = `https://api.github.com/repos/${APP_REPO_OWNER}/${APP_REPO_NAME}/releases/latest`;
  var VERSION_INFO = Object.freeze({
    name: APP_NAME,
    version: APP_VERSION,
    versionNum: APP_VERSION_NUM,
    buildDate: APP_BUILD_DATE,
    author: APP_AUTHOR,
    email: APP_EMAIL,
    repoOwner: APP_REPO_OWNER,
    repoName: APP_REPO_NAME,
    repoUrl: APP_REPO_URL,
    releasesUrl: APP_RELEASES_URL,
    securityUrl: APP_SECURITY_URL,
    latestReleaseApi: APP_LATEST_RELEASE_API
  });

  // src/shared/dom.js
  function triggerBlobDownload(filename, contentStr, mimeType = "application/json;charset=utf-8") {
    const blob = new Blob([contentStr], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch (_) {
      }
    }, 1500);
  }

  // src/dock/backup_restore.js
  var PORTFOLIO_KEY = "tw_stock_portfolio_v1";
  var NOTES_KEY = "tw_stock_analysis_notes_v1";
  var MANUAL_FIN_KEY = "tw_stock_analysis_manual_fin_v1";
  var WATCHLIST_KEY = "tw_stock_analysis_watchlist_v1";
  var NOTES_CSV_HEADERS = [
    "股票代號",
    "股名",
    "是否自選",
    "目標價",
    "停損價",
    "投資論點",
    "基本面展望",
    "關鍵催化劑",
    "主要風險",
    "AI財報摘要",
    "更新時間"
  ];
  function safeJsonParse(raw, fallback) {
    try {
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }
  function getVault() {
    const v = globalThis.TWStockVault;
    return v && typeof v.isUnlocked === "function" && v.isUnlocked() ? v : null;
  }
  function normCode(raw) {
    return String(raw ?? "").trim().toUpperCase();
  }
  function parseCodeFilter(rawCodes) {
    const parts = String(rawCodes || "").toUpperCase().split(/[\s,，、;；]+/).map((s) => s.trim()).filter(Boolean);
    return parts.length > 0 ? new Set(parts) : null;
  }
  function filterPortfolioData(data, opts = {}) {
    const scope = opts.scope || "all";
    const codeSet = scope === "codes" ? parseCodeFilter(opts.codes) : null;
    const fromDate = scope === "date" ? String(opts.fromDate || "").trim() : "";
    const toDate = scope === "date" ? String(opts.toDate || "").trim() : "";
    const stocks = Array.isArray(data.stocks) ? data.stocks : [];
    const txs = Array.isArray(data.transactions) ? data.transactions : [];
    const snaps = Array.isArray(data.navSnapshots) ? data.navSnapshots : [];
    const dts = Array.isArray(data.dayTrades) ? data.dayTrades : [];
    const mps = Array.isArray(data.monthlyPayments) ? data.monthlyPayments : [];
    const cfs = Array.isArray(data.capitalFlows) ? data.capitalFlows : [];
    const inDateRange = (d) => {
      const s = String(d || "");
      if (fromDate && s < fromDate) return false;
      if (toDate && s > toDate) return false;
      return true;
    };
    if (scope === "codes" && codeSet) {
      return {
        ...data,
        stocks: stocks.filter((s) => codeSet.has(normCode(s.code))),
        transactions: txs.filter((t) => codeSet.has(normCode(t.code))),
        dayTrades: dts.filter((d) => codeSet.has(normCode(d.code)))
      };
    }
    if (scope === "date" && (fromDate || toDate)) {
      return {
        ...data,
        transactions: txs.filter((t) => inDateRange(t.date)),
        navSnapshots: snaps.filter((sn) => inDateRange(sn.date)),
        dayTrades: dts.filter((d) => inDateRange(d.date)),
        monthlyPayments: mps.filter((m) => inDateRange(m.date)),
        capitalFlows: cfs.filter((c) => inDateRange(c.date))
      };
    }
    return data;
  }
  function filterRecordByCodes(obj, codeSet) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return {};
    if (!codeSet) return obj;
    const out = {};
    for (const [k, val] of Object.entries(obj)) {
      if (codeSet.has(normCode(k))) out[k] = val;
    }
    return out;
  }
  function filterWatchlistByCodes(list, codeSet) {
    const arr = Array.isArray(list) ? list : [];
    if (!codeSet) return arr;
    return arr.filter((c) => codeSet.has(normCode(c)));
  }
  function readVaultPortfolioSummary() {
    const v = getVault();
    if (!v) {
      return {
        unlocked: false,
        stocksCount: 0,
        txCount: 0,
        snapshotCount: 0,
        dayTradeCount: 0,
        notesCount: 0,
        watchlistCount: 0,
        loanCount: 0,
        paymentCount: 0,
        flowCount: 0,
        payload: null,
        data: {},
        notes: {},
        manualFinancials: {},
        watchlist: []
      };
    }
    const pfParsed = safeJsonParse(v.getItem(PORTFOLIO_KEY), null);
    const data = pfParsed && pfParsed.data ? pfParsed.data : pfParsed || {};
    const notes = safeJsonParse(v.getItem(NOTES_KEY), {});
    const manualFinancials = safeJsonParse(v.getItem(MANUAL_FIN_KEY), {});
    const watchlist = safeJsonParse(v.getItem(WATCHLIST_KEY), []);
    const loans = data.loanConfig && Array.isArray(data.loanConfig.loans) ? data.loanConfig.loans : [];
    return {
      unlocked: true,
      stocksCount: Array.isArray(data.stocks) ? data.stocks.length : 0,
      txCount: Array.isArray(data.transactions) ? data.transactions.length : 0,
      snapshotCount: Array.isArray(data.navSnapshots) ? data.navSnapshots.length : 0,
      dayTradeCount: Array.isArray(data.dayTrades) ? data.dayTrades.length : 0,
      notesCount: notes && typeof notes === "object" && !Array.isArray(notes) ? Object.keys(notes).length : 0,
      watchlistCount: Array.isArray(watchlist) ? watchlist.length : 0,
      loanCount: loans.length,
      paymentCount: Array.isArray(data.monthlyPayments) ? data.monthlyPayments.length : 0,
      flowCount: Array.isArray(data.capitalFlows) ? data.capitalFlows.length : 0,
      payload: pfParsed,
      data,
      notes: notes && typeof notes === "object" && !Array.isArray(notes) ? notes : {},
      manualFinancials: manualFinancials && typeof manualFinancials === "object" && !Array.isArray(manualFinancials) ? manualFinancials : {},
      watchlist: Array.isArray(watchlist) ? watchlist : []
    };
  }
  function computeExportDataset(opts = {}) {
    const summary = readVaultPortfolioSummary();
    const scope = opts.scope || "all";
    const codeSet = scope === "codes" ? parseCodeFilter(opts.codes) : null;
    const fromDate = scope === "date" ? String(opts.fromDate || "").trim() : "";
    const toDate = scope === "date" ? String(opts.toDate || "").trim() : "";
    const filteredData = filterPortfolioData(summary.data || {}, opts);
    const notes = scope === "codes" ? filterRecordByCodes(summary.notes, codeSet) : summary.notes;
    const manualFinancials = scope === "codes" ? filterRecordByCodes(summary.manualFinancials, codeSet) : summary.manualFinancials;
    const watchlist = scope === "codes" ? filterWatchlistByCodes(summary.watchlist, codeSet) : summary.watchlist;
    const costMethod = opts.costMethod || "avg";
    const asOfDate = opts.asOfDate || todayLocalISO();
    const portfolioSummary = calcPortfolioSummary(filteredData, costMethod, asOfDate);
    const navSnapshots = [...getEffectiveNavSnapshots(filteredData)].sort((a, b) => a.date > b.date ? -1 : 1);
    const annualStats = calcAnnualStats(filteredData, portfolioSummary);
    const stockMap = new Map((filteredData.stocks || []).map((st) => [normCode(st.code), st]));
    const fullStockMap = new Map((summary.data && summary.data.stocks || []).map((st) => [normCode(st.code), st]));
    for (const [k, v] of fullStockMap.entries()) {
      if (!stockMap.has(k)) stockMap.set(k, v);
    }
    return {
      unlocked: summary.unlocked,
      scope,
      codes: String(opts.codes || "").trim(),
      fromDate,
      toDate,
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      exportedAtLocal: todayLocalISO(),
      costMethod,
      data: filteredData,
      notes: notes && typeof notes === "object" ? notes : {},
      manualFinancials: manualFinancials && typeof manualFinancials === "object" ? manualFinancials : {},
      watchlist: Array.isArray(watchlist) ? watchlist : [],
      summary: portfolioSummary,
      navSnapshots,
      annualStats,
      stockMap
    };
  }
  function getScopeLabel(ds) {
    if (ds.scope === "codes") return ds.codes ? `指定代號 (${ds.codes})` : "指定代號";
    if (ds.scope === "date") {
      const from = ds.fromDate || "起";
      const to = ds.toDate || "今";
      return `日期區間 (${from} ~ ${to})`;
    }
    return "全部資料";
  }
  function extractNoteAiSummary(note) {
    if (!note || typeof note !== "object") return "";
    if (note.finAi && typeof note.finAi === "object" && note.finAi.summary) {
      return String(note.finAi.summary).trim();
    }
    if (note.aiSummary) return String(note.aiSummary).trim();
    return "";
  }
  function extractNoteUpdatedAt(note) {
    if (!note || typeof note !== "object") return "";
    return String(note.updatedAt || note.outlookUpdatedAt || note.finAi?.updatedAt || "").trim();
  }
  function buildTransactionExportRows(data, stockMap) {
    const sortedTxs = [...data.transactions || []].sort(
      (a, b) => a.date !== b.date ? a.date < b.date ? -1 : 1 : String(a.id || "").localeCompare(String(b.id || ""))
    );
    return sortedTxs.map((t) => {
      const st = stockMap.get(normCode(t.code)) || {};
      const isPriceType = ["買進", "賣出", "融資買進", "融資賣出", "融券賣出", "融券買進"].includes(t.type);
      const isDiv = t.type === "配息";
      return [
        t.date || "",
        t.code || "",
        t.name || st.name || "",
        t.category || st.category || "",
        t.market || st.market || "",
        t.type || "",
        isPriceType ? t.price ?? "" : "",
        !isDiv ? t.shares ?? "" : "",
        t.discount ?? "",
        t.minFee ?? "",
        t.isDayTrade ? "是" : "否",
        t.fee ?? "",
        t.tax ?? "",
        isDiv ? t.dividend ?? "" : "",
        isDiv ? t.incomeTax ?? "" : "",
        isDiv ? t.wireFee ?? "" : "",
        t.netCashflow ?? "",
        t.marginLoan ?? "",
        t.shortMargin ?? "",
        t.shortCollateral ?? "",
        t.borrowFee ?? "",
        t.interest ?? ""
      ];
    });
  }
  function buildNotesExportRows(ds) {
    const watchSet = new Set((ds.watchlist || []).map(normCode));
    const codes = Object.keys(ds.notes || {}).map(normCode).filter(Boolean).sort();
    return codes.map((code) => {
      const note = ds.notes[code] || ds.notes[code.toLowerCase()] || {};
      const st = ds.stockMap.get(code) || {};
      const name = note.name || st.name || "";
      return [
        code,
        name,
        watchSet.has(code) ? "是" : "否",
        note.targetPrice ?? "",
        note.stopLossPrice ?? "",
        note.thesis || "",
        note.outlook || "",
        note.catalysts || "",
        note.risks || "",
        extractNoteAiSummary(note),
        extractNoteUpdatedAt(note)
      ];
    });
  }
  function displayTextWidth(val) {
    const s = String(val ?? "");
    const firstLine = s.split(/\r?\n/)[0] || "";
    let w = 0;
    for (let i = 0; i < firstLine.length; i++) {
      w += firstLine.charCodeAt(i) > 255 ? 2 : 1;
    }
    return w;
  }
  function setAutoColWidths(ws, rows, minW = 10, maxW = 46) {
    if (!ws || !Array.isArray(rows) || rows.length === 0) return;
    const maxCols = rows.reduce((m, r) => Array.isArray(r) && r.length > m ? r.length : m, 0);
    const sample = rows.slice(0, 200);
    const cols = [];
    for (let c = 0; c < maxCols; c++) {
      let best = minW;
      for (const r of sample) {
        if (!Array.isArray(r) || r[c] === void 0 || r[c] === null) continue;
        const w = displayTextWidth(r[c]) + 2;
        if (w > best) best = w;
      }
      cols.push({ wch: Math.min(maxW, best) });
    }
    ws["!cols"] = cols;
  }
  function appendSheet(wb, XLSX, name, rows, minW = 10, maxW = 46) {
    const ws = XLSX.utils.aoa_to_sheet(rows);
    setAutoColWidths(ws, rows, minW, maxW);
    XLSX.utils.book_append_sheet(wb, ws, name);
  }
  function buildPortfolioWorkbook(opts = {}) {
    const XLSX = globalThis.XLSX;
    if (typeof XLSX === "undefined") {
      throw new Error("SheetJS 元件未載入（請確認離線 vendor/xlsx.full.min.js 完整後重試）");
    }
    const ds = computeExportDataset(opts);
    const { data, summary: s, notes, watchlist, navSnapshots, annualStats, stockMap } = ds;
    const wb = XLSX.utils.book_new();
    const usedSheetNames = /* @__PURE__ */ new Set();
    const registerName = (raw) => {
      let base = String(raw || "Sheet").replace(/[\\/?*\[\]:]/g, "").trim().slice(0, 31) || "Sheet";
      let candidate = base;
      let i = 2;
      while (usedSheetNames.has(candidate)) {
        const suffix = `_${i++}`;
        candidate = `${base.slice(0, Math.max(1, 31 - suffix.length))}${suffix}`;
      }
      usedSheetNames.add(candidate);
      return candidate;
    };
    const toPctNum = (v) => v !== null && v !== void 0 && Number.isFinite(v) ? Number((v * 100).toFixed(2)) : "";
    const toFixedNum = (v, d = 2) => Number.isFinite(v) ? Number(v.toFixed(d)) : "";
    const overviewRows = [
      ["指標", "數值", "說明"],
      ["匯出時間", ds.exportedAtLocal, ds.exportedAt],
      ["匯出範圍", getScopeLabel(ds), ds.scope],
      ["銀行撥款", toFixedNum(s.bankDisbursement, 0), "累計借款撥入銀行金額"],
      ["銀行扣款", toFixedNum(s.totalBankPayments, 0), "累計每月借款繳款扣款金額"],
      ["自有淨入金", toFixedNum(s.totalNetCapitalIn || 0, 0), "累計增資減資淨額"],
      ["投入股市總資金", toFixedNum(s.totalBuyCost, 0), "累計買進投入成本（含手續費）"],
      ["賣股與配息拿回", toFixedNum(s.totalSellAndDiv, 0), "累計賣出交割與實領配息"],
      ["現有股票淨權益", toFixedNum(s.totalStockValue, 0), "目前持股帳面淨值（已扣融資/加回融券權益）"],
      ["總資產淨值", toFixedNum(s.totalNav, 0), "整體投資組合總淨值"],
      ["扣除借款與增資後純獲利", toFixedNum(s.netProfitAfterLoan, 0), "淨值扣除剩餘借款與自有淨入金後純獲利"],
      ["整體報酬率", toPctNum(s.overallRoi), "單位：%"],
      ["XIRR(股票)", toPctNum(s.stockXirr), "僅計股票現金流之年化報酬率（%）"],
      ["XIRR(自有)", toPctNum(s.equityXirr), "自有資金口徑之年化報酬率（%）"],
      ["標的檔數", (data.stocks || []).length, "匯出範圍內股票檔數"],
      ["交易筆數", (data.transactions || []).length, "匯出範圍內買賣與配息配股筆數"],
      ["筆記筆數", Object.keys(notes).length, "研究筆記檔數"],
      ["自選檔數", watchlist.length, "自選清單檔數"]
    ];
    appendSheet(wb, XLSX, registerName("資產總覽"), overviewRows, 14, 48);
    const holdingRows = [
      [
        "代號",
        "股名",
        "分類",
        "市場別",
        "現價",
        "現股股數",
        "融資股數",
        "融資餘額",
        "融券股數",
        "融券保證金",
        "維持率(%)",
        "平均成本",
        "帳面淨權益",
        "未實現損益",
        "已實現損益(含息)",
        "投入成本",
        "淨收資金",
        "累計總收益",
        "投報率",
        "XIRR"
      ],
      ...(s.stockMetrics || []).map((m) => [
        m.code,
        m.name,
        m.category || "",
        m.market || "",
        m.currentPrice ?? 0,
        m.spotShares ?? m.shares ?? 0,
        m.marginShares || 0,
        toFixedNum(m.marginLoanBalance || 0, 0),
        m.shortShares || 0,
        toFixedNum(m.shortMarginBalance || 0, 0),
        m.maintenanceRatio !== null && m.maintenanceRatio !== void 0 ? toPctNum(m.maintenanceRatio) : "",
        toFixedNum(m.avgCost, 2),
        toFixedNum(m.marketValue, 2),
        toFixedNum(m.unrealizedPnl, 2),
        toFixedNum(m.realizedPnl, 2),
        toFixedNum(m.totalBuyCost, 2),
        toFixedNum(m.totalSellProceeds, 2),
        toFixedNum(m.totalPnl, 2),
        toFixedNum(m.totalRoi, 4),
        m.xirr ?? ""
      ])
    ];
    appendSheet(wb, XLSX, registerName("持股總表"), holdingRows, 10, 24);
    const txRows = [
      [...TX_TEMPLATE_HEADERS],
      ...buildTransactionExportRows(data, stockMap)
    ];
    appendSheet(wb, XLSX, registerName("交易明細"), txRows, 10, 22);
    const dtRows = [
      [...DT_TEMPLATE_HEADERS],
      ...(data.dayTrades || []).map((d) => [
        d.date || "",
        d.code || "",
        d.name || "",
        d.netPnl ?? 0,
        d.linkedToLedger ? "是" : "否",
        d.note || ""
      ])
    ];
    appendSheet(wb, XLSX, registerName("當沖紀錄"), dtRows, 10, 32);
    const snapRows = [
      ["快照日期", "總資產淨值", "期間變動", "來源"],
      ...navSnapshots.map((sn) => [
        sn.date || "",
        sn.totalNav ?? "",
        sn.weeklyDelta ?? "",
        sn.source || ""
      ])
    ];
    appendSheet(wb, XLSX, registerName("淨值快照"), snapRows, 12, 20);
    const noteRows = buildNotesExportRows(ds);
    if (noteRows.length > 0 || ds.scope === "all") {
      appendSheet(wb, XLSX, registerName("研究筆記"), [[...NOTES_CSV_HEADERS], ...noteRows], 12, 48);
    }
    const holdingSet = new Set((s.stockMetrics || []).filter((m) => (m.shares || 0) > 0 || (m.shortShares || 0) > 0).map((m) => normCode(m.code)));
    const watchRows = [
      ["股票代號", "股名", "是否持有", "目標價", "停損價", "筆記更新時間"],
      ...watchlist.map((rawCode) => {
        const code = normCode(rawCode);
        const st = stockMap.get(code) || {};
        const note = notes[code] || notes[code.toLowerCase()] || {};
        return [
          code,
          note.name || st.name || "",
          holdingSet.has(code) ? "是" : "否",
          note.targetPrice ?? "",
          note.stopLossPrice ?? "",
          extractNoteUpdatedAt(note)
        ];
      })
    ];
    appendSheet(wb, XLSX, registerName("自選清單"), watchRows, 12, 24);
    if (Array.isArray(annualStats) && annualStats.length > 0) {
      const yrRows = [
        ["年度", "基準日", "年末總淨值", "扣除餘款與增資後獲利", "當年自有淨入金", "年度績效(淨值增減)", "年度純獲利增減", "年度報酬率", "當年實領股利"],
        ...annualStats.map((a) => [
          a.year,
          a.date,
          a.totalNav,
          a.netProfitAfterLoan,
          a.annualCapitalIn,
          a.annualNavDiff,
          a.annualProfitDiff,
          toFixedNum(a.annualReturnPct, 4),
          a.annualDividends
        ])
      ];
      appendSheet(wb, XLSX, registerName("年度統計"), yrRows, 12, 24);
    }
    const loans = data.loanConfig && Array.isArray(data.loanConfig.loans) ? data.loanConfig.loans : [];
    if (loans.length > 0) {
      const loanRows = [
        ["借款ID", "日期", "名稱", "核貸本金", "實拿現金", "結清舊借款ID", "備註"],
        ...loans.map((l) => [l.id || "", l.date || "", l.name || "", l.principal || 0, l.netCashIn ?? l.principal ?? 0, l.settledLoanId || "", l.note || ""])
      ];
      appendSheet(wb, XLSX, registerName("借款帳本"), loanRows, 12, 30);
    }
    const mps = Array.isArray(data.monthlyPayments) ? data.monthlyPayments : [];
    if (mps.length > 0) {
      const mpRows = [
        ["日期", "借款ID", "金額", "餘額"],
        ...mps.map((m) => [m.date || "", m.loanId || "", m.amount ?? 0, m.balance ?? ""])
      ];
      appendSheet(wb, XLSX, registerName("每月繳款"), mpRows, 12, 22);
    }
    const cfs = Array.isArray(data.capitalFlows) ? data.capitalFlows : [];
    if (cfs.length > 0) {
      const cfRows = [
        ["日期", "類型", "金額", "備註"],
        ...cfs.map((c) => [c.date || "", c.type || "", c.amount ?? 0, c.note || ""])
      ];
      appendSheet(wb, XLSX, registerName("資金進出"), cfRows, 12, 30);
    }
    const manFinRows = [];
    for (const [code, list] of Object.entries(ds.manualFinancials || {})) {
      if (!Array.isArray(list)) continue;
      for (const r of list) {
        if (!r || typeof r !== "object") continue;
        manFinRows.push([
          normCode(code),
          stockMap.get(normCode(code))?.name || "",
          r.period || "",
          r.eps ?? "",
          r.grossMargin ?? "",
          r.opMargin ?? "",
          r.netMargin ?? "",
          r.roe ?? "",
          r.revenue ?? "",
          r.note || ""
        ]);
      }
    }
    if (manFinRows.length > 0) {
      appendSheet(
        wb,
        XLSX,
        registerName("手動季報"),
        [["股票代號", "股名", "季別", "EPS", "毛利率", "營益率", "淨利率", "ROE", "營收", "備註"], ...manFinRows],
        10,
        28
      );
    }
    const etfRows = [];
    if (data.etfHoldings && typeof data.etfHoldings === "object" && !Array.isArray(data.etfHoldings)) {
      for (const [etfCode, entry] of Object.entries(data.etfHoldings)) {
        const items = Array.isArray(entry) ? entry : Array.isArray(entry?.holdings) ? entry.holdings : [];
        const updatedAt = !Array.isArray(entry) ? entry?.updatedAt || "" : "";
        for (const h of items) {
          if (!h || typeof h !== "object") continue;
          etfRows.push([
            normCode(etfCode),
            stockMap.get(normCode(etfCode))?.name || "",
            h.code || "",
            h.name || "",
            h.weight ?? "",
            h.shares ?? "",
            updatedAt
          ]);
        }
      }
    }
    if (etfRows.length > 0) {
      appendSheet(
        wb,
        XLSX,
        registerName("ETF成分透視"),
        [["ETF代號", "ETF名稱", "成分股代號", "成分股名稱", "權重", "股數", "更新時間"], ...etfRows],
        10,
        24
      );
    }
    if (opts.includePerStockSheets !== false) {
      const perStockHeader = [
        "日期",
        "類型",
        "價格",
        "股數",
        "折扣前手續費",
        "折扣後手續費",
        "證交稅",
        "融資金額",
        "融券保證金",
        "融券擔保品",
        "借券費",
        "利息",
        "配息",
        "所得稅",
        "匯款手續費",
        "淨現金流"
      ];
      for (const st of data.stocks || []) {
        const rawName = `${st.code || ""}${st.name || ""}`.replace(/[\\/?*\[\]:]/g, "").trim();
        const sName = registerName(rawName || st.code || "Stock");
        const txs = (data.transactions || []).filter((t) => normCode(t.code) === normCode(st.code)).sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
        const rows = [
          perStockHeader,
          ...txs.map((t) => [
            t.date || "",
            t.type || "",
            t.price || "",
            t.shares || "",
            t.feeBefore || "",
            t.fee || "",
            t.tax || "",
            t.marginLoan || "",
            t.shortMargin || "",
            t.shortCollateral || "",
            t.borrowFee || "",
            t.interest || "",
            t.dividend || "",
            t.incomeTax || "",
            t.wireFee || "",
            t.netCashflow ?? ""
          ])
        ];
        appendSheet(wb, XLSX, sName, rows, 10, 20);
      }
    }
    return wb;
  }
  function exportVaultSpreadsheet(format = "xlsx", opts = {}) {
    const v = getVault();
    if (!v) throw new Error("請先解鎖金庫");
    const XLSX = globalThis.XLSX;
    if (typeof XLSX === "undefined") {
      throw new Error("SheetJS 元件未載入，無法匯出試算表檔");
    }
    const normFmt = String(format || "xlsx").toLowerCase() === "ods" ? "ods" : "xlsx";
    const wb = buildPortfolioWorkbook(opts);
    const filename = `台股帳務與研究筆記_${todayLocalISO()}.${normFmt}`;
    if (normFmt === "ods") {
      XLSX.writeFile(wb, filename, { bookType: "ods" });
    } else {
      XLSX.writeFile(wb, filename);
    }
    if ((!opts.scope || opts.scope === "all") && typeof v.markBackupCompleted === "function") {
      v.markBackupCompleted(normFmt === "ods" ? "完整帳務與研究筆記 ODS 匯出" : "完整帳務與研究筆記 Excel 匯出");
    }
    return { filename, format: normFmt, sheetCount: wb.SheetNames.length };
  }
  function exportVaultJsonBackup(opts = {}) {
    const v = getVault();
    if (!v) throw new Error("請先解鎖金庫");
    const summary = readVaultPortfolioSummary();
    const filteredData = filterPortfolioData(summary.data || {}, opts);
    const scope = opts.scope || "all";
    const codeSet = scope === "codes" ? parseCodeFilter(opts.codes) : null;
    const notes = scope === "all" ? summary.notes : scope === "codes" ? filterRecordByCodes(summary.notes, codeSet) : {};
    const manualFinancials = scope === "all" ? summary.manualFinancials : scope === "codes" ? filterRecordByCodes(summary.manualFinancials, codeSet) : {};
    const watchlist = scope === "all" ? summary.watchlist : scope === "codes" ? filterWatchlistByCodes(summary.watchlist, codeSet) : [];
    const payload = {
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      format: "twstock_full_v2",
      appVersion: APP_VERSION,
      scope,
      privacyNote: "純本機個人加密金庫匯出之資料備份，不包含任何 API 金鑰與暫存快取，絕不經由伺服器上傳。",
      data: filteredData,
      notes,
      manualFinancials,
      watchlist
    };
    const suffix = scope === "all" ? "" : `_${scope}`;
    const filename = `台股完整資料備份${suffix}_${todayLocalISO()}.json`;
    triggerBlobDownload(filename, JSON.stringify(payload, null, 2), "application/json;charset=utf-8");
    if (scope === "all" && typeof v.markBackupCompleted === "function") {
      v.markBackupCompleted("完整資料 JSON 備份");
    }
    return {
      filename,
      stocksCount: Array.isArray(filteredData.stocks) ? filteredData.stocks.length : 0,
      txCount: Array.isArray(filteredData.transactions) ? filteredData.transactions.length : 0
    };
  }
  function exportVaultTransactionsCsv(opts = {}) {
    const v = getVault();
    if (!v) throw new Error("請先解鎖金庫");
    const summary = readVaultPortfolioSummary();
    const filteredData = filterPortfolioData(summary.data || {}, opts);
    const stockMap = new Map((filteredData.stocks || []).map((st) => [normCode(st.code), st]));
    const rows = buildTransactionExportRows(filteredData, stockMap);
    const csvContent = buildCsvWithBom([...TX_TEMPLATE_HEADERS], rows);
    const filename = `台股交易明細匯出_${todayLocalISO()}.csv`;
    triggerBlobDownload(filename, csvContent, "text/csv;charset=utf-8");
    return { filename, txCount: rows.length };
  }
  var MAX_RESTORE_FILE_BYTES = 15 * 1024 * 1024;

  // src/portfolio/storage.js
  var STORAGE_KEY = "tw_stock_portfolio_v1";
  var LEGACY_VERSION_KEY = "tw_stock_versions_v1";
  var HIST_PRICE_CACHE_KEY2 = "tw_stock_hist_price_cache_v1";
  var VALID_STOCK_CODE_RE2 = /^[0-9A-Z._-]{1,12}$/;
  var VALID_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  var ALLOWED_UI_PREFS = [
    "costMethod",
    "theme",
    "navRange",
    "showDrawdown",
    "allocMode",
    "rankScope",
    "realizedPeriod",
    "holdingOnly",
    "dtTrendPeriod"
  ];
  var MAX_JSON_UPLOAD_BYTES = 15 * 1024 * 1024;
  function safeJsonReviver2(key, value) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return void 0;
    return value;
  }
  function isValidCode(code) {
    return VALID_STOCK_CODE_RE2.test(String(code || "").trim().toUpperCase());
  }
  function isValidIso(dateStr) {
    return VALID_ISO_DATE_RE.test(String(dateStr || "").trim());
  }
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }
  function createStorageManager(ctx2) {
    function readVaultJsonSafe(key, fallback) {
      try {
        const Vault = ctx2.getVault();
        const raw = Vault && Vault.isUnlocked() ? Vault.getItem(key) : null;
        return raw ? JSON.parse(raw) : fallback;
      } catch (_) {
        return fallback;
      }
    }
    function writeVaultJsonSafe(key, val) {
      try {
        const Vault = ctx2.getVault();
        if (Vault && Vault.isUnlocked()) Vault.setItem(key, JSON.stringify(val));
      } catch (_) {
      }
    }
    function saveState(triggerAction = null, _unusedDetail = null, opts = {}) {
      const Vault = ctx2.getVault();
      const uiState2 = ctx2.uiState;
      const appData2 = ctx2.getAppData();
      const effectiveOpts = triggerAction && typeof triggerAction === "object" ? triggerAction : _unusedDetail && typeof _unusedDetail === "object" ? _unusedDetail : opts || {};
      const actionLabel = typeof triggerAction === "string" ? triggerAction : null;
      try {
        const payload = {
          version: APP_VERSION,
          savedAt: (/* @__PURE__ */ new Date()).toISOString(),
          uiPrefs: {
            costMethod: uiState2.costMethod,
            theme: uiState2.theme,
            navRange: uiState2.navRange,
            showDrawdown: uiState2.showDrawdown,
            allocMode: uiState2.allocMode,
            rankScope: uiState2.rankScope,
            realizedPeriod: uiState2.realizedPeriod,
            holdingOnly: uiState2.holdingOnly,
            dtTrendPeriod: uiState2.dtTrendPeriod
          },
          data: appData2
        };
        Vault.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (_) {
        ctx2.showToast("加密金庫儲存空間不足，請改用外部 .vault.enc 檔或匯出 JSON 備份。", "warn");
      }
      if (!effectiveOpts.skipBackfillTrigger && actionLabel && !["更新股價並快照", "更新收盤價", "記錄今日淨值快照", "自動回補歷史每日淨值"].includes(actionLabel)) {
        ctx2.scheduleAutoHistBackfill("ledger_change");
      }
    }
    function ensureNormalizedData(dataObj) {
      if (!dataObj || typeof dataObj !== "object") return deepClone(globalThis.INITIAL_PORTFOLIO_DATA || {});
      if (!Array.isArray(dataObj.stocks)) dataObj.stocks = [];
      if (!Array.isArray(dataObj.transactions)) dataObj.transactions = [];
      if (!Array.isArray(dataObj.dayTrades)) dataObj.dayTrades = [];
      if (!Array.isArray(dataObj.monthlyPayments)) dataObj.monthlyPayments = [];
      if (!Array.isArray(dataObj.navSnapshots)) dataObj.navSnapshots = [];
      if (!Array.isArray(dataObj.capitalFlows)) {
        dataObj.capitalFlows = deepClone(globalThis.INITIAL_PORTFOLIO_DATA && globalThis.INITIAL_PORTFOLIO_DATA.capitalFlows || []);
      }
      if (!dataObj.etfHoldings || typeof dataObj.etfHoldings !== "object" || Array.isArray(dataObj.etfHoldings)) {
        dataObj.etfHoldings = {};
      }
      if (!dataObj.loanConfig || typeof dataObj.loanConfig !== "object") {
        dataObj.loanConfig = { bankDisbursement: 0, loans: [] };
      }
      if (!Array.isArray(dataObj.loanConfig.loans)) {
        const legacyDisb = Number(dataObj.loanConfig.bankDisbursement) || 0;
        dataObj.loanConfig.loans = legacyDisb > 0 ? [{
          id: "loan-legacy",
          date: "",
          name: "初始銀行借款",
          principal: legacyDisb,
          netCashIn: legacyDisb,
          settledLoanId: null,
          note: ""
        }] : [];
      }
      return dataObj;
    }
    function loadState() {
      const Vault = ctx2.getVault();
      const uiState2 = ctx2.uiState;
      try {
        if (Vault && Vault.isUnlocked() && Vault.getItem(LEGACY_VERSION_KEY) !== null) {
          Vault.removeItem(LEGACY_VERSION_KEY);
        }
      } catch (_) {
      }
      const raw = Vault.getItem(STORAGE_KEY);
      if (raw) {
        try {
          const parsed = JSON.parse(raw, safeJsonReviver2);
          if (parsed && parsed.data && Array.isArray(parsed.data.stocks)) {
            const loadedData = ensureNormalizedData(parsed.data);
            ctx2.setAppData(loadedData);
            if (parsed.uiPrefs && typeof parsed.uiPrefs === "object" && !Array.isArray(parsed.uiPrefs)) {
              for (const k of ALLOWED_UI_PREFS) {
                if (Object.prototype.hasOwnProperty.call(parsed.uiPrefs, k)) {
                  uiState2[k] = parsed.uiPrefs[k];
                }
              }
            }
            const initStocksMap = new Map(
              (globalThis.INITIAL_PORTFOLIO_DATA && globalThis.INITIAL_PORTFOLIO_DATA.stocks || []).map((s) => [s.code, s])
            );
            for (const st of loadedData.stocks) {
              const initSt = initStocksMap.get(st.code);
              if (!st.dividendInfo) {
                st.dividendInfo = initSt && initSt.dividendInfo ? deepClone(initSt.dividendInfo) : {
                  frequency: st.category === "ETF" ? "季配/半年配" : "年配",
                  nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: "待公告", note: "" },
                  history: [],
                  updatedAt: todayLocalISO()
                };
              } else if ((!st.dividendInfo.history || st.dividendInfo.history.length === 0) && initSt && initSt.dividendInfo && initSt.dividendInfo.history.length > 0) {
                st.dividendInfo = deepClone(initSt.dividendInfo);
              }
              if (!st.financialReports) {
                st.financialReports = initSt && initSt.financialReports ? deepClone(initSt.financialReports) : { quarterly: [], annual: [], aiAnalysis: { summary: "", model: "", updatedAt: "" }, updatedAt: todayLocalISO() };
              } else if ((!st.financialReports.quarterly || st.financialReports.quarterly.length === 0) && initSt && initSt.financialReports && initSt.financialReports.quarterly.length > 0) {
                st.financialReports.quarterly = deepClone(initSt.financialReports.quarterly);
                st.financialReports.annual = deepClone(initSt.financialReports.annual || []);
              }
            }
            return;
          }
        } catch (_) {
        }
      }
      const initData = ensureNormalizedData(deepClone(globalThis.INITIAL_PORTFOLIO_DATA));
      ctx2.setAppData(initData);
      saveState(null, null, { skipBackfillTrigger: true });
    }
    function upsertTodayNavSnapshotData(source = "auto_price") {
      const appData2 = ctx2.getAppData();
      const today = todayLocalISO();
      const s = calcPortfolioSummary(appData2, ctx2.uiState.costMethod, today);
      const existingIdx = appData2.navSnapshots.findIndex((x) => x.date === today);
      const prev = existingIdx > 0 ? appData2.navSnapshots[existingIdx - 1] : existingIdx === 0 ? null : appData2.navSnapshots[appData2.navSnapshots.length - 1] || null;
      const weeklyDelta = prev ? Math.round((s.totalNav - prev.totalNav) * 100) / 100 : 0;
      const snap = {
        date: today,
        totalNav: Math.round(s.totalNav * 100) / 100,
        loanBalance: Math.round(s.latestLoanBalance * 100) / 100,
        netProfit: Math.round(s.netProfitAfterLoan * 100) / 100,
        weeklyDelta,
        source
      };
      if (existingIdx !== -1) appData2.navSnapshots[existingIdx] = snap;
      else appData2.navSnapshots.push(snap);
      appData2.navSnapshots.sort((a, b) => a.date < b.date ? -1 : 1);
      return { snap, today, existed: existingIdx !== -1, summary: s };
    }
    function recordTodayNavSnapshot() {
      const { fmtInt: fmtInt2 } = ctx2;
      const { snap, today } = upsertTodayNavSnapshotData("manual");
      saveState("記錄今日淨值快照");
      ctx2.recomputeAndRenderAll();
      document.getElementById("backupDropdown")?.classList.add("hidden");
      ctx2.showToast(`已記錄 ${today} 淨值快照（$${fmtInt2(snap.totalNav)}）！`, "success");
    }
    function clearPortfolioHistory(scopes = {}) {
      const appData2 = ctx2.getAppData();
      const Vault = ctx2.getVault();
      const clearStocksAndTx = scopes.stocksAndTx !== false;
      const clearSnapshots = scopes.snapshots !== false;
      const clearDayTrades = Boolean(scopes.dayTrades);
      const clearLoansAndFlows = Boolean(scopes.loansAndFlows);
      const clearedParts = [];
      if (clearStocksAndTx) {
        appData2.stocks = [];
        appData2.transactions = [];
        clearedParts.push("股票庫存與買賣配息明細");
      }
      if (clearSnapshots) {
        appData2.navSnapshots = [];
        delete appData2.histFillMeta;
        try {
          if (Vault && Vault.isUnlocked() && Vault.removeItem) {
            Vault.removeItem(HIST_PRICE_CACHE_KEY2);
          }
        } catch (_) {
        }
        clearedParts.push("淨值快照與歷史股價快取");
      }
      if (clearDayTrades) {
        appData2.dayTrades = [];
        clearedParts.push("當沖戰績紀錄");
      }
      if (clearLoansAndFlows) {
        appData2.loanConfig = { bankDisbursement: 0, loans: [] };
        appData2.monthlyPayments = [];
        appData2.capitalFlows = [];
        clearedParts.push("借款帳本／繳款／資金進出");
      }
      if (ctx2.drawer && typeof ctx2.drawer.closeDrawer === "function") {
        ctx2.drawer.closeDrawer();
      }
      saveState(null, null, { skipBackfillTrigger: true });
      ctx2.recomputeAndRenderAll();
      return clearedParts;
    }
    function exportJsonBackup(opts = {}) {
      try {
        exportVaultJsonBackup(opts);
        ctx2.showToast("已匯出完整資料 JSON（含帳務＋研究筆記＋手動季報＋自選股）！", "success");
      } catch (err) {
        ctx2.showToast(`匯出失敗：${err.message}`, "error");
      }
    }
    async function handleImportJsonFile(e) {
      const file = e.target.files[0];
      if (!file) return;
      if (file.size > MAX_JSON_UPLOAD_BYTES) {
        ctx2.showToast("匯入失敗：JSON 檔案超過 15 MB 上限", "error");
        e.target.value = "";
        return;
      }
      try {
        const parsed = JSON.parse(await file.text(), safeJsonReviver2);
        const nextData = parsed.data || parsed;
        if (!nextData || !Array.isArray(nextData.stocks) || !Array.isArray(nextData.transactions)) {
          throw new Error("JSON 格式不符");
        }
        nextData.stocks = nextData.stocks.filter((s) => s && isValidCode(s.code));
        nextData.transactions = nextData.transactions.filter(
          (t) => t && isValidCode(t.code) && (!t.date || isValidIso(t.date))
        );
        if (Array.isArray(nextData.dayTrades)) {
          nextData.dayTrades = nextData.dayTrades.filter(
            (d) => d && (!d.code || isValidCode(d.code)) && (!d.date || isValidIso(d.date))
          );
        }
        ctx2.setAppData(ensureNormalizedData(nextData));
        if (parsed.notes && typeof parsed.notes === "object" && !Array.isArray(parsed.notes)) {
          writeVaultJsonSafe("tw_stock_analysis_notes_v1", parsed.notes);
        }
        if (parsed.manualFinancials && typeof parsed.manualFinancials === "object" && !Array.isArray(parsed.manualFinancials)) {
          writeVaultJsonSafe("tw_stock_analysis_manual_fin_v1", parsed.manualFinancials);
        }
        if (Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0) {
          writeVaultJsonSafe("tw_stock_analysis_watchlist_v1", parsed.watchlist);
        }
        saveState("匯入完整 JSON 還原", null, { skipBackfillTrigger: true });
        ctx2.recomputeAndRenderAll();
        ctx2.showToast("完整資料 JSON 還原成功（含帳務、研究筆記與自選設定）！", "success");
        if (typeof ctx2.syncAfterLedgerChange === "function") {
          void ctx2.syncAfterLedgerChange({ reason: "json_import", forceSnapshot: true, warnOnFail: true });
        }
      } catch (err) {
        ctx2.showToast(`匯入失敗：${err.message}`, "error");
      }
      e.target.value = "";
    }
    function resetToInitialData() {
      if (!confirm("確定重置為初始資料嗎？建議先匯出 JSON 備份。")) return;
      ctx2.setAppData(ensureNormalizedData(deepClone(globalThis.INITIAL_PORTFOLIO_DATA)));
      saveState("重置為初始資料");
      ctx2.recomputeAndRenderAll();
      ctx2.showToast("已重置為初始資料", "info");
    }
    function exportExcelWorkbook(opts = {}) {
      try {
        const mergedOpts = { costMethod: ctx2.uiState.costMethod, ...opts };
        const res = exportVaultSpreadsheet("xlsx", mergedOpts);
        ctx2.showToast(`已匯出 Excel（${res.filename}，共 ${res.sheetCount} 張工作表）！`, "success");
      } catch (err) {
        ctx2.showToast(`匯出失敗：${err.message}`, "error");
      }
    }
    function exportTransactionsCsv(opts = {}) {
      try {
        const res = exportVaultTransactionsCsv(opts);
        ctx2.showToast(`已匯出交易明細 CSV（${res.txCount} 筆，含 UTF-8 BOM 防亂碼）！`, "success");
      } catch (err) {
        ctx2.showToast(`匯出失敗：${err.message}`, "error");
      }
    }
    return {
      readVaultJsonSafe,
      writeVaultJsonSafe,
      saveState,
      loadState,
      ensureNormalizedData,
      upsertTodayNavSnapshotData,
      recordTodayNavSnapshot,
      clearPortfolioHistory,
      exportJsonBackup,
      handleImportJsonFile,
      resetToInitialData,
      exportExcelWorkbook,
      exportTransactionsCsv
    };
  }

  // src/shared/ui_prefs.js
  var UI_PREFS_STORAGE_KEY = "tw_stock_ui_prefs_v1";
  var DEFAULT_UI_PREFS = Object.freeze({
    theme: "dark",
    colorScheme: "tw",
    density: "comfortable",
    fontScale: "md"
  });
  var VALID_THEMES = /* @__PURE__ */ new Set(["dark", "light"]);
  var VALID_COLOR_SCHEMES = /* @__PURE__ */ new Set(["tw", "intl"]);
  var VALID_DENSITIES = /* @__PURE__ */ new Set(["compact", "comfortable", "spacious"]);
  var VALID_FONT_SCALES = /* @__PURE__ */ new Set(["sm", "md", "lg"]);
  function normalizeUiPrefs(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      theme: VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_UI_PREFS.theme,
      colorScheme: VALID_COLOR_SCHEMES.has(src.colorScheme) ? src.colorScheme : DEFAULT_UI_PREFS.colorScheme,
      density: VALID_DENSITIES.has(src.density) ? src.density : DEFAULT_UI_PREFS.density,
      fontScale: VALID_FONT_SCALES.has(src.fontScale) ? src.fontScale : DEFAULT_UI_PREFS.fontScale
    };
  }
  function getPrefsStorage() {
    const demo = globalThis.TWStockDemo;
    if (demo && typeof demo.isActive === "function" && demo.isActive()) {
      return {
        storage: globalThis.sessionStorage,
        key: demo.DEMO_UI_PREFS_KEY || "twstock_demo_ui_prefs_v1"
      };
    }
    return {
      storage: globalThis.localStorage,
      key: UI_PREFS_STORAGE_KEY
    };
  }
  function getUiPrefs() {
    try {
      const { storage: storage2, key } = getPrefsStorage();
      if (!storage2) return { ...DEFAULT_UI_PREFS };
      const raw = storage2.getItem(key);
      if (!raw) return { ...DEFAULT_UI_PREFS };
      return normalizeUiPrefs(JSON.parse(raw));
    } catch (_) {
      return { ...DEFAULT_UI_PREFS };
    }
  }
  function applyUiPrefsToDocument(prefs) {
    const normalized = normalizeUiPrefs(prefs);
    if (typeof document !== "undefined" && document.documentElement) {
      const root = document.documentElement;
      root.classList.toggle("dark", normalized.theme === "dark");
      root.dataset.theme = normalized.theme;
      root.dataset.colorScheme = normalized.colorScheme;
      root.dataset.density = normalized.density;
      root.dataset.fontScale = normalized.fontScale;
    }
    return normalized;
  }
  function emitUiPrefsChange(prefs) {
    try {
      if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
        window.dispatchEvent(
          new CustomEvent("twstock-ui-prefs-change", { detail: { ...prefs } })
        );
      }
    } catch (_) {
    }
  }
  function saveUiPrefs(patch) {
    const current = getUiPrefs();
    const next = normalizeUiPrefs({ ...current, ...patch || {} });
    try {
      const { storage: storage2, key } = getPrefsStorage();
      if (storage2) {
        storage2.setItem(key, JSON.stringify(next));
      }
    } catch (_) {
    }
    applyUiPrefsToDocument(next);
    emitUiPrefsChange(next);
    return next;
  }
  function getRiseFallColors(prefs) {
    const p = normalizeUiPrefs(prefs || getUiPrefs());
    const isDark = p.theme === "dark";
    const twRise = isDark ? "#f43f5e" : "#e11d48";
    const twFall = isDark ? "#10b981" : "#059669";
    const twRiseAlpha = isDark ? "rgba(244,63,94,0.65)" : "rgba(225,29,72,0.58)";
    const twFallAlpha = isDark ? "rgba(16,185,129,0.65)" : "rgba(5,150,105,0.58)";
    if (p.colorScheme === "intl") {
      return {
        rise: twFall,
        fall: twRise,
        riseAlpha: twFallAlpha,
        fallAlpha: twRiseAlpha,
        riseLabel: "綠漲",
        fallLabel: "紅跌"
      };
    }
    return {
      rise: twRise,
      fall: twFall,
      riseAlpha: twRiseAlpha,
      fallAlpha: twFallAlpha,
      riseLabel: "紅漲",
      fallLabel: "綠跌"
    };
  }
  var storageSyncBound = false;
  function onUiPrefsChange(fn) {
    if (typeof fn !== "function" || typeof window === "undefined") return () => {
    };
    const handler = (ev) => {
      const next = ev && ev.detail ? normalizeUiPrefs(ev.detail) : getUiPrefs();
      fn(next);
    };
    window.addEventListener("twstock-ui-prefs-change", handler);
    if (!storageSyncBound) {
      storageSyncBound = true;
      window.addEventListener("storage", (ev) => {
        if (ev && ev.key === UI_PREFS_STORAGE_KEY) {
          const next = getUiPrefs();
          applyUiPrefsToDocument(next);
          emitUiPrefsChange(next);
        }
      });
    }
    return () => {
      window.removeEventListener("twstock-ui-prefs-change", handler);
    };
  }

  // src/shared/guide_tour.js
  function renderGuideBadgeHtml(key, label = "查看此項目計算方式") {
    return `<button type="button" class="tw-guide-badge" data-guide-badge="${escapeHtml(key)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">i</button>`;
  }
  function getDockSafeBottom() {
    try {
      const raw = getComputedStyle(document.documentElement).getPropertyValue("--dock-height");
      const h = parseFloat(raw);
      if (Number.isFinite(h) && h > 0) return Math.ceil(h) + 28;
    } catch (_) {
    }
    return 96;
  }
  function createPageGuideController(config = {}) {
    const getFormulaEntry = typeof config.getFormulaEntry === "function" ? config.getFormulaEntry : () => null;
    const steps = Array.isArray(config.steps) ? config.steps : [];
    const onStop = typeof config.onStop === "function" ? config.onStop : null;
    const toggleBtnId = config.toggleBtnId || "btnToggleGuideMode";
    const tourBtnId = config.tourBtnId || "btnStartPageTour";
    let guideModeOn = false;
    let activePopoverKey = "";
    let tourRunning = false;
    let tourIdx = -1;
    let tourTransitionId = 0;
    let popoverEl = null;
    let backdropEl = null;
    let highlightEl = null;
    let cardEl = null;
    function ensurePopover() {
      if (popoverEl && document.body.contains(popoverEl)) return popoverEl;
      popoverEl = document.createElement("div");
      popoverEl.id = "twGuideFormulaPopover";
      popoverEl.className = "tw-guide-popover hidden";
      popoverEl.setAttribute("role", "dialog");
      popoverEl.setAttribute("aria-live", "polite");
      document.body.appendChild(popoverEl);
      return popoverEl;
    }
    function hidePopover() {
      if (popoverEl) popoverEl.classList.add("hidden");
      activePopoverKey = "";
    }
    function showPopoverForButton(btn) {
      if (!btn) return;
      const key = String(btn.dataset.guideBadge || "").trim();
      if (!key) return;
      if (activePopoverKey === key && popoverEl && !popoverEl.classList.contains("hidden")) {
        hidePopover();
        return;
      }
      const entry = getFormulaEntry(key);
      if (!entry) return;
      const pop = ensurePopover();
      const lines = Array.isArray(entry.formulaLines) ? entry.formulaLines : [];
      const mathBlockHtml = entry.formulaMathHtml ? `<div class="tw-guide-math-box">${entry.formulaMathHtml}</div>` : "";
      const formulaHtml = mathBlockHtml || lines.length ? `<div class="tw-guide-formula-box">${mathBlockHtml}${lines.map((line) => `<div class="tw-guide-formula-line">${escapeHtml(line)}</div>`).join("")}</div>` : "";
      const tipHtml = entry.tip ? `<div class="tw-guide-tip">💡 ${escapeHtml(entry.tip)}</div>` : "";
      pop.innerHTML = `<div class="tw-guide-popover-head"><div class="tw-guide-popover-title">${escapeHtml(entry.title || "計算說明")}</div><button type="button" class="tw-guide-close-btn" data-guide-close="1" aria-label="關閉說明">✕</button></div><div class="tw-guide-popover-summary">${escapeHtml(entry.summary || "")}</div>` + formulaHtml + tipHtml;
      pop.classList.remove("hidden");
      activePopoverKey = key;
      pop.querySelector("[data-guide-close]")?.addEventListener("click", (e) => {
        e.stopPropagation();
        hidePopover();
      });
      const rect = btn.getBoundingClientRect();
      const popW = pop.offsetWidth || 320;
      const popH = pop.offsetHeight || 160;
      const pad = 12;
      const safeBottom = getDockSafeBottom();
      const maxY = Math.max(pad, window.innerHeight - safeBottom - popH);
      let left = rect.left + rect.width / 2 - popW / 2;
      left = Math.max(pad, Math.min(window.innerWidth - popW - pad, left));
      let top = rect.bottom + 10;
      if (top > maxY) {
        top = rect.top - popH - 10;
      }
      top = Math.max(pad, Math.min(maxY, top));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }
    function syncToggleBtnUi() {
      const btn = document.getElementById(toggleBtnId);
      if (!btn) return;
      btn.classList.toggle("is-active", guideModeOn);
      btn.setAttribute("aria-pressed", guideModeOn ? "true" : "false");
      btn.textContent = guideModeOn ? "ⓘ 引導中" : "ⓘ 引導";
    }
    function toggleGuideMode(forceState) {
      guideModeOn = typeof forceState === "boolean" ? forceState : !guideModeOn;
      document.documentElement.classList.toggle("guide-mode-on", guideModeOn);
      syncToggleBtnUi();
      if (!guideModeOn) hidePopover();
      return guideModeOn;
    }
    function ensureTourDom() {
      if (!backdropEl || !document.body.contains(backdropEl)) {
        backdropEl = document.createElement("div");
        backdropEl.id = "twTourBackdrop";
        backdropEl.className = "tw-tour-backdrop hidden";
        document.body.appendChild(backdropEl);
      }
      if (!highlightEl || !document.body.contains(highlightEl)) {
        highlightEl = document.createElement("div");
        highlightEl.id = "twTourHighlight";
        highlightEl.className = "tw-tour-highlight hidden";
        document.body.appendChild(highlightEl);
      }
      if (!cardEl || !document.body.contains(cardEl)) {
        cardEl = document.createElement("div");
        cardEl.id = "twTourCard";
        cardEl.className = "tw-tour-card hidden";
        cardEl.setAttribute("role", "dialog");
        cardEl.setAttribute("aria-modal", "true");
        document.body.appendChild(cardEl);
      }
    }
    function isElementVisible(el) {
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      const st = getComputedStyle(el);
      return st.display !== "none" && st.visibility !== "hidden" && st.opacity !== "0";
    }
    function positionTourElements(targetEl) {
      if (!tourRunning || !targetEl || !highlightEl || !cardEl) return;
      const rect = targetEl.getBoundingClientRect();
      const pad = 6;
      const hlLeft = Math.max(4, rect.left - pad);
      const hlTop = Math.max(4, rect.top - pad);
      const hlRight = Math.min(window.innerWidth - 4, rect.right + pad);
      const hlBottom = Math.min(window.innerHeight - 4, rect.bottom + pad);
      const hlW = Math.max(24, hlRight - hlLeft);
      const hlH = Math.max(24, hlBottom - hlTop);
      highlightEl.style.left = `${Math.round(hlLeft)}px`;
      highlightEl.style.top = `${Math.round(hlTop)}px`;
      highlightEl.style.width = `${Math.round(hlW)}px`;
      highlightEl.style.height = `${Math.round(hlH)}px`;
      const cardW = Math.min(360, window.innerWidth - 24);
      cardEl.style.width = `${cardW}px`;
      const cardH = cardEl.offsetHeight || 190;
      const safeBottom = getDockSafeBottom();
      const minY = 12;
      const maxY = Math.max(minY, window.innerHeight - safeBottom - cardH);
      let left = hlLeft + hlW / 2 - cardW / 2;
      left = Math.max(12, Math.min(window.innerWidth - cardW - 12, left));
      const spaceBelow = window.innerHeight - safeBottom - hlBottom - 14;
      const spaceAbove = hlTop - 14 - minY;
      let top;
      if (spaceBelow >= cardH) {
        top = hlBottom + 12;
      } else if (spaceAbove >= cardH) {
        top = hlTop - cardH - 12;
      } else {
        top = Math.round((window.innerHeight - safeBottom - cardH) / 2);
      }
      top = Math.max(minY, Math.min(maxY, top));
      cardEl.style.left = `${Math.round(left)}px`;
      cardEl.style.top = `${Math.round(top)}px`;
    }
    function stopTour() {
      if (tourIdx >= 0 && tourIdx < steps.length && typeof steps[tourIdx].afterHide === "function") {
        try {
          steps[tourIdx].afterHide();
        } catch (_) {
        }
      }
      if (onStop) {
        try {
          onStop();
        } catch (_) {
        }
      }
      tourTransitionId++;
      tourRunning = false;
      tourIdx = -1;
      backdropEl?.classList.add("hidden");
      highlightEl?.classList.add("hidden");
      cardEl?.classList.add("hidden");
    }
    function resolveCurrentTarget() {
      if (tourIdx < 0 || tourIdx >= steps.length) return null;
      const step = steps[tourIdx];
      const el = document.querySelector(step.selector);
      return el && isElementVisible(el) ? el : null;
    }
    async function renderTourStep(idx, dir = 1) {
      if (tourIdx >= 0 && tourIdx < steps.length && typeof steps[tourIdx].afterHide === "function") {
        try {
          steps[tourIdx].afterHide();
        } catch (_) {
        }
      }
      const myId = ++tourTransitionId;
      if (!steps.length) {
        stopTour();
        return;
      }
      let cur = idx;
      while (cur >= 0 && cur < steps.length) {
        const step = steps[cur];
        if (typeof step.beforeShow === "function") {
          try {
            await step.beforeShow();
          } catch (_) {
          }
        }
        await new Promise((r) => setTimeout(r, 120));
        if (myId !== tourTransitionId || !tourRunning) return;
        const targetEl = document.querySelector(step.selector);
        if (targetEl && isElementVisible(targetEl)) {
          tourIdx = cur;
          try {
            targetEl.scrollIntoView({ behavior: "auto", block: "center" });
          } catch (_) {
          }
          await new Promise((r) => setTimeout(r, 60));
          if (myId !== tourTransitionId || !tourRunning) return;
          ensureTourDom();
          backdropEl.classList.remove("hidden");
          highlightEl.classList.remove("hidden");
          cardEl.classList.remove("hidden");
          const isFirst = tourIdx === 0;
          const isLast = tourIdx === steps.length - 1;
          cardEl.innerHTML = `<div class="tw-tour-head"><span class="tw-tour-step-pill">步驟 ${tourIdx + 1} / ${steps.length}</span><button type="button" class="tw-guide-close-btn" data-tour-action="close" aria-label="結束導覽">✕</button></div><h3 class="tw-tour-title">${escapeHtml(step.title || "")}</h3><p class="tw-tour-body">${escapeHtml(step.body || "")}</p>` + (step.tip ? `<div class="tw-guide-tip">💡 ${escapeHtml(step.tip)}</div>` : "") + `<div class="tw-tour-actions"><button type="button" class="tw-tour-btn" data-tour-action="prev" ${isFirst ? "disabled" : ""}>← 上一步</button>` + (isLast ? '<button type="button" class="tw-tour-btn is-primary" data-tour-action="close">完成導覽</button>' : '<button type="button" class="tw-tour-btn is-primary" data-tour-action="next">下一步 →</button>') + "</div>";
          cardEl.querySelectorAll("[data-tour-action]").forEach((b) => {
            b.addEventListener("click", (e) => {
              e.stopPropagation();
              const act = b.dataset.tourAction;
              if (act === "close") stopTour();
              else if (act === "prev" && tourIdx > 0) renderTourStep(tourIdx - 1, -1);
              else if (act === "next") renderTourStep(tourIdx + 1, 1);
            });
          });
          positionTourElements(targetEl);
          return;
        }
        cur += dir >= 0 ? 1 : -1;
      }
      stopTour();
    }
    function startTour() {
      if (!steps.length) return false;
      hidePopover();
      ensureTourDom();
      tourRunning = true;
      renderTourStep(0, 1);
      return true;
    }
    function bindEvents2() {
      document.getElementById(toggleBtnId)?.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleGuideMode();
      });
      document.getElementById(tourBtnId)?.addEventListener("click", (e) => {
        e.stopPropagation();
        startTour();
      });
      document.addEventListener("click", (e) => {
        const badge = e.target.closest?.("[data-guide-badge]");
        if (badge) {
          e.preventDefault();
          e.stopPropagation();
          showPopoverForButton(badge);
          return;
        }
        if (popoverEl && !popoverEl.classList.contains("hidden") && !popoverEl.contains(e.target)) {
          hidePopover();
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          if (tourRunning) stopTour();
          else if (activePopoverKey) hidePopover();
          return;
        }
        if (!tourRunning) return;
        if (e.key === "ArrowRight" && tourIdx < steps.length - 1) {
          e.preventDefault();
          renderTourStep(tourIdx + 1, 1);
        } else if (e.key === "ArrowLeft" && tourIdx > 0) {
          e.preventDefault();
          renderTourStep(tourIdx - 1, -1);
        }
      });
      window.addEventListener("resize", () => {
        if (tourRunning) {
          const el = resolveCurrentTarget();
          if (el) positionTourElements(el);
        }
      });
      window.addEventListener(
        "scroll",
        () => {
          if (tourRunning) {
            const el = resolveCurrentTarget();
            if (el) positionTourElements(el);
          }
        },
        true
      );
    }
    bindEvents2();
    syncToggleBtnUi();
    const api = {
      start: startTour,
      stop: stopTour,
      toggleGuideMode,
      isGuideModeOn: () => guideModeOn,
      isTourRunning: () => tourRunning
    };
    globalThis.TWStock = globalThis.TWStock || {};
    globalThis.TWStock.Tour = api;
    return api;
  }

  // src/portfolio/etf_lookthrough.js
  function isEtfHoldingItem(item) {
    if (!item) return false;
    return isEtfCategory(item.category, item.code);
  }
  function normalizeHoldingRow(row) {
    if (!row) return null;
    const code = String(row.code || "").trim().toUpperCase();
    const weight = Number(row.weight);
    if (!code || !Number.isFinite(weight) || weight <= 0) return null;
    let name = String(row.name || "").trim();
    if (!name) {
      const hit = lookupStockByCode(code);
      name = hit ? hit.name : code;
    }
    return { code, name, weight: Math.round(weight * 1e3) / 1e3 };
  }
  function getEffectiveEtfHoldings(etfCode, customMap = {}) {
    const code = String(etfCode || "").trim().toUpperCase();
    if (!code) return null;
    const custom = customMap && typeof customMap === "object" ? customMap[code] : null;
    if (custom && Array.isArray(custom.holdings) && custom.holdings.length > 0) {
      const holdings = custom.holdings.map(normalizeHoldingRow).filter(Boolean);
      if (holdings.length > 0) {
        return {
          source: "custom",
          updatedAt: String(custom.updatedAt || ""),
          holdings
        };
      }
    }
    return null;
  }
  var SYMBOL_CODE_RE = /^(?:[0-9]{4,6}[A-Z]?|[A-Z]{1,5}(?:\.[A-Z]{1,2})?)$/;
  function parseWeightToken(token) {
    const raw = String(token || "").trim().replace(/,/g, "");
    if (!raw) return NaN;
    const hasPct = raw.endsWith("%");
    const numStr = hasPct ? raw.slice(0, -1).trim() : raw;
    if (!/^\d+(?:\.\d+)?$/.test(numStr)) return NaN;
    const val = parseFloat(numStr);
    if (!Number.isFinite(val) || val <= 0 || val > 100) return NaN;
    return val;
  }
  function splitRowTokens(line) {
    if (line.includes("	")) {
      return line.split("	").map((s) => s.trim()).filter(Boolean);
    }
    if (line.includes(",")) {
      return line.split(",").map((s) => s.trim().replace(/^"|"$/g, "")).filter(Boolean);
    }
    return line.split(/\s+/).map((s) => s.trim()).filter(Boolean);
  }
  function parseEtfHoldingsText(rawText) {
    const lines = String(rawText || "").replace(/\r/g, "").split("\n");
    const nonEmptyLines = lines.map((l) => l.trim()).filter(Boolean);
    const merged = /* @__PURE__ */ new Map();
    let skippedLines = 0;
    const NEXT_CODE_ROW_RE = /^(?:[0-9]{4,6}[A-Z]?|[A-Z]{1,5}(?:\.[A-Z]{1,2})?)[\t,\s]+/i;
    const HEADER_WORD_RE = /代號|代碼|成分股|標的|名稱|權重|持股比例|投資比例|股數|權值/;
    const US_STOP_WORDS_RE = /^(TW|OTC|ETF|ADR|KY|DR|USD|TWD|INC|LTD|CORP|PLC|CO|NV|SA|AG|SE)$/i;
    const CODE_STOP_WORDS_RE = /^(TW|OTC|ETF|USD|TWD|NO|CODE|NAME|QTY)$/i;
    const METRIC_CELL_RE = /^(?:[+-]?[\d,.]+%?|--|-|N\/A)$/i;
    const PCT_TOKEN_RE = /^\d+(?:\.\d+)?%$/;
    const isStandaloneCode = (s) => !s.includes("	") && !s.includes(",") && !/\s/.test(s) && SYMBOL_CODE_RE.test(s.toUpperCase()) && !CODE_STOP_WORDS_RE.test(s.toUpperCase());
    const isStandaloneName = (s) => !s.includes("	") && !s.includes(",") && !s.includes("%") && !/^[+\d,.%-]+$/.test(s) && !/[(（][A-Za-z0-9.]{1,8}[)）]/.test(s) && !HEADER_WORD_RE.test(s) && !SYMBOL_CODE_RE.test(s.toUpperCase()) && !splitRowTokens(s).some((t) => /^\d+(?:\.\d+)?$/.test(t.replace(/,/g, "")));
    const isNumericMetricsRow = (s) => {
      const toks = splitRowTokens(s);
      if (toks.length < 2) return false;
      if (!toks.every((t) => METRIC_CELL_RE.test(t))) return false;
      if (toks.some((t) => PCT_TOKEN_RE.test(t.replace(/,/g, "")))) return true;
      return toks.length >= 3 && toks.some((t) => Number.isFinite(parseWeightToken(t)));
    };
    const entries = [];
    for (let i = 0; i < nonEmptyLines.length; i++) {
      const cur = nonEmptyLines[i];
      const next = i + 1 < nonEmptyLines.length ? nonEmptyLines[i + 1] : "";
      const next2 = i + 2 < nonEmptyLines.length ? nonEmptyLines[i + 2] : "";
      if (next && next2 && isStandaloneName(cur) && isStandaloneCode(next) && isNumericMetricsRow(next2)) {
        entries.push({ line: next2, presetCode: next.toUpperCase(), presetName: cur });
        i += 2;
        continue;
      }
      if (next && isStandaloneCode(cur) && isNumericMetricsRow(next)) {
        entries.push({ line: next, presetCode: cur.toUpperCase(), presetName: "" });
        i += 1;
        continue;
      }
      if (next && isStandaloneName(cur) && NEXT_CODE_ROW_RE.test(next)) {
        entries.push({ line: next, presetCode: "", presetName: cur });
        i += 1;
        continue;
      }
      entries.push({ line: cur, presetCode: "", presetName: "" });
    }
    for (const entry of entries) {
      const { line, presetCode, presetName } = entry;
      if (!presetCode) {
        const parenMatch = /^(.+?)[(（]([A-Za-z0-9.]{1,8})[)）][\s,\t]+(\d+(?:\.\d+)?)\s*%?$/.exec(line);
        if (parenMatch) {
          const name2 = parenMatch[1].trim();
          const code2 = parenMatch[2].trim().toUpperCase();
          const weight2 = parseFloat(parenMatch[3]);
          if (SYMBOL_CODE_RE.test(code2) && Number.isFinite(weight2) && weight2 > 0 && weight2 <= 100) {
            const prev2 = merged.get(code2);
            if (prev2) prev2.weight = Math.round((prev2.weight + weight2) * 1e3) / 1e3;
            else merged.set(code2, { code: code2, name: name2 || code2, weight: Math.round(weight2 * 1e3) / 1e3 });
            continue;
          }
        }
      }
      const tokens = splitRowTokens(line);
      if (tokens.length < 2) {
        skippedLines++;
        continue;
      }
      if (!presetCode) {
        const joined = tokens.join(" ");
        const hasHeaderWord = HEADER_WORD_RE.test(joined);
        const hasPctToken = tokens.some((t) => PCT_TOKEN_RE.test(t.replace(/,/g, "")));
        if (hasHeaderWord && !hasPctToken) {
          skippedLines++;
          continue;
        }
      }
      let code = presetCode || "";
      let nameFromCell = presetCode ? presetName : "";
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
          if (cellNameUsCode && !/^\d+$/.test(cellNameUsCode[1].trim()) && !US_STOP_WORDS_RE.test(cellNameUsCode[2])) {
            nameFromCell = cellNameUsCode[1].trim();
            code = cellNameUsCode[2].toUpperCase();
            codeIdx = i;
            break;
          }
        }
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
      let weightIdx = -1;
      for (let i = tokens.length - 1; i >= 0; i--) {
        if (i === codeIdx) continue;
        if (PCT_TOKEN_RE.test(tokens[i].replace(/,/g, ""))) {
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
          const cleanTok = tokens[i].replace(/,/g, "");
          if (/^\d+$/.test(cleanTok) && parseInt(cleanTok, 10) > 100) continue;
          if (i === 0 && /^\d{1,2}$/.test(cleanTok) && tokens.length >= 3) continue;
          const w = parseWeightToken(tokens[i]);
          if (!Number.isFinite(w)) continue;
          if (cleanTok.includes(".")) {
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
      if (!name && codeIdx === 0 && presetName) {
        name = presetName;
      }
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
        prev.weight = Math.round((prev.weight + weight) * 1e3) / 1e3;
        if (prev.name === prev.code && name !== code) prev.name = name;
      } else {
        merged.set(code, { code, name, weight: Math.round(weight * 1e3) / 1e3 });
      }
    }
    const holdings = Array.from(merged.values()).sort((a, b) => b.weight - a.weight);
    const totalWeight = Math.round(holdings.reduce((s, h) => s + h.weight, 0) * 100) / 100;
    return { holdings, totalWeight, skippedLines };
  }
  function computeLookthroughExposure(holdings, customEtfHoldings = {}, threshold = 0.25) {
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
        otherResidualValue: 0
      };
    }
    const exposureMap = /* @__PURE__ */ new Map();
    const expandedEtfs = [];
    const unexpandedEtfs = [];
    let otherResidualValue = 0;
    const ensureEntry = (code, name) => {
      const key = String(code || "").trim().toUpperCase();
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
          isUnexpandedEtf: false
        });
      }
      return exposureMap.get(key);
    };
    for (const h of valid) {
      const mv = Number(h.marketValue) || 0;
      const code = String(h.code || "").trim().toUpperCase();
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
            pctOfTotal: val / totalStockValue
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
          count: etfInfo.holdings.length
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
    const entries = Array.from(exposureMap.values()).map((e) => ({
      ...e,
      pct: e.totalValue / totalStockValue,
      directPct: e.directValue / totalStockValue,
      etfPct: e.etfValue / totalStockValue,
      sources: e.sources.sort((a, b) => b.value - a.value)
    })).sort((a, b) => b.totalValue - a.totalValue);
    const heavyItems = entries.filter((e) => e.pct > threshold);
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
          isOther: false
        });
      } else {
        otherPieValue += e.totalValue;
      }
    });
    if (otherPieValue > 0.5) {
      pieItems.push({
        code: "__OTHER__",
        label: "其他分散成分股",
        value: otherPieValue,
        directValue: 0,
        etfValue: otherPieValue,
        sources: [],
        isOther: true
      });
    }
    return {
      totalStockValue,
      entries,
      heavyItems,
      pieItems,
      expandedEtfs,
      unexpandedEtfs,
      otherResidualValue
    };
  }
  function createEtfWeightsController(ctx2) {
    let activeCode = "";
    let draftRows = [];
    function getHeldEtfs() {
      const summary = ctx2.getLatestSummary();
      const list = summary && summary.stockMetrics || [];
      return list.filter((m) => (m.hasPosition || m.shares > 0) && m.marketValue > 0 && isEtfHoldingItem(m)).sort((a, b) => b.marketValue - a.marketValue);
    }
    function getAllSelectableEtfs() {
      const appData2 = ctx2.getAppData();
      const customMap = appData2 && appData2.etfHoldings || {};
      const held = getHeldEtfs();
      const seen = /* @__PURE__ */ new Set();
      const opts = [];
      for (const h of held) {
        const code = String(h.code || "").toUpperCase();
        seen.add(code);
        const info = getEffectiveEtfHoldings(code, customMap);
        const tag = info ? "已設定" : "未設定";
        opts.push({ code, name: h.name || code, tag, held: true });
      }
      for (const code of Object.keys(customMap)) {
        const up = code.toUpperCase();
        if (seen.has(up)) continue;
        seen.add(up);
        const hit = lookupStockByCode(up);
        opts.push({ code: up, name: hit ? hit.name : up, tag: "已設定", held: false });
      }
      return opts;
    }
    function updateSummaryStatus() {
      const appData2 = ctx2.getAppData();
      const customMap = appData2 && appData2.etfHoldings || {};
      const info = getEffectiveEtfHoldings(activeCode, customMap);
      const metaEl = document.getElementById("etfWeightsMeta");
      const sumEl = document.getElementById("etfWeightsSum");
      const btnClear = document.getElementById("btnEtfWeightsClear");
      const totalW = Math.round(draftRows.reduce((s, r) => s + (Number(r.weight) || 0), 0) * 100) / 100;
      if (sumEl) {
        const warn = totalW > 100.05 ? "（超過 100%，計算時將自動等比縮放）" : totalW < 100 ? `（其餘 ${(100 - totalW).toFixed(2)}% 視為分散成分股）` : "";
        sumEl.textContent = `目前權重合計：${totalW.toFixed(2)}%${warn}`;
        sumEl.className = `text-[11px] tabular-nums ${totalW > 100.05 ? "text-amber-400" : "text-slate-400"}`;
      }
      if (metaEl) {
        if (!activeCode) {
          metaEl.textContent = "請選擇或輸入 ETF 代號";
        } else if (info && info.source === "custom") {
          metaEl.textContent = `${activeCode}｜已設定 ${info.holdings.length} 檔成分股（更新：${info.updatedAt || "--"}，存於本機金庫）`;
        } else {
          metaEl.textContent = `${activeCode}｜尚未設定成分股比例（點「玩股網成分股（推薦）」或「MoneyDJ（備援）」複製表格貼上，未設定時維持單檔計算）`;
        }
      }
      if (btnClear) btnClear.classList.toggle("hidden", !(customMap && customMap[activeCode]));
    }
    function renderDraftRows() {
      const tbody = document.getElementById("etfWeightsTableBody");
      if (!tbody) return;
      if (!draftRows.length) {
        tbody.innerHTML = `<tr><td colspan="4" class="py-6 text-center text-slate-400">尚無成分股明細，請點「+ 新增一列」或貼上表格文字解析帶入。</td></tr>`;
        updateSummaryStatus();
        return;
      }
      tbody.innerHTML = draftRows.map(
        (r, idx) => `
      <tr>
        <td class="py-1.5 px-1.5">
          <input type="text" data-etf-row-code="${idx}" value="${escapeHtml(r.code || "")}" placeholder="例：2330"
            class="w-24 rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono uppercase" />
        </td>
        <td class="py-1.5 px-1.5">
          <input type="text" data-etf-row-name="${idx}" value="${escapeHtml(r.name || "")}" placeholder="股名"
            class="w-full min-w-[100px] rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700" />
        </td>
        <td class="py-1.5 px-1.5 text-right">
          <input type="number" step="0.01" min="0" max="100" data-etf-row-weight="${idx}" value="${r.weight ?? ""}" placeholder="0.00"
            class="w-24 text-right rounded px-2 py-1 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" />
        </td>
        <td class="py-1.5 px-1.5 text-right">
          <button type="button" data-etf-row-del="${idx}" class="text-rose-500 hover:underline text-xs">刪除</button>
        </td>
      </tr>`
      ).join("");
      tbody.querySelectorAll("[data-etf-row-code]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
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
      tbody.querySelectorAll("[data-etf-row-name]").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const i = Number(e.target.dataset.etfRowName);
          if (draftRows[i]) draftRows[i].name = e.target.value;
        });
      });
      tbody.querySelectorAll("[data-etf-row-weight]").forEach((inp) => {
        inp.addEventListener("input", (e) => {
          const i = Number(e.target.dataset.etfRowWeight);
          if (draftRows[i]) draftRows[i].weight = parseFloat(e.target.value) || 0;
          updateSummaryStatus();
        });
      });
      tbody.querySelectorAll("[data-etf-row-del]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          const i = Number(e.target.dataset.etfRowDel);
          draftRows.splice(i, 1);
          renderDraftRows();
        });
      });
      updateSummaryStatus();
    }
    function updateExternalLinks(code) {
      const safeCode = String(code || "0050").trim().toUpperCase() || "0050";
      const dj = document.getElementById("linkEtfMoneyDj");
      if (dj) dj.href = `https://www.moneydj.com/ETF/X/Basic/Basic0007a.xdjhtm?etfid=${encodeURIComponent(safeCode)}.TW`;
      const wg = document.getElementById("linkEtfWantGoo");
      if (wg) wg.href = `https://www.wantgoo.com/stock/etf/${encodeURIComponent(safeCode.toLowerCase())}/constituent`;
    }
    function applyParsedText(raw) {
      const msgEl = document.getElementById("etfWeightsParseMsg");
      const res = parseEtfHoldingsText(raw);
      if (!res.holdings.length) {
        if (msgEl) {
          msgEl.textContent = "未能辨識出有效的成分股列，請確認格式如「2330 台積電 56.2%」或從玩股網（推薦）／MoneyDJ（備援）／投信表格貼上。";
          msgEl.className = "text-[11px] text-amber-400";
        }
        return;
      }
      draftRows = res.holdings.map((h) => ({ ...h }));
      renderDraftRows();
      if (msgEl) {
        msgEl.textContent = `已解析 ${res.holdings.length} 檔成分股（權重合計 ${res.totalWeight.toFixed(2)}%${res.skippedLines ? `，略過 ${res.skippedLines} 列` : ""}），請核對後按「儲存至金庫」。`;
        msgEl.className = "text-[11px] text-emerald-400";
      }
    }
    function loadCode(code) {
      activeCode = String(code || "").trim().toUpperCase();
      const sel = document.getElementById("etfWeightsSelect");
      const customInp = document.getElementById("etfWeightsCodeInput");
      if (sel && Array.from(sel.options).some((o) => o.value === activeCode)) sel.value = activeCode;
      if (customInp) customInp.value = activeCode;
      updateExternalLinks(activeCode);
      const appData2 = ctx2.getAppData();
      const info = getEffectiveEtfHoldings(activeCode, appData2 && appData2.etfHoldings || {});
      draftRows = info ? info.holdings.map((h) => ({ ...h })) : [];
      const pasteEl = document.getElementById("etfWeightsPasteInput");
      if (pasteEl) pasteEl.value = "";
      const msgEl = document.getElementById("etfWeightsParseMsg");
      if (msgEl) msgEl.textContent = "";
      renderDraftRows();
    }
    function openModal(preferredCode = "") {
      const modal = document.getElementById("etfWeightsModal");
      if (!modal) return;
      const sel = document.getElementById("etfWeightsSelect");
      const opts = getAllSelectableEtfs();
      if (sel) {
        sel.innerHTML = opts.length ? opts.map((o) => `<option value="${escapeHtml(o.code)}">${escapeHtml(o.code)} ${escapeHtml(o.name)}（${o.held ? "持有・" : ""}${o.tag}）</option>`).join("") : '<option value="">（尚無持有 ETF，請於右側輸入代號）</option>';
      }
      const target = preferredCode ? String(preferredCode).trim().toUpperCase() : opts[0] ? opts[0].code : "0050";
      loadCode(target);
      modal.classList.remove("hidden");
    }
    function closeModal() {
      document.getElementById("etfWeightsModal")?.classList.add("hidden");
    }
    function bindEvents2() {
      document.getElementById("btnOpenEtfWeights")?.addEventListener("click", () => openModal(""));
      document.getElementById("btnCloseEtfWeightsModal")?.addEventListener("click", closeModal);
      document.getElementById("btnCancelEtfWeights")?.addEventListener("click", closeModal);
      document.getElementById("etfWeightsSelect")?.addEventListener("change", (e) => {
        if (e.target.value) loadCode(e.target.value);
      });
      document.getElementById("btnEtfWeightsLoadCode")?.addEventListener("click", () => {
        const code = document.getElementById("etfWeightsCodeInput")?.value.trim().toUpperCase();
        if (!code) return;
        loadCode(code);
      });
      document.getElementById("btnEtfWeightsAddRow")?.addEventListener("click", () => {
        draftRows.push({ code: "", name: "", weight: 0 });
        renderDraftRows();
      });
      document.getElementById("etfWeightsCodeInput")?.addEventListener("input", (e) => {
        const val = e.target.value.trim().toUpperCase();
        if (val) updateExternalLinks(val);
      });
      document.getElementById("btnEtfWeightsParse")?.addEventListener("click", () => {
        const raw = document.getElementById("etfWeightsPasteInput")?.value || "";
        applyParsedText(raw);
      });
      document.getElementById("btnEtfWeightsPasteClip")?.addEventListener("click", async () => {
        const msgEl = document.getElementById("etfWeightsParseMsg");
        try {
          if (!navigator.clipboard || typeof navigator.clipboard.readText !== "function") {
            throw new Error("Clipboard API unavailable");
          }
          const text = await navigator.clipboard.readText();
          const pasteEl = document.getElementById("etfWeightsPasteInput");
          if (pasteEl) pasteEl.value = text || "";
          applyParsedText(text || "");
        } catch (_) {
          if (msgEl) {
            msgEl.textContent = "瀏覽器未允許直接讀取剪貼簿，請點進下方輸入欄按 Ctrl+V 貼上，再點「解析並帶入」。";
            msgEl.className = "text-[11px] text-amber-400";
          }
          document.getElementById("etfWeightsPasteInput")?.focus();
        }
      });
      document.getElementById("btnEtfWeightsClear")?.addEventListener("click", () => {
        const appData2 = ctx2.getAppData();
        if (!appData2.etfHoldings || !appData2.etfHoldings[activeCode]) return;
        delete appData2.etfHoldings[activeCode];
        ctx2.saveState("清除自訂 ETF 成分股比例");
        ctx2.recomputeAndRenderAll();
        loadCode(activeCode);
        ctx2.showToast(`已清除 ${activeCode} 的自訂成分股權重`, "info");
      });
      document.getElementById("btnSaveEtfWeights")?.addEventListener("click", () => {
        const code = (document.getElementById("etfWeightsCodeInput")?.value || activeCode).trim().toUpperCase();
        if (!code) {
          ctx2.showToast("請先指定 ETF 代號", "error");
          return;
        }
        const cleaned = draftRows.map(normalizeHoldingRow).filter(Boolean);
        if (!cleaned.length) {
          ctx2.showToast("請至少保留一筆權重大於 0 的成分股，或改按「清除自訂」。", "error");
          return;
        }
        const appData2 = ctx2.getAppData();
        if (!appData2.etfHoldings || typeof appData2.etfHoldings !== "object") appData2.etfHoldings = {};
        appData2.etfHoldings[code] = {
          updatedAt: todayLocalISO(),
          holdings: cleaned.sort((a, b) => b.weight - a.weight)
        };
        ctx2.saveState("更新 ETF 成分股比例");
        ctx2.recomputeAndRenderAll();
        closeModal();
        ctx2.showToast(`已儲存 ${code} 成分股比例（共 ${cleaned.length} 檔）至加密金庫！`, "success");
      });
      document.getElementById("concentrationWarning")?.addEventListener("click", (e) => {
        const btn = e.target.closest("[data-open-etf-weights]");
        if (btn) openModal(btn.dataset.etfCode || "");
      });
    }
    return {
      openModal,
      closeModal,
      bindEvents: bindEvents2
    };
  }

  // src/portfolio/charts.js
  function createChartsManager(ctx2) {
    const charts2 = {};
    function chartGridColors() {
      const isDark = typeof document !== "undefined" && document.documentElement ? document.documentElement.classList.contains("dark") : ctx2.uiState.theme === "dark";
      const rf = getRiseFallColors();
      return {
        text: isDark ? "#94a3b8" : "#475569",
        grid: isDark ? "rgba(148,163,184,0.1)" : "rgba(15,23,42,0.08)",
        bg: isDark ? "#111827" : "#ffffff",
        rise: rf.rise,
        fall: rf.fall
      };
    }
    function destroyChart(key) {
      if (charts2[key]) {
        charts2[key].destroy();
        charts2[key] = null;
      }
    }
    function destroyAllCharts() {
      for (const k of Object.keys(charts2)) {
        destroyChart(k);
      }
    }
    function renderDashboard() {
      const appData2 = ctx2.getAppData();
      const s = ctx2.getLatestSummary();
      const { uiState: uiState2, fmtInt: fmtInt2, fmtSigned: fmtSigned2, fmtPct: fmtPct2, pnlClass: pnlClass2 } = ctx2;
      const capText = s.totalNetCapitalIn ? ` ＋ 增資 $${fmtInt2(s.totalNetCapitalIn)}` : "";
      const hasCredit = (s.totalMarginLoan || 0) > 0 || (s.totalShortMarketValue || 0) > 0;
      const mrPct = s.overallMaintenanceRatio !== null && s.overallMaintenanceRatio !== void 0 ? (s.overallMaintenanceRatio * 100).toFixed(1) : null;
      const mrCls = mrPct === null ? "" : Number(mrPct) < 130 ? "maint-pill-danger" : Number(mrPct) < 140 ? "maint-pill-warn" : "maint-pill-safe";
      const creditSub = hasCredit ? ` ｜ <span class="${mrCls}">整戶維持率 ${mrPct ? mrPct + "%" : "--"}${mrPct && Number(mrPct) < 130 ? " 追繳" : ""}</span>` : "";
      const kpiCards = [
        {
          title: `現有持股帳面淨權益 ${renderGuideBadgeHtml("kpi-equity", "查看淨權益算式")}`,
          value: `$${fmtInt2(s.totalStockValue)}`,
          valueCls: "",
          sub: `目前持有 ${s.holdingCount} 檔標的（已扣預估稅費與融資負債）${creditSub}`
        },
        {
          title: `累計總收益（已實現＋未實現） ${renderGuideBadgeHtml("kpi-pnl", "查看累計總收益算式")}`,
          value: fmtSigned2(s.totalCombinedPnl),
          valueCls: pnlClass2(s.totalCombinedPnl),
          sub: `已實現含息 <span class="${pnlClass2(s.totalRealizedPnl)}">${fmtSigned2(s.totalRealizedPnl)}</span> ｜ 未實現 <span class="${pnlClass2(s.totalUnrealizedPnl)}">${fmtSigned2(s.totalUnrealizedPnl)}</span>`
        },
        {
          title: `整體投資報酬率 ${renderGuideBadgeHtml("kpi-roi", "查看報酬率算式")}`,
          value: fmtPct2(s.overallRoi, 2, true),
          valueCls: pnlClass2(s.overallRoi),
          sub: `累計繳款 $${fmtInt2(s.totalBankPayments)} ＋ 餘款 $${fmtInt2(s.latestLoanBalance)}${capText}（股利 $${fmtInt2(s.totalDividends)}）`
        },
        {
          title: `整體股票 XIRR 年化 <button type="button" class="help-tip-btn" data-help-tip="xirr-portfolio" aria-label="什麼是 XIRR">?</button> ${renderGuideBadgeHtml("kpi-xirr", "查看 XIRR 實數說明")}`,
          value: fmtPct2(s.stockXirr, 2, true),
          valueCls: pnlClass2(s.stockXirr),
          sub: `自有資金 XIRR：<span class="font-semibold ${pnlClass2(s.equityXirr)}">${fmtPct2(s.equityXirr, 2, true)}</span>`
        }
      ];
      document.getElementById("kpiGrid").innerHTML = kpiCards.map(
        (c) => `
      <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">${c.title}</div>
        <div class="text-xl sm:text-2xl font-bold mt-1.5 tabular-nums ${c.valueCls}">${c.value}</div>
        <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-2 leading-relaxed tabular-nums">${c.sub}</div>
      </div>`
      ).join("");
      const allScopeBtn = document.querySelector('.rank-scope-btn[data-scope="all"]');
      if (allScopeBtn) {
        allScopeBtn.textContent = `全部標的 (${(appData2.stocks || []).length})`;
      }
      const deltas = calcNavPeriodDeltas(appData2, s, todayLocalISO());
      const dInfo = deltas.daily;
      const wInfo = deltas.weekly;
      const badgeClsFor = (val) => !Number.isFinite(val) || Math.abs(val) < 0.5 ? "bg-slate-200 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700" : val > 0 ? "rise-bg" : "fall-bg";
      let dailyCardHtml = "";
      if (dInfo.available) {
        const baseTag = dInfo.mode === "prevCloseEst" ? "依即時昨收價估算 1 日變動" : `基準 ${dInfo.baseDate} (週${dInfo.baseWeekday})`;
        const hasCapDelta = Math.abs(dInfo.capDelta || 0) >= 1;
        const dPrimary = hasCapDelta ? dInfo.pureDiff : dInfo.diff;
        const capNote = hasCapDelta ? ` ｜ 含資金進出總變動 <span class="${pnlClass2(dInfo.diff)} font-semibold">${fmtSigned2(dInfo.diff)}</span>（進出 ${fmtSigned2(dInfo.capDelta)}）` : "";
        const snapNote = dInfo.mode === "prevCloseEst" && dInfo.lastSnapDate ? ` ｜ 距上次快照(${dInfo.lastSnapDate.slice(5)}) <span class="${pnlClass2(dInfo.lastSnapDiff)}">${fmtSigned2(dInfo.lastSnapDiff)}</span>` : dInfo.mode === "lastSnap" ? "（跨日快照，點「更新持股最新價」即切為昨收對比）" : "";
        dailyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-slate-500 dark:text-slate-400 font-medium">今日 vs 昨日收盤淨值差異</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-mono">${escapeHtml(baseTag)}</span>
          </div>
          <div class="flex items-baseline gap-2.5 mt-1.5">
            <span class="text-lg sm:text-xl font-bold tabular-nums ${pnlClass2(dPrimary)}">${fmtSigned2(dPrimary)}</span>
            <span class="text-xs px-2 py-0.5 rounded-full border font-semibold tabular-nums ${badgeClsFor(dPrimary)}">${fmtPct2(dInfo.pct, 2, true)}</span>
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            今日 $${fmtInt2(dInfo.curNav)} vs ${dInfo.mode === "prevCloseEst" ? "昨收估算" : "前收"} $${fmtInt2(dInfo.baseNav)}${capNote}${snapNote}
          </div>
        </div>`;
      } else {
        dailyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm">
          <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">今日 vs 昨日收盤淨值差異</div>
          <div class="text-lg font-bold mt-1.5 text-slate-400">--</div>
          <div class="text-[11px] text-slate-400 mt-1.5">尚無昨日收盤快照或昨收價資料</div>
        </div>`;
      }
      let weeklyCardHtml = "";
      if (wInfo.available) {
        const wTag = `${wInfo.latestDate.slice(5)} (${wInfo.latestWeekday}) vs ${wInfo.prevDate.slice(5)} (${wInfo.prevWeekday})`;
        const hasWCapDelta = Math.abs(wInfo.capDelta || 0) >= 1;
        const wPrimary = hasWCapDelta ? wInfo.pureDiff : wInfo.diff;
        const capNote = hasWCapDelta ? ` ｜ 含資金進出總變動 <span class="${pnlClass2(wInfo.diff)} font-semibold">${fmtSigned2(wInfo.diff)}</span>（進出 ${fmtSigned2(wInfo.capDelta)}）` : "";
        const wtdNote = wInfo.wtdDiff !== null && wInfo.wtdDiff !== void 0 ? ` ｜ 本週至今 <span class="${pnlClass2(wInfo.wtdDiff)} font-semibold">${fmtSigned2(wInfo.wtdDiff)}</span> (<span class="${pnlClass2(wInfo.wtdPct)}">${fmtPct2(wInfo.wtdPct, 2, true)}</span>)` : "";
        weeklyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs text-slate-500 dark:text-slate-400 font-medium">週五收盤 vs 上週五淨值差異</span>
            <span class="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 font-mono">${escapeHtml(wTag)}${wInfo.isCurrentWeekLive ? " (本週)" : ""}</span>
          </div>
          <div class="flex items-baseline gap-2.5 mt-1.5">
            <span class="text-lg sm:text-xl font-bold tabular-nums ${pnlClass2(wPrimary)}">${fmtSigned2(wPrimary)}</span>
            <span class="text-xs px-2 py-0.5 rounded-full border font-semibold tabular-nums ${badgeClsFor(wPrimary)}">${fmtPct2(wInfo.pct, 2, true)}</span>
          </div>
          <div class="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 tabular-nums">
            $${fmtInt2(wInfo.latestNav)} vs $${fmtInt2(wInfo.prevNav)}${capNote}${wtdNote}
          </div>
        </div>`;
      } else {
        weeklyCardHtml = `
        <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-sm">
          <div class="text-xs text-slate-500 dark:text-slate-400 font-medium">週五收盤 vs 上週五淨值差異</div>
          <div class="text-lg font-bold mt-1.5 text-slate-400">--</div>
          <div class="text-[11px] text-slate-400 mt-1.5">需要至少兩週收盤快照紀錄</div>
        </div>`;
      }
      document.getElementById("navDeltaStrip").innerHTML = dailyCardHtml + weeklyCardHtml;
      const effectiveSnaps = getEffectiveNavSnapshots(appData2);
      const navSubtitleEl = document.getElementById("navChartSubtitle");
      if (navSubtitleEl) {
        const firstSnap = effectiveSnaps.find((sn) => /^\d{4}/.test(String(sn.date || "")));
        const firstSnapYear = firstSnap ? String(firstSnap.date).slice(0, 4) : "";
        navSubtitleEl.textContent = firstSnapYear ? `結合 ${firstSnapYear} 年至今每週淨值紀錄與後續淨值快照（右軸可疊加歷史回撤 %）` : "結合歷年淨值紀錄與後續淨值快照（右軸可疊加歷史回撤 %）";
      }
      const ddResSummary = calcDrawdownSeries(effectiveSnaps, uiState2.navRange);
      const mddBadge = document.getElementById("mddBadge");
      mddBadge.textContent = ddResSummary.points.length ? `區間最大回撤 ${fmtPct2(ddResSummary.maxDrawdownPct, 2, false)} (${fmtInt2(ddResSummary.maxDrawdownAmt)}元)` : "最大回撤 --";
      mddBadge.className = "text-xs px-2.5 py-0.5 rounded-full border font-medium tabular-nums fall-bg";
      if (typeof globalThis.Chart === "undefined") return;
      renderChartNavHistory(ddResSummary);
      renderChartAllocation();
      renderChartRealizedTrend();
      renderChartPnlRank();
    }
    function renderChartNavHistory(precomputedDd) {
      const appData2 = ctx2.getAppData();
      const { uiState: uiState2, fmtInt: fmtInt2, fmtPct: fmtPct2 } = ctx2;
      const ddRes = precomputedDd || calcDrawdownSeries(getEffectiveNavSnapshots(appData2), uiState2.navRange);
      const badge = document.getElementById("mddBadge");
      badge.textContent = ddRes.points.length ? `區間最大回撤 ${fmtPct2(ddRes.maxDrawdownPct, 2, false)} (${fmtInt2(ddRes.maxDrawdownAmt)}元)` : "最大回撤 --";
      badge.className = "text-xs px-2.5 py-0.5 rounded-full border font-medium tabular-nums fall-bg";
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const c = chartGridColors();
      const labels = ddRes.points.map((p) => p.date);
      const navs = ddRes.points.map((p) => p.totalNav);
      const profits = ddRes.points.map((p) => p.netProfit);
      const dds = ddRes.points.map((p) => Number((p.ddPct * 100).toFixed(2)));
      const datasets = [
        {
          label: "總資產淨值",
          data: navs,
          borderColor: "#38bdf8",
          backgroundColor: "rgba(56, 189, 248, 0.14)",
          fill: true,
          borderWidth: 2,
          pointRadius: ddRes.points.length > 180 ? 0 : 2,
          tension: 0.2,
          yAxisID: "y"
        },
        {
          label: "扣除餘款後純獲利",
          data: profits,
          borderColor: "#f43f5e",
          backgroundColor: "rgba(244, 63, 94, 0.08)",
          fill: true,
          borderWidth: 2,
          pointRadius: ddRes.points.length > 180 ? 0 : 2,
          tension: 0.2,
          yAxisID: "y"
        }
      ];
      if (uiState2.showDrawdown) {
        datasets.push({
          label: "歷史回撤 %",
          data: dds,
          borderColor: "#f59e0b",
          backgroundColor: "rgba(245, 158, 11, 0.12)",
          fill: true,
          borderWidth: 1.5,
          borderDash: [4, 3],
          pointRadius: 0,
          tension: 0.15,
          yAxisID: "y1"
        });
      }
      destroyChart("nav");
      charts2.nav = new ChartCtor(document.getElementById("chartNavHistory"), {
        type: "line",
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { labels: { color: c.text, usePointStyle: true, boxWidth: 8 } },
            tooltip: {
              callbacks: {
                title: (items) => {
                  const idx = items && items[0] ? items[0].dataIndex : -1;
                  const pt = idx >= 0 ? ddRes.points[idx] : null;
                  if (!pt) return "";
                  return pt.source === "tx_replay" ? `${pt.date}（歷史交易推算）` : pt.source === "hist_fill" ? `${pt.date}（歷史收盤回補）` : `${pt.date}（實際快照）`;
                },
                label: (tooltipCtx) => tooltipCtx.dataset.yAxisID === "y1" ? `${tooltipCtx.dataset.label}: ${tooltipCtx.parsed.y.toFixed(2)}%` : `${tooltipCtx.dataset.label}: $${fmtInt2(tooltipCtx.parsed.y)}`
              }
            }
          },
          scales: {
            x: { ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } },
            y: {
              position: "left",
              ticks: { color: c.text, callback: (v) => `${Math.round(v / 1e4)}萬` },
              grid: { color: c.grid }
            },
            y1: {
              display: uiState2.showDrawdown,
              position: "right",
              max: 0,
              ticks: { color: "#f59e0b", callback: (v) => `${v}%` },
              grid: { drawOnChartArea: false }
            }
          }
        }
      });
    }
    function renderChartAllocation() {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const appData2 = ctx2.getAppData();
      const s = ctx2.getLatestSummary();
      const { uiState: uiState2, fmtInt: fmtInt2 } = ctx2;
      const holdings = s.stockMetrics.filter((m) => (m.hasPosition || m.shares > 0) && m.marketValue > 0);
      const palette = ["#f43f5e", "#38bdf8", "#f59e0b", "#a855f7", "#ec4899", "#6366f1", "#14b8a6", "#84cc16", "#64748b", "#06b6d4", "#eab308", "#fb7185", "#475569"];
      const lt = computeLookthroughExposure(holdings, appData2 && appData2.etfHoldings || {}, 0.25);
      const hasAnyEtf = holdings.some(isEtfHoldingItem);
      const etfBtn = document.getElementById("btnOpenEtfWeights");
      if (etfBtn) {
        etfBtn.classList.toggle("hidden", !(hasAnyEtf || uiState2.allocMode === "lookthrough"));
      }
      const subtitleEl = document.getElementById("allocSubtitle");
      let items = [];
      if (uiState2.allocMode === "category") {
        const map = /* @__PURE__ */ new Map();
        holdings.forEach((h) => map.set(h.category, (map.get(h.category) || 0) + h.marketValue));
        items = Array.from(map.entries()).map(([label, value]) => ({ label, value }));
        if (subtitleEl) subtitleEl.textContent = "持股市值與資金配置結構";
      } else if (uiState2.allocMode === "cash") {
        items = holdings.map((h) => ({ label: `${h.code} ${h.name}`, value: h.marketValue }));
        if (s.cashBalance > 0) items.push({ label: "帳上保留現金", value: s.cashBalance });
        if (subtitleEl) subtitleEl.textContent = "持股市值與資金配置結構";
      } else if (uiState2.allocMode === "lookthrough") {
        items = lt.pieItems.map((it) => ({ ...it }));
        if (subtitleEl) {
          if (lt.expandedEtfs.length > 0) {
            const unexp = lt.unexpandedEtfs.length > 0 ? `（另有 ${lt.unexpandedEtfs.length} 檔 ETF 未設成分股）` : "";
            subtitleEl.textContent = `已穿透 ${lt.expandedEtfs.length} 檔 ETF 計算實際個股佔比${unexp}`;
          } else {
            subtitleEl.textContent = hasAnyEtf ? "所持 ETF 尚未設定成分股權重，請點右上「ETF 成分股比例」設定" : "目前無 ETF 持股，顯示直接持股市值配置";
          }
        }
      } else {
        items = holdings.map((h) => ({ label: `${h.code} ${h.name}`, value: h.marketValue }));
        if (subtitleEl) subtitleEl.textContent = "持股市值與資金配置結構";
      }
      if (uiState2.allocMode !== "lookthrough") {
        items.sort((a, b) => b.value - a.value);
      }
      const total = items.reduce((acc, it) => acc + it.value, 0);
      const warnBox = document.getElementById("concentrationWarning");
      if (lt.heavyItems.length > 0 && uiState2.allocMode !== "category") {
        const hasExpanded = lt.expandedEtfs.length > 0;
        const parts = lt.heavyItems.map((e) => {
          const pctStr = `${(e.pct * 100).toFixed(1)}%`;
          const label = e.name && e.name !== e.code ? `${e.code} ${e.name}` : e.code;
          if (e.isUnexpandedEtf) {
            return `${escapeHtml(label)} (${pctStr}，未設成分股)`;
          }
          if (e.etfValue > 0) {
            const srcParts = [];
            if (e.directValue > 0.5) srcParts.push(`直接 ${(e.directPct * 100).toFixed(1)}%`);
            e.sources.forEach((src) => {
              srcParts.push(`${escapeHtml(src.etfCode)} ${(src.pctOfTotal * 100).toFixed(1)}%`);
            });
            return `${escapeHtml(label)} (${pctStr}：${srcParts.join(" ＋ ")})`;
          }
          return `${escapeHtml(label)} (${pctStr})`;
        });
        const adjustBtn = hasAnyEtf ? ` <button type="button" data-open-etf-weights="1" data-etf-code="${escapeHtml(lt.unexpandedEtfs[0] && lt.unexpandedEtfs[0].code || lt.expandedEtfs[0] && lt.expandedEtfs[0].code || "")}" class="underline hover:text-amber-300 ml-1 font-semibold">調整 ETF 權重</button>` : "";
        warnBox.classList.remove("hidden");
        warnBox.innerHTML = `⚠ 集中度提醒${hasExpanded ? "（含 ETF 穿透）" : ""}：${parts.join("、")} 佔持股總市值超過 25%${adjustBtn}`;
      } else {
        warnBox.classList.add("hidden");
      }
      const c = chartGridColors();
      destroyChart("alloc");
      charts2.alloc = new ChartCtor(document.getElementById("chartAllocation"), {
        type: "doughnut",
        data: {
          labels: items.map((i) => i.label),
          datasets: [
            {
              data: items.map((i) => Math.round(i.value)),
              backgroundColor: items.map((i, idx) => i.label === "帳上保留現金" || i.isOther ? "#475569" : palette[idx % palette.length]),
              borderColor: c.bg,
              borderWidth: 2
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          cutout: "62%",
          plugins: {
            legend: { position: "right", labels: { color: c.text, boxWidth: 11, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => {
                  const val = tooltipCtx.parsed;
                  const pct = total > 0 ? (val / total * 100).toFixed(1) : "0.0";
                  const item = items[tooltipCtx.dataIndex];
                  const base = ` ${tooltipCtx.label}: $${fmtInt2(val)} (${pct}%)`;
                  if (item && uiState2.allocMode === "lookthrough" && !item.isOther && item.etfValue > 0) {
                    const detailParts = [];
                    if (item.directValue > 0.5) detailParts.push(`直接 $${fmtInt2(item.directValue)}`);
                    (item.sources || []).forEach((src) => detailParts.push(`${src.etfCode} $${fmtInt2(src.value)}`));
                    return [base, `   └ ${detailParts.join(" ＋ ")}`];
                  }
                  return base;
                }
              }
            }
          }
        }
      });
    }
    function renderChartRealizedTrend() {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const appData2 = ctx2.getAppData();
      const { uiState: uiState2, fmtSigned: fmtSigned2 } = ctx2;
      const series = calcRealizedTrendSeries(appData2, {
        period: uiState2.realizedPeriod,
        costMethod: uiState2.costMethod,
        todayISO: todayLocalISO(),
        maxMonths: 24,
        extendToCurrentMonth: true
      });
      const c = chartGridColors();
      destroyChart("realized");
      charts2.realized = new ChartCtor(document.getElementById("chartRealizedTrend"), {
        type: "bar",
        data: {
          labels: series.labels,
          datasets: [
            { label: "現金股利", data: series.div, backgroundColor: "#38bdf8" },
            { label: "波段已實現價差", data: series.wave, backgroundColor: "#f43f5e" },
            { label: "當沖淨損益", data: series.dt, backgroundColor: "#f59e0b" }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { labels: { color: c.text, boxWidth: 10 } },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => `${tooltipCtx.dataset.label}: ${fmtSigned2(tooltipCtx.parsed.y)} 元`
              }
            }
          },
          scales: {
            x: { stacked: true, ticks: { color: c.text }, grid: { color: c.grid } },
            y: {
              stacked: true,
              ticks: { color: c.text, callback: (v) => `${Math.round(v / 1e4)}萬` },
              grid: { color: c.grid }
            }
          }
        }
      });
    }
    function renderChartPnlRank() {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const { uiState: uiState2, fmtSigned: fmtSigned2 } = ctx2;
      let list = [...ctx2.getLatestSummary().stockMetrics];
      if (uiState2.rankScope === "holding") list = list.filter((m) => m.hasPosition || m.shares > 0);
      list.sort((a, b) => b.totalPnl - a.totalPnl);
      const wrap = document.getElementById("chartRankWrap");
      wrap.style.height = `${Math.max(260, list.length * 24 + 60)}px`;
      const c = chartGridColors();
      destroyChart("rank");
      charts2.rank = new ChartCtor(document.getElementById("chartPnlRank"), {
        type: "bar",
        data: {
          labels: list.map((m) => `${m.code} ${m.name}`),
          datasets: [
            {
              label: "累計總損益",
              data: list.map((m) => Math.round(m.totalPnl)),
              backgroundColor: list.map((m) => m.totalPnl >= 0 ? "rgba(244, 63, 94, 0.85)" : "rgba(16, 185, 129, 0.85)"),
              borderRadius: 4
            }
          ]
        },
        options: {
          indexAxis: "y",
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => `累計總損益: ${fmtSigned2(tooltipCtx.parsed.x)} 元`
              }
            }
          },
          scales: {
            x: {
              ticks: { color: c.text, callback: (v) => `${Math.round(v / 1e4)}萬` },
              grid: { color: c.grid }
            },
            y: { ticks: { color: c.text, font: { size: 11 } }, grid: { display: false } }
          }
        }
      });
    }
    function renderDayTradeChart(agg) {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const { fmtInt: fmtInt2, fmtSigned: fmtSigned2 } = ctx2;
      const c = chartGridColors();
      destroyChart("dt");
      charts2.dt = new ChartCtor(document.getElementById("chartDayTrade"), {
        type: "bar",
        data: {
          labels: agg.map((a) => `${a.key} (${a.count}次)`),
          datasets: [
            {
              type: "bar",
              label: "累計淨損益",
              data: agg.map((a) => Math.round(a.netPnl)),
              backgroundColor: agg.map((a) => a.netPnl >= 0 ? "rgba(244, 63, 94, 0.85)" : "rgba(16, 185, 129, 0.85)"),
              borderRadius: 4,
              yAxisID: "y"
            },
            {
              type: "line",
              label: "勝率 %",
              data: agg.map((a) => Number((a.wins / a.count * 100).toFixed(1))),
              borderColor: "#f59e0b",
              backgroundColor: "#f59e0b",
              borderWidth: 2,
              pointRadius: 4,
              yAxisID: "y1"
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { labels: { color: c.text, boxWidth: 10 } },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => tooltipCtx.dataset.yAxisID === "y1" ? `勝率: ${tooltipCtx.parsed.y}%` : `累計損益: ${fmtSigned2(tooltipCtx.parsed.y)} 元`
              }
            }
          },
          scales: {
            x: { ticks: { color: c.text, font: { size: 11 } }, grid: { color: c.grid } },
            y: { position: "left", ticks: { color: c.text, callback: (v) => `${fmtInt2(v)}` }, grid: { color: c.grid } },
            y1: { position: "right", min: 0, max: 100, ticks: { color: "#f59e0b", callback: (v) => `${v}%` }, grid: { drawOnChartArea: false } }
          }
        }
      });
    }
    function renderDayTradeTrendChart(series, period = "month") {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const canvas = document.getElementById("chartDayTradeTrend");
      if (!canvas) return;
      const { fmtInt: fmtInt2, fmtSigned: fmtSigned2 } = ctx2;
      const c = chartGridColors();
      const labels = series && Array.isArray(series.labels) ? series.labels : [];
      const netPnls = series && Array.isArray(series.netPnls) ? series.netPnls : [];
      const cumPnls = series && Array.isArray(series.cumPnls) ? series.cumPnls : [];
      const counts = series && Array.isArray(series.counts) ? series.counts : [];
      const winRates = series && Array.isArray(series.winRates) ? series.winRates : [];
      destroyChart("dtTrend");
      charts2.dtTrend = new ChartCtor(canvas, {
        type: "bar",
        data: {
          labels,
          datasets: [
            {
              type: "bar",
              label: period === "year" ? "年度淨損益" : "當月淨損益",
              data: netPnls,
              backgroundColor: netPnls.map((v) => v >= 0 ? "rgba(244, 63, 94, 0.85)" : "rgba(16, 185, 129, 0.85)"),
              borderRadius: 4,
              yAxisID: "y"
            },
            {
              type: "line",
              label: "累計淨損益",
              data: cumPnls,
              borderColor: "#38bdf8",
              backgroundColor: "#38bdf8",
              borderWidth: 2,
              pointRadius: labels.length > 36 ? 0 : 3,
              tension: 0.2,
              yAxisID: "y1"
            }
          ]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: "index", intersect: false },
          plugins: {
            legend: { labels: { color: c.text, boxWidth: 10 } },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => `${tooltipCtx.dataset.label}: ${fmtSigned2(tooltipCtx.parsed.y)} 元`,
                afterBody: (items) => {
                  const idx = items && items[0] ? items[0].dataIndex : -1;
                  if (idx < 0 || idx >= counts.length) return "";
                  const cnt = counts[idx] || 0;
                  const wr = winRates[idx];
                  return cnt > 0 ? `當期筆數：${cnt} 筆 ｜ 勝率：${wr !== null && wr !== void 0 ? wr.toFixed(1) + "%" : "--"}` : "當期無交易";
                }
              }
            }
          },
          scales: {
            x: { ticks: { color: c.text, font: { size: 11 }, maxTicksLimit: 18 }, grid: { color: c.grid } },
            y: { position: "left", ticks: { color: c.text, callback: (v) => `${fmtInt2(v)}` }, grid: { color: c.grid } },
            y1: { position: "right", ticks: { color: "#38bdf8", callback: (v) => `${fmtInt2(v)}` }, grid: { drawOnChartArea: false } }
          }
        }
      });
    }
    function renderDrawerTrajectoryChart(stock, m) {
      const ChartCtor = globalThis.Chart;
      if (typeof ChartCtor === "undefined") return;
      const appData2 = ctx2.getAppData();
      const { fmtInt: fmtInt2, fmtNum: fmtNum2 } = ctx2;
      const txs = appData2.transactions.filter((t) => t.code === stock.code).sort((a, b) => a.date < b.date ? -1 : 1);
      const buys = [];
      const sells = [];
      const divs = [];
      const stockDivs = [];
      const allDatesSet = /* @__PURE__ */ new Set();
      for (const tx of txs) {
        allDatesSet.add(tx.date);
        if (tx.type === "買進" || tx.type === "融資買進" || tx.type === "融券買進") {
          buys.push({ x: tx.date, y: tx.price, shares: tx.shares, cf: tx.netCashflow, txType: tx.type });
        } else if (tx.type === "賣出" || tx.type === "融資賣出" || tx.type === "融券賣出") {
          sells.push({ x: tx.date, y: tx.price, shares: tx.shares, cf: tx.netCashflow, txType: tx.type });
        } else if (tx.type === "配息") {
          divs.push({ x: tx.date, y: m.currentPrice || m.avgCost || 0, div: tx.netCashflow });
        } else if (tx.type === "配股") {
          stockDivs.push({ x: tx.date, y: m.currentPrice || m.avgCost || 0, shares: tx.shares });
        }
      }
      const today = todayLocalISO();
      if (m.currentPrice > 0) allDatesSet.add(today);
      const labels = Array.from(allDatesSet).sort();
      const c = chartGridColors();
      const datasets = [
        {
          label: "買進價位",
          data: buys,
          borderColor: "#f43f5e",
          backgroundColor: "#f43f5e",
          pointStyle: "triangle",
          pointRadius: 7,
          showLine: false
        },
        {
          label: "賣出價位",
          data: sells,
          borderColor: "#10b981",
          backgroundColor: "#10b981",
          pointStyle: "triangle",
          pointRotation: 180,
          pointRadius: 7,
          showLine: false
        },
        {
          label: "現金配息日",
          data: divs,
          borderColor: "#38bdf8",
          backgroundColor: "#38bdf8",
          pointStyle: "circle",
          pointRadius: 5,
          showLine: false
        },
        {
          label: "配股日",
          data: stockDivs,
          borderColor: "#a855f7",
          backgroundColor: "#a855f7",
          pointStyle: "rectRot",
          pointRadius: 6,
          showLine: false
        }
      ];
      const addRefLine = (label, val, color) => {
        if (!val || val <= 0 || labels.length === 0) return;
        datasets.push({
          label: `${label} (${fmtNum2(val, 2)})`,
          data: labels.map((d) => ({ x: d, y: val })),
          borderColor: color,
          borderWidth: 1.5,
          borderDash: [5, 4],
          pointRadius: 0,
          showLine: true,
          fill: false
        });
      };
      if (m.shares > 0) addRefLine("平均持有成本", m.avgCost, "#f59e0b");
      addRefLine("目前現價", m.currentPrice, "#94a3b8");
      if (m.targetPrice) addRefLine("目標價", m.targetPrice, "#fb7185");
      if (m.stopLossPrice) addRefLine("停損觀察價", m.stopLossPrice, "#34d399");
      destroyChart("traj");
      charts2.traj = new ChartCtor(document.getElementById("chartStockTrajectory"), {
        type: "scatter",
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: {
            legend: { labels: { color: c.text, usePointStyle: true, boxWidth: 8, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: (tooltipCtx) => {
                  const raw = tooltipCtx.raw || {};
                  if (raw.shares && (tooltipCtx.dataset.label === "買進價位" || tooltipCtx.dataset.label === "賣出價位")) {
                    return `${tooltipCtx.dataset.label} $${fmtNum2(raw.y, 2)} × ${fmtInt2(raw.shares)}股`;
                  }
                  if (raw.div) return `配息日 ${raw.x}：淨收 $${fmtInt2(raw.div)}`;
                  return `${tooltipCtx.dataset.label}：$${fmtNum2(raw.y, 2)}`;
                }
              }
            }
          },
          scales: {
            x: { type: "category", labels, ticks: { color: c.text, maxTicksLimit: 10 }, grid: { color: c.grid } },
            y: { ticks: { color: c.text }, grid: { color: c.grid } }
          }
        }
      });
    }
    return {
      chartGridColors,
      destroyChart,
      destroyAllCharts,
      renderDashboard,
      renderChartNavHistory,
      renderChartAllocation,
      renderChartRealizedTrend,
      renderChartPnlRank,
      renderDayTradeChart,
      renderDayTradeTrendChart,
      renderDrawerTrajectoryChart
    };
  }

  // src/portfolio/tables.js
  function createTablesManager(ctx2) {
    let isSyncingSymbolInput = false;
    let editingLoanId = null;
    let latestTargetFootStats = null;
    function renderCodeDatalist(prefix = "") {
      const dl = document.getElementById("stockDatalist");
      if (!dl) return;
      const appData2 = ctx2.getAppData();
      const p = String(prefix || "").trim().toUpperCase();
      const seen = /* @__PURE__ */ new Set();
      const opts = [];
      for (const s of appData2.stocks || []) {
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
      dl.innerHTML = opts.join("");
    }
    function renderNameDatalist(keyword = "") {
      const dl = document.getElementById("stockNameDatalist");
      if (!dl) return;
      const appData2 = ctx2.getAppData();
      const k = String(keyword || "").trim().toUpperCase();
      const seen = /* @__PURE__ */ new Set();
      const opts = [];
      for (const s of appData2.stocks || []) {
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
      dl.innerHTML = opts.join("");
    }
    function renderDayTradeDatalist(keyword = "") {
      const dl = document.getElementById("dtStockDatalist");
      if (!dl) return;
      const appData2 = ctx2.getAppData();
      const k = String(keyword || "").trim().toUpperCase();
      const seen = /* @__PURE__ */ new Set();
      const opts = [];
      for (const s of appData2.stocks || []) {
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
      dl.innerHTML = opts.join("");
    }
    function populateStockDatalistAndCategoryFilter() {
      const appData2 = ctx2.getAppData();
      const uiState2 = ctx2.uiState;
      renderCodeDatalist(document.getElementById("txCode")?.value || "");
      renderNameDatalist(document.getElementById("txName")?.value || "");
      renderDayTradeDatalist(document.getElementById("dtCodeOrName")?.value || "");
      const sel = document.getElementById("selectCategoryFilter");
      const cats = Array.from(new Set(appData2.stocks.map((s) => s.category || "個股")));
      const cur = uiState2.categoryFilter;
      sel.innerHTML = `<option value="ALL">全部分類 (${appData2.stocks.length})</option>` + cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
      sel.value = cats.includes(cur) || cur === "ALL" ? cur : "ALL";
    }
    function renderStockTable() {
      const appData2 = ctx2.getAppData();
      const latestSummary2 = ctx2.getLatestSummary();
      const { uiState: uiState2, fmtInt: fmtInt2, fmtNum: fmtNum2, fmtSigned: fmtSigned2, fmtPct: fmtPct2, pnlClass: pnlClass2, showToast: showToast2 } = ctx2;
      const q = uiState2.searchQuery.trim().toLowerCase();
      const stockMap = new Map(appData2.stocks.map((st) => [st.code, st]));
      const notesByCode = (typeof ctx2.getNotesByCode === "function" ? ctx2.getNotesByCode() : null) || {};
      let rows = latestSummary2.stockMetrics.filter((m) => {
        if (uiState2.holdingOnly && !(m.hasPosition || m.shares > 0)) return false;
        if (uiState2.categoryFilter !== "ALL" && m.category !== uiState2.categoryFilter) return false;
        if (q) {
          const st = stockMap.get(m.code) || {};
          const { analysis: ana } = resolveStockAnalysis(st, notesByCode);
          const text = `${m.code} ${m.name} ${m.category} ${ana.thesis || ""} ${ana.outlook || ""}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      });
      const dir = uiState2.sortDir === "asc" ? 1 : -1;
      rows.sort((a, b) => {
        const va = a[uiState2.sortKey];
        const vb = b[uiState2.sortKey];
        if (typeof va === "string" || typeof vb === "string") {
          return String(va || "").localeCompare(String(vb || "")) * dir;
        }
        const na = va === null || va === void 0 ? -Infinity : Number(va);
        const nb = vb === null || vb === void 0 ? -Infinity : Number(vb);
        return (na - nb) * dir;
      });
      const tbody = document.getElementById("stockTableBody");
      const tfoot = document.getElementById("stockTableFoot");
      if (rows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="11" class="py-10 text-center text-slate-400">沒有符合條件的標的</td></tr>`;
        if (tfoot) tfoot.innerHTML = "";
        return;
      }
      const horizonOverride = uiState2.targetView && ["short", "medium", "long"].includes(uiState2.targetView) ? uiState2.targetView : null;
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
        weightedItems: []
      };
      const renderMiniHorizonsLine = (horizons) => {
        if (!horizons || typeof horizons !== "object") return "";
        const defs = [
          { k: "short", l: "短" },
          { k: "medium", l: "中" },
          { k: "long", l: "長" }
        ];
        const parts = [];
        for (const d of defs) {
          const it = horizons[d.k];
          if (!it || typeof it !== "object") continue;
          const b = it.bias === "bull" ? "bull" : it.bias === "bear" ? "bear" : "neutral";
          const txt = b === "bull" ? "偏多" : b === "bear" ? "偏空" : "中性";
          parts.push(`<span class="tp-horizon-dot-item"><span class="tp-horizon-dot is-${b}"></span><span>${d.l}${txt}</span></span>`);
        }
        if (!parts.length) return "";
        return `<div class="tp-horizons-mini-row">${parts.join('<span class="tp-horizons-mini-sep">·</span>')}</div>`;
      };
      tbody.innerHTML = rows.map((m) => {
        const st = stockMap.get(m.code) || {};
        const hasPos = m.hasPosition || m.shares > 0;
        const tpMeta = resolveTargetPriceMeta(st, notesByCode, { horizonOverride });
        const effTarget = tpMeta.targetPrice;
        let effProgressPct = m.targetProgressPct;
        if (effTarget && m.currentPrice > 0) {
          const base = m.stopLossPrice && m.stopLossPrice < effTarget ? m.stopLossPrice : m.avgCost > 0 && m.avgCost < effTarget ? m.avgCost : 0;
          effProgressPct = effTarget > base ? Math.max(0, Math.min(120, (m.currentPrice - base) / (effTarget - base) * 100)) : m.currentPrice >= effTarget ? 100 : 0;
        }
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
              contrib
            });
          }
        }
        const tpOriginBtn = effTarget && tpMeta && tpMeta.sourceKey ? `<button type="button" class="tp-origin-badge ${tpMeta.badgeClass}" data-target-origin-code="${escapeHtml(m.code)}" aria-label="查看 ${escapeHtml(m.code)} 目標價來源與算式">${tpMeta.icon} ${escapeHtml(tpMeta.shortLabel)}</button>` : "";
        const horizonLabel = tpMeta.horizonShort ? `(${escapeHtml(tpMeta.horizonShort)})` : "";
        const upsidePct = effTarget && m.currentPrice > 0 ? (effTarget - m.currentPrice) / m.currentPrice * 100 : null;
        let alertBadge = "";
        if (effTarget && m.currentPrice >= effTarget) {
          alertBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded rise-bg border font-semibold">🎯 達目標價</span>`;
        } else if (m.stopLossPrice && m.shares > 0 && m.currentPrice <= m.stopLossPrice) {
          alertBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 border border-amber-500/40 font-semibold">⚠ 觸及停損</span>`;
        }
        let maintBadge = "";
        if (m.maintenanceRatio !== null && m.maintenanceRatio !== void 0) {
          const mr = m.maintenanceRatio * 100;
          const mCls = mr < 130 ? "maint-pill-danger" : mr < 140 ? "maint-pill-warn" : "maint-pill-safe";
          maintBadge = `<span class="${mCls}">維持 ${mr.toFixed(0)}%${mr < 130 ? "!" : ""}</span>`;
        }
        const nextDiv = st.dividendInfo && st.dividendInfo.nextDividend;
        const todayIso = todayLocalISO();
        let divBadge = "";
        if (nextDiv && nextDiv.status === "已公告" && nextDiv.exDate && nextDiv.exDate >= todayIso) {
          const cashVal = Number(nextDiv.cashDividend) || 0;
          divBadge = `<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 border border-sky-500/30 font-medium whitespace-nowrap">💰 ${escapeHtml(String(nextDiv.exDate).slice(5))} 除息 ${cashVal > 0 ? "$" + cashVal : ""}</span>`;
        }
        const progHtml = effTarget && effProgressPct !== null || divBadge || maintBadge ? `<div class="flex items-center flex-wrap gap-1.5">
                ${effTarget && effProgressPct !== null ? `<div class="flex-1 min-w-[52px] max-w-[72px] h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden"><div class="h-full ${m.currentPrice >= effTarget ? "bg-rose-500" : "bg-sky-500"}" style="width:${Math.min(100, Math.max(0, effProgressPct)).toFixed(0)}%"></div></div><span class="text-[10px] tabular-nums text-slate-400${tpMeta.isGlobalOverride ? " tp-horizon-override-lbl" : ""}">目標${horizonLabel} ${fmtNum2(effTarget, 1)}</span>${tpOriginBtn}${upsidePct !== null && m.currentPrice < effTarget ? `<span class="text-[10px] tabular-nums ${pnlClass2(upsidePct)}">${upsidePct >= 0 ? "+" : ""}${upsidePct.toFixed(1)}%</span>` : ""}` : ""}
                ${maintBadge}${alertBadge}${divBadge}
              </div>` : "";
        const miniHorizonsHtml = renderMiniHorizonsLine(tpMeta.horizons);
        const hasCreditPos = (m.marginShares || 0) > 0 || (m.shortShares || 0) > 0;
        const posBadgesHtml = hasCreditPos ? `<div class="flex flex-wrap justify-end gap-1 mt-0.5">
              ${(m.spotShares || 0) > 0 ? `<span class="pos-tag-spot">現 ${fmtInt2(m.spotShares)}</span>` : ""}
              ${(m.marginShares || 0) > 0 ? `<span class="pos-tag-margin">資 ${fmtInt2(m.marginShares)}</span>` : ""}
              ${(m.shortShares || 0) > 0 ? `<span class="pos-tag-short">券 -${fmtInt2(m.shortShares)}</span>` : ""}
            </div>` : "";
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
            <div>${m.shares > 0 ? fmtInt2(m.shares) : m.shortShares > 0 ? "-" + fmtInt2(m.shortShares) : "0"}</div>
            ${posBadgesHtml}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums">${hasPos ? fmtNum2(m.avgCost, 2) : "--"}</td>
          <td class="py-2.5 px-2 text-right tabular-nums font-medium">${hasPos ? "$" + fmtInt2(m.marketValue) : "--"}</td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass2(m.unrealizedPnl)}">
            ${hasPos ? `<div>${fmtSigned2(m.unrealizedPnl)}</div><div class="text-[10px]">${fmtPct2(m.unrealizedRoi, 2)}</div>` : "--"}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass2(m.realizedPnl)}">
            <div>${fmtSigned2(m.realizedPnl)}</div>
            ${m.totalDividends > 0 ? `<div class="text-[10px] text-sky-400">息 $${fmtInt2(m.totalDividends)}</div>` : ""}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold ${pnlClass2(m.totalPnl)}">
            <div>${fmtSigned2(m.totalPnl)}</div>
            <div class="text-[10px] font-normal">${fmtPct2(m.totalRoi, 2)}</div>
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums ${pnlClass2(m.xirr)}">${fmtPct2(m.xirr, 2)}</td>
          <td class="py-2.5 px-2 max-w-[260px]">
            ${progHtml || '<div class="text-[11px] text-slate-400">尚未設定目標價</div>'}
            ${miniHorizonsHtml}
          </td>
        </tr>`;
      }).join("");
      if (tfoot) {
        const unrealPct = footAgg.totalCostBase > 0 ? footAgg.totalUnrealized / footAgg.totalCostBase : null;
        const totalRoi = footAgg.totalBuyCost > 0 ? footAgg.totalPnl / footAgg.totalBuyCost : null;
        const weightedUpside = footAgg.weightedUpsideDen > 0 ? footAgg.weightedUpsideNum / footAgg.weightedUpsideDen : null;
        const viewLabelMap = { short: "看短（1～3 月）", medium: "看中（2～4 季）", long: "看長（1～3 年+）" };
        latestTargetFootStats = {
          viewKey: horizonOverride || "stock",
          viewLabel: horizonOverride ? viewLabelMap[horizonOverride] : "各股設定",
          count: footAgg.count,
          targetCount: footAgg.targetCount,
          reachedCount: footAgg.reachedCount,
          weightedUpsideNum: footAgg.weightedUpsideNum,
          weightedUpsideDen: footAgg.weightedUpsideDen,
          weightedUpside,
          items: footAgg.weightedItems.slice().sort((a, b) => b.marketValue - a.marketValue)
        };
        tfoot.innerHTML = `
        <tr>
          <td class="py-2.5 px-2 whitespace-nowrap font-semibold">小計（共 ${footAgg.count} 檔）</td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2"></td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap">$${fmtInt2(footAgg.totalNetValue)}</td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass2(footAgg.totalUnrealized)}">
            <div>${fmtSigned2(footAgg.totalUnrealized)}</div>
            ${unrealPct !== null ? `<div class="text-[10px] font-normal">${fmtPct2(unrealPct, 2)}</div>` : ""}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass2(footAgg.totalRealized)}">
            <div>${fmtSigned2(footAgg.totalRealized)}</div>
            ${footAgg.totalDividends > 0 ? `<div class="text-[10px] font-normal text-sky-400">息 $${fmtInt2(footAgg.totalDividends)}</div>` : ""}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums font-semibold whitespace-nowrap ${pnlClass2(footAgg.totalPnl)}">
            <div>${fmtSigned2(footAgg.totalPnl)}</div>
            ${totalRoi !== null ? `<div class="text-[10px] font-normal">${fmtPct2(totalRoi, 2)}</div>` : ""}
          </td>
          <td class="py-2.5 px-2 text-right tabular-nums text-slate-400">--</td>
          <td class="py-2.5 px-2 whitespace-nowrap text-[11px]">
            ${footAgg.targetCount > 0 ? `<span>達標 ${footAgg.reachedCount}/${footAgg.targetCount} 檔</span><span class="opacity-50 mx-1.5">｜</span><span class="text-slate-400">淨值加權空間</span> <span class="tabular-nums font-semibold ${pnlClass2(weightedUpside)}">${weightedUpside !== null ? fmtPct2(weightedUpside, 2) : "--"}</span> ${renderGuideBadgeHtml("stock-weighted-upside", "查看淨值加權空間實數算式")}` : `<span class="text-slate-400">無目標價設定</span> ${renderGuideBadgeHtml("stock-weighted-upside", "查看淨值加權空間說明")}`}
          </td>
        </tr>
      `;
      }
      tbody.querySelectorAll(".stock-row").forEach((tr) => {
        tr.addEventListener("click", (e) => {
          if (e.target.closest?.(".tp-origin-badge")) return;
          ctx2.drawer.openDrawer(tr.dataset.code);
        });
      });
      tbody.querySelectorAll(".stock-analysis-link, .inline-price-cell").forEach((el) => {
        el.addEventListener("click", (e) => e.stopPropagation());
      });
      tbody.querySelectorAll(".inline-price-input").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const code = e.target.dataset.inlinePrice;
          const nextPrice = parseFloat(e.target.value);
          if (!Number.isFinite(nextPrice) || nextPrice < 0) return;
          const st = appData2.stocks.find((s) => s.code === code);
          if (st && st.currentPrice !== nextPrice) {
            st.currentPrice = nextPrice;
            ctx2.saveState("手動修改現價");
            ctx2.recomputeAndRenderAll();
            showToast2(`已更新 ${st.code} ${st.name} 現價為 ${nextPrice}`, "success");
          }
        });
      });
    }
    function resolveDtPresetDates(preset, todayIso) {
      if (!preset || preset === "ALL") return { from: "", to: "" };
      if (preset === "MTD") return { from: `${todayIso.slice(0, 7)}-01`, to: todayIso };
      if (preset === "YTD") return { from: `${todayIso.slice(0, 4)}-01-01`, to: todayIso };
      const d = /* @__PURE__ */ new Date(`${todayIso}T00:00:00Z`);
      if (preset === "3M") {
        d.setUTCMonth(d.getUTCMonth() - 3);
        return { from: d.toISOString().slice(0, 10), to: todayIso };
      }
      if (preset === "1Y") {
        d.setUTCFullYear(d.getUTCFullYear() - 1);
        return { from: d.toISOString().slice(0, 10), to: todayIso };
      }
      return { from: "", to: "" };
    }
    function renderDayTradeTab() {
      const appData2 = ctx2.getAppData();
      const { uiState: uiState2, fmtSigned: fmtSigned2, pnlClass: pnlClass2, showToast: showToast2 } = ctx2;
      const allList = appData2.dayTrades || [];
      const dateFiltered = filterDayTradesByRange(allList, {
        from: uiState2.dtDateFrom,
        to: uiState2.dtDateTo
      });
      const fromInp = document.getElementById("dtFilterFrom");
      const toInp = document.getElementById("dtFilterTo");
      const badgeEl = document.getElementById("dtFilterSummaryBadge");
      const clearDtBtn = document.getElementById("btnClearDtDateFilter");
      if (fromInp && fromInp.value !== (uiState2.dtDateFrom || "")) fromInp.value = uiState2.dtDateFrom || "";
      if (toInp && toInp.value !== (uiState2.dtDateTo || "")) toInp.value = uiState2.dtDateTo || "";
      const hasDateFilter = Boolean(uiState2.dtDateFrom || uiState2.dtDateTo);
      if (clearDtBtn) clearDtBtn.classList.toggle("hidden", !hasDateFilter);
      if (badgeEl) {
        if (hasDateFilter) {
          let s = uiState2.dtDateFrom || "最早";
          let e = uiState2.dtDateTo || "最新";
          if (uiState2.dtDateFrom && uiState2.dtDateTo && uiState2.dtDateFrom > uiState2.dtDateTo) {
            s = uiState2.dtDateTo;
            e = uiState2.dtDateFrom;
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
        { t: "總當沖筆數", v: `${totalCount} 筆`, cls: "" },
        { t: "當沖整體勝率", v: `${(winRate * 100).toFixed(1)}%`, cls: winRate >= 0.5 ? "rise-text" : "fall-text" },
        { t: "累計當沖淨損益", v: fmtSigned2(totalPnl), cls: pnlClass2(totalPnl) },
        { t: "平均單筆損益", v: fmtSigned2(avgPnl), cls: pnlClass2(avgPnl) },
        { t: "單筆最佳 / 最差", v: `${fmtSigned2(maxWin)} / ${fmtSigned2(maxLoss)}`, cls: "text-sm sm:text-base" }
      ];
      document.getElementById("dtKpiGrid").innerHTML = cards.map(
        (c) => `
      <div class="rounded-2xl bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 p-4 shadow-sm">
        <div class="text-xs text-slate-500 dark:text-slate-400">${c.t}</div>
        <div class="text-lg sm:text-xl font-bold mt-1 tabular-nums ${c.cls}">${c.v}</div>
      </div>`
      ).join("");
      const byStock = /* @__PURE__ */ new Map();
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
      ctx2.charts.renderDayTradeChart(agg);
      const trendSeries = calcDayTradePeriodSeries(dateFiltered, {
        period: uiState2.dtTrendPeriod || "month",
        fillEmpty: true
      });
      ctx2.charts.renderDayTradeTrendChart(trendSeries, uiState2.dtTrendPeriod || "month");
      const filtered = filterDayTradesByRange(dateFiltered, { query: uiState2.dtSearch }).sort((a, b) => a.date > b.date ? -1 : a.date < b.date ? 1 : 0);
      const subEl = document.getElementById("dtTableSubtotal");
      if (subEl) {
        const tCnt = filtered.length;
        const tWins = filtered.filter((d) => Number(d.netPnl) > 0).length;
        const tWr = tCnt > 0 ? (tWins / tCnt * 100).toFixed(1) : "0.0";
        const tPnl = filtered.reduce((s, d) => s + (Number(d.netPnl) || 0), 0);
        subEl.innerHTML = `顯示 ${tCnt} 筆 ｜ 勝率 ${tWr}% ｜ 淨損益 <span class="font-semibold ${pnlClass2(tPnl)}">${fmtSigned2(tPnl)}</span>`;
      }
      document.getElementById("dtTableBody").innerHTML = filtered.length ? filtered.map(
        (d) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-2 px-2 font-mono">${escapeHtml(d.date)}</td>
        <td class="py-2 px-2 font-mono">${escapeHtml(d.code || "--")}</td>
        <td class="py-2 px-2 font-medium">${escapeHtml(d.name)}</td>
        <td class="py-2 px-2 text-right tabular-nums font-semibold ${pnlClass2(d.netPnl)}">${fmtSigned2(d.netPnl)}</td>
        <td class="py-2 px-2">
          <span class="text-[10px] px-2 py-0.5 rounded-full ${d.linkedToLedger ? "bg-slate-100 dark:bg-slate-800 text-slate-400" : "bg-sky-500/15 text-sky-400"}">
            ${d.linkedToLedger ? "僅供統計（已計入個股明細）" : "計入帳上淨值"}
          </span>
        </td>
        <td class="py-2 px-2 text-right">
          <button type="button" data-del-dt="${escapeHtml(d.id)}" class="text-rose-500 hover:underline text-xs">刪除</button>
        </td>
      </tr>`
      ).join("") : `<tr><td colspan="6" class="py-8 text-center text-slate-400">所選時間範圍或搜尋條件下無當沖紀錄</td></tr>`;
      document.querySelectorAll("[data-del-dt]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.delDt;
          appData2.dayTrades = appData2.dayTrades.filter((x) => x.id !== id);
          ctx2.saveState("刪除當沖紀錄");
          ctx2.recomputeAndRenderAll();
          showToast2("已刪除該筆當沖紀錄", "info");
        });
      });
    }
    function renderLoanLedgerSection() {
      const appData2 = ctx2.getAppData();
      const latestSummary2 = ctx2.getLatestSummary();
      const { fmtInt: fmtInt2, showToast: showToast2 } = ctx2;
      const loanState = calcLoanStateAtDate(appData2, todayLocalISO());
      const loans = loanState.loans;
      const strip = document.getElementById("loanSummaryStrip");
      if (strip) {
        strip.innerHTML = `
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">累計實拿撥款</div>
          <div class="font-bold tabular-nums mt-0.5">$${fmtInt2(loanState.disbursedCash)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">目前總剩餘貸款</div>
          <div class="font-bold tabular-nums mt-0.5 text-amber-500">$${fmtInt2(loanState.totalLoanBalance)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">累計已繳款</div>
          <div class="font-bold tabular-nums mt-0.5">$${fmtInt2(loanState.totalBankPayments)}</div>
        </div>
        <div class="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-2.5">
          <div class="text-[10px] text-slate-400">帳上可用現金</div>
          <div class="font-bold tabular-nums mt-0.5 text-sky-400">$${fmtInt2(latestSummary2 ? latestSummary2.cashBalance : 0)}</div>
        </div>`;
      }
      const settleSel = document.getElementById("loanSettledId");
      if (settleSel) {
        const curSettle = settleSel.value;
        const candidates = loans.filter((l) => l.id !== editingLoanId && !l.isSettled);
        settleSel.innerHTML = `<option value="">無（新借款／增貸）</option>` + candidates.map((l) => `<option value="${escapeHtml(l.id)}">結清：${escapeHtml(l.name)}（餘額 $${fmtInt2(l.currentBalance)}）</option>`).join("");
        if (candidates.some((l) => l.id === curSettle)) settleSel.value = curSettle;
      }
      const mpLoanSel = document.getElementById("mpLoanId");
      if (mpLoanSel) {
        const curVal = mpLoanSel.value;
        mpLoanSel.innerHTML = loans.length > 0 ? loans.map((l) => `<option value="${escapeHtml(l.id)}">${escapeHtml(l.name)}${l.isSettled ? " (已結清)" : ` (餘 $${fmtInt2(l.currentBalance)})`}</option>`).join("") + `<option value="__ALL__">全戶合計總餘額覆寫</option>` : `<option value="">（尚未建立借款）</option>`;
        if (curVal && Array.from(mpLoanSel.options).some((o) => o.value === curVal)) mpLoanSel.value = curVal;
      }
      const loanBody = document.getElementById("loanListBody");
      if (!loanBody) return;
      if (loans.length === 0) {
        loanBody.innerHTML = `<tr><td colspan="6" class="py-3 text-center text-slate-400">尚無借款紀錄（若使用純自有資金可略過，直接於下方「資金入金／出金」記帳）</td></tr>`;
        return;
      }
      loanBody.innerHTML = loans.map(
        (l) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40 ${l.isSettled ? "row-dimmed" : ""}">
        <td class="py-1.5 px-2 font-mono text-slate-400 whitespace-nowrap">${escapeHtml(l.date || "期初")}</td>
        <td class="py-1.5 px-2 font-medium">
          ${escapeHtml(l.name)}
          ${l.isSettled ? '<span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-400">已轉貸結清</span>' : ""}
          ${l.note ? `<div class="text-[10px] text-slate-400">${escapeHtml(l.note)}</div>` : ""}
        </td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt2(l.principal)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums text-sky-400">$${fmtInt2(l.netCashIn)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums font-semibold ${l.currentBalance > 0 ? "text-amber-500" : "text-slate-400"}">$${fmtInt2(l.currentBalance)}</td>
        <td class="py-1.5 px-2 text-right whitespace-nowrap">
          <button type="button" data-edit-loan="${escapeHtml(l.id)}" class="text-sky-400 hover:underline mr-2">編輯</button>
          <button type="button" data-del-loan="${escapeHtml(l.id)}" class="text-rose-500 hover:underline">刪除</button>
        </td>
      </tr>`
      ).join("");
      loanBody.querySelectorAll("[data-edit-loan]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const l = (appData2.loanConfig.loans || []).find((x) => x.id === btn.dataset.editLoan);
          if (!l) return;
          editingLoanId = l.id;
          document.getElementById("loanDate").value = l.date || "";
          document.getElementById("loanName").value = l.name || "";
          document.getElementById("loanPrincipal").value = l.principal || "";
          document.getElementById("loanNetCashIn").value = l.netCashIn ?? l.principal ?? "";
          document.getElementById("loanNote").value = l.note || "";
          renderLoanLedgerSection();
          const settleEl = document.getElementById("loanSettledId");
          if (settleEl) settleEl.value = l.settledLoanId || "";
          const submitBtn = document.getElementById("btnSubmitLoan");
          if (submitBtn) submitBtn.textContent = "更新借款";
          document.getElementById("btnCancelEditLoan")?.classList.remove("hidden");
        });
      });
      loanBody.querySelectorAll("[data-del-loan]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.delLoan;
          appData2.loanConfig.loans = (appData2.loanConfig.loans || []).filter((l) => l.id !== id);
          appData2.loanConfig.bankDisbursement = appData2.loanConfig.loans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
          if (editingLoanId === id) resetLoanForm();
          ctx2.saveState("刪除借款紀錄");
          ctx2.recomputeAndRenderAll();
          showToast2("已刪除該筆借款並重算全部指標", "info");
        });
      });
    }
    function resetLoanForm() {
      editingLoanId = null;
      document.getElementById("loanDate").value = todayLocalISO();
      document.getElementById("loanName").value = "";
      document.getElementById("loanPrincipal").value = "";
      document.getElementById("loanNetCashIn").value = "";
      document.getElementById("loanSettledId").value = "";
      document.getElementById("loanNote").value = "";
      const submitBtn = document.getElementById("btnSubmitLoan");
      if (submitBtn) submitBtn.textContent = "+ 新增借款";
      document.getElementById("btnCancelEditLoan")?.classList.add("hidden");
    }
    function renderLedgerTab() {
      const appData2 = ctx2.getAppData();
      const latestSummary2 = ctx2.getLatestSummary();
      const { fmtInt: fmtInt2, fmtSigned: fmtSigned2, fmtPct: fmtPct2, pnlClass: pnlClass2, showToast: showToast2 } = ctx2;
      renderLoanLedgerSection();
      const loanNameMap = new Map((appData2.loanConfig && appData2.loanConfig.loans || []).map((l) => [l.id, l.name]));
      const mps = [...appData2.monthlyPayments || []].sort((a, b) => a.date > b.date ? -1 : 1);
      document.getElementById("mpTableBody").innerHTML = mps.map((mp) => {
        const loanLabel = mp.loanId === "__ALL__" ? "全戶覆寫" : loanNameMap.get(mp.loanId) || (loanNameMap.size <= 1 ? Array.from(loanNameMap.values())[0] || "--" : "--");
        return `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-1.5 px-2 font-mono">${escapeHtml(mp.date)}</td>
        <td class="py-1.5 px-2 text-slate-400 truncate loan-label-cell">${escapeHtml(loanLabel)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt2(mp.amount)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">${mp.balance !== null && mp.balance !== void 0 ? "$" + fmtInt2(mp.balance) : "--"}</td>
        <td class="py-1.5 px-2 text-right">
          <button type="button" data-del-mp="${escapeHtml(mp.id)}" class="text-rose-500 hover:underline">刪除</button>
        </td>
      </tr>`;
      }).join("");
      document.querySelectorAll("[data-del-mp]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.delMp;
          appData2.monthlyPayments = appData2.monthlyPayments.filter((m) => m.id !== id);
          ctx2.saveState("刪除每月繳款");
          ctx2.recomputeAndRenderAll();
        });
      });
      const cfs = [...appData2.capitalFlows || []].sort((a, b) => a.date > b.date ? -1 : 1);
      const netCapIn = getCumulativeCapitalIn(cfs);
      document.getElementById("capitalFlowSummaryBadge").textContent = `累計自有淨入金 ${fmtSigned2(netCapIn)} 元`;
      document.getElementById("cfTableBody").innerHTML = cfs.length ? cfs.map((cf) => {
        const signedAmt = cf.type === "出金" ? -Math.abs(Number(cf.amount) || 0) : Math.abs(Number(cf.amount) || 0);
        return `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="py-1.5 px-2 font-mono">${escapeHtml(cf.date)}</td>
            <td class="py-1.5 px-2">
              <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${cf.type === "出金" ? "fall-bg border" : "rise-bg border"}">${escapeHtml(cf.type)}</span>
            </td>
            <td class="py-1.5 px-2 text-right tabular-nums font-semibold ${pnlClass2(signedAmt)}">${fmtSigned2(signedAmt)}</td>
            <td class="py-1.5 px-2 text-slate-400">${escapeHtml(cf.note || "--")}</td>
            <td class="py-1.5 px-2 text-right">
              <button type="button" data-del-cf="${escapeHtml(cf.id)}" class="text-rose-500 hover:underline">刪除</button>
            </td>
          </tr>`;
      }).join("") : `<tr><td colspan="5" class="py-4 text-center text-slate-400">尚無自有資金入金或出金紀錄</td></tr>`;
      document.querySelectorAll("[data-del-cf]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = btn.dataset.delCf;
          appData2.capitalFlows = (appData2.capitalFlows || []).filter((c) => c.id !== id);
          ctx2.saveState("刪除資金進出紀錄");
          ctx2.recomputeAndRenderAll();
          showToast2("已刪除該筆資金紀錄並重算全部指標", "info");
        });
      });
      const annualRows = calcAnnualStats(appData2, latestSummary2);
      const annualTitleEl = document.getElementById("annualStatsTitle");
      if (annualTitleEl) {
        const firstYear = annualRows.length > 0 && annualRows[0].year ? annualRows[0].year : "";
        annualTitleEl.textContent = firstYear ? `全年度績效統計（${firstYear}–至今，自動動態計算）` : "全年度績效統計（自動動態計算）";
      }
      const totDiv = annualRows.reduce((s, r) => s + r.annualDividends, 0);
      const totCap = annualRows.reduce((s, r) => s + r.annualCapitalIn, 0);
      const lastRow = annualRows[annualRows.length - 1];
      document.getElementById("annualStatsBody").innerHTML = annualRows.map(
        (a) => `
      <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
        <td class="py-1.5 px-2 font-mono font-semibold whitespace-nowrap">${escapeHtml(a.year)}${a.isLive ? '<span class="ml-1 text-[10px] px-1 py-0.5 rounded bg-sky-500/15 text-sky-400">即時</span>' : ""}</td>
        <td class="py-1.5 px-2 font-mono text-slate-400 whitespace-nowrap">${escapeHtml(a.date)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums">$${fmtInt2(a.totalNav)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums font-medium ${pnlClass2(a.netProfitAfterLoan)}">${fmtSigned2(a.netProfitAfterLoan)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${a.annualCapitalIn ? "text-sky-400 font-medium" : "text-slate-400"}">${a.annualCapitalIn ? fmtSigned2(a.annualCapitalIn) : "--"}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass2(a.annualNavDiff)}">${fmtSigned2(a.annualNavDiff)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass2(a.annualProfitDiff)}">${fmtSigned2(a.annualProfitDiff)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums ${pnlClass2(a.annualReturnPct)}">${fmtPct2(a.annualReturnPct, 2)}</td>
        <td class="py-1.5 px-2 text-right tabular-nums text-sky-400">$${fmtInt2(a.annualDividends)}</td>
      </tr>`
      ).join("") + (lastRow ? `
      <tr class="border-t-2 border-slate-300 dark:border-slate-700 font-semibold bg-slate-50/70 dark:bg-slate-900/50">
        <td class="py-2 px-2" colspan="2">累計 (${annualRows[0].year}–${lastRow.year})</td>
        <td class="py-2 px-2 text-right tabular-nums">$${fmtInt2(lastRow.totalNav)}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass2(lastRow.netProfitAfterLoan)}">${fmtSigned2(lastRow.netProfitAfterLoan)}</td>
        <td class="py-2 px-2 text-right tabular-nums text-sky-400">${totCap ? fmtSigned2(totCap) : "--"}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass2(lastRow.totalNav - (latestSummary2.bankDisbursement || 0) - totCap)}">${fmtSigned2(lastRow.totalNav - (latestSummary2.bankDisbursement || 0) - totCap)}</td>
        <td class="py-2 px-2 text-right tabular-nums ${pnlClass2(lastRow.netProfitAfterLoan)}">${fmtSigned2(lastRow.netProfitAfterLoan)}</td>
        <td class="py-2 px-2 text-right tabular-nums">--</td>
        <td class="py-2 px-2 text-right tabular-nums text-sky-400">$${fmtInt2(totDiv)}</td>
      </tr>` : "");
    }
    function autoFillCreditDefaultsFromPosition(force = false) {
      const type = document.getElementById("txType").value;
      const code = document.getElementById("txCode").value.trim().toUpperCase();
      const shares = parseFloat(document.getElementById("txShares").value) || 0;
      const date = document.getElementById("txDate").value || todayLocalISO();
      const latestSummary2 = ctx2.getLatestSummary();
      const m = latestSummary2 ? latestSummary2.stockMetrics.find((x) => x.code === code) : null;
      const rateEl = document.getElementById("txMarginRate");
      const loanEl = document.getElementById("txMarginLoan");
      const intEl = document.getElementById("txInterest");
      const smEl = document.getElementById("txShortMargin");
      const scEl = document.getElementById("txShortCollateral");
      if (type === "融資賣出" || type === "現金償還") {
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
      } else if (type === "融券買進") {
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
      const type = document.getElementById("txType").value;
      const code = (document.getElementById("txCode")?.value || "").trim().toUpperCase();
      const name = (document.getElementById("txName")?.value || "").trim();
      const date = (document.getElementById("txDate")?.value || "").trim();
      const category = document.getElementById("txCategory").value.trim() || "個股";
      const market = document.getElementById("txMarket").value || "TWSE";
      const price = parseFloat(document.getElementById("txPrice").value) || 0;
      const shares = parseFloat(document.getElementById("txShares").value) || 0;
      const discount = parseFloat(document.getElementById("txDiscount").value) || 0.18;
      const minFeeRaw = parseFloat(document.getElementById("txMinFee").value);
      const minFee = Number.isFinite(minFeeRaw) && minFeeRaw >= 0 ? minFeeRaw : 20;
      const isDayTrade = type === "賣出" && document.getElementById("txIsDayTrade").checked;
      const dividend = parseFloat(document.getElementById("txDividend").value) || 0;
      const incomeTax = parseFloat(document.getElementById("txIncomeTax").value) || 0;
      const wireFee = parseFloat(document.getElementById("txWireFee").value) || 0;
      const ratioRaw = document.getElementById("txMarginRatio")?.value;
      const loanRaw = document.getElementById("txMarginLoan")?.value;
      const smRaw = document.getElementById("txShortMargin")?.value;
      const scRaw = document.getElementById("txShortCollateral")?.value;
      const bfRaw = document.getElementById("txBorrowFee")?.value;
      const intRaw = document.getElementById("txInterest")?.value;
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
        marginLoan: loanRaw !== void 0 && loanRaw !== "" ? parseFloat(loanRaw) : null,
        shortMargin: smRaw !== void 0 && smRaw !== "" ? parseFloat(smRaw) : null,
        shortCollateral: scRaw !== void 0 && scRaw !== "" ? parseFloat(scRaw) : null,
        borrowFeeRate: DEFAULT_BORROW_FEE_RATE,
        borrowFee: bfRaw !== void 0 && bfRaw !== "" ? parseFloat(bfRaw) : null,
        interest: intRaw ? parseFloat(intRaw) : 0,
        fee: type === "現金償還" ? parseFloat(document.getElementById("txFee").value) || 0 : null
      });
      document.getElementById("txFeeBefore").value = res.feeBefore.toFixed(2);
      document.getElementById("txFee").value = res.fee.toFixed(2);
      document.getElementById("txTax").value = res.tax.toFixed(2);
      document.getElementById("txNetCashflow").value = res.netCashflow.toFixed(2);
      const taxHintEl = document.getElementById("txTaxRateHint");
      if (taxHintEl) {
        taxHintEl.textContent = res.taxRateReason || "";
      }
      const hintEl = document.getElementById("txCreditCalcHint");
      if (hintEl) {
        if (type === "融資買進") {
          hintEl.textContent = `自動試算融資 $${ctx2.fmtInt(res.marginLoan)} 元（自備款 $${ctx2.fmtInt(Math.max(0, price * shares - res.marginLoan))} + 手續費 $${ctx2.fmtInt(res.fee)}）`;
        } else if (type === "融資賣出") {
          const rateLabel = res.taxRate === 0 ? "0%" : `${(res.taxRate * 100).toFixed(1)}%`;
          hintEl.textContent = `償還融資本金 $${ctx2.fmtInt(res.marginLoan)} + 利息 $${ctx2.fmtInt(res.interest)}（利息依 FIFO 融資批次 × 動用天數÷365 試算，與 AVG／FIFO 成本法無關；指定沖銷批次請以券商對帳單為準，稅率 ${rateLabel}）`;
        } else if (type === "現金償還") {
          hintEl.textContent = `現償本金 $${ctx2.fmtInt(res.marginLoan)} + 利息 $${ctx2.fmtInt(res.interest)}（利息依 FIFO 融資批次試算，與成本法無關；填股數則對應轉現股，股數為 0 且部分還款僅降融資負債）`;
        } else if (type === "融券賣出") {
          hintEl.textContent = `繳交保證金 $${ctx2.fmtInt(res.shortMargin)}｜鎖定擔保品 $${ctx2.fmtInt(res.shortCollateral)}（已扣借券費 $${ctx2.fmtInt(res.borrowFee)}）`;
        } else if (type === "融券買進") {
          hintEl.textContent = `退回保證金 $${ctx2.fmtInt(res.shortMargin)} + 擔保品 $${ctx2.fmtInt(res.shortCollateral)} - 回補價金手續費 + 利息 $${ctx2.fmtInt(res.interest)}`;
        } else {
          hintEl.textContent = "";
        }
      }
    }
    function toggleTxFormVisibility() {
      const type = document.getElementById("txType").value;
      const isDiv = type === "配息";
      const needsPrice = PRICE_TX_TYPES.has(type);
      const isCredit = ["融資買進", "融資賣出", "現金償還", "融券賣出", "融券買進"].includes(type);
      document.getElementById("txTradeFields").classList.toggle("hidden", isDiv);
      document.getElementById("txDivFields").classList.toggle("hidden", !isDiv);
      document.getElementById("wrapTxDayTrade").classList.toggle("hidden", type !== "賣出");
      const wrapPrice = document.getElementById("wrapTxPrice");
      const txPriceEl = document.getElementById("txPrice");
      if (wrapPrice) wrapPrice.classList.toggle("hidden", !needsPrice);
      if (txPriceEl) {
        txPriceEl.required = needsPrice;
        txPriceEl.min = needsPrice ? "0.01" : "0";
        if (!needsPrice) txPriceEl.value = "";
      }
      const creditWrap = document.getElementById("txCreditFields");
      if (creditWrap) creditWrap.classList.toggle("hidden", !isCredit);
      document.getElementById("wrapMarginRatio")?.classList.toggle("hidden", type !== "融資買進" && type !== "融券賣出");
      document.getElementById("wrapMarginLoan")?.classList.toggle("hidden", !["融資買進", "融資賣出", "現金償還"].includes(type));
      document.getElementById("wrapMarginRate")?.classList.toggle("hidden", !["融資買進", "融資賣出", "現金償還"].includes(type));
      document.getElementById("wrapShortMargin")?.classList.toggle("hidden", !["融券賣出", "融券買進"].includes(type));
      document.getElementById("wrapShortCollateral")?.classList.toggle("hidden", type !== "融券買進");
      document.getElementById("wrapBorrowFee")?.classList.toggle("hidden", type !== "融券賣出");
      document.getElementById("wrapCreditInterest")?.classList.toggle("hidden", !["融資賣出", "現金償還", "融券買進"].includes(type));
      const ratioLbl = document.getElementById("lblMarginRatio");
      const ratioInp = document.getElementById("txMarginRatio");
      if (ratioLbl && ratioInp) {
        if (type === "融資買進") {
          ratioLbl.textContent = "融資成數 (%)";
          const market = document.getElementById("txMarket").value;
          ratioInp.placeholder = market === "TPEx" ? "50" : "60";
        } else if (type === "融券賣出") {
          ratioLbl.textContent = "保證金成數 (%)";
          ratioInp.placeholder = "90";
        }
      }
      const loanLbl = document.getElementById("lblMarginLoan");
      if (loanLbl) {
        loanLbl.textContent = type === "融資買進" ? "融資金額 (留空自動算)" : "償還融資本金";
      }
      const smLbl = document.getElementById("lblShortMargin");
      if (smLbl) {
        smLbl.textContent = type === "融券賣出" ? "保證金 (留空自動算)" : "退回融券保證金";
      }
      const intLbl = document.getElementById("lblCreditInterest");
      if (intLbl) {
        intLbl.textContent = type === "融券買進" ? "保證金/擔保品利息 (+)" : "融資利息支出 (-)";
      }
      recalcTxFormFields();
    }
    function applyResolvedSymbol(entry) {
      if (!entry) return;
      const appData2 = ctx2.getAppData();
      const existing = appData2.stocks.find((s) => s.code === entry.code);
      isSyncingSymbolInput = true;
      try {
        document.getElementById("txCode").value = entry.code;
        document.getElementById("txName").value = existing ? existing.name : entry.name;
        document.getElementById("txCategory").value = existing ? existing.category : entry.category;
        document.getElementById("txMarket").value = existing ? existing.market : entry.market;
        if (existing && existing.currentPrice > 0 && !Number(document.getElementById("txPrice").value)) {
          document.getElementById("txPrice").value = existing.currentPrice;
        }
      } finally {
        isSyncingSymbolInput = false;
      }
      autoFillCreditDefaultsFromPosition(false);
      toggleTxFormVisibility();
    }
    function bindTableAndFormEvents() {
      const { uiState: uiState2, fmtInt: fmtInt2, fmtSigned: fmtSigned2, showToast: showToast2 } = ctx2;
      document.getElementById("btnFilterHolding").addEventListener("click", () => {
        uiState2.holdingOnly = true;
        ctx2.saveState();
        ctx2.updateSegmentedButtons();
        renderStockTable();
      });
      document.getElementById("btnFilterAllStocks").addEventListener("click", () => {
        uiState2.holdingOnly = false;
        ctx2.saveState();
        ctx2.updateSegmentedButtons();
        renderStockTable();
      });
      document.querySelectorAll(".stock-target-view-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          uiState2.targetView = btn.dataset.targetView || "stock";
          ctx2.updateSegmentedButtons();
          renderStockTable();
        });
      });
      document.getElementById("selectCategoryFilter").addEventListener("change", (e) => {
        uiState2.categoryFilter = e.target.value;
        renderStockTable();
      });
      const searchInput = document.getElementById("inputStockSearch");
      const clearBtn = document.getElementById("btnClearStockSearch");
      searchInput.addEventListener("input", (e) => {
        uiState2.searchQuery = e.target.value;
        clearBtn.classList.toggle("hidden", !uiState2.searchQuery);
        renderStockTable();
      });
      clearBtn.addEventListener("click", () => {
        searchInput.value = "";
        uiState2.searchQuery = "";
        clearBtn.classList.add("hidden");
        renderStockTable();
      });
      document.querySelectorAll("#tab-stocks th[data-sort]").forEach((th) => {
        th.addEventListener("click", () => {
          const key = th.dataset.sort;
          if (uiState2.sortKey === key) uiState2.sortDir = uiState2.sortDir === "desc" ? "asc" : "desc";
          else {
            uiState2.sortKey = key;
            uiState2.sortDir = key === "code" ? "asc" : "desc";
          }
          renderStockTable();
        });
      });
      document.getElementById("btnOpenDivInferFromStocks")?.addEventListener("click", () => {
        if (ctx2.openDividendInferModal) ctx2.openDividendInferModal("");
      });
      document.getElementById("btnOpenDivInferFromLedger")?.addEventListener("click", () => {
        if (ctx2.openDividendInferModal) ctx2.openDividendInferModal("");
      });
      document.getElementById("btnToggleOfflineImport").addEventListener("click", () => {
        document.getElementById("offlineImportPanel").classList.toggle("hidden");
      });
      document.getElementById("inputPriceFiles").addEventListener("change", (e) => {
        if (e.target.files.length) ctx2.prices.handleOfflinePriceFiles(e.target.files);
        e.target.value = "";
      });
      const dropZone = document.getElementById("priceDropZone");
      ["dragenter", "dragover"].forEach(
        (ev) => dropZone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropZone.classList.add("border-sky-500");
        })
      );
      ["dragleave", "drop"].forEach(
        (ev) => dropZone.addEventListener(ev, (e) => {
          e.preventDefault();
          dropZone.classList.remove("border-sky-500");
        })
      );
      dropZone.addEventListener("drop", (e) => {
        if (e.dataTransfer.files.length) ctx2.prices.handleOfflinePriceFiles(e.dataTransfer.files);
      });
      document.getElementById("dtDate").value = todayLocalISO();
      document.querySelectorAll(".dt-range-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          const preset = btn.dataset.dtRange || "ALL";
          const { from, to } = resolveDtPresetDates(preset, todayLocalISO());
          uiState2.dtRangePreset = preset;
          uiState2.dtDateFrom = from;
          uiState2.dtDateTo = to;
          ctx2.updateSegmentedButtons();
          renderDayTradeTab();
        });
      });
      const handleDtDateChange = () => {
        uiState2.dtDateFrom = document.getElementById("dtFilterFrom")?.value || "";
        uiState2.dtDateTo = document.getElementById("dtFilterTo")?.value || "";
        uiState2.dtRangePreset = uiState2.dtDateFrom || uiState2.dtDateTo ? "CUSTOM" : "ALL";
        ctx2.updateSegmentedButtons();
        renderDayTradeTab();
      };
      document.getElementById("dtFilterFrom")?.addEventListener("change", handleDtDateChange);
      document.getElementById("dtFilterTo")?.addEventListener("change", handleDtDateChange);
      document.getElementById("btnClearDtDateFilter")?.addEventListener("click", () => {
        uiState2.dtRangePreset = "ALL";
        uiState2.dtDateFrom = "";
        uiState2.dtDateTo = "";
        ctx2.updateSegmentedButtons();
        renderDayTradeTab();
      });
      document.querySelectorAll(".dt-trend-period-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          uiState2.dtTrendPeriod = btn.dataset.dtPeriod === "year" ? "year" : "month";
          ctx2.saveState();
          ctx2.updateSegmentedButtons();
          renderDayTradeTab();
        });
      });
      document.getElementById("inputDtSearch").addEventListener("input", (e) => {
        uiState2.dtSearch = e.target.value;
        renderDayTradeTab();
      });
      document.getElementById("dtCodeOrName").addEventListener("input", (e) => {
        renderDayTradeDatalist(e.target.value);
      });
      document.getElementById("formAddDayTrade").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const date = document.getElementById("dtDate").value;
        const q = document.getElementById("dtCodeOrName").value.trim();
        const netPnl = parseFloat(document.getElementById("dtNetPnl").value);
        const linked = document.getElementById("dtLinked").checked;
        if (!date || !q || !Number.isFinite(netPnl)) return;
        const matchedExisting = appData2.stocks.find((s) => s.code === q.toUpperCase() || s.name === q);
        const matchedDict = matchedExisting || lookupStockByCode(q) || lookupStockByName(q);
        const code = matchedDict ? matchedDict.code : /^[0-9A-Z]+$/i.test(q) ? q.toUpperCase() : "";
        const name = matchedDict ? matchedDict.name : q;
        appData2.dayTrades.push({
          id: `dt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          date,
          code,
          name,
          netPnl,
          linkedToLedger: linked,
          note: linked ? "已含於個股買賣明細" : "獨立當沖損益"
        });
        ctx2.saveState("新增當沖紀錄");
        document.getElementById("dtNetPnl").value = "";
        ctx2.recomputeAndRenderAll();
        showToast2("已新增當沖紀錄！", "success");
      });
      document.getElementById("txDate").value = todayLocalISO();
      const handleCodeInput = (e) => {
        if (isSyncingSymbolInput) return;
        const raw = e.target.value;
        renderCodeDatalist(raw);
        const cleaned = raw.trim().toUpperCase().split(/[\s|()（）]+/)[0];
        const appData2 = ctx2.getAppData();
        const existing = appData2.stocks.find((s) => s.code === cleaned);
        const dictHit = existing || lookupStockByCode(cleaned);
        if (dictHit) {
          applyResolvedSymbol(dictHit);
          return;
        }
        if (cleaned.startsWith("00")) {
          document.getElementById("txCategory").value = inferDefaultCategoryByCode(cleaned);
        }
        recalcTxFormFields();
      };
      document.getElementById("txCode").addEventListener("input", handleCodeInput);
      document.getElementById("txCode").addEventListener("change", handleCodeInput);
      const handleNameInput = (e) => {
        if (isSyncingSymbolInput) return;
        const raw = e.target.value;
        renderNameDatalist(raw);
        const trimmed = raw.trim();
        if (!trimmed) return;
        const appData2 = ctx2.getAppData();
        const existing = appData2.stocks.find((s) => s.name === trimmed || s.name.replace(/\s+/g, "") === trimmed.replace(/\s+/g, ""));
        const dictHit = existing || lookupStockByName(trimmed);
        if (dictHit) {
          applyResolvedSymbol(dictHit);
        }
      };
      document.getElementById("txName").addEventListener("input", handleNameInput);
      document.getElementById("txName").addEventListener("change", handleNameInput);
      document.getElementById("txType").addEventListener("change", () => {
        ["txMarginLoan", "txShortMargin", "txShortCollateral", "txBorrowFee", "txInterest"].forEach((id) => {
          const el = document.getElementById(id);
          if (el) el.value = "";
        });
        autoFillCreditDefaultsFromPosition(true);
        toggleTxFormVisibility();
      });
      ["txCategory", "txMarket", "txDate", "txPrice", "txShares", "txDiscount", "txMinFee", "txIsDayTrade", "txDividend", "txIncomeTax", "txWireFee", "txMarginRatio", "txMarginLoan", "txMarginRate", "txShortMargin", "txShortCollateral", "txBorrowFee", "txInterest"].forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener("input", () => {
          if (id === "txShares" || id === "txDate" || id === "txMarginRate") {
            const type = document.getElementById("txType").value;
            if (["融資賣出", "現金償還", "融券買進"].includes(type)) autoFillCreditDefaultsFromPosition(true);
          }
          toggleTxFormVisibility();
        });
        el.addEventListener("change", () => toggleTxFormVisibility());
      });
      document.getElementById("btnRecalcTxForm").addEventListener("click", () => {
        autoFillCreditDefaultsFromPosition(true);
        recalcTxFormFields();
      });
      document.getElementById("formAddTx").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const code = document.getElementById("txCode").value.trim().toUpperCase();
        const name = document.getElementById("txName").value.trim() || code;
        const category = document.getElementById("txCategory").value.trim() || (code.startsWith("00") ? "ETF" : "個股");
        const market = document.getElementById("txMarket").value;
        const type = document.getElementById("txType").value;
        const date = document.getElementById("txDate").value;
        if (!code || !date) return;
        const isPriceType = PRICE_TX_TYPES.has(type);
        const price = parseFloat(document.getElementById("txPrice").value);
        const shares = type === "配息" ? 0 : parseFloat(document.getElementById("txShares").value) || 0;
        if (isPriceType && (!Number.isFinite(price) || price <= 0)) {
          showToast2("成交價格必須大於 0", "error");
          document.getElementById("txPrice")?.focus();
          return;
        }
        if ((isPriceType || type === "配股") && (!Number.isFinite(shares) || shares <= 0)) {
          showToast2("股數必須大於 0", "error");
          document.getElementById("txShares")?.focus();
          return;
        }
        const safePrice = isPriceType ? price : 0;
        let st = appData2.stocks.find((s) => s.code === code);
        if (!st) {
          st = {
            code,
            name,
            category,
            market,
            currentPrice: safePrice,
            analysis: {
              thesis: "",
              outlook: "",
              catalysts: "",
              risks: "",
              targetPrice: null,
              stopLossPrice: null,
              updatedAt: todayLocalISO()
            },
            dividendInfo: {
              frequency: isEtfCategory(category, code) ? "季配/半年配" : "年配",
              nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: "待公告", note: "" },
              history: [],
              updatedAt: todayLocalISO()
            },
            financialReports: {
              quarterly: [],
              annual: [],
              aiAnalysis: { summary: "", model: "", updatedAt: "" },
              updatedAt: todayLocalISO()
            }
          };
          appData2.stocks.push(st);
          registerDynamicStocks([st], true);
        } else if (safePrice > 0 && st.currentPrice <= 0) {
          st.currentPrice = safePrice;
        }
        const discount = parseFloat(document.getElementById("txDiscount").value) || 0.18;
        const minFeeRaw = parseFloat(document.getElementById("txMinFee").value);
        const minFee = Number.isFinite(minFeeRaw) && minFeeRaw >= 0 ? minFeeRaw : 20;
        const loanRaw = document.getElementById("txMarginLoan")?.value;
        const smRaw = document.getElementById("txShortMargin")?.value;
        const scRaw = document.getElementById("txShortCollateral")?.value;
        const bfRaw = document.getElementById("txBorrowFee")?.value;
        const intRaw = document.getElementById("txInterest")?.value;
        const ratioRaw = document.getElementById("txMarginRatio")?.value;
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
          isDayTrade: type === "賣出" && document.getElementById("txIsDayTrade").checked,
          dividend: parseFloat(document.getElementById("txDividend").value) || 0,
          incomeTax: parseFloat(document.getElementById("txIncomeTax").value) || 0,
          wireFee: parseFloat(document.getElementById("txWireFee").value) || 0,
          marginRatio: ratioRaw ? parseFloat(ratioRaw) / 100 : null,
          marginLoan: loanRaw !== void 0 && loanRaw !== "" ? parseFloat(loanRaw) : null,
          shortMargin: smRaw !== void 0 && smRaw !== "" ? parseFloat(smRaw) : null,
          shortCollateral: scRaw !== void 0 && scRaw !== "" ? parseFloat(scRaw) : null,
          borrowFeeRate: DEFAULT_BORROW_FEE_RATE,
          borrowFee: bfRaw !== void 0 && bfRaw !== "" ? parseFloat(bfRaw) : null,
          interest: intRaw ? parseFloat(intRaw) : 0,
          fee: type === "現金償還" ? parseFloat(document.getElementById("txFee").value) || 0 : null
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
          feeBefore: parseFloat(document.getElementById("txFeeBefore").value) || 0,
          fee: parseFloat(document.getElementById("txFee").value) || 0,
          tax: parseFloat(document.getElementById("txTax").value) || 0,
          dividend: type === "配息" ? parseFloat(document.getElementById("txDividend").value) || 0 : 0,
          incomeTax: type === "配息" ? parseFloat(document.getElementById("txIncomeTax").value) || 0 : 0,
          wireFee: type === "配息" ? parseFloat(document.getElementById("txWireFee").value) || 0 : 0,
          netCashflow: parseFloat(document.getElementById("txNetCashflow").value) || 0
        };
        if (["融資買進", "融資賣出", "現金償還"].includes(type)) {
          newTx.marginLoan = Math.round((autoRes.marginLoan || 0) * 100) / 100;
          newTx.marginRate = parseFloat(document.getElementById("txMarginRate")?.value) || DEFAULT_MARGIN_RATE_PCT;
          if (autoRes.interest) newTx.interest = Math.round(autoRes.interest * 100) / 100;
        }
        if (["融券賣出", "融券買進"].includes(type)) {
          newTx.shortMargin = Math.round((autoRes.shortMargin || 0) * 100) / 100;
          newTx.shortCollateral = Math.round((autoRes.shortCollateral || 0) * 100) / 100;
          if (autoRes.borrowFee) newTx.borrowFee = Math.round(autoRes.borrowFee * 100) / 100;
          if (autoRes.interest) newTx.interest = Math.round(autoRes.interest * 100) / 100;
        }
        appData2.transactions.push(newTx);
        ctx2.saveState("新增交易明細", null, { skipBackfillTrigger: true });
        ctx2.recomputeAndRenderAll();
        showToast2(`已新增 ${code} ${st.name} ${type}明細！`, "success");
        if (typeof ctx2.syncAfterLedgerChange === "function") {
          void ctx2.syncAfterLedgerChange({ reason: "add_tx", forceSnapshot: true, warnOnFail: true });
        }
      });
      document.getElementById("loanDate").value = todayLocalISO();
      const syncRefiNetCash = () => {
        const principal = parseFloat(document.getElementById("loanPrincipal").value) || 0;
        const settleId = document.getElementById("loanSettledId").value;
        const netEl = document.getElementById("loanNetCashIn");
        if (!netEl) return;
        if (settleId) {
          const loanState = calcLoanStateAtDate(ctx2.getAppData(), todayLocalISO());
          const target = loanState.loans.find((l) => l.id === settleId);
          const payoff = target ? target.currentBalance : 0;
          netEl.value = Math.max(0, Math.round(principal - payoff));
        } else if (!netEl.value || Number(netEl.dataset.autoMirrored) === 1) {
          netEl.value = principal > 0 ? Math.round(principal) : "";
          netEl.dataset.autoMirrored = "1";
        }
      };
      document.getElementById("loanPrincipal").addEventListener("input", syncRefiNetCash);
      document.getElementById("loanSettledId").addEventListener("change", syncRefiNetCash);
      document.getElementById("loanNetCashIn").addEventListener("input", (e) => {
        e.target.dataset.autoMirrored = "0";
      });
      document.getElementById("btnCancelEditLoan")?.addEventListener("click", () => {
        resetLoanForm();
        renderLoanLedgerSection();
      });
      document.getElementById("formAddLoan")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        if (!Array.isArray(appData2.loanConfig.loans)) appData2.loanConfig.loans = [];
        const date = document.getElementById("loanDate").value || "";
        const name = document.getElementById("loanName").value.trim() || `借款 #${appData2.loanConfig.loans.length + 1}`;
        const principal = parseFloat(document.getElementById("loanPrincipal").value) || 0;
        const netRaw = document.getElementById("loanNetCashIn").value.trim();
        const netCashIn = netRaw === "" ? principal : parseFloat(netRaw) || 0;
        const settledLoanId = document.getElementById("loanSettledId").value || null;
        const note = document.getElementById("loanNote").value.trim();
        if (principal <= 0) return;
        if (editingLoanId) {
          const idx = appData2.loanConfig.loans.findIndex((l) => l.id === editingLoanId);
          if (idx !== -1) {
            appData2.loanConfig.loans[idx] = { id: editingLoanId, date, name, principal, netCashIn, settledLoanId, note };
          }
          showToast2(`已更新借款「${name}」`, "success");
        } else {
          appData2.loanConfig.loans.push({
            id: `loan-${Date.now()}`,
            date,
            name,
            principal,
            netCashIn,
            settledLoanId,
            note
          });
          showToast2(`已新增借款「${name}」（實拿 $${fmtInt2(netCashIn)}）`, "success");
        }
        appData2.loanConfig.bankDisbursement = appData2.loanConfig.loans.reduce((s, l) => s + (Number(l.netCashIn) || 0), 0);
        resetLoanForm();
        ctx2.saveState("更新借款帳本");
        ctx2.recomputeAndRenderAll();
      });
      document.getElementById("mpDate").value = todayLocalISO();
      document.getElementById("formAddPayment").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const date = document.getElementById("mpDate").value;
        const loanId = document.getElementById("mpLoanId")?.value || "";
        const amount = parseFloat(document.getElementById("mpAmount").value);
        const balRaw = document.getElementById("mpBalance").value.trim();
        const balance = balRaw === "" ? null : parseFloat(balRaw);
        if (!date || !Number.isFinite(amount)) return;
        appData2.monthlyPayments.push({ id: `mp-${Date.now()}`, date, loanId, amount, balance });
        ctx2.saveState("新增每月繳款");
        document.getElementById("mpAmount").value = "";
        document.getElementById("mpBalance").value = "";
        ctx2.recomputeAndRenderAll();
        showToast2("已新增每月繳款紀錄", "success");
      });
      document.getElementById("cfDate").value = todayLocalISO();
      document.getElementById("formAddCapitalFlow").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const date = document.getElementById("cfDate").value;
        const type = document.getElementById("cfType").value;
        const amount = parseFloat(document.getElementById("cfAmount").value);
        const note = document.getElementById("cfNote").value.trim();
        if (!date || !Number.isFinite(amount) || amount <= 0) return;
        if (!Array.isArray(appData2.capitalFlows)) appData2.capitalFlows = [];
        appData2.capitalFlows.push({ id: `cf-${Date.now()}`, date, type, amount, note });
        ctx2.saveState("新增資金進出紀錄");
        document.getElementById("cfAmount").value = "";
        document.getElementById("cfNote").value = "";
        ctx2.recomputeAndRenderAll();
        showToast2(`已新增${type}紀錄 $${fmtInt2(amount)}，全部指標已重算！`, "success");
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
      bindTableAndFormEvents
    };
  }

  // src/portfolio/drawer.js
  function createDrawerManager(ctx2) {
    const syncDivRunning = /* @__PURE__ */ new Set();
    function syncEditTxFormMode(type) {
      const isDiv = type === "配息";
      const needsPrice = PRICE_TX_TYPES.has(type);
      const isCredit = CREDIT_TX_TYPES.has(type);
      document.getElementById("wrapEditTxPrice")?.classList.toggle("hidden", !needsPrice);
      document.getElementById("wrapEditTxShares")?.classList.toggle("hidden", isDiv);
      document.getElementById("wrapEditTxDividend")?.classList.toggle("hidden", !isDiv);
      document.querySelectorAll(".edit-tx-credit-field").forEach((el) => {
        el.classList.toggle("hidden", !isCredit);
      });
      const feeLbl = document.getElementById("lblEditTxFee");
      const taxLbl = document.getElementById("lblEditTxTax");
      if (feeLbl) feeLbl.textContent = isDiv ? "匯款手續費" : "手續費";
      if (taxLbl) taxLbl.textContent = isDiv ? "補充保費 / 所得稅" : "證交稅";
      const priceInp = document.getElementById("editTxPrice");
      if (priceInp) priceInp.min = needsPrice ? "0.01" : "0";
    }
    function openDrawer(code) {
      ctx2.uiState.drawerCode = code;
      document.getElementById("drawerBackdrop").classList.remove("hidden");
      document.getElementById("stockDrawer").classList.remove("translate-x-full");
      const safeTab = ["tx", "dividend", "chart"].includes(ctx2.uiState.drawerTab) ? ctx2.uiState.drawerTab : "tx";
      switchDrawerTab(safeTab);
    }
    function closeDrawer() {
      ctx2.uiState.drawerCode = null;
      document.getElementById("drawerBackdrop").classList.add("hidden");
      document.getElementById("stockDrawer").classList.add("translate-x-full");
      document.getElementById("drawerEditTxWrap").classList.add("hidden");
    }
    function switchDrawerTab(tab) {
      const nextTab = ["tx", "dividend", "chart"].includes(tab) ? tab : "tx";
      ctx2.uiState.drawerTab = nextTab;
      document.querySelectorAll(".drawer-tab").forEach((btn) => {
        const active = btn.dataset.drawerTab === nextTab;
        btn.className = `drawer-tab py-2.5 px-3 border-b-2 transition ${active ? "border-sky-500 text-sky-500 font-semibold" : "border-transparent text-slate-500 dark:text-slate-400"}`;
      });
      document.querySelectorAll(".drawer-panel").forEach((p) => p.classList.add("hidden"));
      const panel = document.getElementById(`drawerPanel-${nextTab}`);
      if (panel) panel.classList.remove("hidden");
      renderDrawerContent();
    }
    function renderDrawerContent() {
      const { uiState: uiState2, fmtInt: fmtInt2, fmtNum: fmtNum2, fmtSigned: fmtSigned2, fmtPct: fmtPct2, pnlClass: pnlClass2, showToast: showToast2 } = ctx2;
      const appData2 = ctx2.getAppData();
      const latestSummary2 = ctx2.getLatestSummary();
      const code = uiState2.drawerCode;
      if (!code || !latestSummary2) return;
      const stock = appData2.stocks.find((s) => s.code === code);
      const m = latestSummary2.stockMetrics.find((x) => x.code === code);
      if (!stock || !m) return;
      const isEtf = String(stock.category || "").toUpperCase().includes("ETF") || String(stock.code || "").trim().toUpperCase().startsWith("00");
      document.getElementById("drawerTitle").textContent = `${stock.code} ${stock.name}`;
      document.getElementById("drawerMarketBadge").textContent = stock.market;
      document.getElementById("drawerCategoryInput").value = stock.category;
      document.getElementById("drawerLinkTech").href = `analysis.html?code=${encodeURIComponent(code)}&tab=tech`;
      const linkFinEl = document.getElementById("drawerLinkFin");
      const etfHintEl = document.getElementById("drawerEtfNoFinHint");
      if (linkFinEl) {
        linkFinEl.href = `analysis.html?code=${encodeURIComponent(code)}&tab=financials`;
        linkFinEl.classList.toggle("hidden", isEtf);
      }
      if (etfHintEl) etfHintEl.classList.toggle("hidden", !isEtf);
      document.getElementById("drawerLinkAna").href = `analysis.html?code=${encodeURIComponent(code)}&tab=analysis`;
      const hasPos = m.hasPosition || m.shares > 0;
      const posTags = [];
      if ((m.spotShares ?? m.shares) > 0) posTags.push(`<span class="pos-tag-spot">現 ${fmtInt2(m.spotShares ?? m.shares)}</span>`);
      if (m.marginShares > 0) posTags.push(`<span class="pos-tag-margin">資 ${fmtInt2(m.marginShares)}</span>`);
      if (m.shortShares > 0) posTags.push(`<span class="pos-tag-short">券 ${fmtInt2(m.shortShares)}</span>`);
      let maintPill = "";
      if (m.maintenanceRatio !== null && m.maintenanceRatio !== void 0) {
        const mr = m.maintenanceRatio * 100;
        const mCls = mr < 130 ? "maint-pill-danger" : mr < 140 ? "maint-pill-warn" : "maint-pill-safe";
        maintPill = `<span class="${mCls}">維持率 ${mr.toFixed(1)}%${mr < 130 ? " 追繳" : ""}</span>`;
      }
      document.getElementById("drawerSummaryPills").innerHTML = `
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">現價 ${fmtNum2(m.currentPrice, 2)}</span>
      ${posTags.length ? posTags.join("") : `<span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">持股 0</span>`}
      ${maintPill}
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">${m.shortShares > 0 && m.shares <= 0 ? "放空均價" : "均價"} ${hasPos ? fmtNum2(m.avgCost, 2) : "--"}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass2(m.unrealizedPnl)}">未實現 ${hasPos ? fmtSigned2(m.unrealizedPnl) : "--"}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass2(m.realizedPnl)}">已實現 ${fmtSigned2(m.realizedPnl)}</span>
      <span class="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 ${pnlClass2(m.xirr)}">XIRR ${fmtPct2(m.xirr, 2)} <button type="button" class="help-tip-btn" data-help-tip="xirr-stock" aria-label="什麼是 XIRR">?</button></span>
    `;
      if (uiState2.drawerTab === "tx") {
        const txs = appData2.transactions.filter((t) => t.code === code).sort((a, b) => a.date > b.date ? -1 : a.date < b.date ? 1 : 0);
        const txBadgeCls = (type) => {
          if (type === "買進") return "rise-bg border";
          if (type === "賣出") return "fall-bg border";
          if (type === "融資買進" || type === "融資賣出" || type === "現金償還") return "pos-tag-margin";
          if (type === "融券賣出" || type === "融券買進") return "pos-tag-short";
          return "bg-sky-500/15 text-sky-400";
        };
        document.getElementById("drawerTxBody").innerHTML = txs.map(
          (tx) => `
        <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
          <td class="py-2 px-1.5 font-mono">${escapeHtml(tx.date)}</td>
          <td class="py-2 px-1.5">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${txBadgeCls(tx.type)}">${escapeHtml(tx.type)}</span>
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">${tx.price > 0 ? fmtNum2(tx.price, 2) : "--"}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">${tx.shares > 0 ? fmtInt2(tx.shares) : "--"}</td>
          <td class="py-2 px-1.5 text-right tabular-nums text-slate-400">${fmtInt2((tx.fee || 0) + (tx.tax || 0) + (tx.incomeTax || 0) + (tx.wireFee || 0) + (tx.borrowFee || 0) + (tx.interest && tx.type !== "融券買進" ? tx.interest : 0))}</td>
          <td class="py-2 px-1.5 text-right tabular-nums font-semibold ${pnlClass2(tx.netCashflow)}">${fmtSigned2(tx.netCashflow)}</td>
          <td class="py-2 px-1.5 text-right whitespace-nowrap">
            <button type="button" data-edit-tx="${escapeHtml(tx.id)}" class="text-sky-400 hover:underline mr-2">編輯</button>
            <button type="button" data-del-tx="${escapeHtml(tx.id)}" class="text-rose-500 hover:underline">刪除</button>
          </td>
        </tr>`
        ).join("");
        document.querySelectorAll("[data-edit-tx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const tx = appData2.transactions.find((t) => t.id === btn.dataset.editTx);
            if (!tx) return;
            document.getElementById("drawerEditTxWrap").classList.remove("hidden");
            document.getElementById("editTxId").value = tx.id;
            document.getElementById("editTxDate").value = tx.date;
            document.getElementById("editTxType").value = tx.type;
            syncEditTxFormMode(tx.type);
            const isDiv = tx.type === "配息";
            const needsPrice = PRICE_TX_TYPES.has(tx.type);
            const divEl = document.getElementById("editTxDividend");
            if (isDiv) {
              const wf = tx.wireFee ?? tx.fee ?? 0;
              const incTax = tx.incomeTax ?? tx.tax ?? 0;
              const grossDiv = tx.dividend || Math.max(0, (Number(tx.netCashflow) || 0) + (Number(incTax) || 0) + (Number(wf) || 0));
              document.getElementById("editTxPrice").value = "";
              document.getElementById("editTxShares").value = 0;
              if (divEl) divEl.value = grossDiv;
              document.getElementById("editTxFee").value = wf;
              document.getElementById("editTxTax").value = incTax;
              document.getElementById("editTxNet").value = tx.netCashflow;
            } else {
              document.getElementById("editTxPrice").value = needsPrice ? tx.price || "" : "";
              document.getElementById("editTxShares").value = tx.shares;
              if (divEl) divEl.value = 0;
              document.getElementById("editTxFee").value = tx.fee ?? 0;
              document.getElementById("editTxTax").value = tx.tax ?? 0;
              document.getElementById("editTxNet").value = tx.netCashflow;
            }
            const ml = document.getElementById("editTxMarginLoan");
            const sm = document.getElementById("editTxShortMargin");
            const sc = document.getElementById("editTxShortCollateral");
            const it = document.getElementById("editTxInterest");
            if (ml) ml.value = tx.marginLoan || "";
            if (sm) sm.value = tx.shortMargin || "";
            if (sc) sc.value = tx.shortCollateral || "";
            if (it) it.value = tx.interest || "";
          });
        });
        document.querySelectorAll("[data-del-tx]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const id = btn.dataset.delTx;
            const tx = appData2.transactions.find((t) => t.id === id);
            appData2.transactions = appData2.transactions.filter((t) => t.id !== id);
            ctx2.saveState("刪除交易明細", `${stock.code} ${stock.name} ${tx ? `${tx.date} ${tx.type} ${tx.shares}股` : id}`);
            ctx2.recomputeAndRenderAll();
            showToast2("已刪除該筆交易並重算指標", "info");
          });
        });
      } else if (uiState2.drawerTab === "dividend") {
        renderDrawerDividendTab(stock, m);
      } else if (uiState2.drawerTab === "chart") {
        ctx2.charts.renderDrawerTrajectoryChart(stock, m);
      }
    }
    function renderDrawerDividendTab(stock, m) {
      const appData2 = ctx2.getAppData();
      const { fmtInt: fmtInt2, fmtNum: fmtNum2, fmtSigned: fmtSigned2, pnlClass: pnlClass2 } = ctx2;
      if (!stock.dividendInfo) {
        stock.dividendInfo = {
          frequency: String(stock.category || "").toUpperCase().includes("ETF") || String(stock.code || "").startsWith("00") ? "季配/半年配" : "年配",
          nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: "待公告", note: "" },
          history: [],
          updatedAt: todayLocalISO()
        };
      }
      const info = stock.dividendInfo;
      const next = info.nextDividend || {};
      const todayIso = todayLocalISO();
      document.getElementById("divFreqBadge").textContent = info.frequency || "未設定";
      const statusEl = document.getElementById("divStatusBadge");
      statusEl.textContent = next.status || "待公告";
      statusEl.className = `px-2 py-0.5 rounded-full border font-semibold ${next.status === "已公告" ? "rise-bg" : next.status === "預估" ? "bg-amber-500/15 text-amber-400 border-amber-500/30" : "bg-slate-200 dark:bg-slate-800 text-slate-400 border-slate-300 dark:border-slate-700"}`;
      let countdownText = "";
      if (next.exDate) {
        const d1 = /* @__PURE__ */ new Date(todayIso + "T00:00:00Z");
        const d2 = /* @__PURE__ */ new Date(next.exDate + "T00:00:00Z");
        const diffDays = Math.round((d2 - d1) / 864e5);
        if (diffDays === 0) countdownText = " (今日除息)";
        else if (diffDays === 1) countdownText = " (明日除息)";
        else if (diffDays > 1) countdownText = ` (${diffDays} 天後)`;
        else countdownText = " (已過)";
      }
      const cashDiv = Number(next.cashDividend);
      const stockDiv = Number(next.stockDividend) || 0;
      const estCash = m.shares > 0 && Number.isFinite(cashDiv) && cashDiv > 0 ? m.shares * cashDiv : null;
      const estShares = m.shares > 0 && stockDiv > 0 ? m.shares * stockDiv / 10 : null;
      const singleYield = m.currentPrice > 0 && Number.isFinite(cashDiv) && cashDiv > 0 ? cashDiv / m.currentPrice : null;
      document.getElementById("divNextSummaryGrid").innerHTML = `
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">除權息日</div>
        <div class="font-bold mt-0.5 font-mono">${next.exDate ? escapeHtml(next.exDate) : "待公告"}<span class="text-sky-400 font-sans text-[11px]">${countdownText}</span></div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">發放日</div>
        <div class="font-bold mt-0.5 font-mono">${next.payDate ? escapeHtml(next.payDate) : "待公告"}</div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">每股配息 / 配股</div>
        <div class="font-bold mt-0.5">
          ${Number.isFinite(cashDiv) && next.cashDividend !== null ? `<span class="rise-text">$${fmtNum2(cashDiv, 2)}</span>` : "--"}
          ${stockDiv > 0 ? ` + <span class="text-purple-400">${fmtNum2(stockDiv, 2)}股利</span>` : ""}
          ${singleYield !== null ? `<span class="text-[11px] text-slate-400 font-normal ml-1">(${(singleYield * 100).toFixed(2)}%)</span>` : ""}
        </div>
      </div>
      <div class="rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-2.5">
        <div class="text-[11px] text-slate-400">依現有 ${fmtInt2(m.shares)} 股預估</div>
        <div class="font-bold mt-0.5 text-sky-400">
          ${estCash !== null ? `$${fmtInt2(estCash)}` : "--"}
          ${estShares !== null ? ` + ${fmtInt2(estShares)}股` : ""}
        </div>
      </div>
    `;
      document.getElementById("divNextNote").textContent = next.note || "";
      document.getElementById("nextDivFreq").value = info.frequency || "";
      document.getElementById("nextDivStatus").value = next.status || "待公告";
      document.getElementById("nextDivExDate").value = next.exDate || "";
      document.getElementById("nextDivPayDate").value = next.payDate || "";
      document.getElementById("nextDivCash").value = next.cashDividend ?? "";
      document.getElementById("nextDivStock").value = next.stockDividend ?? 0;
      document.getElementById("nextDivNoteInput").value = next.note || "";
      document.getElementById("divHistUpdatedAt").textContent = `更新日期：${info.updatedAt || "--"}`;
      const hist = [...info.history || []].sort((a, b) => a.exDate > b.exDate ? -1 : 1);
      document.getElementById("divPublicHistoryBody").innerHTML = hist.length ? hist.map((h, idx) => {
        const yld = m.currentPrice > 0 && Number(h.cash) > 0 ? Number(h.cash) / m.currentPrice * 100 : null;
        return `
          <tr class="hover:bg-slate-50 dark:hover:bg-slate-800/40">
            <td class="py-1.5 px-1.5 font-medium">${escapeHtml(h.period || "--")}</td>
            <td class="py-1.5 px-1.5 font-mono">${escapeHtml(h.exDate || "--")}</td>
            <td class="py-1.5 px-1.5 font-mono text-slate-400">${escapeHtml(h.payDate || "--")}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums rise-text font-semibold">${Number(h.cash) > 0 ? "$" + fmtNum2(h.cash, 2) : "--"}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-purple-400">${Number(h.stock) > 0 ? fmtNum2(h.stock, 2) : "0"}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-slate-400">${yld !== null ? yld.toFixed(2) + "%" : "--"}</td>
            <td class="py-1.5 px-1.5 text-right">
              <button type="button" data-del-divhist="${escapeHtml(h.exDate + "|" + (h.period || idx))}" class="text-rose-500 hover:underline">刪除</button>
            </td>
          </tr>`;
      }).join("") : `<tr><td colspan="7" class="py-4 text-center text-slate-400">尚無公開歷史配息紀錄（可手動新增或點擊線上同步）</td></tr>`;
      document.querySelectorAll("[data-del-divhist]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const key = btn.dataset.delDivhist;
          info.history = (info.history || []).filter((h, idx) => `${h.exDate}|${h.period || idx}` !== key);
          info.updatedAt = todayLocalISO();
          ctx2.saveState("刪除公開配息紀錄", `移除 ${stock.code} ${stock.name} 公開配息紀錄`);
          ctx2.recomputeAndRenderAll();
        });
      });
      const accTxs = appData2.transactions.filter((t) => t.code === stock.code && (t.type === "配息" || t.type === "配股")).sort((a, b) => a.date > b.date ? -1 : 1);
      const accCash = accTxs.filter((t) => t.type === "配息").reduce((s, t) => s + (Number(t.netCashflow) || 0), 0);
      const accStock = accTxs.filter((t) => t.type === "配股").reduce((s, t) => s + (Number(t.shares) || 0), 0);
      document.getElementById("divAccountTotalSummary").textContent = `實領現金 $${fmtInt2(accCash)} ｜ 累計配股 ${fmtInt2(accStock)} 股`;
      document.getElementById("divAccountActualBody").innerHTML = accTxs.length ? accTxs.map(
        (t) => `
          <tr>
            <td class="py-1.5 px-1.5 font-mono">${escapeHtml(t.date)}</td>
            <td class="py-1.5 px-1.5"><span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-400 text-[10px]">${escapeHtml(t.type)}</span></td>
            <td class="py-1.5 px-1.5 text-right tabular-nums">${t.type === "配息" ? "$" + fmtInt2(t.dividend || t.netCashflow) : fmtInt2(t.shares) + " 股"}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums text-slate-400">${fmtInt2((t.incomeTax || 0) + (t.wireFee || 0))}</td>
            <td class="py-1.5 px-1.5 text-right tabular-nums font-semibold ${pnlClass2(t.netCashflow)}">${t.type === "配息" ? fmtSigned2(t.netCashflow) : "--"}</td>
          </tr>`
      ).join("") : `<tr><td colspan="5" class="py-4 text-center text-slate-400">本帳戶尚無此標的配股配息入帳紀錄</td></tr>`;
      const divSyncBtn = document.getElementById("btnSyncStockDividends");
      if (divSyncBtn) {
        const isSyncing = syncDivRunning.has(stock.code);
        divSyncBtn.disabled = isSyncing;
        divSyncBtn.textContent = isSyncing ? "⏳ 同步股利中..." : "🔄 線上同步配股配息";
      }
    }
    async function syncStockDividendsFromWeb(stock) {
      const { uiState: uiState2, showToast: showToast2 } = ctx2;
      const targetCode = stock.code;
      const targetName = stock.name;
      if (syncDivRunning.has(targetCode)) return;
      syncDivRunning.add(targetCode);
      if (uiState2.drawerCode === targetCode && uiState2.drawerTab === "dividend") {
        const btn = document.getElementById("btnSyncStockDividends");
        if (btn) {
          btn.disabled = true;
          btn.textContent = "⏳ 同步股利中...";
        }
      }
      try {
        const fmUrl = `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockDividend&data_id=${encodeURIComponent(targetCode)}&start_date=2019-01-01`;
        const twseDivUrl = `https://openapi.twse.com.tw/v1/exchangeReport/TWT48U_ALL`;
        const [fmRes, twseRes] = await Promise.allSettled([
          fetchWithTimeout(fmUrl, 9e3).then((t) => JSON.parse(t)),
          fetchJsonDirectWithValidator(twseDivUrl)
        ]);
        if (!stock.dividendInfo) {
          stock.dividendInfo = { frequency: "年配", nextDividend: { status: "待公告" }, history: [], updatedAt: todayLocalISO() };
        }
        let mergedCount = 0;
        const existingEx = new Set((stock.dividendInfo.history || []).map((h) => h.exDate));
        if (fmRes.status === "fulfilled" && fmRes.value && Array.isArray(fmRes.value.data)) {
          for (const row of fmRes.value.data) {
            const exDate = row.CashExDividendTradingDate || row.StockExDividendTradingDate || "";
            if (!exDate || existingEx.has(exDate)) continue;
            const cash = Number(row.CashEarningsDistribution || 0) + Number(row.CashStatutorySurplus || 0);
            const stk = Number(row.StockEarningsDistribution || 0) + Number(row.StockStatutorySurplus || 0);
            if (cash > 0 || stk > 0) {
              stock.dividendInfo.history.push({
                period: row.year || exDate.slice(0, 4),
                exDate,
                payDate: row.CashDividendPaymentDate || "",
                cash: Math.round(cash * 1e3) / 1e3,
                stock: Math.round(stk * 1e3) / 1e3
              });
              existingEx.add(exDate);
              mergedCount++;
            }
          }
        }
        if (twseRes.status === "fulfilled" && Array.isArray(twseRes.value.data)) {
          const match = twseRes.value.data.find((r) => String(r.Code || "").trim() === targetCode);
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
              status: "已公告",
              note: "同步自 TWSE 除權除息預告表"
            };
          }
        }
        stock.dividendInfo.updatedAt = todayLocalISO();
        ctx2.saveState("同步個股配股配息", `${targetCode} ${targetName} 新增 ${mergedCount} 筆歷史股利`);
        ctx2.recomputeAndRenderAll();
        showToast2(`${targetCode} ${targetName} 股利同步完成（新增 ${mergedCount} 筆歷史紀錄）`, "success");
      } catch (_) {
        showToast2(`${targetCode} ${targetName} 線上同步股利失敗（可能受網路或 CORS 限制），請使用下方表單手動維護。`, "warn");
      } finally {
        syncDivRunning.delete(targetCode);
        if (uiState2.drawerCode === targetCode && uiState2.drawerTab === "dividend") {
          const btn = document.getElementById("btnSyncStockDividends");
          if (btn) {
            btn.disabled = false;
            btn.textContent = "🔄 線上同步配股配息";
          }
        }
      }
    }
    function bindDrawerEvents() {
      const { uiState: uiState2, showToast: showToast2 } = ctx2;
      document.getElementById("btnCloseDrawer").addEventListener("click", closeDrawer);
      document.getElementById("drawerBackdrop").addEventListener("click", closeDrawer);
      document.querySelectorAll(".drawer-tab").forEach(
        (btn) => btn.addEventListener("click", () => switchDrawerTab(btn.dataset.drawerTab))
      );
      document.getElementById("drawerCategoryInput").addEventListener("change", (e) => {
        const appData2 = ctx2.getAppData();
        const st = appData2.stocks.find((s) => s.code === uiState2.drawerCode);
        const val = e.target.value.trim();
        if (st && val) {
          st.category = val;
          ctx2.saveState("修改標的分類", `${st.code} ${st.name} 分類改為「${val}」`);
          ctx2.recomputeAndRenderAll();
          showToast2(`已更新 ${st.code} 分類為「${val}」`, "success");
        }
      });
      document.getElementById("btnCancelEditTx").addEventListener(
        "click",
        () => document.getElementById("drawerEditTxWrap").classList.add("hidden")
      );
      document.getElementById("editTxType")?.addEventListener("change", (e) => {
        syncEditTxFormMode(e.target.value);
      });
      const syncDivEditNet = () => {
        if (document.getElementById("editTxType")?.value !== "配息") return;
        const gross = parseFloat(document.getElementById("editTxDividend")?.value) || 0;
        const wf = parseFloat(document.getElementById("editTxFee")?.value) || 0;
        const incTax = parseFloat(document.getElementById("editTxTax")?.value) || 0;
        const netEl = document.getElementById("editTxNet");
        if (netEl) netEl.value = Math.max(0, gross - incTax - wf);
      };
      ["editTxDividend", "editTxFee", "editTxTax"].forEach((id) => {
        document.getElementById(id)?.addEventListener("input", syncDivEditNet);
      });
      document.getElementById("btnSaveEditTx").addEventListener("click", () => {
        const appData2 = ctx2.getAppData();
        const id = document.getElementById("editTxId").value;
        const tx = appData2.transactions.find((t) => t.id === id);
        if (!tx) return;
        const nextDate = document.getElementById("editTxDate").value;
        const nextType = document.getElementById("editTxType").value;
        const nextPrice = parseFloat(document.getElementById("editTxPrice").value);
        const nextShares = parseFloat(document.getElementById("editTxShares").value) || 0;
        const nextFee = Math.max(0, parseFloat(document.getElementById("editTxFee").value) || 0);
        const nextTax = Math.max(0, parseFloat(document.getElementById("editTxTax").value) || 0);
        const nextNet = parseFloat(document.getElementById("editTxNet").value) || 0;
        if (PRICE_TX_TYPES.has(nextType)) {
          if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
            showToast2("成交價格必須大於 0", "error");
            document.getElementById("editTxPrice")?.focus();
            return;
          }
          if (!Number.isFinite(nextShares) || nextShares <= 0) {
            showToast2("股數必須大於 0", "error");
            document.getElementById("editTxShares")?.focus();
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
        } else if (nextType === "配息") {
          tx.price = 0;
          tx.shares = 0;
          tx.fee = 0;
          tx.tax = 0;
          tx.dividend = Math.max(0, parseFloat(document.getElementById("editTxDividend")?.value) || 0);
          tx.wireFee = nextFee;
          tx.incomeTax = nextTax;
          tx.netCashflow = nextNet;
        } else {
          if (nextType === "配股" && (!Number.isFinite(nextShares) || nextShares <= 0)) {
            showToast2("配股股數必須大於 0", "error");
            document.getElementById("editTxShares")?.focus();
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
        const mlRaw = document.getElementById("editTxMarginLoan")?.value ?? "";
        const smRaw = document.getElementById("editTxShortMargin")?.value ?? "";
        const scRaw = document.getElementById("editTxShortCollateral")?.value ?? "";
        const itRaw = document.getElementById("editTxInterest")?.value ?? "";
        if (mlRaw !== "") tx.marginLoan = parseFloat(mlRaw) || 0;
        if (smRaw !== "") tx.shortMargin = parseFloat(smRaw) || 0;
        if (scRaw !== "") tx.shortCollateral = parseFloat(scRaw) || 0;
        if (itRaw !== "") tx.interest = parseFloat(itRaw) || 0;
        document.getElementById("drawerEditTxWrap").classList.add("hidden");
        ctx2.saveState("編輯交易明細", `${tx.code} ${tx.name} (${tx.date} ${tx.type})`);
        ctx2.recomputeAndRenderAll();
        showToast2("已更新交易明細並重算指標", "success");
      });
      document.getElementById("btnToggleEditNextDiv").addEventListener("click", () => {
        document.getElementById("formEditNextDiv").classList.toggle("hidden");
      });
      document.getElementById("btnCancelNextDiv").addEventListener("click", () => {
        document.getElementById("formEditNextDiv").classList.add("hidden");
      });
      document.getElementById("formEditNextDiv").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const st = appData2.stocks.find((s) => s.code === uiState2.drawerCode);
        if (!st) return;
        if (!st.dividendInfo) st.dividendInfo = { frequency: "年配", nextDividend: {}, history: [], updatedAt: todayLocalISO() };
        st.dividendInfo.frequency = document.getElementById("nextDivFreq").value.trim() || "年配";
        const cashRaw = document.getElementById("nextDivCash").value.trim();
        const stkRaw = document.getElementById("nextDivStock").value.trim();
        st.dividendInfo.nextDividend = {
          exDate: document.getElementById("nextDivExDate").value || null,
          payDate: document.getElementById("nextDivPayDate").value || null,
          cashDividend: cashRaw === "" ? null : parseFloat(cashRaw),
          stockDividend: stkRaw === "" ? 0 : parseFloat(stkRaw),
          status: document.getElementById("nextDivStatus").value,
          note: document.getElementById("nextDivNoteInput").value.trim()
        };
        st.dividendInfo.updatedAt = todayLocalISO();
        document.getElementById("formEditNextDiv").classList.add("hidden");
        ctx2.saveState("更新下次除權息預告", `${st.code} ${st.name} (${st.dividendInfo.nextDividend.status})`);
        ctx2.recomputeAndRenderAll();
        showToast2("已更新下次除權息預告！", "success");
      });
      document.getElementById("formAddDivHistory").addEventListener("submit", (e) => {
        e.preventDefault();
        const appData2 = ctx2.getAppData();
        const st = appData2.stocks.find((s) => s.code === uiState2.drawerCode);
        if (!st) return;
        if (!st.dividendInfo) st.dividendInfo = { frequency: "年配", nextDividend: { status: "待公告" }, history: [], updatedAt: todayLocalISO() };
        st.dividendInfo.history.push({
          period: document.getElementById("addDivPeriod").value.trim(),
          exDate: document.getElementById("addDivExDate").value,
          payDate: document.getElementById("addDivPayDate").value || "",
          cash: parseFloat(document.getElementById("addDivCash").value) || 0,
          stock: parseFloat(document.getElementById("addDivStock").value) || 0
        });
        st.dividendInfo.updatedAt = todayLocalISO();
        document.getElementById("addDivPeriod").value = "";
        document.getElementById("addDivCash").value = "";
        document.getElementById("addDivStock").value = "0";
        ctx2.saveState("新增公開歷史股利", `${st.code} ${st.name} 新增股利紀錄`);
        ctx2.recomputeAndRenderAll();
        showToast2("已新增公開歷史配股配息紀錄！", "success");
      });
      document.getElementById("btnSyncStockDividends").addEventListener("click", () => {
        const appData2 = ctx2.getAppData();
        const st = appData2.stocks.find((s) => s.code === uiState2.drawerCode);
        if (st) syncStockDividendsFromWeb(st);
      });
      document.getElementById("btnOpenDivInferFromDrawer")?.addEventListener("click", () => {
        if (uiState2.drawerCode && ctx2.openDividendInferModal) {
          ctx2.openDividendInferModal(uiState2.drawerCode);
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
      bindDrawerEvents
    };
  }

  // src/portfolio/dividends_infer.js
  var AI_CFG_KEY2 = "tw_stock_ai_config_v1";
  function normalizeDividendEvents(rawRecords, fallbackCode = "") {
    const events = [];
    const seen = /* @__PURE__ */ new Set();
    for (const row of rawRecords || []) {
      if (!row) continue;
      const isFinmind = "CashExDividendTradingDate" in row || "StockExDividendTradingDate" in row || "CashEarningsDistribution" in row;
      const cashPerShare = isFinmind ? Math.round(((Number(row.CashEarningsDistribution) || 0) + (Number(row.CashStatutorySurplus) || 0)) * 1e4) / 1e4 : Math.round((Number(row.cash ?? row.cashDividend ?? row.cashPerShare) || 0) * 1e4) / 1e4;
      const stockPerShare = isFinmind ? Math.round(((Number(row.StockEarningsDistribution) || 0) + (Number(row.StockStatutorySurplus) || 0)) * 1e4) / 1e4 : Math.round((Number(row.stock ?? row.stockDividend ?? row.stockPerShare) || 0) * 1e4) / 1e4;
      const cashExDate = String(isFinmind ? row.CashExDividendTradingDate || "" : row.cashExDate || row.exDate || "").slice(0, 10);
      const stockExDate = String(isFinmind ? row.StockExDividendTradingDate || "" : row.stockExDate || row.exDate || "").slice(0, 10);
      const cashPayDate = String(isFinmind ? row.CashDividendPaymentDate || "" : row.payDate || "").slice(0, 10);
      const period = String(row.year || row.period || (cashExDate || stockExDate).slice(0, 4)).trim();
      const code = String(row.stock_id || row.code || fallbackCode || "").trim().toUpperCase();
      if (cashPerShare > 0 && /^\d{4}-\d{2}-\d{2}$/.test(cashExDate)) {
        const k = `${code}|配息|${cashExDate}`;
        if (!seen.has(k)) {
          seen.add(k);
          events.push({
            code,
            kind: "配息",
            period,
            exDate: cashExDate,
            payDate: /^\d{4}-\d{2}-\d{2}$/.test(cashPayDate) ? cashPayDate : "",
            perShare: cashPerShare
          });
        }
      }
      if (stockPerShare > 0 && /^\d{4}-\d{2}-\d{2}$/.test(stockExDate)) {
        const k = `${code}|配股|${stockExDate}`;
        if (!seen.has(k)) {
          seen.add(k);
          events.push({
            code,
            kind: "配股",
            period,
            exDate: stockExDate,
            payDate: "",
            perShare: stockPerShare
          });
        }
      }
    }
    return events.sort((a, b) => a.exDate < b.exDate ? -1 : a.exDate > b.exDate ? 1 : a.kind === "配股" ? -1 : 1);
  }
  function inferHistoricalDividends(appData2, divRecordsByCode = {}, options = {}) {
    const {
      wireFee = 10,
      deductHealthIndiv = true,
      deductHealthEtf = false,
      todayISO = todayLocalISO()
    } = options || {};
    const txByCode = /* @__PURE__ */ new Map();
    for (const tx of appData2 && appData2.transactions || []) {
      if (!tx || !tx.code) continue;
      const code = String(tx.code).trim().toUpperCase();
      if (!txByCode.has(code)) txByCode.set(code, []);
      txByCode.get(code).push(tx);
    }
    const stockMap = new Map((appData2 && appData2.stocks || []).map((s) => [String(s.code || "").trim().toUpperCase(), s]));
    const results = [];
    for (const [code, rawTxs] of txByCode.entries()) {
      const txs = sortTransactionsChronological(rawTxs);
      const firstTrade = txs.find((t) => ["買進", "融資買進", "配股", "融券賣出"].includes(t.type));
      if (!firstTrade || !firstTrade.date) continue;
      const stock = stockMap.get(code) || { code, name: txs[0].name || code, category: code.startsWith("00") ? "ETF" : "個股", market: "TWSE" };
      const isEtf = isEtfCategory(stock.category, code);
      const rawDivs = divRecordsByCode[code] || stock.dividendInfo && stock.dividendInfo.history || [];
      const divEvents = normalizeDividendEvents(rawDivs, code).filter(
        (ev) => ev.exDate > firstTrade.date && ev.exDate <= todayISO
      );
      if (!divEvents.length) continue;
      const existingDivTxs = txs.filter((t) => t.type === "配息" || t.type === "配股");
      const machine = createPositionMachine("avg");
      let txIdx = 0;
      const pendingBonusTxs = [];
      const flushPendingBonusBefore = (targetDate) => {
        pendingBonusTxs.sort((a, b) => a.date < b.date ? -1 : 1);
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
        const recordDate = ev.kind === "配息" ? ev.payDate || shiftIsoDate(ev.exDate, 28) : ev.exDate;
        const pendingPay = recordDate > todayISO;
        if (ev.kind === "配息") {
          const grossDividend = Math.round(eligibleLongShares * ev.perShare);
          const shouldHealth = (isEtf ? deductHealthEtf : deductHealthIndiv) && grossDividend >= 2e4;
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
              kind: "配息",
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
              checked: eligibleLongShares > 0 && !alreadyRecorded && !pendingPay
            });
          }
        } else if (ev.kind === "配股") {
          const bonusShares = Math.floor(eligibleLongShares * (ev.perShare / 10));
          if (bonusShares > 0) {
            results.push({
              id: `infer-${code}-stk-${ev.exDate}`,
              code,
              name: stock.name,
              category: stock.category,
              market: stock.market,
              kind: "配股",
              period: ev.period,
              exDate: ev.exDate,
              payDate: "",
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
              checked: !alreadyRecorded
            });
            if (!alreadyRecorded) {
              pendingBonusTxs.push({ date: ev.exDate, type: "配股", shares: bonusShares, netCashflow: 0 });
            }
          }
        }
      }
    }
    return results.sort((a, b) => a.exDate > b.exDate ? -1 : a.exDate < b.exDate ? 1 : a.code.localeCompare(b.code));
  }
  function createDividendInferController(ctx2) {
    let lastRawByCode = {};
    let currentItems = [];
    let isFetching = false;
    function getFinmindToken() {
      try {
        const Vault = ctx2.getVault();
        if (!Vault || !Vault.isUnlocked()) return "";
        const sessObj = Vault.getSessionSecret ? Vault.getSessionSecret("ai_keys") : null;
        if (sessObj && sessObj.finmindToken) return String(sessObj.finmindToken).trim();
        const raw = Vault.getItem(AI_CFG_KEY2);
        const obj = raw ? JSON.parse(raw) : null;
        return obj && obj.finmindToken ? String(obj.finmindToken).trim() : "";
      } catch (_) {
        return "";
      }
    }
    function getInferOptions() {
      const wfRaw = document.getElementById("divInferWireFee")?.value;
      const wireFee = wfRaw !== void 0 && wfRaw !== "" ? Math.max(0, Number(wfRaw) || 0) : 10;
      const deductHealthIndiv = Boolean(document.getElementById("divInferHealthIndiv")?.checked ?? true);
      const deductHealthEtf = Boolean(document.getElementById("divInferHealthEtf")?.checked ?? false);
      return { wireFee, deductHealthIndiv, deductHealthEtf, todayISO: todayLocalISO() };
    }
    function renderRows() {
      const { fmtInt: fmtInt2, fmtNum: fmtNum2 } = ctx2;
      const hideExisting = Boolean(document.getElementById("divInferHideRecorded")?.checked ?? false);
      const tbody = document.getElementById("divInferTableBody");
      const summaryEl = document.getElementById("divInferSummary");
      const commitBtn = document.getElementById("btnDivInferCommit");
      if (!tbody) return;
      const visible = hideExisting ? currentItems.filter((it) => !it.alreadyRecorded) : currentItems;
      const selected = currentItems.filter((it) => it.checked && !it.alreadyRecorded);
      const selCash = selected.filter((it) => it.kind === "配息").reduce((s, it) => s + (Number(it.netCashflow) || 0), 0);
      const selShares = selected.filter((it) => it.kind === "配股").reduce((s, it) => s + (Number(it.shares) || 0), 0);
      if (summaryEl) {
        summaryEl.textContent = `共推算 ${currentItems.length} 筆 ｜ 已勾選 ${selected.length} 筆待寫入（現金淨額 $${fmtInt2(selCash)}、配股 ${fmtInt2(selShares)} 股）`;
      }
      if (commitBtn) {
        commitBtn.disabled = selected.length === 0;
        commitBtn.textContent = selected.length > 0 ? `✅ 寫入勾選紀錄 (${selected.length} 筆)` : "✅ 寫入勾選紀錄";
      }
      if (!visible.length) {
        tbody.innerHTML = `<tr><td colspan="9" class="py-8 text-center text-slate-400">${isFetching ? "正在查詢歷年除權息資料..." : "沒有符合條件的歷史配息配股推算項目"}</td></tr>`;
        return;
      }
      tbody.innerHTML = visible.map((it) => {
        const badge = it.alreadyRecorded ? '<span class="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-400 text-[10px]">已入帳</span>' : it.pendingPay ? '<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 border border-amber-500/30 text-[10px]">待發放</span>' : '<span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-[10px]">可補錄</span>';
        const shortWarn = it.shortCompensationWarning > 0 ? `<div class="text-[10px] text-amber-400">⚠ 融券 ${fmtInt2(it.shortSharesAtEx)} 股須注意息權補償约 $${fmtInt2(it.shortCompensationWarning)}</div>` : "";
        const estTag = it.estimatedPayDate ? '<span class="text-[10px] text-amber-400 ml-1" title="查無發放日，暫以除息日+28天估算">估</span>' : "";
        return `
        <tr class="${it.alreadyRecorded ? "row-dimmed" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}">
          <td class="py-2 px-1.5 text-center">
            <input type="checkbox" data-infer-chk="${escapeHtml(it.id)}" ${it.checked ? "checked" : ""} ${it.alreadyRecorded ? "disabled" : ""} class="rounded text-sky-500" />
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <div class="font-semibold">${escapeHtml(it.code)} ${escapeHtml(it.name)}</div>
            <div class="text-[10px] text-slate-400 font-mono">除 ${escapeHtml(it.exDate)} ${badge}</div>
            ${shortWarn}
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <span class="px-1.5 py-0.5 rounded text-[10px] font-semibold ${it.kind === "配息" ? "bg-sky-500/15 text-sky-400" : "bg-purple-500/15 text-purple-400"}">${escapeHtml(it.kind)}</span>
          </td>
          <td class="py-2 px-1.5 whitespace-nowrap">
            <input type="date" data-infer-date="${escapeHtml(it.id)}" value="${escapeHtml(it.recordDate)}" ${it.alreadyRecorded ? "disabled" : ""}
              class="rounded px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-mono text-[11px]" />${estTag}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">${fmtInt2(it.eligibleShares)}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">${it.kind === "配息" ? "$" + fmtNum2(it.perShare, 3) : fmtNum2(it.perShare, 2) + "元股"}</td>
          <td class="py-2 px-1.5 text-right tabular-nums">
            ${it.kind === "配息" ? `$${fmtInt2(it.grossDividend)}` : `<input type="number" min="0" step="1" data-infer-shares="${escapeHtml(it.id)}" value="${it.shares}" ${it.alreadyRecorded ? "disabled" : ""} class="w-16 text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" /> 股`}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums">
            ${it.kind === "配息" ? `<input type="number" min="0" step="1" data-infer-tax="${escapeHtml(it.id)}" value="${it.incomeTax}" ${it.alreadyRecorded ? "disabled" : ""} class="infer-inp-tax text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" /> / <input type="number" min="0" step="1" data-infer-wf="${escapeHtml(it.id)}" value="${it.wireFee}" ${it.alreadyRecorded ? "disabled" : ""} class="infer-inp-wf text-right rounded px-1 py-0.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 tabular-nums" />` : "--"}
          </td>
          <td class="py-2 px-1.5 text-right tabular-nums font-semibold ${it.kind === "配息" ? "rise-text" : "text-purple-400"}">
            ${it.kind === "配息" ? "$" + fmtInt2(it.netCashflow) : `${fmtInt2(it.shares)} 股`}
          </td>
        </tr>`;
      }).join("");
      tbody.querySelectorAll("[data-infer-chk]").forEach((chk) => {
        chk.addEventListener("change", (e) => {
          const it = currentItems.find((x) => x.id === e.target.dataset.inferChk);
          if (it) it.checked = e.target.checked;
          renderRows();
        });
      });
      tbody.querySelectorAll("[data-infer-date]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const it = currentItems.find((x) => x.id === e.target.dataset.inferDate);
          if (it && e.target.value) {
            it.recordDate = e.target.value;
            it.estimatedPayDate = false;
          }
        });
      });
      tbody.querySelectorAll("[data-infer-tax]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const it = currentItems.find((x) => x.id === e.target.dataset.inferTax);
          if (it) {
            it.incomeTax = Math.max(0, Number(e.target.value) || 0);
            it.netCashflow = Math.max(0, it.grossDividend - it.incomeTax - it.wireFee);
            renderRows();
          }
        });
      });
      tbody.querySelectorAll("[data-infer-wf]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const it = currentItems.find((x) => x.id === e.target.dataset.inferWf);
          if (it) {
            it.wireFee = Math.max(0, Number(e.target.value) || 0);
            it.netCashflow = Math.max(0, it.grossDividend - it.incomeTax - it.wireFee);
            renderRows();
          }
        });
      });
      tbody.querySelectorAll("[data-infer-shares]").forEach((inp) => {
        inp.addEventListener("change", (e) => {
          const it = currentItems.find((x) => x.id === e.target.dataset.inferShares);
          if (it) {
            it.shares = Math.max(0, Math.floor(Number(e.target.value) || 0));
            renderRows();
          }
        });
      });
    }
    function recomputeFromCache() {
      currentItems = inferHistoricalDividends(ctx2.getAppData(), lastRawByCode, getInferOptions());
      renderRows();
    }
    async function openDividendInferModal(targetCode = "") {
      const modal = document.getElementById("dividendInferModal");
      const statusEl = document.getElementById("divInferStatus");
      if (!modal) return;
      modal.classList.remove("hidden");
      const appData2 = ctx2.getAppData();
      const txByCode = /* @__PURE__ */ new Map();
      for (const tx of appData2.transactions || []) {
        if (!tx || !tx.code) continue;
        const c = String(tx.code).trim().toUpperCase();
        if (targetCode && c !== targetCode.toUpperCase()) continue;
        if (!txByCode.has(c) || tx.date < txByCode.get(c)) txByCode.set(c, tx.date);
      }
      const codes = Array.from(txByCode.keys());
      if (codes.length === 0) {
        currentItems = [];
        if (statusEl) statusEl.textContent = "目前尚無買賣紀錄可供推算配息配股。";
        renderRows();
        return;
      }
      isFetching = true;
      lastRawByCode = {};
      if (statusEl) statusEl.textContent = `正在查詢 ${codes.length} 檔標的之歷年除權息資料...`;
      renderRows();
      const token = getFinmindToken();
      const demo = globalThis.TWStockDemo;
      const isDemoMode = Boolean(demo && typeof demo.isActive === "function" && demo.isActive());
      const stockMap = new Map((appData2.stocks || []).map((s) => [String(s.code || "").trim().toUpperCase(), s]));
      let webOk = 0;
      let fallbackLocal = 0;
      let cursor = 0;
      const worker = async () => {
        while (cursor < codes.length) {
          const code = codes[cursor++];
          const startDate = txByCode.get(code) || "2015-01-01";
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
              dataset: "TaiwanStockDividend",
              data_id: code,
              start_date: startDate
            });
            if (token) params.set("token", token);
            const text = await fetchWithTimeout(`https://api.finmindtrade.com/api/v4/data?${params.toString()}`, 9e3);
            const json = JSON.parse(text);
            if (json && Array.isArray(json.data) && json.data.length > 0) {
              lastRawByCode[code] = json.data;
              webOk++;
              continue;
            }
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
        statusEl.textContent = isDemoMode ? `示範模式：已使用內建離線歷年除權息資料完成 ${codes.length} 檔推算。` : `已完成 ${codes.length} 檔查詢（線上 FinMind ${webOk} 檔${fallbackLocal ? `、回退本機股利紀錄 ${fallbackLocal} 檔` : ""}）。`;
      }
    }
    function closeModal() {
      document.getElementById("dividendInferModal")?.classList.add("hidden");
    }
    function commitSelected() {
      const appData2 = ctx2.getAppData();
      const toAdd = currentItems.filter((it) => it.checked && !it.alreadyRecorded);
      if (!toAdd.length) return;
      const stockMap = new Map((appData2.stocks || []).map((s) => [String(s.code || "").trim().toUpperCase(), s]));
      const nowTs = Date.now();
      let addedCount = 0;
      for (let i = 0; i < toAdd.length; i++) {
        const it = toAdd[i];
        if (it.kind === "配息") {
          appData2.transactions.push({
            id: `tx-divinf-${nowTs}-${i}`,
            code: it.code,
            name: it.name,
            category: it.category,
            market: it.market,
            date: it.recordDate,
            type: "配息",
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
            note: `推算除息日 ${it.exDate}（${it.eligibleShares}股 × ${it.perShare}）`
          });
        } else {
          appData2.transactions.push({
            id: `tx-stkinf-${nowTs}-${i}`,
            code: it.code,
            name: it.name,
            category: it.category,
            market: it.market,
            date: it.recordDate,
            type: "配股",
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
            note: `推算除權日 ${it.exDate}（${it.eligibleShares}股 × ${it.perShare}元股）`
          });
        }
        const st = stockMap.get(it.code);
        if (st) {
          if (!st.dividendInfo) {
            st.dividendInfo = { frequency: isEtfCategory(st.category, st.code) ? "季配/半年配" : "年配", nextDividend: { status: "待公告" }, history: [], updatedAt: todayLocalISO() };
          }
          const existsHist = (st.dividendInfo.history || []).some((h) => h.exDate === it.exDate);
          if (!existsHist) {
            st.dividendInfo.history.push({
              period: it.period || it.exDate.slice(0, 4),
              exDate: it.exDate,
              payDate: it.payDate || "",
              cash: it.kind === "配息" ? it.perShare : 0,
              stock: it.kind === "配股" ? it.perShare : 0
            });
            st.dividendInfo.updatedAt = todayLocalISO();
          }
        }
        addedCount++;
      }
      ctx2.saveState("推算補錄歷史配息配股");
      ctx2.recomputeAndRenderAll();
      closeModal();
      ctx2.showToast(`已批次補錄 ${addedCount} 筆歷史配息／配股紀錄！`, "success");
    }
    function bindEvents2() {
      document.getElementById("btnCloseDivInferModal")?.addEventListener("click", closeModal);
      document.getElementById("btnDivInferCommit")?.addEventListener("click", commitSelected);
      document.getElementById("btnDivInferSelectAll")?.addEventListener("click", () => {
        currentItems.forEach((it) => {
          if (!it.alreadyRecorded) it.checked = true;
        });
        renderRows();
      });
      document.getElementById("btnDivInferSelectNone")?.addEventListener("click", () => {
        currentItems.forEach((it) => {
          it.checked = false;
        });
        renderRows();
      });
      ["divInferWireFee", "divInferHealthIndiv", "divInferHealthEtf"].forEach((id) => {
        document.getElementById(id)?.addEventListener("change", recomputeFromCache);
      });
      document.getElementById("divInferHideRecorded")?.addEventListener("change", renderRows);
    }
    return {
      openDividendInferModal,
      closeModal,
      bindEvents: bindEvents2
    };
  }

  // src/portfolio/app.js
  var PortfolioEngine = {
    todayLocalISO,
    calcTradeFees,
    estimateMarginRepayFifo,
    MARGIN_INTEREST_LOT_POLICY,
    calcXIRR,
    calcStockMetrics,
    calcPortfolioSummary,
    calcDrawdownSeries,
    calcAnnualStats,
    diagnoseFinancials,
    getCumulativeCapitalIn,
    getEffectiveNavSnapshots,
    computeHistBackfillPlan,
    reconstructDailyNavSnapshots,
    calcNavPeriodDeltas,
    generateContinuousMonths,
    calcRealizedTrendSeries,
    filterDayTradesByRange,
    calcDayTradePeriodSeries,
    createPositionMachine,
    normalizeLoans,
    calcLoanStateAtDate,
    inferHistoricalDividends,
    isEtfHoldingItem,
    getEffectiveEtfHoldings,
    parseEtfHoldingsText,
    computeLookthroughExposure,
    normalizeImportDate,
    parseImportNumber,
    parseImportBool,
    parseTabularText,
    parseClipboardTabular,
    buildCsvWithBom,
    readUploadedTabularFile,
    parseBatchTransactionsRows,
    parseBatchDayTradeRows,
    registerDynamicStocks,
    lookupStockByCode,
    lookupStockByName,
    fetchMarketSymbolDict
  };
  globalThis.PortfolioEngine = PortfolioEngine;
  var fmtInt = (v) => Number.isFinite(v) ? Math.round(v).toLocaleString("zh-TW") : "--";
  var fmtNum = (v, d = 2) => Number.isFinite(v) ? Number(v).toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d }) : "--";
  var fmtSigned = (v, d = 0) => {
    if (!Number.isFinite(v)) return "--";
    const rounded = d === 0 ? Math.round(v) : Number(v.toFixed(d));
    if (Math.abs(rounded) < 1e-6) return "0";
    const prefix = rounded > 0 ? "+" : "";
    return prefix + rounded.toLocaleString("zh-TW", { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  var fmtPct = (v, d = 2, signed = true) => {
    if (v === null || v === void 0 || !Number.isFinite(v)) return "--";
    let pct = v * 100;
    if (Math.abs(pct) < 0.5 * Math.pow(10, -d)) pct = 0;
    const prefix = signed && pct > 0 ? "+" : "";
    return `${prefix}${pct.toFixed(d)}%`;
  };
  var pnlClass = (v) => {
    if (!Number.isFinite(v) || Math.abs(v) < 0.5) return "text-slate-400";
    return v > 0 ? "rise-text" : "fall-text";
  };
  function showToast(msg, type = "info") {
    const container = document.getElementById("toastContainer");
    if (!container) return;
    const colors = {
      info: "bg-slate-900 text-slate-100 border-slate-700",
      success: "bg-emerald-950/95 text-emerald-200 border-emerald-700",
      warn: "bg-amber-950/95 text-amber-200 border-amber-700",
      error: "bg-rose-950/95 text-rose-200 border-rose-700"
    };
    const el = document.createElement("div");
    el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs shadow-xl transition-all duration-200 ${colors[type] || colors.info}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      setTimeout(() => el.remove(), 220);
    }, 3800);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("error", (ev) => {
      try {
        const msg = ev && ev.message ? String(ev.message) : "發生未知頁面錯誤";
        showToast(`系統例外：${msg}（請重新整理頁面）`, "error");
      } catch (_) {
      }
    });
    window.addEventListener("unhandledrejection", (ev) => {
      try {
        const reason = ev && ev.reason ? ev.reason.message || String(ev.reason) : "非同步作業失敗";
        showToast(`操作異常：${reason}`, "warn");
      } catch (_) {
      }
    });
  }
  var uiState = {
    activeTab: "dashboard",
    costMethod: "avg",
    theme: "dark",
    navRange: "ALL",
    showDrawdown: true,
    allocMode: "stock",
    rankScope: "all",
    realizedPeriod: "year",
    holdingOnly: true,
    targetView: "stock",
    categoryFilter: "ALL",
    searchQuery: "",
    sortKey: "marketValue",
    sortDir: "desc",
    dtSearch: "",
    dtRangePreset: "ALL",
    dtDateFrom: "",
    dtDateTo: "",
    dtTrendPeriod: "month",
    drawerCode: null,
    drawerTab: "tx"
  };
  var appData = null;
  var latestSummary = null;
  function applyTheme() {
    const prefs = getUiPrefs();
    uiState.theme = prefs.theme;
    const html = document.documentElement;
    if (prefs.theme === "dark") {
      html.classList.add("dark");
    } else {
      html.classList.remove("dark");
    }
  }
  function updateSegmentedButtons() {
    document.querySelectorAll("[data-cost-mode]").forEach((btn) => {
      const active = btn.dataset.costMode === uiState.costMethod;
      btn.className = `px-2.5 py-1.5 rounded-md font-medium transition ${active ? "bg-white dark:bg-slate-950 text-sky-600 dark:text-sky-400 shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".nav-range-btn").forEach((btn) => {
      const active = btn.dataset.range === uiState.navRange;
      btn.className = `nav-range-btn px-2 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".alloc-mode-btn").forEach((btn) => {
      const active = btn.dataset.alloc === uiState.allocMode;
      btn.className = `alloc-mode-btn px-2 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".rank-scope-btn").forEach((btn) => {
      const active = btn.dataset.scope === uiState.rankScope;
      btn.className = `rank-scope-btn px-2.5 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".period-btn").forEach((btn) => {
      const active = btn.dataset.period === uiState.realizedPeriod;
      btn.className = `period-btn px-2.5 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".dt-range-btn").forEach((btn) => {
      const active = btn.dataset.dtRange === uiState.dtRangePreset;
      btn.className = `dt-range-btn px-2 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    document.querySelectorAll(".dt-trend-period-btn").forEach((btn) => {
      const active = btn.dataset.dtPeriod === uiState.dtTrendPeriod;
      btn.className = `dt-trend-period-btn px-2.5 py-1 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    });
    const holdBtn = document.getElementById("btnFilterHolding");
    const allBtn = document.getElementById("btnFilterAllStocks");
    if (holdBtn) {
      holdBtn.className = `px-3 py-1.5 rounded-md font-medium transition ${uiState.holdingOnly ? "bg-white dark:bg-slate-950 text-sky-500 shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    }
    if (allBtn) {
      allBtn.className = `px-3 py-1.5 rounded-md font-medium transition ${!uiState.holdingOnly ? "bg-white dark:bg-slate-950 text-sky-500 shadow-xs" : "text-slate-500 dark:text-slate-400"}`;
    }
    document.querySelectorAll(".stock-target-view-btn").forEach((btn) => {
      const active = (btn.dataset.targetView || "stock") === (uiState.targetView || "stock");
      btn.className = `stock-target-view-btn px-2.5 py-1.5 rounded-md transition ${active ? "bg-white dark:bg-slate-950 text-sky-500 font-semibold shadow-xs" : "text-slate-500 dark:text-slate-400 font-medium"}`;
    });
  }
  var NOTES_STORAGE_KEY = "tw_stock_analysis_notes_v1";
  var latestNotesByCode = {};
  var ctx = {
    uiState,
    getAppData: () => appData,
    setAppData: (next) => {
      appData = next;
    },
    getLatestSummary: () => latestSummary,
    getNotesByCode: () => latestNotesByCode,
    getVault: () => globalThis.TWStockVault,
    fmtInt,
    fmtNum,
    fmtSigned,
    fmtPct,
    pnlClass,
    showToast,
    updateSegmentedButtons,
    recomputeAndRenderAll: () => recomputeAndRenderAll(),
    switchTab: (tabName) => switchTab(tabName),
    saveState: (...args) => storage.saveState(...args),
    readVaultJsonSafe: (...args) => storage.readVaultJsonSafe(...args),
    writeVaultJsonSafe: (...args) => storage.writeVaultJsonSafe(...args),
    scheduleAutoHistBackfill: (...args) => navBackfill.scheduleAutoHistBackfill(...args),
    syncAfterLedgerChange: (...args) => syncAfterLedgerChange(...args),
    openDividendInferModal: (code = "") => divInfer.openDividendInferModal(code),
    openClearHistoryModal: () => openClearHistoryModal(),
    openEtfWeightsModal: (code = "") => etfWeights.openModal(code),
    storage: null,
    charts: null,
    tables: null,
    drawer: null,
    prices: null,
    navBackfill: null,
    divInfer: null,
    etfWeights: null
  };
  var storage = createStorageManager(ctx);
  var charts = createChartsManager(ctx);
  var tables = createTablesManager(ctx);
  var drawer = createDrawerManager(ctx);
  var prices = createPricesManager(ctx);
  var navBackfill = createNavBackfillController(ctx);
  var divInfer = createDividendInferController(ctx);
  var etfWeights = createEtfWeightsController(ctx);
  ctx.storage = storage;
  ctx.charts = charts;
  ctx.tables = tables;
  ctx.drawer = drawer;
  ctx.prices = prices;
  ctx.navBackfill = navBackfill;
  ctx.divInfer = divInfer;
  ctx.etfWeights = etfWeights;
  async function syncAfterLedgerChange(opts = {}) {
    const {
      reason = "ledger_change",
      fetchPrices = true,
      forceSnapshot = true,
      warnOnFail = true,
      backfill = true
    } = opts;
    let priceRes = null;
    try {
      if (fetchPrices) {
        priceRes = await prices.handleFetchLatestPrices({
          auto: true,
          forceSnapshot,
          warnOnFail
        });
      }
    } finally {
      if (backfill) {
        navBackfill.scheduleAutoHistBackfill(reason);
      }
    }
    return priceRes;
  }
  function hydrateDynamicSymbolDict() {
    const cached = storage.readVaultJsonSafe("tw_stock_symbol_dict_v1", null);
    if (cached) {
      if (typeof cached.compact === "string" && cached.compact.trim()) {
        importCompactDict(cached.compact, true);
      } else if (Array.isArray(cached.entries)) {
        registerDynamicStocks(cached.entries, true);
      }
    }
    if (appData && Array.isArray(appData.stocks) && appData.stocks.length > 0) {
      registerDynamicStocks(appData.stocks, true);
    }
  }
  var isSyncingSymbolDict = false;
  async function maybeSyncMarketSymbolDict() {
    const Vault = globalThis.TWStockVault;
    if (isSyncingSymbolDict || !Vault || !Vault.isUnlocked()) return;
    const cached = storage.readVaultJsonSafe("tw_stock_symbol_dict_v1", null);
    const updatedMs = cached && cached.updatedAt ? Date.parse(cached.updatedAt) : NaN;
    const ageDays = Number.isFinite(updatedMs) ? (Date.now() - updatedMs) / 864e5 : Infinity;
    const needSync = !cached || ageDays > 7 || getDictSize() < 100;
    if (!needSync) return;
    isSyncingSymbolDict = true;
    try {
      const token = navBackfill.getFinmindTokenFromVault ? navBackfill.getFinmindTokenFromVault() : "";
      const res = await fetchMarketSymbolDict({ token });
      if (!Vault.isUnlocked()) return;
      if (res && res.count > 0 && res.compact) {
        storage.writeVaultJsonSafe("tw_stock_symbol_dict_v1", {
          updatedAt: todayLocalISO(),
          count: res.count,
          compact: res.compact
        });
        tables.populateStockDatalistAndCategoryFilter();
      }
    } catch (_) {
    } finally {
      isSyncingSymbolDict = false;
    }
  }
  function renderCurrentTab() {
    if (!latestSummary) return;
    if (uiState.activeTab === "dashboard") charts.renderDashboard();
    else if (uiState.activeTab === "stocks") tables.renderStockTable();
    else if (uiState.activeTab === "daytrade") tables.renderDayTradeTab();
    else if (uiState.activeTab === "ledger") tables.renderLedgerTab();
  }
  function switchTab(tabName) {
    uiState.activeTab = tabName;
    document.querySelectorAll(".tab-panel").forEach((el) => el.classList.add("hidden"));
    const target = document.getElementById(`tab-${tabName}`);
    if (target) target.classList.remove("hidden");
    document.querySelectorAll(".main-tab").forEach((btn) => {
      const active = btn.dataset.tab === tabName;
      btn.className = `main-tab px-4 py-2.5 text-sm font-medium border-b-2 transition whitespace-nowrap ${active ? "border-rose-500 text-rose-500 dark:text-rose-400 font-semibold" : "border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"}`;
    });
    renderCurrentTab();
  }
  function recomputeAndRenderAll() {
    const rawNotes = storage.readVaultJsonSafe(NOTES_STORAGE_KEY, {});
    latestNotesByCode = rawNotes && typeof rawNotes === "object" && !Array.isArray(rawNotes) ? rawNotes : {};
    latestSummary = calcPortfolioSummary(appData, uiState.costMethod, todayLocalISO(), latestNotesByCode);
    updateSegmentedButtons();
    tables.populateStockDatalistAndCategoryFilter();
    const lastSnap = appData.navSnapshots.length ? appData.navSnapshots[appData.navSnapshots.length - 1].date : "--";
    document.getElementById("headerMetaSubtitle").innerHTML = `最新快照：<span class="font-mono">${escapeHtml(lastSnap)}</span> ｜ 目前持股：<span class="font-semibold">${latestSummary.holdingCount}</span> 檔 ｜ 成本模式：<span class="text-sky-500 font-semibold">${uiState.costMethod === "avg" ? "移動平均" : "FIFO"}</span> ｜ 快捷鍵：<kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">/</kbd> 搜尋 <kbd class="px-1 rounded bg-slate-200 dark:bg-slate-800">N</kbd> 記帳`;
    renderCurrentTab();
    if (uiState.drawerCode) drawer.renderDrawerContent();
  }
  function openClearHistoryModal() {
    document.getElementById("backupDropdown")?.classList.add("hidden");
    const modal = document.getElementById("clearHistoryModal");
    if (!modal) return;
    const chkStocks = document.getElementById("chkClearStocksTx");
    const chkSnaps = document.getElementById("chkClearSnapshots");
    const chkDt = document.getElementById("chkClearDayTrades");
    const chkLoans = document.getElementById("chkClearLoansFlows");
    const confirmBtn = document.getElementById("btnConfirmClearHistory");
    const metaEl = document.getElementById("clearHistoryCounts");
    if (chkStocks) chkStocks.checked = true;
    if (chkSnaps) chkSnaps.checked = true;
    if (chkDt) chkDt.checked = false;
    if (chkLoans) chkLoans.checked = false;
    if (metaEl) {
      const loansLen = (appData.loanConfig && appData.loanConfig.loans || []).length;
      metaEl.textContent = `目前帳上：${appData.stocks.length} 檔標的、${appData.transactions.length} 筆明細、${appData.navSnapshots.length} 筆快照、${appData.dayTrades.length} 筆當沖、${loansLen} 筆借款／${appData.monthlyPayments.length} 筆繳款／${(appData.capitalFlows || []).length} 筆資金進出`;
    }
    const syncBtn = () => {
      const any = Boolean(chkStocks?.checked || chkSnaps?.checked || chkDt?.checked || chkLoans?.checked);
      if (confirmBtn) confirmBtn.disabled = !any;
    };
    syncBtn();
    modal.classList.remove("hidden");
  }
  function closeClearHistoryModal() {
    document.getElementById("clearHistoryModal")?.classList.add("hidden");
  }
  function bindClearHistoryEvents() {
    document.getElementById("btnOpenClearHistoryModal")?.addEventListener("click", openClearHistoryModal);
    document.getElementById("btnOpenClearHistoryFromStocks")?.addEventListener("click", openClearHistoryModal);
    document.getElementById("btnCloseClearHistoryModal")?.addEventListener("click", closeClearHistoryModal);
    document.getElementById("btnCancelClearHistory")?.addEventListener("click", closeClearHistoryModal);
    document.getElementById("btnExportBeforeClear")?.addEventListener("click", () => {
      storage.exportJsonBackup();
    });
    ["chkClearStocksTx", "chkClearSnapshots", "chkClearDayTrades", "chkClearLoansFlows"].forEach((id) => {
      document.getElementById(id)?.addEventListener("change", () => {
        const any = ["chkClearStocksTx", "chkClearSnapshots", "chkClearDayTrades", "chkClearLoansFlows"].some(
          (cid) => document.getElementById(cid)?.checked
        );
        const confirmBtn = document.getElementById("btnConfirmClearHistory");
        if (confirmBtn) confirmBtn.disabled = !any;
      });
    });
    document.getElementById("btnConfirmClearHistory")?.addEventListener("click", () => {
      const scopes = {
        stocksAndTx: Boolean(document.getElementById("chkClearStocksTx")?.checked),
        snapshots: Boolean(document.getElementById("chkClearSnapshots")?.checked),
        dayTrades: Boolean(document.getElementById("chkClearDayTrades")?.checked),
        loansAndFlows: Boolean(document.getElementById("chkClearLoansFlows")?.checked)
      };
      const cleared = storage.clearPortfolioHistory(scopes);
      closeClearHistoryModal();
      if (cleared.length > 0) {
        showToast(`已清除：${cleared.join("、")}！`, "success");
      }
    });
  }
  function bindEvents() {
    document.querySelectorAll(".main-tab").forEach(
      (btn) => btn.addEventListener("click", () => switchTab(btn.dataset.tab))
    );
    document.querySelectorAll("[data-cost-mode]").forEach(
      (btn) => btn.addEventListener("click", () => {
        uiState.costMethod = btn.dataset.costMode;
        storage.saveState();
        recomputeAndRenderAll();
      })
    );
    document.getElementById("btnToggleTheme")?.addEventListener("click", () => {
      const nextTheme = uiState.theme === "dark" ? "light" : "dark";
      saveUiPrefs({ theme: nextTheme });
      uiState.theme = nextTheme;
      applyTheme();
      storage.saveState();
      renderCurrentTab();
    });
    document.getElementById("btnFetchPrices")?.addEventListener("click", prices.handleFetchLatestPrices);
    document.getElementById("btnRecordSnapshot")?.addEventListener("click", storage.recordTodayNavSnapshot);
    const backupBtn = document.getElementById("btnBackupMenu");
    const backupMenu = document.getElementById("backupDropdown");
    if (backupBtn && backupMenu) {
      backupBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        backupMenu.classList.toggle("hidden");
      });
      document.addEventListener("click", () => backupMenu.classList.add("hidden"));
    }
    document.getElementById("btnResetInitial")?.addEventListener("click", storage.resetToInitialData);
    document.querySelectorAll(".nav-range-btn").forEach(
      (btn) => btn.addEventListener("click", () => {
        uiState.navRange = btn.dataset.range;
        storage.saveState();
        updateSegmentedButtons();
        charts.renderChartNavHistory();
      })
    );
    document.getElementById("chkShowDrawdown").checked = uiState.showDrawdown;
    document.getElementById("chkShowDrawdown").addEventListener("change", (e) => {
      uiState.showDrawdown = e.target.checked;
      storage.saveState();
      charts.renderChartNavHistory();
    });
    document.querySelectorAll(".alloc-mode-btn").forEach(
      (btn) => btn.addEventListener("click", () => {
        uiState.allocMode = btn.dataset.alloc;
        storage.saveState();
        updateSegmentedButtons();
        charts.renderChartAllocation();
      })
    );
    document.querySelectorAll(".rank-scope-btn").forEach(
      (btn) => btn.addEventListener("click", () => {
        uiState.rankScope = btn.dataset.scope;
        storage.saveState();
        updateSegmentedButtons();
        charts.renderChartPnlRank();
      })
    );
    document.querySelectorAll(".period-btn").forEach(
      (btn) => btn.addEventListener("click", () => {
        uiState.realizedPeriod = btn.dataset.period;
        storage.saveState();
        updateSegmentedButtons();
        charts.renderChartRealizedTrend();
      })
    );
    tables.bindTableAndFormEvents();
    bindBatchImportControllers(ctx);
    drawer.bindDrawerEvents();
    divInfer.bindEvents();
    etfWeights.bindEvents();
    bindClearHistoryEvents();
    bindHelpTipPopover();
    document.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName || "";
      const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
      if (e.key === "Escape") {
        hideHelpPopover();
        drawer.closeDrawer();
        divInfer.closeModal();
        etfWeights.closeModal();
        closeClearHistoryModal();
        return;
      }
      if (typing) return;
      if (e.key === "/") {
        e.preventDefault();
        switchTab("stocks");
        setTimeout(() => document.getElementById("inputStockSearch").focus(), 30);
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        switchTab("ledger");
        setTimeout(() => document.getElementById("txCode").focus(), 30);
      }
    });
  }
  async function startApp() {
    const Vault = globalThis.TWStockVault;
    if (!Vault) {
      showToast("加密金庫模組尚未載入，請重新整理頁面。", "error");
      return;
    }
    function registerDockHooks() {
      if (!globalThis.TWStock || !globalThis.TWStock.Dock || typeof globalThis.TWStock.Dock.registerPageHooks !== "function") {
        return;
      }
      globalThis.TWStock.Dock.registerPageHooks({
        exportExcel: () => storage.exportExcelWorkbook(),
        clearPortfolioHistory: (scopes) => storage.clearPortfolioHistory(scopes),
        onPortfolioRestored: () => {
          storage.loadState();
          hydrateDynamicSymbolDict();
          recomputeAndRenderAll();
          void syncAfterLedgerChange({ reason: "dock_restore", forceSnapshot: true, warnOnFail: true });
        },
        getSessionStatus: () => {
          const draftIds = ["txCode", "txPrice", "txShares"];
          const draftCount = draftIds.filter((id) => {
            const el = document.getElementById(id);
            return el && String(el.value || "").trim().length > 0;
          }).length;
          const runningTasks = [];
          const fetchBtn = document.getElementById("btnFetchPrices");
          if (prices && prices.isFetching && prices.isFetching() || fetchBtn && fetchBtn.disabled) runningTasks.push("更新股價中");
          if (isSyncingSymbolDict) runningTasks.push("同步台股代號字典");
          return { draftCount, runningTasks };
        }
      });
    }
    onUiPrefsChange((prefs) => {
      uiState.theme = prefs.theme;
      applyTheme();
      renderCurrentTab();
    });
    const hasSeed = Boolean(
      globalThis.INITIAL_PORTFOLIO_DATA && Array.isArray(globalThis.INITIAL_PORTFOLIO_DATA.stocks) && globalThis.INITIAL_PORTFOLIO_DATA.stocks.length > 0
    );
    await Vault.boot({ hasLocalSeed: hasSeed });
    storage.loadState();
    hydrateDynamicSymbolDict();
    applyTheme();
    bindEvents();
    registerDockHooks();
    createPageGuideController({
      getFormulaEntry: (key) => {
        const s = latestSummary || {};
        const methodLabel = uiState.costMethod === "fifo" ? "FIFO 先進先出" : "移動平均法";
        const totalEquityIn = (Number(s.totalBankPayments) || 0) + (Number(s.latestLoanBalance) || 0) + (Number(s.totalNetCapitalIn) || 0);
        if (key === "kpi-equity") {
          const mrText = s.overallMaintenanceRatio !== null && s.overallMaintenanceRatio !== void 0 ? `${(s.overallMaintenanceRatio * 100).toFixed(1)}%` : "目前無融資／融券";
          return {
            title: "現有持股帳面淨權益",
            summary: "代表目前所有持股依最新收盤價換算後的淨值（已扣除預估賣出稅費與融資借款負債）。",
            formulaLines: [
              `目前持股淨權益 = $${fmtInt(s.totalStockValue || 0)}（${s.holdingCount || 0} 檔持股）`,
              `融資餘額負債 = $${fmtInt(s.totalMarginLoan || 0)}`,
              `整戶維持率 = ${mrText}`
            ],
            tip: "點擊「⚡ 更新股價並快照」可更新今日最新收盤價與淨值紀錄。"
          };
        }
        if (key === "kpi-pnl") {
          return {
            title: "累計總收益（已實現＋未實現）",
            summary: "加總所有歷史賣出損益、現金股利以及目前仍持有部位的帳面浮動損益。",
            formulaLines: [
              `已實現含息 = ${fmtSigned(s.totalRealizedPnl || 0)}（含股利 $${fmtInt(s.totalDividends || 0)}）`,
              `帳面未實現 = ${fmtSigned(s.totalUnrealizedPnl || 0)}`,
              `合計 = ${fmtSigned(s.totalCombinedPnl || 0)}`
            ],
            tip: `目前採用「${methodLabel}」計算未實現與已實現成本，可在頂部隨時切換比較。`
          };
        }
        if (key === "kpi-roi") {
          return {
            title: "整體投資報酬率",
            summary: "累計總收益相對於總投入資金（銀行繳款＋餘款＋自有增資）的百分比報酬。",
            formulaLines: [
              `總投入基底 = 繳款 $${fmtInt(s.totalBankPayments || 0)} + 餘款 $${fmtInt(s.latestLoanBalance || 0)} + 增資 $${fmtInt(s.totalNetCapitalIn || 0)} = $${fmtInt(totalEquityIn)}`,
              `整體報酬率 = ${fmtSigned(s.totalCombinedPnl || 0)} ÷ $${fmtInt(totalEquityIn)} ≈ ${fmtPct(s.overallRoi, 2, true)}`
            ],
            tip: "若分批投入時間差距大，建議同時參考「XIRR 年化報酬率」更能反映時間價值。"
          };
        }
        if (key === "kpi-xirr") {
          return {
            title: "整體股票 / 自有資金 XIRR 年化",
            summary: "將不同日期的每筆買進、賣出、配息與目前淨值，折算為等效年化報酬率。",
            formulaLines: [
              `整體股票 XIRR = ${fmtPct(s.stockXirr, 2, true)}（股票現金流）`,
              `自有資金 XIRR = ${fmtPct(s.equityXirr, 2, true)}（含借款／增資）`
            ],
            tip: "當自有資金 XIRR 高於股票 XIRR，代表槓桿資金的投資效率高於借款利率成本。"
          };
        }
        if (key === "cost-mode") {
          return {
            title: "成本計算法：移動平均 vs FIFO",
            summary: "僅改變已實現與未實現的成本分攤口徑，不影響總資產淨值與累計總收益。",
            formulaLines: [
              `目前模式：${methodLabel}`,
              "移動平均：每次買進更新加權均價",
              "FIFO 先進先出：賣出優先扣除最早買進批號"
            ],
            tip: "切換後所有 KPI、排行圖與明細抽屜會即時重算，不修改原始交易紀錄。"
          };
        }
        if (key === "nav-mdd") {
          const mddTxt = document.getElementById("mddBadge")?.textContent?.trim() || "最大回撤 --";
          return {
            title: "區間最大回撤（MDD）",
            summary: "衡量選定區間內，資產淨值從歷史最高峰跌落至後續波谷的最大百分比跌幅。",
            formulaLines: [
              `目前顯示：${mddTxt}`,
              "MDD = (波谷淨值 − 前期高峰淨值) ÷ 前期高峰淨值"
            ],
            tip: "勾選「疊加回撤曲線」可同時觀察回撤深度與修復時間。"
          };
        }
        if (key === "alloc-lookthrough") {
          return {
            title: "持股配置與 ETF 穿透曝險",
            summary: "切換「穿透 ETF」模式後，系統會依 ETF 成分股權重把間接持股拆回個股合併計算。",
            formulaLines: [
              `目前持股檔數：${s.holdingCount || 0} 檔`,
              "單股實質曝險 = 直接持股市值 + Σ(ETF 市值 × 該股權重)"
            ],
            tip: "可點擊「⚙ ETF 成分股比例」自行更新或貼上各檔 ETF 最新權重。"
          };
        }
        if (key === "stock-weighted-upside") {
          const st = tables.getLatestTargetFootStats?.() || null;
          const mathHtml = '<div class="tw-math-eq"><span>淨值加權空間 ＝</span><span class="tw-math-frac"><span class="tw-math-num">Σ（各股帳面淨值 × <span class="tw-math-frac is-sub"><span class="tw-math-num">目標價 − 現價</span><span class="tw-math-den">現價</span></span>）</span><span class="tw-math-den">Σ 各股帳面淨值</span></span></div>';
          if (!st || !(st.weightedUpsideDen > 0)) {
            return {
              title: "表尾「淨值加權空間」",
              summary: "依目前「有持股且有設目標價」標的的帳面淨值加權計算，若全數走到目標價時整體持股淨值的預估漲跌幅。",
              formulaMathHtml: mathHtml,
              formulaLines: [
                "目前篩選清單尚無「有持股且已設目標價」的標的，故不計入加權。"
              ],
              tip: "前往看盤頁「基本面與展望」設定目標價後，表尾會依目前視角即時加權重算。"
            };
          }
          const topItems = st.items.slice(0, 5);
          const restItems = st.items.slice(5);
          const detailLines = topItems.map(
            (it) => `• ${it.code} ${it.name}：淨值 $${fmtInt(it.marketValue)} × ${fmtPct(it.upside, 2, true)} = ${fmtSigned(it.contrib)}（$${fmtNum(it.currentPrice, 2)} → $${fmtNum(it.effTarget, 1)}）`
          );
          if (restItems.length > 0) {
            const restNet = restItems.reduce((sum, x) => sum + x.marketValue, 0);
            const restContrib = restItems.reduce((sum, x) => sum + x.contrib, 0);
            detailLines.push(`• 其餘 ${restItems.length} 檔合計：淨值 $${fmtInt(restNet)} → 貢獻 ${fmtSigned(restContrib)}`);
          }
          return {
            title: "表尾「淨值加權空間」",
            summary: "以各股帳面淨值當權重，計算目前有設目標價的持股若全數走到各自目標價，整體持股淨值預估變動幅度（比簡單平均更能反映重倉股影響）。",
            formulaMathHtml: mathHtml,
            formulaLines: [
              `目前視角：${st.viewLabel}（計入 ${st.items.length} 檔持股，達標 ${st.reachedCount}/${st.targetCount} 檔）`,
              `實算：${fmtSigned(st.weightedUpsideNum)} ÷ $${fmtInt(st.weightedUpsideDen)} = ${fmtPct(st.weightedUpside, 2, true)}`,
              ...detailLines
            ],
            tip: "切換上方「各股設定 / 看短 / 看中 / 看長」或篩選分類時，此算式與數值會即時同步重算。"
          };
        }
        return null;
      },
      steps: [
        {
          selector: "#kpiGrid",
          title: "四大核心資產指標與維持率",
          body: "這裡彙總您目前的持股淨權益、累計總收益、整體報酬率與 XIRR 年化報酬；若有融資融券部位也會同步顯示整戶維持率。",
          tip: "點擊頂部「ⓘ 引導」可隨時查看每個數字代入真實帳務後的算式。",
          beforeShow: () => switchTab("dashboard")
        },
        {
          selector: "#btnFetchPrices",
          title: "一鍵更新股價與快照",
          body: "可即時同步最新收盤價並記錄當日淨值快照；左側切換器也能在「移動平均」與「FIFO 先進先出」間即時比對損益。",
          beforeShow: () => switchTab("dashboard")
        },
        {
          selector: "#chartNavHistory",
          title: "資產淨值與最大回撤走勢",
          body: "檢視總資產淨值、扣除借款餘款後的純獲利曲線，並可切換 3M / 6M / 1Y / 3Y / ALL 或疊加歷史回撤百分比。",
          beforeShow: () => switchTab("dashboard")
        },
        {
          selector: "#chartAllocation",
          title: "持股配置與 ETF 穿透分析",
          body: "除了依個股、類別與含現金檢視，還能切換「穿透 ETF」算出您實際對單一權值股的集中度風險。",
          beforeShow: () => switchTab("dashboard")
        },
        {
          selector: "#tab-stocks",
          title: "股票總表與個股明細抽屜",
          body: "支援依分類、關鍵字篩選與排序；點擊任一標的列即可打開抽屜檢視交易明細、筆記與「除權息自動推算」。",
          beforeShow: () => switchTab("stocks")
        },
        {
          selector: "#tab-ledger",
          title: "新增交易、批次匯入與範本下載",
          body: "支援單筆買賣／融資券／配息配股與 Excel / CSV / ODS 批次匯入，亦可直接點「📥 下載範例範本」取得空白或示範檔。",
          beforeShow: () => switchTab("ledger")
        },
        {
          selector: "#twDockSettingsMenu .dock-submenu-panel",
          title: "共用設定選單與加密備份",
          body: "集中管理 7 大功能：備份／匯出（.vault.enc 與跨平台 Excel/ODS/CSV/JSON/Markdown）、資安金庫（主密碼與救援金鑰）、金鑰與 AI 設定、風格主題（深淺色／紅漲綠跌／密度）、檢查更新、清除重置與登出。",
          tip: "導覽結束後可隨時點底部「設定」開啟，或點頂部「🎯 導覽」重播。",
          beforeShow: () => {
            globalThis.TWStock?.Dock?.openSubmenu?.();
          },
          afterHide: () => {
            globalThis.TWStock?.Dock?.closeSubmenu?.();
          }
        }
      ],
      onStop: () => {
        globalThis.TWStock?.Dock?.closeSubmenu?.();
      }
    });
    tables.toggleTxFormVisibility();
    switchTab("dashboard");
    recomputeAndRenderAll();
    setTimeout(async () => {
      await maybeSyncMarketSymbolDict();
      await prices.handleFetchLatestPrices({ auto: true });
      await navBackfill.maybeAutoBackfillHistoricalNav("boot");
    }, 150);
    Vault.onLock(() => {
      appData = {
        stocks: [],
        transactions: [],
        dayTrades: [],
        monthlyPayments: [],
        navSnapshots: [],
        capitalFlows: [],
        etfHoldings: {},
        annualStats: [],
        loanConfig: { bankDisbursement: 0, loans: [] }
      };
    });
    Vault.onUnlock(() => {
      storage.loadState();
      hydrateDynamicSymbolDict();
      applyTheme();
      recomputeAndRenderAll();
      setTimeout(async () => {
        await maybeSyncMarketSymbolDict();
        await prices.handleFetchLatestPrices({ auto: true });
        await navBackfill.maybeAutoBackfillHistoricalNav("unlock");
      }, 150);
    });
  }
  var HELP_TIPS = {
    "xirr-portfolio": '<div class="font-semibold mb-1">XIRR（延伸內部報酬率）</div>把<strong>不同時間點</strong>的每一筆入金、出金、配息與目前淨值都換算成<strong>等效年化報酬率</strong>，比單純總報酬率更能反映資金投入時間長短。<br/><div class="mt-1.5 text-[11px] opacity-90">• <strong>整體股票 XIRR</strong>：只看股票買賣與配息現金流<br/>• <strong>自有資金 XIRR</strong>：從自己口袋（含借款繳款／增提）算起的年化報酬</div>',
    "xirr-stock": '<div class="font-semibold mb-1">個股 XIRR（年化報酬率）</div>考量該標的<strong>每筆買進、賣出、配息的確切日期</strong>與目前帳面淨值所算出的等效年化報酬率；持有期間很短或現金流單向時，數值波動會較大。',
    "target-trend": '<div class="font-semibold mb-1">🎯 目標價與趨勢 — 導覽小解說</div><ul class="space-y-1.5 text-[11px] leading-relaxed"><li><strong>1. 週期標記 目標(短／中／長)：</strong>對應看盤頁「基本面與展望」的短期（1～3 月）、中期（2～4 季，預設）、長期（1～3 年+），與技術面 TP1／TP2 各自獨立。</li><li><strong>2. 來源徽章：</strong>只顯示目前採用來源；點擊可開啟對照視窗查看算式，並直接切換不同來源或短／中／長週期。</li><li><strong>3. 三期多空燈號：</strong>紅點偏多／黃點中性／綠點偏空（隨漲跌配色切換），一眼辨識共振或背離。</li><li><strong>4. 表尾「淨值加權空間」：</strong>依各檔帳面淨值加權計算整體距離目標空間，隨上方視角切換即時重算。</li></ul>'
  };
  var activeHelpTipAnchor = null;
  var helpTipPinned = false;
  function applyTargetChoiceFromPopover(code, provKey, horizonKey) {
    const notesAll = storage.readVaultJsonSafe(NOTES_STORAGE_KEY, {}) || {};
    const cur = notesAll[code] && typeof notesAll[code] === "object" ? { ...notesAll[code] } : {};
    const byProv = cur.outlookByProvider && typeof cur.outlookByProvider === "object" ? cur.outlookByProvider : {};
    const entry = provKey && byProv[provKey] ? byProv[provKey] : null;
    let nextTp = cur.targetPrice;
    let nextBasis = cur.targetPriceBasis || "";
    let nextModelTag = cur.targetPriceModelTag || "";
    let nextUpdatedAt = todayLocalISO();
    let nextHorizon = horizonKey && ["short", "medium", "long"].includes(horizonKey) ? horizonKey : cur.targetPriceHorizon || "medium";
    if (entry) {
      const hTargets = entry.horizonTargets && typeof entry.horizonTargets === "object" ? entry.horizonTargets : null;
      if (horizonKey && hTargets && hTargets[horizonKey] && Number(hTargets[horizonKey].price) > 0) {
        nextTp = Number(hTargets[horizonKey].price);
        nextBasis = hTargets[horizonKey].basis || entry.targetPriceBasis || "";
        nextHorizon = horizonKey;
      } else if (Number(entry.targetPrice) > 0) {
        nextTp = Number(entry.targetPrice);
        nextBasis = entry.targetPriceBasis || "";
        nextHorizon = hTargets ? "medium" : "legacy";
      }
      nextModelTag = entry.targetPriceModelTag || entry.modelTag || provKey;
      nextUpdatedAt = entry.updatedAt || nextUpdatedAt;
      cur.targetPriceSource = provKey;
      cur.outlookActiveProvider = provKey;
      cur.horizons = entry.horizons || cur.horizons || null;
      cur.horizonTargets = entry.horizonTargets || cur.horizonTargets || null;
    } else {
      const hTargets = cur.horizonTargets && typeof cur.horizonTargets === "object" ? cur.horizonTargets : null;
      if (horizonKey && hTargets && hTargets[horizonKey] && Number(hTargets[horizonKey].price) > 0) {
        nextTp = Number(hTargets[horizonKey].price);
        nextBasis = hTargets[horizonKey].basis || nextBasis;
        nextHorizon = horizonKey;
      }
    }
    notesAll[code] = {
      ...cur,
      targetPrice: nextTp,
      targetPriceHorizon: nextHorizon,
      targetPriceModelTag: nextModelTag,
      targetPriceBasis: nextBasis,
      targetPriceUpdatedAt: nextUpdatedAt,
      updatedAt: todayLocalISO()
    };
    storage.writeVaultJsonSafe(NOTES_STORAGE_KEY, notesAll);
    uiState.targetView = "stock";
    recomputeAndRenderAll();
    const hLabel = HORIZON_META[nextHorizon] ? HORIZON_META[nextHorizon].label : "舊單一目標";
    showToast(`已切換 ${code} 目標價（${hLabel}）`, "success");
  }
  function buildTargetOriginPopoverHtml(code) {
    const m = latestSummary && Array.isArray(latestSummary.stockMetrics) ? latestSummary.stockMetrics.find((x) => x.code === code) : null;
    if (!m) return "";
    const st = appData && Array.isArray(appData.stocks) && appData.stocks.find((s) => s.code === code) || { code: m.code, name: m.name };
    const horizonOverride = uiState.targetView && ["short", "medium", "long"].includes(uiState.targetView) ? uiState.targetView : null;
    const meta = resolveTargetPriceMeta(st, latestNotesByCode, { horizonOverride });
    const effTarget = meta.targetPrice;
    if (!effTarget) return "";
    const isHit = m.currentPrice >= effTarget;
    const gapPct = m.currentPrice > 0 ? (effTarget - m.currentPrice) / m.currentPrice * 100 : null;
    const anaUrl = `analysis.html?code=${encodeURIComponent(m.code)}&tab=analysis`;
    const scopeNote = meta.fromNotes ? "資料來源：看盤頁「📝 基本面與展望」分頁（與「技術分析」分頁的 TP1／TP2 停利價各自獨立）" : "資料來源：帳務本舊欄位（stock.analysis），非看盤頁「技術分析」分頁";
    const statusLine = isHit ? `帳務現價 $${fmtNum(m.currentPrice, 2)} ≥ 目標價 $${fmtNum(effTarget, 1)} → 觸發「🎯 達目標價」` : gapPct !== null ? `帳務現價 $${fmtNum(m.currentPrice, 2)} 距目標價 $${fmtNum(effTarget, 1)} 空間 ${gapPct >= 0 ? "+" : ""}${gapPct.toFixed(2)}%` : `目標價 $${fmtNum(effTarget, 1)}`;
    const hTargets = meta.activeHorizonTargets;
    const horizonPickerHtml = hTargets ? `<div class="tp-pop-horizon-wrap">
        <div class="tp-pop-section-title">本股採用週期（點一下立即切換）</div>
        <div class="tp-pop-horizon-grid">
          ${HORIZON_KEYS.filter((hk) => hTargets[hk] && Number(hTargets[hk].price) > 0).map((hk) => {
      const hm = HORIZON_META[hk];
      const p = Number(hTargets[hk].price);
      const dPct = m.currentPrice > 0 ? (p - m.currentPrice) / m.currentPrice * 100 : 0;
      const isAct = meta.horizonKey === hk;
      return `<button type="button" class="tp-pop-horizon-btn${isAct ? " is-active" : ""}" data-tp-pick-code="${escapeHtml(m.code)}" data-tp-pick-prov="${escapeHtml(meta.sourceKey)}" data-tp-pick-h="${hk}">
                <div class="tp-pop-horizon-name">${hm.label}（${hm.range}）${isAct ? " ✓" : ""}</div>
                <div class="tp-pop-horizon-price tabular-nums">$${fmtNum(p, 1)}</div>
                <div class="tp-pop-horizon-gap tabular-nums ${dPct >= 0 ? "rise-text" : "fall-text"}">${dPct >= 0 ? "+" : ""}${dPct.toFixed(1)}%</div>
              </button>`;
    }).join("")}
        </div>
      </div>` : "";
    const unpricedRefs = Array.isArray(meta.allProviderRefs) ? meta.allProviderRefs.filter((r) => !r.hasAnyPrice) : [];
    const unpricedNoteHtml = unpricedRefs.length > 0 ? `<div class="text-[10px] text-slate-400 pt-1">另有 ${unpricedRefs.map((r) => `${r.icon} ${escapeHtml(r.shortLabel)}`).join("、")} 本次未設量化目標價</div>` : "";
    const showAlts = Array.isArray(meta.alternatives) && meta.alternatives.length > 0 && (meta.alternatives.length > 1 || meta.alternatives[0].provider !== meta.sourceKey) || unpricedRefs.length > 0;
    const altsHtml = showAlts ? `<div class="tp-pop-alts">
        <div class="tp-pop-alts-title">「基本面與展望」分頁已存目標價對照（點按鈕直接切換）</div>
        ${meta.alternatives.map((alt) => {
      const altPills = alt.horizonTargets ? HORIZON_KEYS.filter((hk) => alt.horizonTargets[hk] && Number(alt.horizonTargets[hk].price) > 0).map((hk) => {
        const isCombo = alt.isActive && meta.horizonKey === hk;
        return `<button type="button" class="tp-pop-alt-pill${isCombo ? " is-active" : ""}" data-tp-pick-code="${escapeHtml(m.code)}" data-tp-pick-prov="${escapeHtml(alt.provider)}" data-tp-pick-h="${hk}">${HORIZON_META[hk].shortLabel} $${fmtNum(alt.horizonTargets[hk].price, 1)}${isCombo ? " ✓" : ""}</button>`;
      }).join("") : `<button type="button" class="tp-pop-alt-pill${alt.isActive ? " is-active" : ""}" data-tp-pick-code="${escapeHtml(m.code)}" data-tp-pick-prov="${escapeHtml(alt.provider)}" data-tp-pick-h="legacy">單價 $${fmtNum(alt.targetPrice, 1)}${alt.isActive ? " ✓" : ""}</button>`;
      return `<div class="tp-pop-alt-item">
              <div class="tp-pop-alt-head">
                <span class="font-medium">${alt.icon} ${escapeHtml(alt.modelTag || alt.shortLabel)}${alt.updatedAt ? ` <span class="tp-pop-alt-ts font-mono">${escapeHtml(alt.updatedAt)}</span>` : ""}${alt.isLegacy ? ' <span class="text-[10px] text-amber-400">舊格式相容</span>' : ""}</span>
                ${alt.isActive ? '<span class="tp-pop-active-tag">目前來源</span>' : ""}
              </div>
              <div class="tp-pop-alt-pills">${altPills}</div>
              <div class="tp-pop-alt-basis">${escapeHtml(alt.targetPriceBasis)}</div>
            </div>`;
    }).join("")}
        ${unpricedNoteHtml}
      </div>` : "";
    return `<div class="tp-pop-card">
    <div class="tp-pop-header">
      <div class="font-semibold">目標價 $${fmtNum(effTarget, 1)}（${escapeHtml(m.code)} ${escapeHtml(m.name)}）</div>
      <div class="flex flex-wrap items-center gap-1.5 mt-1">
        <span class="tp-origin-badge ${meta.badgeClass}">${meta.icon} ${escapeHtml(meta.label)}</span>
        ${meta.horizonLabel ? `<span class="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 font-medium">${escapeHtml(meta.horizonLabel)}</span>` : ""}
        ${meta.updatedAt ? `<span class="text-[10px] opacity-70 font-mono">${escapeHtml(meta.updatedAt)}</span>` : ""}
      </div>
    </div>
    <div class="tp-pop-scope-note">${escapeHtml(scopeNote)}</div>
    <div class="tp-pop-status ${isHit ? "rise-text" : ""}">${escapeHtml(statusLine)}</div>
    ${horizonPickerHtml}
    <div class="tp-pop-basis-wrap">
      <div class="tp-pop-section-title">計算依據</div>
      <div class="tp-pop-basis">${escapeHtml(meta.basis)}</div>
    </div>
    ${altsHtml}
    <a href="${escapeHtml(anaUrl)}" class="tp-pop-cta" title="點擊前往 ${escapeHtml(m.code)} 基本面與展望分頁">📝 前往「基本面與展望」完整檢視或手動修改目標價 →</a>
  </div>`;
  }
  function hideHelpPopover() {
    const pop = document.getElementById("floatingHelpPopover");
    if (pop) {
      pop.classList.add("hidden");
      pop.classList.remove("help-tip-popover--wide");
    }
    activeHelpTipAnchor = null;
    helpTipPinned = false;
  }
  function showHelpPopover(anchor, pinned = false) {
    const pop = document.getElementById("floatingHelpPopover");
    if (!pop || !anchor) return;
    const originCode = anchor.dataset.targetOriginCode;
    const isTargetOrigin = Boolean(originCode);
    const html = isTargetOrigin ? buildTargetOriginPopoverHtml(originCode) : HELP_TIPS[anchor.dataset.helpTip];
    if (!html) return;
    pop.innerHTML = html;
    pop.classList.toggle("help-tip-popover--wide", isTargetOrigin);
    pop.classList.remove("hidden");
    activeHelpTipAnchor = anchor;
    helpTipPinned = pinned;
    const rect = anchor.getBoundingClientRect();
    const popW = pop.offsetWidth || (isTargetOrigin ? 390 : 290);
    const popH = pop.offsetHeight || (isTargetOrigin ? 180 : 110);
    const pad = 10;
    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(pad, Math.min(window.innerWidth - popW - pad, left));
    let top = rect.bottom + 8;
    if (top + popH > window.innerHeight - pad) {
      top = Math.max(pad, rect.top - popH - 8);
    }
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }
  function bindHelpTipPopover() {
    const tipSelector = "[data-help-tip], [data-target-origin-code]";
    document.addEventListener("mouseover", (e) => {
      const btn = e.target.closest?.(tipSelector);
      if (!btn || helpTipPinned) return;
      showHelpPopover(btn, false);
    });
    document.addEventListener("mouseout", (e) => {
      const btn = e.target.closest?.(tipSelector);
      if (!btn || helpTipPinned) return;
      const rel = e.relatedTarget;
      if (rel && (btn.contains(rel) || document.getElementById("floatingHelpPopover")?.contains(rel))) return;
      hideHelpPopover();
    });
    document.addEventListener("click", (e) => {
      const pickBtn = e.target.closest?.("[data-tp-pick-code]");
      if (pickBtn) {
        e.preventDefault();
        e.stopPropagation();
        const pickCode = pickBtn.dataset.tpPickCode;
        const pickProv = pickBtn.dataset.tpPickProv || "";
        const pickH = pickBtn.dataset.tpPickH || "";
        applyTargetChoiceFromPopover(pickCode, pickProv, pickH);
        const pop2 = document.getElementById("floatingHelpPopover");
        if (pop2 && activeHelpTipAnchor) {
          pop2.innerHTML = buildTargetOriginPopoverHtml(pickCode);
        }
        return;
      }
      const btn = e.target.closest?.(tipSelector);
      if (btn) {
        e.preventDefault();
        e.stopPropagation();
        if (activeHelpTipAnchor === btn && helpTipPinned) hideHelpPopover();
        else showHelpPopover(btn, true);
        return;
      }
      const pop = document.getElementById("floatingHelpPopover");
      if (pop && !pop.contains(e.target)) hideHelpPopover();
    });
    window.addEventListener("scroll", () => {
      if (activeHelpTipAnchor && !helpTipPinned) hideHelpPopover();
    }, true);
    const popEl = document.getElementById("floatingHelpPopover");
    if (popEl) {
      popEl.addEventListener("mouseleave", (e) => {
        if (helpTipPinned) return;
        const rel = e.relatedTarget;
        if (rel && activeHelpTipAnchor && activeHelpTipAnchor.contains(rel)) return;
        hideHelpPopover();
      });
    }
  }
  if (typeof document !== "undefined") {
    startApp();
  }
})();
