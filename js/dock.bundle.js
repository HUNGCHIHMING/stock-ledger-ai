/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
  // src/shared/format.js
  function escapeHtml(s) {
    return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function sanitizeSafeHref(href) {
    const raw = String(href ?? "").trim();
    if (!raw) return { href: "", isExternal: false };
    const stripped = raw.replace(/[\u0000-\u001f\u007f\s]+/g, "");
    if (/^(?:javascript|data|vbscript):/i.test(stripped)) {
      return { href: "", isExternal: false };
    }
    const isExternal = /^(?:https?:\/\/|\/\/)/i.test(raw);
    return { href: raw, isExternal };
  }
  function maskKey(k) {
    const s = String(k || "").trim();
    if (!s) return "";
    return s.length <= 4 ? "••••" : `••••${s.slice(-4)}`;
  }
  function todayLocalISO(date = /* @__PURE__ */ new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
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
      const { storage, key } = getPrefsStorage();
      if (!storage) return { ...DEFAULT_UI_PREFS };
      const raw = storage.getItem(key);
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
      const { storage, key } = getPrefsStorage();
      if (storage) {
        storage.setItem(key, JSON.stringify(next));
      }
    } catch (_) {
    }
    applyUiPrefsToDocument(next);
    emitUiPrefsChange(next);
    return next;
  }
  function resetUiPrefs() {
    const next = { ...DEFAULT_UI_PREFS };
    try {
      const { storage, key } = getPrefsStorage();
      if (storage) {
        storage.setItem(key, JSON.stringify(next));
      }
    } catch (_) {
    }
    applyUiPrefsToDocument(next);
    emitUiPrefsChange(next);
    return next;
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

  // src/ai/config.js
  var AI_CONFIG_KEY = "tw_stock_ai_config_v1";
  function sanitizeApiKey(raw) {
    let s = String(raw ?? "").replace(/[\uFEFF\u200B-\u200D]/g, "").replace(/\u00A0/g, " ").trim();
    if (!s) return "";
    s = s.replace(/^export\s+/i, "").replace(/^(?:GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|CLAUDE_API_KEY|API_KEY|FINMIND_TOKEN|KEY)\s*=\s*/i, "").replace(/^Authorization\s*:\s*Bearer\s+/i, "").replace(/^Bearer\s+/i, "").trim();
    if (s.startsWith('"') && s.endsWith('"') || s.startsWith("'") && s.endsWith("'") || s.startsWith("`") && s.endsWith("`")) {
      s = s.slice(1, -1).trim();
    }
    s = s.replace(/\s+/g, "");
    if (/^•{2,}/.test(s)) return "";
    return s;
  }
  var AI_PROVIDER_LABELS = {
    gemini: "Google Gemini",
    claude: "Anthropic Claude",
    openai: "OpenAI",
    ollama: "本機 Ollama"
  };
  function detectApiKeyProvider(rawKey) {
    const clean = sanitizeApiKey(rawKey);
    if (!clean) return null;
    if (/^(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_.-]{16,})$/.test(clean)) return "gemini";
    if (/^sk-ant-[0-9A-Za-z_-]{8,}$/.test(clean)) return "claude";
    if (/^sk-(?!ant-)[0-9A-Za-z_-]{16,}$/.test(clean)) return "openai";
    return null;
  }
  function getVault() {
    return globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked() ? globalThis.TWStockVault : null;
  }
  function readStoreRaw(key) {
    const v = getVault();
    if (v) return v.getItem(key);
    return null;
  }
  function writeStoreRaw(key, val, opts) {
    const v = getVault();
    if (!v) {
      throw new Error("加密金庫尚未解鎖，拒絕寫入敏感設定");
    }
    if (opts !== void 0) v.setItem(key, val, opts);
    else v.setItem(key, val);
  }
  function getEffectiveConfig() {
    let ls = {};
    try {
      const raw = readStoreRaw(AI_CONFIG_KEY);
      if (raw) ls = JSON.parse(raw) || {};
    } catch (_) {
    }
    const provider = ls.provider || "gemini";
    const sessionOnly = Boolean(ls.sessionOnlyKeys);
    const v = getVault();
    const sessSec = v && v.getSessionSecret("ai_keys") || {};
    const savedApiKeys = ls.apiKeys && typeof ls.apiKeys === "object" ? { ...ls.apiKeys } : {};
    const legacyProv = ls.provider || "gemini";
    if (savedApiKeys[legacyProv] === void 0 && typeof ls.apiKey === "string" && ls.apiKey.trim()) {
      savedApiKeys[legacyProv] = ls.apiKey.trim();
    }
    const geminiMem = sessSec.gemini || "";
    const claudeMem = sessSec.claude || "";
    const openaiMem = sessSec.openai || "";
    const fmMem = sessSec.finmindToken || "";
    const geminiKey = sessionOnly ? geminiMem || "" : geminiMem || (savedApiKeys.gemini !== void 0 && savedApiKeys.gemini !== "" ? savedApiKeys.gemini : "") || "";
    const claudeKey = sessionOnly ? claudeMem || "" : claudeMem || (savedApiKeys.claude !== void 0 && savedApiKeys.claude !== "" ? savedApiKeys.claude : "") || "";
    const openaiKey = sessionOnly ? openaiMem || "" : openaiMem || (savedApiKeys.openai !== void 0 && savedApiKeys.openai !== "" ? savedApiKeys.openai : "") || "";
    const apiKeys = {
      gemini: sanitizeApiKey(geminiKey),
      claude: sanitizeApiKey(claudeKey),
      openai: sanitizeApiKey(openaiKey)
    };
    const activeApiKey = provider === "ollama" ? "" : apiKeys[provider] || "";
    const savedModels = ls.models && typeof ls.models === "object" ? { ...ls.models } : {};
    if (savedModels[legacyProv] === void 0 && typeof ls.model === "string" && ls.model.trim()) {
      savedModels[legacyProv] = ls.model.trim();
    }
    const cachedMap = ls.cachedModels && typeof ls.cachedModels === "object" ? ls.cachedModels : {};
    const firstCached = (p) => Array.isArray(cachedMap[p]) && cachedMap[p][0] ? String(cachedMap[p][0]).trim() : "";
    const models = {
      gemini: savedModels.gemini || firstCached("gemini"),
      claude: savedModels.claude || firstCached("claude"),
      openai: savedModels.openai || firstCached("openai"),
      ollama: savedModels.ollama || firstCached("ollama")
    };
    const activeModel = models[provider] || ls.model || "";
    const savedEndpoints = ls.endpoints && typeof ls.endpoints === "object" ? { ...ls.endpoints } : {};
    if (savedEndpoints[legacyProv] === void 0 && typeof ls.endpoint === "string" && ls.endpoint.trim()) {
      savedEndpoints[legacyProv] = ls.endpoint.trim();
    }
    const endpoints = {
      openai: savedEndpoints.openai !== void 0 ? savedEndpoints.openai : "",
      ollama: savedEndpoints.ollama !== void 0 ? savedEndpoints.ollama : ""
    };
    const activeEndpoint = provider === "gemini" || provider === "claude" ? "" : endpoints[provider] || "";
    const resolveSource = (p) => {
      if (p === "ollama") return "ollama";
      const memVal = p === "gemini" ? geminiMem : p === "claude" ? claudeMem : p === "openai" ? openaiMem : "";
      if (memVal) return "sessionMemory";
      if (!sessionOnly && savedApiKeys[p]) return "vault";
      return "none";
    };
    const keySources = {
      gemini: resolveSource("gemini"),
      claude: resolveSource("claude"),
      openai: resolveSource("openai"),
      ollama: "ollama",
      finmind: fmMem ? "sessionMemory" : !sessionOnly && ls.finmindToken ? "vault" : "none"
    };
    const keySource = resolveSource(provider);
    const verifiedAt = ls.verifiedAt && typeof ls.verifiedAt === "object" ? { ...ls.verifiedAt } : {};
    const finmindToken = sessionOnly ? fmMem || "" : fmMem || (ls.finmindToken !== void 0 && ls.finmindToken !== "" ? ls.finmindToken : "") || "";
    const geminiSearchGrounding = Boolean(ls.geminiSearchGrounding);
    return {
      provider,
      endpoint: activeEndpoint,
      model: activeModel,
      apiKey: activeApiKey,
      apiKeys,
      models,
      endpoints,
      finmindToken: sanitizeApiKey(finmindToken),
      sessionOnlyKeys: sessionOnly,
      geminiSearchGrounding,
      cachedModels: ls.cachedModels || {},
      cachedModelMeta: ls.cachedModelMeta || {},
      userSelectedModels: ls.userSelectedModels || {},
      modelAdvisorNotes: ls.modelAdvisorNotes && typeof ls.modelAdvisorNotes === "object" ? ls.modelAdvisorNotes : {},
      verifiedAt,
      keySources,
      keySource
    };
  }
  function saveConfig(cfg) {
    try {
      const v = getVault();
      const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
      const prov = cfg.provider || "gemini";
      const sessionOnly = Boolean(cfg.sessionOnlyKeys);
      const keysObj = isDemo ? { gemini: "", claude: "", openai: "" } : {
        gemini: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.gemini) ?? (prov === "gemini" ? cfg.apiKey : "") ?? ""),
        claude: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.claude) ?? (prov === "claude" ? cfg.apiKey : "") ?? ""),
        openai: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.openai) ?? (prov === "openai" ? cfg.apiKey : "") ?? "")
      };
      const activeKey = isDemo || prov === "ollama" ? "" : keysObj[prov] || "";
      const fmTok = isDemo ? "" : sanitizeApiKey(cfg.finmindToken || "");
      const groundFlag = Boolean(cfg.geminiSearchGrounding);
      if (sessionOnly && v) {
        v.setSessionSecret("ai_keys", {
          gemini: keysObj.gemini,
          claude: keysObj.claude,
          openai: keysObj.openai,
          finmindToken: fmTok
        });
        writeStoreRaw(
          AI_CONFIG_KEY,
          JSON.stringify({
            ...cfg,
            provider: prov,
            geminiSearchGrounding: groundFlag,
            sessionOnlyKeys: true,
            apiKey: "",
            apiKeys: { gemini: "", claude: "", openai: "" },
            finmindToken: ""
          })
        );
      } else {
        if (v) v.removeSessionSecret("ai_keys");
        writeStoreRaw(
          AI_CONFIG_KEY,
          JSON.stringify({
            ...cfg,
            provider: prov,
            geminiSearchGrounding: groundFlag,
            sessionOnlyKeys: false,
            apiKey: activeKey,
            apiKeys: keysObj,
            finmindToken: fmTok
          })
        );
      }
    } catch (_) {
    }
  }
  function clearKeys() {
    try {
      const cur = getEffectiveConfig();
      const v = getVault();
      if (v) v.removeSessionSecret("ai_keys");
      writeStoreRaw(
        AI_CONFIG_KEY,
        JSON.stringify({
          provider: cur.provider || "gemini",
          endpoint: cur.endpoint || "",
          model: cur.model || "",
          sessionOnlyKeys: Boolean(cur.sessionOnlyKeys),
          geminiSearchGrounding: Boolean(cur.geminiSearchGrounding),
          apiKey: "",
          apiKeys: { gemini: "", claude: "", openai: "" },
          models: cur.models || {},
          endpoints: cur.endpoints || {},
          finmindToken: "",
          cachedModels: cur.cachedModels || {},
          cachedModelMeta: cur.cachedModelMeta || {},
          userSelectedModels: cur.userSelectedModels || {},
          modelAdvisorNotes: cur.modelAdvisorNotes || {},
          verifiedAt: {}
        })
      );
    } catch (_) {
    }
  }

  // src/ai/models.js
  var DEPRECATED_RE = /(?:^|[\s\-_.:/])(deprecated|legacy|retired|discontinued|preview-old|old|archive|archived|babbage|davinci)(?:$|[\s\-_.:/])/i;
  var FAST_KW_RE = /(?:^|[\s\-_.:/])(flash|haiku|luna|hydrogen|helium|mini|nano|lite|turbo|fast|small|air|instant)(?:$|[\s\-_.:/])|:(?:[1-9]|1[0-4])b\b/i;
  var DEEP_KW_RE = /(?:^|[\s\-_.:/])(reason|reasoner|reasoning|thinking|think|r1|fable|opus|astra|carbon|pro|ultra|max|deep|heavy)(?:$|[\s\-_.:/])|^o\d/i;
  var FORCE_DEEP_RE = /(?:^|[\s\-_.:/])(reasoner|reasoning|thinking|think|fable|opus|astra|carbon)(?:$|[\s\-_.:/])/i;
  var NON_ANALYSIS_ID_RE = /(?:banana|imagen|veo|lyria|omni|dall-e|sora|whisper|moderation|embedding|aqa|tts|transcribe|realtime|audio|speech|music|robotics|computer-use|bisociative|codex|babbage|davinci|learnlm|shield|guard|embed|instruct(?=$|[-_])|image-generation|(?:^|[-_.:/])image(?:$|[-_.:/])|(?:^|[-_.:/])video(?:$|[-_.:/])|(?:^|[-_.:/])live(?:$|[-_.:/])|(?:^|[-_.:/])vision(?:$|[-_.:/])|search-api|decision)/i;
  var NON_ANALYSIS_META_RE = /(?:nano[\s\-_]*banana|image\s*generation|generate\s*images?|image\s*editing|text[\s\-]*to[\s\-]*speech|text[\s\-]*to[\s\-]*image|video\s*generation|video\s*editing|generate\s*videos?|music\s*generation|audio\s*generation|speech\s*synthesis|computer\s*use|robotics|embedding\s*model)/i;
  var FLOATING_ALIAS_RE = /(?:-latest$|^chatgpt-)/i;
  var MAINLINE_GEMINI_RE = /^gemini-(\d+(?:\.\d+)?)-(?:flash-lite|[a-z]+)(?:-(?:preview|thinking|exp)(?:-\d{2}-\d{2})?)?(?:-\d{3})?$/i;
  var MAINLINE_CLAUDE_RE = /^claude-(?:[a-z]+-\d+(?:[-.]\d+)?|\d+(?:[-.]\d+)?-[a-z]+)(?:-\d{8})?$/i;
  var MAINLINE_OPENAI_GPT_RE = /^gpt-(\d+(?:\.\d+)?)(o)?(?:-[a-z]{3,10})?(?:-\d{4}-\d{2}-\d{2})?$/i;
  var MAINLINE_OPENAI_O_RE = /^o([1-9]\d*)(?:-(?:pro|mini))?(?:-\d{4}-\d{2}-\d{2})?$/i;
  var MAINLINE_DEEPSEEK_RE = /^deepseek-(?:chat|reasoner|v\d+(?:\.\d+)?|r\d+(?:\.\d+)?)$/i;
  var CLOUD_STRICT_PROVS = /* @__PURE__ */ new Set(["gemini", "claude", "openai"]);
  var MIN_INPUT_TOKENS = 128e3;
  var MIN_OUTPUT_TOKENS = 8192;
  function matchesMainlineGrammar(prov, id) {
    const s = String(id || "").trim();
    if (!s) return false;
    if (prov === "gemini") return MAINLINE_GEMINI_RE.test(s);
    if (prov === "claude") return MAINLINE_CLAUDE_RE.test(s);
    if (prov === "openai") {
      return MAINLINE_OPENAI_GPT_RE.test(s) || MAINLINE_OPENAI_O_RE.test(s) || MAINLINE_DEEPSEEK_RE.test(s);
    }
    return true;
  }
  function extractCanonicalModelKey(prov, id) {
    let s = String(id || "").trim().toLowerCase();
    if (!s) return "";
    if (!CLOUD_STRICT_PROVS.has(prov)) return s;
    let prev = "";
    while (s !== prev) {
      prev = s;
      s = s.replace(/-(?:20\d{2}-\d{2}-\d{2}|\d{8})$/, "").replace(/-\d{3}$/, "").replace(/-(?:preview|exp)(?:-\d{2}-\d{2})?$/, "");
    }
    return s;
  }
  function isSuitableForStockAnalysis(prov, id, meta = null) {
    const idLower = String(id || "").toLowerCase().trim();
    if (!idLower) return false;
    if (FLOATING_ALIAS_RE.test(idLower)) return false;
    if (NON_ANALYSIS_ID_RE.test(idLower)) return false;
    const displayLower = String(meta?.displayName || meta?.display_name || "").toLowerCase();
    const descLower = String(meta?.description || "").toLowerCase();
    if ((displayLower || descLower) && NON_ANALYSIS_META_RE.test(`${displayLower} ${descLower}`)) {
      return false;
    }
    const inLim = Number(meta?.inputTokenLimit) || 0;
    if (inLim > 0 && inLim < MIN_INPUT_TOKENS) return false;
    const outLim = Number(meta?.outputTokenLimit) || 0;
    if (outLim > 0 && outLim < MIN_OUTPUT_TOKENS) return false;
    if (prov === "gemini" && !idLower.includes("gemini")) {
      return false;
    }
    return true;
  }
  function filterByMainlineWithFallback(prov, list) {
    const suitable = (list || []).filter((item) => item && item.id && isSuitableForStockAnalysis(prov, item.id, item));
    if (!CLOUD_STRICT_PROVS.has(prov)) return suitable;
    const strict = suitable.filter((item) => matchesMainlineGrammar(prov, item.id));
    return strict.length > 0 ? strict : suitable;
  }
  function normalizeTimestampMs(raw) {
    if (raw === null || raw === void 0 || raw === "") return 0;
    if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
      return raw < 1e12 ? Math.round(raw * 1e3) : Math.round(raw);
    }
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return 0;
      if (/^\d{9,13}$/.test(trimmed)) {
        const n = Number(trimmed);
        return n < 1e12 ? n * 1e3 : n;
      }
      const parsed = Date.parse(trimmed);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    }
    return 0;
  }
  function isDeprecatedOrLegacyModel(id, meta = null) {
    if (meta && (meta.deprecated === true || meta.legacy === true || meta.retired === true)) {
      return true;
    }
    const s = String(id || "").toLowerCase();
    if (!s) return false;
    return DEPRECATED_RE.test(s);
  }
  function extractModelReleaseTimestamp(id, meta = null, now = /* @__PURE__ */ new Date()) {
    const refNow = now instanceof Date ? now : new Date(now || Date.now());
    if (meta && typeof meta === "object") {
      const apiCandidates = [
        meta.createdAtMs,
        meta.created,
        meta.created_at,
        meta.releasedAt,
        meta.release_date,
        meta.releaseDate,
        meta.modified_at
      ];
      for (const c of apiCandidates) {
        const ts = normalizeTimestampMs(c);
        if (ts > Date.UTC(2019, 0, 1)) {
          return { ts, source: "api" };
        }
      }
    }
    const s = String(id || "");
    const mYmdDash = s.match(/(?:^|[^0-9])(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/);
    if (mYmdDash) {
      return {
        ts: Date.UTC(Number(mYmdDash[1]), Number(mYmdDash[2]) - 1, Number(mYmdDash[3])),
        source: "id"
      };
    }
    const mYmd = s.match(/(?:^|[^0-9])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/);
    if (mYmd) {
      return {
        ts: Date.UTC(Number(mYmd[1]), Number(mYmd[2]) - 1, Number(mYmd[3])),
        source: "id"
      };
    }
    const mYm = s.match(/(?:^|[^0-9])(20\d{2})-(0[1-9]|1[0-2])(?:$|[^0-9])/);
    if (mYm) {
      return {
        ts: Date.UTC(Number(mYm[1]), Number(mYm[2]) - 1, 15),
        source: "id"
      };
    }
    const mYyMm = s.match(/(?:^|[-_])([2-9]\d)-(0[1-9]|1[0-2])(?:$|[-_])/);
    if (mYyMm) {
      const yy = Number(mYyMm[1]);
      const mm = Number(mYyMm[2]);
      if (yy >= 20 && yy <= 99) {
        return {
          ts: Date.UTC(2e3 + yy, mm - 1, 15),
          source: "id"
        };
      }
    }
    const mMmDd = s.match(/(?:preview|exp)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/i);
    if (mMmDd) {
      const refYear = refNow.getUTCFullYear();
      const mm = Number(mMmDd[1]);
      const dd = Number(mMmDd[2]);
      let ts = Date.UTC(refYear, mm - 1, dd);
      if (ts > refNow.getTime() + 30 * 864e5) {
        ts = Date.UTC(refYear - 1, mm - 1, dd);
      }
      return { ts, source: "id" };
    }
    return { ts: 0, source: "none" };
  }
  function extractModelFamilyKey(prov, id) {
    const s = String(id || "").toLowerCase().trim();
    if (!s) return "default";
    if (prov === "gemini") return "gemini";
    if (prov === "claude") return "claude";
    if (prov === "openai") {
      if (/^o\d/.test(s)) return "o-series";
      if (s.startsWith("gpt-") || s.startsWith("chatgpt-")) return "gpt";
      if (s.startsWith("deepseek-")) return "deepseek";
      const seg = s.split(/[-_:]/)[0];
      return seg || "openai";
    }
    if (prov === "ollama") {
      const base = s.split(":")[0] || s;
      return base.replace(/\d+(?:\.\d+)?$/, "").replace(/[-_]+$/, "") || base;
    }
    return s.split(/[-_:]/)[0] || "default";
  }
  function parseModelVersionScore(prov, id) {
    const s = String(id || "").toLowerCase();
    if (prov === "gemini") {
      const m = s.match(/gemini-(\d+)(?:\.(\d+))?/);
      if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) * 10 : 0);
      if (s.includes("gemini-exp")) return 240;
      if (s.includes("latest")) return 260;
      return 0;
    }
    if (prov === "claude") {
      const m1 = s.match(/claude-[a-z]+-(\d+)(?:[-.](\d+))?/);
      if (m1) return Number(m1[1]) * 100 + (m1[2] ? Number(m1[2]) * 10 : 0);
      const m2 = s.match(/claude-(\d+)(?:[-.](\d+))?-[a-z]+/);
      if (m2) return Number(m2[1]) * 100 + (m2[2] ? Number(m2[2]) * 10 : 0);
      const m3 = s.match(/claude-(\d+)(?:[-.](\d+))?/);
      if (m3) return Number(m3[1]) * 100 + (m3[2] ? Number(m3[2]) * 10 : 0);
      return 0;
    }
    if (prov === "openai") {
      const mGpt = s.match(/gpt-(\d+)(?:\.(\d+))?(o)?/);
      if (mGpt) {
        const maj = Number(mGpt[1]) * 100;
        const min = mGpt[2] ? Number(mGpt[2]) * 10 : 0;
        const isO = mGpt[3] ? 5 : 0;
        return maj + min + isO;
      }
      const mO = s.match(/^o(\d+)(?:\.(\d+))?/);
      if (mO) return 400 + Number(mO[1]) * 12 + (mO[2] ? Number(mO[2]) : 0);
      if (s.startsWith("chatgpt-4o")) return 406;
      const mAny = s.match(/(\d+)(?:\.(\d+))?/);
      if (mAny) return Number(mAny[1]) * 100 + (mAny[2] ? Number(mAny[2]) * 10 : 0);
      return 0;
    }
    if (prov === "ollama") {
      const base = s.split(":")[0] || s;
      const m = base.match(/(\d+)(?:\.(\d+))?/);
      if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) * 10 : 0);
      return 0;
    }
    const mGen = s.match(/(\d+)(?:\.(\d+))?/);
    return mGen ? Number(mGen[1]) * 100 + (mGen[2] ? Number(mGen[2]) * 10 : 0) : 0;
  }
  function parseModelTierRank(prov, id) {
    const s = String(id || "").toLowerCase();
    if (prov === "gemini") {
      if (s.includes("neon")) return 92;
      if (s.includes("carbon") || s.includes("ultra")) return 90;
      if (s.includes("pro")) return 85;
      if (s.includes("hydrogen") || s.includes("helium")) return 74;
      if (s.includes("flash-lite") || s.includes("lite")) return 55;
      if (s.includes("flash")) return 72;
      return 80;
    }
    if (prov === "claude") {
      if (s.includes("sonnet")) return 92;
      if (s.includes("opus")) return 88;
      if (s.includes("fable")) return 86;
      if (s.includes("haiku")) return 70;
      return 60;
    }
    if (prov === "openai") {
      if (s.includes("sol")) return 92;
      if (s.includes("astra") || s.includes("pro")) return 90;
      if (s.includes("terra")) return 82;
      if (s.includes("luna") || s.includes("nano")) return 58;
      if (s.includes("mini")) return 70;
      return 85;
    }
    return 60;
  }
  function isDatedSnapshotId(id) {
    return /(?:20\d{2}-?\d{2}-?\d{2}|-\d{3}$|-preview-|-exp-)/.test(String(id || ""));
  }
  function sortModelsNewestFirst(prov, entries, now = /* @__PURE__ */ new Date()) {
    return [...entries || []].sort((a, b) => {
      const itemA = typeof a === "string" ? { id: a } : a || {};
      const itemB = typeof b === "string" ? { id: b } : b || {};
      const idA = String(itemA.id || "");
      const idB = String(itemB.id || "");
      const vA = parseModelVersionScore(prov, idA);
      const vB = parseModelVersionScore(prov, idB);
      const dA = extractModelReleaseTimestamp(idA, itemA, now).ts;
      const dB = extractModelReleaseTimestamp(idB, itemB, now).ts;
      if (prov === "ollama") {
        if (dB !== dA) return dB - dA;
        if (vB !== vA) return vB - vA;
        return idA.localeCompare(idB);
      }
      if (prov === "openai") {
        if (vB !== vA) return vB - vA;
        if (dB !== dA) return dB - dA;
        const snapDiff2 = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
        if (snapDiff2 !== 0) return snapDiff2;
        const tDiff2 = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
        if (tDiff2 !== 0) return tDiff2;
        return idB.localeCompare(idA);
      }
      if (vB !== vA) return vB - vA;
      if (prov === "claude") {
        const snapDiff2 = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
        if (dB !== dA && Math.abs(dB - dA) > 864e5 * 14) return dB - dA;
        if (snapDiff2 !== 0) return snapDiff2;
        const tDiff2 = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
        if (tDiff2 !== 0) return tDiff2;
        if (dB !== dA) return dB - dA;
        return idB.localeCompare(idA);
      }
      const expA = /(?:preview|exp)/.test(idA.toLowerCase()) ? 1 : 0;
      const expB = /(?:preview|exp)/.test(idB.toLowerCase()) ? 1 : 0;
      if (expA !== expB) return expA - expB;
      const snapDiff = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
      if (snapDiff !== 0) return snapDiff;
      if (dB !== dA) return dB - dA;
      const tDiff = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
      if (tDiff !== 0) return tDiff;
      return idB.localeCompare(idA);
    });
  }
  function formatYearMonthTag(id, createdAtMs = 0, now = /* @__PURE__ */ new Date()) {
    const ms = extractModelReleaseTimestamp(id, { createdAtMs }, now).ts;
    if (!ms || ms < Date.UTC(2020, 0, 1)) return "";
    const d = new Date(ms);
    return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  function classifyModelCapability(prov, id, meta = null) {
    const s = `${String(id || "")} ${String(meta?.displayName || "")}`.trim().toLowerCase();
    const isLocal = prov === "ollama";
    const isFast = FAST_KW_RE.test(s) && !FORCE_DEEP_RE.test(s);
    const isDeep = !isFast && (DEEP_KW_RE.test(s) || FORCE_DEEP_RE.test(s));
    let capability = "均衡主力";
    let tone = "balanced";
    let desc = isLocal ? "資料完全不離開本機，適合隱私優先的日常看盤與問答。" : "速度與推論深度均衡，適合每日個股診斷與盤後整理。";
    if (isDeep) {
      capability = "深度思考";
      tone = "deep";
      desc = isLocal ? "本機強化推論模型，適合長篇情境與大盤邏輯推演。" : "適合長篇財報拆解、複雜大盤推演與多因子比對。";
    } else if (isFast) {
      capability = "高速省費";
      tone = "fast";
      desc = isLocal ? "低記憶體佔用、回應迅速，適合日常快速掃描。" : "回應快、額度寬鬆，適合日常看盤與高頻摘要。";
    }
    const extras = [];
    const inLim = Number(meta && meta.inputTokenLimit) || 0;
    if (inLim >= 1e6) extras.push(`${Math.round(inLim / 1e6)}M長文`);
    if (meta && meta.paramSize) extras.push(String(meta.paramSize));
    if (/(?:^|[-_])(preview|exp)(?:$|[-_])/i.test(String(id || ""))) extras.push("預覽版");
    return {
      capability,
      tone,
      desc: extras.length > 0 ? `${desc}（${extras.join("・")}）` : desc,
      extras
    };
  }
  function filterRecentModels(prov, entries, opts = {}) {
    const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
    const windowMonths = Number.isFinite(opts.windowMonths) && opts.windowMonths > 0 ? opts.windowMonths : 12;
    const keepGenerations = Number.isFinite(opts.keepGenerations) && opts.keepGenerations > 0 ? opts.keepGenerations : 2;
    const includeOlder = Boolean(opts.includeOlder);
    const metaMap = opts.metaMap && typeof opts.metaMap === "object" ? opts.metaMap : {};
    const cutoffDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - windowMonths);
    const cutoffMs = cutoffDate.getTime();
    const cutoffIso = cutoffDate.toISOString().slice(0, 10);
    const referenceDateIso = now.toISOString().slice(0, 10);
    const normalized = (entries || []).map((e) => {
      if (typeof e === "string") return { id: e, ...metaMap[e] || {} };
      if (!e || !e.id) return null;
      return { ...metaMap[e.id] || {}, ...e };
    }).filter((e) => e && e.id);
    const isCloudStrict = CLOUD_STRICT_PROVS.has(prov);
    const familyMajorsAll = /* @__PURE__ */ new Map();
    const familyMajorsUndated = /* @__PURE__ */ new Map();
    for (const item of normalized) {
      if (isDeprecatedOrLegacyModel(item.id, item)) continue;
      const rel = extractModelReleaseTimestamp(item.id, item, now);
      const fam = extractModelFamilyKey(prov, item.id);
      const v = parseModelVersionScore(prov, item.id);
      const major = v >= 100 ? Math.floor(v / 100) : 0;
      if (major > 0) {
        if (!familyMajorsAll.has(fam)) familyMajorsAll.set(fam, 0);
        if (major > familyMajorsAll.get(fam)) familyMajorsAll.set(fam, major);
        if (rel.ts === 0) {
          if (!familyMajorsUndated.has(fam)) familyMajorsUndated.set(fam, /* @__PURE__ */ new Set());
          familyMajorsUndated.get(fam).add(major);
        }
      }
    }
    const familyAllowedMajors = /* @__PURE__ */ new Map();
    for (const [fam, majorSet] of familyMajorsUndated.entries()) {
      const descMajors = Array.from(majorSet).sort((a, b) => b - a);
      familyAllowedMajors.set(fam, new Set(descMajors.slice(0, keepGenerations)));
    }
    const recentCandidates = [];
    const older = [];
    for (const item of normalized) {
      const rel = extractModelReleaseTimestamp(item.id, item, now);
      const fam = extractModelFamilyKey(prov, item.id);
      const vScore = parseModelVersionScore(prov, item.id);
      const major = vScore >= 100 ? Math.floor(vScore / 100) : 0;
      const maxFamilyMajor = familyMajorsAll.get(fam) || 0;
      const deprecated = isDeprecatedOrLegacyModel(item.id, item);
      let isRecent = true;
      let filterReason = "recent";
      if (deprecated) {
        isRecent = false;
        filterReason = "deprecated";
      } else if (rel.ts > 0) {
        if (rel.ts < cutoffMs) {
          isRecent = false;
          filterReason = "older_than_12m";
        } else if (isCloudStrict && maxFamilyMajor >= 3 && major > 0 && major < maxFamilyMajor - 1) {
          isRecent = false;
          filterReason = "older_generation";
        } else {
          isRecent = true;
          filterReason = rel.source === "api" ? "recent_api_date" : "recent_id_date";
        }
      } else {
        const allowedMajors = familyAllowedMajors.get(fam);
        if (isCloudStrict && maxFamilyMajor > 0 && vScore === 0) {
          isRecent = false;
          filterReason = "older_generation";
        } else if (major > 0 && allowedMajors && allowedMajors.size > 0 && !allowedMajors.has(major)) {
          isRecent = false;
          filterReason = "older_generation";
        } else {
          isRecent = true;
          filterReason = "latest_generation";
        }
      }
      const enriched = {
        ...item,
        createdAtMs: rel.ts,
        releaseSource: rel.source,
        familyKey: fam,
        versionScore: vScore,
        isRecent,
        isOlder: !isRecent,
        filterReason
      };
      if (isRecent) recentCandidates.push(enriched);
      else older.push(enriched);
    }
    const recent = [];
    const seenCanonical = /* @__PURE__ */ new Set();
    for (const item of recentCandidates) {
      const canonKey = extractCanonicalModelKey(prov, item.id);
      if (isCloudStrict && canonKey && seenCanonical.has(canonKey)) {
        older.push({
          ...item,
          isRecent: false,
          isOlder: true,
          filterReason: "duplicate_variant"
        });
        continue;
      }
      if (canonKey) seenCanonical.add(canonKey);
      recent.push(item);
    }
    const fallbackToAll = !includeOlder && recent.length === 0 && older.length > 0;
    const visible = includeOlder ? [...recent, ...older] : fallbackToAll ? [...older] : [...recent];
    return {
      visible,
      recent,
      older,
      fallbackToAll,
      totalCount: normalized.length,
      olderCount: older.length,
      cutoffIso,
      referenceDateIso
    };
  }
  function buildDynamicModelCatalog(prov, entries, opts = {}) {
    const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
    const metaMap = opts.metaMap && typeof opts.metaMap === "object" ? opts.metaMap : {};
    const advisorNote = opts.advisorNote && typeof opts.advisorNote === "object" ? opts.advisorNote : null;
    const dedupedRaw = [];
    const seen = /* @__PURE__ */ new Set();
    for (const raw of entries || []) {
      const obj = typeof raw === "string" ? { id: raw, ...metaMap[raw] || {} } : { ...metaMap[raw?.id] || {}, ...raw || {} };
      if (!obj.id || seen.has(obj.id)) continue;
      seen.add(obj.id);
      dedupedRaw.push(obj);
    }
    const deduped = filterByMainlineWithFallback(prov, dedupedRaw);
    const sorted = sortModelsNewestFirst(prov, deduped, now);
    const filtered = filterRecentModels(prov, sorted, { ...opts, now, metaMap: {} });
    const decorate = (item) => {
      const cls = classifyModelCapability(prov, item.id, item);
      const ymTag = formatYearMonthTag(item.id, item.createdAtMs, now);
      const noSamplingParams = prov === "claude" && parseModelVersionScore("claude", item.id) >= 470;
      return {
        id: item.id,
        displayName: item.displayName || "",
        inputTokenLimit: Number(item.inputTokenLimit) || 0,
        paramSize: item.paramSize || "",
        capability: cls.capability,
        capabilityTone: cls.tone,
        desc: cls.desc,
        extras: cls.extras,
        ymTag,
        isRecent: item.isRecent,
        isOlder: item.isOlder,
        filterReason: item.filterReason,
        createdAtMs: item.createdAtMs,
        releaseSource: item.releaseSource,
        familyKey: item.familyKey,
        versionScore: item.versionScore,
        noSamplingParams,
        statusTags: [],
        tags: [],
        isLatest: false
      };
    };
    const recentItems = filtered.recent.map(decorate);
    const olderItems = filtered.older.map(decorate);
    const recentDated = recentItems.filter((m) => m.createdAtMs > 0);
    const maxDateMs = recentDated.length ? Math.max(...recentDated.map((m) => m.createdAtMs)) : 0;
    const maxVersion = recentItems.length ? Math.max(...recentItems.map((m) => m.versionScore || 0)) : 0;
    for (const m of recentItems) {
      if (m.createdAtMs > 0 && maxDateMs > 0) {
        if (maxDateMs - m.createdAtMs <= 90 * 864e5) m.isLatest = true;
      } else if (maxVersion > 0 && m.versionScore === maxVersion) {
        m.isLatest = true;
      } else if (maxVersion === 0 && recentItems[0]?.id === m.id) {
        m.isLatest = true;
      }
    }
    const finalizeTags = (m) => {
      const statusTags = [];
      const tags = [];
      const advId = m.id;
      const advEntry = advisorNote && advisorNote.models && advisorNote.models[advId] ? advisorNote.models[advId] : null;
      const isPrimary = Boolean(advisorNote && advisorNote.primary === advId);
      const isDaily = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.daily === advId && !isPrimary);
      const isDeep = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.deep === advId);
      const isBudget = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.budget === advId);
      const isRecommended = isPrimary || isDaily || isDeep || isBudget;
      const isAvoid = Boolean(
        advisorNote && !isRecommended && Array.isArray(advisorNote.avoid) && advisorNote.avoid.includes(advId)
      );
      if (isPrimary) {
        statusTags.push("主力推薦");
        tags.push({ text: "⭐ 主力推薦", kind: "advisor-primary" });
      }
      if (isDaily) {
        statusTags.push("日常高CP");
        tags.push({ text: "⚡ 日常高CP", kind: "advisor-daily" });
      }
      if (isDeep) {
        statusTags.push("財報首選");
        tags.push({ text: "📘 財報首選", kind: "advisor-deep" });
      }
      if (isBudget) {
        statusTags.push("省錢首選");
        tags.push({ text: "💰 省錢首選", kind: "advisor-budget" });
      }
      if (isAvoid) {
        statusTags.push("建議避開");
        tags.push({ text: "⚠ 建議避開", kind: "advisor-avoid" });
      }
      if (m.isLatest) {
        statusTags.push("最新");
        tags.push({ text: "最新", kind: "latest" });
      }
      tags.push({ text: m.capability, kind: m.capabilityTone });
      if (m.isOlder) {
        tags.push({
          text: m.filterReason === "deprecated" ? "較舊／停用" : m.filterReason === "duplicate_variant" ? "快照／預覽" : m.filterReason === "older_generation" ? "較舊世代" : "超過 12 個月",
          kind: "older"
        });
      }
      m.statusTags = statusTags;
      m.tags = tags;
      m.advisorPrice = advEntry && advEntry.price ? String(advEntry.price).trim() : "";
      m.advisorAvoid = isAvoid;
      m.advisorRank = isPrimary ? 0 : isDaily ? 1 : isDeep ? 2 : isBudget ? 3 : isAvoid ? 8 : 5;
      if (advEntry && advEntry.note) {
        m.desc = String(advEntry.note).trim();
      }
      return m;
    };
    recentItems.forEach(finalizeTags);
    olderItems.forEach(finalizeTags);
    const visibleIds = new Set(filtered.visible.map((x) => x.id));
    const combined = [...recentItems, ...olderItems];
    const visible = combined.filter((m) => visibleIds.has(m.id));
    if (advisorNote) {
      visible.sort((a, b) => (a.advisorRank ?? 5) - (b.advisorRank ?? 5));
    }
    return {
      visible,
      recent: recentItems,
      older: olderItems,
      fallbackToAll: filtered.fallbackToAll,
      totalCount: filtered.totalCount,
      olderCount: filtered.olderCount,
      cutoffIso: filtered.cutoffIso,
      referenceDateIso: filtered.referenceDateIso
    };
  }
  async function fetchAvailableModels(prov, apiKey, endpoint) {
    const cleanKey = sanitizeApiKey(apiKey);
    let entries = [];
    if (prov === "gemini") {
      const resp = await globalThis.fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
        headers: { "x-goog-api-key": cleanKey }
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
      const mapped = (json.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => {
        const id = String(m.name || "").replace(/^models\//, "");
        const rel = extractModelReleaseTimestamp(id, m);
        return {
          id,
          createdAtMs: rel.ts,
          displayName: m.displayName || "",
          description: String(m.description || "").slice(0, 160),
          inputTokenLimit: Number(m.inputTokenLimit) || 0,
          outputTokenLimit: Number(m.outputTokenLimit) || 0
        };
      });
      entries = filterByMainlineWithFallback("gemini", mapped);
    } else if (prov === "claude") {
      const resp = await globalThis.fetch("https://api.anthropic.com/v1/models?limit=100", {
        headers: {
          "x-api-key": cleanKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true"
        }
      });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
      const mapped = (json.data || []).filter((m) => m && m.id).map((m) => ({
        id: m.id,
        createdAtMs: extractModelReleaseTimestamp(m.id, m).ts,
        displayName: m.display_name || ""
      }));
      entries = filterByMainlineWithFallback("claude", mapped);
    } else if (prov === "ollama") {
      const baseUrl = (endpoint || "http://localhost:11434/v1/chat/completions").replace(/\/v1\/.*$/, "").replace(/\/+$/, "");
      const resp = await globalThis.fetch(`${baseUrl}/api/tags`);
      const json = await resp.json();
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const mapped = (json.models || []).filter((m) => m && m.name).map((m) => ({
        id: m.name,
        createdAtMs: extractModelReleaseTimestamp(m.name, m).ts,
        paramSize: m.details && m.details.parameter_size || ""
      }));
      entries = filterByMainlineWithFallback("ollama", mapped);
    } else {
      const baseUrl = (endpoint || "https://api.openai.com/v1/chat/completions").replace(/\/chat\/completions.*$/, "").replace(/\/+$/, "");
      const resp = await globalThis.fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${cleanKey}` } });
      const json = await resp.json();
      if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
      const mapped = (json.data || []).filter((m) => m && m.id).map((m) => ({
        id: m.id,
        createdAtMs: extractModelReleaseTimestamp(m.id, m).ts
      }));
      entries = filterByMainlineWithFallback("openai", mapped);
    }
    const sorted = sortModelsNewestFirst(prov, entries);
    const seen = /* @__PURE__ */ new Set();
    const modelIds = [];
    const metaMap = {};
    for (const item of sorted) {
      if (!item.id || seen.has(item.id)) continue;
      seen.add(item.id);
      modelIds.push(item.id);
      metaMap[item.id] = {
        createdAtMs: item.createdAtMs || 0,
        displayName: item.displayName || "",
        description: item.description || "",
        inputTokenLimit: item.inputTokenLimit || 0,
        outputTokenLimit: item.outputTokenLimit || 0,
        paramSize: item.paramSize || ""
      };
    }
    if (modelIds.length === 0) throw new Error("未取得任何可用模型");
    const cfg = getEffectiveConfig();
    cfg.cachedModels = cfg.cachedModels || {};
    cfg.cachedModels[prov] = modelIds;
    cfg.cachedModelMeta = cfg.cachedModelMeta || {};
    cfg.cachedModelMeta[prov] = metaMap;
    saveConfig(cfg);
    return modelIds;
  }

  // src/indicators/horizons.js
  var HORIZON_TIMEFRAMES = Object.freeze({
    tech: {
      short: "1~4週",
      medium: "1~3個月",
      long: "6~12個月+"
    },
    outlook: {
      short: "1~3個月",
      medium: "2~4季",
      long: "1~3年+"
    },
    market: {
      short: "1~4週",
      medium: "1~3個月",
      long: "6~12個月+"
    }
  });

  // src/ai/prompts.js
  var MODEL_ADVISOR_WEB_META = Object.freeze({
    gemini: {
      providerLabel: "Google Gemini",
      webLabel: "Gemini 網頁版",
      url: "https://gemini.google.com/app",
      btnText: "🔵 開啟 Gemini 網頁版 ↗",
      btnCls: "bg-violet-600 hover:bg-violet-500 text-white"
    },
    openai: {
      providerLabel: "OpenAI",
      webLabel: "ChatGPT 網頁版",
      url: "https://chatgpt.com/",
      btnText: "🟢 開啟 ChatGPT 網頁版 ↗",
      btnCls: "bg-emerald-600 hover:bg-emerald-500 text-white"
    },
    claude: {
      providerLabel: "Anthropic Claude",
      webLabel: "Claude 網頁版",
      url: "https://claude.ai/new",
      btnText: "🟠 開啟 Claude 網頁版 ↗",
      btnCls: "bg-amber-600 hover:bg-amber-500 text-white"
    }
  });
  function buildModelAdvisorPrompt(provider, visibleModels, opts = {}) {
    const meta = MODEL_ADVISOR_WEB_META[provider];
    if (!meta) return "";
    const list = Array.isArray(visibleModels) ? visibleModels.filter((m) => m && typeof m.id === "string" && m.id.trim()) : [];
    if (list.length === 0) return "";
    const scopeLabel = opts.includeOlder ? "已勾選顯示含較舊與快照版本" : "系統篩選近 12 個月主流版本";
    const modelLines = list.map((m, idx) => {
      const extras = [];
      if (m.ymTag) extras.push(String(m.ymTag).trim());
      if (m.capability) extras.push(String(m.capability).trim());
      const tokenLimit = Number(m.inputTokenLimit) || 0;
      if (tokenLimit > 0) extras.push(`input上限約 ${Math.round(tokenLimit / 1e3).toLocaleString("en-US")}K tokens`);
      if (m.paramSize) extras.push(String(m.paramSize).trim());
      const suffix = extras.length > 0 ? `（${extras.join("｜")}）` : "";
      return `${idx + 1}. \`${m.id.trim()}\`${suffix}`;
    });
    return [
      `我正在使用AI分析股市工具，目前選擇的 API 供應商是 **${meta.providerLabel}**。`,
      `以下是我帳號實際回傳、目前畫面顯示的可選模型清單（範圍：${scopeLabel}，共 ${list.length} 個）：`,
      "",
      ...modelLines,
      "",
      "【我的 4 大使用情境】",
      "1. 台股技術面分析（需穩定輸出嚴格結構化 JSON、進出場價位與停損紀律）",
      "2. 財報與法說會 PDF 精讀（長文理解、表格數據萃取、繁體中文品質）",
      "3. 基本面展望與投資研究筆記（產業邏輯與風險整理）",
      "4. 大盤盤勢判讀與即時新聞／連網搜尋整合",
      "",
      "【嚴格回答限制】",
      "- **只能從上方清單內的模型 ID 中挑選**，禁止推薦清單外的型號或帳號尚未開通的版本。",
      "- 請優先連網查詢最新官方 API 定價（USD／百萬 input & output tokens）與免費層額度限制；若查無精確報價請明講「待確認官方價目表」。",
      "- 請用精簡的繁體中文直接給出結論，依以下 4 段輸出：",
      "  1. 清單模型精簡比較表（欄位：模型 ID／定位／官方價格參考／速度／長文 PDF 表現）",
      "  2. 三個情境首選：日常高 CP 值主力、財報/PDF 深度精讀、最省錢／免費額度優先",
      "  3. 應避開的快照版、預覽版或性價比偏低的舊世代（若清單內有）",
      "  4. 一句話總結：如果我只想固定選一個日常主力模型，你推薦哪一個？",
      "  5. 最後請附上一小段 ```json ... ``` 程式碼區塊（供工作台自動更新本機模型卡片的推薦標籤、價格與說明），所有模型 ID 須與上方清單完全一致：",
      "```json",
      "{",
      '  "primary": "最推薦的單一日常主力模型 ID",',
      '  "picks": { "daily": "日常高CP值主力 ID", "deep": "財報PDF精讀首選 ID", "budget": "最省錢首選 ID" },',
      '  "avoid": ["不優先或建議避開的模型 ID"],',
      '  "models": {',
      '    "模型ID": { "price": "$2/$10", "note": "30字內精簡定位與取捨說明" }',
      "  }",
      "}",
      "```"
    ].join("\n");
  }

  // src/ai/parser.js
  function sanitizeExternalReplyText(rawText) {
    return String(rawText ?? "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").replace(/[\uFEFF\u200B-\u200D]/g, "").replace(/\uE000[^\uE001]*\uE001/g, "").replace(/[\uE000-\uF8FF]/g, "").replace(/\u00A0/g, " ").replace(/\n{4,}/g, "\n\n").trim();
  }
  function repairLenientJsonString(raw) {
    const src = String(raw || "");
    let out = "";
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
        if (ch === "\\") {
          out += ch;
          escaped = true;
          continue;
        }
        if (ch === '"') {
          out += ch;
          inString = false;
          continue;
        }
        if (ch === "\n") {
          out += "\\n";
          continue;
        }
        if (ch === "\r") {
          out += "\\r";
          continue;
        }
        if (ch === "	") {
          out += "\\t";
          continue;
        }
        out += ch;
        continue;
      }
      if (ch === "/" && next === "/") {
        i += 2;
        while (i < src.length && src[i] !== "\n") i++;
        out += "\n";
        continue;
      }
      if (ch === "/" && next === "*") {
        i += 2;
        while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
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
    let repaired = out;
    for (let pass = 0; pass < 3; pass++) {
      repaired = repaired.replace(/([:\[,]\s*-?\d{1,3}),(\d{3})(?=[,}\]\s]|$)/g, "$1$2");
    }
    repaired = repaired.replace(/,\s*([}\]])/g, "$1");
    return repaired;
  }
  function tryCloseTruncatedJson(raw) {
    let s = repairLenientJsonString(raw).trim();
    if (!s.startsWith("{")) {
      const startIdx = s.indexOf("{");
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
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === "{") {
        stack.push("}");
      } else if (ch === "[") {
        stack.push("]");
      } else if (ch === "}" || ch === "]") {
        if (stack.length > 0 && stack[stack.length - 1] === ch) {
          stack.pop();
        }
      }
    }
    if (inString) s += '"';
    const attemptClose = (base, closers2) => {
      const trimmed = base.replace(/,\s*$/, "").replace(/:\s*$/, ": null");
      try {
        const parsed2 = JSON.parse(trimmed + closers2);
        if (parsed2 && typeof parsed2 === "object") return parsed2;
      } catch (_) {
      }
      return null;
    };
    const closers = stack.reverse().join("");
    let parsed = attemptClose(s, closers);
    if (parsed) return parsed;
    const lastComma = s.lastIndexOf(",");
    if (lastComma > 0) {
      const cut = s.slice(0, lastComma);
      const reStack = [];
      let str = false;
      let esc = false;
      for (let i = 0; i < cut.length; i++) {
        const ch = cut[i];
        if (str) {
          if (esc) esc = false;
          else if (ch === "\\") esc = true;
          else if (ch === '"') str = false;
          continue;
        }
        if (ch === '"') str = true;
        else if (ch === "{") reStack.push("}");
        else if (ch === "[") reStack.push("]");
        else if (ch === "}" || ch === "]") {
          if (reStack.length > 0 && reStack[reStack.length - 1] === ch) reStack.pop();
        }
      }
      parsed = attemptClose(cut, reStack.reverse().join(""));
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
        else if (ch === "\\") escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        if (depth > 0) inString = true;
        continue;
      }
      if (ch === "{") {
        if (depth === 0) start = i;
        depth++;
      } else if (ch === "}" && depth > 0) {
        depth--;
        if (depth === 0 && start !== -1) {
          candidates.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
    return candidates;
  }
  function tryParseLenientJson(raw) {
    const s = sanitizeExternalReplyText(raw);
    if (!s) return null;
    try {
      return JSON.parse(s);
    } catch (_) {
    }
    const repaired = repairLenientJsonString(s);
    try {
      return JSON.parse(repaired);
    } catch (_) {
    }
    if (/[“”]/.test(s)) {
      const quoteFixed = repairLenientJsonString(s.replace(/[“”]/g, '"'));
      try {
        return JSON.parse(quoteFixed);
      } catch (_) {
      }
    }
    return null;
  }
  function extractJsonObject(rawText) {
    const cleaned = sanitizeExternalReplyText(rawText);
    const candidates = [];
    const fencedBlocks = [];
    const fenceRe = /```(?:json)?\s*([\s\S]*?)```/gi;
    let m;
    while ((m = fenceRe.exec(cleaned)) !== null) {
      if (m[1]) fencedBlocks.push(m[1].trim());
    }
    const openFenceMatch = cleaned.match(/```(?:json)?\s*(\{[\s\S]*)$/i);
    if (openFenceMatch && openFenceMatch[1]) {
      fencedBlocks.push(openFenceMatch[1].trim());
    }
    for (let i = fencedBlocks.length - 1; i >= 0; i--) {
      candidates.push(fencedBlocks[i]);
    }
    const balanced = extractBalancedJsonCandidates(cleaned);
    for (let i = balanced.length - 1; i >= 0; i--) {
      candidates.push(balanced[i]);
    }
    candidates.push(cleaned);
    for (const c of candidates) {
      const parsed = tryParseLenientJson(c);
      if (parsed && typeof parsed === "object") return parsed;
      const cs = c.indexOf("{");
      const ce = c.lastIndexOf("}");
      if (cs !== -1 && ce > cs) {
        const sub = tryParseLenientJson(c.slice(cs, ce + 1));
        if (sub && typeof sub === "object") return sub;
      }
    }
    for (let i = fencedBlocks.length - 1; i >= 0; i--) {
      const closed = tryCloseTruncatedJson(fencedBlocks[i]);
      if (closed && typeof closed === "object") return closed;
    }
    throw new Error("AI 回傳非合法 JSON 格式，請重新執行");
  }
  var WEB_SOURCE_META = Object.freeze({
    gemini_web: { provider: "gemini_web", label: "Gemini 網頁版" },
    chatgpt_web: { provider: "chatgpt_web", label: "ChatGPT 網頁版" },
    claude_web: { provider: "claude_web", label: "Claude 網頁版" }
  });
  function escapeRegExp(str) {
    return String(str || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function clipAdvisorText(str, maxLen = 72) {
    const s = String(str || "").replace(/[`*_]+/g, "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    return s.length > maxLen ? `${s.slice(0, maxLen - 1).trim()}…` : s;
  }
  function extractAdvisorPriceToken(text) {
    const s = String(text || "").replace(/\s*[／/]\s*/g, "/");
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
      return "免費";
    }
    return "";
  }
  function isAdvisorIdBoundary(ch) {
    return !ch || !/[A-Za-z0-9._:-]/.test(ch);
  }
  function parseModelAdvisorReply(rawText, allowedModelIds = []) {
    const cleaned = sanitizeExternalReplyText(rawText);
    if (!cleaned) {
      throw new Error("請先貼上網頁 AI 的回覆內容");
    }
    const allowedByLower = /* @__PURE__ */ new Map();
    for (const rawId of allowedModelIds || []) {
      const exact = String(rawId || "").trim();
      if (!exact) continue;
      const key = exact.toLowerCase();
      if (!allowedByLower.has(key)) allowedByLower.set(key, exact);
    }
    if (allowedByLower.size === 0) {
      throw new Error("目前沒有可比對的可用模型清單，請先載入模型");
    }
    const sortedIds = Array.from(allowedByLower.values()).sort((a, b) => b.length - a.length);
    const sortedPatterns = sortedIds.map((id) => ({ id, re: new RegExp(escapeRegExp(id), "gi") }));
    const resolveAllowedId = (val) => {
      const key = String(val || "").trim().replace(/^[`"'「『【(\[]+|[`"'」』】)\],.;:，。；：]+$/g, "").trim().toLowerCase();
      return allowedByLower.get(key) || "";
    };
    const findIdsInText = (text) => {
      const src = String(text || "");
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
      const seen = /* @__PURE__ */ new Set();
      for (const h of hits) {
        if (!seen.has(h.id)) {
          seen.add(h.id);
          out.push(h.id);
        }
      }
      return out;
    };
    const buildNormalizedResult = (rawPrimary, rawPicks, rawAvoid, rawModels, source) => {
      const picks2 = {};
      for (const role of ["daily", "deep", "budget"]) {
        const id = resolveAllowedId(rawPicks && rawPicks[role]);
        if (id) picks2[role] = id;
      }
      let primary2 = resolveAllowedId(rawPrimary);
      if (!primary2 && picks2.daily) primary2 = picks2.daily;
      const chosenSet = new Set([primary2, picks2.daily, picks2.deep, picks2.budget].filter(Boolean));
      const avoid = [];
      const avoidSeen = /* @__PURE__ */ new Set();
      for (const a of Array.isArray(rawAvoid) ? rawAvoid : []) {
        const id = resolveAllowedId(a);
        if (id && !chosenSet.has(id) && !avoidSeen.has(id)) {
          avoidSeen.add(id);
          avoid.push(id);
        }
      }
      const models2 = {};
      if (rawModels && typeof rawModels === "object") {
        for (const [k, v] of Object.entries(rawModels)) {
          const id = resolveAllowedId(k);
          if (!id || !v || typeof v !== "object") continue;
          const price = clipAdvisorText(v.price || "", 24);
          const note = clipAdvisorText(v.note || "", 72);
          if (price || note) {
            models2[id] = { price, note };
          }
        }
      }
      const hitCount = (primary2 ? 1 : 0) + Object.keys(picks2).length + avoid.length + Object.keys(models2).length;
      if (hitCount === 0) return null;
      return {
        primary: primary2,
        picks: picks2,
        avoid,
        models: models2,
        source,
        updatedAt: (/* @__PURE__ */ new Date()).toISOString()
      };
    };
    let parsedJson = null;
    try {
      parsedJson = extractJsonObject(cleaned);
    } catch (_) {
    }
    if (parsedJson && typeof parsedJson === "object" && ("primary" in parsedJson || "picks" in parsedJson || "avoid" in parsedJson || "models" in parsedJson)) {
      const jsonRes = buildNormalizedResult(
        parsedJson.primary,
        parsedJson.picks,
        parsedJson.avoid,
        parsedJson.models,
        "json"
      );
      if (jsonRes) return jsonRes;
    }
    let section = "comparison";
    let primary = "";
    const picks = {};
    const avoidSet = /* @__PURE__ */ new Set();
    const models = {};
    let pendingPickRole = "";
    const lines = cleaned.split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      const isPipeRow = line.includes("|") && /^\|?.+\|.+\|?$/.test(line);
      const isTabRow = !isPipeRow && line.includes("	");
      const isBulletLine = /^[-*•・]\s*/.test(line);
      const isHeadingCandidate = !isPipeRow && !isTabRow && !isBulletLine && (line.startsWith("#") || /^(?:\d+[\.\、\)]\s*|\*\*\d+[\.\、\)]\s*)/.test(line) || line.length <= 36);
      if (isHeadingCandidate) {
        if (/(?:一句話總結|總結推薦|只固定選一個|固定選一個)/.test(line)) {
          section = "summary";
          pendingPickRole = "";
          const ids = findIdsInText(line);
          if (ids.length > 0 && !primary) primary = ids[0];
          continue;
        }
        if (/(?:應避開|不優先|建議避開|避開的模型|避開的項目)/.test(line)) {
          section = "avoid";
          pendingPickRole = "";
          continue;
        }
        if (/(?:情境首選|三個情境|推薦配置|實際配置)/.test(line)) {
          section = "picks";
          pendingPickRole = "";
          continue;
        }
        if (/(?:比較表|模型列表|精簡比較)/.test(line)) {
          section = "comparison";
          pendingPickRole = "";
          continue;
        }
      }
      if (isPipeRow || isTabRow) {
        const cells = (isPipeRow ? line.replace(/^\|/, "").replace(/\|$/, "").split("|") : line.split("	")).map(
          (c) => c.trim()
        );
        if (cells.length >= 2 && cells.every((c) => /^[:\-\s]+$/.test(c))) continue;
        const firstId = resolveAllowedId(cells[0]);
        if (firstId) {
          if (section === "avoid") {
            avoidSet.add(firstId);
            const reason = clipAdvisorText(cells.slice(1).filter((c) => !/^(?:不優先|避開|僅簡單任務)$/.test(c)).join("；"), 68);
            if (reason && !models[firstId]?.note) {
              models[firstId] = { price: models[firstId]?.price || "", note: reason };
            }
          } else {
            let price = "";
            const noteParts = [];
            for (const cell of cells.slice(1)) {
              const cleanCell = cell.replace(/[`*]+/g, "").trim();
              if (!cleanCell) continue;
              if (!price && /(\$|免費)/.test(cleanCell)) {
                const p = extractAdvisorPriceToken(cleanCell);
                if (p) {
                  price = p;
                  const leftover = cleanCell.replace(/\(?\s*(?:待確認|標準|短上下文|已成為標準價)?[^)]*\)?/, "").trim();
                  if (!/^\$?\s*\d+(?:\.\d+)?\s*[／/]\s*\$?\s*\d+(?:\.\d+)?/.test(cleanCell) && leftover && !/^(?:\$|免費)/.test(leftover)) {
                    noteParts.push(leftover);
                  }
                  continue;
                }
              }
              if (/^待確認/.test(cleanCell)) continue;
              noteParts.push(cleanCell);
            }
            const existing = models[firstId] || { price: "", note: "" };
            models[firstId] = {
              price: existing.price || price,
              note: existing.note || clipAdvisorText(noteParts.join("｜"), 68)
            };
          }
          continue;
        }
      }
      let matchedRole = "";
      if (/(?:日常高\s*CP|日常主力|第一推薦|技術面\s*JSON\s*與\s*盤勢)/.test(line)) matchedRole = "daily";
      else if (/(?:財報.*PDF|PDF.*精讀|深度研究首選|深度財報)/.test(line)) matchedRole = "deep";
      else if (/(?:最省錢|免費額度優先|最低成本|省錢首選)/.test(line)) matchedRole = "budget";
      if (matchedRole) {
        const ids = findIdsInText(line);
        if (ids.length > 0 && !picks[matchedRole]) {
          picks[matchedRole] = ids[0];
          pendingPickRole = "";
        } else if (!picks[matchedRole]) {
          pendingPickRole = matchedRole;
        }
        continue;
      }
      if (pendingPickRole && !picks[pendingPickRole]) {
        const ids = findIdsInText(line);
        if (ids.length > 0) {
          picks[pendingPickRole] = ids[0];
          pendingPickRole = "";
          continue;
        }
      }
      if (section === "summary" && !primary) {
        const ids = findIdsInText(line);
        if (ids.length > 0) {
          primary = ids[0];
          continue;
        }
      }
      if (section === "avoid" && /^[-*•・]/.test(line)) {
        const colonIdx = line.search(/[：:]/);
        const subjectPart = colonIdx !== -1 ? line.slice(0, colonIdx) : line;
        const subjectIds = findIdsInText(subjectPart);
        if (subjectIds.length > 0) {
          for (const sid of subjectIds) {
            avoidSet.add(sid);
            if (colonIdx !== -1) {
              const reason = clipAdvisorText(line.slice(colonIdx + 1), 68);
              if (reason && !models[sid]?.note) {
                models[sid] = { price: models[sid]?.price || "", note: reason };
              }
            }
          }
        }
      }
    }
    const fallbackRes = buildNormalizedResult(primary, picks, Array.from(avoidSet), models, "fallback");
    if (!fallbackRes) {
      throw new Error("未能從回覆中辨識出目前清單內的模型建議，請確認貼入完整的網頁 AI 回覆（含比較表或末尾 JSON 區塊）。");
    }
    return fallbackRes;
  }

  // src/shared/key_settings_modal.js
  function providerLabel(p) {
    return AI_PROVIDER_LABELS[p] || String(p || "").toUpperCase();
  }
  var TAG_CLASS_MAP = {
    latest: "model-tag-latest",
    deep: "model-tag-deep",
    balanced: "model-tag-balanced",
    fast: "model-tag-fast",
    older: "model-tag-older",
    "advisor-primary": "model-tag-advisor-primary",
    "advisor-daily": "model-tag-advisor-daily",
    "advisor-deep": "model-tag-advisor-deep",
    "advisor-budget": "model-tag-advisor-budget",
    "advisor-avoid": "model-tag-advisor-avoid"
  };
  var AFFECTED_FEATURES_TEXT = "個股技術面 AI 決策、財報 AI 解析、基本面展望 AI、大盤 AI 綜合判讀";
  function safeToast(customToast, msg, type = "info") {
    if (typeof customToast === "function") {
      customToast(msg, type);
      return;
    }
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
  function isDemoModeActive() {
    const demo = globalThis.TWStockDemo;
    return Boolean(demo && typeof demo.isActive === "function" && demo.isActive());
  }
  function buildKeyConfigModalHtml() {
    return `
    <div id="keyConfigModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs">
      <div class="w-full max-w-2xl rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden text-xs dock-settings-dialog">
        <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h3 class="text-base font-bold">金鑰與 AI 設定</h3>
            <p class="text-[11px] text-slate-400 mt-0.5">免 Key 可用本機診斷／免費網頁 AI 對話 · 金鑰僅加密存於本機金庫</p>
          </div>
          <button id="btnCloseKeyModal" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700">✕</button>
        </div>
        <form id="formKeyConfig" autocomplete="off" class="p-5 space-y-3 max-h-[82vh] overflow-y-auto">
          <div id="cfgDemoKeyLockBanner" class="hidden rounded-xl border border-amber-500/50 bg-amber-500/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-200">
            <strong>🔒 線上示範模式已停用金鑰與 Token 輸入</strong><br />
            為避免誤貼個人真實 API Key 或 FinMind Token，本示範站不接受輸入金鑰，亦不會連線外部 AI 或行情主機。下載離線正式版即可於本機加密金庫安全綁定。
          </div>

          <div id="cfgQuotaTipBanner" class="quota-tip-banner">
            <strong>額度說明：</strong>本系統不設本機硬上限，由各供應商主機自行回報配額狀態；建議於官方後台自行設定月費上限。
          </div>

          <div id="cfgSavedKeysOverview" class="rounded-xl border border-slate-800 bg-slate-900/60 p-3 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <span class="font-semibold text-slate-200">已設定金鑰清單（遮罩僅露末 4 碼）</span>
              <span class="text-[11px] text-emerald-400">🔒 不寫入專案設定檔</span>
            </div>
            <div id="cfgKeysStatusList" class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]"></div>
          </div>

          <div>
            <label class="block text-slate-400 mb-1">1. 供應商</label>
            <select id="cfgProvider" class="w-full rounded-lg px-3 py-2 bg-slate-900 border border-slate-700">
              <option value="gemini">Google Gemini（支援 PDF・連網搜尋）</option>
              <option value="claude">Anthropic Claude（付費・財報精讀）</option>
              <option value="openai">OpenAI</option>
              <option value="ollama">本機 Ollama（免費離線）</option>
            </select>
          </div>

          <div class="space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="block text-slate-400">2. 模型（自動篩選近 12 個月）</label>
              <div class="flex flex-wrap items-center gap-2.5">
                <span id="cfgModelLoadStatus" class="text-[11px] text-slate-400"></span>
                <button id="btnRefreshModels" type="button" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 transition">🔄 重新載入</button>
                <button id="btnOpenModelAdvisor" type="button" class="model-advisor-btn px-2 py-0.5 rounded bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/40 text-[11px] text-sky-300 font-semibold transition">🤔 幫選模型</button>
                <label class="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input id="cfgShowOlderModels" type="checkbox" class="rounded text-sky-500" />
                  <span id="cfgShowOlderModelsLabel">顯示較舊與快照</span>
                </label>
              </div>
            </div>
            <select id="cfgModelSelect" class="w-full rounded-lg px-3 py-2 bg-slate-900 border border-slate-700 font-mono"></select>
            <input id="cfgModelCustom" type="text" placeholder="輸入自訂模型 ID" class="hidden w-full rounded-lg px-3 py-2 bg-slate-900 border border-sky-500/50 font-mono" />
            <div id="cfgModelFilterNote" class="hidden text-[11px] text-amber-300"></div>
            <div id="cfgAdvisorAppliedBar" class="hidden flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] text-sky-200">
              <span id="cfgAdvisorAppliedText"></span>
              <button id="btnClearModelAdvisorNote" type="button" class="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] text-slate-200 transition">清除建議</button>
            </div>
            <div id="cfgModelCardsGrid" class="model-cards-grid"></div>
          </div>

          <div id="cfgApiKeyWrap">
            <div class="flex items-center justify-between gap-2 mb-1">
              <label id="cfgApiKeyLabel" class="block text-slate-400">3. API Key</label>
              <div class="flex items-center gap-1.5">
                <button id="btnTestCloudKey" type="button" class="px-2.5 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-sky-300 font-semibold transition whitespace-nowrap">🔌 測試連線</button>
                <button id="btnRemoveCurrentKey" type="button" class="hidden px-2.5 py-0.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-[11px] text-rose-300 font-semibold transition whitespace-nowrap">刪除此金鑰</button>
                <a id="btnApplyAiKey" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener noreferrer"
                  class="hidden text-[11px] px-2.5 py-0.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold shadow-sm transition whitespace-nowrap">
                  申請 API KEY
                </a>
              </div>
            </div>
            <input id="cfgApiKey" type="password" autocomplete="new-password" spellcheck="false" autocapitalize="off" data-lpignore="true" data-1p-ignore="true" placeholder="貼上 API Key..." class="w-full rounded-lg px-3 py-2 bg-slate-900 border border-slate-700 font-mono" />
            <div id="cfgKeyMismatchBanner" class="hidden mt-1.5 rounded-lg border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-amber-200">
              <span id="cfgKeyMismatchText"></span>
              <button id="btnSwitchDetectedProvider" type="button" class="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold whitespace-nowrap transition"></button>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2 mt-1">
              <span id="cfgCloudTestStatus" class="text-[11px] text-slate-400"></span>
              <span id="cfgKeyLastVerified" class="text-[11px] text-slate-400"></span>
            </div>
          </div>

          <label id="cfgGeminiSearchWrap" class="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 cursor-pointer">
            <span class="flex items-center gap-2 text-slate-200">
              <input id="cfgGeminiSearchGrounding" type="checkbox" class="rounded text-sky-500" />
              <span>🌐 啟用 Google 連網搜尋</span>
            </span>
            <span class="text-[11px] text-amber-300 whitespace-nowrap">建議搭配付費金鑰</span>
          </label>

          <div id="cfgClaudeGuide" class="hidden rounded-lg border border-sky-500/35 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
            ⚡ 瀏覽器直連 · 支援 PDF（22 MB）與財報追問快取（純付費制，需先於 Console 儲值）
          </div>

          <div id="cfgOllamaGuide" class="hidden rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2 text-[11px]">
            <div class="font-semibold text-amber-300">⚠️ 需先安裝 Ollama 並放行 CORS（否則 Failed to fetch）</div>
            <pre id="cfgOllamaCmdText" class="rounded-lg bg-slate-950/90 border border-slate-800 p-2 font-mono text-[10px] text-slate-200 overflow-x-auto select-all">winget install Ollama.Ollama
setx OLLAMA_ORIGINS "*"
ollama pull qwen2.5:7b</pre>
            <div class="flex flex-wrap items-center gap-2">
              <button id="btnCopyOllamaCmd" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">📋 複製指令</button>
              <button id="btnTestOllama" type="button" class="px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold">🔌 測試連線</button>
              <span id="cfgOllamaTestStatus" class="text-[11px] text-slate-300"></span>
            </div>
          </div>

          <details class="rounded-xl border border-slate-800 bg-slate-900/60">
            <summary class="px-3 py-2 cursor-pointer select-none text-slate-300 font-semibold flex items-center justify-between">
              <span>進階設定（FinMind Token · 隱私模式）</span>
              <span class="text-[11px] text-slate-500">選填 ▾</span>
            </summary>
            <div class="px-3 pb-3 pt-2 space-y-2.5 border-t border-slate-800">
              <div>
                <div class="flex items-center justify-between gap-2 mb-1">
                  <label class="block text-slate-400">FinMind Token（提高行情額度）</label>
                  <a id="btnApplyFinmindToken" href="https://finmindtrade.com/analysis/#/account/register" target="_blank" rel="noopener noreferrer"
                    class="hidden text-[11px] px-2.5 py-0.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 text-emerald-300 border border-emerald-500/40 font-semibold transition whitespace-nowrap">
                    申請 Token
                  </a>
                </div>
                <input id="cfgFinmindToken" type="password" autocomplete="new-password" spellcheck="false" autocapitalize="off" data-lpignore="true" data-1p-ignore="true" placeholder="選填，未填使用免費公開額度" class="w-full rounded-lg px-3 py-2 bg-slate-900 border border-slate-700 font-mono" />
              </div>
              <label class="flex items-center gap-2 cursor-pointer text-[11px] text-slate-300">
                <input id="cfgSessionOnlyKeys" type="checkbox" class="rounded text-sky-500" />
                <span>🕵️ 金鑰僅存本次記憶體（關閉分頁即清除）</span>
              </label>
            </div>
          </details>

          <div id="cfgKeyConfirmBox" class="hidden rounded-xl border border-rose-500/50 bg-rose-500/10 p-3 space-y-2 text-[11px]">
            <div id="cfgKeyConfirmTitle" class="font-bold text-rose-300">確認變更金鑰</div>
            <div id="cfgKeyConfirmDesc" class="text-slate-200"></div>
            <div class="flex justify-end gap-2">
              <button id="btnCancelKeyConfirm" type="button" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200">取消</button>
              <button id="btnProceedKeyConfirm" type="button" class="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold">確認執行</button>
            </div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
            <div class="flex items-center gap-2">
              <button id="btnClearAllKeys" type="button" class="px-2.5 py-1.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 text-rose-300 border border-rose-700/60">🗑 清除全部金鑰</button>
              <span id="cfgSourceInfo" class="text-[11px] text-slate-400">金鑰狀態：--</span>
            </div>
            <div class="flex gap-2">
              <button id="btnCancelKeyModal" type="button" class="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700">取消</button>
              <button type="submit" class="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold">儲存</button>
            </div>
          </div>
        </form>
      </div>
    </div>
  `;
  }
  function buildModelAdvisorModalHtml() {
    return `
    <div id="modelAdvisorModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="w-full max-w-2xl rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden text-xs flex flex-col max-h-[90vh]">
        <div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h3 id="modelAdvisorModalTitle" class="text-base font-bold text-slate-100">🤔 不知道怎麼選模型？</h3>
            <p id="modelAdvisorModalSub" class="text-[11px] text-slate-400 mt-0.5">已整理目前畫面顯示的可選模型清單，貼到對應官方網頁 AI 即可獲得最新報價與選型建議</p>
          </div>
          <button id="btnCloseModelAdvisor" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700">✕</button>
        </div>

        <div class="p-5 space-y-4 overflow-y-auto">
          <div class="rounded-xl border border-slate-800 bg-slate-900/55 p-3.5 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-bold text-slate-200">步驟 1｜複製系統已整理好的模型比較提問</div>
              <div class="flex items-center gap-2">
                <span id="modelAdvisorCopyStatus" class="text-[11px] text-emerald-400"></span>
                <button id="btnModelAdvisorCopyPrompt" type="button" class="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600 font-semibold text-slate-100">📋 複製完整提問</button>
              </div>
            </div>
            <details class="text-[11px]">
              <summary class="cursor-pointer text-slate-400 hover:text-slate-200 select-none">預覽／手動全選複製提問內容 ▾</summary>
              <textarea id="modelAdvisorPromptPreview" rows="6" readonly class="mt-2 w-full rounded-lg px-2.5 py-2 bg-slate-950 border border-slate-800 font-mono text-[11px] text-slate-300 leading-relaxed"></textarea>
            </details>
          </div>

          <div class="rounded-xl border border-slate-800 bg-slate-900/55 p-3.5 space-y-2">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-bold text-slate-200">步驟 2｜開啟該 AI 對話視窗，按 <code class="px-1 rounded bg-slate-800">Ctrl+V</code> 貼上發問</div>
              <a id="linkOpenModelAdvisorWeb" href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer"
                class="px-4 py-2 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-semibold shadow-sm transition">
                🔵 開啟 Gemini 網頁版 ↗
              </a>
            </div>
            <p class="text-[11px] text-slate-400 leading-relaxed">💡 提問內僅包含目前畫面顯示的模型 ID 與本系統分析情境，絕不包含您的 API Key 或任何帳務資料；看完建議後關閉此視窗即可直接點選模型卡片。</p>
          </div>

          <div class="rounded-xl border border-slate-800 bg-slate-900/55 p-3.5 space-y-2">
            <label for="modelAdvisorReplyInput" class="block font-bold text-slate-200">步驟 3｜（選填）貼回 AI 回覆，自動更新本機模型推薦與說明</label>
            <textarea id="modelAdvisorReplyInput" rows="5" placeholder="點選網頁 AI 回覆下方的「複製」後貼到這裡，系統將自動解析推薦標籤、價格與說明..."
              class="w-full rounded-xl px-3 py-2 bg-slate-950 border border-slate-700 font-mono text-xs text-slate-200 leading-relaxed"></textarea>
            <div id="modelAdvisorApplyErr" class="hidden text-[11px] text-rose-400"></div>
          </div>
        </div>

        <div class="px-5 py-3.5 border-t border-slate-800 flex items-center justify-end gap-2 bg-[#0b1120]">
          <button id="btnCloseModelAdvisorBottom" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700">關閉</button>
          <button id="btnModelAdvisorApplyReply" type="button" class="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold">✨ 解析並更新模型卡片</button>
        </div>
      </div>
    </div>
  `;
  }
  function ensureModelAdvisorModalMounted() {
    if (typeof document === "undefined" || !document.body) return null;
    let el = document.getElementById("modelAdvisorModal");
    if (el) return el;
    const wrap = document.createElement("div");
    wrap.innerHTML = buildModelAdvisorModalHtml();
    el = wrap.firstElementChild;
    if (el) document.body.appendChild(el);
    return el;
  }
  function ensureKeyConfigModalMounted() {
    if (typeof document === "undefined" || !document.body) return null;
    let el = document.getElementById("keyConfigModal");
    if (!el) {
      const wrap = document.createElement("div");
      wrap.innerHTML = buildKeyConfigModalHtml();
      el = wrap.firstElementChild;
      if (el) document.body.appendChild(el);
    }
    ensureModelAdvisorModalMounted();
    return el;
  }
  function createSharedKeyModal({
    updateKeyStatusDot = () => {
    },
    refreshActiveAiView = () => {
    },
    showToast = null
  } = {}) {
    const modalEl = ensureKeyConfigModalMounted();
    const existing = globalThis.__twStockSharedKeyModalSingleton;
    if (existing && existing.modalEl === modalEl) {
      if (typeof updateKeyStatusDot === "function") existing.statusListeners.add(updateKeyStatusDot);
      if (typeof refreshActiveAiView === "function") existing.refreshListeners.add(refreshActiveAiView);
      if (typeof showToast === "function") existing.setToast(showToast);
      return existing.api;
    }
    const statusListeners = /* @__PURE__ */ new Set();
    const refreshListeners = /* @__PURE__ */ new Set();
    if (typeof updateKeyStatusDot === "function") statusListeners.add(updateKeyStatusDot);
    if (typeof refreshActiveAiView === "function") refreshListeners.add(refreshActiveAiView);
    let activeToastFn = typeof showToast === "function" ? showToast : null;
    const emitKeyStatusDot = () => {
      for (const fn of statusListeners) {
        try {
          fn();
        } catch (_) {
        }
      }
    };
    const emitRefreshActiveAiView = () => {
      for (const fn of refreshListeners) {
        try {
          fn();
        } catch (_) {
        }
      }
    };
    let bound = false;
    let modalActiveProvider = "gemini";
    let modalSavedKeys = { gemini: "", claude: "", openai: "" };
    let modalSavedFinmind = "";
    let modalClearAllFlag = false;
    let modalDraftModels = { gemini: "", claude: "", openai: "", ollama: "" };
    let modalUserSelectedModels = { gemini: false, claude: false, openai: false, ollama: false };
    let modalVerifiedAt = {};
    let modalShowOlderModels = false;
    let modalVisibleModels = [];
    let modalModelLoadSeq = 0;
    let modalKeyInputTimer = null;
    let pendingConfirmAction = null;
    function closeModelAdvisorModal() {
      document.getElementById("modelAdvisorModal")?.classList.add("hidden");
    }
    function syncModelAdvisorButton(prov) {
      const btn = document.getElementById("btnOpenModelAdvisor");
      if (!btn) return;
      const activeProv = prov || document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
      const supported = Boolean(MODEL_ADVISOR_WEB_META[activeProv]);
      if (!supported) {
        btn.classList.add("hidden");
        closeModelAdvisorModal();
        return;
      }
      btn.classList.remove("hidden");
      const hasModels = modalVisibleModels.length > 0;
      btn.disabled = !hasModels;
      btn.title = hasModels ? "整理目前顯示的可選模型清單，開啟網頁版 AI 協助挑選" : "請先輸入 API Key 並載入可用模型清單";
    }
    async function openModelAdvisorModal() {
      const prov = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
      const meta = MODEL_ADVISOR_WEB_META[prov];
      if (!meta) return;
      if (modalVisibleModels.length === 0) {
        notify("請先輸入 API Key 並載入可用模型清單", "warn");
        return;
      }
      const prompt = buildModelAdvisorPrompt(prov, modalVisibleModels, {
        includeOlder: modalShowOlderModels
      });
      if (!prompt) {
        notify("目前沒有可供比較的模型清單", "warn");
        return;
      }
      ensureModelAdvisorModalMounted();
      const titleEl = document.getElementById("modelAdvisorModalTitle");
      const subEl = document.getElementById("modelAdvisorModalSub");
      const previewEl = document.getElementById("modelAdvisorPromptPreview");
      const linkEl = document.getElementById("linkOpenModelAdvisorWeb");
      const statusEl = document.getElementById("modelAdvisorCopyStatus");
      const replyEl = document.getElementById("modelAdvisorReplyInput");
      const errEl = document.getElementById("modelAdvisorApplyErr");
      const scopeText = modalShowOlderModels ? "含較舊與快照" : "近 12 個月";
      if (replyEl) replyEl.value = "";
      if (errEl) {
        errEl.textContent = "";
        errEl.classList.add("hidden");
      }
      if (titleEl) titleEl.textContent = `🤔 不知道怎麼選模型？｜${meta.providerLabel}`;
      if (subEl) {
        subEl.textContent = `已列出目前畫面顯示的 ${modalVisibleModels.length} 個可選模型（${scopeText}），貼到 ${meta.webLabel} 即可獲得最新報價與選型建議`;
      }
      if (previewEl) previewEl.value = prompt;
      if (linkEl) {
        linkEl.href = meta.url;
        linkEl.textContent = meta.btnText;
        linkEl.setAttribute("rel", "noopener noreferrer");
        linkEl.className = `px-4 py-2 rounded-lg font-semibold shadow-sm transition ${meta.btnCls}`;
      }
      if (statusEl) statusEl.textContent = "";
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(prompt);
          if (statusEl) statusEl.textContent = "✅ 已自動複製到剪貼簿！直接去網頁按 Ctrl+V";
        }
      } catch (_) {
        if (statusEl) statusEl.textContent = "請點右側「📋 複製完整提問」按鈕";
      }
      document.getElementById("modelAdvisorModal")?.classList.remove("hidden");
    }
    function clearKeyInputTimer() {
      if (modalKeyInputTimer) {
        clearTimeout(modalKeyInputTimer);
        modalKeyInputTimer = null;
      }
    }
    function notify(msg, type) {
      safeToast(activeToastFn, msg, type);
    }
    function updateKeyFormatWarning(prov, rawTyped) {
      const banner = document.getElementById("cfgKeyMismatchBanner");
      const txtEl = document.getElementById("cfgKeyMismatchText");
      const btnEl = document.getElementById("btnSwitchDetectedProvider");
      const cloudStatEl = document.getElementById("cfgCloudTestStatus");
      const clean = sanitizeApiKey(rawTyped);
      const detected = prov === "ollama" ? null : detectApiKeyProvider(clean);
      const clearFormatWarn = () => {
        if (cloudStatEl && cloudStatEl.dataset.formatWarn === "1") {
          cloudStatEl.textContent = "";
          delete cloudStatEl.dataset.formatWarn;
        }
      };
      if (prov !== "ollama" && detected && detected !== prov) {
        if (banner) banner.classList.remove("hidden");
        if (txtEl) {
          txtEl.textContent = `⚠️ 偵測到這組金鑰格式屬於 ${providerLabel(detected)}，但目前選擇的是 ${providerLabel(prov)}，直接儲存會被阻擋。`;
        }
        if (btnEl) {
          btnEl.textContent = `一鍵切換至 ${providerLabel(detected)}`;
          btnEl.dataset.targetProvider = detected;
        }
        clearFormatWarn();
        return;
      }
      if (banner) banner.classList.add("hidden");
      if (btnEl) btnEl.dataset.targetProvider = "";
      if (!cloudStatEl) return;
      let warnMsg = "";
      if (clean) {
        if (prov === "gemini" && !/^(?:AIza|AQ\.)/.test(clean)) {
          warnMsg = "⚠️ Google AI Studio Gemini 金鑰通常以 AQ. 或 AIza 開頭，請確認是否貼錯欄位或非 AI Studio 金鑰";
        } else if (prov === "claude" && !/^sk-ant-/.test(clean)) {
          warnMsg = "⚠️ Anthropic Claude 金鑰通常以 sk-ant- 開頭，請確認是否貼錯欄位或非 Claude 金鑰";
        } else if (prov === "openai" && !/^sk-(?!ant-)/.test(clean)) {
          warnMsg = "⚠️ OpenAI 金鑰通常以 sk- 開頭，請確認是否貼錯欄位或非 OpenAI 金鑰";
        }
      }
      if (warnMsg) {
        cloudStatEl.className = "text-[11px] text-amber-300";
        cloudStatEl.textContent = warnMsg;
        cloudStatEl.dataset.formatWarn = "1";
      } else {
        clearFormatWarn();
      }
    }
    function formatKeySourceText(src) {
      if (src === "sessionMemory") return "工作階段記憶體";
      if (src === "vault") return "加密金庫 (Vault)";
      if (src === "ollama") return "本機免 Key";
      return "尚未設定";
    }
    function formatVerifiedText(ts) {
      if (!ts) return "尚未驗證";
      try {
        return `最後驗證：${new Date(ts).toLocaleString("zh-TW")}`;
      } catch (_) {
        return "尚未驗證";
      }
    }
    function openInlineConfirm(title, desc, onProceed, confirmLabel = "確認執行") {
      pendingConfirmAction = onProceed;
      const box = document.getElementById("cfgKeyConfirmBox");
      const tEl = document.getElementById("cfgKeyConfirmTitle");
      const dEl = document.getElementById("cfgKeyConfirmDesc");
      const pBtn = document.getElementById("btnProceedKeyConfirm");
      if (tEl) tEl.textContent = title;
      if (dEl) dEl.textContent = desc;
      if (pBtn) pBtn.textContent = confirmLabel;
      box?.classList.remove("hidden");
    }
    function closeInlineConfirm() {
      pendingConfirmAction = null;
      const pBtn = document.getElementById("btnProceedKeyConfirm");
      if (pBtn) pBtn.textContent = "確認執行";
      document.getElementById("cfgKeyConfirmBox")?.classList.add("hidden");
    }
    function applyMoveMisplacedKey(fromProv, toProv) {
      const prev = getEffectiveConfig();
      const misplacedVal = sanitizeApiKey(modalSavedKeys && modalSavedKeys[fromProv] || prev.apiKeys && prev.apiKeys[fromProv] || "");
      if (!misplacedVal) {
        notify(`找不到 ${providerLabel(fromProv)} 的已儲存金鑰`, "warn");
        return;
      }
      const nextApiKeys = {
        gemini: modalClearAllFlag ? "" : modalSavedKeys.gemini || "",
        claude: modalClearAllFlag ? "" : modalSavedKeys.claude || "",
        openai: modalClearAllFlag ? "" : modalSavedKeys.openai || ""
      };
      nextApiKeys[toProv] = misplacedVal;
      nextApiKeys[fromProv] = "";
      const nextVerified = { ...prev.verifiedAt || {}, ...modalVerifiedAt };
      delete nextVerified[fromProv];
      delete nextVerified[toProv];
      const nextModels = { ...prev.models || {}, ...modalDraftModels };
      const nextModelVal = nextModels[toProv] || "";
      const nextEndpoints = { ...prev.endpoints || {} };
      const activeEndpoint = toProv === "gemini" || toProv === "claude" ? "" : nextEndpoints[toProv] || "";
      saveConfig({
        ...prev,
        provider: toProv,
        endpoint: activeEndpoint,
        model: nextModelVal,
        apiKey: nextApiKeys[toProv],
        apiKeys: nextApiKeys,
        models: nextModels,
        endpoints: nextEndpoints,
        finmindToken: modalClearAllFlag ? "" : modalSavedFinmind || "",
        verifiedAt: nextVerified
      });
      modalSavedKeys = { ...nextApiKeys };
      modalVerifiedAt = { ...nextVerified };
      modalActiveProvider = toProv;
      modalShowOlderModels = false;
      const chkOlder = document.getElementById("cfgShowOlderModels");
      if (chkOlder) chkOlder.checked = false;
      const provSel = document.getElementById("cfgProvider");
      if (provSel) provSel.value = toProv;
      const inpAi = document.getElementById("cfgApiKey");
      if (inpAi) inpAi.value = "";
      const srcInfo = document.getElementById("cfgSourceInfo");
      if (srcInfo) srcInfo.textContent = `來源：${providerLabel(toProv)} 已移回`;
      syncKeyModalVisibility(modalUserSelectedModels[toProv] ? modalDraftModels[toProv] : "");
      updateKeyFormatWarning(toProv, "");
      emitKeyStatusDot();
      emitRefreshActiveAiView();
      autoRefreshModelsForModal(toProv, false);
      notify(`已將金鑰從 ${providerLabel(fromProv)} 移至 ${providerLabel(toProv)}`, "success");
    }
    function moveMisplacedKey(fromProv, toProv) {
      if (!fromProv || !toProv || fromProv === toProv) return;
      const srcVal = sanitizeApiKey(modalSavedKeys[fromProv] || "");
      const dstVal = sanitizeApiKey(modalSavedKeys[toProv] || "");
      if (!srcVal) return;
      if (dstVal && dstVal !== srcVal) {
        openInlineConfirm(
          `確認覆蓋既有的 ${providerLabel(toProv)} 金鑰？`,
          `${providerLabel(toProv)} 目前已有另一組已儲存金鑰（${maskKey(dstVal)}）。確認後將以 ${providerLabel(fromProv)} 內偵測到的金鑰（${maskKey(srcVal)}）覆蓋，並清空 ${providerLabel(fromProv)} 欄位。`,
          () => applyMoveMisplacedKey(fromProv, toProv),
          `移至 ${providerLabel(toProv)}`
        );
        return;
      }
      applyMoveMisplacedKey(fromProv, toProv);
    }
    function switchToDetectedProvider(targetProv, keyVal) {
      if (!targetProv || targetProv === "ollama") return;
      clearKeyInputTimer();
      const cleanKey = sanitizeApiKey(keyVal);
      const prevProv = modalActiveProvider;
      const prevSel = document.getElementById("cfgModelSelect")?.value || "";
      const prevModelVal = prevSel === "__custom__" ? document.getElementById("cfgModelCustom")?.value.trim() || "" : prevSel;
      if (prevProv && prevModelVal) {
        modalDraftModels[prevProv] = prevModelVal;
      }
      modalActiveProvider = targetProv;
      modalShowOlderModels = false;
      closeInlineConfirm();
      const chkOlder = document.getElementById("cfgShowOlderModels");
      if (chkOlder) chkOlder.checked = false;
      const provSel = document.getElementById("cfgProvider");
      if (provSel) provSel.value = targetProv;
      const inpAi = document.getElementById("cfgApiKey");
      if (inpAi) inpAi.value = cleanKey;
      const srcInfo = document.getElementById("cfgSourceInfo");
      if (srcInfo) srcInfo.textContent = `來源：${providerLabel(targetProv)} 待儲存`;
      syncKeyModalVisibility(modalUserSelectedModels[targetProv] ? modalDraftModels[targetProv] : "");
      updateKeyFormatWarning(targetProv, cleanKey);
      autoRefreshModelsForModal(targetProv, false);
      notify(`已切換至 ${providerLabel(targetProv)} 並保留金鑰，請確認模型後按「儲存」`, "info");
    }
    function renderKeysStatusList() {
      const listEl = document.getElementById("cfgKeysStatusList");
      if (!listEl) return;
      const cfg = getEffectiveConfig();
      const sources = cfg.keySources || {};
      const activeProv = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
      const typedAi = sanitizeApiKey(document.getElementById("cfgApiKey")?.value || "");
      const typedFm = sanitizeApiKey(document.getElementById("cfgFinmindToken")?.value || "");
      const items = [
        { key: "gemini", label: "Gemini" },
        { key: "claude", label: "Claude" },
        { key: "openai", label: "OpenAI" },
        { key: "finmind", label: "FinMind" }
      ];
      listEl.innerHTML = items.map((item) => {
        const isFinmind = item.key === "finmind";
        const savedVal = isFinmind ? modalClearAllFlag ? "" : modalSavedFinmind : modalClearAllFlag ? "" : modalSavedKeys[item.key];
        const isActiveTyped = isFinmind ? Boolean(typedFm) : item.key === activeProv && Boolean(typedAi);
        const typedDetected = !isFinmind && isActiveTyped ? detectApiKeyProvider(typedAi) : null;
        const isPendingValid = isActiveTyped && (isFinmind || !typedDetected || typedDetected === item.key);
        const displayVal = isPendingValid ? isFinmind ? typedFm : typedAi : savedVal;
        const hasVal = Boolean(displayVal);
        const masked = hasVal ? maskKey(displayVal) : "未設定";
        const badgeText = isPendingValid ? "待儲存" : hasVal ? formatKeySourceText(sources[item.key] || "vault") : "未設定";
        const badgeCls = isPendingValid ? "bg-sky-500/15 text-sky-300" : hasVal ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400";
        const verTs = isFinmind ? "" : modalVerifiedAt[item.key] || "";
        const verText = verTs && !isPendingValid ? formatVerifiedText(verTs) : "";
        const savedDetected = !isFinmind && savedVal ? detectApiKeyProvider(savedVal) : null;
        const isMisplaced = Boolean(savedDetected && savedDetected !== item.key);
        const misplacedHtml = isMisplaced ? `<div class="mt-1 text-[10px] text-amber-300">⚠️ 格式屬 ${escapeHtml(providerLabel(savedDetected))}，疑存錯位置</div>
             <div class="mt-1"><button type="button" data-fix-misplaced-from="${escapeHtml(item.key)}" data-fix-misplaced-to="${escapeHtml(savedDetected)}" class="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold transition">移至 ${escapeHtml(providerLabel(savedDetected))}</button></div>` : "";
        return `
          <div class="rounded-lg border ${isMisplaced ? "border-amber-500/50 bg-amber-500/10" : "border-slate-800 bg-slate-950/70"} px-2.5 py-2 flex flex-col gap-0.5">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold text-slate-200">${escapeHtml(item.label)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded ${badgeCls}">${escapeHtml(badgeText)}</span>
            </div>
            <div class="font-mono text-[10px] ${hasVal ? "text-sky-300" : "text-slate-500"}">${escapeHtml(masked)}</div>
            ${verText ? `<div class="text-[10px] text-slate-400">${escapeHtml(verText)}</div>` : ""}
            ${misplacedHtml}
          </div>`;
      }).join("");
      listEl.querySelectorAll("[data-fix-misplaced-from][data-fix-misplaced-to]").forEach((btn) => {
        btn.addEventListener("click", () => {
          moveMisplacedKey(btn.dataset.fixMisplacedFrom || "", btn.dataset.fixMisplacedTo || "");
        });
      });
    }
    function resolvePreferredModelForModal(prov, catalog) {
      const savedPick = modalDraftModels[prov] || "";
      const hasExplicit = Boolean(modalUserSelectedModels[prov]);
      if (hasExplicit && savedPick) return savedPick;
      return catalog?.visible?.[0]?.id || savedPick;
    }
    function highlightSelectedCard(modelId) {
      const grid = document.getElementById("cfgModelCardsGrid");
      if (!grid) return;
      grid.querySelectorAll(".model-card").forEach((btn) => {
        btn.classList.toggle("is-selected", btn.dataset.modelId === modelId);
      });
    }
    function renderModelCards(catalog, selectedId) {
      const grid = document.getElementById("cfgModelCardsGrid");
      if (!grid) return;
      const list = catalog?.visible || [];
      if (list.length === 0) {
        grid.innerHTML = `<div class="text-[11px] text-slate-400 py-2">暫無可用模型，請使用上方「自訂輸入模型 ID」。</div>`;
        return;
      }
      grid.innerHTML = list.map((m) => {
        const isSel = m.id === selectedId;
        const tagsHtml = (m.tags || []).map((t) => `<span class="model-tag ${TAG_CLASS_MAP[t.kind] || "model-tag-older"}">${escapeHtml(t.text)}</span>`).join("");
        const ymHtml = m.ymTag ? `<span class="model-card-meta">${escapeHtml(m.ymTag)}</span>` : "";
        const priceHtml = m.advisorPrice ? `<span class="model-price-pill" title="AI 查詢參考價格">${escapeHtml(m.advisorPrice)}</span>` : "";
        const rightMetaHtml = priceHtml || ymHtml ? `<div class="model-card-header-right">${priceHtml}${ymHtml}</div>` : "";
        return `
          <button type="button" data-model-id="${escapeHtml(m.id)}" class="model-card${isSel ? " is-selected" : ""}${m.advisorAvoid ? " is-avoid" : ""}">
            <div class="model-card-header">
              <span class="model-card-id" title="${escapeHtml(m.id)}">${escapeHtml(m.id)}</span>
              ${rightMetaHtml}
            </div>
            <div class="model-card-tags">${tagsHtml}</div>
            <div class="model-card-desc">${escapeHtml(m.desc)}</div>
          </button>`;
      }).join("");
      grid.querySelectorAll(".model-card").forEach((btn) => {
        btn.addEventListener("click", () => {
          const mid = btn.dataset.modelId || "";
          if (!mid) return;
          const sel = document.getElementById("cfgModelSelect");
          const inp = document.getElementById("cfgModelCustom");
          if (sel) sel.value = mid;
          if (inp) {
            inp.value = mid;
            inp.classList.add("hidden");
          }
          if (modalActiveProvider) {
            modalUserSelectedModels[modalActiveProvider] = true;
            modalDraftModels[modalActiveProvider] = mid;
          }
          highlightSelectedCard(mid);
        });
      });
    }
    function populateModelOptions(prov, targetModel) {
      const cfg = getEffectiveConfig();
      const cached = cfg.cachedModels && cfg.cachedModels[prov] || [];
      const metaMap = cfg.cachedModelMeta && cfg.cachedModelMeta[prov] || {};
      const sourceEntries = cached.map((id) => ({ id, ...metaMap[id] || {} }));
      const olderLbl = document.getElementById("cfgShowOlderModelsLabel");
      const filterNote = document.getElementById("cfgModelFilterNote");
      const appliedBar = document.getElementById("cfgAdvisorAppliedBar");
      const appliedText = document.getElementById("cfgAdvisorAppliedText");
      const sel = document.getElementById("cfgModelSelect");
      const inp = document.getElementById("cfgModelCustom");
      const grid = document.getElementById("cfgModelCardsGrid");
      if (!sel || !inp) return;
      if (sourceEntries.length === 0) {
        modalVisibleModels = [];
        if (appliedBar) appliedBar.classList.add("hidden");
        if (olderLbl) olderLbl.textContent = "顯示較舊與快照";
        if (filterNote) {
          filterNote.textContent = "";
          filterNote.classList.add("hidden");
        }
        const placeholderTxt = prov === "ollama" ? "（請點下方「測試連線」載入本機模型）" : "（請先貼上 API Key 自動載入最新模型）";
        sel.innerHTML = `<option value="">${placeholderTxt}</option><option value="__custom__">✏️ 自訂輸入模型 ID...</option>`;
        const desired2 = targetModel || modalDraftModels[prov] || "";
        if (desired2 && modalUserSelectedModels[prov]) {
          sel.value = "__custom__";
          inp.value = desired2;
          inp.classList.remove("hidden");
        } else {
          sel.value = "";
          inp.value = "";
          inp.classList.add("hidden");
        }
        if (grid) {
          const emptyMsg = prov === "ollama" ? "尚未載入本機 Ollama 模型。確認服務已啟動並放行 CORS 後，點擊下方「🔌 測試連線」即可自動偵測。" : "貼上 API Key 後會自動向官方 API 載入近 12 個月釋出模型與動態標籤，亦可切換上方「自訂輸入模型 ID」。";
          grid.innerHTML = `<div class="model-empty-card">${emptyMsg}</div>`;
        }
        syncModelAdvisorButton(prov);
        return;
      }
      const advisorNote = prov === "ollama" ? null : cfg.modelAdvisorNotes && cfg.modelAdvisorNotes[prov] || null;
      const catalog = buildDynamicModelCatalog(prov, sourceEntries, {
        includeOlder: modalShowOlderModels,
        advisorNote
      });
      modalVisibleModels = prov === "ollama" ? [] : Array.isArray(catalog.visible) ? catalog.visible.slice() : [];
      if (appliedBar && appliedText) {
        if (advisorNote && prov !== "ollama") {
          let dateLabel = "";
          if (advisorNote.updatedAt) {
            try {
              const d = new Date(advisorNote.updatedAt);
              dateLabel = `${d.getMonth() + 1}/${d.getDate()}`;
            } catch (_) {
            }
          }
          const primaryTxt = advisorNote.primary ? `｜主力：${advisorNote.primary}` : "";
          appliedText.textContent = `已套用網頁 AI 建議${dateLabel ? `（${dateLabel}）` : ""}${primaryTxt}（已自動置頂排序）`;
          appliedBar.classList.remove("hidden");
        } else {
          appliedText.textContent = "";
          appliedBar.classList.add("hidden");
        }
      }
      if (olderLbl) {
        olderLbl.textContent = !modalShowOlderModels && catalog.olderCount > 0 ? `顯示較舊與快照（+${catalog.olderCount}）` : "顯示較舊與快照";
      }
      if (filterNote) {
        if (catalog.fallbackToAll) {
          filterNote.textContent = "目前清單無近 12 個月日期紀錄，已自動顯示全部可用模型。";
          filterNote.classList.remove("hidden");
        } else {
          filterNote.textContent = "";
          filterNote.classList.add("hidden");
        }
      }
      const seen = new Set(catalog.visible.map((m) => m.id));
      sel.innerHTML = catalog.visible.map((m) => {
        const badges = [...m.statusTags, m.capability, m.advisorPrice].filter(Boolean).join("・");
        const label = badges ? `${m.id}（${badges}｜${m.desc}）` : `${m.id}（${m.desc}）`;
        return `<option value="${escapeHtml(m.id)}">${escapeHtml(label)}</option>`;
      }).join("") + `<option value="__custom__">✏️ 自訂輸入模型 ID...</option>`;
      const desired = targetModel || resolvePreferredModelForModal(prov, catalog);
      let selectedCardId = "";
      if (seen.has(desired)) {
        sel.value = desired;
        inp.value = desired;
        inp.classList.add("hidden");
        selectedCardId = desired;
      } else if (desired && modalUserSelectedModels[prov]) {
        sel.value = "__custom__";
        inp.value = desired;
        inp.classList.remove("hidden");
      } else if (catalog.visible[0]) {
        sel.value = catalog.visible[0].id;
        inp.value = catalog.visible[0].id;
        inp.classList.add("hidden");
        selectedCardId = catalog.visible[0].id;
      }
      renderModelCards(catalog, selectedCardId);
      syncModelAdvisorButton(prov);
    }
    function recordVerifiedTimestamp(prov) {
      const nowIso = (/* @__PURE__ */ new Date()).toISOString();
      modalVerifiedAt[prov] = nowIso;
      const prev = getEffectiveConfig();
      const nextVerified = { ...prev.verifiedAt || {}, ...modalVerifiedAt };
      saveConfig({
        ...prev,
        verifiedAt: nextVerified
      });
      const verEl = document.getElementById("cfgKeyLastVerified");
      if (verEl && prov === modalActiveProvider) verEl.textContent = formatVerifiedText(nowIso);
      renderKeysStatusList();
    }
    async function autoRefreshModelsForModal(prov, isManualTest = false) {
      if (isDemoModeActive()) {
        const statEl2 = document.getElementById("cfgModelLoadStatus");
        if (statEl2) {
          statEl2.className = "text-[11px] text-sky-300";
          statEl2.textContent = "示範模式：使用內建模擬 AI 報告";
        }
        return;
      }
      const statEl = document.getElementById("cfgModelLoadStatus");
      const cloudStatEl = document.getElementById("cfgCloudTestStatus");
      const modal = document.getElementById("keyConfigModal");
      const seq = ++modalModelLoadSeq;
      const activeProv = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
      const typed = prov === activeProv ? sanitizeApiKey(document.getElementById("cfgApiKey")?.value || "") : "";
      const effectiveKey = prov === "ollama" ? "" : typed || (!modalClearAllFlag ? modalSavedKeys[prov] : "");
      if (prov !== "ollama" && !effectiveKey) {
        if (statEl) {
          statEl.className = "text-[11px] text-slate-500";
          statEl.textContent = "請先輸入 API Key 再重新載入";
        }
        if (isManualTest && cloudStatEl) {
          delete cloudStatEl.dataset.formatWarn;
          cloudStatEl.className = "text-[11px] text-amber-300";
          cloudStatEl.textContent = "請先輸入或綁定 API Key";
        }
        return;
      }
      if (prov !== "ollama") {
        const detected = detectApiKeyProvider(effectiveKey);
        if (detected && detected !== prov) {
          if (statEl) {
            statEl.className = "text-[11px] text-amber-300";
            statEl.textContent = `金鑰格式屬 ${providerLabel(detected)}，已略過載入`;
          }
          if (cloudStatEl) {
            delete cloudStatEl.dataset.formatWarn;
            cloudStatEl.className = "text-[11px] text-amber-300";
            cloudStatEl.textContent = `⚠️ 偵測為 ${providerLabel(detected)} 金鑰，與目前選擇的 ${providerLabel(prov)} 不符`;
          }
          return;
        }
      }
      const prevCfg = getEffectiveConfig();
      const ep = prevCfg.endpoints && prevCfg.endpoints[prov] || "";
      if (statEl) {
        statEl.className = "text-[11px] text-sky-400";
        statEl.textContent = "⏳ 自動更新中...";
      }
      if (isManualTest && cloudStatEl) {
        delete cloudStatEl.dataset.formatWarn;
        cloudStatEl.className = "text-[11px] text-sky-300";
        cloudStatEl.textContent = "⏳ 正在連線驗證...";
      }
      try {
        const list = await fetchAvailableModels(prov, effectiveKey, ep);
        if (seq !== modalModelLoadSeq) return;
        if (!modal || modal.classList.contains("hidden")) return;
        if (document.getElementById("cfgProvider")?.value !== prov) return;
        const updatedCfg = getEffectiveConfig();
        const metaMap = updatedCfg.cachedModelMeta && updatedCfg.cachedModelMeta[prov] || {};
        const catalog = buildDynamicModelCatalog(prov, list, { metaMap, includeOlder: modalShowOlderModels });
        const nextPick = modalUserSelectedModels[prov] && modalDraftModels[prov] && list.includes(modalDraftModels[prov]) ? modalDraftModels[prov] : catalog.visible[0]?.id || list[0];
        modalDraftModels[prov] = nextPick;
        populateModelOptions(prov, nextPick);
        recordVerifiedTimestamp(prov);
        if (statEl) {
          statEl.className = "text-[11px] text-emerald-400";
          statEl.textContent = `✓ 已更新 ${catalog.visible.length}/${list.length} 個模型`;
        }
        if (isManualTest && cloudStatEl) {
          delete cloudStatEl.dataset.formatWarn;
          cloudStatEl.className = "text-[11px] text-emerald-400 font-semibold";
          cloudStatEl.textContent = `✓ 連線成功（取得 ${list.length} 個模型）`;
        }
      } catch (err) {
        if (seq !== modalModelLoadSeq) return;
        if (statEl) {
          statEl.className = "text-[11px] text-slate-400";
          statEl.textContent = "使用快取／預設清單";
        }
        if (isManualTest && cloudStatEl) {
          delete cloudStatEl.dataset.formatWarn;
          cloudStatEl.className = "text-[11px] text-rose-400";
          let errTxt = err && err.message ? String(err.message) : "請確認金鑰與配額";
          if (effectiveKey && effectiveKey.length >= 6) errTxt = errTxt.split(effectiveKey).join("[REDACTED]");
          errTxt = errTxt.replace(/\bsk-(?:ant-)?[0-9A-Za-z_-]{8,}\b/g, "[REDACTED]").replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, "[REDACTED]").replace(/\bAQ\.[0-9A-Za-z_.-]{16,}\b/g, "[REDACTED]");
          cloudStatEl.textContent = `✕ 連線失敗：${errTxt}`;
        }
      }
    }
    function syncKeyApplyLinks() {
      const prov = document.getElementById("cfgProvider")?.value || "gemini";
      const typedAi = document.getElementById("cfgApiKey")?.value.trim() || "";
      const typedFm = document.getElementById("cfgFinmindToken")?.value.trim() || "";
      const btnAi = document.getElementById("btnApplyAiKey");
      const btnRm = document.getElementById("btnRemoveCurrentKey");
      const btnFm = document.getElementById("btnApplyFinmindToken");
      const lblAi = document.getElementById("cfgApiKeyLabel");
      const inpAi = document.getElementById("cfgApiKey");
      const inpFm = document.getElementById("cfgFinmindToken");
      const verEl = document.getElementById("cfgKeyLastVerified");
      const hasExistingAi = !modalClearAllFlag && Boolean(modalSavedKeys[prov]);
      const hasExistingFm = !modalClearAllFlag && Boolean(modalSavedFinmind);
      const hasAnyAi = Boolean(typedAi) || hasExistingAi;
      const hasAnyFm = Boolean(typedFm) || hasExistingFm;
      if (lblAi) {
        lblAi.textContent = prov === "claude" ? "3. Claude API Key" : prov === "openai" ? "3. OpenAI API Key" : "3. Gemini API Key";
      }
      if (inpAi) {
        const maskTail = hasExistingAi ? maskKey(modalSavedKeys[prov]) : "";
        inpAi.placeholder = hasExistingAi ? `已綁定（${maskTail}）· 留空不變` : prov === "claude" ? "貼上 Claude API Key (sk-ant-...)" : prov === "openai" ? "貼上 OpenAI API Key (sk-...)" : "貼上 Gemini API Key (AQ. 或 AIza...)";
      }
      if (inpFm) {
        const maskFm = hasExistingFm ? maskKey(modalSavedFinmind) : "";
        inpFm.placeholder = hasExistingFm ? `已綁定（${maskFm}）· 留空不變` : "選填，未填使用免費公開額度";
      }
      if (btnRm) {
        btnRm.classList.toggle("hidden", prov === "ollama" || !hasExistingAi);
      }
      if (verEl) {
        verEl.textContent = prov === "ollama" ? "" : formatVerifiedText(modalVerifiedAt[prov]);
      }
      if (btnAi) {
        if (hasAnyAi || prov === "ollama") {
          btnAi.classList.add("hidden");
        } else {
          btnAi.classList.remove("hidden");
          btnAi.textContent = "申請 API KEY";
          if (prov === "claude") {
            btnAi.href = "https://console.anthropic.com/settings/keys";
          } else if (prov === "openai") {
            btnAi.href = "https://platform.openai.com/api-keys";
          } else {
            btnAi.href = "https://aistudio.google.com/apikey";
          }
        }
      }
      if (btnFm) {
        btnFm.classList.toggle("hidden", isDemoModeActive() || hasAnyFm);
      }
      applyDemoKeyLockState();
      renderKeysStatusList();
    }
    function applyDemoKeyLockState() {
      const demo = isDemoModeActive();
      document.getElementById("cfgDemoKeyLockBanner")?.classList.toggle("hidden", !demo);
      const lockInput = (id, demoPlaceholder, normalPlaceholder) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = demo;
        el.readOnly = demo;
        if (demo) {
          el.value = "";
          el.placeholder = demoPlaceholder;
        } else if (normalPlaceholder) {
          el.placeholder = normalPlaceholder;
        }
        el.classList.toggle("opacity-50", demo);
        el.classList.toggle("cursor-not-allowed", demo);
      };
      lockInput("cfgApiKey", "線上示範模式已停用（請勿貼上真實 API Key）", "貼上 API Key...");
      lockInput("cfgFinmindToken", "線上示範模式已停用（請勿貼上真實 FinMind Token）", "選填，未填使用免費公開額度");
      const lockBtnIds = [
        "cfgSessionOnlyKeys",
        "btnTestCloudKey",
        "btnRefreshModels",
        "btnTestOllama",
        "btnClearAllKeys",
        "btnRemoveCurrentKey"
      ];
      for (const id of lockBtnIds) {
        const el = document.getElementById(id);
        if (!el) continue;
        el.disabled = demo;
        el.classList.toggle("opacity-50", demo);
        el.classList.toggle("cursor-not-allowed", demo);
      }
      if (demo) {
        const srcEl = document.getElementById("cfgSourceInfo");
        if (srcEl) srcEl.textContent = "來源：線上示範模式（已停用金鑰輸入）";
        const statEl = document.getElementById("cfgModelLoadStatus");
        if (statEl) {
          statEl.className = "text-[11px] text-sky-300";
          statEl.textContent = "示範模式：使用內建模擬 AI 報告";
        }
      }
    }
    function syncKeyModalVisibility(preferredModel) {
      const prov = document.getElementById("cfgProvider")?.value || "gemini";
      document.getElementById("cfgApiKeyWrap")?.classList.toggle("hidden", prov === "ollama");
      document.getElementById("cfgQuotaTipBanner")?.classList.toggle("hidden", prov === "ollama");
      document.getElementById("cfgOllamaGuide")?.classList.toggle("hidden", prov !== "ollama");
      document.getElementById("cfgClaudeGuide")?.classList.toggle("hidden", prov !== "claude");
      document.getElementById("cfgGeminiSearchWrap")?.classList.toggle("hidden", prov !== "gemini");
      const ollamaStat = document.getElementById("cfgOllamaTestStatus");
      if (ollamaStat) ollamaStat.textContent = "";
      const cloudStat = document.getElementById("cfgCloudTestStatus");
      if (cloudStat) cloudStat.textContent = "";
      populateModelOptions(prov, preferredModel);
      syncModelAdvisorButton(prov);
      syncKeyApplyLinks();
    }
    function commitSaveConfig() {
      if (isDemoModeActive()) {
        document.getElementById("keyConfigModal")?.classList.add("hidden");
        notify("線上示範模式已停用金鑰儲存；AI 分析會使用內建模擬報告", "info");
        return;
      }
      const prev = getEffectiveConfig();
      const prov = document.getElementById("cfgProvider").value;
      modalActiveProvider = prov;
      const selVal = document.getElementById("cfgModelSelect").value;
      const modelVal = selVal === "__custom__" ? document.getElementById("cfgModelCustom").value.trim() : selVal;
      if (!modelVal) {
        notify("請選擇或輸入模型名稱", "warn");
        return;
      }
      const typedAi = sanitizeApiKey(document.getElementById("cfgApiKey")?.value || "");
      const typedFm = sanitizeApiKey(document.getElementById("cfgFinmindToken")?.value || "");
      if (prov !== "ollama" && typedAi) {
        const detected = detectApiKeyProvider(typedAi);
        if (detected && detected !== prov) {
          updateKeyFormatWarning(prov, typedAi);
          notify(`這組金鑰格式屬於 ${providerLabel(detected)}，無法儲存至 ${providerLabel(prov)}`, "warn");
          return;
        }
      }
      const resolveOtherKey = (p) => sanitizeApiKey(modalClearAllFlag ? "" : modalSavedKeys[p] || "");
      const nextApiKeys = {
        gemini: prov === "gemini" && typedAi ? typedAi : resolveOtherKey("gemini"),
        claude: prov === "claude" && typedAi ? typedAi : resolveOtherKey("claude"),
        openai: prov === "openai" && typedAi ? typedAi : resolveOtherKey("openai")
      };
      const finalFm = sanitizeApiKey(typedFm || (modalClearAllFlag ? "" : modalSavedFinmind || ""));
      const sessionOnlyKeys = Boolean(document.getElementById("cfgSessionOnlyKeys")?.checked);
      const geminiSearchGrounding = Boolean(document.getElementById("cfgGeminiSearchGrounding")?.checked);
      const nextModels = {
        ...prev.models || {},
        ...modalDraftModels,
        [prov]: modelVal
      };
      const nextEndpoints = { ...prev.endpoints || {} };
      const activeEndpoint = prov === "gemini" || prov === "claude" ? "" : nextEndpoints[prov] || "";
      saveConfig({
        provider: prov,
        endpoint: activeEndpoint,
        model: modelVal,
        sessionOnlyKeys,
        geminiSearchGrounding,
        apiKey: prov === "ollama" ? "" : nextApiKeys[prov],
        apiKeys: nextApiKeys,
        models: nextModels,
        endpoints: nextEndpoints,
        finmindToken: finalFm,
        cachedModels: prev.cachedModels || {},
        cachedModelMeta: prev.cachedModelMeta || {},
        userSelectedModels: { ...prev.userSelectedModels || {}, ...modalUserSelectedModels },
        modelAdvisorNotes: prev.modelAdvisorNotes || {},
        verifiedAt: { ...prev.verifiedAt || {}, ...modalVerifiedAt }
      });
      modalSavedKeys = { ...nextApiKeys };
      modalSavedFinmind = finalFm;
      modalClearAllFlag = false;
      document.getElementById("cfgApiKey").value = "";
      document.getElementById("cfgFinmindToken").value = "";
      updateKeyFormatWarning(prov, "");
      closeInlineConfirm();
      document.getElementById("keyConfigModal").classList.add("hidden");
      emitKeyStatusDot();
      emitRefreshActiveAiView();
      const provText = providerLabel(prov);
      notify(
        sessionOnlyKeys ? `已將 ${provText} 設定設為僅本次記憶體保留（絕不寫入專案檔或 Git，模型：${modelVal}）` : `已將 ${provText} 設定加密儲存至本機金庫（絕不寫入專案檔或 Git，模型：${modelVal}）`,
        "success"
      );
    }
    function openKeyConfigModal() {
      ensureKeyConfigModalMounted();
      bindKeyModalEvents();
      clearKeyInputTimer();
      const cfg = getEffectiveConfig();
      modalActiveProvider = cfg.provider || "gemini";
      modalSavedKeys = {
        gemini: cfg.apiKeys && cfg.apiKeys.gemini || "",
        claude: cfg.apiKeys && cfg.apiKeys.claude || "",
        openai: cfg.apiKeys && cfg.apiKeys.openai || ""
      };
      modalSavedFinmind = cfg.finmindToken || "";
      modalClearAllFlag = false;
      modalShowOlderModels = false;
      modalVerifiedAt = { ...cfg.verifiedAt || {} };
      closeInlineConfirm();
      const chkOlder = document.getElementById("cfgShowOlderModels");
      if (chkOlder) chkOlder.checked = false;
      modalDraftModels = {
        gemini: cfg.models && cfg.models.gemini || "",
        claude: cfg.models && cfg.models.claude || "",
        openai: cfg.models && cfg.models.openai || "",
        ollama: cfg.models && cfg.models.ollama || ""
      };
      const savedPicked = cfg.userSelectedModels || {};
      modalUserSelectedModels = {
        gemini: Boolean(savedPicked.gemini),
        claude: Boolean(savedPicked.claude),
        openai: Boolean(savedPicked.openai),
        ollama: Boolean(savedPicked.ollama)
      };
      document.getElementById("cfgProvider").value = modalActiveProvider;
      document.getElementById("cfgApiKey").value = "";
      document.getElementById("cfgFinmindToken").value = "";
      updateKeyFormatWarning(modalActiveProvider, "");
      const chkSess = document.getElementById("cfgSessionOnlyKeys");
      if (chkSess) chkSess.checked = Boolean(cfg.sessionOnlyKeys);
      const chkGround = document.getElementById("cfgGeminiSearchGrounding");
      if (chkGround) chkGround.checked = Boolean(cfg.geminiSearchGrounding);
      document.getElementById("cfgSourceInfo").textContent = `來源：${formatKeySourceText(cfg.keySource)}`;
      syncKeyModalVisibility(modalUserSelectedModels[modalActiveProvider] ? modalDraftModels[modalActiveProvider] : "");
      syncKeyApplyLinks();
      document.getElementById("keyConfigModal").classList.remove("hidden");
      autoRefreshModelsForModal(modalActiveProvider, false);
    }
    function bindKeyModalEvents() {
      ensureKeyConfigModalMounted();
      if (bound) return;
      bound = true;
      document.getElementById("btnOpenKeyModal")?.addEventListener("click", openKeyConfigModal);
      document.getElementById("btnCloseKeyModal")?.addEventListener("click", () => {
        clearKeyInputTimer();
        closeInlineConfirm();
        closeModelAdvisorModal();
        document.getElementById("keyConfigModal")?.classList.add("hidden");
      });
      document.getElementById("btnCancelKeyModal")?.addEventListener("click", () => {
        clearKeyInputTimer();
        closeInlineConfirm();
        closeModelAdvisorModal();
        document.getElementById("keyConfigModal")?.classList.add("hidden");
      });
      const keyModalOverlay = document.getElementById("keyConfigModal");
      if (keyModalOverlay) {
        keyModalOverlay.addEventListener("click", (e) => {
          if (e.target === keyModalOverlay) {
            clearKeyInputTimer();
            closeInlineConfirm();
            closeModelAdvisorModal();
            keyModalOverlay.classList.add("hidden");
          }
        });
      }
      document.getElementById("btnOpenModelAdvisor")?.addEventListener("click", openModelAdvisorModal);
      document.getElementById("btnCloseModelAdvisor")?.addEventListener("click", closeModelAdvisorModal);
      document.getElementById("btnCloseModelAdvisorBottom")?.addEventListener("click", closeModelAdvisorModal);
      const advisorOverlay = document.getElementById("modelAdvisorModal");
      if (advisorOverlay) {
        advisorOverlay.addEventListener("click", (e) => {
          if (e.target === advisorOverlay) closeModelAdvisorModal();
        });
      }
      document.getElementById("btnModelAdvisorCopyPrompt")?.addEventListener("click", async () => {
        const txt = document.getElementById("modelAdvisorPromptPreview")?.value || "";
        const statusEl = document.getElementById("modelAdvisorCopyStatus");
        try {
          await navigator.clipboard.writeText(txt);
          if (statusEl) statusEl.textContent = "✅ 已複製！請按 Ctrl+V 貼給網頁 AI";
          notify("已複製模型比較提問到剪貼簿！", "success");
        } catch (_) {
          if (statusEl) statusEl.textContent = "請展開預覽手動 Ctrl+A / Ctrl+C";
        }
      });
      document.getElementById("btnModelAdvisorApplyReply")?.addEventListener("click", () => {
        const prov = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
        const rawText = document.getElementById("modelAdvisorReplyInput")?.value || "";
        const errEl = document.getElementById("modelAdvisorApplyErr");
        const prev = getEffectiveConfig();
        const cached = prev.cachedModels && prev.cachedModels[prov] || [];
        const allowedSet = /* @__PURE__ */ new Set([...cached, ...modalVisibleModels.map((m) => m.id)]);
        try {
          const parsed = parseModelAdvisorReply(rawText, Array.from(allowedSet));
          if (errEl) {
            errEl.textContent = "";
            errEl.classList.add("hidden");
          }
          const nextAdvisorNotes = { ...prev.modelAdvisorNotes || {}, [prov]: parsed };
          saveConfig({
            ...prev,
            modelAdvisorNotes: nextAdvisorNotes
          });
          const sel = document.getElementById("cfgModelSelect");
          const currentPick = sel?.value === "__custom__" ? document.getElementById("cfgModelCustom")?.value.trim() : sel?.value;
          const canAutoSelectPrimary = Boolean(parsed.primary && allowedSet.has(parsed.primary));
          if (canAutoSelectPrimary) {
            modalUserSelectedModels[prov] = true;
            modalDraftModels[prov] = parsed.primary;
          }
          populateModelOptions(prov, canAutoSelectPrimary ? parsed.primary : currentPick || "");
          closeModelAdvisorModal();
          notify(
            canAutoSelectPrimary ? `已更新 ${providerLabel(prov)} 模型推薦與說明，並預選主力 ${parsed.primary}（記得按「儲存」套用設定）` : `已更新 ${providerLabel(prov)} 模型推薦與說明（已自動置頂排序）`,
            "success"
          );
        } catch (err) {
          if (errEl) {
            errEl.textContent = err && err.message ? err.message : "解析失敗，請確認貼上的回覆內容";
            errEl.classList.remove("hidden");
          }
        }
      });
      document.getElementById("btnClearModelAdvisorNote")?.addEventListener("click", () => {
        const prov = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
        const prev = getEffectiveConfig();
        const nextAdvisorNotes = { ...prev.modelAdvisorNotes || {} };
        delete nextAdvisorNotes[prov];
        saveConfig({
          ...prev,
          modelAdvisorNotes: nextAdvisorNotes
        });
        const sel = document.getElementById("cfgModelSelect");
        const currentPick = sel?.value === "__custom__" ? document.getElementById("cfgModelCustom")?.value.trim() : sel?.value;
        populateModelOptions(prov, currentPick || "");
        notify(`已清除 ${providerLabel(prov)} 的 AI 選型建議，恢復預設排序`, "info");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const advEl = document.getElementById("modelAdvisorModal");
          if (advEl && !advEl.classList.contains("hidden")) {
            closeModelAdvisorModal();
          }
        }
      });
      document.getElementById("btnSwitchDetectedProvider")?.addEventListener("click", (e) => {
        const targetProv = e.currentTarget?.dataset?.targetProvider || "";
        const typed = sanitizeApiKey(document.getElementById("cfgApiKey")?.value || "");
        if (targetProv && typed) {
          switchToDetectedProvider(targetProv, typed);
        }
      });
      document.getElementById("btnCancelKeyConfirm")?.addEventListener("click", closeInlineConfirm);
      document.getElementById("btnProceedKeyConfirm")?.addEventListener("click", () => {
        const fn = pendingConfirmAction;
        closeInlineConfirm();
        if (typeof fn === "function") fn();
      });
      document.getElementById("btnRefreshModels")?.addEventListener("click", () => {
        autoRefreshModelsForModal(modalActiveProvider, false);
      });
      document.getElementById("btnTestCloudKey")?.addEventListener("click", () => {
        autoRefreshModelsForModal(modalActiveProvider, true);
      });
      document.getElementById("cfgShowOlderModels")?.addEventListener("change", (e) => {
        modalShowOlderModels = Boolean(e.target.checked);
        const sel = document.getElementById("cfgModelSelect");
        const cur = sel?.value === "__custom__" ? document.getElementById("cfgModelCustom")?.value.trim() : sel?.value;
        populateModelOptions(modalActiveProvider, cur || "");
      });
      document.getElementById("cfgProvider")?.addEventListener("change", (e) => {
        clearKeyInputTimer();
        const prevProv = modalActiveProvider;
        const nextProv = e.target.value;
        const prevSel = document.getElementById("cfgModelSelect").value;
        const prevModelVal = prevSel === "__custom__" ? document.getElementById("cfgModelCustom").value.trim() : prevSel;
        const typedPrev = sanitizeApiKey(document.getElementById("cfgApiKey").value || "");
        const detectedPrev = detectApiKeyProvider(typedPrev);
        if (prevProv && prevModelVal) {
          modalDraftModels[prevProv] = prevModelVal;
        }
        modalActiveProvider = nextProv;
        modalShowOlderModels = false;
        closeInlineConfirm();
        const chkOlder = document.getElementById("cfgShowOlderModels");
        if (chkOlder) chkOlder.checked = false;
        const inpAi = document.getElementById("cfgApiKey");
        if (nextProv !== "ollama" && typedPrev && detectedPrev === nextProv) {
          inpAi.value = typedPrev;
        } else {
          inpAi.value = "";
          if (typedPrev && prevProv && prevProv !== "ollama" && prevProv !== nextProv) {
            notify(`已切換至 ${providerLabel(nextProv)}（未儲存的 ${providerLabel(prevProv)} 金鑰輸入未寫入）`, "info");
          }
        }
        const carryKey = sanitizeApiKey(inpAi.value || "");
        const hasBound = nextProv === "ollama" || Boolean(carryKey) || !modalClearAllFlag && Boolean(modalSavedKeys[nextProv]);
        document.getElementById("cfgSourceInfo").textContent = nextProv === "ollama" ? "來源：本機免 Key" : carryKey ? `來源：${providerLabel(nextProv)} 待儲存` : hasBound ? `來源：${nextProv.toUpperCase()} 已綁定` : `來源：${nextProv.toUpperCase()} 未設定`;
        syncKeyModalVisibility(modalUserSelectedModels[nextProv] ? modalDraftModels[nextProv] : "");
        updateKeyFormatWarning(nextProv, carryKey);
        autoRefreshModelsForModal(nextProv, false);
      });
      document.getElementById("cfgApiKey")?.addEventListener("input", (e) => {
        modalActiveProvider = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
        if (modalActiveProvider && modalActiveProvider !== "ollama") {
          const val = sanitizeApiKey(e.target.value || "");
          const detected = detectApiKeyProvider(val);
          updateKeyFormatWarning(modalActiveProvider, e.target.value || "");
          clearKeyInputTimer();
          if (val.length >= 10 && (!detected || detected === modalActiveProvider)) {
            const provSnap = modalActiveProvider;
            modalKeyInputTimer = setTimeout(() => {
              modalKeyInputTimer = null;
              if (modalActiveProvider === provSnap) autoRefreshModelsForModal(provSnap, false);
            }, 500);
          }
        } else {
          updateKeyFormatWarning(modalActiveProvider, "");
        }
        syncKeyApplyLinks();
      });
      document.getElementById("cfgFinmindToken")?.addEventListener("input", () => {
        syncKeyApplyLinks();
      });
      document.getElementById("cfgModelSelect")?.addEventListener("change", (e) => {
        const inp = document.getElementById("cfgModelCustom");
        if (modalActiveProvider) modalUserSelectedModels[modalActiveProvider] = true;
        if (e.target.value === "__custom__") {
          inp.classList.remove("hidden");
          inp.focus();
          highlightSelectedCard("");
        } else {
          inp.classList.add("hidden");
          inp.value = e.target.value;
          if (modalActiveProvider) modalDraftModels[modalActiveProvider] = e.target.value;
          highlightSelectedCard(e.target.value);
        }
      });
      document.getElementById("cfgModelCustom")?.addEventListener("input", (e) => {
        if (modalActiveProvider) {
          modalUserSelectedModels[modalActiveProvider] = true;
          modalDraftModels[modalActiveProvider] = e.target.value.trim();
        }
      });
      document.getElementById("btnRemoveCurrentKey")?.addEventListener("click", () => {
        if (isDemoModeActive()) return;
        const prov = document.getElementById("cfgProvider")?.value || modalActiveProvider;
        if (!prov || prov === "ollama") return;
        openInlineConfirm(
          `確認刪除 ${prov.toUpperCase()} API 金鑰？`,
          `刪除後將影響以下功能：${AFFECTED_FEATURES_TEXT}。`,
          () => {
            const prev = getEffectiveConfig();
            const nextKeys = { ...prev.apiKeys || {}, [prov]: "" };
            const nextVerified = { ...prev.verifiedAt || {} };
            delete nextVerified[prov];
            modalSavedKeys[prov] = "";
            delete modalVerifiedAt[prov];
            saveConfig({
              ...prev,
              apiKey: prev.provider === prov ? "" : prev.apiKey,
              apiKeys: nextKeys,
              verifiedAt: nextVerified
            });
            document.getElementById("cfgApiKey").value = "";
            updateKeyFormatWarning(prov, "");
            document.getElementById("cfgSourceInfo").textContent = `來源：${prov.toUpperCase()} 已刪除`;
            syncKeyApplyLinks();
            emitKeyStatusDot();
            emitRefreshActiveAiView();
            notify(`已刪除 ${prov.toUpperCase()} API 金鑰`, "info");
          }
        );
      });
      document.getElementById("btnClearAllKeys")?.addEventListener("click", () => {
        if (isDemoModeActive()) return;
        openInlineConfirm(
          "確認清除全部已儲存的 API 金鑰與 FinMind Token？",
          `清除後將影響以下功能：${AFFECTED_FEATURES_TEXT}，並恢復為 FinMind 公開額度。`,
          () => {
            clearKeys();
            modalSavedKeys = { gemini: "", claude: "", openai: "" };
            modalSavedFinmind = "";
            modalVerifiedAt = {};
            modalClearAllFlag = true;
            document.getElementById("cfgApiKey").value = "";
            document.getElementById("cfgFinmindToken").value = "";
            updateKeyFormatWarning(modalActiveProvider, "");
            document.getElementById("cfgSourceInfo").textContent = "來源：已全部清除";
            emitKeyStatusDot();
            syncKeyApplyLinks();
            emitRefreshActiveAiView();
            notify("已清除加密金庫與記憶體中的全部 API Key 與 FinMind Token", "info");
          }
        );
      });
      document.getElementById("formKeyConfig")?.addEventListener("submit", (e) => {
        e.preventDefault();
        if (isDemoModeActive()) {
          document.getElementById("keyConfigModal")?.classList.add("hidden");
          notify("線上示範模式已停用金鑰儲存；AI 分析會使用內建模擬報告", "info");
          return;
        }
        const activeProv = document.getElementById("cfgProvider")?.value || modalActiveProvider || "gemini";
        modalActiveProvider = activeProv;
        const typedAi = sanitizeApiKey(document.getElementById("cfgApiKey")?.value || "");
        if (activeProv !== "ollama" && typedAi) {
          const detected = detectApiKeyProvider(typedAi);
          if (detected && detected !== activeProv) {
            updateKeyFormatWarning(activeProv, typedAi);
            openInlineConfirm(
              "偵測到金鑰與供應商不符（尚未儲存）",
              `您貼上的金鑰格式屬於 ${providerLabel(detected)}，但目前選擇的是 ${providerLabel(activeProv)}。請先切換至正確的供應商再儲存。`,
              () => switchToDetectedProvider(detected, typedAi),
              `切換至 ${providerLabel(detected)}`
            );
            return;
          }
        }
        const replacingExisting = activeProv !== "ollama" && Boolean(typedAi) && Boolean(modalSavedKeys[activeProv]) && typedAi !== modalSavedKeys[activeProv];
        if (replacingExisting) {
          openInlineConfirm(
            `確認替換既有 ${providerLabel(activeProv)} API 金鑰？`,
            `替換後將立即影響以下功能：${AFFECTED_FEATURES_TEXT}。建議儲存後點「測試連線」驗證新金鑰。`,
            commitSaveConfig
          );
          return;
        }
        commitSaveConfig();
      });
      document.getElementById("btnCopyOllamaCmd")?.addEventListener("click", async () => {
        const cmdTxt = document.getElementById("cfgOllamaCmdText")?.textContent || "";
        try {
          await navigator.clipboard.writeText(cmdTxt);
          notify("已複製 Ollama 安裝與環境變數指令！", "success");
        } catch (_) {
          notify("無法寫入剪貼簿，請手動反白複製指令", "warn");
        }
      });
      document.getElementById("btnTestOllama")?.addEventListener("click", async () => {
        if (isDemoModeActive()) return;
        const statEl = document.getElementById("cfgOllamaTestStatus");
        if (statEl) {
          statEl.className = "text-[11px] text-sky-300";
          statEl.textContent = "⏳ 測試連線 http://localhost:11434 ...";
        }
        try {
          const list = await fetchAvailableModels("ollama", "", "");
          const cur = document.getElementById("cfgModelCustom").value.trim();
          populateModelOptions("ollama", list.includes(cur) ? cur : list[0]);
          recordVerifiedTimestamp("ollama");
          if (statEl) {
            statEl.className = "text-[11px] text-emerald-400 font-semibold";
            statEl.textContent = `✅ 連線成功！已載入 ${list.length} 個本機模型 (${list.slice(0, 3).join(", ")})`;
          }
        } catch (_) {
          if (statEl) {
            statEl.className = "text-[11px] text-rose-400";
            statEl.textContent = '❌ 無法連線 localhost:11434：請確認已安裝啟動 Ollama 並設 OLLAMA_ORIGINS="*" 後重開';
          }
        }
      });
    }
    const api = {
      openKeyConfigModal,
      bindKeyModalEvents
    };
    globalThis.__twStockSharedKeyModalSingleton = {
      modalEl,
      statusListeners,
      refreshListeners,
      setToast: (fn) => {
        activeToastFn = typeof fn === "function" ? fn : activeToastFn;
      },
      api
    };
    return api;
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

  // src/shared/updater.js
  var UPDATE_CACHE_KEY = "tw_stock_update_check_v1";
  var UPDATE_CACHE_TTL_MS = 12 * 60 * 60 * 1e3;
  var FETCH_TIMEOUT_MS = 8e3;
  var MAX_NOTES_LEN = 600;
  function getDefaultStorage() {
    try {
      return globalThis.localStorage || null;
    } catch (_) {
      return null;
    }
  }
  function parseSemVer(raw) {
    const s = String(raw || "").trim().replace(/^v/i, "");
    const m = s.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
    if (!m) return null;
    return {
      major: Number(m[1]),
      minor: Number(m[2]),
      patch: Number(m[3]),
      prerelease: m[4] ? m[4].split(".") : [],
      raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ""}`
    };
  }
  function compareSemVer(a, b) {
    const pa = typeof a === "string" ? parseSemVer(a) : a;
    const pb = typeof b === "string" ? parseSemVer(b) : b;
    if (!pa || !pb) return 0;
    if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
    if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
    if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
    const preA = pa.prerelease || [];
    const preB = pb.prerelease || [];
    if (preA.length === 0 && preB.length === 0) return 0;
    if (preA.length === 0) return 1;
    if (preB.length === 0) return -1;
    const len = Math.max(preA.length, preB.length);
    for (let i = 0; i < len; i++) {
      const idA = preA[i];
      const idB = preB[i];
      if (idA === void 0) return -1;
      if (idB === void 0) return 1;
      const numA = /^\d+$/.test(idA);
      const numB = /^\d+$/.test(idB);
      if (numA && numB) {
        const nA = Number(idA);
        const nB = Number(idB);
        if (nA !== nB) return nA > nB ? 1 : -1;
      } else if (numA && !numB) {
        return -1;
      } else if (!numA && numB) {
        return 1;
      } else if (idA !== idB) {
        return idA > idB ? 1 : -1;
      }
    }
    return 0;
  }
  function isAllowedReleaseUrl(url, owner = APP_REPO_OWNER, repo = APP_REPO_NAME) {
    if (typeof url !== "string" || !url) return false;
    if (/[\s\u0000-\u001f\u007f]/.test(url)) return false;
    let parsed;
    try {
      parsed = new URL(url);
    } catch (_) {
      return false;
    }
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname.toLowerCase() !== "github.com") return false;
    if (parsed.username || parsed.password || parsed.port) return false;
    const decodedPath = (() => {
      try {
        return decodeURIComponent(parsed.pathname || "");
      } catch (_) {
        return "";
      }
    })();
    if (!decodedPath || decodedPath.includes("..") || decodedPath.includes("\\")) return false;
    const expectedPrefix = `/${String(owner || "").toLowerCase()}/${String(repo || "").toLowerCase()}/releases`;
    const lowerPath = decodedPath.toLowerCase();
    if (lowerPath === expectedPrefix || lowerPath.startsWith(`${expectedPrefix}/`)) {
      return true;
    }
    return false;
  }
  function sanitizeReleaseNotes(raw) {
    const txt = String(raw || "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").replace(/\r\n/g, "\n").trim();
    if (!txt) return "";
    return txt.length > MAX_NOTES_LEN ? `${txt.slice(0, MAX_NOTES_LEN)}…` : txt;
  }
  function pickReleaseZipAsset(assets, owner = APP_REPO_OWNER, repo = APP_REPO_NAME) {
    if (!Array.isArray(assets)) return null;
    const valid = assets.filter(
      (a) => a && typeof a.name === "string" && /\.zip$/i.test(a.name) && typeof a.browser_download_url === "string" && isAllowedReleaseUrl(a.browser_download_url, owner, repo)
    );
    if (valid.length === 0) return null;
    const preferred = valid.find((a) => /^stock-ledger-ai-v.+\.zip$/i.test(a.name));
    const picked = preferred || valid[0];
    return {
      name: picked.name,
      downloadUrl: picked.browser_download_url,
      size: Number(picked.size) || 0
    };
  }
  function readUpdateCache(storage = getDefaultStorage()) {
    if (!storage || typeof storage.getItem !== "function") return null;
    try {
      const raw = storage.getItem(UPDATE_CACHE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      return obj && typeof obj === "object" ? obj : null;
    } catch (_) {
      return null;
    }
  }
  function writeUpdateCache(data, storage = getDefaultStorage()) {
    if (!storage || typeof storage.setItem !== "function") return;
    try {
      storage.setItem(UPDATE_CACHE_KEY, JSON.stringify(data));
    } catch (_) {
    }
  }
  function isUpdateCacheFresh(cache, now = Date.now(), ttlMs = UPDATE_CACHE_TTL_MS) {
    if (!cache || typeof cache.checkedAt !== "number") return false;
    return now - cache.checkedAt >= 0 && now - cache.checkedAt < ttlMs;
  }
  function skipUpdateVersion(version, storage = getDefaultStorage()) {
    const pv = parseSemVer(version);
    if (!pv) return;
    const cur = readUpdateCache(storage) || {};
    writeUpdateCache({ ...cur, skippedVersion: pv.raw }, storage);
  }
  async function safeParseResponseJson(res) {
    if (!res) return null;
    if (typeof res.json === "function") {
      try {
        return await res.json();
      } catch (_) {
        return null;
      }
    }
    if (typeof res.text === "function") {
      try {
        const txt = await res.text();
        return txt ? JSON.parse(txt) : null;
      } catch (_) {
        return null;
      }
    }
    return null;
  }
  function getHeaderValue(res, name) {
    try {
      if (res && res.headers && typeof res.headers.get === "function") {
        return String(res.headers.get(name) || "").trim();
      }
    } catch (_) {
    }
    return "";
  }
  function buildResultFromCache(cache, currentVersion, owner, repo, fromCache = true) {
    const latestVersion = cache?.latestVersion ? String(cache.latestVersion) : "";
    const latestParsed = latestVersion ? parseSemVer(latestVersion) : null;
    const curParsed = parseSemVer(currentVersion);
    const hasUpdate = Boolean(latestParsed && curParsed && compareSemVer(latestParsed, curParsed) > 0);
    const skippedVersion = cache?.skippedVersion ? String(cache.skippedVersion) : "";
    const isSkipped = Boolean(hasUpdate && skippedVersion && latestParsed && compareSemVer(skippedVersion, latestParsed) === 0);
    const fallbackReleasesUrl = `https://github.com/${owner}/${repo}/releases`;
    const htmlUrl = isAllowedReleaseUrl(cache?.htmlUrl, owner, repo) ? cache.htmlUrl : fallbackReleasesUrl;
    const downloadUrl = isAllowedReleaseUrl(cache?.downloadUrl, owner, repo) ? cache.downloadUrl : "";
    return {
      status: latestParsed ? hasUpdate ? "update_available" : "up_to_date" : cache?.lastStatus || "no_release",
      hasUpdate,
      isSkipped,
      fromCache,
      currentVersion: curParsed ? curParsed.raw : String(currentVersion || ""),
      latestVersion: latestParsed ? latestParsed.raw : "",
      htmlUrl,
      downloadUrl,
      assetName: String(cache?.assetName || ""),
      publishedAt: String(cache?.publishedAt || ""),
      notes: String(cache?.notes || ""),
      skippedVersion,
      checkedAt: Number(cache?.checkedAt) || 0,
      etag: String(cache?.etag || ""),
      error: ""
    };
  }
  async function checkForUpdates({
    force = false,
    fetchImpl = globalThis.fetch,
    storage = getDefaultStorage(),
    currentVersion = APP_VERSION_NUM,
    owner = APP_REPO_OWNER,
    repo = APP_REPO_NAME,
    apiUrl = APP_LATEST_RELEASE_API,
    now = Date.now(),
    ttlMs = UPDATE_CACHE_TTL_MS
  } = {}) {
    const repoKey = `${owner}/${repo}`;
    const rawCache = readUpdateCache(storage);
    const cache = rawCache && rawCache.repo === repoKey ? rawCache : null;
    const fallbackReleasesUrl = `https://github.com/${owner}/${repo}/releases`;
    if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) {
      return {
        status: "up-to-date",
        hasUpdate: false,
        isSkipped: false,
        isDemo: true,
        fromCache: true,
        currentVersion: String(currentVersion || ""),
        latestVersion: String(currentVersion || ""),
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: "",
        assetName: "",
        publishedAt: "",
        notes: "",
        skippedVersion: "",
        checkedAt: now,
        etag: "",
        error: ""
      };
    }
    if (!force && cache && isUpdateCacheFresh(cache, now, ttlMs)) {
      return buildResultFromCache(cache, currentVersion, owner, repo, true);
    }
    if (typeof fetchImpl !== "function") {
      return {
        status: "error",
        hasUpdate: false,
        isSkipped: false,
        fromCache: false,
        currentVersion: String(currentVersion || ""),
        latestVersion: cache?.latestVersion || "",
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: "",
        assetName: "",
        publishedAt: "",
        notes: "",
        skippedVersion: cache?.skippedVersion || "",
        checkedAt: now,
        etag: cache?.etag || "",
        error: "此環境不支援網路請求（fetch）"
      };
    }
    const headers = { Accept: "application/vnd.github+json" };
    if (cache?.etag) {
      headers["If-None-Match"] = cache.etag;
    }
    let timer = null;
    const ctrl = typeof AbortController === "function" ? new AbortController() : null;
    if (ctrl) {
      timer = setTimeout(() => {
        try {
          ctrl.abort();
        } catch (_) {
        }
      }, FETCH_TIMEOUT_MS);
    }
    try {
      const res = await fetchImpl(apiUrl, {
        method: "GET",
        headers,
        cache: "no-store",
        ...ctrl ? { signal: ctrl.signal } : {}
      });
      if (res && res.status === 304 && cache) {
        const updated2 = { ...cache, checkedAt: now };
        writeUpdateCache(updated2, storage);
        return buildResultFromCache(updated2, currentVersion, owner, repo, true);
      }
      if (res && res.status === 404) {
        const updated2 = {
          repo: repoKey,
          checkedAt: now,
          lastStatus: "no_release",
          latestVersion: "",
          htmlUrl: fallbackReleasesUrl,
          downloadUrl: "",
          assetName: "",
          publishedAt: "",
          notes: "",
          etag: "",
          ...cache?.skippedVersion ? { skippedVersion: cache.skippedVersion } : {}
        };
        writeUpdateCache(updated2, storage);
        return buildResultFromCache(updated2, currentVersion, owner, repo, false);
      }
      if (res && (res.status === 403 || res.status === 429)) {
        return {
          status: "rate_limited",
          hasUpdate: false,
          isSkipped: false,
          fromCache: false,
          currentVersion: String(currentVersion || ""),
          latestVersion: cache?.latestVersion || "",
          htmlUrl: fallbackReleasesUrl,
          downloadUrl: "",
          assetName: "",
          publishedAt: "",
          notes: "",
          skippedVersion: cache?.skippedVersion || "",
          checkedAt: cache?.checkedAt || 0,
          etag: cache?.etag || "",
          error: "GitHub API 目前達到速率上限，請稍後再試或直接前往 Releases 頁面查看。"
        };
      }
      if (!res || !res.ok) {
        return {
          status: "error",
          hasUpdate: false,
          isSkipped: false,
          fromCache: false,
          currentVersion: String(currentVersion || ""),
          latestVersion: cache?.latestVersion || "",
          htmlUrl: fallbackReleasesUrl,
          downloadUrl: "",
          assetName: "",
          publishedAt: "",
          notes: "",
          skippedVersion: cache?.skippedVersion || "",
          checkedAt: cache?.checkedAt || 0,
          etag: cache?.etag || "",
          error: `無法連線至 GitHub Releases（HTTP ${res ? res.status : "unknown"}）`
        };
      }
      const payload = await safeParseResponseJson(res);
      const tagParsed = payload && typeof payload === "object" ? parseSemVer(payload.tag_name) : null;
      if (!tagParsed) {
        return {
          status: "no_release",
          hasUpdate: false,
          isSkipped: false,
          fromCache: false,
          currentVersion: String(currentVersion || ""),
          latestVersion: "",
          htmlUrl: fallbackReleasesUrl,
          downloadUrl: "",
          assetName: "",
          publishedAt: "",
          notes: "",
          skippedVersion: cache?.skippedVersion || "",
          checkedAt: now,
          etag: "",
          error: ""
        };
      }
      const htmlUrl = isAllowedReleaseUrl(payload.html_url, owner, repo) ? payload.html_url : fallbackReleasesUrl;
      const pickedAsset = pickReleaseZipAsset(payload.assets, owner, repo);
      const etag = getHeaderValue(res, "etag") || cache?.etag || "";
      const updated = {
        repo: repoKey,
        checkedAt: now,
        lastStatus: "ok",
        latestVersion: tagParsed.raw,
        htmlUrl,
        downloadUrl: pickedAsset ? pickedAsset.downloadUrl : "",
        assetName: pickedAsset ? pickedAsset.name : "",
        publishedAt: String(payload.published_at || ""),
        notes: sanitizeReleaseNotes(payload.body || ""),
        etag,
        ...cache?.skippedVersion ? { skippedVersion: cache.skippedVersion } : {}
      };
      writeUpdateCache(updated, storage);
      return buildResultFromCache(updated, currentVersion, owner, repo, false);
    } catch (err) {
      return {
        status: "error",
        hasUpdate: false,
        isSkipped: false,
        fromCache: false,
        currentVersion: String(currentVersion || ""),
        latestVersion: cache?.latestVersion || "",
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: "",
        assetName: "",
        publishedAt: "",
        notes: "",
        skippedVersion: cache?.skippedVersion || "",
        checkedAt: cache?.checkedAt || 0,
        etag: cache?.etag || "",
        error: err && err.name === "AbortError" ? "檢查更新逾時，請稍後再試。" : "目前無法連線至 GitHub，已略過版本檢查。"
      };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function formatCheckTime(ts) {
    if (!ts) return "尚未檢查";
    try {
      return new Date(ts).toLocaleString("zh-TW");
    } catch (_) {
      return "尚未檢查";
    }
  }
  function buildUpdateModalHtml() {
    return `
    <div id="twDockUpdateModal" class="hidden fixed inset-0 z-[1140] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="twUpdateModalTitle">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 id="twUpdateModalTitle" class="dock-modal-title">🔄 檢查新版與安全手動更新</h3>
            <p class="dock-modal-sub">唯讀查詢 GitHub Releases 公開版本號；絕不自動覆寫本機程式檔。</p>
          </div>
          <button type="button" id="twUpdateBtnCloseX" class="dock-close-btn" aria-label="關閉">×</button>
        </div>
        <div class="dock-modal-body space-y-3">
          <div id="twUpdateStatusSummary" class="dock-info-grid"></div>
          <div id="twUpdateStatusMsg" class="dock-inline-msg hidden"></div>
          <div id="twUpdateNotesWrap" class="hidden tw-update-notes-box">
            <div class="dock-info-label" style="margin-bottom: 4px;">版本更新摘要（純文字）</div>
            <pre id="twUpdateNotesText" class="tw-update-notes-pre"></pre>
          </div>
          <div class="tw-update-steps">
            <div class="tw-update-step-card">
              <div class="tw-update-step-head">步驟 ①：先下載加密備份（強烈建議）</div>
              <p class="tw-update-step-desc">更新前先匯出完整 <code>.vault.enc</code>，即使更換資料夾也能以主密碼無損還原。</p>
              <button id="twUpdateBtnBackup" type="button" class="dock-btn dock-btn-secondary">⬇ 下載 .vault.enc 加密備份</button>
            </div>
            <div class="tw-update-step-card">
              <div class="tw-update-step-head">步驟 ②：手動下載新版 ZIP 並覆蓋原資料夾</div>
              <p class="tw-update-step-desc">解壓新版 ZIP 後，打開內層 <code>stock-ledger-ai/</code> 資料夾，將<strong>裡面的全部檔案與子資料夾</strong>全選貼上覆蓋至原資料夾（避免多出一層 <code>stock-ledger-ai/stock-ledger-ai/</code>），以維持本機金庫路徑（<code>nsId</code>）不變；可對照 <code>checksums.txt</code> 驗證 SHA-256。</p>
              <div class="flex flex-wrap items-center gap-2">
                <a id="twUpdateLinkDownload" href="${escapeHtml(APP_RELEASES_URL)}" target="_blank" rel="noopener noreferrer" class="dock-btn dock-btn-primary">⬇ 前往下載新版</a>
                <a id="twUpdateLinkReleases" href="${escapeHtml(APP_RELEASES_URL)}" target="_blank" rel="noopener noreferrer" class="dock-btn dock-btn-ghost">查看 Releases / SHA-256 ↗</a>
              </div>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 dock-divider">
            <div class="flex items-center gap-2">
              <button id="twUpdateBtnRecheck" type="button" class="dock-btn dock-btn-secondary">🔄 立即重新檢查</button>
              <button id="twUpdateBtnSkip" type="button" class="dock-btn dock-btn-ghost hidden">略過此版本</button>
            </div>
            <button id="twUpdateBtnClose" type="button" class="dock-btn dock-btn-ghost">關閉</button>
          </div>
        </div>
      </div>
    </div>
  `;
  }
  function createUpdateController({ onBackupClick, showToast } = {}) {
    let modalMounted = false;
    let toastEl = null;
    let latestResult = null;
    let checking = false;
    function dismissToast() {
      if (toastEl) {
        toastEl.remove();
        toastEl = null;
      }
    }
    function showUpdateToast(res) {
      if (typeof document === "undefined" || !document.body || !res || !res.hasUpdate || res.isSkipped) return;
      dismissToast();
      const el = document.createElement("div");
      el.id = "twUpdateBanner";
      el.className = "tw-update-toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      el.innerHTML = `
      <div class="tw-update-toast-text">
        <strong>發現新版本 v${escapeHtml(res.latestVersion)}</strong>
        <span>目前為 v${escapeHtml(res.currentVersion)}（純唯讀通知，不自動覆寫本機檔案）</span>
      </div>
      <div class="tw-update-toast-actions">
        <button id="twUpdateToastOpen" type="button" class="dock-btn dock-btn-primary">查看更新</button>
        <button id="twUpdateToastSkip" type="button" class="dock-btn dock-btn-ghost">略過</button>
        <button id="twUpdateToastClose" type="button" class="dock-close-btn" aria-label="關閉">×</button>
      </div>
    `;
      document.body.appendChild(el);
      toastEl = el;
      el.querySelector("#twUpdateToastOpen")?.addEventListener("click", () => {
        dismissToast();
        openUpdateModal({ forceCheck: false });
      });
      el.querySelector("#twUpdateToastSkip")?.addEventListener("click", () => {
        skipUpdateVersion(res.latestVersion);
        if (latestResult) latestResult = { ...latestResult, isSkipped: true };
        dismissToast();
        if (typeof showToast === "function") showToast(`已略過 v${res.latestVersion} 更新通知`, "info");
      });
      el.querySelector("#twUpdateToastClose")?.addEventListener("click", dismissToast);
    }
    function ensureModalMounted() {
      if (modalMounted || typeof document === "undefined" || !document.body) return;
      modalMounted = true;
      const wrap = document.createElement("div");
      wrap.id = "twUpdateModalRoot";
      wrap.innerHTML = buildUpdateModalHtml();
      document.body.appendChild(wrap);
      const close = () => closeUpdateModal();
      document.getElementById("twUpdateBtnClose")?.addEventListener("click", close);
      document.getElementById("twUpdateBtnCloseX")?.addEventListener("click", close);
      document.getElementById("twDockUpdateModal")?.addEventListener("click", (e) => {
        if (e.target && e.target.id === "twDockUpdateModal") close();
      });
      document.getElementById("twUpdateBtnRecheck")?.addEventListener("click", () => {
        runCheck({ force: true, openUi: true });
      });
      document.getElementById("twUpdateBtnSkip")?.addEventListener("click", () => {
        if (latestResult?.latestVersion) {
          skipUpdateVersion(latestResult.latestVersion);
          latestResult = { ...latestResult, isSkipped: true };
          renderModalState(latestResult);
          dismissToast();
          if (typeof showToast === "function") showToast(`已略過 v${latestResult.latestVersion} 更新通知`, "info");
        }
      });
      document.getElementById("twUpdateBtnBackup")?.addEventListener("click", async () => {
        if (typeof onBackupClick === "function") {
          await onBackupClick();
          return;
        }
        const v = globalThis.TWStockVault;
        if (!v || !v.isUnlocked?.() || typeof v.exportEncryptedBackup !== "function") {
          if (typeof showToast === "function") showToast("請先解鎖金庫後再下載 .vault.enc 備份", "warn");
          return;
        }
        await v.exportEncryptedBackup();
        if (typeof showToast === "function") showToast("已匯出 .vault.enc 加密備份", "success");
      });
    }
    function renderModalState(res, isLoading = false) {
      ensureModalMounted();
      const summaryEl = document.getElementById("twUpdateStatusSummary");
      const msgEl = document.getElementById("twUpdateStatusMsg");
      const notesWrap = document.getElementById("twUpdateNotesWrap");
      const notesText = document.getElementById("twUpdateNotesText");
      const linkDownload = document.getElementById("twUpdateLinkDownload");
      const linkReleases = document.getElementById("twUpdateLinkReleases");
      const skipBtn = document.getElementById("twUpdateBtnSkip");
      const recheckBtn = document.getElementById("twUpdateBtnRecheck");
      if (recheckBtn) recheckBtn.disabled = Boolean(isLoading);
      const latestLabel = isLoading ? "查詢中…" : res?.latestVersion ? `v${res.latestVersion}` : "尚無正式 Release";
      if (summaryEl) {
        summaryEl.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">目前版本</div>
          <div class="dock-info-val font-mono">v${escapeHtml(APP_VERSION_NUM)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">GitHub 最新版</div>
          <div class="dock-info-val font-mono ${res?.hasUpdate ? "text-sky-400" : ""}">${escapeHtml(latestLabel)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">目標 Repo</div>
          <div class="dock-info-val font-mono">${escapeHtml(APP_REPO_NAME)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">上次檢查時間</div>
          <div class="dock-info-val">${escapeHtml(formatCheckTime(res?.checkedAt))}</div>
        </div>
      `;
      }
      if (msgEl) {
        if (isLoading) {
          msgEl.className = "dock-inline-msg is-ok";
          msgEl.textContent = "正在向 GitHub Releases API 唯讀查詢最新公開版本…";
        } else if (!res) {
          msgEl.classList.add("hidden");
        } else if (res.status === "update_available") {
          msgEl.className = "dock-inline-msg is-ok";
          msgEl.textContent = `發現新版本 v${res.latestVersion}！請依下方兩步驟手動安全更新。`;
        } else if (res.status === "up_to_date") {
          msgEl.className = "dock-inline-msg is-ok";
          msgEl.textContent = "目前已經是最新版本。";
        } else if (res.status === "no_release") {
          msgEl.className = "dock-inline-msg is-warn";
          msgEl.textContent = "目前目標 Repo 尚未發佈正式 Release（收到 404）。";
        } else {
          msgEl.className = "dock-inline-msg is-warn";
          msgEl.textContent = res.error || "目前無法取得版本資訊，請稍後再試。";
        }
      }
      if (notesWrap && notesText) {
        if (!isLoading && res?.notes) {
          notesWrap.classList.remove("hidden");
          notesText.textContent = res.notes;
        } else {
          notesWrap.classList.add("hidden");
          notesText.textContent = "";
        }
      }
      const safeReleasesUrl = isAllowedReleaseUrl(res?.htmlUrl) ? res.htmlUrl : APP_RELEASES_URL;
      const safeDownloadUrl = isAllowedReleaseUrl(res?.downloadUrl) ? res.downloadUrl : safeReleasesUrl;
      if (linkDownload) {
        linkDownload.setAttribute("href", safeDownloadUrl);
        linkDownload.textContent = res?.downloadUrl ? `⬇ 下載 ${res.assetName || "新版 ZIP"}` : "⬇ 前往下載新版";
      }
      if (linkReleases) {
        linkReleases.setAttribute("href", safeReleasesUrl);
      }
      if (skipBtn) {
        skipBtn.classList.toggle("hidden", !(!isLoading && res?.hasUpdate && !res?.isSkipped));
      }
    }
    async function runCheck({ force = false, openUi = false } = {}) {
      if (checking) return latestResult;
      checking = true;
      if (openUi) renderModalState(latestResult, true);
      try {
        const res = await checkForUpdates({ force });
        latestResult = res;
        if (openUi) {
          renderModalState(res, false);
        } else if (res && res.hasUpdate && !res.isSkipped) {
          showUpdateToast(res);
        }
        return res;
      } finally {
        checking = false;
      }
    }
    function openUpdateModal({ forceCheck = true } = {}) {
      ensureModalMounted();
      document.getElementById("twDockUpdateModal")?.classList.remove("hidden");
      if (forceCheck) {
        runCheck({ force: true, openUi: true });
      } else if (latestResult) {
        renderModalState(latestResult, false);
      } else {
        runCheck({ force: false, openUi: true });
      }
    }
    function closeUpdateModal() {
      document.getElementById("twDockUpdateModal")?.classList.add("hidden");
    }
    function startAutoCheck() {
      if (typeof window === "undefined") return;
      setTimeout(() => {
        runCheck({ force: false, openUi: false });
      }, 1800);
    }
    return {
      startAutoCheck,
      openUpdateModal,
      closeUpdateModal,
      checkNow: (force = true) => runCheck({ force, openUi: false })
    };
  }

  // src/dock/icons.js
  function wrapSvg(paths, extraClass = "") {
    const cls = extraClass ? ` class="${extraClass}"` : "";
    return `<svg${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
  }
  var DOCK_ICONS = {
    home: (cls) => wrapSvg(
      '<path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />',
      cls
    ),
    portfolio: (cls) => wrapSvg(
      '<rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 12h18" />',
      cls
    ),
    analysis: (cls) => wrapSvg(
      '<path d="M4 19h16" /><path d="M6 15l4-4 3 3 5-6" /><path d="M15 8h3v3" />',
      cls
    ),
    radar: (cls) => wrapSvg(
      '<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /><path d="M12 12l6.2-6.2" />',
      cls
    ),
    settings: (cls) => wrapSvg(
      '<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />',
      cls
    ),
    backup: (cls) => wrapSvg(
      '<path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" />',
      cls
    ),
    vault: (cls) => wrapSvg(
      '<path d="M12 3l8 3v6c0 4.8-3.4 8.2-8 9-4.6-.8-8-4.2-8-9V6l8-3Z" /><path d="M9.5 12l1.8 1.8L15 10" />',
      cls
    ),
    key: (cls) => wrapSvg(
      '<circle cx="7.5" cy="15.5" r="4.5" /><path d="M10.7 12.3L20 3" /><path d="M16 7l3 3" /><path d="M14 9l2 2" />',
      cls
    ),
    palette: (cls) => wrapSvg(
      '<path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2a4 4 0 0 0 4-4c0-4.4-4-7.5-9-7.5Z" /><circle cx="7.5" cy="10.5" r=".8" /><circle cx="10.5" cy="7.5" r=".8" /><circle cx="14.5" cy="7.5" r=".8" /><circle cx="16.8" cy="10.8" r=".8" />',
      cls
    ),
    trash: (cls) => wrapSvg(
      '<path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />',
      cls
    ),
    logout: (cls) => wrapSvg(
      '<path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />',
      cls
    ),
    update: (cls) => wrapSvg(
      '<path d="M21 12a9 9 0 1 1-2.64-6.36" /><polyline points="21 3 21 9 15 9" /><path d="M12 8v4l2.5 2.5" />',
      cls
    ),
    puzzle: (cls) => wrapSvg(
      '<path d="M19.4 13a1.6 1.6 0 0 0 .1-3H18V7a2 2 0 0 0-2-2h-3V3.5a1.5 1.5 0 0 0-3 0V5H7a2 2 0 0 0-2 2v3H3.5a1.5 1.5 0 0 0 0 3H5v3a2 2 0 0 0 2 2h3v1.5a1.5 1.5 0 0 0 3 0V18h3a2 2 0 0 0 2-2v-3h1.4Z" />',
      cls
    )
  };
  function getDockIconSvg(name, cls = "dock-icon-svg") {
    const fn = DOCK_ICONS[name] || DOCK_ICONS.puzzle;
    return fn(cls);
  }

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
  var PRICE_TX_TYPES = /* @__PURE__ */ new Set(["買進", "賣出", "融資買進", "融資賣出", "融券賣出", "融券買進"]);
  var DEFAULT_MARGIN_RATE_PCT = 6.45;
  var DEFAULT_SHORT_RATE_PCT = 0.2;
  var MARGIN_INTEREST_LOT_POLICY = "fifo";
  function parseISODays(iso) {
    const parts = String(iso || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some(isNaN)) return null;
    return Math.floor(Date.UTC(parts[0], parts[1] - 1, parts[2]) / 864e5);
  }
  var BOND_ETF_EXEMPT_END = "2036-12-31";
  var ACTIVE_BOND_ETF_EXEMPT_START = "2027-01-01";
  function isEtfCategory(category = "", code = "") {
    const cat = String(category || "").trim().toUpperCase();
    const c = String(code || "").trim().toUpperCase();
    return cat.includes("ETF") || c.startsWith("00");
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
  importCompactDict(DEFAULT_SEED_DICT, false);

  // src/portfolio/batch_import.js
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
  var DT_TEMPLATE_HEADERS = ["交易日期", "股票代號", "股名", "當沖淨損益", "已含於個股明細", "備註"];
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
  var MAX_UPLOAD_BYTES = 15 * 1024 * 1024;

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
  function getVault2() {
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
    const v = getVault2();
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
    const v = getVault2();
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
  function exportVaultNotesCsv(opts = {}) {
    const v = getVault2();
    if (!v) throw new Error("請先解鎖金庫");
    const ds = computeExportDataset(opts);
    const rows = buildNotesExportRows(ds);
    const csvContent = buildCsvWithBom(NOTES_CSV_HEADERS, rows);
    const filename = `台股研究筆記匯出_${todayLocalISO()}.csv`;
    triggerBlobDownload(filename, csvContent, "text/csv;charset=utf-8");
    return { filename, notesCount: rows.length };
  }
  function exportVaultMarkdownReport(opts = {}) {
    const v = getVault2();
    if (!v) throw new Error("請先解鎖金庫");
    const ds = computeExportDataset(opts);
    const { data, summary: s, notes, watchlist, stockMap } = ds;
    const fmtMoney = (n) => Number.isFinite(n) ? `$${Math.round(n).toLocaleString("zh-TW")}` : "--";
    const fmtPct = (n) => n !== null && n !== void 0 && Number.isFinite(n) ? `${(n * 100).toFixed(2)}%` : "--";
    const mdCell = (val) => String(val ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
    const lines = [
      "# 台股資產與研究筆記報告",
      "",
      `- 匯出時間：${ds.exportedAtLocal}（${ds.exportedAt}）`,
      `- 匯出範圍：${getScopeLabel(ds)}`,
      `- 標的檔數：${(data.stocks || []).length} ｜ 交易筆數：${(data.transactions || []).length} ｜ 筆記筆數：${Object.keys(notes).length} ｜ 自選檔數：${watchlist.length}`,
      "",
      "## 資產總覽",
      "",
      "| 指標 | 數值 | 說明 |",
      "| --- | ---: | --- |",
      `| 銀行撥款 | ${fmtMoney(s.bankDisbursement)} | 累計借款撥入 |`,
      `| 銀行扣款 | ${fmtMoney(s.totalBankPayments)} | 累計每月繳款 |`,
      `| 自有淨入金 | ${fmtMoney(s.totalNetCapitalIn || 0)} | 累計增資減資淨額 |`,
      `| 投入股市總資金 | ${fmtMoney(s.totalBuyCost)} | 累計買進投入成本 |`,
      `| 賣股與配息拿回 | ${fmtMoney(s.totalSellAndDiv)} | 累計賣出與實領配息 |`,
      `| 現有股票淨權益 | ${fmtMoney(s.totalStockValue)} | 目前持股淨值 |`,
      `| 總資產淨值 | ${fmtMoney(s.totalNav)} | 整體組合淨值 |`,
      `| 扣除借款與增資後純獲利 | ${fmtMoney(s.netProfitAfterLoan)} | 純獲利 |`,
      `| 整體報酬率 | ${fmtPct(s.overallRoi)} | 總報酬率 |`,
      `| XIRR(股票) | ${fmtPct(s.stockXirr)} | 股票現金流年化 |`,
      `| XIRR(自有) | ${fmtPct(s.equityXirr)} | 自有資金口徑年化 |`,
      "",
      "## 持股總表",
      ""
    ];
    const metrics = s.stockMetrics || [];
    if (metrics.length > 0) {
      lines.push("| 代號 | 股名 | 分類 | 現價 | 現股 | 融資 | 融券 | 平均成本 | 帳面淨權益 | 未實現損益 | 已實現(含息) | 累計總收益 | 投報率 |");
      lines.push("| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
      for (const m of metrics) {
        lines.push(
          `| ${mdCell(m.code)} | ${mdCell(m.name)} | ${mdCell(m.category || "")} | ${Number.isFinite(m.currentPrice) ? m.currentPrice : "--"} | ${m.spotShares ?? m.shares ?? 0} | ${m.marginShares || 0} | ${m.shortShares || 0} | ${Number.isFinite(m.avgCost) ? m.avgCost.toFixed(2) : "--"} | ${fmtMoney(m.marketValue)} | ${fmtMoney(m.unrealizedPnl)} | ${fmtMoney(m.realizedPnl)} | ${fmtMoney(m.totalPnl)} | ${fmtPct(m.totalRoi)} |`
        );
      }
    } else {
      lines.push("_目前無持股紀錄_");
    }
    lines.push("");
    lines.push("## 自選清單");
    lines.push("");
    if (watchlist.length > 0) {
      const holdingSet = new Set(metrics.filter((m) => (m.shares || 0) > 0 || (m.shortShares || 0) > 0).map((m) => normCode(m.code)));
      lines.push("| 代號 | 股名 | 是否持有 | 目標價 | 停損價 | 更新時間 |");
      lines.push("| --- | --- | --- | ---: | ---: | --- |");
      for (const rawCode of watchlist) {
        const code = normCode(rawCode);
        const st = stockMap.get(code) || {};
        const note = notes[code] || notes[code.toLowerCase()] || {};
        lines.push(`| ${mdCell(code)} | ${mdCell(note.name || st.name || "")} | ${holdingSet.has(code) ? "是" : "否"} | ${note.targetPrice ?? "--"} | ${note.stopLossPrice ?? "--"} | ${mdCell(extractNoteUpdatedAt(note) || "--")} |`);
      }
    } else {
      lines.push("_目前無自選股_");
    }
    lines.push("");
    lines.push("## 研究筆記");
    lines.push("");
    const noteCodes = Object.keys(notes).map(normCode).filter(Boolean).sort();
    if (noteCodes.length > 0) {
      for (const code of noteCodes) {
        const note = notes[code] || notes[code.toLowerCase()] || {};
        const st = stockMap.get(code) || {};
        const name = note.name || st.name || "";
        lines.push(`### ${code}${name ? ` ${name}` : ""}`);
        lines.push("");
        const metaParts = [];
        if (note.targetPrice !== null && note.targetPrice !== void 0 && note.targetPrice !== "") metaParts.push(`目標價：${note.targetPrice}`);
        if (note.stopLossPrice !== null && note.stopLossPrice !== void 0 && note.stopLossPrice !== "") metaParts.push(`停損價：${note.stopLossPrice}`);
        const upd = extractNoteUpdatedAt(note);
        if (upd) metaParts.push(`更新時間：${upd}`);
        if (metaParts.length > 0) {
          lines.push(`- ${metaParts.join(" ｜ ")}`);
          lines.push("");
        }
        if (note.thesis) lines.push(`**投資論點**

${String(note.thesis).trim()}
`);
        if (note.outlook) lines.push(`**基本面展望**

${String(note.outlook).trim()}
`);
        if (note.catalysts) lines.push(`**關鍵催化劑**

${String(note.catalysts).trim()}
`);
        if (note.risks) lines.push(`**主要風險**

${String(note.risks).trim()}
`);
        const aiSum = extractNoteAiSummary(note);
        if (aiSum) lines.push(`**AI 財報摘要**

${aiSum}
`);
      }
    } else {
      lines.push("_目前無研究筆記_");
      lines.push("");
    }
    lines.push("---");
    lines.push("");
    lines.push("> **免責聲明**：本報告內容係由本機個人帳務與公開資料彙整產生，僅供個人研究參考，不構成任何投資顧問、招攬或買賣建議。");
    lines.push("");
    const filename = `台股資產與研究筆記報告_${todayLocalISO()}.md`;
    triggerBlobDownload(filename, lines.join("\n"), "text/markdown;charset=utf-8");
    return {
      filename,
      stocksCount: (data.stocks || []).length,
      notesCount: noteCodes.length,
      watchlistCount: watchlist.length
    };
  }
  function exportVaultJsonBackup(opts = {}) {
    const v = getVault2();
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
    const v = getVault2();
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
  function buildTxSignature(t) {
    return [
      String(t.date || ""),
      String(t.code || "").toUpperCase(),
      String(t.type || ""),
      Math.round((Number(t.price) || 0) * 100),
      Math.round((Number(t.shares) || 0) * 100),
      Math.round(Number(t.netCashflow) || 0),
      Math.round((Number(t.dividend) || 0) * 100)
    ].join("|");
  }
  function buildLoanSignature(l) {
    return `${String(l.date || "")}|${String(l.name || "")}|${Math.round(Number(l.principal) || 0)}`;
  }
  function buildMonthlyPaymentSignature(m) {
    return `${String(m.date || "")}|${String(m.loanId || "")}|${Math.round(Number(m.amount) || 0)}|${m.balance ?? ""}`;
  }
  function buildCapitalFlowSignature(c) {
    return `${String(c.date || "")}|${String(c.type || "")}|${Math.round(Number(c.amount) || 0)}|${String(c.note || "")}`;
  }
  function buildDayTradeSignature(d) {
    const idPart = String(d.code || d.name || "").trim().toUpperCase();
    return `${String(d.date || "")}|${idPart}|${Math.round(Number(d.netPnl) || 0)}`;
  }
  function classifyIncomingRecords(existingList, incomingList, getSig, getId = (x) => String(x?.id || "").trim()) {
    const existing = Array.isArray(existingList) ? existingList : [];
    const incoming = Array.isArray(incomingList) ? incomingList : [];
    const unmatchedExistingById = /* @__PURE__ */ new Map();
    const sigCounts = /* @__PURE__ */ new Map();
    for (const item of existing) {
      if (!item || typeof item !== "object") continue;
      const sig = getSig(item);
      sigCounts.set(sig, (sigCounts.get(sig) || 0) + 1);
      const id = getId(item);
      if (id && !unmatchedExistingById.has(id)) {
        unmatchedExistingById.set(id, sig);
      }
    }
    const isDup = new Array(incoming.length).fill(false);
    for (let i = 0; i < incoming.length; i++) {
      const item = incoming[i];
      if (!item || typeof item !== "object") continue;
      const id = getId(item);
      if (id && unmatchedExistingById.has(id)) {
        isDup[i] = true;
        const existingSig = unmatchedExistingById.get(id);
        unmatchedExistingById.delete(id);
        const rem = sigCounts.get(existingSig) || 0;
        if (rem > 0) sigCounts.set(existingSig, rem - 1);
      }
    }
    for (let i = 0; i < incoming.length; i++) {
      if (isDup[i]) continue;
      const item = incoming[i];
      if (!item || typeof item !== "object") continue;
      const sig = getSig(item);
      const rem = sigCounts.get(sig) || 0;
      if (rem > 0) {
        isDup[i] = true;
        sigCounts.set(sig, rem - 1);
      }
    }
    return incoming.map((item, idx) => ({ item, isDuplicate: isDup[idx] }));
  }
  function parseOptionalPrice(val) {
    if (val === null || val === void 0 || String(val).trim() === "") return null;
    const n = Number(String(val).replace(/[,$\s]/g, ""));
    return Number.isFinite(n) ? n : null;
  }
  function parseNotesRowsMatrix(matrix) {
    if (!Array.isArray(matrix) || matrix.length === 0) {
      return { notes: {}, watchlist: [] };
    }
    const header = matrix[0].map((c) => String(c ?? "").trim());
    const colIdx = (names) => header.findIndex((h) => names.includes(h));
    const iCode = colIdx(["股票代號", "代號", "code"]);
    if (iCode === -1) return { notes: {}, watchlist: [] };
    const iName = colIdx(["股名", "股票名稱", "name"]);
    const iWatch = colIdx(["是否自選", "自選", "watchlist"]);
    const iTarget = colIdx(["目標價", "targetPrice"]);
    const iStop = colIdx(["停損價", "stopLossPrice"]);
    const iThesis = colIdx(["投資論點", "thesis"]);
    const iOutlook = colIdx(["基本面展望", "outlook"]);
    const iCat = colIdx(["關鍵催化劑", "catalysts"]);
    const iRisk = colIdx(["主要風險", "risks"]);
    const iAi = colIdx(["AI財報摘要", "aiSummary"]);
    const iUpd = colIdx(["更新時間", "updatedAt"]);
    const notes = {};
    const watchSet = /* @__PURE__ */ new Set();
    for (let r = 1; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;
      const code = normCode(row[iCode]);
      if (!code) continue;
      const entry = {};
      if (iName !== -1 && String(row[iName] ?? "").trim()) entry.name = String(row[iName]).trim();
      if (iTarget !== -1) {
        const tp = parseOptionalPrice(row[iTarget]);
        if (tp !== null) entry.targetPrice = tp;
      }
      if (iStop !== -1) {
        const sp = parseOptionalPrice(row[iStop]);
        if (sp !== null) entry.stopLossPrice = sp;
      }
      if (iThesis !== -1 && String(row[iThesis] ?? "").trim()) entry.thesis = String(row[iThesis]).trim();
      if (iOutlook !== -1 && String(row[iOutlook] ?? "").trim()) entry.outlook = String(row[iOutlook]).trim();
      if (iCat !== -1 && String(row[iCat] ?? "").trim()) entry.catalysts = String(row[iCat]).trim();
      if (iRisk !== -1 && String(row[iRisk] ?? "").trim()) entry.risks = String(row[iRisk]).trim();
      if (iAi !== -1 && String(row[iAi] ?? "").trim()) {
        const sum = String(row[iAi]).trim();
        entry.finAi = { summary: sum, updatedAt: iUpd !== -1 ? String(row[iUpd] ?? "").trim() : todayLocalISO() };
      }
      if (iUpd !== -1 && String(row[iUpd] ?? "").trim()) entry.updatedAt = String(row[iUpd]).trim();
      if (Object.keys(entry).length > 0) notes[code] = entry;
      if (iWatch !== -1 && parseImportBool(row[iWatch])) watchSet.add(code);
    }
    return { notes, watchlist: Array.from(watchSet) };
  }
  function parseWatchlistRowsMatrix(matrix) {
    if (!Array.isArray(matrix) || matrix.length === 0) return [];
    const header = matrix[0].map((c) => String(c ?? "").trim());
    const iCode = header.findIndex((h) => ["股票代號", "代號", "code"].includes(h));
    const col = iCode === -1 ? 0 : iCode;
    const start = iCode === -1 ? 0 : 1;
    const out = [];
    for (let r = start; r < matrix.length; r++) {
      const row = matrix[r];
      if (!Array.isArray(row)) continue;
      const code = normCode(row[col]);
      if (code) out.push(code);
    }
    return Array.from(new Set(out));
  }
  async function readFileTextSmart(file) {
    if (typeof file.arrayBuffer === "function") {
      const rawBytes = new Uint8Array(await file.arrayBuffer());
      let text = new TextDecoder("utf-8").decode(rawBytes);
      if (text.includes("�")) {
        try {
          const big5Text = new TextDecoder("big5").decode(rawBytes);
          if (!big5Text.includes("�")) text = big5Text;
        } catch (_) {
        }
      }
      return text.replace(/^\uFEFF/, "");
    }
    return String(await file.text()).replace(/^\uFEFF/, "");
  }
  var MAX_RESTORE_FILE_BYTES = 15 * 1024 * 1024;
  var MAX_RESTORE_SHEET_ROWS = 20001;
  var MAX_RESTORE_SHEET_COLS = 64;
  var MAX_RESTORE_SHEET_COUNT = 20;
  var VALID_STOCK_CODE_RE = /^[0-9A-Z._-]{1,12}$/;
  var VALID_ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
  function safeJsonReviver(key, value) {
    if (key === "__proto__" || key === "constructor" || key === "prototype") return void 0;
    return value;
  }
  function parseIncomingBackupJson(rawText) {
    const parsed = JSON.parse(rawText, safeJsonReviver);
    if (parsed && parsed.kind === "notes_import") {
      const rawNotes = parsed.notes && typeof parsed.notes === "object" && !Array.isArray(parsed.notes) ? parsed.notes : {};
      const notes = {};
      for (const [k, v] of Object.entries(rawNotes)) {
        if (VALID_STOCK_CODE_RE.test(String(k).trim().toUpperCase())) notes[k] = v;
      }
      const watchlist = Array.isArray(parsed.watchlist) ? parsed.watchlist.filter((c) => VALID_STOCK_CODE_RE.test(String(c || "").trim().toUpperCase())) : [];
      return { kind: "notes_import", notes, watchlist, notesCount: Object.keys(notes).length, watchlistCount: watchlist.length };
    }
    const data = parsed && parsed.data ? parsed.data : parsed;
    if (!data || typeof data !== "object" || !Array.isArray(data.stocks) || !Array.isArray(data.transactions)) {
      throw new Error("JSON 格式不符，缺少 stocks 或 transactions 陣列");
    }
    data.stocks = data.stocks.filter((s) => s && VALID_STOCK_CODE_RE.test(String(s.code || "").trim().toUpperCase()));
    data.transactions = data.transactions.filter(
      (t) => t && VALID_STOCK_CODE_RE.test(String(t.code || "").trim().toUpperCase()) && (!t.date || VALID_ISO_DATE_RE.test(String(t.date).trim()))
    );
    return { kind: "full_json", parsed, data };
  }
  async function parseIncomingRestoreFile(file) {
    if (!file) throw new Error("未選擇檔案");
    if (Number(file.size) > MAX_RESTORE_FILE_BYTES) {
      throw new Error("檔案大小超過 15 MB 上限");
    }
    const lower = String(file.name || "").toLowerCase();
    if (lower.endsWith(".json")) {
      const text = await readFileTextSmart(file);
      return parseIncomingBackupJson(text);
    }
    if (lower.endsWith(".csv")) {
      const text = await readFileTextSmart(file);
      const rows = parseTabularText(text);
      if (!rows.length) throw new Error("CSV 檔案內容為空");
      const header = rows[0].map((c) => String(c ?? "").trim());
      const hasCode = header.some((h) => h === "股票代號" || h === "代號");
      const hasNoteCols = header.some(
        (h) => ["投資論點", "基本面展望", "目標價", "停損價", "關鍵催化劑", "主要風險", "AI財報摘要"].includes(h)
      );
      if (hasCode && hasNoteCols) {
        const { notes, watchlist } = parseNotesRowsMatrix(rows);
        return {
          kind: "notes_import",
          notes,
          watchlist,
          notesCount: Object.keys(notes).length,
          watchlistCount: watchlist.length,
          sourceName: file.name || ""
        };
      }
      const looksLikeTx = header.some((h) => h === "交易日期") && header.some((h) => ["交易類型", "成交價格", "淨現金流"].includes(h));
      if (looksLikeTx) {
        throw new Error("偵測到交易明細 CSV，請改至「持股帳務總管 → 新增交易 → 批次匯入」上傳。");
      }
      throw new Error("無法辨識 CSV 格式（支援研究筆記 CSV 還原；交易明細 CSV 請至持股頁批次匯入）");
    }
    if (/\.(xlsx|xls|ods)$/i.test(lower)) {
      const XLSX = globalThis.XLSX;
      if (typeof XLSX === "undefined") throw new Error("SheetJS 元件未載入，無法讀取試算表檔");
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", sheetRows: MAX_RESTORE_SHEET_ROWS });
      if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
        throw new Error("試算表檔案沒有工作表");
      }
      if (wb.SheetNames.length > MAX_RESTORE_SHEET_COUNT) {
        throw new Error(`試算表工作表數量超過 ${MAX_RESTORE_SHEET_COUNT} 張上限`);
      }
      for (const sName of wb.SheetNames) {
        const sheet = wb.Sheets[sName];
        if (sheet && sheet["!ref"] && XLSX.utils && typeof XLSX.utils.decode_range === "function") {
          const range = XLSX.utils.decode_range(sheet["!ref"]);
          if (range.e.c - range.s.c + 1 > MAX_RESTORE_SHEET_COLS) {
            throw new Error(`工作表「${sName}」欄數超過 ${MAX_RESTORE_SHEET_COLS} 欄上限`);
          }
        }
      }
      const notesSheetName = wb.SheetNames.find((n) => String(n).trim() === "研究筆記");
      const watchSheetName = wb.SheetNames.find((n) => String(n).trim() === "自選清單");
      if (!notesSheetName && !watchSheetName) {
        throw new Error("試算表未包含「研究筆記」或「自選清單」工作表；若欲匯入交易明細，請至持股頁「新增交易 → 批次匯入」。");
      }
      const notesRes = notesSheetName ? parseNotesRowsMatrix(XLSX.utils.sheet_to_json(wb.Sheets[notesSheetName], { header: 1, raw: true, defval: "" })) : { notes: {}, watchlist: [] };
      const extraWatch = watchSheetName ? parseWatchlistRowsMatrix(XLSX.utils.sheet_to_json(wb.Sheets[watchSheetName], { header: 1, raw: true, defval: "" })) : [];
      const watchlist = Array.from(/* @__PURE__ */ new Set([...notesRes.watchlist, ...extraWatch]));
      return {
        kind: "notes_import",
        notes: notesRes.notes,
        watchlist,
        notesCount: Object.keys(notesRes.notes).length,
        watchlistCount: watchlist.length,
        sourceName: file.name || ""
      };
    }
    throw new Error("不支援的檔案格式（支援 .json、研究筆記 .csv、.xlsx、.ods）");
  }
  function analyzeBackupRestoreDiff(incomingParsed) {
    const cur = readVaultPortfolioSummary();
    if (incomingParsed && incomingParsed.kind === "notes_import") {
      const inNotes2 = incomingParsed.notes && typeof incomingParsed.notes === "object" ? incomingParsed.notes : {};
      const inWatch2 = Array.isArray(incomingParsed.watchlist) ? incomingParsed.watchlist : [];
      const curNoteKeys = new Set(Object.keys(cur.notes || {}).map(normCode));
      const curWatchSet = new Set((cur.watchlist || []).map(normCode));
      let newNotes = 0;
      let existingNotes = 0;
      for (const k of Object.keys(inNotes2)) {
        if (curNoteKeys.has(normCode(k))) existingNotes++;
        else newNotes++;
      }
      let newWatchlist = 0;
      let existingWatchlist = 0;
      for (const c of inWatch2) {
        if (curWatchSet.has(normCode(c))) existingWatchlist++;
        else newWatchlist++;
      }
      return {
        kind: "notes_import",
        current: {
          stocks: cur.stocksCount,
          tx: cur.txCount,
          snapshots: cur.snapshotCount,
          notes: cur.notesCount,
          watchlist: cur.watchlistCount
        },
        incoming: {
          stocks: 0,
          tx: 0,
          snapshots: 0,
          notes: Object.keys(inNotes2).length,
          watchlist: inWatch2.length
        },
        diff: {
          newStocks: 0,
          existingStocks: 0,
          newTx: 0,
          duplicateTx: 0,
          newNotes,
          existingNotes,
          newWatchlist,
          existingWatchlist
        }
      };
    }
    const curData = cur.data || {};
    const inData = incomingParsed.data || incomingParsed;
    const parsedRoot = incomingParsed.parsed || incomingParsed;
    const curStockCodes = new Set((curData.stocks || []).map((s) => normCode(s.code)));
    const inStocks = Array.isArray(inData.stocks) ? inData.stocks : [];
    let newStocks = 0;
    let existingStocks = 0;
    for (const s of inStocks) {
      if (curStockCodes.has(normCode(s.code))) existingStocks++;
      else newStocks++;
    }
    const inTxs = Array.isArray(inData.transactions) ? inData.transactions : [];
    let newTx = 0;
    let duplicateTx = 0;
    for (const { isDuplicate } of classifyIncomingRecords(curData.transactions, inTxs, buildTxSignature)) {
      if (isDuplicate) duplicateTx++;
      else newTx++;
    }
    const inSnaps = Array.isArray(inData.navSnapshots) ? inData.navSnapshots : [];
    const inNotesObj = parsedRoot.notes && typeof parsedRoot.notes === "object" && !Array.isArray(parsedRoot.notes) ? parsedRoot.notes : {};
    const inNotes = Object.keys(inNotesObj).length;
    const inWatch = Array.isArray(parsedRoot.watchlist) ? parsedRoot.watchlist.length : 0;
    return {
      kind: "full_json",
      current: {
        stocks: cur.stocksCount,
        tx: cur.txCount,
        snapshots: cur.snapshotCount,
        notes: cur.notesCount,
        watchlist: cur.watchlistCount
      },
      incoming: {
        stocks: inStocks.length,
        tx: inTxs.length,
        snapshots: inSnaps.length,
        notes: inNotes,
        watchlist: inWatch
      },
      diff: {
        newStocks,
        existingStocks,
        newTx,
        duplicateTx
      }
    };
  }
  function applyBackupRestore(incomingObj, dupMode = "skip") {
    const v = getVault2();
    if (!v) throw new Error("請先解鎖金庫");
    const cur = readVaultPortfolioSummary();
    if (incomingObj && incomingObj.kind === "notes_import") {
      const inNotes = incomingObj.notes && typeof incomingObj.notes === "object" && !Array.isArray(incomingObj.notes) ? incomingObj.notes : {};
      const inWatch = Array.isArray(incomingObj.watchlist) ? incomingObj.watchlist : [];
      let mergedNotes;
      if (dupMode === "overwrite") {
        mergedNotes = { ...inNotes };
      } else {
        mergedNotes = { ...cur.notes || {} };
        for (const [rawKey, inEntry] of Object.entries(inNotes)) {
          const key = normCode(rawKey);
          if (!key || !inEntry || typeof inEntry !== "object") continue;
          const prev = mergedNotes[key] && typeof mergedNotes[key] === "object" ? mergedNotes[key] : {};
          mergedNotes[key] = { ...prev, ...inEntry };
        }
      }
      v.setItem(NOTES_KEY, JSON.stringify(mergedNotes));
      const mergedWatch = dupMode === "overwrite" ? Array.from(new Set(inWatch.map(normCode).filter(Boolean))) : Array.from(new Set([...(cur.watchlist || []).map(normCode), ...inWatch.map(normCode)].filter(Boolean)));
      v.setItem(WATCHLIST_KEY, JSON.stringify(mergedWatch));
      return {
        kind: "notes_import",
        notesCount: Object.keys(mergedNotes).length,
        watchlistCount: mergedWatch.length,
        stocksCount: cur.stocksCount,
        txCount: cur.txCount,
        dupMode
      };
    }
    const parsed = incomingObj.parsed || incomingObj;
    const inData = incomingObj.data || parsed && parsed.data || parsed;
    const basePayload = cur.payload && typeof cur.payload === "object" ? { ...cur.payload } : { version: APP_VERSION, uiPrefs: {} };
    let nextData;
    if (dupMode === "overwrite") {
      nextData = {
        ...inData,
        stocks: Array.isArray(inData.stocks) ? inData.stocks : [],
        transactions: Array.isArray(inData.transactions) ? inData.transactions : [],
        dayTrades: Array.isArray(inData.dayTrades) ? inData.dayTrades : [],
        monthlyPayments: Array.isArray(inData.monthlyPayments) ? inData.monthlyPayments : [],
        navSnapshots: Array.isArray(inData.navSnapshots) ? inData.navSnapshots : [],
        capitalFlows: Array.isArray(inData.capitalFlows) ? inData.capitalFlows : [],
        etfHoldings: inData.etfHoldings && typeof inData.etfHoldings === "object" && !Array.isArray(inData.etfHoldings) ? inData.etfHoldings : {},
        loanConfig: inData.loanConfig && typeof inData.loanConfig === "object" ? inData.loanConfig : { bankDisbursement: 0, loans: [] }
      };
    } else {
      const curData = cur.data || {};
      const stockMap = /* @__PURE__ */ new Map();
      for (const s of curData.stocks || []) stockMap.set(normCode(s.code), s);
      for (const s of inData.stocks || []) {
        const code = normCode(s.code);
        if (!stockMap.has(code)) stockMap.set(code, s);
      }
      const existingTxs = Array.isArray(curData.transactions) ? [...curData.transactions] : [];
      for (const { item: t, isDuplicate } of classifyIncomingRecords(curData.transactions, inData.transactions, buildTxSignature)) {
        if (!t || typeof t !== "object") continue;
        if (isDuplicate) {
          if (dupMode === "duplicate") {
            existingTxs.push({
              ...t,
              id: `${t.id || "tx"}_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
            });
          }
        } else {
          existingTxs.push(t);
        }
      }
      const snapMap = /* @__PURE__ */ new Map();
      for (const sn of curData.navSnapshots || []) snapMap.set(sn.date, sn);
      for (const sn of inData.navSnapshots || []) snapMap.set(sn.date, sn);
      const mergedSnaps = Array.from(snapMap.values()).sort((a, b) => a.date < b.date ? -1 : 1);
      const mergedDts = Array.isArray(curData.dayTrades) ? [...curData.dayTrades] : [];
      for (const { item: d, isDuplicate } of classifyIncomingRecords(curData.dayTrades, inData.dayTrades, buildDayTradeSignature)) {
        if (!d || typeof d !== "object") continue;
        if (isDuplicate) {
          if (dupMode === "duplicate") {
            mergedDts.push({
              ...d,
              id: `${d.id || "dt"}_copy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`
            });
          }
        } else {
          mergedDts.push(d);
        }
      }
      const curLoanCfg = curData.loanConfig && typeof curData.loanConfig === "object" ? curData.loanConfig : { bankDisbursement: 0, loans: [] };
      const inLoanCfg = inData.loanConfig && typeof inData.loanConfig === "object" ? inData.loanConfig : { bankDisbursement: 0, loans: [] };
      const mergedLoans = Array.isArray(curLoanCfg.loans) ? [...curLoanCfg.loans] : [];
      for (const { item: l, isDuplicate } of classifyIncomingRecords(curLoanCfg.loans, inLoanCfg.loans, buildLoanSignature)) {
        if (!l || typeof l !== "object" || isDuplicate) continue;
        mergedLoans.push(l);
      }
      const mergedPayments = Array.isArray(curData.monthlyPayments) ? [...curData.monthlyPayments] : [];
      for (const { item: m, isDuplicate } of classifyIncomingRecords(curData.monthlyPayments, inData.monthlyPayments, buildMonthlyPaymentSignature)) {
        if (!m || typeof m !== "object" || isDuplicate) continue;
        mergedPayments.push(m);
      }
      const mergedFlows = Array.isArray(curData.capitalFlows) ? [...curData.capitalFlows] : [];
      for (const { item: c, isDuplicate } of classifyIncomingRecords(curData.capitalFlows, inData.capitalFlows, buildCapitalFlowSignature)) {
        if (!c || typeof c !== "object" || isDuplicate) continue;
        mergedFlows.push(c);
      }
      const curEtf = curData.etfHoldings && typeof curData.etfHoldings === "object" && !Array.isArray(curData.etfHoldings) ? curData.etfHoldings : {};
      const inEtf = inData.etfHoldings && typeof inData.etfHoldings === "object" && !Array.isArray(inData.etfHoldings) ? inData.etfHoldings : {};
      nextData = {
        ...curData,
        stocks: Array.from(stockMap.values()),
        transactions: existingTxs,
        navSnapshots: mergedSnaps,
        dayTrades: mergedDts,
        monthlyPayments: mergedPayments,
        capitalFlows: mergedFlows,
        etfHoldings: { ...curEtf, ...inEtf },
        loanConfig: {
          ...inLoanCfg,
          ...curLoanCfg,
          bankDisbursement: curLoanCfg.bankDisbursement || inLoanCfg.bankDisbursement || 0,
          loans: mergedLoans
        }
      };
    }
    v.setItem(
      PORTFOLIO_KEY,
      JSON.stringify({
        ...basePayload,
        version: APP_VERSION,
        savedAt: (/* @__PURE__ */ new Date()).toISOString(),
        data: nextData
      })
    );
    if (parsed.notes && typeof parsed.notes === "object" && !Array.isArray(parsed.notes)) {
      const mergedNotes = dupMode === "overwrite" ? parsed.notes : { ...cur.notes, ...parsed.notes };
      v.setItem(NOTES_KEY, JSON.stringify(mergedNotes));
    }
    if (parsed.manualFinancials && typeof parsed.manualFinancials === "object" && !Array.isArray(parsed.manualFinancials)) {
      const mergedFin = dupMode === "overwrite" ? parsed.manualFinancials : { ...cur.manualFinancials, ...parsed.manualFinancials };
      v.setItem(MANUAL_FIN_KEY, JSON.stringify(mergedFin));
    }
    if (Array.isArray(parsed.watchlist) && parsed.watchlist.length > 0) {
      const mergedWatch = dupMode === "overwrite" ? parsed.watchlist : Array.from(/* @__PURE__ */ new Set([...cur.watchlist, ...parsed.watchlist]));
      v.setItem(WATCHLIST_KEY, JSON.stringify(mergedWatch));
    }
    return {
      kind: "full_json",
      stocksCount: nextData.stocks.length,
      txCount: nextData.transactions.length,
      dupMode
    };
  }
  function clearVaultPortfolioHistory(scopes = {}) {
    const v = getVault2();
    if (!v) throw new Error("請先解鎖金庫");
    const cur = readVaultPortfolioSummary();
    const basePayload = cur.payload && typeof cur.payload === "object" ? { ...cur.payload } : { version: APP_VERSION, uiPrefs: {} };
    const nextData = { ...cur.data || {} };
    const cleared = [];
    if (scopes.stocksAndTx) {
      nextData.stocks = [];
      nextData.transactions = [];
      cleared.push("股票庫存與買賣配息明細");
    }
    if (scopes.snapshots) {
      nextData.navSnapshots = [];
      delete nextData.histFillMeta;
      try {
        v.removeItem("tw_stock_hist_price_cache_v1");
      } catch (_) {
      }
      cleared.push("淨值快照與歷史股價快取");
    }
    if (scopes.dayTrades) {
      nextData.dayTrades = [];
      cleared.push("當沖戰績紀錄");
    }
    if (scopes.loansAndFlows) {
      nextData.loanConfig = { bankDisbursement: 0, loans: [] };
      nextData.monthlyPayments = [];
      nextData.capitalFlows = [];
      cleared.push("借款帳本／繳款／資金進出");
    }
    v.setItem(
      PORTFOLIO_KEY,
      JSON.stringify({
        ...basePayload,
        version: APP_VERSION,
        savedAt: (/* @__PURE__ */ new Date()).toISOString(),
        data: nextData
      })
    );
    return cleared;
  }

  // src/dock/settings_modals.js
  function showDockToast(msg, type = "info") {
    let container = document.getElementById("toastContainer");
    if (!container) {
      container = document.createElement("div");
      container.id = "toastContainer";
      container.className = "fixed right-5 z-[100] flex flex-col gap-2 max-w-sm pointer-events-none";
      document.body.appendChild(container);
    }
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
  function buildModalsHtml() {
    return `
    <!-- 1. 備份 / 匯出 Modal -->
    <div id="twDockBackupModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">備份 / 匯出</h3>
            <p class="dock-modal-sub">統一管理加密整包備份（.vault.enc）、明文跨平台匯出與差異還原</p>
          </div>
          <button type="button" data-dock-close="twDockBackupModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="dock-safe-badge">🔒 純本機加密處理，所有備份與匯出皆不會上傳至任何伺服器</div>

          <div id="twDockBackupSummaryBox" class="dock-info-grid"></div>

          <!-- 區塊 1：加密整包備份（.vault.enc） -->
          <div class="dock-section-card dock-enc-card space-y-3">
            <div class="dock-section-head">
              <div class="font-semibold dock-card-heading">1. 加密整包備份（.vault.enc，含 API 金鑰與全部設定）</div>
              <span id="twDockAutoSyncBadge" class="dock-status-pill is-idle">未啟用自動同步</span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button id="twDockBtnExportEnc" type="button" class="dock-btn dock-btn-primary">⬇ 一鍵下載 .vault.enc</button>
              <button id="twDockBtnBindAutoBackup" type="button" class="dock-btn dock-btn-secondary">🔗 綁定自動同步檔</button>
              <button id="twDockBtnReauthAutoBackup" type="button" class="dock-btn dock-btn-amber hidden">🔐 重新授權並立即同步</button>
              <button id="twDockBtnSyncAutoBackupNow" type="button" class="dock-btn dock-btn-secondary hidden">🔄 立即同步</button>
              <button id="twDockBtnUnbindAutoBackup" type="button" class="dock-btn dock-btn-ghost hidden">停用同步</button>
            </div>

            <div id="twDockEncConfirmMsg" class="hidden dock-inline-msg is-ok"></div>
            <div id="twDockSyncPathHint" class="dock-field-hint">可綁定本機或雲端同步資料夾（NAS / 雲端硬碟）的 .vault.enc 檔，資料異動即自動加密寫入。</div>

            <details class="dock-details">
              <summary>⚙ 備份提醒條件（天數／未備份異動筆數／不提醒）</summary>
              <div class="space-y-2.5 pt-1">
                <div class="flex flex-wrap items-end gap-2.5">
                  <div class="w-28">
                    <label class="dock-field-label" for="twDockPrefRemindDays">超過幾天提醒</label>
                    <input id="twDockPrefRemindDays" type="number" min="1" max="365" value="7" class="dock-input font-mono" />
                  </div>
                  <div class="w-28">
                    <label class="dock-field-label" for="twDockPrefRemindChanges">累積幾筆異動提醒</label>
                    <input id="twDockPrefRemindChanges" type="number" min="1" max="500" value="10" class="dock-input font-mono" />
                  </div>
                  <button id="twDockBtnSaveBackupPrefs" type="button" class="dock-btn dock-btn-secondary">儲存提醒條件</button>
                </div>
                <label class="dock-check-inline">
                  <input id="twDockPrefRemindDisabled" type="checkbox" />
                  <span>不提醒（停用逾期未備份提醒）</span>
                </label>
                <div id="twDockPrefRemindWarnBox" class="hidden dock-remind-warn-box">
                  <div class="dock-remind-warn-title">⚠ 風險警告：停用逾期未備份提醒</div>
                  <p class="dock-remind-warn-text">本工具為純本機加密架構，無任何雲端備份伺服器。停用後，若清除瀏覽器快取、重灌系統或更換裝置，尚未匯出之帳務、研究筆記與 API 金鑰將<strong>永久遺失且無法復原</strong>（若已綁定自動同步但瀏覽器權限失效，仍會保留重新授權提示）。</p>
                  <label class="dock-remind-warn-ack">
                    <input id="twDockPrefRemindDisableAck" type="checkbox" />
                    <span>我已了解資料遺失風險並自負責任，同意停用備份提醒</span>
                  </label>
                </div>
              </div>
            </details>

            <details class="dock-details">
              <summary>ⓘ .vault.enc 加密備份 vs. 明文跨平台匯出差在哪？</summary>
              <div class="dock-compare-table-wrap mt-2">
                <table class="dock-compare-table">
                  <thead>
                    <tr>
                      <th>比較項目</th>
                      <th>.vault.enc（加密整包）</th>
                      <th>明文跨平台匯出（JSON/試算表/CSV/MD）</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>加密</strong></td>
                      <td>AES-256-GCM 加密，需主密碼或救援金鑰才能解密</td>
                      <td>無加密（明文檔案），請避免公開上傳</td>
                    </tr>
                    <tr>
                      <td><strong>涵蓋內容</strong></td>
                      <td>最完整：含所有 API 金鑰、帳務、筆記、自選與金庫設定</td>
                      <td>不含 API 金鑰與金庫設定；依所選範圍輸出帳務／筆記／自選</td>
                    </tr>
                    <tr>
                      <td><strong>還原方式</strong></td>
                      <td>首次進入或「金庫管理」匯入 .vault.enc 直接整包解鎖</td>
                      <td>下方「還原備份」匯回 JSON / 筆記 / 自選；交易 CSV 至持股頁批次匯入</td>
                    </tr>
                    <tr>
                      <td><strong>適用情境</strong></td>
                      <td>日常自動同步、換電腦搬家、重裝瀏覽器前封存</td>
                      <td>Excel / Numbers / LibreOffice 查閱分析、Obsidian / Notion 歸檔</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </div>

          <!-- 區塊 2：明文跨平台匯出（不含 API 金鑰） -->
          <div class="dock-section-card space-y-3">
            <div class="dock-section-head">
              <div class="font-semibold dock-card-heading">2. 明文跨平台匯出（不含 API 金鑰）</div>
              <span class="dock-field-hint">不含暫存快取與敏感金鑰</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label class="dock-field-label" for="twDockExportScope">匯出範圍</label>
                <select id="twDockExportScope" class="dock-input">
                  <option value="all">全部資料（含筆記與自選）</option>
                  <option value="codes">指定標的代號</option>
                  <option value="date">指定日期區間</option>
                </select>
              </div>
              <div id="twDockExportCodesWrap" class="hidden sm:col-span-2">
                <label class="dock-field-label" for="twDockExportCodes">標的代號（空白或逗號分隔）</label>
                <input id="twDockExportCodes" type="text" placeholder="例如：2330, 0050" class="dock-input font-mono uppercase" />
              </div>
              <div id="twDockExportDateWrap" class="hidden sm:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label class="dock-field-label" for="twDockExportFrom">起始日期</label>
                  <input id="twDockExportFrom" type="date" class="dock-input font-mono" />
                </div>
                <div>
                  <label class="dock-field-label" for="twDockExportTo">結束日期</label>
                  <input id="twDockExportTo" type="date" class="dock-input font-mono" />
                </div>
              </div>
            </div>

            <label class="dock-check-inline">
              <input id="twDockExportPerStockSheets" type="checkbox" checked />
              <span>同時為每檔個股建立獨立交易分頁（適用 .xlsx / .ods）</span>
            </label>

            <div class="dock-export-grid">
              <button id="twDockBtnExportJson" type="button" class="dock-export-btn is-primary">
                <span>⬇ 匯出 JSON 備份</span>
                <span class="dock-export-btn-sub">完整明文結構（twstock_full_v2），可差異還原</span>
              </button>
              <button id="twDockBtnExportXlsx" type="button" class="dock-export-btn">
                <span>📊 匯出 Excel (.xlsx)</span>
                <span class="dock-export-btn-sub">總覽／持股／22欄交易／筆記／自選（免跳頁）</span>
              </button>
              <button id="twDockBtnExportOds" type="button" class="dock-export-btn">
                <span>📑 匯出 ODS (.ods)</span>
                <span class="dock-export-btn-sub">跨 OS：Numbers / LibreOffice / Google Sheets</span>
              </button>
              <button id="twDockBtnExportMd" type="button" class="dock-export-btn">
                <span>📝 匯出 Markdown (.md)</span>
                <span class="dock-export-btn-sub">跨平台筆記／報告（純閱讀歸檔，唯讀）</span>
              </button>
              <button id="twDockBtnExportCsv" type="button" class="dock-export-btn">
                <span>📄 匯出交易 CSV (UTF-8 BOM)</span>
                <span class="dock-export-btn-sub">22 欄範本對齊，供持股頁批次匯入</span>
              </button>
              <button id="twDockBtnExportNotesCsv" type="button" class="dock-export-btn">
                <span>🗒 匯出研究筆記 CSV (UTF-8 BOM)</span>
                <span class="dock-export-btn-sub">11 欄結構，可於下方直接匯回合併</span>
              </button>
            </div>
          </div>

          <!-- 區塊 3：還原備份（先比對差異再確認） -->
          <div class="dock-section-card space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="font-semibold dock-card-heading">3. 還原備份（先比對差異再確認）</div>
                <div class="dock-field-hint">支援完整 .json 備份、研究筆記 .csv、或本系統匯出之 .xlsx/.ods（筆記與自選）</div>
              </div>
              <label class="dock-btn dock-btn-secondary cursor-pointer">
                ⬆ 選擇備份 / 筆記檔
                <input id="twDockInputRestoreJson" type="file" accept=".json,.csv,.xlsx,.ods" class="hidden" />
              </label>
            </div>
            <div id="twDockRestorePreview" class="hidden space-y-3">
              <div id="twDockRestoreDiffText" class="dock-field-hint"></div>
              <div id="twDockDupModeRow" class="flex flex-wrap items-center gap-3 text-xs">
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="skip" checked />
                  <span>略過重複交易（預設）</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="duplicate" />
                  <span>建立副本合併</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="overwrite" />
                  <span>整包覆蓋目前帳務</span>
                </label>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button id="twDockBtnBackupBeforeRestore" type="button" class="dock-btn dock-btn-secondary">⬇ 先下載目前完整 JSON 備份</button>
                <div class="flex items-center gap-2">
                  <button id="twDockBtnCancelRestore" type="button" class="dock-btn dock-btn-ghost">取消</button>
                  <button id="twDockBtnConfirmRestore" type="button" class="dock-btn dock-btn-amber">確認還原</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. 風格 Modal -->
    <div id="twDockStyleModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">風格與顯示偏好</h3>
            <p class="dock-modal-sub">即時預覽並同步至本機所有分頁（純非敏感視覺設定）</p>
          </div>
          <button type="button" data-dock-close="twDockStyleModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="space-y-2">
            <label class="dock-field-label">整頁佈景主題</label>
            <div class="grid grid-cols-2 gap-2.5">
              <button type="button" data-style-theme="dark" class="dock-choice-card">
                <span class="font-semibold">深色模式</span>
                <span class="dock-field-hint">低眩光夜間看盤</span>
              </button>
              <button type="button" data-style-theme="light" class="dock-choice-card">
                <span class="font-semibold">淺色模式</span>
                <span class="dock-field-hint">高對比日間閱讀</span>
              </button>
            </div>
          </div>

          <div class="space-y-2">
            <label class="dock-field-label">漲跌色制</label>
            <div class="grid grid-cols-2 gap-2.5">
              <button type="button" data-style-color="tw" class="dock-choice-card">
                <span class="font-semibold">台股慣例</span>
                <span class="dock-field-hint">紅漲 / 綠跌</span>
              </button>
              <button type="button" data-style-color="intl" class="dock-choice-card">
                <span class="font-semibold">國際慣例</span>
                <span class="dock-field-hint">綠漲 / 紅跌</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="dock-field-label">介面密度</label>
              <select id="twDockStyleDensity" class="dock-input">
                <option value="compact">緊湊</option>
                <option value="comfortable">標準（預設）</option>
                <option value="spacious">寬鬆</option>
              </select>
            </div>
            <div>
              <label class="dock-field-label">全域字級比例</label>
              <select id="twDockStyleFontScale" class="dock-input">
                <option value="sm">偏小 (94%)</option>
                <option value="md">標準（預設）</option>
                <option value="lg">偏大 (108%)</option>
              </select>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-800 dock-divider">
            <span class="dock-field-hint">已自動儲存至 localStorage</span>
            <button id="twDockBtnResetStyle" type="button" class="dock-btn dock-btn-secondary">↺ 一鍵恢復預設</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 3. 清除與重置 Modal -->
    <div id="twDockClearResetModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">清除與重置</h3>
            <p class="dock-modal-sub">區分「清除歷史交易紀錄」與「完整重置所有個人資料」</p>
          </div>
          <button type="button" data-dock-close="twDockClearResetModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="dock-section-card space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-semibold dock-card-heading">1. 清除歷史交易紀錄（保留金庫密碼與 API 金鑰）</div>
              <button id="twDockBtnBackupBeforeClear" type="button" class="dock-btn dock-btn-secondary">⬇ 先匯出 JSON 備份</button>
            </div>
            <div id="twDockClearCounts" class="dock-field-hint">--</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label class="dock-check-row"><input id="twDockChkClearStocks" type="checkbox" checked /><span>股票庫存與買賣配息明細</span></label>
              <label class="dock-check-row"><input id="twDockChkClearSnaps" type="checkbox" checked /><span>歷史淨值快照與股價快取</span></label>
              <label class="dock-check-row"><input id="twDockChkClearDt" type="checkbox" /><span>當沖戰績紀錄</span></label>
              <label class="dock-check-row"><input id="twDockChkClearLoans" type="checkbox" /><span>借款帳本／繳款／資金進出</span></label>
            </div>
            <div class="flex justify-end">
              <button id="twDockBtnDoClear" type="button" class="dock-btn dock-btn-amber">清除勾選紀錄</button>
            </div>
          </div>

          <div class="dock-section-card dock-danger-card space-y-3">
            <div class="font-semibold text-rose-400">2. 完整重置系統（不可復原）</div>
            <p class="dock-field-hint">
              將清空瀏覽器內的：<strong>加密金庫主密碼、緊急救援金鑰、全部 API 金鑰、歷史交易紀錄、研究筆記、自選清單與所有偏好暫存</strong>。不會刪除您硬碟上已匯出的 <span class="font-mono">.vault.enc</span> / <span class="font-mono">.json</span> 備份檔。
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <input id="twDockHardResetConfirm" type="text" autocomplete="off" placeholder="請輸入 RESET 以解鎖重置按鈕" class="dock-input font-mono flex-1" />
              <button id="twDockBtnHardReset" type="button" disabled class="dock-btn dock-btn-danger">完整重置並回首頁</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. 登出 Modal -->
    <div id="twDockLogoutModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">登出 / 鎖定工作階段</h3>
            <p class="dock-modal-sub">請選擇僅上鎖或完整清除本次工作階段暫存</p>
          </div>
          <button type="button" data-dock-close="twDockLogoutModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div id="twDockLogoutSummary" class="dock-info-grid"></div>
          <div id="twDockLogoutWarn" class="hidden rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1"></div>

          <div class="grid grid-cols-1 gap-2">
            <label class="dock-check-row is-radio">
              <input type="radio" name="twDockLogoutMode" value="lock_only" checked />
              <div>
                <div class="font-semibold">僅上鎖金庫（留在本頁）</div>
                <div class="dock-field-hint">清除記憶體金鑰並顯示解鎖遮罩，保留此頁狀態。</div>
              </div>
            </label>
            <label class="dock-check-row is-radio">
              <input type="radio" name="twDockLogoutMode" value="full_logout" />
              <div>
                <div class="font-semibold">完整登出（清暫存並跳回首頁）</div>
                <div class="dock-field-hint">上鎖金庫、清除 sessionStorage 暫存與自動同步授權快取，並返回首頁（加密帳本仍保留）。</div>
              </div>
            </label>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 dock-divider">
            <button id="twDockBtnBackupAndLogout" type="button" class="dock-btn dock-btn-secondary">⬇ 先備份再執行</button>
            <div class="flex items-center gap-2">
              <button type="button" data-dock-close="twDockLogoutModal" class="dock-btn dock-btn-ghost">取消</button>
              <button id="twDockBtnConfirmLogout" type="button" class="dock-btn dock-btn-danger">確認執行</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
  }
  function createSettingsModals({ rootPrefix = "", getPageHooks = () => ({}) } = {}) {
    let mounted = false;
    let pendingRestoreObj = null;
    function ensureMounted() {
      if (mounted || typeof document === "undefined" || !document.body) return;
      mounted = true;
      const wrap = document.createElement("div");
      wrap.id = "twDockModalsRoot";
      wrap.innerHTML = buildModalsHtml();
      document.body.appendChild(wrap);
      bindEvents();
    }
    function closeModal(id) {
      document.getElementById(id)?.classList.add("hidden");
    }
    function closeAllModals() {
      ["twDockBackupModal", "twDockStyleModal", "twDockClearResetModal", "twDockLogoutModal"].forEach(closeModal);
    }
    function setInlineEncMsg(text, tone = "ok") {
      const el = document.getElementById("twDockEncConfirmMsg");
      if (!el) return;
      if (!text) {
        el.classList.add("hidden");
        el.textContent = "";
        return;
      }
      el.className = `dock-inline-msg ${tone === "err" ? "is-err" : tone === "warn" ? "is-warn" : "is-ok"}`;
      el.textContent = text;
    }
    function syncDockRemindControls() {
      const disChk = document.getElementById("twDockPrefRemindDisabled");
      const ackChk = document.getElementById("twDockPrefRemindDisableAck");
      const warnBox = document.getElementById("twDockPrefRemindWarnBox");
      const daysInp = document.getElementById("twDockPrefRemindDays");
      const chgInp = document.getElementById("twDockPrefRemindChanges");
      const saveBtn = document.getElementById("twDockBtnSaveBackupPrefs");
      const disabled = Boolean(disChk && disChk.checked);
      const acked = Boolean(ackChk && ackChk.checked);
      if (daysInp) daysInp.disabled = disabled;
      if (chgInp) chgInp.disabled = disabled;
      if (warnBox) warnBox.classList.toggle("hidden", !disabled);
      if (saveBtn) saveBtn.disabled = disabled && !acked;
    }
    function refreshBackupModal() {
      const v = globalThis.TWStockVault;
      const st = v && typeof v.getStatus === "function" ? v.getStatus() : {};
      const bkpStatus = v && typeof v.getBackupStatus === "function" ? v.getBackupStatus() : {};
      const unlocked = Boolean(st.unlocked || v && typeof v.isUnlocked === "function" && v.isUnlocked());
      const hasFileApi = bkpStatus.hasFileApi !== void 0 ? Boolean(bkpStatus.hasFileApi) : st.hasFileApi !== void 0 ? Boolean(st.hasFileApi) : typeof globalThis.showSaveFilePicker === "function";
      const pf = readVaultPortfolioSummary();
      const box = document.getElementById("twDockBackupSummaryBox");
      if (box) {
        const lastTxt = bkpStatus.lastBackupAt ? new Date(bkpStatus.lastBackupAt).toLocaleString("zh-TW") : "尚未匯出備份";
        const dirty = Number(bkpStatus.dirtyCount) || 0;
        const remindDisabled2 = Boolean(bkpStatus.remindDisabled);
        box.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">最近備份時間</div>
          <div class="dock-info-val">${escapeHtml(lastTxt)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未備份異動</div>
          <div class="dock-info-val font-mono ${dirty > 0 ? "text-amber-400" : "text-emerald-400"}">${dirty} 筆${remindDisabled2 ? '<span class="dock-field-hint">（已停用逾期提醒）</span>' : ""}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">帳務筆數摘要</div>
          <div class="dock-info-val font-mono">${pf.stocksCount} 檔 / ${pf.txCount} 筆</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">快照 / 筆記 / 自選</div>
          <div class="dock-info-val font-mono">${pf.snapshotCount} / ${pf.notesCount} / ${pf.watchlistCount}</div>
        </div>
      `;
      }
      const isDemo = Boolean(bkpStatus.isDemo || globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
      const safeBadge = document.querySelector("#twDockBackupModal .dock-safe-badge");
      if (safeBadge) {
        if (isDemo) {
          safeBadge.classList.add("is-demo-warn");
          safeBadge.textContent = "⚠ 目前為公開示範環境（明文暫存於分頁 sessionStorage，關閉分頁即清除），請勿匯入真實個人帳務";
        } else {
          safeBadge.classList.remove("is-demo-warn");
          safeBadge.textContent = "🔒 純本機加密處理，所有備份與匯出皆不會上傳至任何伺服器";
        }
      }
      const restoreInp = document.getElementById("twDockInputRestoreJson");
      const restoreLbl = restoreInp ? restoreInp.closest("label") : null;
      if (restoreInp) restoreInp.disabled = isDemo;
      if (restoreLbl) {
        restoreLbl.classList.toggle("opacity-50", isDemo);
        restoreLbl.classList.toggle("pointer-events-none", isDemo);
        restoreLbl.title = isDemo ? "線上示範環境停用備份還原，避免誤上傳真實個人帳務" : "";
      }
      const encBtn = document.getElementById("twDockBtnExportEnc");
      if (encBtn) encBtn.disabled = isDemo || !unlocked || typeof v?.exportEncryptedBackup !== "function";
      const autoEnabled = Boolean(bkpStatus.autoBackupEnabled);
      const needsPerm = Boolean(bkpStatus.autoBackupNeedsPerm);
      const badge = document.getElementById("twDockAutoSyncBadge");
      if (badge) {
        if (autoEnabled && needsPerm) {
          badge.className = "dock-status-pill is-warn";
          badge.textContent = "⚠ 自動同步待重新授權";
        } else if (autoEnabled) {
          badge.className = "dock-status-pill is-ok";
          badge.textContent = "● 自動同步啟用中";
        } else {
          badge.className = "dock-status-pill is-idle";
          badge.textContent = "未啟用自動同步";
        }
      }
      const bindBtn = document.getElementById("twDockBtnBindAutoBackup");
      if (bindBtn) {
        bindBtn.textContent = autoEnabled ? "🔗 更換綁定檔" : "🔗 綁定自動同步檔";
        bindBtn.disabled = isDemo || !unlocked || !hasFileApi || typeof v?.bindAutoBackupFile !== "function";
        bindBtn.title = isDemo ? "線上示範環境已停用自動同步綁定" : hasFileApi ? "選擇本機或雲端同步資料夾內的 .vault.enc 檔" : "此瀏覽器不支援直接覆寫檔案，請使用一鍵下載 .vault.enc";
      }
      const reauthBtn = document.getElementById("twDockBtnReauthAutoBackup");
      if (reauthBtn) {
        reauthBtn.classList.toggle("hidden", isDemo || !(autoEnabled && needsPerm));
        reauthBtn.disabled = isDemo || !unlocked || typeof v?.reauthAutoBackup !== "function";
      }
      const syncNowBtn = document.getElementById("twDockBtnSyncAutoBackupNow");
      if (syncNowBtn) {
        syncNowBtn.classList.toggle("hidden", isDemo || !autoEnabled);
        syncNowBtn.disabled = isDemo || !unlocked || typeof v?.syncAutoBackupNow !== "function";
      }
      const unbindBtn = document.getElementById("twDockBtnUnbindAutoBackup");
      if (unbindBtn) {
        unbindBtn.classList.toggle("hidden", isDemo || !autoEnabled);
        unbindBtn.disabled = isDemo || !unlocked || typeof v?.unbindAutoBackup !== "function";
      }
      const hint = document.getElementById("twDockSyncPathHint");
      if (hint) {
        if (isDemo) {
          hint.textContent = "線上示範環境已停用 .vault.enc 加密備份、自動同步與備份提醒（下載離線正式版後即可使用完整加密備份）。";
        } else if (autoEnabled) {
          const errSuffix = bkpStatus.autoBackupLastErr ? ` — ${bkpStatus.autoBackupLastErr}` : "";
          hint.textContent = `目前自動同步目標檔：${bkpStatus.autoBackupFileName || ".vault.enc"}${needsPerm ? "（待重新授權）" : "（同步中）"}${errSuffix}`;
        } else if (!hasFileApi) {
          hint.textContent = "目前瀏覽器不支援直接覆寫檔案（例如 Firefox / Safari），請改用「一鍵下載 .vault.enc」手動備份，安全等級相同。";
        } else {
          hint.textContent = "可綁定本機或雲端同步資料夾（NAS / 雲端硬碟）的 .vault.enc 檔，核心資料異動即自動加密寫入。";
        }
      }
      const daysInp = document.getElementById("twDockPrefRemindDays");
      if (daysInp && bkpStatus.remindDays) daysInp.value = String(bkpStatus.remindDays);
      const chgInp = document.getElementById("twDockPrefRemindChanges");
      if (chgInp && bkpStatus.remindChanges) chgInp.value = String(bkpStatus.remindChanges);
      const disChk = document.getElementById("twDockPrefRemindDisabled");
      const ackChk = document.getElementById("twDockPrefRemindDisableAck");
      const remindDisabled = Boolean(bkpStatus.remindDisabled);
      if (disChk) disChk.checked = remindDisabled;
      if (ackChk) ackChk.checked = remindDisabled;
      if (isDemo) {
        if (disChk) disChk.disabled = true;
        if (ackChk) ackChk.disabled = true;
        if (daysInp) daysInp.disabled = true;
        if (chgInp) chgInp.disabled = true;
        const savePrefsBtn = document.getElementById("twDockBtnSaveBackupPrefs");
        if (savePrefsBtn) savePrefsBtn.disabled = true;
      } else {
        if (disChk) disChk.disabled = false;
        if (ackChk) ackChk.disabled = false;
        syncDockRemindControls();
      }
    }
    function refreshStyleModal() {
      const prefs = getUiPrefs();
      document.querySelectorAll("[data-style-theme]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.styleTheme === prefs.theme);
      });
      document.querySelectorAll("[data-style-color]").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.styleColor === prefs.colorScheme);
      });
      const dens = document.getElementById("twDockStyleDensity");
      if (dens) dens.value = prefs.density;
      const fsc = document.getElementById("twDockStyleFontScale");
      if (fsc) fsc.value = prefs.fontScale;
    }
    function refreshClearResetModal() {
      const pf = readVaultPortfolioSummary();
      const el = document.getElementById("twDockClearCounts");
      if (el) {
        el.textContent = pf.unlocked ? `目前帳上：${pf.stocksCount} 檔標的、${pf.txCount} 筆明細、${pf.snapshotCount} 筆快照、${pf.dayTradeCount} 筆當沖、${pf.loanCount} 筆借款／${pf.paymentCount} 筆繳款／${pf.flowCount} 筆資金進出` : "金庫尚未解鎖，解鎖後可清除歷史交易紀錄；完整重置仍可執行。";
      }
      const clearBtn = document.getElementById("twDockBtnDoClear");
      if (clearBtn) clearBtn.disabled = !pf.unlocked;
      const rstInp = document.getElementById("twDockHardResetConfirm");
      if (rstInp) rstInp.value = "";
      const rstBtn = document.getElementById("twDockBtnHardReset");
      if (rstBtn) rstBtn.disabled = true;
    }
    function collectSessionRisk() {
      const v = globalThis.TWStockVault;
      const st = v && typeof v.getStatus === "function" ? v.getStatus() : {};
      const bkp = v && typeof v.getBackupStatus === "function" ? v.getBackupStatus() : {};
      const hooks = getPageHooks();
      const pageStatus = typeof hooks.getSessionStatus === "function" ? hooks.getSessionStatus() || {} : {};
      const draftCount = Number(pageStatus.draftCount) || 0;
      const runningTasks = Array.isArray(pageStatus.runningTasks) ? pageStatus.runningTasks : [];
      const dirtyCount = Number(bkp.dirtyCount) || 0;
      return {
        nsId: st.nsId || "--",
        unlocked: Boolean(st.unlocked),
        dirtyCount,
        draftCount,
        runningTasks,
        hasRisk: dirtyCount > 0 || draftCount > 0 || runningTasks.length > 0
      };
    }
    function refreshLogoutModal() {
      const risk = collectSessionRisk();
      const sumEl = document.getElementById("twDockLogoutSummary");
      if (sumEl) {
        sumEl.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">金庫命名空間</div>
          <div class="dock-info-val font-mono">${escapeHtml(risk.nsId)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未備份異動</div>
          <div class="dock-info-val font-mono ${risk.dirtyCount > 0 ? "text-amber-400" : "text-emerald-400"}">${risk.dirtyCount} 筆</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未存檔草稿</div>
          <div class="dock-info-val font-mono ${risk.draftCount > 0 ? "text-amber-400" : ""}">${risk.draftCount} 項</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">進行中任務</div>
          <div class="dock-info-val ${risk.runningTasks.length > 0 ? "text-amber-400" : ""}">${risk.runningTasks.length > 0 ? escapeHtml(risk.runningTasks.join("、")) : "無"}</div>
        </div>
      `;
      }
      const warnEl = document.getElementById("twDockLogoutWarn");
      const confirmBtn = document.getElementById("twDockBtnConfirmLogout");
      const bkpBtn = document.getElementById("twDockBtnBackupAndLogout");
      if (warnEl) {
        if (risk.hasRisk) {
          const parts = [];
          if (risk.dirtyCount > 0) parts.push(`尚有 ${risk.dirtyCount} 筆未備份異動`);
          if (risk.draftCount > 0) parts.push(`本頁有 ${risk.draftCount} 項未送出草稿`);
          if (risk.runningTasks.length > 0) parts.push(`正在執行：${risk.runningTasks.join("、")}`);
          warnEl.innerHTML = `<strong>⚠ 離開前提醒：</strong>${escapeHtml(parts.join("；"))}。建議先備份再登出／上鎖。`;
          warnEl.classList.remove("hidden");
        } else {
          warnEl.classList.add("hidden");
        }
      }
      if (confirmBtn) confirmBtn.textContent = risk.hasRisk ? "仍要執行" : "確認執行";
      if (bkpBtn) bkpBtn.classList.toggle("hidden", !risk.unlocked);
    }
    function openBackupModal() {
      ensureMounted();
      pendingRestoreObj = null;
      setInlineEncMsg("");
      document.getElementById("twDockRestorePreview")?.classList.add("hidden");
      refreshBackupModal();
      document.getElementById("twDockBackupModal")?.classList.remove("hidden");
    }
    function openStyleModal() {
      ensureMounted();
      refreshStyleModal();
      document.getElementById("twDockStyleModal")?.classList.remove("hidden");
    }
    function openClearResetModal() {
      ensureMounted();
      refreshClearResetModal();
      document.getElementById("twDockClearResetModal")?.classList.remove("hidden");
    }
    function openLogoutModal() {
      ensureMounted();
      refreshLogoutModal();
      document.getElementById("twDockLogoutModal")?.classList.remove("hidden");
    }
    function readExportOpts() {
      const scope = document.getElementById("twDockExportScope")?.value || "all";
      const perStockChk = document.getElementById("twDockExportPerStockSheets");
      return {
        scope,
        codes: document.getElementById("twDockExportCodes")?.value || "",
        fromDate: document.getElementById("twDockExportFrom")?.value || "",
        toDate: document.getElementById("twDockExportTo")?.value || "",
        includePerStockSheets: perStockChk ? Boolean(perStockChk.checked) : true
      };
    }
    async function executeLogoutChoice() {
      const v = globalThis.TWStockVault;
      const mode = document.querySelector('input[name="twDockLogoutMode"]:checked')?.value || "lock_only";
      closeModal("twDockLogoutModal");
      if (!v) return;
      if (mode === "full_logout" && typeof v.completeLogout === "function") {
        await v.completeLogout(`${rootPrefix}index.html`);
      } else {
        await v.lock("已手動立即上鎖");
      }
    }
    function bindEvents() {
      document.querySelectorAll("[data-dock-close]").forEach((btn) => {
        btn.addEventListener("click", () => closeModal(btn.dataset.dockClose));
      });
      ["twDockBackupModal", "twDockStyleModal", "twDockClearResetModal", "twDockLogoutModal"].forEach((id) => {
        const el = document.getElementById(id);
        if (el) {
          el.addEventListener("click", (e) => {
            if (e.target === el) closeModal(id);
          });
        }
      });
      document.getElementById("twDockBtnExportEnc")?.addEventListener("click", async () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.exportEncryptedBackup !== "function") {
          showDockToast("加密備份模組尚未就緒", "error");
          return;
        }
        try {
          const res = await v.exportEncryptedBackup();
          const fname = res && res.filename ? res.filename : ".vault.enc";
          setInlineEncMsg(`✓ 已下載加密備份檔：${fname}（含 API 金鑰與全部設定）`, "ok");
          refreshBackupModal();
          showDockToast(`已下載加密備份檔 ${fname}`, "success");
        } catch (err) {
          setInlineEncMsg(`匯出失敗：${err.message}`, "err");
          showDockToast(`加密備份失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnBindAutoBackup")?.addEventListener("click", async () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.bindAutoBackupFile !== "function") return;
        try {
          const res = await v.bindAutoBackupFile();
          if (res && res.ok) {
            setInlineEncMsg(`✓ ${res.message || "已綁定自動同步備份檔"}`, "ok");
            showDockToast(res.message || "已綁定自動同步備份檔", "success");
          } else if (res && !res.cancelled && res.message) {
            setInlineEncMsg(res.message, "warn");
            showDockToast(res.message, "warn");
          }
          refreshBackupModal();
        } catch (err) {
          setInlineEncMsg(`綁定失敗：${err.message}`, "err");
          showDockToast(`綁定失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnReauthAutoBackup")?.addEventListener("click", async () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.reauthAutoBackup !== "function") return;
        try {
          const res = await v.reauthAutoBackup();
          const ok = Boolean(res && res.ok);
          const msg = res && res.message || (ok ? "已完成授權並立即同步" : "尚未取得檔案寫入授權");
          setInlineEncMsg(ok ? `✓ ${msg}` : msg, ok ? "ok" : "warn");
          refreshBackupModal();
          showDockToast(msg, ok ? "success" : "warn");
        } catch (err) {
          setInlineEncMsg(`授權失敗：${err.message}`, "err");
          showDockToast(`授權失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnSyncAutoBackupNow")?.addEventListener("click", async () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.syncAutoBackupNow !== "function") return;
        try {
          const res = await v.syncAutoBackupNow();
          const ok = Boolean(res && res.ok);
          const msg = res && res.message || (ok ? "已完成自動同步" : "等待重新授權寫入自動同步檔");
          setInlineEncMsg(ok ? `✓ ${msg}` : msg, ok ? "ok" : "warn");
          refreshBackupModal();
          showDockToast(msg, ok ? "success" : "warn");
        } catch (err) {
          setInlineEncMsg(`同步失敗：${err.message}`, "err");
          showDockToast(`同步失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnUnbindAutoBackup")?.addEventListener("click", async () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.unbindAutoBackup !== "function") return;
        try {
          await v.unbindAutoBackup();
          setInlineEncMsg("已停用自動同步備份（您仍可隨時一鍵下載 .vault.enc）。", "warn");
          refreshBackupModal();
          showDockToast("已停用自動同步備份", "info");
        } catch (err) {
          showDockToast(`停用失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockPrefRemindDisabled")?.addEventListener("change", () => {
        const ackChk = document.getElementById("twDockPrefRemindDisableAck");
        if (ackChk) ackChk.checked = false;
        syncDockRemindControls();
      });
      document.getElementById("twDockPrefRemindDisableAck")?.addEventListener("change", () => {
        syncDockRemindControls();
      });
      document.getElementById("twDockBtnSaveBackupPrefs")?.addEventListener("click", () => {
        const v = globalThis.TWStockVault;
        if (!v || typeof v.saveBackupPrefs !== "function") return;
        const disChk = document.getElementById("twDockPrefRemindDisabled");
        const ackChk = document.getElementById("twDockPrefRemindDisableAck");
        const remindDisabled = Boolean(disChk && disChk.checked);
        const ackDisableWarn = Boolean(ackChk && ackChk.checked);
        if (remindDisabled && !ackDisableWarn) {
          showDockToast("請先閱讀並勾選同意資料遺失風險警告後再儲存", "warn");
          return;
        }
        const remindDays = remindDisabled ? void 0 : Math.max(1, Number(document.getElementById("twDockPrefRemindDays")?.value) || 7);
        const remindChanges = remindDisabled ? void 0 : Math.max(1, Number(document.getElementById("twDockPrefRemindChanges")?.value) || 10);
        try {
          const saved = v.saveBackupPrefs({ remindDays, remindChanges, remindDisabled, ackDisableWarn });
          refreshBackupModal();
          if (saved && saved.remindDisabled) {
            showDockToast("已停用逾期未備份提醒（仍保留自動同步權限失效提示）", "warn");
          } else {
            const d = saved && saved.remindDays ? saved.remindDays : remindDays;
            const c = saved && saved.remindChanges ? saved.remindChanges : remindChanges;
            showDockToast(`已儲存提醒條件：超過 ${d} 天或累積 ${c} 筆異動`, "success");
          }
        } catch (err) {
          showDockToast(`儲存失敗：${err.message}`, "error");
        }
      });
      if (globalThis.TWStockVault && typeof globalThis.TWStockVault.onMetaChange === "function") {
        globalThis.TWStockVault.onMetaChange(() => {
          if (!document.getElementById("twDockBackupModal")?.classList.contains("hidden")) {
            refreshBackupModal();
          }
        });
      }
      document.getElementById("twDockExportScope")?.addEventListener("change", (e) => {
        const val = e.target.value;
        document.getElementById("twDockExportCodesWrap")?.classList.toggle("hidden", val !== "codes");
        document.getElementById("twDockExportDateWrap")?.classList.toggle("hidden", val !== "date");
      });
      document.getElementById("twDockBtnExportJson")?.addEventListener("click", () => {
        try {
          const res = exportVaultJsonBackup(readExportOpts());
          refreshBackupModal();
          showDockToast(`已匯出 JSON 備份（${res.stocksCount} 檔 / ${res.txCount} 筆，不含 API 金鑰）`, "success");
        } catch (err) {
          showDockToast(`匯出失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnExportXlsx")?.addEventListener("click", () => {
        try {
          const res = exportVaultSpreadsheet("xlsx", readExportOpts());
          showDockToast(`已匯出 Excel 活頁簿（${res?.filename || ".xlsx"}，${res?.sheetCount ? `${res.sheetCount} 張工作表` : "含總覽與明細"}）`, "success");
        } catch (err) {
          showDockToast(`匯出 Excel 失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnExportOds")?.addEventListener("click", () => {
        try {
          const res = exportVaultSpreadsheet("ods", readExportOpts());
          showDockToast(`已匯出 ODS 試算表（${res?.filename || ".ods"}，${res?.sheetCount ? `${res.sheetCount} 張工作表` : "跨 OS 通用"}）`, "success");
        } catch (err) {
          showDockToast(`匯出 ODS 失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnExportMd")?.addEventListener("click", () => {
        try {
          const res = exportVaultMarkdownReport(readExportOpts());
          showDockToast(`已匯出 Markdown 報告（${res?.filename || ".md"}，純閱讀歸檔）`, "success");
        } catch (err) {
          showDockToast(`匯出 Markdown 失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnExportCsv")?.addEventListener("click", () => {
        try {
          const res = exportVaultTransactionsCsv(readExportOpts());
          showDockToast(`已匯出交易明細 CSV（${res.txCount} 筆，UTF-8 BOM）`, "success");
        } catch (err) {
          showDockToast(`匯出失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnExportNotesCsv")?.addEventListener("click", () => {
        try {
          const res = exportVaultNotesCsv(readExportOpts());
          showDockToast(`已匯出研究筆記 CSV（${res?.notesCount ?? 0} 筆，UTF-8 BOM）`, "success");
        } catch (err) {
          showDockToast(`匯出研究筆記失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockInputRestoreJson")?.addEventListener("change", async (e) => {
        const f = e.target.files && e.target.files[0];
        if (!f) return;
        try {
          const incoming = await parseIncomingRestoreFile(f);
          const diff = analyzeBackupRestoreDiff(incoming.kind === "notes_import" ? incoming : incoming.parsed || incoming);
          pendingRestoreObj = incoming;
          const diffEl = document.getElementById("twDockRestoreDiffText");
          const dupRow = document.getElementById("twDockDupModeRow");
          if (incoming.kind === "notes_import") {
            if (dupRow) dupRow.classList.add("hidden");
            const curNotes = diff.current?.notes ?? 0;
            const curWl = diff.current?.watchlist ?? 0;
            const inNotes = diff.incoming?.notes ?? Object.keys(incoming.notes || {}).length;
            const inWl = diff.incoming?.watchlist ?? (Array.isArray(incoming.watchlist) ? incoming.watchlist.length : 0);
            const newNotes = diff.diff?.newNotes ?? inNotes;
            const existingNotes = diff.diff?.existingNotes ?? 0;
            const newWl = diff.diff?.newWatchlist ?? inWl;
            const existingWl = diff.diff?.existingWatchlist ?? 0;
            if (diffEl) {
              diffEl.innerHTML = `檔案：<strong>${escapeHtml(f.name)}</strong>（研究筆記／自選清單匯入）<br />目前本機：${curNotes} 筆研究筆記 / ${curWl} 檔自選清單<br />匯入檔含：${inNotes} 筆研究筆記 / ${inWl} 檔自選清單<br />預估差異：<span class="text-emerald-400 font-semibold">新增 ${newNotes} 筆筆記</span>（既有 ${existingNotes} 筆將合併更新）、<span class="text-emerald-400 font-semibold">新增 ${newWl} 檔自選</span>（既有 ${existingWl} 檔保留）`;
            }
          } else {
            if (dupRow) dupRow.classList.remove("hidden");
            if (diffEl) {
              diffEl.innerHTML = `檔案：<strong>${escapeHtml(f.name)}</strong>（完整 JSON 備份）<br />目前帳上：${diff.current.stocks} 檔 / ${diff.current.tx} 筆交易 / ${diff.current.snapshots} 筆快照 / ${diff.current.notes} 筆筆記<br />備份檔含：${diff.incoming.stocks} 檔 / ${diff.incoming.tx} 筆交易 / ${diff.incoming.snapshots} 筆快照 / ${diff.incoming.notes} 筆筆記<br />預估差異：<span class="text-emerald-400 font-semibold">新增 ${diff.diff.newTx} 筆交易</span>、<span class="text-amber-400 font-semibold">重複 ${diff.diff.duplicateTx} 筆交易</span>（新標的 ${diff.diff.newStocks} 檔／既有 ${diff.diff.existingStocks} 檔）`;
            }
          }
          document.getElementById("twDockRestorePreview")?.classList.remove("hidden");
        } catch (err) {
          pendingRestoreObj = null;
          showDockToast(`讀取備份檔失敗：${err.message}`, "error");
        }
        e.target.value = "";
      });
      document.getElementById("twDockBtnBackupBeforeRestore")?.addEventListener("click", () => {
        try {
          exportVaultJsonBackup({ scope: "all" });
          showDockToast("已下載目前完整 JSON 備份（還原前安全備份）", "success");
        } catch (err) {
          showDockToast(`備份失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnCancelRestore")?.addEventListener("click", () => {
        pendingRestoreObj = null;
        document.getElementById("twDockRestorePreview")?.classList.add("hidden");
      });
      document.getElementById("twDockBtnConfirmRestore")?.addEventListener("click", () => {
        if (!pendingRestoreObj) return;
        const isNotesImport = pendingRestoreObj.kind === "notes_import";
        const dupMode = document.querySelector('input[name="twDockDupMode"]:checked')?.value || "skip";
        try {
          const res = applyBackupRestore(pendingRestoreObj, dupMode);
          pendingRestoreObj = null;
          document.getElementById("twDockRestorePreview")?.classList.add("hidden");
          refreshBackupModal();
          const hooks = getPageHooks();
          if (typeof hooks.onPortfolioRestored === "function") hooks.onPortfolioRestored(res);
          if (isNotesImport) {
            showDockToast(`已匯入研究筆記／自選清單（共 ${res.notesCount ?? 0} 筆筆記 / ${res.watchlistCount ?? 0} 檔自選）`, "success");
          } else {
            showDockToast(`還原完成（共 ${res.stocksCount} 檔 / ${res.txCount} 筆交易）`, "success");
          }
        } catch (err) {
          showDockToast(`還原失敗：${err.message}`, "error");
        }
      });
      document.querySelectorAll("[data-style-theme]").forEach((btn) => {
        btn.addEventListener("click", () => {
          saveUiPrefs({ theme: btn.dataset.styleTheme });
          refreshStyleModal();
        });
      });
      document.querySelectorAll("[data-style-color]").forEach((btn) => {
        btn.addEventListener("click", () => {
          saveUiPrefs({ colorScheme: btn.dataset.styleColor });
          refreshStyleModal();
        });
      });
      document.getElementById("twDockStyleDensity")?.addEventListener("change", (e) => {
        saveUiPrefs({ density: e.target.value });
        refreshStyleModal();
      });
      document.getElementById("twDockStyleFontScale")?.addEventListener("change", (e) => {
        saveUiPrefs({ fontScale: e.target.value });
        refreshStyleModal();
      });
      document.getElementById("twDockBtnResetStyle")?.addEventListener("click", () => {
        resetUiPrefs();
        refreshStyleModal();
        showDockToast("已恢復預設風格設定", "info");
      });
      onUiPrefsChange(() => {
        if (!document.getElementById("twDockStyleModal")?.classList.contains("hidden")) {
          refreshStyleModal();
        }
      });
      document.getElementById("twDockBtnBackupBeforeClear")?.addEventListener("click", () => {
        try {
          exportVaultJsonBackup({ scope: "all" });
          showDockToast("已先下載完整 JSON 備份", "success");
        } catch (err) {
          showDockToast(`備份失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnDoClear")?.addEventListener("click", () => {
        const scopes = {
          stocksAndTx: Boolean(document.getElementById("twDockChkClearStocks")?.checked),
          snapshots: Boolean(document.getElementById("twDockChkClearSnaps")?.checked),
          dayTrades: Boolean(document.getElementById("twDockChkClearDt")?.checked),
          loansAndFlows: Boolean(document.getElementById("twDockChkClearLoans")?.checked)
        };
        if (!Object.values(scopes).some(Boolean)) {
          showDockToast("請至少勾選一項要清除的紀錄", "warn");
          return;
        }
        try {
          const hooks = getPageHooks();
          const cleared = typeof hooks.clearPortfolioHistory === "function" ? hooks.clearPortfolioHistory(scopes) : clearVaultPortfolioHistory(scopes);
          refreshClearResetModal();
          showDockToast(`已清除：${(cleared || []).join("、")}`, "success");
        } catch (err) {
          showDockToast(`清除失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockHardResetConfirm")?.addEventListener("input", (e) => {
        const ok = String(e.target.value || "").trim() === "RESET";
        const btn = document.getElementById("twDockBtnHardReset");
        if (btn) btn.disabled = !ok;
      });
      document.getElementById("twDockBtnHardReset")?.addEventListener("click", async () => {
        const inp = document.getElementById("twDockHardResetConfirm");
        if (!inp || inp.value.trim() !== "RESET") return;
        const v = globalThis.TWStockVault;
        closeAllModals();
        if (v && typeof v.hardResetAll === "function") {
          await v.hardResetAll();
        }
        globalThis.location.href = `${rootPrefix}index.html`;
      });
      document.getElementById("twDockBtnBackupAndLogout")?.addEventListener("click", async () => {
        try {
          exportVaultJsonBackup({ scope: "all" });
          showDockToast("已完成備份下載，正在執行登出／上鎖...", "success");
          await executeLogoutChoice();
        } catch (err) {
          showDockToast(`備份失敗：${err.message}`, "error");
        }
      });
      document.getElementById("twDockBtnConfirmLogout")?.addEventListener("click", executeLogoutChoice);
    }
    return {
      openBackupModal,
      openStyleModal,
      openClearResetModal,
      openLogoutModal,
      closeAllModals,
      showDockToast
    };
  }

  // src/dock/index.js
  function detectRootPrefix() {
    if (typeof document === "undefined") return "";
    const meta = document.querySelector('meta[name="twstock-vault-root"]');
    const val = meta ? String(meta.getAttribute("content") || "").trim() : "";
    if (!val) return "";
    return val.endsWith("/") ? val : `${val}/`;
  }
  function resolveHrefWithRoot(href, rootPrefix) {
    const raw = String(href || "").trim();
    if (!raw || /^(?:https?:|mailto:|#)/i.test(raw)) return raw;
    if (raw.startsWith("../") || raw.startsWith("./") || raw.startsWith("/")) return raw;
    return `${rootPrefix}${raw}`;
  }
  function getCurrentPathNorm() {
    try {
      return String(globalThis.location.pathname || "").replace(/\\/g, "/").toLowerCase();
    } catch (_) {
      return "";
    }
  }
  var SETTINGS_MENU_ITEMS = [
    { key: "backup", label: "備份 / 匯出", icon: "backup", danger: false },
    { key: "vault", label: "資安金庫", icon: "vault", danger: false },
    { key: "ai", label: "金鑰與 AI 設定", icon: "key", danger: false },
    { key: "style", label: "風格", icon: "palette", danger: false },
    { key: "update", label: "檢查更新", icon: "update", danger: false },
    { key: "reset", label: "清除與重置", icon: "trash", danger: false },
    { type: "divider" },
    { key: "logout", label: "登出", icon: "logout", danger: true }
  ];
  function createFloatingDock() {
    const rootPrefix = detectRootPrefix();
    let pageHooks = {};
    let submenuOpen = false;
    let closeTimer = null;
    let resizeObserver = null;
    let activeDockKey = "";
    let dockNavEl = null;
    let dockIndicatorEl = null;
    let submenuEl = null;
    let settingsBtnEl = null;
    let keyModalCtrl = null;
    let modalsCtrl = null;
    let updateCtrl = null;
    let dockItemsList = [];
    function getPageHooks() {
      return pageHooks;
    }
    function ensureModals() {
      if (!modalsCtrl) {
        modalsCtrl = createSettingsModals({ rootPrefix, getPageHooks });
      }
      if (!updateCtrl) {
        updateCtrl = createUpdateController({
          showToast: modalsCtrl.showDockToast
        });
      }
      if (!keyModalCtrl) {
        keyModalCtrl = createSharedKeyModal({
          updateKeyStatusDot: () => {
            if (typeof pageHooks.updateKeyStatusDot === "function") pageHooks.updateKeyStatusDot();
          },
          refreshActiveAiView: () => {
            if (typeof pageHooks.onAiConfigSaved === "function") pageHooks.onAiConfigSaved();
          },
          showToast: modalsCtrl.showDockToast
        });
      }
    }
    function buildDockItems() {
      const curPath = getCurrentPathNorm();
      const core = [
        {
          id: "home",
          label: "首頁",
          href: `${rootPrefix}index.html`,
          icon: "home",
          active: curPath.endsWith("/index.html") || curPath === "/"
        },
        {
          id: "portfolio",
          label: "持股帳務總管",
          href: `${rootPrefix}stock.html`,
          icon: "portfolio",
          active: curPath.endsWith("/stock.html")
        },
        {
          id: "analysis",
          label: "AI看盤分析",
          href: `${rootPrefix}analysis.html`,
          icon: "analysis",
          active: curPath.endsWith("/analysis.html")
        }
      ];
      const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
      const pluginItems = reg && typeof reg.getRegistered === "function" ? (reg.getRegistered("dockItems") || []).filter((item) => item && item.href) : [];
      const mappedPlugins = pluginItems.map((item) => {
        const resolved = resolveHrefWithRoot(item.href, rootPrefix);
        const safe = sanitizeSafeHref(resolved);
        if (!safe.href) return null;
        const matchHint = String(item.matchPath || item.href || "").toLowerCase();
        return {
          id: item.id,
          label: item.label || item.id,
          href: safe.href,
          isExternal: safe.isExternal,
          icon: item.icon || "radar",
          active: !safe.isExternal && Boolean(matchHint && curPath.endsWith(matchHint.replace(/^\.\.\//, "/").replace(/^\/?/, "/")))
        };
      }).filter(Boolean);
      const settingsItem = {
        id: "settings",
        label: "設定",
        icon: "settings",
        isSettings: true,
        active: false
      };
      const list = [...core, ...mappedPlugins, settingsItem];
      const foundActive = list.find((i) => i.active);
      activeDockKey = foundActive ? foundActive.id : "portfolio";
      return list;
    }
    function syncDockHeightVar() {
      if (!dockNavEl || typeof document === "undefined") return;
      const rect = dockNavEl.getBoundingClientRect();
      if (rect.height > 0) {
        document.documentElement.style.setProperty("--dock-height", `${Math.ceil(rect.height)}px`);
      }
    }
    function positionIndicator(targetEl) {
      if (!dockIndicatorEl || !dockNavEl) return;
      const el = targetEl || dockNavEl.querySelector(".dock-item.is-active") || dockNavEl.querySelector(".dock-item");
      if (!el) return;
      const left = el.offsetLeft;
      const width = el.offsetWidth;
      if (width <= 0) return;
      dockIndicatorEl.style.width = `${width}px`;
      dockIndicatorEl.style.transform = `translateX(${left}px)`;
      dockIndicatorEl.classList.add("is-ready");
    }
    function positionSubmenu() {
      if (!submenuEl || !settingsBtnEl || !dockNavEl) return;
      const btnRect = settingsBtnEl.getBoundingClientRect();
      const dockRect = dockNavEl.getBoundingClientRect();
      const menuWidth = submenuEl.offsetWidth || 260;
      let left = btnRect.left + btnRect.width / 2 - menuWidth / 2;
      const minLeft = 12;
      const maxLeft = Math.max(minLeft, window.innerWidth - menuWidth - 12);
      left = Math.min(Math.max(left, minLeft), maxLeft);
      const bottom = Math.max(12, window.innerHeight - dockRect.top + 10);
      submenuEl.style.left = `${Math.round(left)}px`;
      submenuEl.style.bottom = `${Math.round(bottom)}px`;
    }
    function cancelCloseTimer() {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
    }
    function scheduleCloseSubmenu() {
      cancelCloseTimer();
      closeTimer = setTimeout(() => {
        closeSubmenu();
      }, 120);
    }
    function openSubmenu() {
      cancelCloseTimer();
      if (!submenuEl || !settingsBtnEl) return;
      submenuOpen = true;
      submenuEl.classList.remove("hidden");
      settingsBtnEl.setAttribute("aria-expanded", "true");
      settingsBtnEl.classList.add("is-menu-open");
      positionSubmenu();
      positionIndicator(settingsBtnEl);
    }
    function closeSubmenu() {
      cancelCloseTimer();
      submenuOpen = false;
      if (submenuEl) submenuEl.classList.add("hidden");
      if (settingsBtnEl) {
        settingsBtnEl.setAttribute("aria-expanded", "false");
        settingsBtnEl.classList.remove("is-menu-open");
      }
      positionIndicator();
    }
    function closeAllOpenModals() {
      if (modalsCtrl) modalsCtrl.closeAllModals();
      if (updateCtrl) updateCtrl.closeUpdateModal();
      document.getElementById("keyConfigModal")?.classList.add("hidden");
      globalThis.TWStockVault?.closeManagerModal?.();
    }
    function openSettings(actionKey) {
      closeSubmenu();
      ensureModals();
      closeAllOpenModals();
      if (actionKey === "backup") {
        modalsCtrl.openBackupModal();
      } else if (actionKey === "vault") {
        globalThis.TWStockVault?.openManagerModal();
      } else if (actionKey === "ai") {
        keyModalCtrl.openKeyConfigModal();
      } else if (actionKey === "style") {
        modalsCtrl.openStyleModal();
      } else if (actionKey === "update") {
        updateCtrl.openUpdateModal({ forceCheck: true });
      } else if (actionKey === "reset") {
        modalsCtrl.openClearResetModal();
      } else if (actionKey === "logout") {
        modalsCtrl.openLogoutModal();
      }
    }
    function renderDock() {
      if (typeof document === "undefined" || !document.body) return;
      document.body.classList.add("has-floating-dock");
      dockItemsList = buildDockItems();
      const existingDock = document.getElementById("twFloatingDock");
      if (existingDock) existingDock.remove();
      const existingMenu = document.getElementById("twDockSettingsMenu");
      if (existingMenu) existingMenu.remove();
      dockNavEl = document.createElement("nav");
      dockNavEl.id = "twFloatingDock";
      dockNavEl.className = "floating-dock";
      dockNavEl.setAttribute("aria-label", "主導覽列");
      const itemsHtml = dockItemsList.map((item, idx) => {
        const iconHtml = getDockIconSvg(item.icon);
        const activeCls = item.active ? " is-active" : "";
        const shortcutHint = `Alt+${idx + 1}`;
        if (item.isSettings) {
          return `<button type="button" id="twDockBtnSettings" class="dock-item${activeCls}" data-dock-key="${escapeHtml(item.id)}" aria-haspopup="menu" aria-expanded="false" title="${escapeHtml(item.label)} (${shortcutHint})">${iconHtml}<span class="dock-item-label">${escapeHtml(item.label)}</span></button>`;
        }
        const safe = sanitizeSafeHref(item.href);
        if (!safe.href) return "";
        const linkAttrs = safe.isExternal ? 'target="_blank" rel="noopener noreferrer"' : 'rel="opener"';
        return `<a href="${escapeHtml(safe.href)}" ${linkAttrs} class="dock-item${activeCls}" data-dock-key="${escapeHtml(item.id)}" title="${escapeHtml(item.label)} (${shortcutHint})">${iconHtml}<span class="dock-item-label">${escapeHtml(item.label)}</span></a>`;
      }).join("");
      dockNavEl.innerHTML = `<span class="dock-indicator" aria-hidden="true"></span>${itemsHtml}`;
      submenuEl = document.createElement("div");
      submenuEl.id = "twDockSettingsMenu";
      submenuEl.className = "dock-submenu hidden";
      submenuEl.setAttribute("role", "menu");
      submenuEl.innerHTML = '<div class="dock-submenu-bridge" aria-hidden="true"></div><div class="dock-submenu-panel">' + SETTINGS_MENU_ITEMS.map((entry) => {
        if (entry.type === "divider") {
          return '<div class="dock-submenu-divider" role="separator"></div>';
        }
        const dangerCls = entry.danger ? " is-danger" : "";
        return `<button type="button" role="menuitem" class="dock-submenu-item${dangerCls}" data-dock-settings-action="${escapeHtml(entry.key)}">${getDockIconSvg(entry.icon, "dock-submenu-icon")}<span>${escapeHtml(entry.label)}</span></button>`;
      }).join("") + "</div>";
      document.body.appendChild(dockNavEl);
      document.body.appendChild(submenuEl);
      dockIndicatorEl = dockNavEl.querySelector(".dock-indicator");
      settingsBtnEl = dockNavEl.querySelector("#twDockBtnSettings");
      bindDockEvents();
      observeDockSizes();
      syncDockHeightVar();
      requestAnimationFrame(() => {
        syncDockHeightVar();
        positionIndicator();
      });
    }
    function observeDockSizes() {
      if (resizeObserver) {
        resizeObserver.disconnect();
        resizeObserver = null;
      }
      if (typeof ResizeObserver === "function" && dockNavEl) {
        resizeObserver = new ResizeObserver(() => {
          syncDockHeightVar();
          positionIndicator(submenuOpen ? settingsBtnEl : void 0);
          if (submenuOpen) positionSubmenu();
        });
        resizeObserver.observe(dockNavEl);
        dockNavEl.querySelectorAll(".dock-item").forEach((el) => resizeObserver.observe(el));
      }
    }
    function bindDockEvents() {
      const items = dockNavEl.querySelectorAll(".dock-item");
      items.forEach((el) => {
        el.addEventListener("mouseenter", () => {
          if (el === settingsBtnEl) {
            openSubmenu();
          } else {
            positionIndicator(el);
          }
        });
        el.addEventListener("focus", () => {
          positionIndicator(el);
        });
      });
      dockNavEl.addEventListener("mouseleave", () => {
        if (submenuOpen) {
          scheduleCloseSubmenu();
        } else {
          positionIndicator();
        }
      });
      if (settingsBtnEl) {
        settingsBtnEl.addEventListener("click", (e) => {
          e.stopPropagation();
          if (submenuOpen) closeSubmenu();
          else openSubmenu();
        });
      }
      submenuEl.addEventListener("mouseenter", cancelCloseTimer);
      submenuEl.addEventListener("mouseleave", scheduleCloseSubmenu);
      submenuEl.querySelectorAll("[data-dock-settings-action]").forEach((btn) => {
        btn.addEventListener("click", (e) => {
          e.stopPropagation();
          openSettings(btn.dataset.dockSettingsAction);
        });
      });
      dockNavEl.addEventListener("keydown", (e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        const list = Array.from(dockNavEl.querySelectorAll(".dock-item"));
        const curIdx = list.indexOf(document.activeElement);
        if (curIdx < 0) return;
        e.preventDefault();
        const nextIdx = e.key === "ArrowRight" ? (curIdx + 1) % list.length : (curIdx - 1 + list.length) % list.length;
        list[nextIdx].focus();
      });
    }
    function bindGlobalListeners() {
      document.addEventListener("click", (e) => {
        if (!submenuOpen) return;
        if (submenuEl && submenuEl.contains(e.target)) return;
        if (settingsBtnEl && settingsBtnEl.contains(e.target)) return;
        closeSubmenu();
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          if (submenuOpen) closeSubmenu();
          closeAllOpenModals();
          return;
        }
        if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
          const num = parseInt(e.key, 10);
          if (num >= 1 && num <= dockItemsList.length) {
            e.preventDefault();
            const item = dockItemsList[num - 1];
            if (!item) return;
            if (item.isSettings) {
              if (submenuOpen) closeSubmenu();
              else openSubmenu();
            } else if (item.href) {
              const safe = sanitizeSafeHref(item.href);
              if (!safe.href) return;
              if (safe.isExternal) {
                globalThis.open(safe.href, "_blank", "noopener,noreferrer");
              } else {
                globalThis.location.href = safe.href;
              }
            }
          }
        }
      });
      window.addEventListener("resize", () => {
        syncDockHeightVar();
        positionIndicator(submenuOpen ? settingsBtnEl : void 0);
        if (submenuOpen) positionSubmenu();
      });
      if (document.fonts && typeof document.fonts.ready?.then === "function") {
        document.fonts.ready.then(() => {
          syncDockHeightVar();
          positionIndicator();
        });
      }
      onUiPrefsChange(() => {
        syncDockHeightVar();
        positionIndicator(submenuOpen ? settingsBtnEl : void 0);
        if (submenuOpen) positionSubmenu();
      });
      const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
      if (reg && typeof reg.onChange === "function") {
        reg.onChange((slot) => {
          if (slot === "dockItems") renderDock();
        });
      }
    }
    function handleUrlOpenSettings() {
      try {
        const params = new URLSearchParams(globalThis.location.search);
        const target = (params.get("openSettings") || "").trim().toLowerCase();
        if (!target) return;
        const run = () => openSettings(target);
        const v = globalThis.TWStockVault;
        if (v && typeof v.isUnlocked === "function" && !v.isUnlocked()) {
          if (typeof v.onUnlock === "function") {
            let fired = false;
            v.onUnlock(() => {
              if (fired) return;
              fired = true;
              setTimeout(run, 80);
            });
          }
        } else {
          setTimeout(run, 80);
        }
      } catch (_) {
      }
    }
    function init() {
      applyUiPrefsToDocument(getUiPrefs());
      ensureModals();
      renderDock();
      bindGlobalListeners();
      handleUrlOpenSettings();
      const curPath = getCurrentPathNorm();
      const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
      if (!isDemoMode && (curPath.endsWith("/stock.html") || curPath.endsWith("/analysis.html"))) {
        updateCtrl.startAutoCheck();
      }
    }
    return {
      init,
      registerPageHooks(nextHooks = {}) {
        pageHooks = { ...pageHooks, ...nextHooks || {} };
      },
      openSettings,
      openSubmenu,
      closeSubmenu,
      refreshIndicator: () => positionIndicator()
    };
  }
  var dockInstance = createFloatingDock();
  globalThis.TWStock = globalThis.TWStock || {};
  globalThis.TWStock.Dock = {
    registerPageHooks: dockInstance.registerPageHooks,
    openSettings: dockInstance.openSettings,
    openSubmenu: dockInstance.openSubmenu,
    closeSubmenu: dockInstance.closeSubmenu,
    refreshIndicator: dockInstance.refreshIndicator
  };
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", dockInstance.init);
    } else {
      dockInstance.init();
    }
  }
})();
