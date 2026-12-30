import { getEffectiveConfig, sanitizeApiKey } from './config.js';
import { pickGeminiFallbackModels } from './models.js';
import { buildStructuredSystemPrompt } from './prompts.js';

const anthropicNoSamplingCache = new Set();
const openaiNoTempCache = new Set();
const geminiNoTempCache = new Set();

export function clearAnthropicCompatCache() {
  anthropicNoSamplingCache.clear();
}

export function clearProviderCompatCaches() {
  anthropicNoSamplingCache.clear();
  openaiNoTempCache.clear();
  geminiNoTempCache.clear();
}

export function isAnthropicNoSamplingParamsModel(modelId) {
  const s = String(modelId || '').trim().toLowerCase();
  if (!s) return false;
  if (anthropicNoSamplingCache.has(s)) return true;
  if (!s.includes('claude')) return false;

  const patterns = [
    /claude-[a-z]+-(\d+)(?:[-.](\d+))?/,
    /claude-(\d+)(?:[-.](\d+))?-[a-z]+/,
    /claude-(\d+)(?:[-.](\d+))?/,
  ];
  for (const re of patterns) {
    const m = s.match(re);
    if (!m) continue;
    const major = Number(m[1]);
    const minor = m[2] !== undefined ? Number(m[2]) : 0;
    if (Number.isFinite(major)) {
      if (major >= 5) return true;
      if (major === 4 && minor >= 7) return true;
      return false;
    }
  }
  return false;
}

export function isAnthropicSamplingDeprecatedError(status, message) {
  const msg = String(message || '').toLowerCase();
  const isBadReq = status === 400 || msg.includes('http 400');
  if (!isBadReq) return false;
  const mentionsParam = /\b(temperature|top_p|top_k)\b/.test(msg);
  const mentionsCompat = /(deprecated|not supported|unsupported|cannot be used|removed|disallowed)/.test(msg);
  return mentionsParam && mentionsCompat;
}

export function isOpenAiTempUnsupportedError(status, message) {
  const msg = String(message || '').toLowerCase();
  const isBadReq = status === 400 || msg.includes('http 400');
  if (!isBadReq) return false;
  return /\btemperature\b/.test(msg) && /(unsupported|not supported|does not support|only the default|deprecated|cannot be used|invalid)/.test(msg);
}

export function isGeminiTempUnsupportedError(status, message) {
  const msg = String(message || '').toLowerCase();
  const isBadReq = status === 400 || msg.includes('http 400');
  if (!isBadReq) return false;
  return /\btemperature\b/.test(msg) && /(unsupported|not supported|does not support|only the default|deprecated|cannot be used|invalid)/.test(msg);
}

export function buildAnthropicRequestPayload({
  model,
  maxTokens,
  messages,
  jsonMode = false,
  omitSamplingParams = false,
  systemPrompt = '',
}) {
  const payload = {
    model,
    max_tokens: maxTokens,
    messages,
  };
  const resolvedSystem =
    String(systemPrompt || '').trim() ||
    buildStructuredSystemPrompt({ jsonMode, strictNoSampling: omitSamplingParams });
  if (resolvedSystem) {
    payload.system = resolvedSystem;
  }
  if (!omitSamplingParams) {
    payload.temperature = jsonMode ? 0.2 : 0.25;
  }
  return payload;
}

export function redactSecretsInText(text, extraSecret = '') {
  let s = String(text ?? '');
  const cleanExtra = sanitizeApiKey(extraSecret);
  if (cleanExtra && cleanExtra.length >= 6) {
    s = s.split(cleanExtra).join('[REDACTED]');
  }
  s = s
    .replace(/\bsk-(?:ant-)?[0-9A-Za-z_-]{8,}\b/g, '[REDACTED]')
    .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]')
    .replace(/\bAQ\.[0-9A-Za-z_.-]{16,}\b/g, '[REDACTED]');
  return s;
}

export function validateAiEndpoint(provider, rawEndpoint) {
  const defaultEp =
    provider === 'ollama'
      ? 'http://localhost:11434/v1/chat/completions'
      : 'https://api.openai.com/v1/chat/completions';
  const ep = String(rawEndpoint || defaultEp).trim();
  let u;
  try {
    u = new URL(ep);
  } catch (_) {
    throw new Error(`無效的 API Endpoint URL：${ep}`);
  }
  if (provider === 'openai') {
    if (u.origin !== 'https://api.openai.com') {
      throw new Error('OpenAI Endpoint 僅允許 https://api.openai.com 網域');
    }
  } else if (provider === 'ollama') {
    if (u.origin !== 'http://localhost:11434' && u.origin !== 'http://127.0.0.1:11434') {
      throw new Error('Ollama Endpoint 僅允許 http://localhost:11434 或 http://127.0.0.1:11434');
    }
  }
  return u.toString();
}

export async function uploadPdfToGeminiFiles(file, apiKey, signal) {
  const randBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(randBytes);
  const hex = Array.from(randBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const boundary = '----twStockPdfBoundary' + hex;
  const metaPart = JSON.stringify({ file: { display_name: file.name } });
  const encoder = new TextEncoder();
  const headBytes = encoder.encode(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metaPart}\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`
  );
  const tailBytes = encoder.encode(`\r\n--${boundary}--`);
  const fileBuf = await file.arrayBuffer();
  const bodyBlob = new Blob([headBytes, fileBuf, tailBytes]);
  const cleanKey = sanitizeApiKey(apiKey);
  const resp = await globalThis.fetch(
    'https://generativelanguage.googleapis.com/upload/v1beta/files?uploadType=multipart',
    {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
        'x-goog-api-key': cleanKey,
      },
      body: bodyBlob,
      signal,
    }
  );
  const json = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    throw new Error(redactSecretsInText(json.error?.message || `PDF 上傳失敗 (HTTP ${resp.status})`, cleanKey));
  }
  const fileUri = String(json.file?.uri || '').trim();
  if (!fileUri) throw new Error('Gemini Files API 未回傳 file.uri');
  if (!/^https:\/\/generativelanguage\.googleapis\.com\//.test(fileUri)) {
    throw new Error('Gemini Files API 回傳非預期之 file.uri 網域，已拒絕送出');
  }
  return fileUri;
}

export function parseGeminiErrorDetails(json) {
  const details = Array.isArray(json?.error?.details) ? json.error.details : [];
  const baseMsg = String(json?.error?.message || '');
  const quotaIds = [];
  const quotaMetrics = [];
  let hasZeroLimit = /\blimit:\s*0\b/i.test(baseMsg);
  let isDailyLimit = /PerDay|Daily|\bRPD\b/i.test(baseMsg);
  let isGroundingLimit = /Grounding|Search/i.test(baseMsg);
  let retryDelay = '';

  for (const d of details) {
    if (!d || typeof d !== 'object') continue;
    if (Array.isArray(d.violations)) {
      for (const v of d.violations) {
        if (!v || typeof v !== 'object') continue;
        const qId = String(v.quotaId || '').trim();
        const qMet = String(v.quotaMetric || '').trim();
        const qVal = v.quotaValue !== undefined && v.quotaValue !== null ? String(v.quotaValue).trim() : '';
        if (qId && !quotaIds.includes(qId)) quotaIds.push(qId);
        if (qMet && !quotaMetrics.includes(qMet)) quotaMetrics.push(qMet);
        if (qVal === '0') hasZeroLimit = true;
        if (/PerDay|Daily|RPD/i.test(qId) || /PerDay|Daily|RPD/i.test(qMet)) isDailyLimit = true;
        if (/Grounding|Search/i.test(qId) || /Grounding|Search/i.test(qMet)) isGroundingLimit = true;
      }
    }
    if (d.retryDelay && !retryDelay) {
      retryDelay = String(d.retryDelay).trim();
    }
  }

  const tagParts = [];
  if (quotaIds.length > 0) tagParts.push(`quota: ${quotaIds.slice(0, 2).join(', ')}`);
  else if (quotaMetrics.length > 0) tagParts.push(`quota: ${quotaMetrics[0]}`);
  if (hasZeroLimit) tagParts.push('limit=0');
  if (isDailyLimit && !quotaIds.some((q) => /PerDay|Daily|RPD/i.test(q))) tagParts.push('daily');
  if (retryDelay) tagParts.push(`retryDelay=${retryDelay}`);
  const detailTag = tagParts.length > 0 ? ` [${tagParts.join(', ')}]` : '';

  return { quotaIds, hasZeroLimit, isDailyLimit, isGroundingLimit, retryDelay, detailTag };
}

export function formatAiErrorGuide(errMsg, cfg) {
  const msg = redactSecretsInText(String(errMsg || '未知錯誤'), cfg?.apiKey || '');
  const lower = msg.toLowerCase();
  const hints = [];
  const isOllama = cfg?.provider === 'ollama';
  const isClaude = cfg?.provider === 'claude';
  if (msg.includes('404') || lower.includes('not found') || lower.includes('is not supported')) {
    hints.push(`👉 原因判斷：模型「${cfg.model || '--'}」尚未在您的 AI 引擎開放或尚未下載。`);
    hints.push(
      isOllama
        ? `👉 建議處理：請於終端機執行 \`ollama pull ${cfg.model || 'qwen2.5:7b'}\`，或點右上「⚙️ 金鑰與 AI 設定」載入已安裝模型。`
        : '👉 建議處理：請點右上「⚙️ 金鑰與 AI 設定」→ 點「🔄 從 API 載入可用模型」選取實際可用模型。'
    );
  } else if (msg.includes('401') || msg.includes('403') || lower.includes('api key') || lower.includes('permission')) {
    if ((cfg?.provider === 'gemini' || lower.includes('api key not valid')) && lower.includes('api key not valid')) {
      hints.push('👉 原因判斷：Google Gemini API 判定此金鑰無效（HTTP 400 API key not valid）。');
      hints.push('👉 排查步驟：');
      hints.push('   1. 確認金鑰來自 Google AI Studio（https://aistudio.google.com/apikey），開頭為 `AQ.`（新版，約 53 碼）或 `AIza`（舊版，約 39 碼），非 GCP 專案 ID、OAuth ID 或其他供應商金鑰；');
      hints.push('   2. 確認 Google Cloud Console 未對此金鑰開啟「HTTP 參照網址（網站）限制」（本機 `file://` 無網域 referrer 會被拒），且已啟用 Generative Language API；');
      hints.push('   3. 請點「⚙️ 金鑰與 AI 設定」貼上金鑰後，先按「🔌 測試連線」驗證成功再按「儲存」。');
    } else {
      hints.push('👉 原因判斷：API Key 無效、複製不完整或尚未啟用權限。');
      hints.push('👉 建議處理：請點右上「⚙️ 金鑰與 AI 設定」重新貼上正確的 API Key；若無付費 API 額度，請改用「💬 問 Gemini 網頁（免費）」或「⚡ 本機快速診斷（免 Key）」。');
    }
  } else if (lower.includes('credit balance is too low') || msg.includes('402') || lower.includes('insufficient_quota')) {
    hints.push('👉 原因判斷：付費 API 帳戶餘額不足或尚未儲值額度（Anthropic Claude／OpenAI 需先儲值方可使用 API）。');
    hints.push('👉 建議處理：請至供應商後台儲值額度，或先改用免費的「💬 問 Gemini 網頁（免費）」與「⚡ 本機快速診斷（免 Key）」。');
  } else if (msg.includes('529') || msg.includes('503') || msg.includes('504') || lower.includes('high demand') || lower.includes('overloaded') || lower.includes('unavailable')) {
    if (isClaude) {
      hints.push('👉 原因判斷：Anthropic Claude 伺服器目前尖峰過載（529 暫時性忙碌），系統已自動重試兩次仍未回應，與您的程式碼或金鑰無關。');
      hints.push('👉 建議處理：可稍候數秒重試，或改選較輕量的 `claude-haiku-4-5-20251001`、切換 Gemini／本機快速診斷。');
    } else {
      hints.push('👉 原因判斷：Google Gemini 伺服器目前尖峰過載（503 暫時性忙碌），與您的程式碼或金鑰無關（系統已自動重試並嘗試切換備援 Flash 模型仍未回應）。');
      hints.push('👉 建議處理：');
      hints.push('   1. 點右上「⚙️ 金鑰與 AI 設定」→「🔄 從 API 載入可用模型」改選較不塞車的 flash / flash-lite 正式版；');
      hints.push('   2. 或直接改點「💬 問 Gemini 網頁（免費）」走網頁版流量池，或用「⚡ 本機快速診斷（免 Key）」。');
    }
  } else if (msg.includes('429') || lower.includes('quota') || lower.includes('resource_exhausted') || lower.includes('rate')) {
    const delayMatch = msg.match(/retryDelay=([^,\]]+)/i);
    const retrySecStr = delayMatch ? delayMatch[1].trim() : '';
    if (lower.includes('grounding') || msg.includes('目前開啟 🌐 連網搜尋')) {
      hints.push('👉 原因判斷：目前開啟了「🌐 連網搜尋（Search Grounding）」。免費方案額度極低，日常操作容易卡住，建議改用付費金鑰（依量計費，個人使用成本通常很低）。');
      hints.push('👉 建議處理：');
      hints.push('   1. 請先取消勾選按鈕列的「🌐 連網搜尋」核取方塊後再重試（本系統會直接使用 FinMind ＋ 鉅亨網已抓好的即時新聞與資料）；');
      hints.push('   2. 若需要 AI 連網搜尋與來源引用，請於 Google AI Studio 升級 Tier 1，或改用「💬 問 Gemini 網頁（免費）」。');
    } else if (
      lower.includes('limit=0') ||
      lower.includes('limit: 0') ||
      (lower.includes('check your plan and billing details') && !retrySecStr && !lower.includes('perminute'))
    ) {
      hints.push('👉 原因判斷：此模型或此 Google Cloud 專案的 API 可用配額目前為 0（Free Tier 不開放該模型、免費方案額度極低已耗盡，或曾綁定已過期之試用計費帳號導致整個專案被鎖），等 1 分鐘也不會恢復。');
      hints.push('   （註：Gemini 網頁付費會員與 API 額度完全分開計費，未在 AI Studio 開通計費仍屬 Free Tier。）');
      hints.push('👉 建議處理：');
      hints.push('   1. 開啟 https://aistudio.google.com/rate-limit 檢查專案是否為 Free tier / 配額 0；必要時建立全新 Project 產生新 Key，或建議改用付費金鑰（依量計費，個人使用成本通常很低）；');
      hints.push('   2. 不想額外付費請直接改點「💬 問 Gemini 網頁（免費）」（走網頁聊天額度不受 API 額度上限卡住）或「⚡ 本機快速診斷（免 Key）」。');
    } else if (lower.includes('perday') || lower.includes('daily') || lower.includes('rpd')) {
      hints.push('👉 原因判斷：今日免費 API 每日請求次數上限（RPD）已用完，需待太平洋時間午夜（台灣約下午 15:00～16:00）重置，等 1 分鐘無效。');
      hints.push('👉 建議處理：請改用「💬 問 Gemini 網頁（免費）」或「⚡ 本機快速診斷（免 Key）」，或切換為尚未達上限之 `flash-lite` / 付費 Tier 1。');
    } else {
      hints.push(`👉 原因判斷：已達每分鐘請求次數或 Token 上限（暫時性 RPM/TPM 節流${retrySecStr ? `，建議等待 ${retrySecStr}` : ''}）。`);
      hints.push(`👉 建議處理：請稍候 ${retrySecStr || '1 分鐘'} 後再試，或改用較輕量 Flash / Haiku 模型，亦可直接使用「💬 問 Gemini 網頁（免費）」。`);
    }
  } else if (msg.includes('413') || lower.includes('payload') || lower.includes('too large')) {
    hints.push('👉 原因判斷：PDF 檔案過大超出限制，建議精簡關鍵財報頁數後重試，或改用「💬 問 Gemini 網頁（免費）」直接拖入 PDF。');
  } else if (lower.includes('abort') || lower.includes('timeout')) {
    hints.push('👉 原因判斷：請求超過 120 秒逾時，建議換用較輕量模型或稍後重試。');
  } else if (lower.includes('failed to fetch') || lower.includes('network')) {
    if (isOllama) {
      hints.push('👉 原因判斷：瀏覽器無法連線至本機 Ollama（http://localhost:11434 未啟動，或雙擊 file:// 未放行跨來源 CORS）。');
      hints.push('👉 解決方式（二選一）：');
      hints.push('   1. 本機安裝並啟動 Ollama 後，於 PowerShell 執行 setx OLLAMA_ORIGINS "*" 並重開 Ollama 系統匣程式；');
      hints.push('   2. 不想安裝軟體：請直接改按上方「💬 問 Gemini 網頁（免費）」或「⚡ 本機快速診斷（免 Key）」。');
    } else {
      hints.push('👉 原因判斷：瀏覽器無法連線至 AI API（請檢查網路連線或 Endpoint CORS 設定）。');
    }
  }
  return `❌ AI 解析失敗\n\n錯誤訊息：${msg}\n${hints.length ? '\n' + hints.join('\n') : ''}`;
}

export function sleepWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(signal.reason || new Error('請求已取消'));
      return;
    }
    const id = setTimeout(() => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(id);
      reject(signal.reason || new Error('請求逾時或已取消'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

export function isRetryableOverload(status, msg) {
  if (status === 503 || status === 504 || status === 500 || status === 529) return true;
  const lower = String(msg || '').toLowerCase();
  return lower.includes('high demand') || lower.includes('overloaded') || lower.includes('unavailable') || lower.includes('try again later');
}

export async function fileToBase64(file) {
  if (!file) return '';
  if (typeof globalThis.FileReader !== 'undefined') {
    return await new Promise((res, rej) => {
      const fr = new globalThis.FileReader();
      fr.onload = () => res(String(fr.result).split(',')[1] || '');
      fr.onerror = () => rej(new Error('讀取 PDF 檔案失敗'));
      fr.readAsDataURL(file);
    });
  }
  if (typeof file.arrayBuffer === 'function') {
    const ab = await file.arrayBuffer();
    if (typeof Buffer !== 'undefined') return Buffer.from(ab).toString('base64');
    if (typeof globalThis.btoa === 'function') {
      const bytes = new Uint8Array(ab);
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return globalThis.btoa(bin);
    }
  }
  throw new Error('目前環境不支援讀取 PDF 檔案');
}

export function extractGeminiGroundingSources(cand) {
  const meta = cand?.groundingMetadata;
  if (!meta || typeof meta !== 'object') return { sources: [], searchQueries: [] };
  const seenUrl = new Set();
  const sources = [];
  for (const chunk of meta.groundingChunks || []) {
    const web = chunk?.web;
    const rawUrl = String(web?.uri || '').trim();
    if (!/^https?:\/\//i.test(rawUrl) || seenUrl.has(rawUrl)) continue;
    seenUrl.add(rawUrl);
    sources.push({
      title: String(web?.title || rawUrl).trim() || rawUrl,
      url: rawUrl,
    });
    if (sources.length >= 12) break;
  }
  const seenQ = new Set();
  const searchQueries = [];
  for (const q of meta.webSearchQueries || []) {
    const s = String(q || '').trim();
    if (!s || seenQ.has(s)) continue;
    seenQ.add(s);
    searchQueries.push(s);
    if (searchQueries.length >= 5) break;
  }
  return { sources, searchQueries };
}

export function formatUsageBadge(usage) {
  if (!usage || typeof usage !== 'object') return '';
  const inTok = Number(usage.inputTokens) || 0;
  const outTok = Number(usage.outputTokens) || 0;
  const cWrite = Number(usage.cacheCreationTokens) || 0;
  const cRead = Number(usage.cacheReadTokens) || 0;
  if (cRead > 0) {
    const totalIn = inTok + cWrite + cRead;
    const pct = totalIn > 0 ? Math.round((cRead / totalIn) * 100) : 0;
    return `⚡ Cache 命中 ${pct}%（讀取 ${cRead.toLocaleString('zh-TW')} tok・省約 90%）`;
  }
  if (cWrite > 0) {
    return `💾 已寫入 5 分鐘快取（${cWrite.toLocaleString('zh-TW')} tok・後續追問省 90%）`;
  }
  if (inTok > 0 || outTok > 0) {
    return `Token：輸入 ${inTok.toLocaleString('zh-TW')} / 輸出 ${outTok.toLocaleString('zh-TW')}`;
  }
  return '';
}

export async function callLlmRaw({
  prompt = '',
  messages = null,
  pdfFile = null,
  pdfBase64 = null,
  geminiFileUri = null,
  jsonMode = false,
  enableSearch = null,
  promptCache = false,
  maxTokens = 8192,
  timeoutMs = 120000,
  retryDelaysMs = [1800, 4000],
}) {
  const cfg = getEffectiveConfig();
  const cleanApiKey = sanitizeApiKey(cfg.apiKey);
  if (cfg.provider !== 'ollama' && !cleanApiKey) {
    throw new Error('尚未設定 API Key，請先點擊右上角「⚙️ 金鑰與 AI 設定」填入');
  }
  const hasPdfInput = Boolean(pdfFile || pdfBase64 || geminiFileUri);
  if (hasPdfInput && cfg.provider !== 'gemini' && cfg.provider !== 'claude') {
    throw new Error(`目前引擎為「${cfg.provider}」，PDF 附檔僅支援 Google Gemini 與 Anthropic Claude API`);
  }
  if (pdfFile && cfg.provider === 'gemini' && pdfFile.size > 50 * 1024 * 1024) {
    throw new Error(`PDF 檔案 (${(pdfFile.size / 1048576).toFixed(1)} MB) 超過 Gemini 50 MB 上限`);
  }
  if (pdfFile && cfg.provider === 'claude' && pdfFile.size > 22 * 1024 * 1024) {
    throw new Error(
      `Claude 瀏覽器直傳 PDF 上限約 22 MB（目前 ${(pdfFile.size / 1048576).toFixed(1)} MB，因 Base64 編碼後請求總體積需低於 32 MB），建議精簡頁數或切換至 Gemini（支援至 50 MB）`
    );
  }

  const activeModel = String(cfg.model || '').trim();
  if (!activeModel) {
    throw new Error('尚未選擇 AI 模型，請先點擊右上角「⚙️ 金鑰與 AI 設定」載入並選擇模型');
  }
  const ctrl = new AbortController();
  const timerId = setTimeout(() => ctrl.abort(new Error('請求超過 120 秒逾時 (timeout)')), timeoutMs);

  try {
    let resultText = '';
    let usedModel = activeModel;
    let usedSearch = false;
    let groundingSources = [];
    let groundingQueries = [];
    let usage = null;
    let usedPdfBase64 = pdfBase64 || null;
    let usedGeminiFileUri = geminiFileUri || null;

    if (cfg.provider === 'gemini') {
      usedSearch = enableSearch !== null ? Boolean(enableSearch) : Boolean(cfg.geminiSearchGrounding);
      let pdfPart = null;
      if (usedGeminiFileUri) {
        if (!/^https:\/\/generativelanguage\.googleapis\.com\//.test(String(usedGeminiFileUri))) {
          throw new Error('無效的 geminiFileUri 網域，已拒絕送出');
        }
        pdfPart = { file_data: { mime_type: 'application/pdf', file_uri: usedGeminiFileUri } };
      } else if (usedPdfBase64) {
        pdfPart = { inline_data: { mime_type: 'application/pdf', data: usedPdfBase64 } };
      } else if (pdfFile) {
        if (pdfFile.size <= 14 * 1024 * 1024) {
          usedPdfBase64 = await fileToBase64(pdfFile);
          pdfPart = { inline_data: { mime_type: 'application/pdf', data: usedPdfBase64 } };
        } else {
          usedGeminiFileUri = await uploadPdfToGeminiFiles(pdfFile, cleanApiKey, ctrl.signal);
          pdfPart = { file_data: { mime_type: 'application/pdf', file_uri: usedGeminiFileUri } };
        }
      }

      let contents;
      if (Array.isArray(messages) && messages.length > 0) {
        let attachedPdf = false;
        contents = messages.map((m) => {
          const role = m.role === 'assistant' || m.role === 'model' ? 'model' : 'user';
          const parts = [{ text: String(m.content || '') }];
          if (role === 'user' && pdfPart && !attachedPdf) {
            parts.push(pdfPart);
            attachedPdf = true;
          }
          return { role, parts };
        });
      } else {
        contents = [{ role: 'user', parts: pdfPart ? [{ text: prompt }, pdfPart] : [{ text: prompt }] }];
      }

      if (usedSearch && jsonMode) {
        for (let ci = contents.length - 1; ci >= 0; ci--) {
          if (contents[ci].role === 'user' && contents[ci].parts[0]) {
            contents[ci].parts[0].text +=
              '\n\n（完成即時連網檢索後，請務必仍輸出單一合法 JSON 物件，建議以 ```json ... ``` 包覆，禁止破壞 JSON 語法）';
            break;
          }
        }
      }

      const bodyObj = { contents };
      const buildGeminiBody = (forceOmitTemp) => {
        const bodyObj = { contents };
        if (usedSearch) {
          bodyObj.tools = [{ google_search: {} }];
          if (!forceOmitTemp) bodyObj.generationConfig = { temperature: 0.2 };
        } else if (jsonMode) {
          bodyObj.generationConfig = forceOmitTemp
            ? { responseMimeType: 'application/json' }
            : { responseMimeType: 'application/json', temperature: 0.2 };
        }
        return JSON.stringify(bodyObj);
      };

      const invokeGeminiOnce = async (modelId, forceOmitTemp) => {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
        const resp = await globalThis.fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': cleanApiKey,
          },
          body: buildGeminiBody(forceOmitTemp),
          signal: ctrl.signal,
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const parsedErr = parseGeminiErrorDetails(json);
          const searchHint = resp.status === 429 && usedSearch ? ' (目前開啟 🌐 連網搜尋)' : '';
          const msg = `HTTP ${resp.status}: ${json.error?.message || resp.statusText || '請求失敗'}${parsedErr.detailTag}${searchHint}`;
          const err = new Error(msg);
          err.httpStatus = resp.status;
          throw err;
        }
        const cand = json.candidates && json.candidates[0];
        if (!cand) {
          const blockReason = json.promptFeedback?.blockReason;
          throw new Error(blockReason ? `內容被安全策略攔截 (${blockReason})` : 'API 未回傳 candidates');
        }
        const resParts = cand.content?.parts || [];
        const answerParts = resParts.filter((p) => !p.thought && p.text);
        const txt = (answerParts.length > 0 ? answerParts : resParts).map((p) => p.text || '').join('\n');
        if (!txt.trim() && cand.finishReason) {
          throw new Error(`模型未輸出文字 (finishReason: ${cand.finishReason})`);
        }
        const uMeta = json.usageMetadata || null;
        return {
          text: txt,
          grounding: extractGeminiGroundingSources(cand),
          usage: uMeta
            ? {
                inputTokens: Number(uMeta.promptTokenCount) || 0,
                outputTokens: Number(uMeta.candidatesTokenCount) || 0,
                cacheCreationTokens: 0,
                cacheReadTokens: Number(uMeta.cachedContentTokenCount) || 0,
              }
            : null,
        };
      };

      let omitGeminiTemp = geminiNoTempCache.has(activeModel.toLowerCase());
      let retriedGeminiTemp = false;
      let lastErr = null;
      let attempt = 0;
      while (attempt <= retryDelaysMs.length) {
        try {
          const out = await invokeGeminiOnce(activeModel, omitGeminiTemp);
          resultText = out.text;
          groundingSources = out.grounding.sources;
          groundingQueries = out.grounding.searchQueries;
          usage = out.usage;
          usedModel = activeModel;
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!omitGeminiTemp && !retriedGeminiTemp && isGeminiTempUnsupportedError(err.httpStatus, err.message)) {
            geminiNoTempCache.add(activeModel.toLowerCase());
            omitGeminiTemp = true;
            retriedGeminiTemp = true;
            continue;
          }
          if (!isRetryableOverload(err.httpStatus, err.message) || attempt === retryDelaysMs.length) break;
          await sleepWithSignal(retryDelaysMs[attempt], ctrl.signal);
          attempt++;
        }
      }

      if (lastErr && isRetryableOverload(lastErr.httpStatus, lastErr.message)) {
        const fallbacks = pickGeminiFallbackModels(activeModel, cfg.cachedModels?.gemini);
        for (const fbModel of fallbacks) {
          try {
            const fbOmit = geminiNoTempCache.has(fbModel.toLowerCase());
            const out = await invokeGeminiOnce(fbModel, fbOmit);
            resultText = out.text;
            groundingSources = out.grounding.sources;
            groundingQueries = out.grounding.searchQueries;
            usage = out.usage;
            usedModel = fbModel;
            lastErr = null;
            break;
          } catch (err) {
            lastErr = err;
            if (!isRetryableOverload(err.httpStatus, err.message) && err.httpStatus !== 404) break;
          }
        }
      }

      if (lastErr) throw lastErr;
    } else if (cfg.provider === 'claude') {
      if (!usedPdfBase64 && pdfFile) {
        usedPdfBase64 = await fileToBase64(pdfFile);
      }
      const rawMsgs = Array.isArray(messages) && messages.length > 0 ? messages : [{ role: 'user', content: prompt }];
      const claudeMessages = rawMsgs.map((m, idx) => {
        const role = m.role === 'assistant' || m.role === 'model' ? 'assistant' : 'user';
        const textVal = String(m.content || '');
        if (idx === 0 && role === 'user') {
          if (usedPdfBase64) {
            const textBlock = { type: 'text', text: textVal };
            if (promptCache) textBlock.cache_control = { type: 'ephemeral' };
            return {
              role: 'user',
              content: [
                {
                  type: 'document',
                  source: { type: 'base64', media_type: 'application/pdf', data: usedPdfBase64 },
                },
                textBlock,
              ],
            };
          }
          if (promptCache) {
            return {
              role: 'user',
              content: [{ type: 'text', text: textVal, cache_control: { type: 'ephemeral' } }],
            };
          }
        }
        if (promptCache && rawMsgs.length >= 3 && idx === rawMsgs.length - 2) {
          return {
            role,
            content: [{ type: 'text', text: textVal, cache_control: { type: 'ephemeral' } }],
          };
        }
        return { role, content: textVal };
      });

      const resolveClaudeMaxTokens = (m, req) => {
        const id = String(m || '').toLowerCase();
        if (/^claude-3-(?:opus|sonnet|haiku)-20240/.test(id)) return Math.min(req, 4096);
        if (/^claude-3-5-/.test(id)) return Math.min(req, 8192);
        return Math.min(req, 16384);
      };
      const resolvedMaxTokens = resolveClaudeMaxTokens(activeModel, maxTokens);
      let omitSampling = isAnthropicNoSamplingParamsModel(activeModel);
      let retriedSamplingCompat = false;

      const invokeClaudeOnce = async (forceOmitSampling) => {
        const bodyObj = buildAnthropicRequestPayload({
          model: activeModel,
          maxTokens: resolvedMaxTokens,
          messages: claudeMessages,
          jsonMode,
          omitSamplingParams: forceOmitSampling,
        });
        const resp = await globalThis.fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': cleanApiKey,
            'anthropic-version': '2023-06-01',
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify(bodyObj),
          signal: ctrl.signal,
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const parsedErr = parseGeminiErrorDetails(json);
          const searchHint = resp.status === 429 && usedSearch ? ' (目前開啟 🌐 連網搜尋)' : '';
          const msg = `HTTP ${resp.status}: ${json.error?.message || resp.statusText || '請求失敗'}${parsedErr.detailTag}${searchHint}`;
          const err = new Error(msg);
          err.httpStatus = resp.status;
          throw err;
        }
        let txt = (json.content || [])
          .filter((b) => b && b.type === 'text')
          .map((b) => b.text || '')
          .join('\n');
        if (json.stop_reason === 'max_tokens') {
          if (jsonMode) {
            throw new Error('Claude 回覆超過輸出上限（max_tokens）導致 JSON 截斷，請重試');
          }
          txt += '\n\n> ⚠️ **注意：本次回覆已達模型輸出上限（max_tokens），尾端內容可能未完整顯示；可直接在下方「多輪追問」輸入「請接續完成最後一段」補齊。**';
        }
        const u = json.usage || null;
        return {
          text: txt,
          usage: u
            ? {
                inputTokens: Number(u.input_tokens) || 0,
                outputTokens: Number(u.output_tokens) || 0,
                cacheCreationTokens: Number(u.cache_creation_input_tokens) || 0,
                cacheReadTokens: Number(u.cache_read_input_tokens) || 0,
              }
            : null,
        };
      };

      let lastErr = null;
      let overloadAttempt = 0;
      while (overloadAttempt <= retryDelaysMs.length) {
        try {
          const out = await invokeClaudeOnce(omitSampling);
          resultText = out.text;
          usage = out.usage;
          usedModel = activeModel;
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (!omitSampling && !retriedSamplingCompat && isAnthropicSamplingDeprecatedError(err.httpStatus, err.message)) {
            anthropicNoSamplingCache.add(activeModel.toLowerCase());
            omitSampling = true;
            retriedSamplingCompat = true;
            continue;
          }
          if (!isRetryableOverload(err.httpStatus, err.message) || overloadAttempt === retryDelaysMs.length) break;
          await sleepWithSignal(retryDelaysMs[overloadAttempt], ctrl.signal);
          overloadAttempt++;
        }
      }
      if (lastErr) throw lastErr;
    } else {
      const endpoint = validateAiEndpoint(cfg.provider, cfg.endpoint);
      const headers = { 'Content-Type': 'application/json' };
      if (cfg.provider === 'openai' && cleanApiKey) headers.Authorization = `Bearer ${cleanApiKey}`;
      const chatMessages =
        Array.isArray(messages) && messages.length > 0
          ? messages.map((m) => ({
              role: m.role === 'model' ? 'assistant' : m.role === 'assistant' ? 'assistant' : 'user',
              content: String(m.content || ''),
            }))
          : [{ role: 'user', content: prompt }];
      const invokeOpenAiOnce = async (forceOmitTemp) => {
        const msgs = [...chatMessages];
        if (forceOmitTemp && !msgs.some((m) => m.role === 'system')) {
          const sys = buildStructuredSystemPrompt({ jsonMode, strictNoSampling: true });
          if (sys) msgs.unshift({ role: 'system', content: sys });
        }
        const bodyObj = {
          model: activeModel,
          messages: msgs,
        };
        if (!forceOmitTemp) {
          bodyObj.temperature = 0.25;
        }
        if (jsonMode && cfg.provider === 'openai') {
          bodyObj.response_format = { type: 'json_object' };
        }
        const resp = await globalThis.fetch(endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(bodyObj),
          signal: ctrl.signal,
        });
        const json = await resp.json().catch(() => ({}));
        if (!resp.ok) {
          const err = new Error(`HTTP ${resp.status}: ${json.error?.message || resp.statusText || '請求失敗'}`);
          err.httpStatus = resp.status;
          throw err;
        }
        return json;
      };

      let omitTemp = cfg.provider === 'openai' && openaiNoTempCache.has(activeModel.toLowerCase());
      let json;
      try {
        json = await invokeOpenAiOnce(omitTemp);
      } catch (err) {
        if (!omitTemp && isOpenAiTempUnsupportedError(err.httpStatus, err.message)) {
          if (cfg.provider === 'openai') openaiNoTempCache.add(activeModel.toLowerCase());
          omitTemp = true;
          json = await invokeOpenAiOnce(true);
        } else {
          throw err;
        }
      }
      resultText = json.choices?.[0]?.message?.content || '';
      if (json.usage) {
        usage = {
          inputTokens: Number(json.usage.prompt_tokens) || 0,
          outputTokens: Number(json.usage.completion_tokens) || 0,
          cacheCreationTokens: 0,
          cacheReadTokens: 0,
        };
      }
    }

    if (!resultText.trim()) throw new Error('AI 回傳空白內容');
    const fallbackTag = usedModel !== activeModel ? `（原 ${activeModel} 繁忙自動降級）` : '';
    const searchTag = usedSearch ? '（🌐連網）' : '';
    return {
      text: resultText.trim(),
      modelTag: `${cfg.provider}:${usedModel}${searchTag}${fallbackTag}`,
      fallbackFrom: usedModel !== activeModel ? activeModel : null,
      sources: groundingSources,
      searchQueries: groundingQueries,
      usage,
      pdfBase64: usedPdfBase64,
      geminiFileUri: usedGeminiFileUri,
      cfg: { ...cfg, model: usedModel },
    };
  } finally {
    clearTimeout(timerId);
  }
}
