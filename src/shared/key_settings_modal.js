import {
  AI_PROVIDER_LABELS,
  getEffectiveConfig,
  saveConfig,
  clearKeys,
  sanitizeApiKey,
  detectApiKeyProvider,
  fetchAvailableModels,
  buildDynamicModelCatalog,
  MODEL_ADVISOR_WEB_META,
  buildModelAdvisorPrompt,
  parseModelAdvisorReply,
} from '../ai/index.js';
import { escapeHtml, maskKey } from '../shared/format.js';

function providerLabel(p) {
  return AI_PROVIDER_LABELS[p] || String(p || '').toUpperCase();
}

const TAG_CLASS_MAP = {
  latest: 'model-tag-latest',
  deep: 'model-tag-deep',
  balanced: 'model-tag-balanced',
  fast: 'model-tag-fast',
  older: 'model-tag-older',
  'advisor-primary': 'model-tag-advisor-primary',
  'advisor-daily': 'model-tag-advisor-daily',
  'advisor-deep': 'model-tag-advisor-deep',
  'advisor-budget': 'model-tag-advisor-budget',
  'advisor-avoid': 'model-tag-advisor-avoid',
};

const AFFECTED_FEATURES_TEXT = '個股技術面 AI 決策、財報 AI 解析、基本面展望 AI、大盤 AI 綜合判讀';

function safeToast(customToast, msg, type = 'info') {
  if (typeof customToast === 'function') {
    customToast(msg, type);
    return;
  }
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
  }, 3800);
}

function isDemoModeActive() {
  const demo = globalThis.TWStockDemo;
  return Boolean(demo && typeof demo.isActive === 'function' && demo.isActive());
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
  if (typeof document === 'undefined' || !document.body) return null;
  let el = document.getElementById('modelAdvisorModal');
  if (el) return el;
  const wrap = document.createElement('div');
  wrap.innerHTML = buildModelAdvisorModalHtml();
  el = wrap.firstElementChild;
  if (el) document.body.appendChild(el);
  return el;
}

export function ensureKeyConfigModalMounted() {
  if (typeof document === 'undefined' || !document.body) return null;
  let el = document.getElementById('keyConfigModal');
  if (!el) {
    const wrap = document.createElement('div');
    wrap.innerHTML = buildKeyConfigModalHtml();
    el = wrap.firstElementChild;
    if (el) document.body.appendChild(el);
  }
  ensureModelAdvisorModalMounted();
  return el;
}

export function createSharedKeyModal({
  updateKeyStatusDot = () => {},
  refreshActiveAiView = () => {},
  showToast = null,
} = {}) {
  const modalEl = ensureKeyConfigModalMounted();
  const existing = globalThis.__twStockSharedKeyModalSingleton;
  if (existing && existing.modalEl === modalEl) {
    if (typeof updateKeyStatusDot === 'function') existing.statusListeners.add(updateKeyStatusDot);
    if (typeof refreshActiveAiView === 'function') existing.refreshListeners.add(refreshActiveAiView);
    if (typeof showToast === 'function') existing.setToast(showToast);
    return existing.api;
  }

  const statusListeners = new Set();
  const refreshListeners = new Set();
  if (typeof updateKeyStatusDot === 'function') statusListeners.add(updateKeyStatusDot);
  if (typeof refreshActiveAiView === 'function') refreshListeners.add(refreshActiveAiView);
  let activeToastFn = typeof showToast === 'function' ? showToast : null;

  const emitKeyStatusDot = () => {
    for (const fn of statusListeners) {
      try { fn(); } catch (_) {}
    }
  };
  const emitRefreshActiveAiView = () => {
    for (const fn of refreshListeners) {
      try { fn(); } catch (_) {}
    }
  };

  let bound = false;
  let modalActiveProvider = 'gemini';
  let modalSavedKeys = { gemini: '', claude: '', openai: '' };
  let modalSavedFinmind = '';
  let modalClearAllFlag = false;
  let modalDraftModels = { gemini: '', claude: '', openai: '', ollama: '' };
  let modalUserSelectedModels = { gemini: false, claude: false, openai: false, ollama: false };
  let modalVerifiedAt = {};
  let modalShowOlderModels = false;
  let modalVisibleModels = [];
  let modalModelLoadSeq = 0;
  let modalKeyInputTimer = null;
  let pendingConfirmAction = null;

  function closeModelAdvisorModal() {
    document.getElementById('modelAdvisorModal')?.classList.add('hidden');
  }

  function syncModelAdvisorButton(prov) {
    const btn = document.getElementById('btnOpenModelAdvisor');
    if (!btn) return;
    const activeProv = prov || document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
    const supported = Boolean(MODEL_ADVISOR_WEB_META[activeProv]);
    if (!supported) {
      btn.classList.add('hidden');
      closeModelAdvisorModal();
      return;
    }
    btn.classList.remove('hidden');
    const hasModels = modalVisibleModels.length > 0;
    btn.disabled = !hasModels;
    btn.title = hasModels
      ? '整理目前顯示的可選模型清單，開啟網頁版 AI 協助挑選'
      : '請先輸入 API Key 並載入可用模型清單';
  }

  async function openModelAdvisorModal() {
    const prov = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
    const meta = MODEL_ADVISOR_WEB_META[prov];
    if (!meta) return;
    if (modalVisibleModels.length === 0) {
      notify('請先輸入 API Key 並載入可用模型清單', 'warn');
      return;
    }
    const prompt = buildModelAdvisorPrompt(prov, modalVisibleModels, {
      includeOlder: modalShowOlderModels,
    });
    if (!prompt) {
      notify('目前沒有可供比較的模型清單', 'warn');
      return;
    }
    ensureModelAdvisorModalMounted();
    const titleEl = document.getElementById('modelAdvisorModalTitle');
    const subEl = document.getElementById('modelAdvisorModalSub');
    const previewEl = document.getElementById('modelAdvisorPromptPreview');
    const linkEl = document.getElementById('linkOpenModelAdvisorWeb');
    const statusEl = document.getElementById('modelAdvisorCopyStatus');
    const replyEl = document.getElementById('modelAdvisorReplyInput');
    const errEl = document.getElementById('modelAdvisorApplyErr');
    const scopeText = modalShowOlderModels ? '含較舊與快照' : '近 12 個月';
    if (replyEl) replyEl.value = '';
    if (errEl) {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }

    if (titleEl) titleEl.textContent = `🤔 不知道怎麼選模型？｜${meta.providerLabel}`;
    if (subEl) {
      subEl.textContent = `已列出目前畫面顯示的 ${modalVisibleModels.length} 個可選模型（${scopeText}），貼到 ${meta.webLabel} 即可獲得最新報價與選型建議`;
    }
    if (previewEl) previewEl.value = prompt;
    if (linkEl) {
      linkEl.href = meta.url;
      linkEl.textContent = meta.btnText;
      linkEl.setAttribute('rel', 'noopener noreferrer');
      linkEl.className = `px-4 py-2 rounded-lg font-semibold shadow-sm transition ${meta.btnCls}`;
    }
    if (statusEl) statusEl.textContent = '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(prompt);
        if (statusEl) statusEl.textContent = '✅ 已自動複製到剪貼簿！直接去網頁按 Ctrl+V';
      }
    } catch (_) {
      if (statusEl) statusEl.textContent = '請點右側「📋 複製完整提問」按鈕';
    }
    document.getElementById('modelAdvisorModal')?.classList.remove('hidden');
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
    const banner = document.getElementById('cfgKeyMismatchBanner');
    const txtEl = document.getElementById('cfgKeyMismatchText');
    const btnEl = document.getElementById('btnSwitchDetectedProvider');
    const cloudStatEl = document.getElementById('cfgCloudTestStatus');
    const clean = sanitizeApiKey(rawTyped);
    const detected = prov === 'ollama' ? null : detectApiKeyProvider(clean);

    const clearFormatWarn = () => {
      if (cloudStatEl && cloudStatEl.dataset.formatWarn === '1') {
        cloudStatEl.textContent = '';
        delete cloudStatEl.dataset.formatWarn;
      }
    };

    if (prov !== 'ollama' && detected && detected !== prov) {
      if (banner) banner.classList.remove('hidden');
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

    if (banner) banner.classList.add('hidden');
    if (btnEl) btnEl.dataset.targetProvider = '';
    if (!cloudStatEl) return;

    let warnMsg = '';
    if (clean) {
      if (prov === 'gemini' && !/^(?:AIza|AQ\.)/.test(clean)) {
        warnMsg = '⚠️ Google AI Studio Gemini 金鑰通常以 AQ. 或 AIza 開頭，請確認是否貼錯欄位或非 AI Studio 金鑰';
      } else if (prov === 'claude' && !/^sk-ant-/.test(clean)) {
        warnMsg = '⚠️ Anthropic Claude 金鑰通常以 sk-ant- 開頭，請確認是否貼錯欄位或非 Claude 金鑰';
      } else if (prov === 'openai' && !/^sk-(?!ant-)/.test(clean)) {
        warnMsg = '⚠️ OpenAI 金鑰通常以 sk- 開頭，請確認是否貼錯欄位或非 OpenAI 金鑰';
      }
    }

    if (warnMsg) {
      cloudStatEl.className = 'text-[11px] text-amber-300';
      cloudStatEl.textContent = warnMsg;
      cloudStatEl.dataset.formatWarn = '1';
    } else {
      clearFormatWarn();
    }
  }

  function formatKeySourceText(src) {
    if (src === 'sessionMemory') return '工作階段記憶體';
    if (src === 'vault') return '加密金庫 (Vault)';
    if (src === 'ollama') return '本機免 Key';
    return '尚未設定';
  }

  function formatVerifiedText(ts) {
    if (!ts) return '尚未驗證';
    try {
      return `最後驗證：${new Date(ts).toLocaleString('zh-TW')}`;
    } catch (_) {
      return '尚未驗證';
    }
  }

  function openInlineConfirm(title, desc, onProceed, confirmLabel = '確認執行') {
    pendingConfirmAction = onProceed;
    const box = document.getElementById('cfgKeyConfirmBox');
    const tEl = document.getElementById('cfgKeyConfirmTitle');
    const dEl = document.getElementById('cfgKeyConfirmDesc');
    const pBtn = document.getElementById('btnProceedKeyConfirm');
    if (tEl) tEl.textContent = title;
    if (dEl) dEl.textContent = desc;
    if (pBtn) pBtn.textContent = confirmLabel;
    box?.classList.remove('hidden');
  }

  function closeInlineConfirm() {
    pendingConfirmAction = null;
    const pBtn = document.getElementById('btnProceedKeyConfirm');
    if (pBtn) pBtn.textContent = '確認執行';
    document.getElementById('cfgKeyConfirmBox')?.classList.add('hidden');
  }

  function applyMoveMisplacedKey(fromProv, toProv) {
    const prev = getEffectiveConfig();
    const misplacedVal = sanitizeApiKey((modalSavedKeys && modalSavedKeys[fromProv]) || (prev.apiKeys && prev.apiKeys[fromProv]) || '');
    if (!misplacedVal) {
      notify(`找不到 ${providerLabel(fromProv)} 的已儲存金鑰`, 'warn');
      return;
    }
    const nextApiKeys = {
      gemini: modalClearAllFlag ? '' : modalSavedKeys.gemini || '',
      claude: modalClearAllFlag ? '' : modalSavedKeys.claude || '',
      openai: modalClearAllFlag ? '' : modalSavedKeys.openai || '',
    };
    nextApiKeys[toProv] = misplacedVal;
    nextApiKeys[fromProv] = '';
    const nextVerified = { ...(prev.verifiedAt || {}), ...modalVerifiedAt };
    delete nextVerified[fromProv];
    delete nextVerified[toProv];

    const nextModels = { ...(prev.models || {}), ...modalDraftModels };
    const nextModelVal = nextModels[toProv] || '';
    const nextEndpoints = { ...(prev.endpoints || {}) };
    const activeEndpoint = toProv === 'gemini' || toProv === 'claude' ? '' : nextEndpoints[toProv] || '';

    saveConfig({
      ...prev,
      provider: toProv,
      endpoint: activeEndpoint,
      model: nextModelVal,
      apiKey: nextApiKeys[toProv],
      apiKeys: nextApiKeys,
      models: nextModels,
      endpoints: nextEndpoints,
      finmindToken: modalClearAllFlag ? '' : modalSavedFinmind || '',
      verifiedAt: nextVerified,
    });

    modalSavedKeys = { ...nextApiKeys };
    modalVerifiedAt = { ...nextVerified };
    modalActiveProvider = toProv;
    modalShowOlderModels = false;
    const chkOlder = document.getElementById('cfgShowOlderModels');
    if (chkOlder) chkOlder.checked = false;
    const provSel = document.getElementById('cfgProvider');
    if (provSel) provSel.value = toProv;
    const inpAi = document.getElementById('cfgApiKey');
    if (inpAi) inpAi.value = '';
    const srcInfo = document.getElementById('cfgSourceInfo');
    if (srcInfo) srcInfo.textContent = `來源：${providerLabel(toProv)} 已移回`;

    syncKeyModalVisibility(modalUserSelectedModels[toProv] ? modalDraftModels[toProv] : '');
    updateKeyFormatWarning(toProv, '');
    emitKeyStatusDot();
    emitRefreshActiveAiView();
    autoRefreshModelsForModal(toProv, false);
    notify(`已將金鑰從 ${providerLabel(fromProv)} 移至 ${providerLabel(toProv)}`, 'success');
  }

  function moveMisplacedKey(fromProv, toProv) {
    if (!fromProv || !toProv || fromProv === toProv) return;
    const srcVal = sanitizeApiKey(modalSavedKeys[fromProv] || '');
    const dstVal = sanitizeApiKey(modalSavedKeys[toProv] || '');
    if (!srcVal) return;
    if (dstVal && dstVal !== srcVal) {
      openInlineConfirm(
        `確認覆蓋既有的 ${providerLabel(toProv)} 金鑰？`,
        `${providerLabel(toProv)} 目前已有另一組已儲存金鑰（${maskKey(dstVal)}）。確認後將以 ${providerLabel(fromProv)} 內偵測到的金鑰（${maskKey(srcVal)}）覆蓋，並清空 ${providerLabel(fromProv)} 欄位。`,
        () => applyMoveMisplacedKey(fromProv, toProv),
        `移至 ${providerLabel(toProv)}`,
      );
      return;
    }
    applyMoveMisplacedKey(fromProv, toProv);
  }

  function switchToDetectedProvider(targetProv, keyVal) {
    if (!targetProv || targetProv === 'ollama') return;
    clearKeyInputTimer();
    const cleanKey = sanitizeApiKey(keyVal);
    const prevProv = modalActiveProvider;
    const prevSel = document.getElementById('cfgModelSelect')?.value || '';
    const prevModelVal =
      prevSel === '__custom__' ? document.getElementById('cfgModelCustom')?.value.trim() || '' : prevSel;
    if (prevProv && prevModelVal) {
      modalDraftModels[prevProv] = prevModelVal;
    }

    modalActiveProvider = targetProv;
    modalShowOlderModels = false;
    closeInlineConfirm();
    const chkOlder = document.getElementById('cfgShowOlderModels');
    if (chkOlder) chkOlder.checked = false;
    const provSel = document.getElementById('cfgProvider');
    if (provSel) provSel.value = targetProv;
    const inpAi = document.getElementById('cfgApiKey');
    if (inpAi) inpAi.value = cleanKey;
    const srcInfo = document.getElementById('cfgSourceInfo');
    if (srcInfo) srcInfo.textContent = `來源：${providerLabel(targetProv)} 待儲存`;

    syncKeyModalVisibility(modalUserSelectedModels[targetProv] ? modalDraftModels[targetProv] : '');
    updateKeyFormatWarning(targetProv, cleanKey);
    autoRefreshModelsForModal(targetProv, false);
    notify(`已切換至 ${providerLabel(targetProv)} 並保留金鑰，請確認模型後按「儲存」`, 'info');
  }

  function renderKeysStatusList() {
    const listEl = document.getElementById('cfgKeysStatusList');
    if (!listEl) return;
    const cfg = getEffectiveConfig();
    const sources = cfg.keySources || {};
    const activeProv = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
    const typedAi = sanitizeApiKey(document.getElementById('cfgApiKey')?.value || '');
    const typedFm = sanitizeApiKey(document.getElementById('cfgFinmindToken')?.value || '');
    const items = [
      { key: 'gemini', label: 'Gemini' },
      { key: 'claude', label: 'Claude' },
      { key: 'openai', label: 'OpenAI' },
      { key: 'finmind', label: 'FinMind' },
    ];
    listEl.innerHTML = items
      .map((item) => {
        const isFinmind = item.key === 'finmind';
        const savedVal = isFinmind
          ? modalClearAllFlag
            ? ''
            : modalSavedFinmind
          : modalClearAllFlag
          ? ''
          : modalSavedKeys[item.key];
        const isActiveTyped = isFinmind ? Boolean(typedFm) : item.key === activeProv && Boolean(typedAi);
        const typedDetected = !isFinmind && isActiveTyped ? detectApiKeyProvider(typedAi) : null;
        const isPendingValid = isActiveTyped && (isFinmind || !typedDetected || typedDetected === item.key);
        const displayVal = isPendingValid ? (isFinmind ? typedFm : typedAi) : savedVal;
        const hasVal = Boolean(displayVal);
        const masked = hasVal ? maskKey(displayVal) : '未設定';
        const badgeText = isPendingValid ? '待儲存' : hasVal ? formatKeySourceText(sources[item.key] || 'vault') : '未設定';
        const badgeCls = isPendingValid
          ? 'bg-sky-500/15 text-sky-300'
          : hasVal
          ? 'bg-emerald-500/15 text-emerald-300'
          : 'bg-slate-800 text-slate-400';
        const verTs = isFinmind ? '' : modalVerifiedAt[item.key] || '';
        const verText = verTs && !isPendingValid ? formatVerifiedText(verTs) : '';

        const savedDetected = !isFinmind && savedVal ? detectApiKeyProvider(savedVal) : null;
        const isMisplaced = Boolean(savedDetected && savedDetected !== item.key);
        const misplacedHtml = isMisplaced
          ? `<div class="mt-1 text-[10px] text-amber-300">⚠️ 格式屬 ${escapeHtml(providerLabel(savedDetected))}，疑存錯位置</div>
             <div class="mt-1"><button type="button" data-fix-misplaced-from="${escapeHtml(item.key)}" data-fix-misplaced-to="${escapeHtml(savedDetected)}" class="px-2 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-semibold transition">移至 ${escapeHtml(providerLabel(savedDetected))}</button></div>`
          : '';

        return `
          <div class="rounded-lg border ${isMisplaced ? 'border-amber-500/50 bg-amber-500/10' : 'border-slate-800 bg-slate-950/70'} px-2.5 py-2 flex flex-col gap-0.5">
            <div class="flex items-center justify-between gap-2">
              <span class="font-semibold text-slate-200">${escapeHtml(item.label)}</span>
              <span class="text-[10px] px-1.5 py-0.5 rounded ${badgeCls}">${escapeHtml(badgeText)}</span>
            </div>
            <div class="font-mono text-[10px] ${hasVal ? 'text-sky-300' : 'text-slate-500'}">${escapeHtml(masked)}</div>
            ${verText ? `<div class="text-[10px] text-slate-400">${escapeHtml(verText)}</div>` : ''}
            ${misplacedHtml}
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('[data-fix-misplaced-from][data-fix-misplaced-to]').forEach((btn) => {
      btn.addEventListener('click', () => {
        moveMisplacedKey(btn.dataset.fixMisplacedFrom || '', btn.dataset.fixMisplacedTo || '');
      });
    });
  }

  function resolvePreferredModelForModal(prov, catalog) {
    const savedPick = modalDraftModels[prov] || '';
    const hasExplicit = Boolean(modalUserSelectedModels[prov]);
    if (hasExplicit && savedPick) return savedPick;
    return catalog?.visible?.[0]?.id || savedPick;
  }

  function highlightSelectedCard(modelId) {
    const grid = document.getElementById('cfgModelCardsGrid');
    if (!grid) return;
    grid.querySelectorAll('.model-card').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.modelId === modelId);
    });
  }

  function renderModelCards(catalog, selectedId) {
    const grid = document.getElementById('cfgModelCardsGrid');
    if (!grid) return;
    const list = catalog?.visible || [];
    if (list.length === 0) {
      grid.innerHTML = `<div class="text-[11px] text-slate-400 py-2">暫無可用模型，請使用上方「自訂輸入模型 ID」。</div>`;
      return;
    }
    grid.innerHTML = list
      .map((m) => {
        const isSel = m.id === selectedId;
        const tagsHtml = (m.tags || [])
          .map((t) => `<span class="model-tag ${TAG_CLASS_MAP[t.kind] || 'model-tag-older'}">${escapeHtml(t.text)}</span>`)
          .join('');
        const ymHtml = m.ymTag ? `<span class="model-card-meta">${escapeHtml(m.ymTag)}</span>` : '';
        const priceHtml = m.advisorPrice
          ? `<span class="model-price-pill" title="AI 查詢參考價格">${escapeHtml(m.advisorPrice)}</span>`
          : '';
        const rightMetaHtml = priceHtml || ymHtml
          ? `<div class="model-card-header-right">${priceHtml}${ymHtml}</div>`
          : '';
        return `
          <button type="button" data-model-id="${escapeHtml(m.id)}" class="model-card${isSel ? ' is-selected' : ''}${m.advisorAvoid ? ' is-avoid' : ''}">
            <div class="model-card-header">
              <span class="model-card-id" title="${escapeHtml(m.id)}">${escapeHtml(m.id)}</span>
              ${rightMetaHtml}
            </div>
            <div class="model-card-tags">${tagsHtml}</div>
            <div class="model-card-desc">${escapeHtml(m.desc)}</div>
          </button>`;
      })
      .join('');

    grid.querySelectorAll('.model-card').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mid = btn.dataset.modelId || '';
        if (!mid) return;
        const sel = document.getElementById('cfgModelSelect');
        const inp = document.getElementById('cfgModelCustom');
        if (sel) sel.value = mid;
        if (inp) {
          inp.value = mid;
          inp.classList.add('hidden');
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
    const cached = (cfg.cachedModels && cfg.cachedModels[prov]) || [];
    const metaMap = (cfg.cachedModelMeta && cfg.cachedModelMeta[prov]) || {};
    const sourceEntries = cached.map((id) => ({ id, ...(metaMap[id] || {}) }));

    const olderLbl = document.getElementById('cfgShowOlderModelsLabel');
    const filterNote = document.getElementById('cfgModelFilterNote');
    const appliedBar = document.getElementById('cfgAdvisorAppliedBar');
    const appliedText = document.getElementById('cfgAdvisorAppliedText');
    const sel = document.getElementById('cfgModelSelect');
    const inp = document.getElementById('cfgModelCustom');
    const grid = document.getElementById('cfgModelCardsGrid');
    if (!sel || !inp) return;

    if (sourceEntries.length === 0) {
      modalVisibleModels = [];
      if (appliedBar) appliedBar.classList.add('hidden');
      if (olderLbl) olderLbl.textContent = '顯示較舊與快照';
      if (filterNote) {
        filterNote.textContent = '';
        filterNote.classList.add('hidden');
      }
      const placeholderTxt =
        prov === 'ollama'
          ? '（請點下方「測試連線」載入本機模型）'
          : '（請先貼上 API Key 自動載入最新模型）';
      sel.innerHTML =
        `<option value="">${placeholderTxt}</option>` +
        `<option value="__custom__">✏️ 自訂輸入模型 ID...</option>`;

      const desired = targetModel || modalDraftModels[prov] || '';
      if (desired && modalUserSelectedModels[prov]) {
        sel.value = '__custom__';
        inp.value = desired;
        inp.classList.remove('hidden');
      } else {
        sel.value = '';
        inp.value = '';
        inp.classList.add('hidden');
      }
      if (grid) {
        const emptyMsg =
          prov === 'ollama'
            ? '尚未載入本機 Ollama 模型。確認服務已啟動並放行 CORS 後，點擊下方「🔌 測試連線」即可自動偵測。'
            : '貼上 API Key 後會自動向官方 API 載入近 12 個月釋出模型與動態標籤，亦可切換上方「自訂輸入模型 ID」。';
        grid.innerHTML = `<div class="model-empty-card">${emptyMsg}</div>`;
      }
      syncModelAdvisorButton(prov);
      return;
    }

    const advisorNote =
      prov === 'ollama' ? null : (cfg.modelAdvisorNotes && cfg.modelAdvisorNotes[prov]) || null;
    const catalog = buildDynamicModelCatalog(prov, sourceEntries, {
      includeOlder: modalShowOlderModels,
      advisorNote,
    });
    modalVisibleModels = prov === 'ollama' ? [] : (Array.isArray(catalog.visible) ? catalog.visible.slice() : []);

    if (appliedBar && appliedText) {
      if (advisorNote && prov !== 'ollama') {
        let dateLabel = '';
        if (advisorNote.updatedAt) {
          try {
            const d = new Date(advisorNote.updatedAt);
            dateLabel = `${d.getMonth() + 1}/${d.getDate()}`;
          } catch (_) {}
        }
        const primaryTxt = advisorNote.primary ? `｜主力：${advisorNote.primary}` : '';
        appliedText.textContent = `已套用網頁 AI 建議${dateLabel ? `（${dateLabel}）` : ''}${primaryTxt}（已自動置頂排序）`;
        appliedBar.classList.remove('hidden');
      } else {
        appliedText.textContent = '';
        appliedBar.classList.add('hidden');
      }
    }

    if (olderLbl) {
      olderLbl.textContent =
        !modalShowOlderModels && catalog.olderCount > 0
          ? `顯示較舊與快照（+${catalog.olderCount}）`
          : '顯示較舊與快照';
    }
    if (filterNote) {
      if (catalog.fallbackToAll) {
        filterNote.textContent = '目前清單無近 12 個月日期紀錄，已自動顯示全部可用模型。';
        filterNote.classList.remove('hidden');
      } else {
        filterNote.textContent = '';
        filterNote.classList.add('hidden');
      }
    }

    const seen = new Set(catalog.visible.map((m) => m.id));
    sel.innerHTML =
      catalog.visible
        .map((m) => {
          const badges = [...m.statusTags, m.capability, m.advisorPrice].filter(Boolean).join('・');
          const label = badges ? `${m.id}（${badges}｜${m.desc}）` : `${m.id}（${m.desc}）`;
          return `<option value="${escapeHtml(m.id)}">${escapeHtml(label)}</option>`;
        })
        .join('') + `<option value="__custom__">✏️ 自訂輸入模型 ID...</option>`;

    const desired = targetModel || resolvePreferredModelForModal(prov, catalog);
    let selectedCardId = '';
    if (seen.has(desired)) {
      sel.value = desired;
      inp.value = desired;
      inp.classList.add('hidden');
      selectedCardId = desired;
    } else if (desired && modalUserSelectedModels[prov]) {
      sel.value = '__custom__';
      inp.value = desired;
      inp.classList.remove('hidden');
    } else if (catalog.visible[0]) {
      sel.value = catalog.visible[0].id;
      inp.value = catalog.visible[0].id;
      inp.classList.add('hidden');
      selectedCardId = catalog.visible[0].id;
    }

    renderModelCards(catalog, selectedCardId);
    syncModelAdvisorButton(prov);
  }

  function recordVerifiedTimestamp(prov) {
    const nowIso = new Date().toISOString();
    modalVerifiedAt[prov] = nowIso;
    const prev = getEffectiveConfig();
    const nextVerified = { ...(prev.verifiedAt || {}), ...modalVerifiedAt };
    saveConfig({
      ...prev,
      verifiedAt: nextVerified,
    });
    const verEl = document.getElementById('cfgKeyLastVerified');
    if (verEl && prov === modalActiveProvider) verEl.textContent = formatVerifiedText(nowIso);
    renderKeysStatusList();
  }

  async function autoRefreshModelsForModal(prov, isManualTest = false) {
    if (isDemoModeActive()) {
      const statEl = document.getElementById('cfgModelLoadStatus');
      if (statEl) {
        statEl.className = 'text-[11px] text-sky-300';
        statEl.textContent = '示範模式：使用內建模擬 AI 報告';
      }
      return;
    }
    const statEl = document.getElementById('cfgModelLoadStatus');
    const cloudStatEl = document.getElementById('cfgCloudTestStatus');
    const modal = document.getElementById('keyConfigModal');
    const seq = ++modalModelLoadSeq;
    const activeProv = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
    const typed = prov === activeProv ? sanitizeApiKey(document.getElementById('cfgApiKey')?.value || '') : '';
    const effectiveKey =
      prov === 'ollama'
        ? ''
        : typed || (!modalClearAllFlag ? modalSavedKeys[prov] : '');

    if (prov !== 'ollama' && !effectiveKey) {
      if (statEl) {
        statEl.className = 'text-[11px] text-slate-500';
        statEl.textContent = '請先輸入 API Key 再重新載入';
      }
      if (isManualTest && cloudStatEl) {
        delete cloudStatEl.dataset.formatWarn;
        cloudStatEl.className = 'text-[11px] text-amber-300';
        cloudStatEl.textContent = '請先輸入或綁定 API Key';
      }
      return;
    }

    if (prov !== 'ollama') {
      const detected = detectApiKeyProvider(effectiveKey);
      if (detected && detected !== prov) {
        if (statEl) {
          statEl.className = 'text-[11px] text-amber-300';
          statEl.textContent = `金鑰格式屬 ${providerLabel(detected)}，已略過載入`;
        }
        if (cloudStatEl) {
          delete cloudStatEl.dataset.formatWarn;
          cloudStatEl.className = 'text-[11px] text-amber-300';
          cloudStatEl.textContent = `⚠️ 偵測為 ${providerLabel(detected)} 金鑰，與目前選擇的 ${providerLabel(prov)} 不符`;
        }
        return;
      }
    }

    const prevCfg = getEffectiveConfig();
    const ep = (prevCfg.endpoints && prevCfg.endpoints[prov]) || '';
    if (statEl) {
      statEl.className = 'text-[11px] text-sky-400';
      statEl.textContent = '⏳ 自動更新中...';
    }
    if (isManualTest && cloudStatEl) {
      delete cloudStatEl.dataset.formatWarn;
      cloudStatEl.className = 'text-[11px] text-sky-300';
      cloudStatEl.textContent = '⏳ 正在連線驗證...';
    }
    try {
      const list = await fetchAvailableModels(prov, effectiveKey, ep);
      if (seq !== modalModelLoadSeq) return;
      if (!modal || modal.classList.contains('hidden')) return;
      if (document.getElementById('cfgProvider')?.value !== prov) return;

      const updatedCfg = getEffectiveConfig();
      const metaMap = (updatedCfg.cachedModelMeta && updatedCfg.cachedModelMeta[prov]) || {};
      const catalog = buildDynamicModelCatalog(prov, list, { metaMap, includeOlder: modalShowOlderModels });
      const nextPick =
        modalUserSelectedModels[prov] && modalDraftModels[prov] && list.includes(modalDraftModels[prov])
          ? modalDraftModels[prov]
          : catalog.visible[0]?.id || list[0];
      modalDraftModels[prov] = nextPick;
      populateModelOptions(prov, nextPick);
      recordVerifiedTimestamp(prov);
      if (statEl) {
        statEl.className = 'text-[11px] text-emerald-400';
        statEl.textContent = `✓ 已更新 ${catalog.visible.length}/${list.length} 個模型`;
      }
      if (isManualTest && cloudStatEl) {
        delete cloudStatEl.dataset.formatWarn;
        cloudStatEl.className = 'text-[11px] text-emerald-400 font-semibold';
        cloudStatEl.textContent = `✓ 連線成功（取得 ${list.length} 個模型）`;
      }
    } catch (err) {
      if (seq !== modalModelLoadSeq) return;
      if (statEl) {
        statEl.className = 'text-[11px] text-slate-400';
        statEl.textContent = '使用快取／預設清單';
      }
      if (isManualTest && cloudStatEl) {
        delete cloudStatEl.dataset.formatWarn;
        cloudStatEl.className = 'text-[11px] text-rose-400';
        let errTxt = err && err.message ? String(err.message) : '請確認金鑰與配額';
        if (effectiveKey && effectiveKey.length >= 6) errTxt = errTxt.split(effectiveKey).join('[REDACTED]');
        errTxt = errTxt
          .replace(/\bsk-(?:ant-)?[0-9A-Za-z_-]{8,}\b/g, '[REDACTED]')
          .replace(/\bAIza[0-9A-Za-z_-]{16,}\b/g, '[REDACTED]')
          .replace(/\bAQ\.[0-9A-Za-z_.-]{16,}\b/g, '[REDACTED]');
        cloudStatEl.textContent = `✕ 連線失敗：${errTxt}`;
      }
    }
  }

  function syncKeyApplyLinks() {
    const prov = document.getElementById('cfgProvider')?.value || 'gemini';
    const typedAi = document.getElementById('cfgApiKey')?.value.trim() || '';
    const typedFm = document.getElementById('cfgFinmindToken')?.value.trim() || '';
    const btnAi = document.getElementById('btnApplyAiKey');
    const btnRm = document.getElementById('btnRemoveCurrentKey');
    const btnFm = document.getElementById('btnApplyFinmindToken');
    const lblAi = document.getElementById('cfgApiKeyLabel');
    const inpAi = document.getElementById('cfgApiKey');
    const inpFm = document.getElementById('cfgFinmindToken');
    const verEl = document.getElementById('cfgKeyLastVerified');

    const hasExistingAi = !modalClearAllFlag && Boolean(modalSavedKeys[prov]);
    const hasExistingFm = !modalClearAllFlag && Boolean(modalSavedFinmind);
    const hasAnyAi = Boolean(typedAi) || hasExistingAi;
    const hasAnyFm = Boolean(typedFm) || hasExistingFm;

    if (lblAi) {
      lblAi.textContent =
        prov === 'claude' ? '3. Claude API Key' : prov === 'openai' ? '3. OpenAI API Key' : '3. Gemini API Key';
    }
    if (inpAi) {
      const maskTail = hasExistingAi ? maskKey(modalSavedKeys[prov]) : '';
      inpAi.placeholder = hasExistingAi
        ? `已綁定（${maskTail}）· 留空不變`
        : prov === 'claude'
        ? '貼上 Claude API Key (sk-ant-...)'
        : prov === 'openai'
        ? '貼上 OpenAI API Key (sk-...)'
        : '貼上 Gemini API Key (AQ. 或 AIza...)';
    }
    if (inpFm) {
      const maskFm = hasExistingFm ? maskKey(modalSavedFinmind) : '';
      inpFm.placeholder = hasExistingFm
        ? `已綁定（${maskFm}）· 留空不變`
        : '選填，未填使用免費公開額度';
    }
    if (btnRm) {
      btnRm.classList.toggle('hidden', prov === 'ollama' || !hasExistingAi);
    }
    if (verEl) {
      verEl.textContent = prov === 'ollama' ? '' : formatVerifiedText(modalVerifiedAt[prov]);
    }

    if (btnAi) {
      if (hasAnyAi || prov === 'ollama') {
        btnAi.classList.add('hidden');
      } else {
        btnAi.classList.remove('hidden');
        btnAi.textContent = '申請 API KEY';
        if (prov === 'claude') {
          btnAi.href = 'https://console.anthropic.com/settings/keys';
        } else if (prov === 'openai') {
          btnAi.href = 'https://platform.openai.com/api-keys';
        } else {
          btnAi.href = 'https://aistudio.google.com/apikey';
        }
      }
    }
    if (btnFm) {
      btnFm.classList.toggle('hidden', isDemoModeActive() || hasAnyFm);
    }
    applyDemoKeyLockState();
    renderKeysStatusList();
  }

  function applyDemoKeyLockState() {
    const demo = isDemoModeActive();
    document.getElementById('cfgDemoKeyLockBanner')?.classList.toggle('hidden', !demo);

    const lockInput = (id, demoPlaceholder, normalPlaceholder) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.disabled = demo;
      el.readOnly = demo;
      if (demo) {
        el.value = '';
        el.placeholder = demoPlaceholder;
      } else if (normalPlaceholder) {
        el.placeholder = normalPlaceholder;
      }
      el.classList.toggle('opacity-50', demo);
      el.classList.toggle('cursor-not-allowed', demo);
    };
    lockInput('cfgApiKey', '線上示範模式已停用（請勿貼上真實 API Key）', '貼上 API Key...');
    lockInput('cfgFinmindToken', '線上示範模式已停用（請勿貼上真實 FinMind Token）', '選填，未填使用免費公開額度');

    const lockBtnIds = [
      'cfgSessionOnlyKeys',
      'btnTestCloudKey',
      'btnRefreshModels',
      'btnTestOllama',
      'btnClearAllKeys',
      'btnRemoveCurrentKey',
    ];
    for (const id of lockBtnIds) {
      const el = document.getElementById(id);
      if (!el) continue;
      el.disabled = demo;
      el.classList.toggle('opacity-50', demo);
      el.classList.toggle('cursor-not-allowed', demo);
    }

    if (demo) {
      const srcEl = document.getElementById('cfgSourceInfo');
      if (srcEl) srcEl.textContent = '來源：線上示範模式（已停用金鑰輸入）';
      const statEl = document.getElementById('cfgModelLoadStatus');
      if (statEl) {
        statEl.className = 'text-[11px] text-sky-300';
        statEl.textContent = '示範模式：使用內建模擬 AI 報告';
      }
    }
  }

  function syncKeyModalVisibility(preferredModel) {
    const prov = document.getElementById('cfgProvider')?.value || 'gemini';
    document.getElementById('cfgApiKeyWrap')?.classList.toggle('hidden', prov === 'ollama');
    document.getElementById('cfgQuotaTipBanner')?.classList.toggle('hidden', prov === 'ollama');
    document.getElementById('cfgOllamaGuide')?.classList.toggle('hidden', prov !== 'ollama');
    document.getElementById('cfgClaudeGuide')?.classList.toggle('hidden', prov !== 'claude');
    document.getElementById('cfgGeminiSearchWrap')?.classList.toggle('hidden', prov !== 'gemini');
    const ollamaStat = document.getElementById('cfgOllamaTestStatus');
    if (ollamaStat) ollamaStat.textContent = '';
    const cloudStat = document.getElementById('cfgCloudTestStatus');
    if (cloudStat) cloudStat.textContent = '';
    populateModelOptions(prov, preferredModel);
    syncModelAdvisorButton(prov);
    syncKeyApplyLinks();
  }

  function commitSaveConfig() {
    if (isDemoModeActive()) {
      document.getElementById('keyConfigModal')?.classList.add('hidden');
      notify('線上示範模式已停用金鑰儲存；AI 分析會使用內建模擬報告', 'info');
      return;
    }
    const prev = getEffectiveConfig();
    const prov = document.getElementById('cfgProvider').value;
    modalActiveProvider = prov;
    const selVal = document.getElementById('cfgModelSelect').value;
    const modelVal = selVal === '__custom__' ? document.getElementById('cfgModelCustom').value.trim() : selVal;
    if (!modelVal) {
      notify('請選擇或輸入模型名稱', 'warn');
      return;
    }
    const typedAi = sanitizeApiKey(document.getElementById('cfgApiKey')?.value || '');
    const typedFm = sanitizeApiKey(document.getElementById('cfgFinmindToken')?.value || '');
    if (prov !== 'ollama' && typedAi) {
      const detected = detectApiKeyProvider(typedAi);
      if (detected && detected !== prov) {
        updateKeyFormatWarning(prov, typedAi);
        notify(`這組金鑰格式屬於 ${providerLabel(detected)}，無法儲存至 ${providerLabel(prov)}`, 'warn');
        return;
      }
    }

    const resolveOtherKey = (p) => sanitizeApiKey(modalClearAllFlag ? '' : modalSavedKeys[p] || '');
    const nextApiKeys = {
      gemini: prov === 'gemini' && typedAi ? typedAi : resolveOtherKey('gemini'),
      claude: prov === 'claude' && typedAi ? typedAi : resolveOtherKey('claude'),
      openai: prov === 'openai' && typedAi ? typedAi : resolveOtherKey('openai'),
    };
    const finalFm = sanitizeApiKey(typedFm || (modalClearAllFlag ? '' : modalSavedFinmind || ''));
    const sessionOnlyKeys = Boolean(document.getElementById('cfgSessionOnlyKeys')?.checked);
    const geminiSearchGrounding = Boolean(document.getElementById('cfgGeminiSearchGrounding')?.checked);

    const nextModels = {
      ...(prev.models || {}),
      ...modalDraftModels,
      [prov]: modelVal,
    };
    const nextEndpoints = { ...(prev.endpoints || {}) };
    const activeEndpoint = prov === 'gemini' || prov === 'claude' ? '' : nextEndpoints[prov] || '';

    saveConfig({
      provider: prov,
      endpoint: activeEndpoint,
      model: modelVal,
      sessionOnlyKeys,
      geminiSearchGrounding,
      apiKey: prov === 'ollama' ? '' : nextApiKeys[prov],
      apiKeys: nextApiKeys,
      models: nextModels,
      endpoints: nextEndpoints,
      finmindToken: finalFm,
      cachedModels: prev.cachedModels || {},
      cachedModelMeta: prev.cachedModelMeta || {},
      userSelectedModels: { ...(prev.userSelectedModels || {}), ...modalUserSelectedModels },
      modelAdvisorNotes: prev.modelAdvisorNotes || {},
      verifiedAt: { ...(prev.verifiedAt || {}), ...modalVerifiedAt },
    });
    modalSavedKeys = { ...nextApiKeys };
    modalSavedFinmind = finalFm;
    modalClearAllFlag = false;
    document.getElementById('cfgApiKey').value = '';
    document.getElementById('cfgFinmindToken').value = '';
    updateKeyFormatWarning(prov, '');
    closeInlineConfirm();
    document.getElementById('keyConfigModal').classList.add('hidden');
    emitKeyStatusDot();
    emitRefreshActiveAiView();
    const provText = providerLabel(prov);
    notify(
      sessionOnlyKeys
        ? `已將 ${provText} 設定設為僅本次記憶體保留（絕不寫入專案檔或 Git，模型：${modelVal}）`
        : `已將 ${provText} 設定加密儲存至本機金庫（絕不寫入專案檔或 Git，模型：${modelVal}）`,
      'success',
    );
  }

  function openKeyConfigModal() {
    ensureKeyConfigModalMounted();
    bindKeyModalEvents();
    clearKeyInputTimer();
    const cfg = getEffectiveConfig();
    modalActiveProvider = cfg.provider || 'gemini';
    modalSavedKeys = {
      gemini: (cfg.apiKeys && cfg.apiKeys.gemini) || '',
      claude: (cfg.apiKeys && cfg.apiKeys.claude) || '',
      openai: (cfg.apiKeys && cfg.apiKeys.openai) || '',
    };
    modalSavedFinmind = cfg.finmindToken || '';
    modalClearAllFlag = false;
    modalShowOlderModels = false;
    modalVerifiedAt = { ...(cfg.verifiedAt || {}) };
    closeInlineConfirm();

    const chkOlder = document.getElementById('cfgShowOlderModels');
    if (chkOlder) chkOlder.checked = false;

    modalDraftModels = {
      gemini: (cfg.models && cfg.models.gemini) || '',
      claude: (cfg.models && cfg.models.claude) || '',
      openai: (cfg.models && cfg.models.openai) || '',
      ollama: (cfg.models && cfg.models.ollama) || '',
    };
    const savedPicked = cfg.userSelectedModels || {};
    modalUserSelectedModels = {
      gemini: Boolean(savedPicked.gemini),
      claude: Boolean(savedPicked.claude),
      openai: Boolean(savedPicked.openai),
      ollama: Boolean(savedPicked.ollama),
    };

    document.getElementById('cfgProvider').value = modalActiveProvider;
    document.getElementById('cfgApiKey').value = '';
    document.getElementById('cfgFinmindToken').value = '';
    updateKeyFormatWarning(modalActiveProvider, '');
    const chkSess = document.getElementById('cfgSessionOnlyKeys');
    if (chkSess) chkSess.checked = Boolean(cfg.sessionOnlyKeys);
    const chkGround = document.getElementById('cfgGeminiSearchGrounding');
    if (chkGround) chkGround.checked = Boolean(cfg.geminiSearchGrounding);
    document.getElementById('cfgSourceInfo').textContent = `來源：${formatKeySourceText(cfg.keySource)}`;
    syncKeyModalVisibility(modalUserSelectedModels[modalActiveProvider] ? modalDraftModels[modalActiveProvider] : '');
    syncKeyApplyLinks();
    document.getElementById('keyConfigModal').classList.remove('hidden');
    autoRefreshModelsForModal(modalActiveProvider, false);
  }

  function bindKeyModalEvents() {
    ensureKeyConfigModalMounted();
    if (bound) return;
    bound = true;

    document.getElementById('btnOpenKeyModal')?.addEventListener('click', openKeyConfigModal);
    document.getElementById('btnCloseKeyModal')?.addEventListener('click', () => {
      clearKeyInputTimer();
      closeInlineConfirm();
      closeModelAdvisorModal();
      document.getElementById('keyConfigModal')?.classList.add('hidden');
    });
    document.getElementById('btnCancelKeyModal')?.addEventListener('click', () => {
      clearKeyInputTimer();
      closeInlineConfirm();
      closeModelAdvisorModal();
      document.getElementById('keyConfigModal')?.classList.add('hidden');
    });
    const keyModalOverlay = document.getElementById('keyConfigModal');
    if (keyModalOverlay) {
      keyModalOverlay.addEventListener('click', (e) => {
        if (e.target === keyModalOverlay) {
          clearKeyInputTimer();
          closeInlineConfirm();
          closeModelAdvisorModal();
          keyModalOverlay.classList.add('hidden');
        }
      });
    }
    document.getElementById('btnOpenModelAdvisor')?.addEventListener('click', openModelAdvisorModal);
    document.getElementById('btnCloseModelAdvisor')?.addEventListener('click', closeModelAdvisorModal);
    document.getElementById('btnCloseModelAdvisorBottom')?.addEventListener('click', closeModelAdvisorModal);
    const advisorOverlay = document.getElementById('modelAdvisorModal');
    if (advisorOverlay) {
      advisorOverlay.addEventListener('click', (e) => {
        if (e.target === advisorOverlay) closeModelAdvisorModal();
      });
    }
    document.getElementById('btnModelAdvisorCopyPrompt')?.addEventListener('click', async () => {
      const txt = document.getElementById('modelAdvisorPromptPreview')?.value || '';
      const statusEl = document.getElementById('modelAdvisorCopyStatus');
      try {
        await navigator.clipboard.writeText(txt);
        if (statusEl) statusEl.textContent = '✅ 已複製！請按 Ctrl+V 貼給網頁 AI';
        notify('已複製模型比較提問到剪貼簿！', 'success');
      } catch (_) {
        if (statusEl) statusEl.textContent = '請展開預覽手動 Ctrl+A / Ctrl+C';
      }
    });
    document.getElementById('btnModelAdvisorApplyReply')?.addEventListener('click', () => {
      const prov = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
      const rawText = document.getElementById('modelAdvisorReplyInput')?.value || '';
      const errEl = document.getElementById('modelAdvisorApplyErr');
      const prev = getEffectiveConfig();
      const cached = (prev.cachedModels && prev.cachedModels[prov]) || [];
      const allowedSet = new Set([...cached, ...modalVisibleModels.map((m) => m.id)]);
      try {
        const parsed = parseModelAdvisorReply(rawText, Array.from(allowedSet));
        if (errEl) {
          errEl.textContent = '';
          errEl.classList.add('hidden');
        }
        const nextAdvisorNotes = { ...(prev.modelAdvisorNotes || {}), [prov]: parsed };
        saveConfig({
          ...prev,
          modelAdvisorNotes: nextAdvisorNotes,
        });
        const sel = document.getElementById('cfgModelSelect');
        const currentPick =
          sel?.value === '__custom__' ? document.getElementById('cfgModelCustom')?.value.trim() : sel?.value;
        const canAutoSelectPrimary = Boolean(parsed.primary && allowedSet.has(parsed.primary));
        if (canAutoSelectPrimary) {
          modalUserSelectedModels[prov] = true;
          modalDraftModels[prov] = parsed.primary;
        }
        populateModelOptions(prov, canAutoSelectPrimary ? parsed.primary : currentPick || '');
        closeModelAdvisorModal();
        notify(
          canAutoSelectPrimary
            ? `已更新 ${providerLabel(prov)} 模型推薦與說明，並預選主力 ${parsed.primary}（記得按「儲存」套用設定）`
            : `已更新 ${providerLabel(prov)} 模型推薦與說明（已自動置頂排序）`,
          'success'
        );
      } catch (err) {
        if (errEl) {
          errEl.textContent = err && err.message ? err.message : '解析失敗，請確認貼上的回覆內容';
          errEl.classList.remove('hidden');
        }
      }
    });
    document.getElementById('btnClearModelAdvisorNote')?.addEventListener('click', () => {
      const prov = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
      const prev = getEffectiveConfig();
      const nextAdvisorNotes = { ...(prev.modelAdvisorNotes || {}) };
      delete nextAdvisorNotes[prov];
      saveConfig({
        ...prev,
        modelAdvisorNotes: nextAdvisorNotes,
      });
      const sel = document.getElementById('cfgModelSelect');
      const currentPick =
        sel?.value === '__custom__' ? document.getElementById('cfgModelCustom')?.value.trim() : sel?.value;
      populateModelOptions(prov, currentPick || '');
      notify(`已清除 ${providerLabel(prov)} 的 AI 選型建議，恢復預設排序`, 'info');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const advEl = document.getElementById('modelAdvisorModal');
        if (advEl && !advEl.classList.contains('hidden')) {
          closeModelAdvisorModal();
        }
      }
    });
    document.getElementById('btnSwitchDetectedProvider')?.addEventListener('click', (e) => {
      const targetProv = e.currentTarget?.dataset?.targetProvider || '';
      const typed = sanitizeApiKey(document.getElementById('cfgApiKey')?.value || '');
      if (targetProv && typed) {
        switchToDetectedProvider(targetProv, typed);
      }
    });
    document.getElementById('btnCancelKeyConfirm')?.addEventListener('click', closeInlineConfirm);
    document.getElementById('btnProceedKeyConfirm')?.addEventListener('click', () => {
      const fn = pendingConfirmAction;
      closeInlineConfirm();
      if (typeof fn === 'function') fn();
    });
    document.getElementById('btnRefreshModels')?.addEventListener('click', () => {
      autoRefreshModelsForModal(modalActiveProvider, false);
    });
    document.getElementById('btnTestCloudKey')?.addEventListener('click', () => {
      autoRefreshModelsForModal(modalActiveProvider, true);
    });
    document.getElementById('cfgShowOlderModels')?.addEventListener('change', (e) => {
      modalShowOlderModels = Boolean(e.target.checked);
      const sel = document.getElementById('cfgModelSelect');
      const cur = sel?.value === '__custom__' ? document.getElementById('cfgModelCustom')?.value.trim() : sel?.value;
      populateModelOptions(modalActiveProvider, cur || '');
    });
    document.getElementById('cfgProvider')?.addEventListener('change', (e) => {
      clearKeyInputTimer();
      const prevProv = modalActiveProvider;
      const nextProv = e.target.value;
      const prevSel = document.getElementById('cfgModelSelect').value;
      const prevModelVal = prevSel === '__custom__' ? document.getElementById('cfgModelCustom').value.trim() : prevSel;
      const typedPrev = sanitizeApiKey(document.getElementById('cfgApiKey').value || '');
      const detectedPrev = detectApiKeyProvider(typedPrev);
      if (prevProv && prevModelVal) {
        modalDraftModels[prevProv] = prevModelVal;
      }

      modalActiveProvider = nextProv;
      modalShowOlderModels = false;
      closeInlineConfirm();
      const chkOlder = document.getElementById('cfgShowOlderModels');
      if (chkOlder) chkOlder.checked = false;

      const inpAi = document.getElementById('cfgApiKey');
      if (nextProv !== 'ollama' && typedPrev && detectedPrev === nextProv) {
        inpAi.value = typedPrev;
      } else {
        inpAi.value = '';
        if (typedPrev && prevProv && prevProv !== 'ollama' && prevProv !== nextProv) {
          notify(`已切換至 ${providerLabel(nextProv)}（未儲存的 ${providerLabel(prevProv)} 金鑰輸入未寫入）`, 'info');
        }
      }

      const carryKey = sanitizeApiKey(inpAi.value || '');
      const hasBound =
        nextProv === 'ollama' ||
        Boolean(carryKey) ||
        (!modalClearAllFlag && Boolean(modalSavedKeys[nextProv]));
      document.getElementById('cfgSourceInfo').textContent =
        nextProv === 'ollama'
          ? '來源：本機免 Key'
          : carryKey
          ? `來源：${providerLabel(nextProv)} 待儲存`
          : hasBound
          ? `來源：${nextProv.toUpperCase()} 已綁定`
          : `來源：${nextProv.toUpperCase()} 未設定`;
      syncKeyModalVisibility(modalUserSelectedModels[nextProv] ? modalDraftModels[nextProv] : '');
      updateKeyFormatWarning(nextProv, carryKey);
      autoRefreshModelsForModal(nextProv, false);
    });
    document.getElementById('cfgApiKey')?.addEventListener('input', (e) => {
      modalActiveProvider = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
      if (modalActiveProvider && modalActiveProvider !== 'ollama') {
        const val = sanitizeApiKey(e.target.value || '');
        const detected = detectApiKeyProvider(val);
        updateKeyFormatWarning(modalActiveProvider, e.target.value || '');
        clearKeyInputTimer();
        if (val.length >= 10 && (!detected || detected === modalActiveProvider)) {
          const provSnap = modalActiveProvider;
          modalKeyInputTimer = setTimeout(() => {
            modalKeyInputTimer = null;
            if (modalActiveProvider === provSnap) autoRefreshModelsForModal(provSnap, false);
          }, 500);
        }
      } else {
        updateKeyFormatWarning(modalActiveProvider, '');
      }
      syncKeyApplyLinks();
    });
    document.getElementById('cfgFinmindToken')?.addEventListener('input', () => {
      syncKeyApplyLinks();
    });
    document.getElementById('cfgModelSelect')?.addEventListener('change', (e) => {
      const inp = document.getElementById('cfgModelCustom');
      if (modalActiveProvider) modalUserSelectedModels[modalActiveProvider] = true;
      if (e.target.value === '__custom__') {
        inp.classList.remove('hidden');
        inp.focus();
        highlightSelectedCard('');
      } else {
        inp.classList.add('hidden');
        inp.value = e.target.value;
        if (modalActiveProvider) modalDraftModels[modalActiveProvider] = e.target.value;
        highlightSelectedCard(e.target.value);
      }
    });
    document.getElementById('cfgModelCustom')?.addEventListener('input', (e) => {
      if (modalActiveProvider) {
        modalUserSelectedModels[modalActiveProvider] = true;
        modalDraftModels[modalActiveProvider] = e.target.value.trim();
      }
    });
    document.getElementById('btnRemoveCurrentKey')?.addEventListener('click', () => {
      if (isDemoModeActive()) return;
      const prov = document.getElementById('cfgProvider')?.value || modalActiveProvider;
      if (!prov || prov === 'ollama') return;
      openInlineConfirm(
        `確認刪除 ${prov.toUpperCase()} API 金鑰？`,
        `刪除後將影響以下功能：${AFFECTED_FEATURES_TEXT}。`,
        () => {
          const prev = getEffectiveConfig();
          const nextKeys = { ...(prev.apiKeys || {}), [prov]: '' };
          const nextVerified = { ...(prev.verifiedAt || {}) };
          delete nextVerified[prov];
          modalSavedKeys[prov] = '';
          delete modalVerifiedAt[prov];
          saveConfig({
            ...prev,
            apiKey: prev.provider === prov ? '' : prev.apiKey,
            apiKeys: nextKeys,
            verifiedAt: nextVerified,
          });
          document.getElementById('cfgApiKey').value = '';
          updateKeyFormatWarning(prov, '');
          document.getElementById('cfgSourceInfo').textContent = `來源：${prov.toUpperCase()} 已刪除`;
          syncKeyApplyLinks();
          emitKeyStatusDot();
          emitRefreshActiveAiView();
          notify(`已刪除 ${prov.toUpperCase()} API 金鑰`, 'info');
        },
      );
    });
    document.getElementById('btnClearAllKeys')?.addEventListener('click', () => {
      if (isDemoModeActive()) return;
      openInlineConfirm(
        '確認清除全部已儲存的 API 金鑰與 FinMind Token？',
        `清除後將影響以下功能：${AFFECTED_FEATURES_TEXT}，並恢復為 FinMind 公開額度。`,
        () => {
          clearKeys();
          modalSavedKeys = { gemini: '', claude: '', openai: '' };
          modalSavedFinmind = '';
          modalVerifiedAt = {};
          modalClearAllFlag = true;
          document.getElementById('cfgApiKey').value = '';
          document.getElementById('cfgFinmindToken').value = '';
          updateKeyFormatWarning(modalActiveProvider, '');
          document.getElementById('cfgSourceInfo').textContent = '來源：已全部清除';
          emitKeyStatusDot();
          syncKeyApplyLinks();
          emitRefreshActiveAiView();
          notify('已清除加密金庫與記憶體中的全部 API Key 與 FinMind Token', 'info');
        },
      );
    });
    document.getElementById('formKeyConfig')?.addEventListener('submit', (e) => {
      e.preventDefault();
      if (isDemoModeActive()) {
        document.getElementById('keyConfigModal')?.classList.add('hidden');
        notify('線上示範模式已停用金鑰儲存；AI 分析會使用內建模擬報告', 'info');
        return;
      }
      const activeProv = document.getElementById('cfgProvider')?.value || modalActiveProvider || 'gemini';
      modalActiveProvider = activeProv;
      const typedAi = sanitizeApiKey(document.getElementById('cfgApiKey')?.value || '');
      if (activeProv !== 'ollama' && typedAi) {
        const detected = detectApiKeyProvider(typedAi);
        if (detected && detected !== activeProv) {
          updateKeyFormatWarning(activeProv, typedAi);
          openInlineConfirm(
            '偵測到金鑰與供應商不符（尚未儲存）',
            `您貼上的金鑰格式屬於 ${providerLabel(detected)}，但目前選擇的是 ${providerLabel(activeProv)}。請先切換至正確的供應商再儲存。`,
            () => switchToDetectedProvider(detected, typedAi),
            `切換至 ${providerLabel(detected)}`,
          );
          return;
        }
      }
      const replacingExisting =
        activeProv !== 'ollama' &&
        Boolean(typedAi) &&
        Boolean(modalSavedKeys[activeProv]) &&
        typedAi !== modalSavedKeys[activeProv];
      if (replacingExisting) {
        openInlineConfirm(
          `確認替換既有 ${providerLabel(activeProv)} API 金鑰？`,
          `替換後將立即影響以下功能：${AFFECTED_FEATURES_TEXT}。建議儲存後點「測試連線」驗證新金鑰。`,
          commitSaveConfig,
        );
        return;
      }
      commitSaveConfig();
    });

    document.getElementById('btnCopyOllamaCmd')?.addEventListener('click', async () => {
      const cmdTxt = document.getElementById('cfgOllamaCmdText')?.textContent || '';
      try {
        await navigator.clipboard.writeText(cmdTxt);
        notify('已複製 Ollama 安裝與環境變數指令！', 'success');
      } catch (_) {
        notify('無法寫入剪貼簿，請手動反白複製指令', 'warn');
      }
    });
    document.getElementById('btnTestOllama')?.addEventListener('click', async () => {
      if (isDemoModeActive()) return;
      const statEl = document.getElementById('cfgOllamaTestStatus');
      if (statEl) {
        statEl.className = 'text-[11px] text-sky-300';
        statEl.textContent = '⏳ 測試連線 http://localhost:11434 ...';
      }
      try {
        const list = await fetchAvailableModels('ollama', '', '');
        const cur = document.getElementById('cfgModelCustom').value.trim();
        populateModelOptions('ollama', list.includes(cur) ? cur : list[0]);
        recordVerifiedTimestamp('ollama');
        if (statEl) {
          statEl.className = 'text-[11px] text-emerald-400 font-semibold';
          statEl.textContent = `✅ 連線成功！已載入 ${list.length} 個本機模型 (${list.slice(0, 3).join(', ')})`;
        }
      } catch (_) {
        if (statEl) {
          statEl.className = 'text-[11px] text-rose-400';
          statEl.textContent = '❌ 無法連線 localhost:11434：請確認已安裝啟動 Ollama 並設 OLLAMA_ORIGINS="*" 後重開';
        }
      }
    });
  }

  const api = {
    openKeyConfigModal,
    bindKeyModalEvents,
  };
  globalThis.__twStockSharedKeyModalSingleton = {
    modalEl,
    statusListeners,
    refreshListeners,
    setToast: (fn) => {
      activeToastFn = typeof fn === 'function' ? fn : activeToastFn;
    },
    api,
  };
  return api;
}
