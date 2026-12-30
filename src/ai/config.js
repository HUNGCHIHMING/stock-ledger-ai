export const AI_CONFIG_KEY = 'tw_stock_ai_config_v1';
export const NOTES_STORAGE_KEY = 'tw_stock_analysis_notes_v1';

export function sanitizeApiKey(raw) {
  let s = String(raw ?? '')
    .replace(/[\uFEFF\u200B-\u200D]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!s) return '';
  s = s
    .replace(/^export\s+/i, '')
    .replace(/^(?:GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY|CLAUDE_API_KEY|API_KEY|FINMIND_TOKEN|KEY)\s*=\s*/i, '')
    .replace(/^Authorization\s*:\s*Bearer\s+/i, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'")) || (s.startsWith('`') && s.endsWith('`'))) {
    s = s.slice(1, -1).trim();
  }
  s = s.replace(/\s+/g, '');
  if (/^•{2,}/.test(s)) return '';
  return s;
}

export const AI_PROVIDER_LABELS = {
  gemini: 'Google Gemini',
  claude: 'Anthropic Claude',
  openai: 'OpenAI',
  ollama: '本機 Ollama',
};

export function detectApiKeyProvider(rawKey) {
  const clean = sanitizeApiKey(rawKey);
  if (!clean) return null;
  if (/^(?:AIza[0-9A-Za-z_-]{16,}|AQ\.[0-9A-Za-z_.-]{16,})$/.test(clean)) return 'gemini';
  if (/^sk-ant-[0-9A-Za-z_-]{8,}$/.test(clean)) return 'claude';
  if (/^sk-(?!ant-)[0-9A-Za-z_-]{16,}$/.test(clean)) return 'openai';
  return null;
}

export const PRESET_MODELS = {
  gemini: [],
  claude: [],
  openai: [],
  ollama: [],
};

export function getVault() {
  return globalThis.TWStockVault && globalThis.TWStockVault.isUnlocked()
    ? globalThis.TWStockVault
    : null;
}

export function readStoreRaw(key) {
  const v = getVault();
  if (v) return v.getItem(key);
  return null;
}

export function writeStoreRaw(key, val, opts) {
  const v = getVault();
  if (!v) {
    throw new Error('加密金庫尚未解鎖，拒絕寫入敏感設定');
  }
  if (opts !== undefined) v.setItem(key, val, opts);
  else v.setItem(key, val);
}

// 金鑰讀取優先順序：僅限加密金庫 (Vault) 與工作階段記憶體區（已廢止 config.local.js / TWStockConfig 明文回退）
export function getEffectiveConfig() {
  let ls = {};
  try {
    const raw = readStoreRaw(AI_CONFIG_KEY);
    if (raw) ls = JSON.parse(raw) || {};
  } catch (_) {}
  const provider = ls.provider || 'gemini';
  const sessionOnly = Boolean(ls.sessionOnlyKeys);
  const v = getVault();
  const sessSec = (v && v.getSessionSecret('ai_keys')) || {};

  const savedApiKeys = ls.apiKeys && typeof ls.apiKeys === 'object' ? { ...ls.apiKeys } : {};
  // 向下相容舊版單一 apiKey 結構：僅遷移至當下紀錄的供應商，不污染其他供應商
  const legacyProv = ls.provider || 'gemini';
  if (savedApiKeys[legacyProv] === undefined && typeof ls.apiKey === 'string' && ls.apiKey.trim()) {
    savedApiKeys[legacyProv] = ls.apiKey.trim();
  }

  const geminiMem = sessSec.gemini || '';
  const claudeMem = sessSec.claude || '';
  const openaiMem = sessSec.openai || '';
  const fmMem = sessSec.finmindToken || '';

  const geminiKey = sessionOnly
    ? geminiMem || ''
    : geminiMem || (savedApiKeys.gemini !== undefined && savedApiKeys.gemini !== '' ? savedApiKeys.gemini : '') || '';
  const claudeKey = sessionOnly
    ? claudeMem || ''
    : claudeMem || (savedApiKeys.claude !== undefined && savedApiKeys.claude !== '' ? savedApiKeys.claude : '') || '';
  const openaiKey = sessionOnly
    ? openaiMem || ''
    : openaiMem || (savedApiKeys.openai !== undefined && savedApiKeys.openai !== '' ? savedApiKeys.openai : '') || '';
  const apiKeys = {
    gemini: sanitizeApiKey(geminiKey),
    claude: sanitizeApiKey(claudeKey),
    openai: sanitizeApiKey(openaiKey),
  };
  const activeApiKey = provider === 'ollama' ? '' : apiKeys[provider] || '';

  const savedModels = ls.models && typeof ls.models === 'object' ? { ...ls.models } : {};
  if (savedModels[legacyProv] === undefined && typeof ls.model === 'string' && ls.model.trim()) {
    savedModels[legacyProv] = ls.model.trim();
  }
  const cachedMap = ls.cachedModels && typeof ls.cachedModels === 'object' ? ls.cachedModels : {};
  const firstCached = (p) => (Array.isArray(cachedMap[p]) && cachedMap[p][0] ? String(cachedMap[p][0]).trim() : '');
  const models = {
    gemini: savedModels.gemini || firstCached('gemini'),
    claude: savedModels.claude || firstCached('claude'),
    openai: savedModels.openai || firstCached('openai'),
    ollama: savedModels.ollama || firstCached('ollama'),
  };
  const activeModel = models[provider] || ls.model || '';

  const savedEndpoints = ls.endpoints && typeof ls.endpoints === 'object' ? { ...ls.endpoints } : {};
  if (savedEndpoints[legacyProv] === undefined && typeof ls.endpoint === 'string' && ls.endpoint.trim()) {
    savedEndpoints[legacyProv] = ls.endpoint.trim();
  }
  const endpoints = {
    openai: savedEndpoints.openai !== undefined ? savedEndpoints.openai : '',
    ollama: savedEndpoints.ollama !== undefined ? savedEndpoints.ollama : '',
  };
  const activeEndpoint = provider === 'gemini' || provider === 'claude' ? '' : (endpoints[provider] || '');

  const resolveSource = (p) => {
    if (p === 'ollama') return 'ollama';
    const memVal = p === 'gemini' ? geminiMem : p === 'claude' ? claudeMem : p === 'openai' ? openaiMem : '';
    if (memVal) return 'sessionMemory';
    if (!sessionOnly && savedApiKeys[p]) return 'vault';
    return 'none';
  };
  const keySources = {
    gemini: resolveSource('gemini'),
    claude: resolveSource('claude'),
    openai: resolveSource('openai'),
    ollama: 'ollama',
    finmind: fmMem
      ? 'sessionMemory'
      : !sessionOnly && ls.finmindToken
      ? 'vault'
      : 'none',
  };
  const keySource = resolveSource(provider);
  const verifiedAt = ls.verifiedAt && typeof ls.verifiedAt === 'object' ? { ...ls.verifiedAt } : {};

  const finmindToken = sessionOnly
    ? fmMem || ''
    : fmMem || (ls.finmindToken !== undefined && ls.finmindToken !== '' ? ls.finmindToken : '') || '';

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
    modelAdvisorNotes: ls.modelAdvisorNotes && typeof ls.modelAdvisorNotes === 'object' ? ls.modelAdvisorNotes : {},
    verifiedAt,
    keySources,
    keySource,
  };
}

export function saveConfig(cfg) {
  try {
    const v = getVault();
    const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const prov = cfg.provider || 'gemini';
    const sessionOnly = Boolean(cfg.sessionOnlyKeys);
    const keysObj = isDemo
      ? { gemini: '', claude: '', openai: '' }
      : {
          gemini: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.gemini) ?? (prov === 'gemini' ? cfg.apiKey : '') ?? ''),
          claude: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.claude) ?? (prov === 'claude' ? cfg.apiKey : '') ?? ''),
          openai: sanitizeApiKey((cfg.apiKeys && cfg.apiKeys.openai) ?? (prov === 'openai' ? cfg.apiKey : '') ?? ''),
        };
    const activeKey = isDemo || prov === 'ollama' ? '' : keysObj[prov] || '';
    const fmTok = isDemo ? '' : sanitizeApiKey(cfg.finmindToken || '');
    const groundFlag = Boolean(cfg.geminiSearchGrounding);

    if (sessionOnly && v) {
      v.setSessionSecret('ai_keys', {
        gemini: keysObj.gemini,
        claude: keysObj.claude,
        openai: keysObj.openai,
        finmindToken: fmTok,
      });
      writeStoreRaw(
        AI_CONFIG_KEY,
        JSON.stringify({
          ...cfg,
          provider: prov,
          geminiSearchGrounding: groundFlag,
          sessionOnlyKeys: true,
          apiKey: '',
          apiKeys: { gemini: '', claude: '', openai: '' },
          finmindToken: '',
        })
      );
    } else {
      if (v) v.removeSessionSecret('ai_keys');
      writeStoreRaw(
        AI_CONFIG_KEY,
        JSON.stringify({
          ...cfg,
          provider: prov,
          geminiSearchGrounding: groundFlag,
          sessionOnlyKeys: false,
          apiKey: activeKey,
          apiKeys: keysObj,
          finmindToken: fmTok,
        })
      );
    }
  } catch (_) {}
}

export function clearKeys() {
  try {
    const cur = getEffectiveConfig();
    const v = getVault();
    if (v) v.removeSessionSecret('ai_keys');
    writeStoreRaw(
      AI_CONFIG_KEY,
      JSON.stringify({
        provider: cur.provider || 'gemini',
        endpoint: cur.endpoint || '',
        model: cur.model || '',
        sessionOnlyKeys: Boolean(cur.sessionOnlyKeys),
        geminiSearchGrounding: Boolean(cur.geminiSearchGrounding),
        apiKey: '',
        apiKeys: { gemini: '', claude: '', openai: '' },
        models: cur.models || {},
        endpoints: cur.endpoints || {},
        finmindToken: '',
        cachedModels: cur.cachedModels || {},
        cachedModelMeta: cur.cachedModelMeta || {},
        userSelectedModels: cur.userSelectedModels || {},
        modelAdvisorNotes: cur.modelAdvisorNotes || {},
        verifiedAt: {},
      })
    );
  } catch (_) {}
}

export function loadAllNotes() {
  try {
    const raw = readStoreRaw(NOTES_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

export function saveAllNotes(obj, opts) {
  try {
    writeStoreRaw(NOTES_STORAGE_KEY, JSON.stringify(obj), opts);
  } catch (_) {}
}
