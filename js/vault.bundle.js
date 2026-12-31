/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
  // src/shared/constants.js
  var KDF_ITERATIONS = 6e5;
  var REC_KDF_ITERATIONS = 2e5;
  var REC_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var VAULT_MAGIC = "TWSTOCK_VAULT_V1";
  var LEGACY_PREFIX = "tw_stock_";
  var VAULT_KEY_PREFIX = "tw_stock_vault_";
  var DEFAULT_IDLE_MINUTES = 15;
  var DEFAULT_REMIND_DAYS = 7;
  var DEFAULT_REMIND_CHANGES = 5;
  var NON_BACKUP_KEYS = /* @__PURE__ */ new Set([
    "tw_stock_versions_v1",
    "tw_stock_hist_price_cache_v1",
    "tw_stock_symbol_dict_v1"
  ]);
  var SILENT_CHANGE_KEYS = /* @__PURE__ */ new Set([
    "tw_stock_versions_v1",
    "tw_stock_hist_price_cache_v1",
    "tw_stock_symbol_dict_v1",
    "tw_stock_analysis_tech_ai_v1",
    "tw_stock_market_ai_v1"
  ]);
  var NON_VAULT_LOCAL_KEYS = /* @__PURE__ */ new Set([
    "tw_stock_ui_prefs_v1",
    "tw_stock_update_check_v1"
  ]);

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

  // src/shared/format.js
  function bytesToB64(bytes) {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    const chunk = 32768;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }
  function b64ToBytes(b64) {
    const bin = atob(b64);
    const u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return u8;
  }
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

  // src/shared/plugins.js
  var SLOTS = ["entryCards", "topLinks", "analysisTabs", "guideSteps", "dockItems"];
  function sortByOrder(list) {
    return [...list].sort((a, b) => {
      const oa = Number.isFinite(Number(a.order)) ? Number(a.order) : 100;
      const ob = Number.isFinite(Number(b.order)) ? Number(b.order) : 100;
      return oa - ob;
    });
  }
  function upsertById(bucket, item) {
    if (!item || typeof item !== "object") {
      throw new Error("Plugin item must be an object");
    }
    const id = String(item.id || "").trim();
    if (!id) {
      throw new Error("Plugin item requires a non-empty string id");
    }
    const normalized = { ...item, id };
    const idx = bucket.findIndex((entry) => entry.id === id);
    if (idx >= 0) {
      bucket[idx] = normalized;
    } else {
      bucket.push(normalized);
    }
    return normalized;
  }
  function createPluginRegistry() {
    const store = {
      entryCards: [],
      topLinks: [],
      analysisTabs: [],
      guideSteps: [],
      dockItems: []
    };
    const listeners = /* @__PURE__ */ new Set();
    function emit(slot) {
      for (const fn of listeners) {
        try {
          fn(slot, getRegistered());
        } catch (_) {
        }
      }
    }
    function sanitizePluginLinkItem(item) {
      if (!item || typeof item !== "object") return item;
      if (item.href === void 0 || item.href === null || String(item.href).trim() === "") {
        return item;
      }
      const safe = sanitizeSafeHref(item.href);
      if (!safe.href) return null;
      return { ...item, href: safe.href };
    }
    function registerEntryCard(card) {
      const cleaned = sanitizePluginLinkItem(card);
      if (!cleaned) return null;
      const item = upsertById(store.entryCards, cleaned);
      emit("entryCards");
      return item;
    }
    function registerTopLink(link) {
      const cleaned = sanitizePluginLinkItem(link);
      if (!cleaned) return null;
      const item = upsertById(store.topLinks, cleaned);
      emit("topLinks");
      return item;
    }
    function registerAnalysisTab(tab) {
      const item = upsertById(store.analysisTabs, tab);
      emit("analysisTabs");
      return item;
    }
    function registerGuideStep(step) {
      const item = upsertById(store.guideSteps, step);
      emit("guideSteps");
      return item;
    }
    function registerDockItem(item) {
      const cleaned = sanitizePluginLinkItem(item);
      if (!cleaned) return null;
      const normalized = upsertById(store.dockItems, cleaned);
      emit("dockItems");
      return normalized;
    }
    function getRegistered(slot) {
      if (slot) {
        if (!SLOTS.includes(slot)) return [];
        return sortByOrder(store[slot]).map((item) => ({ ...item }));
      }
      return {
        entryCards: sortByOrder(store.entryCards).map((item) => ({ ...item })),
        topLinks: sortByOrder(store.topLinks).map((item) => ({ ...item })),
        analysisTabs: sortByOrder(store.analysisTabs).map((item) => ({ ...item })),
        guideSteps: sortByOrder(store.guideSteps).map((item) => ({ ...item })),
        dockItems: sortByOrder(store.dockItems).map((item) => ({ ...item }))
      };
    }
    function onChange(fn) {
      if (typeof fn !== "function") return () => {
      };
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    }
    return {
      registerEntryCard,
      registerTopLink,
      registerAnalysisTab,
      registerGuideStep,
      registerDockItem,
      getRegistered,
      onChange
    };
  }
  var Plugins = createPluginRegistry();

  // src/shared/runtime.js
  var globalErrorInstalled = false;
  var pendingErrorPayload = null;
  function canUseStorage(kind) {
    try {
      const store = globalThis[kind];
      if (!store) return false;
      const probeKey = "__twstock_probe__";
      store.setItem(probeKey, "1");
      store.removeItem(probeKey);
      return true;
    } catch (_) {
      return false;
    }
  }
  function detectBrowserCapabilities() {
    return {
      hasWebCrypto: Boolean(globalThis.crypto && globalThis.crypto.subtle),
      hasIndexedDb: Boolean(globalThis.indexedDB),
      hasLocalStorage: canUseStorage("localStorage"),
      hasSessionStorage: canUseStorage("sessionStorage"),
      hasCompressionStream: typeof globalThis.CompressionStream === "function" && typeof globalThis.DecompressionStream === "function",
      hasFileApi: typeof globalThis.showSaveFilePicker === "function"
    };
  }
  function mountErrorBanner(message, detail = "") {
    if (typeof document === "undefined" || !document.body) {
      pendingErrorPayload = { message, detail };
      return;
    }
    let el = document.getElementById("twGlobalErrorBanner");
    if (!el) {
      el = document.createElement("div");
      el.id = "twGlobalErrorBanner";
      el.className = "global-error-banner";
      el.setAttribute("role", "alert");
      el.innerHTML = '<div class="global-error-content"><div class="global-error-title">系統發生預期外例外</div><div id="twGlobalErrorMsg" class="global-error-msg"></div><div id="twGlobalErrorDetail" class="global-error-detail hidden"></div></div><div class="global-error-actions"><button id="twGlobalErrorReload" type="button" class="global-error-btn global-error-btn-primary">重新整理頁面</button><button id="twGlobalErrorClose" type="button" class="global-error-btn">關閉</button></div>';
      document.body.appendChild(el);
      const reloadBtn = document.getElementById("twGlobalErrorReload");
      const closeBtn = document.getElementById("twGlobalErrorClose");
      if (reloadBtn) {
        reloadBtn.addEventListener("click", () => {
          try {
            globalThis.location.reload();
          } catch (_) {
          }
        });
      }
      if (closeBtn) {
        closeBtn.addEventListener("click", () => {
          el.classList.add("hidden");
        });
      }
    }
    const msgEl = document.getElementById("twGlobalErrorMsg");
    const detailEl = document.getElementById("twGlobalErrorDetail");
    if (msgEl) {
      msgEl.textContent = String(
        message || "頁面執行期間發生未預期的錯誤，建議重新整理頁面後再試一次。"
      );
    }
    if (detailEl) {
      const cleanDetail = String(detail || "").trim();
      if (cleanDetail) {
        detailEl.textContent = cleanDetail;
        detailEl.classList.remove("hidden");
      } else {
        detailEl.textContent = "";
        detailEl.classList.add("hidden");
      }
    }
    el.classList.remove("hidden");
  }
  function showGlobalErrorBanner(message, detail = "") {
    mountErrorBanner(message, detail);
  }
  var frameGuardInstalled = false;
  function installFrameGuard() {
    if (frameGuardInstalled || typeof globalThis.window === "undefined" || typeof document === "undefined") return;
    let isFramed = false;
    try {
      isFramed = globalThis.window.top !== globalThis.window.self;
    } catch (_) {
      isFramed = true;
    }
    if (!isFramed) return;
    frameGuardInstalled = true;
    const mountGuard = () => {
      if (!document.body || document.getElementById("twFrameGuardOverlay")) return;
      const overlay = document.createElement("div");
      overlay.id = "twFrameGuardOverlay";
      overlay.className = "frame-guard-overlay";
      overlay.setAttribute("role", "alertdialog");
      overlay.setAttribute("aria-modal", "true");
      const href = String(globalThis.location?.href || "");
      const safeHref = /^https?:|^file:/i.test(href) ? href : "#";
      overlay.innerHTML = `<div class="frame-guard-card"><div class="frame-guard-title">🛡 資安防護：禁止於外部框架內嵌執行</div><p class="frame-guard-desc">偵測到本頁面正被嵌入於 iframe 框架中。為避免點擊劫持（Clickjacking）風險，請於獨立分頁開啟使用。</p><a class="frame-guard-btn" href="${safeHref.replace(/"/g, "&quot;")}" target="_top" rel="noopener noreferrer">於獨立視窗開啟</a></div>`;
      document.body.appendChild(overlay);
    };
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", mountGuard, { once: true });
    } else {
      mountGuard();
    }
  }
  function installGlobalErrorBanner() {
    installFrameGuard();
    if (globalErrorInstalled || typeof globalThis.addEventListener !== "function") return;
    globalErrorInstalled = true;
    if (typeof document !== "undefined" && document.readyState === "loading") {
      document.addEventListener(
        "DOMContentLoaded",
        () => {
          if (pendingErrorPayload) {
            const p = pendingErrorPayload;
            pendingErrorPayload = null;
            mountErrorBanner(p.message, p.detail);
          }
        },
        { once: true }
      );
    }
    globalThis.addEventListener("error", (ev) => {
      try {
        const target = ev && ev.target;
        if (target && target !== globalThis && target.tagName) return;
        const msg = ev && ev.message ? String(ev.message) : "";
        if (/ResizeObserver loop/i.test(msg)) return;
        if (!msg && !(ev && ev.error)) return;
        const loc = ev && ev.filename ? `${String(ev.filename).split("/").pop()}:${ev.lineno || 0}` : "";
        showGlobalErrorBanner(
          msg || ev && ev.error && ev.error.message || "發生未知頁面錯誤，請重新整理頁面。",
          loc
        );
      } catch (_) {
      }
    });
    globalThis.addEventListener("unhandledrejection", (ev) => {
      try {
        const reason = ev && ev.reason;
        const msg = reason && typeof reason === "object" && reason.message ? String(reason.message) : String(reason || "");
        if (!msg || /ResizeObserver loop/i.test(msg)) return;
        showGlobalErrorBanner(`非同步作業發生異常：${msg}（建議重新整理頁面）`);
      } catch (_) {
      }
    });
  }

  // src/vault/crypto.js
  var te = new TextEncoder();
  var td = new TextDecoder();
  var MIN_KDF_ITER = 1e5;
  var MAX_KDF_ITER = 2e6;
  var MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
  function validateKdfIterations(iter) {
    const n = Number(iter);
    if (!Number.isInteger(n) || n < MIN_KDF_ITER || n > MAX_KDF_ITER) {
      throw new Error(`金庫 KDF 迭代次數異常（${iter}），拒絕解密`);
    }
    return n;
  }
  function buildEnvelopeAad(env) {
    const rec = env.recovery && typeof env.recovery === "object" ? env.recovery : null;
    let recTag = "";
    if (rec) {
      if (Number(env.v) >= 3) {
        recTag = `${rec.v || 1}:${rec.iter || ""}:${rec.salt || ""}:${rec.iv || ""}:${rec.wk || ""}:${rec.hint || ""}`;
      } else {
        recTag = `${rec.v || 1}:${rec.salt || ""}:${rec.hint || ""}`;
      }
    }
    return te.encode(
      `${env.magic}|v=${env.v}|comp=${env.comp || "none"}|kdf=${env.kdf || "PBKDF2-SHA256"}|iter=${env.iter}|salt=${env.salt || ""}|rec=${recTag}`
    );
  }
  function buildRecoveryAad(saltB64) {
    return te.encode(`recovery-wrap-v2|${saltB64 || ""}`);
  }
  function getSubtle() {
    const s = globalThis.crypto && globalThis.crypto.subtle;
    if (!s) throw new Error("目前瀏覽器不支援 WebCrypto 加密引擎（請使用新版 Chrome / Edge）");
    return s;
  }
  async function deriveRawKeyBytes(password, saltBytes, iterations = KDF_ITERATIONS) {
    const subtle = getSubtle();
    const baseKey = await subtle.importKey("raw", te.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
    const bits = await subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
      baseKey,
      256
    );
    return new Uint8Array(bits);
  }
  async function importAesKeyNonExtractable(rawBytes) {
    return getSubtle().importKey("raw", rawBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
  }
  async function compressBytes(u8) {
    if (typeof globalThis.CompressionStream === "function") {
      try {
        const cs = new globalThis.CompressionStream("gzip");
        const writer = cs.writable.getWriter();
        writer.write(u8);
        writer.close();
        const buf = await new Response(cs.readable).arrayBuffer();
        return { bytes: new Uint8Array(buf), comp: "gzip" };
      } catch (_) {
      }
    }
    return { bytes: u8, comp: "none" };
  }
  async function decompressBytes(u8, comp) {
    if (comp === "gzip") {
      if (typeof globalThis.DecompressionStream !== "function") {
        throw new Error("瀏覽器不支援 DecompressionStream 解壓縮");
      }
      const ds = new globalThis.DecompressionStream("gzip");
      const writer = ds.writable.getWriter();
      const writePromise = writer.write(u8).catch(() => {
      });
      const closePromise = writer.close().catch(() => {
      });
      const reader = ds.readable.getReader();
      const chunks = [];
      let totalBytes = 0;
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (!value || value.byteLength === 0) continue;
          totalBytes += value.byteLength;
          if (totalBytes > MAX_DECOMPRESSED_BYTES) {
            try {
              await reader.cancel();
            } catch (_) {
            }
            throw new Error("解密後資料體積超過安全上限（64 MB），已中止載入");
          }
          chunks.push(value);
        }
      } finally {
        try {
          await Promise.all([writePromise, closePromise]);
        } catch (_) {
        }
      }
      const out = new Uint8Array(totalBytes);
      let offset = 0;
      for (const ch of chunks) {
        out.set(ch, offset);
        offset += ch.byteLength;
      }
      return out;
    }
    if (u8 && u8.byteLength > MAX_DECOMPRESSED_BYTES) {
      throw new Error("解密後資料體積超過安全上限（64 MB），已中止載入");
    }
    return u8;
  }
  function generateRecoveryKey() {
    const rnd = globalThis.crypto.getRandomValues(new Uint8Array(32));
    let raw = "";
    for (let i = 0; i < 32; i++) raw += REC_ALPHABET[rnd[i] & 31];
    const groups = [];
    for (let i = 0; i < 32; i += 4) groups.push(raw.slice(i, i + 4));
    return `TWST-${groups.join("-")}`;
  }
  function normalizeRecoveryKey(str) {
    return String(str || "").toUpperCase().replace(/^TWST-?/i, "").replace(/[^A-Z2-9]/g, "");
  }
  async function wrapVaultRawKeyWithRecovery(rawVaultBytes, recKeyStr) {
    const norm = normalizeRecoveryKey(recKeyStr);
    if (norm.length !== 32) throw new Error("救援金鑰格式不正確");
    const recSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const recIv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const saltB64 = bytesToB64(recSalt);
    const wrapBytes = await deriveRawKeyBytes(norm, recSalt, REC_KDF_ITERATIONS);
    const wrapKey = await importAesKeyNonExtractable(wrapBytes);
    wrapBytes.fill(0);
    const wkBuf = await getSubtle().encrypt(
      { name: "AES-GCM", iv: recIv, additionalData: buildRecoveryAad(saltB64) },
      wrapKey,
      rawVaultBytes
    );
    return {
      v: 2,
      iter: REC_KDF_ITERATIONS,
      salt: saltB64,
      iv: bytesToB64(recIv),
      wk: bytesToB64(new Uint8Array(wkBuf)),
      hint: norm.slice(-4),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  async function unwrapVaultRawKeyWithRecovery(recoveryObj, recKeyStr) {
    const norm = normalizeRecoveryKey(recKeyStr);
    if (norm.length !== 32) throw new Error("緊急救援金鑰長度或格式不符（應為 TWST-XXXX-... 共 32 碼英數）");
    if (!recoveryObj || !recoveryObj.salt || !recoveryObj.iv || !recoveryObj.wk) {
      throw new Error("金庫未設定救援金鑰或格式損毀");
    }
    const recSalt = b64ToBytes(recoveryObj.salt);
    const recIv = b64ToBytes(recoveryObj.iv);
    const wkBytes = b64ToBytes(recoveryObj.wk);
    const iter = validateKdfIterations(recoveryObj.iter);
    const wrapBytes = await deriveRawKeyBytes(norm, recSalt, iter);
    const wrapKey = await importAesKeyNonExtractable(wrapBytes);
    wrapBytes.fill(0);
    try {
      const decryptParams = { name: "AES-GCM", iv: recIv };
      if (Number(recoveryObj.v) >= 2) {
        decryptParams.additionalData = buildRecoveryAad(recoveryObj.salt);
      }
      const ptBuf = await getSubtle().decrypt(decryptParams, wrapKey, wkBytes);
      return new Uint8Array(ptBuf);
    } catch (_) {
      throw new Error("緊急救援金鑰錯誤，無法解開金庫（請檢查是否少字或誤輸入不同金庫之金鑰）");
    }
  }
  function downloadRecoveryKitTxt(recKeyStr, nsId) {
    const d = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
    const txt = [
      "====================================================================",
      "台股投資組合與看盤系統 — 緊急救援金鑰（Emergency Recovery Key）",
      "====================================================================",
      `建立日期：${(/* @__PURE__ */ new Date()).toLocaleString("zh-TW")}`,
      `金庫命名空間 ID：${nsId || "--"}`,
      "",
      "【緊急救援金鑰（忘記主密碼時用於無損救回全部資料並重設主密碼）】",
      "",
      `  ${recKeyStr}`,
      "",
      "【重要使用說明與保管建議】",
      "1. 本金鑰與主密碼具備同等解鎖權限：只要擁有此金鑰＋加密金庫，即使忘記主密碼也能救回所有帳務與筆記。",
      "2. 請將本檔案存放在與本機資料夾「不同位置」的異地安全空間（例如：密碼管理器 1Password/Bitwarden、加密隨身碟或個人專屬異地保險箱），切勿放入公開 Git 儲存庫（Repo）。",
      "3. 若變更過「主密碼」，系統會同時換發一組新的救援金鑰，請以最新版取代舊檔。",
      "====================================================================",
      ""
    ].join("\n");
    triggerBlobDownload(`twstock_recovery_kit_${d}_${nsId || "vault"}.txt`, txt, "text/plain;charset=utf-8");
  }
  async function encryptPayload(aesKey, obj, saltB64, iterations = KDF_ITERATIONS, recoveryWrap = null) {
    const iter = validateKdfIterations(iterations);
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const rawPt = te.encode(JSON.stringify(obj));
    const { bytes: pt, comp } = await compressBytes(rawPt);
    const envMeta = {
      magic: VAULT_MAGIC,
      v: 3,
      comp,
      kdf: "PBKDF2-SHA256",
      iter,
      salt: saltB64,
      recovery: recoveryWrap || null
    };
    const ctBuf = await getSubtle().encrypt(
      { name: "AES-GCM", iv, additionalData: buildEnvelopeAad(envMeta) },
      aesKey,
      pt
    );
    return {
      ...envMeta,
      iv: bytesToB64(iv),
      ct: bytesToB64(new Uint8Array(ctBuf)),
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
  }
  async function decryptEnvelopeWithKey(aesKey, env) {
    if (!env || env.magic !== VAULT_MAGIC || !env.iv || !env.ct) {
      throw new Error("金庫格式無效或已損毀");
    }
    validateKdfIterations(env.iter);
    const iv = b64ToBytes(env.iv);
    const ct = b64ToBytes(env.ct);
    const decryptParams = { name: "AES-GCM", iv };
    if (Number(env.v) >= 2) {
      decryptParams.additionalData = buildEnvelopeAad(env);
    }
    const ptBuf = await getSubtle().decrypt(decryptParams, aesKey, ct);
    const ptBytes = await decompressBytes(new Uint8Array(ptBuf), env.comp || "none");
    const parsed = JSON.parse(td.decode(ptBytes));
    if (!parsed || typeof parsed.store !== "object") {
      throw new Error("金庫內容結構異常");
    }
    return parsed;
  }

  // src/vault/storage.js
  var te2 = new TextEncoder();
  function resolveVaultRootDir(loc = globalThis.location, doc = globalThis.document) {
    const pathPart = String(loc && loc.pathname || "/").replace(/\\/g, "/");
    const defaultDir = pathPart.replace(/\/[^/]*$/, "/") || "/";
    try {
      const metaEl = doc && typeof doc.querySelector === "function" ? doc.querySelector('meta[name="twstock-vault-root"]') : null;
      const content = metaEl && metaEl.getAttribute ? String(metaEl.getAttribute("content") || "").trim() : "";
      if (content && loc && loc.href) {
        const normalized = content.endsWith("/") ? content : `${content}/`;
        const resolvedUrl = new URL(normalized, loc.href);
        const resolvedPath = String(resolvedUrl.pathname || "/").replace(/\\/g, "/");
        return resolvedPath.endsWith("/") ? resolvedPath : `${resolvedPath}/`;
      }
    } catch (_) {
    }
    return defaultDir;
  }
  async function ensureNamespace(state2, loc = globalThis.location, doc = globalThis.document) {
    if (state2.nsId) return state2.nsId;
    const dirPath = resolveVaultRootDir(loc, doc);
    const digest = await getSubtle().digest("SHA-256", te2.encode(dirPath.toLowerCase()));
    const hex = Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
    state2.nsId = hex.slice(0, 10);
    return state2.nsId;
  }
  function lsKeyVault(nsId) {
    return `tw_stock_vault_v1_${nsId}`;
  }
  function lsKeyMeta(nsId) {
    return `tw_stock_vault_meta_v1_${nsId}`;
  }
  function ssKeyWrap(nsId) {
    return `tw_stock_vault_sess_v1_${nsId}`;
  }
  function ssKeySecrets(nsId) {
    return `tw_stock_vault_ssec_v1_${nsId}`;
  }
  function idbName(nsId) {
    return `tw_stock_vault_idb_${nsId}`;
  }
  function normalizeMetaObj(p, fallback = null) {
    const base = fallback && typeof fallback === "object" ? fallback : {};
    const src = p && typeof p === "object" ? p : {};
    return {
      mode: "local",
      idleMinutes: Math.max(1, Number(src.idleMinutes ?? base.idleMinutes) || DEFAULT_IDLE_MINUTES),
      lastBackupAt: String(src.lastBackupAt ?? base.lastBackupAt ?? ""),
      dirtyCount: Math.max(0, Number(src.dirtyCount ?? base.dirtyCount) || 0),
      remindDays: Math.max(1, Number(src.remindDays ?? base.remindDays) || DEFAULT_REMIND_DAYS),
      remindChanges: Math.max(1, Number(src.remindChanges ?? base.remindChanges) || DEFAULT_REMIND_CHANGES),
      remindDisabled: Boolean(src.remindDisabled ?? base.remindDisabled),
      autoBackupEnabled: Boolean(src.autoBackupEnabled ?? base.autoBackupEnabled),
      autoBackupFileName: String(src.autoBackupFileName ?? base.autoBackupFileName ?? ""),
      guideRead: Boolean(src.guideRead ?? base.guideRead),
      guideReadAt: String(src.guideReadAt ?? base.guideReadAt ?? ""),
      lastActivityAt: Math.max(0, Number(src.lastActivityAt ?? base.lastActivityAt) || 0)
    };
  }
  function readMetaFromStorage(nsId) {
    if (!nsId) return null;
    try {
      const raw = globalThis.localStorage.getItem(lsKeyMeta(nsId));
      if (!raw) return null;
      const p = JSON.parse(raw);
      return p && typeof p === "object" ? normalizeMetaObj(p) : null;
    } catch (_) {
      return null;
    }
  }
  function isDemoMode() {
    try {
      const demo = globalThis.TWStockDemo;
      return Boolean(demo && typeof demo.isActive === "function" && demo.isActive());
    } catch (_) {
      return false;
    }
  }
  function loadMeta(state2) {
    if (isDemoMode()) {
      state2.meta = normalizeMetaObj({
        mode: "demo",
        autoBackupEnabled: false,
        autoBackupFileName: "",
        remindDisabled: true,
        dirtyCount: 0
      });
      return;
    }
    const disk = readMetaFromStorage(state2.nsId);
    if (disk) {
      state2.meta = disk;
    } else {
      state2.meta = normalizeMetaObj(state2.meta);
    }
  }
  function saveMeta(state2) {
    if (isDemoMode()) return;
    try {
      globalThis.localStorage.setItem(lsKeyMeta(state2.nsId), JSON.stringify(state2.meta));
    } catch (_) {
    }
  }
  function patchMeta(state2, patchOrUpdater) {
    if (isDemoMode()) {
      state2.meta = normalizeMetaObj({
        ...state2.meta,
        mode: "demo",
        autoBackupEnabled: false,
        autoBackupFileName: "",
        remindDisabled: true,
        dirtyCount: 0
      });
      return state2.meta;
    }
    const disk = readMetaFromStorage(state2.nsId);
    const base = disk ? normalizeMetaObj(disk, state2.meta) : normalizeMetaObj(state2.meta);
    const delta = typeof patchOrUpdater === "function" ? patchOrUpdater(base) || {} : patchOrUpdater || {};
    const merged = normalizeMetaObj({ ...base, ...delta }, base);
    if (delta.lastActivityAt !== 0) {
      merged.lastActivityAt = Math.max(
        0,
        Number(base.lastActivityAt) || 0,
        Number(state2.meta && state2.meta.lastActivityAt) || 0,
        Number(delta.lastActivityAt) || 0
      );
    }
    state2.meta = merged;
    saveMeta(state2);
    return state2.meta;
  }
  function openIdb(nsId) {
    return new Promise((resolve, reject) => {
      if (!globalThis.indexedDB) return reject(new Error("不支援 IndexedDB"));
      const req = globalThis.indexedDB.open(idbName(nsId), 2);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("handles")) db.createObjectStore("handles");
        if (!db.objectStoreNames.contains("vault")) db.createObjectStore("vault");
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try {
            db.close();
          } catch (_) {
          }
        };
        resolve(db);
      };
      req.onerror = () => reject(req.error || new Error("IndexedDB 開啟失敗"));
    });
  }
  async function saveEnvelopeToIdb(nsId, env) {
    if (isDemoMode()) return;
    const db = await openIdb(nsId);
    try {
      await new Promise((res, rej) => {
        const tx = db.transaction("vault", "readwrite");
        tx.objectStore("vault").put(env, "envelope");
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error || new Error("IndexedDB 寫入失敗"));
      });
    } finally {
      try {
        db.close();
      } catch (_) {
      }
    }
  }
  async function loadEnvelopeFromIdb(nsId) {
    try {
      const db = await openIdb(nsId);
      try {
        const env = await new Promise((res, rej) => {
          const tx = db.transaction("vault", "readonly");
          const req = tx.objectStore("vault").get("envelope");
          req.onsuccess = () => res(req.result || null);
          req.onerror = () => rej(tx.error);
        });
        return env && env.magic === VAULT_MAGIC ? env : null;
      } finally {
        try {
          db.close();
        } catch (_) {
        }
      }
    } catch (_) {
      return null;
    }
  }
  async function clearEnvelopeInIdb(nsId) {
    if (isDemoMode()) return;
    try {
      const db = await openIdb(nsId);
      try {
        await new Promise((res) => {
          const tx = db.transaction("vault", "readwrite");
          tx.objectStore("vault").delete("envelope");
          tx.oncomplete = () => res();
          tx.onerror = () => res();
        });
      } finally {
        try {
          db.close();
        } catch (_) {
        }
      }
    } catch (_) {
    }
  }
  async function saveIdbHandle(nsId, slot, handle) {
    if (isDemoMode()) return;
    try {
      const db = await openIdb(nsId);
      try {
        await new Promise((res, rej) => {
          const tx = db.transaction("handles", "readwrite");
          tx.objectStore("handles").put(handle, slot);
          tx.oncomplete = () => res();
          tx.onerror = () => rej(tx.error);
        });
      } finally {
        try {
          db.close();
        } catch (_) {
        }
      }
    } catch (_) {
    }
  }
  async function loadIdbHandle(nsId, slot) {
    try {
      const db = await openIdb(nsId);
      try {
        return await new Promise((res, rej) => {
          const tx = db.transaction("handles", "readonly");
          const req = tx.objectStore("handles").get(slot);
          req.onsuccess = () => res(req.result || null);
          req.onerror = () => rej(tx.error);
        });
      } finally {
        try {
          db.close();
        } catch (_) {
        }
      }
    } catch (_) {
      return null;
    }
  }
  async function clearIdbHandle(nsId, slot) {
    if (isDemoMode()) return;
    try {
      const db = await openIdb(nsId);
      try {
        await new Promise((res) => {
          const tx = db.transaction("handles", "readwrite");
          tx.objectStore("handles").delete(slot);
          tx.oncomplete = () => res();
          tx.onerror = () => res();
        });
      } finally {
        try {
          db.close();
        } catch (_) {
        }
      }
    } catch (_) {
    }
  }
  var saveAutoBackupHandleToIdb = (nsId, h) => saveIdbHandle(nsId, "autoBackupFileHandle", h);
  var loadAutoBackupHandleFromIdb = (nsId) => loadIdbHandle(nsId, "autoBackupFileHandle");
  var clearAutoBackupHandleInIdb = (nsId) => clearIdbHandle(nsId, "autoBackupFileHandle");
  async function readLocalEnvelope(state2) {
    const idbEnv = await loadEnvelopeFromIdb(state2.nsId);
    if (idbEnv) {
      state2.storageBackend = "idb";
      state2.memEnvelope = idbEnv;
      return idbEnv;
    }
    try {
      const raw = globalThis.localStorage.getItem(lsKeyVault(state2.nsId));
      if (raw) {
        const p = JSON.parse(raw);
        if (p && p.magic === VAULT_MAGIC) {
          try {
            await saveEnvelopeToIdb(state2.nsId, p);
            try {
              globalThis.localStorage.removeItem(lsKeyVault(state2.nsId));
            } catch (_) {
            }
            state2.storageBackend = "idb";
          } catch (_) {
            state2.storageBackend = "localStorage";
          }
          state2.memEnvelope = p;
          return p;
        }
      }
    } catch (_) {
    }
    return state2.memEnvelope || null;
  }
  async function writeEnvelopeToDisk(state2, env, hooks2 = null) {
    if (isDemoMode()) return "demo-session";
    state2.memEnvelope = env;
    const serialized = JSON.stringify(env);
    try {
      await saveEnvelopeToIdb(state2.nsId, env);
      state2.storageBackend = "idb";
      try {
        globalThis.localStorage.removeItem(lsKeyVault(state2.nsId));
      } catch (_) {
      }
      return "idb";
    } catch (_) {
    }
    try {
      globalThis.localStorage.setItem(lsKeyVault(state2.nsId), serialized);
      state2.storageBackend = "localStorage";
      return "localStorage";
    } catch (_) {
      state2.storageBackend = "memory";
      if (hooks2 && typeof hooks2.onStorageDegraded === "function") {
        try {
          hooks2.onStorageDegraded("memory");
        } catch (_2) {
        }
      }
      return "memory";
    }
  }
  function listLegacyPlaintextKeys() {
    const dataKeys = [];
    const cacheKeys = [];
    try {
      for (let i = 0; i < globalThis.localStorage.length; i++) {
        const k = globalThis.localStorage.key(i);
        if (!k || !k.startsWith(LEGACY_PREFIX) || k.startsWith(VAULT_KEY_PREFIX)) continue;
        if (NON_VAULT_LOCAL_KEYS.has(k)) continue;
        if (k.includes("_cache_") || k.includes("_live_")) {
          cacheKeys.push(k);
        } else {
          dataKeys.push(k);
        }
      }
    } catch (_) {
    }
    return { dataKeys, cacheKeys };
  }
  async function clearAllBrowserDataForReset(nsId) {
    if (nsId) {
      await clearEnvelopeInIdb(nsId);
      await clearAutoBackupHandleInIdb(nsId);
      try {
        globalThis.localStorage.removeItem(lsKeyVault(nsId));
        globalThis.localStorage.removeItem(lsKeyMeta(nsId));
      } catch (_) {
      }
    }
    const shouldClearKey = (k) => typeof k === "string" && (k.startsWith("tw_stock_") || k.startsWith("twstock_") || k.startsWith("TWSTOCK_"));
    try {
      const lsKeys = [];
      for (let i = 0; i < globalThis.localStorage.length; i++) {
        const k = globalThis.localStorage.key(i);
        if (shouldClearKey(k)) lsKeys.push(k);
      }
      for (const k of lsKeys) {
        try {
          globalThis.localStorage.removeItem(k);
        } catch (_) {
        }
      }
    } catch (_) {
    }
    try {
      const ssKeys = [];
      for (let i = 0; i < globalThis.sessionStorage.length; i++) {
        const k = globalThis.sessionStorage.key(i);
        if (shouldClearKey(k)) ssKeys.push(k);
      }
      for (const k of ssKeys) {
        try {
          globalThis.sessionStorage.removeItem(k);
        } catch (_) {
        }
      }
    } catch (_) {
    }
  }
  function absorbAndWipeLegacyKeys(state2, importData) {
    const { dataKeys, cacheKeys } = listLegacyPlaintextKeys();
    let count = 0;
    if (importData) {
      for (const k of dataKeys) {
        try {
          const val = globalThis.localStorage.getItem(k);
          if (val !== null) {
            state2.memStore[k] = val;
            count++;
          }
        } catch (_) {
        }
      }
    }
    return {
      importedCount: count,
      wipeCachesOnly: () => {
        for (const k of cacheKeys) {
          try {
            globalThis.localStorage.removeItem(k);
          } catch (_) {
          }
        }
      },
      wipeAll: () => {
        for (const k of [...dataKeys, ...cacheKeys]) {
          try {
            globalThis.localStorage.removeItem(k);
          } catch (_) {
          }
        }
      }
    };
  }

  // src/vault/session.js
  var te3 = new TextEncoder();
  var td2 = new TextDecoder();
  var IPC_CHANNEL = "TWSTOCK_VAULT_IPC_V1";
  var LOCK_BC_NAME = "twstock_vault_lock_v1";
  var MAX_TRACKED_NONCES = 128;
  function getOwnOrigin() {
    try {
      return String(globalThis.location && globalThis.location.origin || "null");
    } catch (_) {
      return "null";
    }
  }
  function isAllowedIpcOrigin(eventOrigin, ownOrigin = getOwnOrigin()) {
    const evOrig = String(eventOrigin || "null");
    if (ownOrigin && ownOrigin !== "null") {
      return evOrig === ownOrigin;
    }
    return evOrig === "null";
  }
  function isFileProtocol(ownOrigin = getOwnOrigin()) {
    return !ownOrigin || ownOrigin === "null";
  }
  function getPostTargetOrigin() {
    const ownOrigin = getOwnOrigin();
    return ownOrigin && ownOrigin !== "null" ? ownOrigin : "*";
  }
  function generateNonce() {
    const rnd = globalThis.crypto.getRandomValues(new Uint8Array(16));
    return Array.from(rnd).map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  function rememberBounded(setObj, value) {
    if (!setObj || !value) return;
    if (setObj.size >= MAX_TRACKED_NONCES) {
      const oldest = setObj.values().next().value;
      setObj.delete(oldest);
    }
    setObj.add(value);
  }
  function readWrapFromSessionStorage(nsId) {
    try {
      if (!nsId || !globalThis.sessionStorage) return null;
      const raw = globalThis.sessionStorage.getItem(ssKeyWrap(nsId));
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && parsed.sk && parsed.iv && parsed.wk ? parsed : null;
    } catch (_) {
      return null;
    }
  }
  function isAuthorizedFilePeer(state2, source, token = "") {
    if (!source || source === globalThis) return false;
    if (state2.trustedChildren && state2.trustedChildren.has(source)) return true;
    if (state2.linkedWindows && state2.linkedWindows.has(source)) return true;
    if (token && state2.pendingHandshakeTokens && state2.pendingHandshakeTokens.has(token)) {
      state2.pendingHandshakeTokens.delete(token);
      return true;
    }
    return false;
  }
  function installTrustedLinkInterceptor(state2) {
    if (!state2 || state2.trustedLinkBound || typeof globalThis.document === "undefined") return;
    state2.trustedLinkBound = true;
    if (!state2.trustedChildren) state2.trustedChildren = /* @__PURE__ */ new Set();
    if (!state2.linkedWindows) state2.linkedWindows = /* @__PURE__ */ new Set();
    globalThis.document.addEventListener("click", (ev) => {
      try {
        if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
        const anchor = ev.target && typeof ev.target.closest === "function" ? ev.target.closest('a[target="_blank"][rel="opener"]') : null;
        if (!anchor) return;
        const href = String(anchor.getAttribute("href") || "").trim();
        if (!href || /^(?:https?:|mailto:|javascript:|data:|vbscript:|\/\/)/i.test(href) || /^\.\/example\/?$/i.test(href)) return;
        if (typeof globalThis.open !== "function") return;
        ev.preventDefault();
        const child = globalThis.open(href, "_blank", "opener");
        if (child && child !== globalThis) {
          state2.trustedChildren.add(child);
          state2.linkedWindows.add(child);
        }
      } catch (_) {
      }
    });
  }
  function safeGetOpener() {
    try {
      const op = globalThis.opener;
      if (!op || op === globalThis) return null;
      if (op.closed) return null;
      if (typeof op.postMessage !== "function") return null;
      return op;
    } catch (_) {
      return null;
    }
  }
  async function writeSessionWrap(state2, rawVaultBytes, saltB64, iterations) {
    try {
      const subtle = getSubtle();
      const sRaw = globalThis.crypto.getRandomValues(new Uint8Array(32));
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      state2.sessKey = await subtle.importKey("raw", sRaw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      state2.sessKeyB64 = bytesToB64(sRaw);
      sRaw.fill(0);
      const wkBuf = await subtle.encrypt({ name: "AES-GCM", iv }, state2.sessKey, rawVaultBytes);
      const wrapObj = {
        sk: state2.sessKeyB64,
        iv: bytesToB64(iv),
        wk: bytesToB64(new Uint8Array(wkBuf)),
        salt: saltB64,
        iter: iterations
      };
      state2.sessionWrap = wrapObj;
      try {
        globalThis.sessionStorage.setItem(ssKeyWrap(state2.nsId), JSON.stringify(wrapObj));
      } catch (_) {
      }
    } catch (_) {
    }
  }
  async function persistSessionSecrets(state2) {
    try {
      if (!state2.sessKey) return;
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
      const ctBuf = await getSubtle().encrypt(
        { name: "AES-GCM", iv },
        state2.sessKey,
        te3.encode(JSON.stringify(state2.memSessionSecrets))
      );
      state2.sessionSecretsWrap = { iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ctBuf)) };
    } catch (_) {
    }
  }
  async function restoreSessionSecrets(state2, overrideWrap = null) {
    state2.memSessionSecrets = {};
    try {
      const p = overrideWrap || state2.sessionSecretsWrap || null;
      if (!p || !p.iv || !p.ct || !state2.sessKey) return;
      const ptBuf = await getSubtle().decrypt(
        { name: "AES-GCM", iv: b64ToBytes(p.iv) },
        state2.sessKey,
        b64ToBytes(p.ct)
      );
      const obj = JSON.parse(td2.decode(ptBuf));
      if (obj && typeof obj === "object") {
        state2.memSessionSecrets = obj;
        state2.sessionSecretsWrap = p;
      }
    } catch (_) {
    }
  }
  async function requestSessionWrapFromOpener(state2, timeoutMs = 900) {
    if (!state2 || !state2.nsId || typeof globalThis.addEventListener !== "function") return null;
    const opener = safeGetOpener();
    if (!opener) return null;
    const ownOrigin = getOwnOrigin();
    const nonce = generateNonce();
    return new Promise((resolve) => {
      let settled = false;
      let timer = null;
      const cleanup = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        try {
          globalThis.removeEventListener("message", onMessage);
        } catch (_) {
        }
      };
      const finish = (result) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(result);
      };
      const onMessage = (ev) => {
        try {
          if (!ev || ev.source !== opener) return;
          if (!isAllowedIpcOrigin(ev.origin, ownOrigin)) return;
          const d = ev.data;
          if (!d || d.channel !== IPC_CHANNEL || d.type !== "SESSION_WRAP_RES") return;
          if (d.nonce !== nonce || d.nsId !== state2.nsId) return;
          if (d.ok && d.wrap && d.wrap.sk && d.wrap.iv && d.wrap.wk) {
            finish({
              wrap: d.wrap,
              secretsWrap: d.secretsWrap || null,
              source: opener
            });
          } else {
            finish(null);
          }
        } catch (_) {
          finish(null);
        }
      };
      try {
        globalThis.addEventListener("message", onMessage);
        timer = setTimeout(() => finish(null), Math.max(150, Number(timeoutMs) || 900));
        opener.postMessage(
          {
            channel: IPC_CHANNEL,
            type: "SESSION_WRAP_REQ",
            nonce,
            nsId: state2.nsId
          },
          getPostTargetOrigin()
        );
      } catch (_) {
        finish(null);
      }
    });
  }
  async function applySessionWrap(state2, envObj, wrap, secretsWrap = null, peerSource = null) {
    if (!envObj || !wrap || !wrap.sk || !wrap.iv || !wrap.wk) return false;
    try {
      const subtle = getSubtle();
      const skBytes = b64ToBytes(wrap.sk);
      const sKey = await subtle.importKey("raw", skBytes, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
      skBytes.fill(0);
      const rawVaultBuf = await subtle.decrypt(
        { name: "AES-GCM", iv: b64ToBytes(wrap.iv) },
        sKey,
        b64ToBytes(wrap.wk)
      );
      const vKey = await importAesKeyNonExtractable(new Uint8Array(rawVaultBuf));
      const decrypted = await decryptEnvelopeWithKey(vKey, envObj);
      state2.vaultKey = vKey;
      state2.sessKey = sKey;
      state2.sessKeyB64 = wrap.sk;
      state2.sessionWrap = wrap;
      state2.currentSaltB64 = envObj.salt || wrap.salt;
      state2.currentIter = Number(envObj.iter) || KDF_ITERATIONS;
      state2.currentRecoveryWrap = envObj.recovery || null;
      state2.memStore = decrypted.store || {};
      try {
        globalThis.sessionStorage.setItem(ssKeyWrap(state2.nsId), JSON.stringify(wrap));
      } catch (_) {
      }
      if (secretsWrap) {
        state2.sessionSecretsWrap = secretsWrap;
      }
      await restoreSessionSecrets(state2, secretsWrap);
      state2.unlocked = true;
      if (peerSource && peerSource !== globalThis && state2.linkedWindows) {
        state2.linkedWindows.add(peerSource);
      }
      return true;
    } catch (_) {
      return false;
    }
  }
  function collectPeerTargets(state2, excludeSource = null, includeOpener = true) {
    const targets = /* @__PURE__ */ new Set();
    for (const setObj of [state2.linkedWindows, state2.trustedChildren]) {
      if (!setObj) continue;
      for (const w of Array.from(setObj)) {
        try {
          if (!w || w.closed) {
            setObj.delete(w);
            continue;
          }
          targets.add(w);
        } catch (_) {
          setObj.delete(w);
        }
      }
    }
    if (includeOpener) {
      const opener = safeGetOpener();
      if (opener) targets.add(opener);
    }
    if (excludeSource) targets.delete(excludeSource);
    targets.delete(globalThis);
    return targets;
  }
  function notifyOpenerHello(state2) {
    if (!state2 || !state2.nsId) return;
    const opener = safeGetOpener();
    if (!opener) return;
    if (!state2.linkedWindows) state2.linkedWindows = /* @__PURE__ */ new Set();
    state2.linkedWindows.add(opener);
    try {
      opener.postMessage(
        {
          channel: IPC_CHANNEL,
          type: "VAULT_PEER_HELLO",
          nsId: state2.nsId
        },
        getPostTargetOrigin()
      );
    } catch (_) {
    }
  }
  async function tryResumeFromSession(state2, envObj) {
    if (!envObj) return false;
    let wrap = readWrapFromSessionStorage(state2.nsId) || state2.sessionWrap || null;
    let secretsWrap = null;
    let fromOpener = null;
    if (!wrap) {
      const handshake = await requestSessionWrapFromOpener(state2);
      if (handshake && handshake.wrap) {
        wrap = handshake.wrap;
        secretsWrap = handshake.secretsWrap || null;
        fromOpener = handshake.source || null;
      }
    }
    if (!wrap || !wrap.sk || !wrap.iv || !wrap.wk) return false;
    const ok = await applySessionWrap(state2, envObj, wrap, secretsWrap, fromOpener);
    if (ok) {
      notifyOpenerHello(state2);
    }
    return ok;
  }
  function installSessionIpcListener(state2, hooks2) {
    if (!state2 || state2.ipcBound || typeof globalThis.addEventListener !== "function") return;
    state2.ipcBound = true;
    const usedNonces = /* @__PURE__ */ new Set();
    if (!state2.linkedWindows) state2.linkedWindows = /* @__PURE__ */ new Set();
    if (!state2.seenBroadcastIds) state2.seenBroadcastIds = /* @__PURE__ */ new Set();
    if (!state2.seenUnlockSyncIds) state2.seenUnlockSyncIds = /* @__PURE__ */ new Set();
    if (!state2.seenActivityPingIds) state2.seenActivityPingIds = /* @__PURE__ */ new Set();
    if (!state2.seenMetaSyncIds) state2.seenMetaSyncIds = /* @__PURE__ */ new Set();
    globalThis.addEventListener("message", (ev) => {
      try {
        const demo = globalThis.TWStockDemo;
        if (demo && typeof demo.isActive === "function" && demo.isActive()) return;
        const ownOrigin = getOwnOrigin();
        if (!ev || !isAllowedIpcOrigin(ev.origin, ownOrigin)) return;
        const d = ev.data;
        if (!d || d.channel !== IPC_CHANNEL) return;
        if (d.type === "VAULT_PEER_HELLO") {
          if (!ev.source || ev.source === globalThis) return;
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const handshakeToken = typeof d.token === "string" ? d.token : "";
          if (isFileProtocol(ownOrigin) && !isAuthorizedFilePeer(state2, ev.source, handshakeToken)) {
            return;
          }
          state2.linkedWindows.add(ev.source);
          return;
        }
        if (d.type === "SESSION_WRAP_REQ") {
          if (!ev.source || ev.source === globalThis) return;
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const nonce = typeof d.nonce === "string" ? d.nonce : "";
          if (!nonce || nonce.length < 16 || usedNonces.has(nonce)) return;
          const handshakeToken = typeof d.token === "string" ? d.token : "";
          if (isFileProtocol(ownOrigin) && !isAuthorizedFilePeer(state2, ev.source, handshakeToken)) {
            return;
          }
          rememberBounded(usedNonces, nonce);
          state2.linkedWindows.add(ev.source);
          const wrap = state2.sessionWrap || readWrapFromSessionStorage(state2.nsId);
          const secretsWrap = state2.sessionSecretsWrap || null;
          const targetOrigin = getPostTargetOrigin();
          if (state2.unlocked && wrap) {
            ev.source.postMessage(
              {
                channel: IPC_CHANNEL,
                type: "SESSION_WRAP_RES",
                nonce,
                nsId: state2.nsId,
                ok: true,
                wrap,
                secretsWrap: secretsWrap || null
              },
              targetOrigin
            );
          } else {
            ev.source.postMessage(
              {
                channel: IPC_CHANNEL,
                type: "SESSION_WRAP_RES",
                nonce,
                nsId: state2.nsId,
                ok: false,
                reason: "locked"
              },
              targetOrigin
            );
          }
          return;
        }
        if (d.type === "SESSION_UNLOCK_SYNC") {
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const sid = typeof d.syncId === "string" ? d.syncId : "";
          if (!sid || state2.seenUnlockSyncIds.has(sid)) return;
          if (!d.wrap || !d.wrap.sk || !d.wrap.iv || !d.wrap.wk) return;
          const opener = safeGetOpener();
          const isKnownPeer = opener && ev.source === opener || state2.linkedWindows && state2.linkedWindows.has(ev.source);
          if (!isKnownPeer) return;
          rememberBounded(state2.seenUnlockSyncIds, sid);
          if (hooks2 && typeof hooks2.handleRemoteUnlock === "function") {
            hooks2.handleRemoteUnlock({
              wrap: d.wrap,
              secretsWrap: d.secretsWrap || null,
              syncId: sid,
              source: ev.source
            });
          }
          return;
        }
        if (d.type === "VAULT_ACTIVITY_PING") {
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const pid = typeof d.pingId === "string" ? d.pingId : "";
          if (!pid || state2.seenActivityPingIds.has(pid)) return;
          const opener = safeGetOpener();
          const isKnownPeer = opener && ev.source === opener || state2.linkedWindows && state2.linkedWindows.has(ev.source);
          if (!isKnownPeer) return;
          rememberBounded(state2.seenActivityPingIds, pid);
          if (hooks2 && typeof hooks2.handleRemoteActivity === "function") {
            hooks2.handleRemoteActivity({
              ts: Number(d.ts) || 0,
              idleMinutes: Number(d.idleMinutes) || 0,
              pingId: pid,
              source: ev.source
            });
          }
          return;
        }
        if (d.type === "VAULT_META_SYNC") {
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const sid = typeof d.syncId === "string" ? d.syncId : "";
          if (!sid || state2.seenMetaSyncIds.has(sid)) return;
          const opener = safeGetOpener();
          const isKnownPeer = opener && ev.source === opener || state2.linkedWindows && state2.linkedWindows.has(ev.source);
          if (!isKnownPeer) return;
          rememberBounded(state2.seenMetaSyncIds, sid);
          if (hooks2 && typeof hooks2.handleRemoteMetaSync === "function") {
            hooks2.handleRemoteMetaSync({
              meta: d.meta || null,
              syncId: sid,
              source: ev.source
            });
          }
          return;
        }
        if (d.type === "VAULT_LOCK_BROADCAST") {
          if (!state2.nsId || d.nsId !== state2.nsId) return;
          const bid = typeof d.broadcastId === "string" ? d.broadcastId : "";
          if (!bid || state2.seenBroadcastIds.has(bid)) return;
          const opener = safeGetOpener();
          const isKnownPeer = opener && ev.source === opener || state2.linkedWindows && state2.linkedWindows.has(ev.source);
          if (!isKnownPeer) return;
          rememberBounded(state2.seenBroadcastIds, bid);
          if (state2.unlocked && hooks2 && typeof hooks2.lock === "function") {
            hooks2.lock(d.reason || "已從關聯分頁同步上鎖", {
              fromBroadcast: true,
              broadcastId: bid,
              excludeSource: ev.source
            });
          }
        }
      } catch (_) {
      }
    });
    try {
      if (typeof globalThis.BroadcastChannel === "function" && getOwnOrigin() !== "null") {
        const bc = new globalThis.BroadcastChannel(LOCK_BC_NAME);
        bc.addEventListener("message", (ev) => {
          try {
            const d = ev && ev.data;
            if (!d || d.channel !== IPC_CHANNEL) return;
            if (!state2.nsId || d.nsId !== state2.nsId) return;
            if (d.type === "VAULT_ACTIVITY_PING") {
              const pid = typeof d.pingId === "string" ? d.pingId : "";
              if (!pid || state2.seenActivityPingIds.has(pid)) return;
              rememberBounded(state2.seenActivityPingIds, pid);
              if (hooks2 && typeof hooks2.handleRemoteActivity === "function") {
                hooks2.handleRemoteActivity({
                  ts: Number(d.ts) || 0,
                  idleMinutes: Number(d.idleMinutes) || 0,
                  pingId: pid,
                  source: null
                });
              }
              return;
            }
            if (d.type === "VAULT_META_SYNC") {
              const sid = typeof d.syncId === "string" ? d.syncId : "";
              if (!sid || state2.seenMetaSyncIds.has(sid)) return;
              rememberBounded(state2.seenMetaSyncIds, sid);
              if (hooks2 && typeof hooks2.handleRemoteMetaSync === "function") {
                hooks2.handleRemoteMetaSync({
                  meta: d.meta || null,
                  syncId: sid,
                  source: null
                });
              }
              return;
            }
            if (d.type !== "VAULT_LOCK_BROADCAST") return;
            const bid = typeof d.broadcastId === "string" ? d.broadcastId : "";
            if (!bid || state2.seenBroadcastIds.has(bid)) return;
            rememberBounded(state2.seenBroadcastIds, bid);
            if (state2.unlocked && hooks2 && typeof hooks2.lock === "function") {
              hooks2.lock(d.reason || "已從關聯分頁同步上鎖", {
                fromBroadcast: true,
                broadcastId: bid
              });
            }
          } catch (_) {
          }
        });
        state2.broadcastChannel = bc;
      }
    } catch (_) {
    }
  }
  function broadcastUnlock(state2, opts = {}) {
    if (!state2 || !state2.nsId || !state2.unlocked) return;
    const wrap = state2.sessionWrap || readWrapFromSessionStorage(state2.nsId);
    if (!wrap) return;
    const secretsWrap = state2.sessionSecretsWrap || null;
    if (!state2.seenUnlockSyncIds) state2.seenUnlockSyncIds = /* @__PURE__ */ new Set();
    const syncId = opts.syncId || generateNonce();
    rememberBounded(state2.seenUnlockSyncIds, syncId);
    const payload = {
      channel: IPC_CHANNEL,
      type: "SESSION_UNLOCK_SYNC",
      nsId: state2.nsId,
      syncId,
      wrap,
      secretsWrap
    };
    const targetOrigin = getPostTargetOrigin();
    const includeOpener = !isFileProtocol();
    const targets = collectPeerTargets(state2, opts.excludeSource, includeOpener);
    for (const w of targets) {
      try {
        w.postMessage(payload, targetOrigin);
      } catch (_) {
      }
    }
  }
  function broadcastActivity(state2, ts, opts = {}) {
    if (!state2 || !state2.nsId || !state2.unlocked) return;
    const stamp = Number(ts) || 0;
    if (stamp <= 0) return;
    if (!state2.seenActivityPingIds) state2.seenActivityPingIds = /* @__PURE__ */ new Set();
    const pingId = opts.pingId || generateNonce();
    rememberBounded(state2.seenActivityPingIds, pingId);
    const payload = {
      channel: IPC_CHANNEL,
      type: "VAULT_ACTIVITY_PING",
      nsId: state2.nsId,
      pingId,
      ts: stamp,
      idleMinutes: Number(state2.meta && state2.meta.idleMinutes) || 0
    };
    const targetOrigin = getPostTargetOrigin();
    const targets = collectPeerTargets(state2, opts.excludeSource);
    for (const w of targets) {
      try {
        w.postMessage(payload, targetOrigin);
      } catch (_) {
      }
    }
    if (state2.broadcastChannel) {
      try {
        state2.broadcastChannel.postMessage(payload);
      } catch (_) {
      }
    }
  }
  function broadcastMetaSync(state2, opts = {}) {
    if (!state2 || !state2.nsId) return;
    if (!state2.seenMetaSyncIds) state2.seenMetaSyncIds = /* @__PURE__ */ new Set();
    const syncId = opts.syncId || generateNonce();
    rememberBounded(state2.seenMetaSyncIds, syncId);
    const payload = {
      channel: IPC_CHANNEL,
      type: "VAULT_META_SYNC",
      nsId: state2.nsId,
      syncId,
      meta: { ...opts.meta || state2.meta || {} }
    };
    const targetOrigin = getPostTargetOrigin();
    const targets = collectPeerTargets(state2, opts.excludeSource);
    for (const w of targets) {
      try {
        w.postMessage(payload, targetOrigin);
      } catch (_) {
      }
    }
    if (state2.broadcastChannel) {
      try {
        state2.broadcastChannel.postMessage(payload);
      } catch (_) {
      }
    }
  }
  function broadcastLock(state2, reason = "已手動上鎖", opts = {}) {
    if (!state2 || !state2.nsId) return;
    if (!state2.seenBroadcastIds) state2.seenBroadcastIds = /* @__PURE__ */ new Set();
    const broadcastId = opts.broadcastId || generateNonce();
    rememberBounded(state2.seenBroadcastIds, broadcastId);
    const payload = {
      channel: IPC_CHANNEL,
      type: "VAULT_LOCK_BROADCAST",
      nsId: state2.nsId,
      broadcastId,
      reason
    };
    const targetOrigin = getPostTargetOrigin();
    const targets = collectPeerTargets(state2, opts.excludeSource);
    for (const w of targets) {
      try {
        w.postMessage(payload, targetOrigin);
      } catch (_) {
      }
    }
    if (state2.broadcastChannel) {
      try {
        state2.broadcastChannel.postMessage(payload);
      } catch (_) {
      }
    }
  }
  function clearSessionStorage(nsId) {
    try {
      if (!nsId) return;
      globalThis.sessionStorage.removeItem(ssKeyWrap(nsId));
      globalThis.sessionStorage.removeItem(ssKeySecrets(nsId));
    } catch (_) {
    }
  }

  // src/vault/backup.js
  function buildBackupStore(storeObj) {
    const out = {};
    for (const k of Object.keys(storeObj || {})) {
      if (!NON_BACKUP_KEYS.has(k)) {
        out[k] = storeObj[k];
      }
    }
    return out;
  }
  function buildPlaintextBackupPayload(memStore) {
    const parseOrNull = (k) => {
      try {
        return Object.prototype.hasOwnProperty.call(memStore, k) ? JSON.parse(memStore[k]) : null;
      } catch (_) {
        return null;
      }
    };
    const rawPort = parseOrNull("tw_stock_portfolio_v1");
    const dataObj = rawPort && rawPort.data ? rawPort.data : rawPort;
    return {
      exportedAt: (/* @__PURE__ */ new Date()).toISOString(),
      format: "twstock_full_v2",
      privacyNote: "純本機個人加密金庫匯出之完整資料備份，絕不經由伺服器上傳，亦刻意排除 API Key 與所有行情／AI 暫存快取。",
      data: dataObj || null,
      notes: parseOrNull("tw_stock_analysis_notes_v1") || {},
      manualFinancials: parseOrNull("tw_stock_analysis_manual_fin_v1") || {},
      watchlist: parseOrNull("tw_stock_analysis_watchlist_v1") || []
    };
  }
  function isBackupOverdue(state2) {
    if (!state2.unlocked) return false;
    if (state2.meta && state2.meta.remindDisabled) return false;
    const dirty = Number(state2.meta.dirtyCount) || 0;
    if (dirty <= 0) return false;
    if (dirty >= (state2.meta.remindChanges || DEFAULT_REMIND_CHANGES)) return true;
    if (state2.meta.lastBackupAt) {
      const lastMs = Date.parse(state2.meta.lastBackupAt);
      const dayLimit = (state2.meta.remindDays || DEFAULT_REMIND_DAYS) * 864e5;
      if (Number.isFinite(lastMs) && Date.now() - lastMs >= dayLimit) return true;
    }
    return false;
  }
  function isBannerSnoozed(state2) {
    if (state2.bannerSnoozedAtCount < 0) return false;
    const step = Math.max(1, Number(state2.meta.remindChanges) || DEFAULT_REMIND_CHANGES);
    return (Number(state2.meta.dirtyCount) || 0) < state2.bannerSnoozedAtCount + step;
  }
  function markBackupCompleted(state2, hooks2, reasonLabel = "") {
    patchMeta(state2, {
      lastBackupAt: (/* @__PURE__ */ new Date()).toISOString(),
      dirtyCount: 0
    });
    state2.autoBackupBannerRequested = false;
    state2.bannerSnoozedAtCount = -1;
    if (hooks2 && hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
    if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
    if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
    if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
    return reasonLabel;
  }
  function isDemoMode2() {
    try {
      const demo = globalThis.TWStockDemo;
      return Boolean(demo && typeof demo.isActive === "function" && demo.isActive());
    } catch (_) {
      return false;
    }
  }
  async function probeAutoBackupPermissionQuietly(state2) {
    if (isDemoMode2()) {
      state2.autoBackupNeedsPerm = false;
      state2.autoBackupBannerRequested = false;
      state2.permBannerSnoozed = false;
      state2.autoBackupLastErr = "";
      return false;
    }
    if (!state2.meta.autoBackupEnabled) {
      state2.autoBackupNeedsPerm = false;
      state2.autoBackupBannerRequested = false;
      state2.permBannerSnoozed = false;
      state2.autoBackupLastErr = "";
      return false;
    }
    try {
      if (!state2.autoBackupHandle) {
        state2.autoBackupHandle = await loadAutoBackupHandleFromIdb(state2.nsId);
      }
      if (!state2.autoBackupHandle) {
        state2.autoBackupNeedsPerm = true;
        state2.autoBackupLastErr = "尚未選取自動同步檔案或控制權已失效";
        return false;
      }
      const curPerm = typeof state2.autoBackupHandle.queryPermission === "function" ? await state2.autoBackupHandle.queryPermission({ mode: "readwrite" }) : "granted";
      if (curPerm === "granted") {
        state2.autoBackupNeedsPerm = false;
        state2.autoBackupBannerRequested = false;
        state2.permBannerSnoozed = false;
        state2.autoBackupLastErr = "";
        return true;
      }
      state2.autoBackupNeedsPerm = true;
      state2.autoBackupLastErr = "等待重新授權寫入本機／異地備份檔";
    } catch (err) {
      state2.autoBackupNeedsPerm = true;
      state2.autoBackupLastErr = err && err.message || "無法檢查自動同步檔案權限";
    }
    return false;
  }
  async function reauthAutoBackupPermission(state2, hooks2) {
    if (isDemoMode2()) {
      return {
        ok: false,
        missingHandle: true,
        message: "線上示範模式不支援自動同步備份，請下載離線正式版後使用"
      };
    }
    if (!state2.meta.autoBackupEnabled) {
      return {
        ok: false,
        missingHandle: true,
        message: "尚未啟用自動同步備份，請先綁定 .vault.enc 檔"
      };
    }
    if (!state2.autoBackupHandle) {
      state2.autoBackupHandle = await loadAutoBackupHandleFromIdb(state2.nsId);
    }
    if (!state2.autoBackupHandle) {
      state2.autoBackupNeedsPerm = true;
      state2.autoBackupLastErr = "找不到原自動同步檔案控制權，請重新綁定 .vault.enc 檔";
      if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
      if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
      if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
      return {
        ok: false,
        missingHandle: true,
        message: state2.autoBackupLastErr
      };
    }
    try {
      const perm = typeof state2.autoBackupHandle.requestPermission === "function" ? await state2.autoBackupHandle.requestPermission({ mode: "readwrite" }) : "granted";
      if (perm !== "granted") {
        state2.autoBackupNeedsPerm = true;
        state2.autoBackupLastErr = "尚未授予檔案寫入權限，請再試一次";
        if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
        if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
        if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
        return {
          ok: false,
          missingHandle: false,
          message: state2.autoBackupLastErr
        };
      }
      state2.autoBackupNeedsPerm = false;
      state2.autoBackupBannerRequested = false;
      state2.permBannerSnoozed = false;
      state2.autoBackupLastErr = "";
      if (hooks2 && hooks2.flush) await hooks2.flush();
      if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
      if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
      if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
      if (state2.autoBackupNeedsPerm) {
        return {
          ok: false,
          missingHandle: false,
          fileName: state2.meta.autoBackupFileName || "",
          message: state2.autoBackupLastErr || "自動同步寫入失敗"
        };
      }
      return {
        ok: true,
        missingHandle: false,
        fileName: state2.meta.autoBackupFileName || "",
        message: `已恢復自動同步並完成寫入：${state2.meta.autoBackupFileName || ".vault.enc"}`
      };
    } catch (err) {
      state2.autoBackupNeedsPerm = true;
      state2.autoBackupLastErr = err && err.message || "重新授權自動同步失敗";
      if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
      if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
      if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
      return {
        ok: false,
        missingHandle: false,
        message: state2.autoBackupLastErr
      };
    }
  }
  async function syncAutoBackupIfConfigured(state2, hooks2, env, opts = {}) {
    if (isDemoMode2()) return false;
    const quiet = Boolean(opts && opts.quiet);
    const serialized = JSON.stringify(env);
    if (state2.meta.autoBackupEnabled) {
      try {
        if (!state2.autoBackupHandle) {
          state2.autoBackupHandle = await loadAutoBackupHandleFromIdb(state2.nsId);
        }
        if (!state2.autoBackupHandle) {
          state2.autoBackupNeedsPerm = true;
          if (!quiet) state2.autoBackupBannerRequested = true;
          state2.autoBackupLastErr = "尚未選取自動同步檔案或控制權已失效";
          if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
          if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
          if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
          return false;
        }
        const perm = typeof state2.autoBackupHandle.queryPermission === "function" ? await state2.autoBackupHandle.queryPermission({ mode: "readwrite" }) : "granted";
        if (perm !== "granted") {
          state2.autoBackupNeedsPerm = true;
          if (!quiet) state2.autoBackupBannerRequested = true;
          state2.autoBackupLastErr = "等待重新授權寫入本機／異地備份檔";
          if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
          if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
          if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
          return false;
        }
        const w = await state2.autoBackupHandle.createWritable();
        await w.write(serialized);
        await w.close();
        patchMeta(state2, {
          lastBackupAt: (/* @__PURE__ */ new Date()).toISOString(),
          dirtyCount: 0
        });
        state2.autoBackupNeedsPerm = false;
        state2.autoBackupBannerRequested = false;
        state2.permBannerSnoozed = false;
        state2.autoBackupLastErr = "";
        state2.bannerSnoozedAtCount = -1;
        if (hooks2 && hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
        if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
        if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
        if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
        return true;
      } catch (err) {
        state2.autoBackupNeedsPerm = true;
        if (!quiet) state2.autoBackupBannerRequested = true;
        state2.autoBackupLastErr = err && err.message || "寫入自動備份檔失敗";
        if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
        if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
        if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
        return false;
      }
    }
    return false;
  }
  async function bindAutoBackupFile(state2, hooks2, injectedHandle = null) {
    if (isDemoMode2()) {
      throw new Error("線上示範模式不支援綁定本機自動同步檔；下載離線正式版即可使用");
    }
    let handle = injectedHandle;
    if (handle != null) {
      if (typeof globalThis.FileSystemFileHandle === "function" && !(handle instanceof globalThis.FileSystemFileHandle)) {
        throw new Error("無效的檔案控制權物件（需為 FileSystemFileHandle）");
      }
    }
    if (!handle) {
      if (typeof globalThis.showSaveFilePicker !== "function") {
        throw new Error("目前瀏覽器不支援直接寫入實體檔（Firefox / Safari 請使用「下載 .vault.enc 備份」或「匯出完整資料 JSON」）");
      }
      try {
        handle = await globalThis.showSaveFilePicker({
          suggestedName: `twstock_autobackup_${state2.nsId || "vault"}.vault.enc`,
          types: [{ description: "Encrypted Auto-Backup Vault", accept: { "application/json": [".enc"] } }]
        });
      } catch (err) {
        if (err && err.name === "AbortError") throw err;
        if (err && err.name === "SecurityError") {
          throw new Error("瀏覽器安全限制拒絕開啟檔案存檔對話框（請確認使用新版 Chrome / Edge / Brave 並直接點擊按鈕操作）");
        }
        throw new Error(err && err.message || "開啟自動同步備份檔失敗");
      }
    }
    const fileName = handle.name || `twstock_autobackup_${state2.nsId || "vault"}.vault.enc`;
    state2.autoBackupHandle = handle;
    patchMeta(state2, {
      autoBackupEnabled: true,
      autoBackupFileName: fileName
    });
    state2.autoBackupNeedsPerm = false;
    state2.autoBackupBannerRequested = false;
    state2.permBannerSnoozed = false;
    state2.autoBackupLastErr = "";
    await saveAutoBackupHandleToIdb(state2.nsId, handle);
    if (hooks2 && hooks2.flush) await hooks2.flush();
    if (hooks2 && hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
    if (hooks2 && hooks2.refreshManagerStatusUi) hooks2.refreshManagerStatusUi();
    if (hooks2 && hooks2.refreshBackupBanner) hooks2.refreshBackupBanner();
    if (hooks2 && hooks2.emitMetaChange) hooks2.emitMetaChange();
    return state2.meta.autoBackupFileName;
  }

  // src/vault/ui.js
  var EYE_SHOW_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" /><circle cx="12" cy="12" r="3" /></svg>';
  var EYE_HIDE_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.16 3.19" /><path d="M6.61 6.61A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.39-1.61" /><path d="M14.12 14.12a3 3 0 0 1-4.24-4.24" /><line x1="2" y1="2" x2="22" y2="22" /></svg>';
  var PWD_RULE_CREATE_TEXT = "密碼規則：至少 8 個字元（區分大小寫）；無強制大小寫、數字或特殊符號要求，支援空白與符號，建議混用英數符號或 12 碼以上長片語。";
  var PWD_RULE_UNLOCK_TEXT = "提示：主密碼區分大小寫（建立規則為至少 8 個字元，無強制特殊字元限制）。";
  function evaluatePasswordStrength(pwd) {
    const s = String(pwd ?? "");
    if (!s) {
      return { level: "empty", score: 0, label: "", cls: "text-slate-400" };
    }
    if (s.length < 8) {
      return {
        level: "too_short",
        score: 1,
        label: `密碼強度：過短（目前 ${s.length} 碼，至少需 8 碼）`,
        cls: "text-rose-400"
      };
    }
    let variety = 0;
    if (/[a-z]/.test(s)) variety += 1;
    if (/[A-Z]/.test(s)) variety += 1;
    if (/[0-9]/.test(s)) variety += 1;
    if (/[^A-Za-z0-9]/.test(s)) variety += 1;
    if (s.length >= 16 || s.length >= 12 && variety >= 3) {
      return {
        level: "strong",
        score: 4,
        label: "密碼強度：強（長度與字元組合佳）",
        cls: "text-emerald-400"
      };
    }
    if (s.length >= 12 || s.length >= 10 && variety >= 2 || variety >= 3) {
      return {
        level: "medium",
        score: 3,
        label: "密碼強度：中（建議 12 碼以上長片語或混用符號更安全）",
        cls: "text-amber-300"
      };
    }
    return {
      level: "weak",
      score: 2,
      label: "密碼強度：偏弱（已達 8 碼下限，建議加長至 12 碼以上）",
      cls: "text-amber-300"
    };
  }
  function renderPwdFieldHtml(inputHtml, inputId, extraWrapClass = "") {
    const wrapClass = extraWrapClass ? `vault-pwd-field ${extraWrapClass}` : "vault-pwd-field";
    return `<div class="${wrapClass}">` + inputHtml + `<button type="button" class="vault-pwd-toggle" data-vault-pwd-toggle="${inputId}" aria-label="顯示密碼" aria-pressed="false" title="顯示密碼">${EYE_SHOW_SVG}</button></div>`;
  }
  function setPwdToggleState(btn, visible) {
    btn.classList.toggle("is-visible", visible);
    btn.setAttribute("aria-pressed", visible ? "true" : "false");
    const label = visible ? "隱藏密碼" : "顯示密碼";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    btn.innerHTML = visible ? EYE_HIDE_SVG : EYE_SHOW_SVG;
  }
  function resetPwdVisibility(container) {
    if (!container) return;
    container.querySelectorAll("[data-vault-pwd-toggle]").forEach((btn) => {
      const targetId = btn.getAttribute("data-vault-pwd-toggle");
      const inp = targetId ? document.getElementById(targetId) : null;
      if (inp) inp.type = "password";
      setPwdToggleState(btn, false);
    });
  }
  function buildCreateWarnMessage(hasRecovery) {
    const base = "警告：重建空白金庫會覆寫瀏覽器內的舊密文（會清空網頁新增的交易、筆記與 API Key；但不會刪除你硬碟上的 .vault.enc / .json 備份檔與 *.local.js）。";
    if (hasRecovery) {
      return `${base}若你有「緊急救援金鑰」或備份檔，請改點下方「🆘 用救援金鑰重設密碼」或「📂 掛載 .vault.enc 檔」。`;
    }
    return `${base}若你有備份檔，請改點下方「📂 掛載 .vault.enc 檔」。`;
  }
  var UNLOCK_MAX_FAILS = 5;
  var UNLOCK_COOLDOWN_MS = 3e4;
  function createVaultUi(state2, hooks2) {
    let failedUnlockAttempts = 0;
    let cooldownUntil = 0;
    let cooldownTimer = null;
    let idleCountdownTimer = null;
    let pendingExportEncConfirm = false;
    function hasDockSettingsModal() {
      return Boolean(
        globalThis.TWStock && globalThis.TWStock.Dock && typeof globalThis.TWStock.Dock.openSettingsModal === "function"
      );
    }
    function stopIdleCountdownTimer() {
      if (idleCountdownTimer) {
        clearInterval(idleCountdownTimer);
        idleCountdownTimer = null;
      }
    }
    function updateIdleCountdownLabel() {
      const el = document.getElementById("twVaultIdleCountdown");
      if (!el) return;
      if (!state2.unlocked) {
        el.textContent = "--:--";
        return;
      }
      const idleMs = Math.max(6e4, (Number(state2.meta.idleMinutes) || DEFAULT_IDLE_MINUTES) * 60 * 1e3);
      const lastTs = Math.max(Number(state2.lastActivityAt) || 0, Number(state2.meta.lastActivityAt) || 0) || Date.now();
      const remainSec = Math.max(0, Math.floor((lastTs + idleMs - Date.now()) / 1e3));
      const mm = String(Math.floor(remainSec / 60)).padStart(2, "0");
      const ss = String(remainSec % 60).padStart(2, "0");
      el.textContent = `${mm}:${ss}`;
    }
    function startIdleCountdownTimer() {
      stopIdleCountdownTimer();
      updateIdleCountdownLabel();
      idleCountdownTimer = setInterval(() => {
        const modal = document.getElementById("twVaultManagerModal");
        if (!modal || modal.classList.contains("hidden") || !state2.unlocked) {
          stopIdleCountdownTimer();
          return;
        }
        updateIdleCountdownLabel();
      }, 1e3);
    }
    function syncUnlockCooldownUi() {
      const btn = document.getElementById("twVaultBtnSubmit");
      const remainMs = cooldownUntil - Date.now();
      if (remainMs <= 0) {
        if (cooldownTimer) {
          clearInterval(cooldownTimer);
          cooldownTimer = null;
        }
        if (btn && state2.gateState && (state2.gateState.mode === "unlock_local" || state2.gateState.mode === "unlock_imported")) {
          btn.disabled = false;
          btn.textContent = state2.gateState.mode === "unlock_imported" ? "🔓 解鎖並載入備份金庫" : "🔓 解鎖進入";
        }
        return false;
      }
      const sec = Math.ceil(remainMs / 1e3);
      if (btn) {
        btn.disabled = true;
        btn.textContent = `⏳ 已暫時鎖定（${sec}s）`;
      }
      setGateError(`連續輸入錯誤達 ${UNLOCK_MAX_FAILS} 次，已啟動防誤試冷卻鎖定，請於 ${sec} 秒後再試。`);
      return true;
    }
    function triggerUnlockCooldown() {
      cooldownUntil = Date.now() + UNLOCK_COOLDOWN_MS;
      if (cooldownTimer) clearInterval(cooldownTimer);
      syncUnlockCooldownUi();
      cooldownTimer = setInterval(() => {
        if (!syncUnlockCooldownUi()) {
          setGateError("");
        }
      }, 500);
    }
    function setGateError(msg) {
      const errEl = document.getElementById("twVaultGateError");
      if (!errEl) return;
      if (!msg) {
        errEl.classList.add("hidden");
        errEl.textContent = "";
      } else {
        errEl.classList.remove("hidden");
        errEl.textContent = msg;
      }
    }
    function setFeedbackMsg(elId, msg, tone = "success") {
      const el = document.getElementById(elId);
      if (!el) return;
      if (tone === "error") {
        el.className = "vault-subtext text-rose-400";
      } else if (tone === "warn") {
        el.className = "vault-subtext text-amber-300";
      } else {
        el.className = "vault-subtext text-emerald-400";
      }
      el.textContent = msg || "";
    }
    let bannerProbeInFlight = false;
    function refreshBackupBanner() {
      if (typeof document === "undefined" || !document.body) return;
      const ban = document.getElementById("twVaultBackupBanner");
      if (!state2.unlocked) {
        if (ban) ban.classList.add("hidden");
        return;
      }
      const permAlert = Boolean(
        state2.meta.autoBackupEnabled && state2.autoBackupNeedsPerm && state2.autoBackupBannerRequested && !state2.permBannerSnoozed
      );
      const overdue = !isBannerSnoozed(state2) && isBackupOverdue(state2);
      if (!permAlert && !overdue) {
        if (ban) ban.classList.add("hidden");
        return;
      }
      ensureVaultUiMounted();
      const bEl = document.getElementById("twVaultBackupBanner");
      const titleEl = document.getElementById("twVaultBackupBannerTitle");
      const descEl = document.getElementById("twVaultBackupBannerDesc");
      const reauthBtn = document.getElementById("twVaultBtnBannerReauth");
      if (!bEl) return;
      const lastTxt = state2.meta.lastBackupAt ? new Date(state2.meta.lastBackupAt).toLocaleString("zh-TW") : "尚未匯出過實體檔";
      const fileLabel = state2.meta.autoBackupFileName || ".vault.enc";
      const dirtyCount = state2.meta.dirtyCount || 0;
      if (state2.meta.autoBackupEnabled) {
        if (state2.autoBackupNeedsPerm || !state2.autoBackupHandle) {
          titleEl.textContent = "🔄 自動同步備份待重新授權";
          descEl.textContent = `上次備份：${lastTxt} ｜ 尚未同步異動：${dirtyCount} 次。點擊「一鍵重新授權自動同步」即可恢復寫入 ${fileLabel}，或改用手動下載。`;
          reauthBtn.classList.remove("hidden");
        } else {
          titleEl.textContent = "🔄 自動同步備份尚未完成同步";
          descEl.textContent = `上次備份：${lastTxt} ｜ 尚未同步異動：${dirtyCount} 次。點擊「一鍵重新授權自動同步」立即授權並同步 ${fileLabel}，或改用手動下載。`;
          reauthBtn.classList.remove("hidden");
          if (!bannerProbeInFlight) {
            bannerProbeInFlight = true;
            probeAutoBackupPermissionQuietly(state2).finally(() => {
              bannerProbeInFlight = false;
            }).then(() => {
              if (state2.unlocked) refreshBackupBanner();
            });
          }
        }
      } else {
        titleEl.textContent = "⚠ 提醒：太久沒備份囉（避免意外清快取遺失）";
        descEl.textContent = `上次備份：${lastTxt} ｜ 尚未備份異動：${dirtyCount} 次。建議立即下載加密檔或 JSON 備份。`;
        reauthBtn.classList.add("hidden");
      }
      bEl.classList.remove("hidden");
    }
    function openRecoveryModal(recKey, msgText = "") {
      ensureVaultUiMounted();
      state2.activeModalRecoveryKey = recKey;
      document.getElementById("twVaultRecoveryKeyDisplay").textContent = recKey;
      if (msgText) document.getElementById("twVaultRecoveryBannerMsg").textContent = msgText;
      document.getElementById("twVaultRecoveryModal").classList.remove("hidden");
    }
    function syncVaultRemindControls() {
      const disChk = document.getElementById("twVaultRemindDisabled");
      const ackChk = document.getElementById("twVaultRemindDisableAck");
      const warnBox = document.getElementById("twVaultRemindWarnBox");
      const remDays = document.getElementById("twVaultRemindDays");
      const remChanges = document.getElementById("twVaultRemindChanges");
      const saveBtn = document.getElementById("twVaultBtnSaveBackupPrefs");
      const disabled = Boolean(disChk && disChk.checked);
      const acked = Boolean(ackChk && ackChk.checked);
      if (remDays) remDays.disabled = disabled;
      if (remChanges) remChanges.disabled = disabled;
      if (warnBox) warnBox.classList.toggle("hidden", !disabled);
      if (saveBtn) saveBtn.disabled = disabled && !acked;
    }
    async function refreshManagerStatusUi() {
      const box = document.getElementById("twVaultMgrStatusBox");
      const mgrMeta = document.getElementById("twVaultMgrMeta");
      const seedWarn = document.getElementById("twVaultMgrSeedWarn");
      const idleSel = document.getElementById("twVaultIdleSelect");
      const abBadge = document.getElementById("twVaultAutoBackupBadge");
      const abStatus = document.getElementById("twVaultAutoBackupStatus");
      const bindBtn = document.getElementById("twVaultBtnBindAutoBackup");
      const reauthAbBtn = document.getElementById("twVaultBtnReauthAutoBackup");
      const syncNowBtn = document.getElementById("twVaultBtnSyncAutoBackupNow");
      const unbindBtn = document.getElementById("twVaultBtnUnbindAutoBackup");
      const remDays = document.getElementById("twVaultRemindDays");
      const remChanges = document.getElementById("twVaultRemindChanges");
      const recTxt = document.getElementById("twVaultRecoveryStatusText");
      if (!box) return;
      const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
      const demoNotice = document.getElementById("twVaultDemoLockNotice");
      if (demoNotice) demoNotice.classList.toggle("hidden", !isDemo);
      const demoDisableIds = [
        "twVaultOldPwd",
        "twVaultNewPwd1",
        "twVaultNewPwd2",
        "twVaultRecRegenPwd",
        "twVaultRecVerifyInput",
        "twVaultIdleSelect",
        "twVaultBtnSaveIdle",
        "twVaultBtnBindAutoBackup",
        "twVaultBtnReauthAutoBackup",
        "twVaultBtnSyncAutoBackupNow",
        "twVaultBtnUnbindAutoBackup",
        "twVaultRemindDays",
        "twVaultRemindChanges",
        "twVaultRemindDisabled",
        "twVaultRemindDisableAck",
        "twVaultBtnSaveBackupPrefs",
        "twVaultBtnExportEnc",
        "twVaultBtnIntegrityCheck"
      ];
      for (const id of demoDisableIds) {
        const el = document.getElementById(id);
        if (el) el.disabled = isDemo;
      }
      ["twVaultFormChangePwd", "twVaultFormRegenRecovery", "twVaultFormVerifyRecovery"].forEach((formId) => {
        const form = document.getElementById(formId);
        if (!form) return;
        form.querySelectorAll('button[type="submit"], input').forEach((ctrl) => {
          ctrl.disabled = isDemo;
        });
      });
      if (isDemo) {
        if (mgrMeta) mgrMeta.textContent = "線上互動示範模式（純分頁記憶體，絕不寫入本機磁碟／localStorage／IndexedDB）";
        box.innerHTML = `
        <div class="vault-kpi-grid">
          <div class="vault-kpi-cell">
            <div class="vault-kpi-label">運作模式</div>
            <div class="vault-kpi-value text-amber-300">公開示範環境</div>
            <div class="vault-subtext text-slate-400">未啟用主密碼與 WebCrypto 加密</div>
          </div>
          <div class="vault-kpi-cell">
            <div class="vault-kpi-label">儲存範圍</div>
            <div class="vault-kpi-value text-sky-300">單分頁 sessionStorage</div>
            <div class="vault-subtext text-slate-400">關閉分頁即自動清除</div>
          </div>
        </div>
      `;
        if (abBadge) {
          abBadge.textContent = "示範模式已停用";
          abBadge.className = "text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300";
        }
        if (abStatus) abStatus.textContent = "線上示範環境不會要求檔案寫入權限，也不會寫入 localStorage 或 IndexedDB。";
        if (reauthAbBtn) reauthAbBtn.classList.add("hidden");
        if (syncNowBtn) syncNowBtn.classList.add("hidden");
        if (unbindBtn) unbindBtn.classList.add("hidden");
        if (recTxt) recTxt.textContent = "示範模式未啟用救援金鑰";
        if (seedWarn) seedWarn.classList.add("hidden");
        return;
      }
      const hasDock = hasDockSettingsModal();
      const backupTabBtn = document.querySelector('#twVaultManagerModal [data-vault-tab="backup"]');
      if (backupTabBtn) backupTabBtn.textContent = hasDock ? "金庫狀態" : "狀態與備份";
      const dockHintEl = document.getElementById("twVaultDockBackupHint");
      if (dockHintEl) dockHintEl.classList.toggle("hidden", !hasDock);
      const localEnv = await readLocalEnvelope(state2);
      const vaultSize = localEnv ? JSON.stringify(localEnv).length : 0;
      let lsVaultSize = 0;
      try {
        const rawLs = globalThis.localStorage.getItem(lsKeyVault(state2.nsId));
        lsVaultSize = rawLs ? rawLs.length : 0;
      } catch (_) {
      }
      const modeLabel = state2.storageBackend === "memory" ? "純記憶體降級" : state2.storageBackend === "localStorage" ? "localStorage 降級" : "IndexedDB 加密庫";
      if (mgrMeta) mgrMeta.textContent = `ID：${state2.nsId} ｜ 純本機 AES-256-GCM`;
      if (idleSel) idleSel.value = String(state2.meta.idleMinutes || DEFAULT_IDLE_MINUTES);
      const lastBkpText = state2.meta.lastBackupAt ? new Date(state2.meta.lastBackupAt).toLocaleString("zh-TW") : "尚未匯出";
      const dirtyCount = Number(state2.meta.dirtyCount) || 0;
      const compSuffix = localEnv && localEnv.comp === "gzip" ? " (GZIP)" : "";
      const iterLabel = Number(state2.currentIter || KDF_ITERATIONS).toLocaleString("zh-TW");
      box.innerHTML = `
      <div class="vault-kpi-grid">
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">儲存層 / 加密版本</div>
          <div class="vault-kpi-value text-sky-300">${modeLabel}</div>
          <div class="vault-subtext text-slate-400">AES-256-GCM · PBKDF2 ${iterLabel} 次</div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">自動上鎖倒數</div>
          <div id="twVaultIdleCountdown" class="vault-kpi-value font-mono text-emerald-400">--:--</div>
          <div class="vault-subtext text-slate-400">目前設定 ${Number(state2.meta.idleMinutes) || DEFAULT_IDLE_MINUTES} 分鐘無操作</div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">密文大小 / 明文殘留</div>
          <div class="vault-kpi-value font-mono">${vaultSize.toLocaleString("zh-TW")} B${compSuffix} <span class="${lsVaultSize === 0 ? "text-emerald-400" : "text-amber-300"}">(${lsVaultSize} B)</span></div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">最近備份 / 未備份異動</div>
          <div class="vault-kpi-value">${escapeHtml(lastBkpText)}</div>
          <div class="vault-subtext font-mono ${dirtyCount > 0 ? "text-amber-300" : "text-emerald-400"}">未備份 ${dirtyCount} 筆${state2.meta.remindDisabled ? " · 已停用提醒" : ""}</div>
        </div>
      </div>
    `;
      updateIdleCountdownLabel();
      if (abBadge && abStatus && unbindBtn) {
        const hasFileApi = typeof globalThis.showSaveFilePicker === "function";
        if (state2.meta.autoBackupEnabled) {
          abBadge.textContent = state2.autoBackupNeedsPerm ? "待授權同步" : "已啟用自動同步";
          abBadge.className = state2.autoBackupNeedsPerm ? "text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300" : "text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300";
          abStatus.textContent = `同步目標檔案：${state2.meta.autoBackupFileName || "twstock_auto_backup.vault.enc"}${state2.autoBackupLastErr ? `（${state2.autoBackupLastErr}）` : "（核心異動自動加密同步；不含行情與 AI 暫存快取）"}`;
          if (bindBtn) bindBtn.textContent = "📂 更換同步檔案";
          if (reauthAbBtn) reauthAbBtn.classList.toggle("hidden", !state2.autoBackupNeedsPerm);
          if (syncNowBtn) syncNowBtn.classList.toggle("hidden", Boolean(state2.autoBackupNeedsPerm));
          unbindBtn.classList.remove("hidden");
        } else {
          abBadge.textContent = hasFileApi ? "未綁定（Chrome / Edge / Brave 支援直寫）" : "瀏覽器未開放直寫（自動切換為一鍵下載 .vault.enc）";
          abBadge.className = "text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400";
          abStatus.textContent = hasFileApi ? "綁定本機／異地資料夾之 .vault.enc 檔後，每次核心資料變更將自動鏡像加密寫入（不經雲端上傳，僅含核心帳務、筆記與設定）。" : "目前瀏覽器（如 Firefox / Safari）不支援直接覆寫實體檔案，請點擊上方「下載 .vault.enc 加密備份」或「匯出完整資料 JSON」保存。";
          if (bindBtn) bindBtn.textContent = "📂 綁定自動同步檔 (.vault.enc)";
          if (reauthAbBtn) reauthAbBtn.classList.add("hidden");
          if (syncNowBtn) syncNowBtn.classList.add("hidden");
          unbindBtn.classList.add("hidden");
        }
      }
      if (remDays) remDays.value = String(state2.meta.remindDays || DEFAULT_REMIND_DAYS);
      if (remChanges) remChanges.value = String(state2.meta.remindChanges || DEFAULT_REMIND_CHANGES);
      const remDis = document.getElementById("twVaultRemindDisabled");
      const remAck = document.getElementById("twVaultRemindDisableAck");
      const isRemindDisabled = Boolean(state2.meta.remindDisabled);
      if (remDis) remDis.checked = isRemindDisabled;
      if (remAck) remAck.checked = isRemindDisabled;
      syncVaultRemindControls();
      if (recTxt) {
        recTxt.textContent = state2.currentRecoveryWrap ? `已綁定（末 4 碼：••••${escapeHtml(state2.currentRecoveryWrap.hint || "****")}）` : "尚未設定救援金鑰（建議立即補建）";
      }
      const hasSeed = Boolean(
        globalThis.INITIAL_PORTFOLIO_DATA && Array.isArray(globalThis.INITIAL_PORTFOLIO_DATA.stocks) && globalThis.INITIAL_PORTFOLIO_DATA.stocks.length > 0
      );
      if (seedWarn) {
        if (hasSeed && Object.keys(state2.memStore).length > 0) {
          seedWarn.classList.remove("hidden");
          seedWarn.textContent = "提醒：你的初始資料已加密存入本金庫。建議綁定自動備份檔或匯出 JSON，並妥善保存「緊急救援金鑰（TWST-...）」。";
        } else {
          seedWarn.classList.add("hidden");
        }
      }
    }
    function updateDismissButton({ visible, label, returnToUnlock }) {
      const btnDismiss = document.getElementById("twVaultBtnDismissGate");
      if (btnDismiss) {
        btnDismiss.textContent = label;
        btnDismiss.classList.toggle("hidden", !visible);
      }
      state2.gateState.returnToUnlock = Boolean(returnToUnlock);
    }
    function updatePwdRuleHint(isCreateOrRecover) {
      const hintEl = document.getElementById("twVaultPwdRuleHint");
      if (hintEl) {
        hintEl.textContent = isCreateOrRecover ? PWD_RULE_CREATE_TEXT : PWD_RULE_UNLOCK_TEXT;
      }
      updatePwdStrengthHint(isCreateOrRecover);
    }
    function updatePwdStrengthHint(forceShow) {
      const strengthEl = document.getElementById("twVaultPwdStrength");
      if (!strengthEl) return;
      const mode = state2.gateState && state2.gateState.mode;
      const show = typeof forceShow === "boolean" ? forceShow : mode === "create" || mode === "recover";
      if (!show) {
        strengthEl.classList.add("hidden");
        strengthEl.textContent = "";
        return;
      }
      const pwdInp = document.getElementById("twVaultPwdInput");
      const res = evaluatePasswordStrength(pwdInp ? pwdInp.value : "");
      if (!res.label) {
        strengthEl.classList.add("hidden");
        strengthEl.textContent = "";
        return;
      }
      strengthEl.className = `vault-subtext mt-1 ${res.cls}`;
      strengthEl.textContent = res.label;
      strengthEl.classList.remove("hidden");
    }
    async function renderUnlockGate(noticeText = "") {
      ensureVaultUiMounted();
      const overlay = document.getElementById("twVaultGateOverlay");
      const titleEl = document.getElementById("twVaultGateTitle");
      const noticeEl = document.getElementById("twVaultGateNotice");
      const permBox = document.getElementById("twVaultHandlePermBox");
      const recWrap = document.getElementById("twVaultRecoveryInputWrap");
      const recInp = document.getElementById("twVaultRecoveryInput");
      const pwdLabel = document.getElementById("twVaultPwdLabel");
      const confirmWrap = document.getElementById("twVaultPwdConfirmWrap");
      const createWarnBox = document.getElementById("twVaultCreateWarnBox");
      const legacyWrap = document.getElementById("twVaultLegacyWrap");
      const chkLegacy = document.getElementById("twVaultChkImportLegacy");
      const btnRecover = document.getElementById("twVaultBtnSwitchRecovery");
      const btnCreate = document.getElementById("twVaultBtnSwitchCreate");
      const btnSubmit = document.getElementById("twVaultBtnSubmit");
      const pwdInp = document.getElementById("twVaultPwdInput");
      const pwd2Inp = document.getElementById("twVaultPwdConfirm");
      setGateError("");
      pwdInp.value = "";
      pwd2Inp.value = "";
      recInp.value = "";
      resetPwdVisibility(overlay);
      recWrap.classList.add("hidden");
      pwdLabel.textContent = "主密碼（Master Password）";
      createWarnBox.classList.add("hidden");
      if (noticeText) {
        noticeEl.classList.remove("hidden");
        noticeEl.textContent = noticeText;
      } else {
        noticeEl.classList.add("hidden");
      }
      const localEnv = await readLocalEnvelope(state2);
      if (permBox) permBox.classList.add("hidden");
      if (localEnv) {
        state2.gateState = {
          mode: "unlock_local",
          pendingEnv: localEnv,
          pendingHandle: null,
          prevEnv: localEnv,
          returnToUnlock: false
        };
        titleEl.textContent = "解鎖本機資安加密金庫";
        confirmWrap.classList.add("hidden");
        legacyWrap.classList.add("hidden");
        btnRecover.classList.toggle("hidden", !(localEnv && localEnv.recovery));
        btnCreate.classList.remove("hidden");
        btnSubmit.textContent = "🔓 解鎖進入";
        updatePwdRuleHint(false);
      } else {
        state2.gateState = {
          mode: "create",
          pendingEnv: null,
          pendingHandle: null,
          prevEnv: null,
          returnToUnlock: false
        };
        titleEl.textContent = "建立本機資安加密金庫";
        confirmWrap.classList.remove("hidden");
        createWarnBox.classList.remove("hidden");
        btnRecover.classList.add("hidden");
        btnCreate.classList.add("hidden");
        btnSubmit.textContent = "🛡️ 建立並加密進入";
        updatePwdRuleHint(true);
        const legacy = listLegacyPlaintextKeys();
        if (legacy.dataKeys.length > 0) {
          legacyWrap.classList.remove("hidden");
          chkLegacy.checked = Boolean(state2.bootOpts.hasLocalSeed);
        } else {
          legacyWrap.classList.add("hidden");
          chkLegacy.checked = false;
        }
      }
      updateDismissButton({
        visible: Boolean(state2.bootOpts && state2.bootOpts.allowDismiss),
        label: "✕ 稍後再說",
        returnToUnlock: false
      });
      overlay.classList.remove("hidden");
      setTimeout(() => {
        try {
          pwdInp.focus();
        } catch (_) {
        }
      }, 50);
    }
    function setActiveManagerTab(tabKey = "backup") {
      const modal = document.getElementById("twVaultManagerModal");
      if (!modal) return;
      modal.querySelectorAll("[data-vault-tab]").forEach((btn) => {
        const active = btn.getAttribute("data-vault-tab") === tabKey;
        btn.classList.toggle("is-active", active);
      });
      modal.querySelectorAll("[data-vault-panel]").forEach((panel) => {
        const active = panel.getAttribute("data-vault-panel") === tabKey;
        panel.classList.toggle("hidden", !active);
      });
    }
    function openManagerModal() {
      if (!state2.unlocked) {
        renderUnlockGate("請先解鎖金庫");
        return;
      }
      ensureVaultUiMounted();
      const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
      if (!isDemo) {
        loadMeta(state2);
      }
      refreshManagerStatusUi();
      setActiveManagerTab("backup");
      document.getElementById("twVaultChgPwdMsg").textContent = "";
      document.getElementById("twVaultRecRegenMsg").textContent = "";
      document.getElementById("twVaultBackupPrefsMsg").textContent = "";
      setFeedbackMsg("twVaultAutoBackupMsg", "", "success");
      setFeedbackMsg("twVaultIdlePrefMsg", "", "success");
      document.getElementById("twVaultOldPwd").value = "";
      document.getElementById("twVaultNewPwd1").value = "";
      document.getElementById("twVaultNewPwd2").value = "";
      document.getElementById("twVaultRecRegenPwd").value = "";
      const mgrModal = document.getElementById("twVaultManagerModal");
      pendingExportEncConfirm = false;
      document.getElementById("twVaultExportEncConfirmBar")?.classList.add("hidden");
      const integrityMsg = document.getElementById("twVaultIntegrityMsg");
      if (integrityMsg) integrityMsg.textContent = isDemo ? "線上示範模式不寫入加密密文，免執行完整性自檢。" : "";
      const verifyRecMsg = document.getElementById("twVaultRecVerifyMsg");
      if (verifyRecMsg) verifyRecMsg.textContent = "";
      const verifyRecInp = document.getElementById("twVaultRecVerifyInput");
      if (verifyRecInp) verifyRecInp.value = "";
      resetPwdVisibility(mgrModal);
      mgrModal.classList.remove("hidden");
      startIdleCountdownTimer();
      if (!isDemo && state2.meta.autoBackupEnabled) {
        probeAutoBackupPermissionQuietly(state2).then(() => {
          if (!state2.unlocked) return;
          refreshManagerStatusUi();
          refreshBackupBanner();
        });
      }
    }
    function closeManagerModal() {
      const mgrModal = document.getElementById("twVaultManagerModal");
      if (!mgrModal || mgrModal.classList.contains("hidden")) return;
      stopIdleCountdownTimer();
      pendingExportEncConfirm = false;
      document.getElementById("twVaultExportEncConfirmBar")?.classList.add("hidden");
      resetPwdVisibility(mgrModal);
      mgrModal.classList.add("hidden");
    }
    function showOnboardingOverlay(opts = {}) {
      ensureVaultUiMounted();
      const overlay = document.getElementById("twVaultOnboardingOverlay");
      const confirmBtn = document.getElementById("twVaultBtnConfirmOnboarding");
      if (!overlay || !confirmBtn) return Promise.resolve(false);
      const label = typeof opts.confirmLabel === "string" && opts.confirmLabel.trim() ? opts.confirmLabel.trim() : "✅ 我已了解並同意，進入操作頁面";
      confirmBtn.textContent = label;
      overlay.classList.remove("hidden");
      setTimeout(() => {
        try {
          confirmBtn.focus();
        } catch (_) {
        }
      }, 50);
      return new Promise((resolve) => {
        const onConfirm = () => {
          overlay.classList.add("hidden");
          resolve(true);
        };
        confirmBtn.addEventListener("click", onConfirm, { once: true });
      });
    }
    function showStorageDegradedBanner() {
      ensureVaultUiMounted();
      const banner = document.getElementById("twVaultStorageBanner");
      if (banner) banner.classList.remove("hidden");
    }
    function bindVaultUiEvents() {
      const uiRoot = document.getElementById("twVaultUiRoot");
      if (uiRoot) {
        uiRoot.querySelectorAll("[data-vault-pwd-toggle]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const targetId = btn.getAttribute("data-vault-pwd-toggle");
            const inp = targetId ? document.getElementById(targetId) : null;
            if (!inp) return;
            const nextVisible = inp.type === "password";
            inp.type = nextVisible ? "text" : "password";
            setPwdToggleState(btn, nextVisible);
          });
        });
      }
      const pwdInputEl = document.getElementById("twVaultPwdInput");
      if (pwdInputEl) {
        pwdInputEl.addEventListener("input", () => updatePwdStrengthHint());
      }
      const dismissBtn = document.getElementById("twVaultBtnDismissGate");
      if (dismissBtn) {
        dismissBtn.addEventListener("click", () => {
          if (state2.gateState && state2.gateState.returnToUnlock) {
            renderUnlockGate();
            return;
          }
          resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
          document.getElementById("twVaultGateOverlay").classList.add("hidden");
          hooks2.resolveGate(false);
        });
      }
      const closeStorageBannerBtn = document.getElementById("twVaultBtnCloseStorageBanner");
      if (closeStorageBannerBtn) {
        closeStorageBannerBtn.addEventListener("click", () => {
          document.getElementById("twVaultStorageBanner").classList.add("hidden");
        });
      }
      document.getElementById("twVaultBtnSwitchRecovery").addEventListener("click", () => {
        const prevEnv = state2.gateState.prevEnv || state2.gateState.pendingEnv || null;
        state2.gateState = {
          mode: "recover",
          pendingEnv: state2.gateState.pendingEnv || prevEnv,
          pendingHandle: state2.gateState.pendingHandle,
          prevEnv,
          returnToUnlock: true
        };
        resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
        document.getElementById("twVaultGateTitle").textContent = "透過救援金鑰無損重設主密碼";
        document.getElementById("twVaultRecoveryInputWrap").classList.remove("hidden");
        document.getElementById("twVaultPwdLabel").textContent = "設定新主密碼（至少 8 碼）";
        document.getElementById("twVaultPwdConfirmWrap").classList.remove("hidden");
        document.getElementById("twVaultCreateWarnBox").classList.add("hidden");
        document.getElementById("twVaultLegacyWrap").classList.add("hidden");
        document.getElementById("twVaultBtnSwitchRecovery").classList.add("hidden");
        document.getElementById("twVaultBtnSwitchCreate").classList.remove("hidden");
        document.getElementById("twVaultBtnSubmit").textContent = "🆘 驗證救援金鑰並重設主密碼";
        updatePwdRuleHint(true);
        updateDismissButton({ visible: true, label: "✕ 取消", returnToUnlock: true });
        setGateError("");
        setTimeout(() => {
          try {
            document.getElementById("twVaultRecoveryInput").focus();
          } catch (_) {
          }
        }, 50);
      });
      document.getElementById("twVaultBtnSwitchCreate").addEventListener("click", () => {
        const prevEnv = state2.gateState.prevEnv || state2.gateState.pendingEnv || null;
        const hasRecovery = Boolean(prevEnv && prevEnv.recovery);
        state2.gateState = {
          mode: "create",
          pendingEnv: null,
          pendingHandle: null,
          prevEnv,
          returnToUnlock: true
        };
        resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
        document.getElementById("twVaultGateTitle").textContent = "重建全新加密金庫（警告：將清除瀏覽器內資料）";
        document.getElementById("twVaultRecoveryInputWrap").classList.add("hidden");
        document.getElementById("twVaultPwdLabel").textContent = "主密碼（Master Password）";
        document.getElementById("twVaultPwdConfirmWrap").classList.remove("hidden");
        document.getElementById("twVaultCreateWarnBox").classList.remove("hidden");
        document.getElementById("twVaultBtnSwitchRecovery").classList.toggle("hidden", !hasRecovery);
        document.getElementById("twVaultBtnSwitchCreate").classList.add("hidden");
        document.getElementById("twVaultBtnSubmit").textContent = "🛡️ 建立全新金庫（覆蓋舊檔）";
        updatePwdRuleHint(true);
        updateDismissButton({ visible: true, label: "✕ 取消", returnToUnlock: true });
        const legacy = listLegacyPlaintextKeys();
        const lw = document.getElementById("twVaultLegacyWrap");
        if (legacy.dataKeys.length > 0) {
          lw.classList.remove("hidden");
          document.getElementById("twVaultChkImportLegacy").checked = Boolean(state2.bootOpts.hasLocalSeed);
        } else {
          lw.classList.add("hidden");
        }
        setGateError(buildCreateWarnMessage(hasRecovery));
      });
      document.getElementById("twVaultGateFileInput").addEventListener("change", async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const parsed = JSON.parse(await f.text());
          if (!parsed || parsed.magic !== VAULT_MAGIC) throw new Error("檔案不是有效的 TWSTOCK 加密金庫");
          const prevEnv = state2.gateState.prevEnv || await readLocalEnvelope(state2);
          state2.gateState = {
            mode: "unlock_imported",
            pendingEnv: parsed,
            pendingHandle: null,
            prevEnv,
            returnToUnlock: Boolean(prevEnv)
          };
          resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
          document.getElementById("twVaultGateTitle").textContent = `從備份檔解鎖：${f.name}`;
          document.getElementById("twVaultRecoveryInputWrap").classList.add("hidden");
          document.getElementById("twVaultPwdLabel").textContent = "主密碼（Master Password）";
          document.getElementById("twVaultPwdConfirmWrap").classList.add("hidden");
          document.getElementById("twVaultCreateWarnBox").classList.add("hidden");
          document.getElementById("twVaultLegacyWrap").classList.add("hidden");
          document.getElementById("twVaultBtnSwitchRecovery").classList.toggle("hidden", !parsed.recovery);
          document.getElementById("twVaultBtnSwitchCreate").classList.toggle("hidden", !prevEnv);
          document.getElementById("twVaultBtnSubmit").textContent = "🔓 解鎖並載入備份金庫";
          updatePwdRuleHint(false);
          if (prevEnv) {
            updateDismissButton({ visible: true, label: "✕ 取消", returnToUnlock: true });
          } else {
            updateDismissButton({
              visible: Boolean(state2.bootOpts && state2.bootOpts.allowDismiss),
              label: "✕ 稍後再說",
              returnToUnlock: false
            });
          }
          setGateError("");
        } catch (err) {
          setGateError(`讀取檔案失敗：${err.message}`);
        }
        e.target.value = "";
      });
      document.getElementById("twVaultGateForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        if ((state2.gateState.mode === "unlock_local" || state2.gateState.mode === "unlock_imported") && syncUnlockCooldownUi()) {
          return;
        }
        setGateError("");
        const pwd = document.getElementById("twVaultPwdInput").value;
        const pwd2 = document.getElementById("twVaultPwdConfirm").value;
        const recInp = document.getElementById("twVaultRecoveryInput").value;
        const btn = document.getElementById("twVaultBtnSubmit");
        const origTxt = btn.textContent;
        btn.disabled = true;
        btn.textContent = "⏳ 加密運算中...";
        try {
          if (state2.gateState.mode === "create") {
            if (!pwd || pwd.length < 8) throw new Error("主密碼長度至少需 8 個字元");
            if (pwd !== pwd2) throw new Error("兩次輸入的主密碼不一致");
            const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
            const saltB64 = bytesToB64(salt);
            const rawKey = await deriveRawKeyBytes(pwd, salt, KDF_ITERATIONS);
            const vKey = await importAesKeyNonExtractable(rawKey);
            const recKey = generateRecoveryKey();
            state2.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(rawKey, recKey);
            state2.vaultKey = vKey;
            state2.currentSaltB64 = saltB64;
            state2.currentIter = KDF_ITERATIONS;
            state2.memStore = {};
            state2.memSessionSecrets = {};
            state2.meta.mode = "local";
            state2.meta.lastBackupAt = "";
            state2.meta.dirtyCount = 0;
            const importLegacy = Boolean(document.getElementById("twVaultChkImportLegacy")?.checked);
            const mig = absorbAndWipeLegacyKeys(state2, importLegacy);
            mig.wipeCachesOnly();
            const env = await encryptPayload(state2.vaultKey, { v: 1, store: state2.memStore }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
            await writeEnvelopeToDisk(state2, env);
            mig.wipeAll();
            saveMeta(state2);
            await writeSessionWrap(state2, rawKey, state2.currentSaltB64, state2.currentIter);
            rawKey.fill(0);
            state2.unlocked = true;
            if (hooks2.broadcastUnlock) hooks2.broadcastUnlock();
            resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
            document.getElementById("twVaultGateOverlay").classList.add("hidden");
            hooks2.resetIdleTimer();
            hooks2.emitUnlock();
            hooks2.resolveGate(true);
            openRecoveryModal(recKey, "首次建立加密金庫完成！請立即複製或下載保存「緊急救援金鑰」");
          } else if (state2.gateState.mode === "recover") {
            if (!pwd || pwd.length < 8) throw new Error("新主密碼長度至少需 8 個字元");
            if (pwd !== pwd2) throw new Error("兩次輸入的新主密碼不一致");
            let env = state2.gateState.pendingEnv;
            if (!env) env = await readLocalEnvelope(state2);
            if (!env) throw new Error("找不到可供救援的金庫密文");
            if (!env.recovery) throw new Error("此金庫尚未綁定緊急救援金鑰，無法透過救援金鑰復原");
            const oldRawKey = await unwrapVaultRawKeyWithRecovery(env.recovery, recInp);
            const oldVKey = await importAesKeyNonExtractable(oldRawKey);
            oldRawKey.fill(0);
            let decrypted;
            try {
              decrypted = await decryptEnvelopeWithKey(oldVKey, env);
            } catch (_) {
              throw new Error("救援金鑰雖驗證但金庫內容損毀，無法解密");
            }
            const newSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
            const newSaltB64 = bytesToB64(newSalt);
            const newRawKey = await deriveRawKeyBytes(pwd, newSalt, KDF_ITERATIONS);
            const newVKey = await importAesKeyNonExtractable(newRawKey);
            state2.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(newRawKey, recInp);
            state2.vaultKey = newVKey;
            state2.currentSaltB64 = newSaltB64;
            state2.currentIter = KDF_ITERATIONS;
            state2.memStore = decrypted.store || {};
            state2.memSessionSecrets = {};
            const nextEnv = await encryptPayload(state2.vaultKey, { v: 1, store: state2.memStore }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
            await writeEnvelopeToDisk(state2, nextEnv);
            await syncAutoBackupIfConfigured(state2, hooks2, nextEnv);
            await writeSessionWrap(state2, newRawKey, state2.currentSaltB64, state2.currentIter);
            newRawKey.fill(0);
            state2.unlocked = true;
            if (hooks2.broadcastUnlock) hooks2.broadcastUnlock();
            await probeAutoBackupPermissionQuietly(state2);
            resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
            document.getElementById("twVaultGateOverlay").classList.add("hidden");
            hooks2.resetIdleTimer();
            refreshBackupBanner();
            hooks2.emitUnlock();
            hooks2.resolveGate(true);
          } else {
            if (!pwd) throw new Error("請輸入主密碼");
            const env = state2.gateState.pendingEnv;
            if (!env) throw new Error("找不到可用的金庫檔案");
            const salt = b64ToBytes(env.salt);
            const iter = validateKdfIterations(env.iter);
            const rawKey = await deriveRawKeyBytes(pwd, salt, iter);
            const vKey = await importAesKeyNonExtractable(rawKey);
            let decrypted;
            try {
              decrypted = await decryptEnvelopeWithKey(vKey, env);
              failedUnlockAttempts = 0;
              cooldownUntil = 0;
            } catch (_) {
              rawKey.fill(0);
              failedUnlockAttempts += 1;
              if (failedUnlockAttempts >= UNLOCK_MAX_FAILS) {
                failedUnlockAttempts = 0;
                triggerUnlockCooldown();
                return;
              }
              const left = UNLOCK_MAX_FAILS - failedUnlockAttempts;
              throw new Error(`主密碼錯誤或金庫內容已遭竄改（GCM 驗證失敗，再錯 ${left} 次將啟動冷卻鎖定）`);
            }
            state2.vaultKey = vKey;
            state2.currentSaltB64 = env.salt;
            state2.currentIter = iter;
            state2.currentRecoveryWrap = env.recovery || null;
            state2.memStore = decrypted.store || {};
            state2.memSessionSecrets = {};
            await writeSessionWrap(state2, rawKey, state2.currentSaltB64, state2.currentIter);
            rawKey.fill(0);
            if (state2.gateState.mode === "unlock_imported") {
              state2.meta.mode = "local";
              saveMeta(state2);
              await hooks2.flush();
            }
            state2.unlocked = true;
            if (hooks2.broadcastUnlock) hooks2.broadcastUnlock();
            await probeAutoBackupPermissionQuietly(state2);
            resetPwdVisibility(document.getElementById("twVaultGateOverlay"));
            document.getElementById("twVaultGateOverlay").classList.add("hidden");
            hooks2.resetIdleTimer();
            refreshBackupBanner();
            hooks2.emitUnlock();
            hooks2.resolveGate(true);
          }
        } catch (err) {
          setGateError(err.message || "操作失敗");
        } finally {
          btn.disabled = false;
          btn.textContent = origTxt;
        }
      });
      document.getElementById("twVaultBtnCopyRecovery").addEventListener("click", async () => {
        const txt = state2.activeModalRecoveryKey || document.getElementById("twVaultRecoveryKeyDisplay").textContent;
        if (!txt || txt === "--") return;
        try {
          await navigator.clipboard.writeText(txt);
        } catch (_) {
        }
        document.getElementById("twVaultRecoveryBannerMsg").textContent = "已複製救援金鑰到剪貼簿，請貼入密碼管理器並關閉視窗！";
      });
      document.getElementById("twVaultBtnDownloadRecoveryTxt").addEventListener("click", () => {
        const txt = state2.activeModalRecoveryKey || document.getElementById("twVaultRecoveryKeyDisplay").textContent;
        if (!txt || txt === "--") return;
        downloadRecoveryKitTxt(txt, state2.nsId);
      });
      document.getElementById("twVaultBtnCloseRecoveryModal").addEventListener("click", () => {
        state2.activeModalRecoveryKey = "";
        document.getElementById("twVaultRecoveryKeyDisplay").textContent = "--";
        document.getElementById("twVaultRecoveryModal").classList.add("hidden");
      });
      document.getElementById("twVaultBtnBannerReauth").addEventListener("click", async () => {
        const res = await reauthAutoBackupPermission(state2, hooks2);
        if (res && res.ok) {
          setFeedbackMsg("twVaultAutoBackupMsg", res.message, "success");
          return;
        }
        openManagerModal();
        setFeedbackMsg(
          "twVaultAutoBackupMsg",
          res && res.message || "請重新授權或重新綁定自動同步檔案",
          res && res.missingHandle ? "warn" : "error"
        );
      });
      document.getElementById("twVaultBtnBannerEnc").addEventListener("click", async () => {
        await hooks2.flush({ skipAutoBackup: true });
        const env = await encryptPayload(state2.vaultKey, { v: 1, store: buildBackupStore(state2.memStore) }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
        triggerBlobDownload(`twstock_backup_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.vault.enc`, JSON.stringify(env, null, 2));
        markBackupCompleted(state2, hooks2, "手動下載 .vault.enc 加密備份");
      });
      document.getElementById("twVaultBtnBannerJson").addEventListener("click", () => {
        const exportBtn = document.getElementById("btnExportJson");
        if (exportBtn) {
          exportBtn.click();
          return;
        }
        const d = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
        triggerBlobDownload(`台股完整資料備份_${d}.json`, JSON.stringify(buildPlaintextBackupPayload(state2.memStore), null, 2));
        markBackupCompleted(state2, hooks2, "匯出完整資料 JSON");
      });
      document.getElementById("twVaultBtnBannerSnooze").addEventListener("click", () => {
        state2.bannerSnoozedAtCount = Number(state2.meta.dirtyCount) || 0;
        if (state2.autoBackupNeedsPerm) {
          state2.permBannerSnoozed = true;
          state2.autoBackupBannerRequested = false;
        }
        document.getElementById("twVaultBackupBanner").classList.add("hidden");
      });
      const mgrModal = document.getElementById("twVaultManagerModal");
      if (mgrModal) {
        mgrModal.querySelectorAll("[data-vault-tab]").forEach((btn) => {
          btn.addEventListener("click", () => {
            setActiveManagerTab(btn.getAttribute("data-vault-tab") || "backup");
          });
        });
      }
      document.getElementById("twVaultMgrClose").addEventListener("click", closeManagerModal);
      const mgrOverlay = document.getElementById("twVaultManagerModal");
      if (mgrOverlay) {
        mgrOverlay.addEventListener("click", (e) => {
          if (e.target === mgrOverlay) closeManagerModal();
        });
      }
      document.addEventListener("keydown", (e) => {
        if (e.key !== "Escape") return;
        const recModal = document.getElementById("twVaultRecoveryModal");
        if (recModal && !recModal.classList.contains("hidden")) return;
        closeManagerModal();
      });
      document.getElementById("twVaultBtnLockNow").addEventListener("click", () => {
        stopIdleCountdownTimer();
        pendingExportEncConfirm = false;
        resetPwdVisibility(document.getElementById("twVaultManagerModal"));
        document.getElementById("twVaultManagerModal").classList.add("hidden");
        hooks2.lock("已手動立即上鎖");
      });
      document.getElementById("twVaultBtnOpenDockBackup")?.addEventListener("click", () => {
        closeManagerModal();
        if (hasDockSettingsModal()) {
          globalThis.TWStock.Dock.openSettingsModal("backup");
        }
      });
      document.getElementById("twVaultBtnExportEnc").addEventListener("click", () => {
        pendingExportEncConfirm = true;
        document.getElementById("twVaultExportEncConfirmBar")?.classList.remove("hidden");
      });
      document.getElementById("twVaultBtnCancelExportEnc")?.addEventListener("click", () => {
        pendingExportEncConfirm = false;
        document.getElementById("twVaultExportEncConfirmBar")?.classList.add("hidden");
      });
      document.getElementById("twVaultBtnConfirmExportEnc")?.addEventListener("click", async () => {
        if (!pendingExportEncConfirm) return;
        pendingExportEncConfirm = false;
        document.getElementById("twVaultExportEncConfirmBar")?.classList.add("hidden");
        await hooks2.flush({ skipAutoBackup: true });
        const env = await encryptPayload(state2.vaultKey, { v: 1, store: buildBackupStore(state2.memStore) }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
        triggerBlobDownload(`twstock_backup_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.vault.enc`, JSON.stringify(env, null, 2));
        markBackupCompleted(state2, hooks2, ".vault.enc 加密備份");
        setFeedbackMsg("twVaultIntegrityMsg", "已匯出加密金庫備份檔（.vault.enc），請妥善離線保存。", "success");
      });
      document.getElementById("twVaultBtnIntegrityCheck")?.addEventListener("click", async () => {
        setFeedbackMsg("twVaultIntegrityMsg", "正在執行 AES-256-GCM 解密完整性測試...", "warn");
        const vaultApi = globalThis.TWStockVault;
        const res = vaultApi && typeof vaultApi.verifyIntegrity === "function" ? await vaultApi.verifyIntegrity() : { ok: false, message: "完整性測試模組尚未載入" };
        setFeedbackMsg("twVaultIntegrityMsg", res.message, res.ok ? "success" : "error");
      });
      document.getElementById("twVaultFormVerifyRecovery")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) return;
        const inp = document.getElementById("twVaultRecVerifyInput");
        const key = inp ? inp.value : "";
        setFeedbackMsg("twVaultRecVerifyMsg", "驗證中...", "warn");
        const vaultApi = globalThis.TWStockVault;
        const res = vaultApi && typeof vaultApi.verifyRecoveryKey === "function" ? await vaultApi.verifyRecoveryKey(key) : { ok: false, message: "救援金鑰驗證功能尚未載入" };
        setFeedbackMsg("twVaultRecVerifyMsg", res.message, res.ok ? "success" : "error");
        if (res.ok && inp) inp.value = "";
      });
      document.getElementById("twVaultBtnBindAutoBackup").addEventListener("click", async () => {
        setFeedbackMsg("twVaultAutoBackupMsg", "", "success");
        try {
          const fname = await bindAutoBackupFile(state2, hooks2);
          setFeedbackMsg("twVaultAutoBackupMsg", `已綁定並完成首次自動同步：${fname}`, "success");
        } catch (err) {
          if (err && err.name === "AbortError") return;
          setFeedbackMsg("twVaultAutoBackupMsg", err && err.message || "未綁定自動同步備份檔", "error");
        }
      });
      document.getElementById("twVaultBtnReauthAutoBackup").addEventListener("click", async () => {
        const res = await reauthAutoBackupPermission(state2, hooks2);
        if (res && res.ok) {
          setFeedbackMsg("twVaultAutoBackupMsg", res.message, "success");
          return;
        }
        if (res && res.missingHandle) {
          setFeedbackMsg("twVaultAutoBackupMsg", `${res.message}，請點擊「更換同步檔案」重新綁定。`, "warn");
          return;
        }
        setFeedbackMsg("twVaultAutoBackupMsg", res && res.message || "重新授權失敗", "error");
      });
      document.getElementById("twVaultBtnSyncAutoBackupNow").addEventListener("click", async () => {
        setFeedbackMsg("twVaultAutoBackupMsg", "正在同步寫入...", "warn");
        await hooks2.flush();
        refreshManagerStatusUi();
        refreshBackupBanner();
        if (state2.autoBackupNeedsPerm) {
          setFeedbackMsg(
            "twVaultAutoBackupMsg",
            state2.autoBackupLastErr || "等待重新授權寫入自動同步檔，請點擊「重新授權並立即同步」",
            "warn"
          );
        } else {
          setFeedbackMsg(
            "twVaultAutoBackupMsg",
            `已完成自動同步（${(/* @__PURE__ */ new Date()).toLocaleTimeString("zh-TW")}）`,
            "success"
          );
        }
      });
      document.getElementById("twVaultBtnUnbindAutoBackup").addEventListener("click", async () => {
        patchMeta(state2, {
          autoBackupEnabled: false,
          autoBackupFileName: ""
        });
        state2.autoBackupHandle = null;
        state2.autoBackupNeedsPerm = false;
        state2.autoBackupBannerRequested = false;
        state2.permBannerSnoozed = false;
        state2.autoBackupLastErr = "";
        await clearAutoBackupHandleInIdb(state2.nsId);
        if (hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
        if (hooks2.emitMetaChange) hooks2.emitMetaChange();
        refreshManagerStatusUi();
        refreshBackupBanner();
        setFeedbackMsg("twVaultAutoBackupMsg", "已停用自動同步備份", "warn");
      });
      document.getElementById("twVaultRemindDisabled")?.addEventListener("change", () => {
        const ackChk = document.getElementById("twVaultRemindDisableAck");
        if (ackChk) ackChk.checked = false;
        syncVaultRemindControls();
        setFeedbackMsg("twVaultBackupPrefsMsg", "", "success");
      });
      document.getElementById("twVaultRemindDisableAck")?.addEventListener("change", () => {
        syncVaultRemindControls();
      });
      document.getElementById("twVaultBtnSaveBackupPrefs").addEventListener("click", () => {
        const disChk = document.getElementById("twVaultRemindDisabled");
        const ackChk = document.getElementById("twVaultRemindDisableAck");
        const remindDisabled = Boolean(disChk && disChk.checked);
        const ackDisableWarn = Boolean(ackChk && ackChk.checked);
        if (remindDisabled && !ackDisableWarn) {
          setFeedbackMsg("twVaultBackupPrefsMsg", "請先閱讀並勾選同意資料遺失風險警告後再套用", "warn");
          return;
        }
        const remDaysEl = document.getElementById("twVaultRemindDays");
        const remChangesEl = document.getElementById("twVaultRemindChanges");
        const rawDays = remDaysEl ? parseInt(remDaysEl.value, 10) : NaN;
        const rawChanges = remChangesEl ? parseInt(remChangesEl.value, 10) : NaN;
        const remindDays = remindDisabled ? void 0 : Number.isFinite(rawDays) && rawDays >= 1 ? rawDays : Number(state2.meta.remindDays) || DEFAULT_REMIND_DAYS;
        const remindChanges = remindDisabled ? void 0 : Number.isFinite(rawChanges) && rawChanges >= 1 ? rawChanges : Number(state2.meta.remindChanges) || DEFAULT_REMIND_CHANGES;
        try {
          const payload = { remindDays, remindChanges, remindDisabled, ackDisableWarn };
          const saved = hooks2 && typeof hooks2.saveBackupPrefs === "function" ? hooks2.saveBackupPrefs(payload) : (() => {
            patchMeta(state2, {
              remindDays: remindDays ?? (Number(state2.meta.remindDays) || DEFAULT_REMIND_DAYS),
              remindChanges: remindChanges ?? (Number(state2.meta.remindChanges) || DEFAULT_REMIND_CHANGES),
              remindDisabled
            });
            if (hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
            if (hooks2.emitMetaChange) hooks2.emitMetaChange();
            refreshManagerStatusUi();
            refreshBackupBanner();
            return { remindDisabled };
          })();
          if (saved && saved.remindDisabled) {
            setFeedbackMsg("twVaultBackupPrefsMsg", "已停用逾期未備份提醒（仍保留自動同步權限失效提示）", "warn");
          } else {
            setFeedbackMsg("twVaultBackupPrefsMsg", "已更新備份提醒規則", "success");
          }
        } catch (err) {
          setFeedbackMsg("twVaultBackupPrefsMsg", err && err.message || "儲存失敗", "error");
        }
      });
      document.getElementById("twVaultFormRegenRecovery").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) return;
        const pwdInp = document.getElementById("twVaultRecRegenPwd");
        const msgEl = document.getElementById("twVaultRecRegenMsg");
        const pwd = pwdInp.value;
        msgEl.className = "vault-subtext text-rose-400";
        if (!pwd) {
          msgEl.textContent = "請輸入目前主密碼";
          return;
        }
        try {
          const testBytes = await deriveRawKeyBytes(pwd, b64ToBytes(state2.currentSaltB64), state2.currentIter);
          const testKey = await importAesKeyNonExtractable(testBytes);
          const verifyEnv = await encryptPayload(state2.vaultKey, { v: 1, store: state2.memStore }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
          try {
            await decryptEnvelopeWithKey(testKey, verifyEnv);
          } catch (_) {
            testBytes.fill(0);
            msgEl.textContent = "目前主密碼驗證失敗";
            return;
          }
          const recKey = generateRecoveryKey();
          state2.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(testBytes, recKey);
          testBytes.fill(0);
          await hooks2.flush();
          pwdInp.value = "";
          resetPwdVisibility(document.getElementById("twVaultFormRegenRecovery"));
          msgEl.className = "vault-subtext text-emerald-400";
          msgEl.textContent = `已換發新救援金鑰（末 4 碼：••••${state2.currentRecoveryWrap.hint}）`;
          refreshManagerStatusUi();
          openRecoveryModal(recKey, "已成功換發新的緊急救援金鑰（舊金鑰已失效），請保存並下載下方救援包");
        } catch (err) {
          msgEl.textContent = `換發失敗：${err.message}`;
        }
      });
      document.getElementById("twVaultBtnSaveIdle").addEventListener("click", () => {
        if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) return;
        const minutes = Math.max(1, parseInt(document.getElementById("twVaultIdleSelect").value, 10) || DEFAULT_IDLE_MINUTES);
        patchMeta(state2, { idleMinutes: minutes });
        if (hooks2.broadcastMetaSync) hooks2.broadcastMetaSync();
        hooks2.resetIdleTimer();
        refreshManagerStatusUi();
        if (hooks2.emitMetaChange) hooks2.emitMetaChange();
        setFeedbackMsg("twVaultIdlePrefMsg", `已套用：所有頁面無操作滿 ${minutes} 分鐘後自動上鎖`, "success");
      });
      document.getElementById("twVaultFormChangePwd").addEventListener("submit", async (e) => {
        e.preventDefault();
        if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive()) return;
        const msgEl = document.getElementById("twVaultChgPwdMsg");
        const oldPwd = document.getElementById("twVaultOldPwd").value;
        const new1 = document.getElementById("twVaultNewPwd1").value;
        const new2 = document.getElementById("twVaultNewPwd2").value;
        msgEl.className = "vault-subtext text-rose-400";
        if (!oldPwd) {
          msgEl.textContent = "請輸入目前主密碼";
          return;
        }
        if (!new1 || new1.length < 8) {
          msgEl.textContent = "新主密碼至少需 8 碼";
          return;
        }
        if (new1 !== new2) {
          msgEl.textContent = "兩次新主密碼不一致";
          return;
        }
        try {
          const testBytes = await deriveRawKeyBytes(oldPwd, b64ToBytes(state2.currentSaltB64), state2.currentIter);
          const testKey = await importAesKeyNonExtractable(testBytes);
          testBytes.fill(0);
          const verifyEnv = await encryptPayload(state2.vaultKey, { v: 1, store: state2.memStore }, state2.currentSaltB64, state2.currentIter, state2.currentRecoveryWrap);
          try {
            await decryptEnvelopeWithKey(testKey, verifyEnv);
          } catch (_) {
            msgEl.textContent = "目前主密碼驗證失敗";
            return;
          }
          const nextSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
          const nextSaltB64 = bytesToB64(nextSalt);
          const nextRaw = await deriveRawKeyBytes(new1, nextSalt, KDF_ITERATIONS);
          const nextKey = await importAesKeyNonExtractable(nextRaw);
          const recKey = generateRecoveryKey();
          state2.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(nextRaw, recKey);
          state2.vaultKey = nextKey;
          state2.currentSaltB64 = nextSaltB64;
          state2.currentIter = KDF_ITERATIONS;
          await hooks2.flush();
          await writeSessionWrap(state2, nextRaw, state2.currentSaltB64, state2.currentIter);
          nextRaw.fill(0);
          if (hooks2.broadcastUnlock) hooks2.broadcastUnlock();
          document.getElementById("twVaultOldPwd").value = "";
          document.getElementById("twVaultNewPwd1").value = "";
          document.getElementById("twVaultNewPwd2").value = "";
          resetPwdVisibility(document.getElementById("twVaultFormChangePwd"));
          msgEl.className = "vault-subtext text-emerald-400";
          msgEl.textContent = "已成功更換主密碼並同步換發新救援金鑰";
          refreshManagerStatusUi();
          openRecoveryModal(recKey, "主密碼變更成功！系統已同步為新密碼換發「最新緊急救援金鑰」，請取代舊救援包保存");
        } catch (err) {
          msgEl.textContent = `變更失敗：${err.message}`;
        }
      });
    }
    function ensureVaultUiMounted() {
      if (state2.uiMounted || typeof document === "undefined" || !document.body) return;
      state2.uiMounted = true;
      const wrap = document.createElement("div");
      wrap.id = "twVaultUiRoot";
      wrap.innerHTML = `
      <!-- 首次使用安全原理與備份提醒（未建立金庫且未確認過時顯示一次） -->
      <div id="twVaultOnboardingOverlay" class="vault-onboarding-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="twVaultOnboardingTitle">
        <div class="vault-onboarding-dialog">
          <div class="vault-onboarding-header">
            <div class="vault-onboarding-badge">首次使用說明</div>
            <h2 id="twVaultOnboardingTitle" class="vault-onboarding-title">台股帳務與 AI 看盤・開始前 3 個重點</h2>
            <p class="vault-onboarding-sub">閱讀並確認後，此提示在本瀏覽器不會再次出現。</p>
          </div>
          <div class="vault-onboarding-body">
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">1</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">本工具原理（純本機、零上傳、加密金庫）</h3>
                <p class="vault-onboarding-item-text">純靜態本機運作、無任何自有後端伺服器、資料絕不上傳；帳務、筆記與 API Key 全程透過瀏覽器 WebCrypto（<code class="vault-onboarding-code">PBKDF2-SHA256</code> 60 萬次迭代 + <code class="vault-onboarding-code">AES-256-GCM</code>）加密保存。</p>
              </div>
            </div>
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">2</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">建立主密碼與備份還原檔（<code class="vault-onboarding-code">.vault.enc</code>）</h3>
                <p class="vault-onboarding-item-text">首次使用需建立至少 8 碼主密碼並妥善保存「緊急救援金鑰（<code class="vault-onboarding-code">TWST-...</code>）」；<strong>強烈建議於建立後在「金庫管理」啟用「自動同步備份」</strong>（Chrome / Edge / Brave 綁定本機 <code class="vault-onboarding-code">.vault.enc</code> 後異動自動加密寫入，<strong>就不會再反覆跳出備份提醒</strong>；Firefox / Safari 則改採一鍵下載 <code class="vault-onboarding-code">.vault.enc</code> 或 JSON 備份）。</p>
              </div>
            </div>
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">3</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">程式碼開源供檢視審查與授權內容</h3>
                <p class="vault-onboarding-item-text">本專案採 <strong>Apache License 2.0</strong> 開源授權，純靜態原始碼透明開放供檢視與安全審查；僅供個人帳務紀錄與研究參考，不構成投資建議，交易風險自負。</p>
              </div>
            </div>
          </div>
          <div class="vault-onboarding-footer">
            <p class="vault-onboarding-consent">點擊下方確認按鈕，即表示您已閱讀並同意本工具之使用方式、免責聲明與 Apache License 2.0 授權條款</p>
            <button id="twVaultBtnConfirmOnboarding" type="button" class="vault-onboarding-confirm">✅ 我已了解並同意，進入操作頁面</button>
          </div>
        </div>
      </div>

      <!-- 啟動／上鎖加密金庫閘門（未解鎖前遮蔽畫面） -->
      <div id="twVaultGateOverlay" class="hidden fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/95 backdrop-blur-md text-slate-100 text-sm">
        <div class="vault-gate-dialog rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 shrink-0 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-400 text-lg">🛡️</div>
              <div class="min-w-0">
                <h2 id="twVaultGateTitle" class="text-lg font-bold text-slate-100 leading-snug">本機資安加密金庫</h2>
                <p id="twVaultGateSub" class="vault-subtext text-slate-400 mt-0.5">AES-256-GCM ＋ PBKDF2-SHA256（60 萬次迭代）端對端加密保護</p>
              </div>
            </div>
            <button id="twVaultBtnDismissGate" type="button" class="hidden shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 font-medium whitespace-nowrap transition">✕ 稍後再說</button>
          </div>

          <form id="twVaultGateForm" class="p-5 space-y-4">
            <div class="vault-note rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-emerald-200">
              🔒 <span class="font-semibold">零上傳加密保證：</span>本系統無任何後端伺服器，絕不會上傳您的任何帳務、筆記或金鑰；全部資料僅限您自己使用，並於本機以 AES-256-GCM 加密保存。
            </div>
            <div id="twVaultGateNotice" class="hidden vault-note rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200"></div>
            <div id="twVaultGateError" class="hidden vault-note rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-rose-200"></div>

            <div id="twVaultPwdInputs" class="space-y-3.5">
              <div id="twVaultRecoveryInputWrap" class="hidden">
                <label class="block text-amber-300 font-semibold mb-1.5">🆘 緊急救援金鑰（Emergency Recovery Key）</label>
                <input id="twVaultRecoveryInput" type="text" autocomplete="off" placeholder="TWST-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-amber-500/50 text-amber-200 font-mono text-xs uppercase focus:outline-none focus:border-amber-400" />
                <p class="vault-subtext text-slate-400 mt-1.5">驗證救援金鑰後可無損保留全部加密帳務與筆記，並重設下方新主密碼。</p>
              </div>
              <div>
                <label id="twVaultPwdLabel" class="block text-slate-200 font-medium mb-1.5">主密碼（Master Password）</label>
                ${renderPwdFieldHtml(
        '<input id="twVaultPwdInput" type="password" autocomplete="new-password" placeholder="請輸入至少 8 碼主密碼..." class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500" />',
        "twVaultPwdInput"
      )}
                <p id="twVaultPwdRuleHint" class="vault-subtext text-slate-400 mt-1.5">${PWD_RULE_UNLOCK_TEXT}</p>
                <p id="twVaultPwdStrength" class="hidden vault-subtext mt-1"></p>
              </div>
              <div id="twVaultPwdConfirmWrap" class="hidden">
                <label class="block text-slate-200 font-medium mb-1.5">再次確認主密碼</label>
                ${renderPwdFieldHtml(
        '<input id="twVaultPwdConfirm" type="password" autocomplete="new-password" placeholder="請再次輸入相同主密碼..." class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500" />',
        "twVaultPwdConfirm"
      )}
              </div>
              <div id="twVaultCreateWarnBox" class="hidden vault-note rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 text-sky-200">
                💡 <span class="font-semibold">防忘記保護：</span>本金庫採 AES-256-GCM 零後門加密。建立成功後將立即產生一組「緊急救援金鑰（TWST-...）」，請務必複製或下載保管於密碼管理器中。
              </div>
              <label id="twVaultLegacyWrap" class="hidden flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 cursor-pointer">
                <input id="twVaultChkImportLegacy" type="checkbox" class="mt-1 rounded text-emerald-500" />
                <span class="vault-note text-emerald-200">偵測到瀏覽器中存有舊版明文帳務／金鑰紀錄，建立金庫時自動加密匯入並徹底抹除所有明文資料。</span>
              </label>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <label class="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer transition">
                  📂 掛載 .vault.enc 檔
                  <input id="twVaultGateFileInput" type="file" accept=".enc,.json" class="hidden" />
                </label>
                <button id="twVaultBtnSwitchRecovery" type="button" class="hidden px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs text-amber-300 transition">🆘 用救援金鑰重設密碼</button>
                <button id="twVaultBtnSwitchCreate" type="button" class="hidden px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-rose-300 transition">忘記密碼 / 重建空白金庫</button>
              </div>
              <button id="twVaultBtnSubmit" type="submit" class="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold shadow-sm transition">
                🔓 解鎖進入
              </button>
            </div>
          </form>
        </div>
      </div>

      <!-- 首次建庫／換發密碼之緊急救援金鑰視窗 -->
      <div id="twVaultRecoveryModal" class="hidden fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs text-slate-100 text-sm">
        <div class="vault-modal-dialog rounded-2xl bg-[#0f172a] border border-amber-500/60 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center gap-3">
            <div class="w-9 h-9 shrink-0 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 text-lg">🆘</div>
            <div class="min-w-0">
              <h3 class="text-lg font-bold text-amber-300 leading-snug">緊急救援金鑰（務必立即保存）</h3>
              <p id="twVaultRecoveryBannerMsg" class="vault-subtext text-slate-300 mt-0.5">若未來忘記主密碼，此金鑰是唯一能無損救回金庫資料的憑證</p>
            </div>
          </div>
          <div class="p-5 space-y-4">
            <div class="rounded-xl border border-amber-500/40 bg-slate-950 p-3.5 space-y-2.5">
              <div class="vault-subtext text-slate-400">您的專屬於本金庫之 32 碼救援金鑰（僅此刻顯示一次，關閉後請從系統管理中查看末 4 碼）：</div>
              <div id="twVaultRecoveryKeyDisplay" class="font-mono text-base font-bold text-amber-300 tracking-wider break-all select-all p-3 rounded-lg bg-slate-900 border border-slate-800 text-center">--</div>
            </div>
            <div class="vault-note rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-slate-300 space-y-1">
              <div>• 建議存入 1Password／Bitwarden／iCloud 鑰匙圈，或點下方下載 <span class="font-mono text-amber-300">.txt</span> 並收妥至異地資料夾／隨身碟。</div>
              <div>• 請勿將此金鑰或 <span class="font-mono">.txt</span> 放入公開 GitHub 儲存庫。</div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <button id="twVaultBtnCopyRecovery" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-semibold transition">📋 複製金鑰</button>
                <button id="twVaultBtnDownloadRecoveryTxt" type="button" class="px-3.5 py-2 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/50 text-amber-300 font-semibold transition">⬇ 下載救援包 (.txt)</button>
              </div>
              <button id="twVaultBtnCloseRecoveryModal" type="button" class="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition">✅ 我已妥善保存，進入系統</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 儲存降級提醒橫幅（無痕／嚴格限制下無法寫入 IndexedDB 與 localStorage） -->
      <div id="twVaultStorageBanner" class="hidden storage-degraded-banner" role="alert">
        <div class="flex items-start justify-between gap-2.5">
          <div>
            <div class="font-bold text-amber-300">⚠ 目前處於純記憶體降級模式</div>
            <p class="mt-1">瀏覽器封鎖了 IndexedDB 與 localStorage（常見於無痕視窗或嚴格隱私設定）。關閉頁面後資料將會清空，請在離開前手動下載 <span class="font-mono">.vault.enc</span> 備份檔。</p>
          </div>
          <button id="twVaultBtnCloseStorageBanner" type="button" class="px-2 py-1 rounded bg-slate-800 text-slate-300 text-xs">✕</button>
        </div>
      </div>

      <!-- 逾期未備份／需重新授權自動備份之非阻斷右下提示列 -->
      <div id="twVaultBackupBanner" class="vault-backup-banner hidden fixed bottom-4 right-4 z-[95] w-full rounded-2xl bg-[#0f172a] border border-amber-500/60 shadow-2xl p-4 text-slate-100 text-sm space-y-3">
        <div class="flex items-start justify-between gap-2.5">
          <div>
            <div id="twVaultBackupBannerTitle" class="font-bold text-amber-300 text-base">⚠ 提醒：距上次匯出備份已累積較多異動</div>
            <p id="twVaultBackupBannerDesc" class="vault-note text-slate-300 mt-1">--</p>
          </div>
          <button id="twVaultBtnBannerSnooze" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs whitespace-nowrap">稍後提醒</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="twVaultBtnBannerReauth" type="button" class="hidden px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition">📂 一鍵重新授權自動同步</button>
          <button id="twVaultBtnBannerEnc" type="button" class="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition">⬇ 下載 .vault.enc</button>
          <button id="twVaultBtnBannerJson" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium transition">⬇ 匯出 JSON 備份</button>
        </div>
      </div>

      <!-- 資安金庫管理彈窗（精簡三分頁） -->
      <div id="twVaultManagerModal" class="hidden fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs text-slate-100 text-sm">
        <div class="vault-modal-dialog rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-lg font-bold leading-snug">🛡️ 資安金庫管理</h3>
              <p id="twVaultMgrMeta" class="vault-subtext text-slate-400 mt-0.5">--</p>
            </div>
            <button id="twVaultMgrClose" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm">✕</button>
          </div>
          <div class="p-5 space-y-4">
            <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button id="twVaultBtnLockNow" type="button" class="px-3.5 py-2.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white font-semibold transition">🔒 立即上鎖金庫</button>
              <button id="twVaultBtnExportEnc" type="button" class="px-3.5 py-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-300 font-semibold transition">⬇ 匯出加密金庫 (.vault.enc)</button>
            </div>
            <div id="twVaultExportEncConfirmBar" class="hidden rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
              <div class="vault-subtext text-amber-200">確認匯出 <span class="font-mono">.vault.enc</span>？此檔需搭配主密碼或救援金鑰解鎖，切勿上傳至公開儲存庫。</div>
              <div class="flex items-center gap-2">
                <button id="twVaultBtnCancelExportEnc" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200">取消</button>
                <button id="twVaultBtnConfirmExportEnc" type="button" class="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-semibold">確認匯出</button>
              </div>
            </div>

            <div class="vault-mgr-tabs" role="tablist">
              <button type="button" data-vault-tab="backup" class="vault-mgr-tab is-active">狀態與備份</button>
              <button type="button" data-vault-tab="security" class="vault-mgr-tab">密碼與救援</button>
              <button type="button" data-vault-tab="prefs" class="vault-mgr-tab">安全偏好</button>
            </div>

            <!-- 分頁 1：狀態與備份 / 金庫狀態 -->
            <div data-vault-panel="backup" class="space-y-3.5">
              <div id="twVaultDockBackupHint" class="hidden flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5">
                <span class="vault-subtext text-sky-200">加密備份與自動同步已整合至「設定 → 備份 / 匯出」。</span>
                <button id="twVaultBtnOpenDockBackup" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-semibold whitespace-nowrap transition">前往備份 / 匯出</button>
              </div>
              <div id="twVaultMgrSeedWarn" class="hidden vault-note rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200"></div>
              <div id="twVaultMgrStatusBox"></div>

              <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5">
                <span id="twVaultIntegrityMsg" class="vault-subtext text-slate-400">可定期執行本機密文解密完整性自檢（不修改任何資料）。</span>
                <button id="twVaultBtnIntegrityCheck" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-sky-300 font-semibold whitespace-nowrap">🧪 執行解密完整性測試</button>
              </div>

              <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">🔄 自動同步備份</div>
                  <span id="twVaultAutoBackupBadge" class="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400">未綁定</span>
                </div>
                <div id="twVaultAutoBackupStatus" class="vault-note text-slate-400">--</div>
                <div class="flex flex-wrap items-center gap-2 pt-0.5">
                  <button id="twVaultBtnReauthAutoBackup" type="button" class="hidden px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition">📂 重新授權並立即同步</button>
                  <button id="twVaultBtnSyncAutoBackupNow" type="button" class="hidden px-3.5 py-2 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-300 font-semibold transition">🔄 立即同步</button>
                  <button id="twVaultBtnBindAutoBackup" type="button" class="px-3.5 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-semibold transition">📂 綁定自動同步檔 (.vault.enc)</button>
                  <button id="twVaultBtnUnbindAutoBackup" type="button" class="hidden px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition">停用同步</button>
                </div>
                <div id="twVaultAutoBackupMsg" class="vault-subtext text-emerald-400"></div>
              </div>

              <details class="vault-details">
                <summary>⚙️ 備份提醒條件與納入範圍</summary>
                <div class="space-y-3">
                  <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label class="block vault-subtext text-slate-400 mb-1">未備份提醒天數</label>
                      <select id="twVaultRemindDays" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                        <option value="3">每 3 天</option>
                        <option value="7">每 7 天（建議）</option>
                        <option value="14">每 14 天</option>
                        <option value="30">每 30 天</option>
                      </select>
                    </div>
                    <div>
                      <label class="block vault-subtext text-slate-400 mb-1">累計異動達幾筆提醒</label>
                      <select id="twVaultRemindChanges" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                        <option value="3">滿 3 次異動</option>
                        <option value="5">滿 5 次異動（建議）</option>
                        <option value="10">滿 10 次異動</option>
                        <option value="20">滿 20 次異動</option>
                      </select>
                    </div>
                  </div>
                  <label class="flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                    <input id="twVaultRemindDisabled" type="checkbox" />
                    <span>不提醒（停用逾期未備份提醒）</span>
                  </label>
                  <div id="twVaultRemindWarnBox" class="hidden vault-remind-warn-box">
                    <div class="vault-remind-warn-title">⚠ 風險警告：停用逾期未備份提醒</div>
                    <p class="vault-remind-warn-text">本工具為純本機加密架構，無任何雲端備份伺服器。停用後，若清除瀏覽器快取、重灌系統或更換裝置，尚未匯出之帳務、研究筆記與 API 金鑰將<strong>永久遺失且無法復原</strong>（若已綁定自動同步但瀏覽器權限失效，仍會保留重新授權提示）。</p>
                    <label class="vault-remind-warn-ack">
                      <input id="twVaultRemindDisableAck" type="checkbox" />
                      <span>我已了解資料遺失風險並自負責任，同意停用備份提醒</span>
                    </label>
                  </div>
                  <div class="flex items-center justify-between gap-2">
                    <span id="twVaultBackupPrefsMsg" class="vault-subtext text-emerald-400"></span>
                    <button id="twVaultBtnSaveBackupPrefs" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-medium">套用規則</button>
                  </div>
                  <div class="vault-note text-slate-400 pt-2 border-t border-slate-800">
                    <div><span class="text-emerald-400 font-semibold">納入：</span>帳務明細、筆記、AI 報告、自選與設定。</div>
                    <div><span class="text-amber-300 font-semibold">排除：</span>行情快取與掃描暫存。</div>
                  </div>
                </div>
              </details>
            </div>

            <!-- 分頁 2：密碼與救援 -->
            <div data-vault-panel="security" class="hidden space-y-3.5">
              <form id="twVaultFormChangePwd" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="font-semibold text-slate-200">🔑 變更主密碼</div>
                <div class="vault-subtext rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">⚠ 本系統為純本機零後端架構，主密碼遺失時<strong>無法由系統代為重設</strong>，請務必保存緊急救援金鑰。</div>
                <p class="vault-subtext text-slate-400">密碼規則：至少 8 個字元（區分大小寫），無強制大小寫、數字或特殊符號要求，支援空白與符號，建議混用英數符號。</p>
                ${renderPwdFieldHtml(
        '<input id="twVaultOldPwd" type="password" placeholder="目前主密碼" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
        "twVaultOldPwd"
      )}
                <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  ${renderPwdFieldHtml(
        '<input id="twVaultNewPwd1" type="password" placeholder="新主密碼（至少 8 碼）" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
        "twVaultNewPwd1"
      )}
                  ${renderPwdFieldHtml(
        '<input id="twVaultNewPwd2" type="password" placeholder="確認新主密碼" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
        "twVaultNewPwd2"
      )}
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span id="twVaultChgPwdMsg" class="vault-subtext text-slate-400"></span>
                  <button type="submit" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold">更新主密碼</button>
                </div>
              </form>

              <form id="twVaultFormRegenRecovery" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">🆘 緊急救援金鑰</div>
                  <span id="twVaultRecoveryStatusText" class="vault-subtext text-amber-300">--</span>
                </div>
                <div class="flex items-center gap-2">
                  ${renderPwdFieldHtml(
        '<input id="twVaultRecRegenPwd" type="password" placeholder="輸入目前主密碼驗證..." class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
        "twVaultRecRegenPwd",
        "flex-1"
      )}
                  <button type="submit" class="shrink-0 px-3.5 py-2 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-300 font-semibold whitespace-nowrap">換發並下載</button>
                </div>
                <div id="twVaultRecRegenMsg" class="vault-subtext"></div>
              </form>

              <form id="twVaultFormVerifyRecovery" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5">
                <div class="font-semibold text-slate-200">🔍 驗證現有救援金鑰（不變更密碼）</div>
                <div class="flex items-center gap-2">
                  <input id="twVaultRecVerifyInput" type="text" autocomplete="off" placeholder="貼上 TWST-XXXX-... 驗證是否有效" class="flex-1 rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 font-mono text-xs uppercase focus:outline-none focus:border-sky-500" />
                  <button type="submit" class="shrink-0 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-semibold whitespace-nowrap">驗證金鑰</button>
                </div>
                <div id="twVaultRecVerifyMsg" class="vault-subtext"></div>
              </form>
            </div>

            <!-- 分頁 3：安全偏好 -->
            <div data-vault-panel="prefs" class="hidden space-y-3.5">
              <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="font-semibold text-slate-200">⏱ 閒置自動上鎖</div>
                <div class="flex items-center gap-2">
                  <select id="twVaultIdleSelect" class="flex-1 rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                    <option value="5">5 分鐘無操作自動上鎖</option>
                    <option value="15">15 分鐘無操作自動上鎖（建議）</option>
                    <option value="30">30 分鐘無操作自動上鎖</option>
                    <option value="60">60 分鐘無操作自動上鎖</option>
                  </select>
                  <button id="twVaultBtnSaveIdle" type="button" class="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-medium">套用</button>
                </div>
                <p class="vault-subtext text-slate-400">僅於所有已開啟頁面皆無操作滿設定時間後自動上鎖；滑鼠移動、滾輪看盤、點擊與鍵盤輸入皆會自動重設計時。</p>
                <div id="twVaultIdlePrefMsg" class="vault-subtext text-emerald-400"></div>
              </div>

              <div class="vault-note rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-emerald-200">
                🔒 純本機零上傳：所有資料僅加密保存於本機瀏覽器與個人備份檔。
              </div>

              <div class="vault-note rounded-xl border border-slate-800 bg-slate-900/40 p-3.5 text-slate-300 space-y-1">
                <div>1. 主密碼與 <span class="font-mono">TWST-...</span> 救援金鑰請存入密碼管理器。</div>
                <div>2. Chrome / Edge / Brave 可綁定異地 <span class="font-mono">.vault.enc</span> 自動同步。</div>
                <div>3. 大筆異動後建議另存 JSON 或 Excel 備份。</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
      document.body.appendChild(wrap);
      bindVaultUiEvents();
    }
    return {
      ensureVaultUiMounted,
      setGateError,
      openRecoveryModal,
      refreshBackupBanner,
      showOnboardingOverlay,
      showStorageDegradedBanner,
      renderUnlockGate,
      refreshManagerStatusUi,
      openManagerModal,
      closeManagerModal
    };
  }

  // src/vault/index.js
  var state = {
    nsId: null,
    vaultKey: null,
    sessKey: null,
    sessKeyB64: "",
    sessionWrap: null,
    sessionSecretsWrap: null,
    memEnvelope: null,
    storageBackend: "idb",
    currentSaltB64: "",
    currentIter: KDF_ITERATIONS,
    currentRecoveryWrap: null,
    activeModalRecoveryKey: "",
    memStore: {},
    memSessionSecrets: {},
    unlocked: false,
    booted: false,
    bootOpts: { hasLocalSeed: false, allowDismiss: false },
    meta: {
      mode: "local",
      idleMinutes: DEFAULT_IDLE_MINUTES,
      lastBackupAt: "",
      dirtyCount: 0,
      remindDays: DEFAULT_REMIND_DAYS,
      remindChanges: DEFAULT_REMIND_CHANGES,
      remindDisabled: false,
      autoBackupEnabled: false,
      autoBackupFileName: "",
      guideRead: false,
      guideReadAt: "",
      lastActivityAt: 0
    },
    autoBackupHandle: null,
    autoBackupNeedsPerm: false,
    autoBackupBannerRequested: false,
    permBannerSnoozed: false,
    autoBackupLastErr: "",
    bannerSnoozedAtCount: -1,
    persistQueue: Promise.resolve(),
    persistTimer: null,
    pendingNeedsAutoBackup: false,
    pendingAutoBackupNotify: false,
    idleTimer: null,
    lastActivityAt: 0,
    lastLocalActivityStamp: 0,
    lastBroadcastActivityStamp: 0,
    activityBound: false,
    storageListenerBound: false,
    ipcBound: false,
    linkedWindows: /* @__PURE__ */ new Set(),
    seenBroadcastIds: /* @__PURE__ */ new Set(),
    seenUnlockSyncIds: /* @__PURE__ */ new Set(),
    seenActivityPingIds: /* @__PURE__ */ new Set(),
    seenMetaSyncIds: /* @__PURE__ */ new Set(),
    broadcastChannel: null,
    uiMounted: false,
    bootPromise: null,
    onboardingPromise: null,
    resolveGateFn: null,
    gateState: {
      mode: "create",
      pendingEnv: null,
      pendingHandle: null
    },
    callbacks: { onLock: [], onUnlock: [], onMetaChange: [] }
  };
  var hooks = {
    flush: (opts) => flush(opts),
    lock: (reason, opts) => lock(reason, opts),
    broadcastUnlock: (opts) => broadcastUnlock(state, opts),
    broadcastMetaSync: (opts) => broadcastMetaSync(state, opts),
    handleRemoteUnlock: (payload) => handleRemoteUnlock(payload),
    handleRemoteActivity: (payload) => handleRemoteActivity(payload),
    handleRemoteMetaSync: (payload) => handleRemoteMetaSync(payload),
    resetIdleTimer: () => resetIdleTimer(),
    refreshBackupBanner: () => ui.refreshBackupBanner(),
    refreshManagerStatusUi: () => ui.refreshManagerStatusUi(),
    saveBackupPrefs: (prefs) => saveBackupPrefs(prefs),
    onStorageDegraded: () => ui.showStorageDegradedBanner(),
    emitUnlock: () => {
      for (const cb of state.callbacks.onUnlock) {
        try {
          cb();
        } catch (_) {
        }
      }
    },
    emitMetaChange: () => {
      for (const cb of state.callbacks.onMetaChange) {
        try {
          cb({ ...state.meta });
        } catch (_) {
        }
      }
    },
    resolveGate: (ok) => {
      if (state.resolveGateFn) {
        const fn = state.resolveGateFn;
        state.resolveGateFn = null;
        fn(ok);
      }
    }
  };
  var ui = createVaultUi(state, hooks);
  function getDemoRuntime() {
    const d = globalThis.TWStockDemo;
    return d && typeof d.isActive === "function" && d.isActive() ? d : null;
  }
  function activateDemoVault(demo) {
    if (!state.unlocked || state.storageBackend !== "demo-memory") {
      state.nsId = "demo";
      state.storageBackend = "demo-memory";
      state.unlocked = true;
      state.booted = true;
      state.memStore = demo.loadSessionStore();
      state.meta = {
        ...state.meta,
        mode: "demo",
        guideRead: true,
        guideReadAt: (/* @__PURE__ */ new Date()).toISOString(),
        remindDisabled: true,
        dirtyCount: 0,
        autoBackupEnabled: false,
        autoBackupFileName: ""
      };
    }
    return true;
  }
  function schedulePersist(needsAutoBackup = true, notifyOnNoPerm = true) {
    if (!state.unlocked || !state.vaultKey) return;
    if (needsAutoBackup) state.pendingNeedsAutoBackup = true;
    if (needsAutoBackup && notifyOnNoPerm) state.pendingAutoBackupNotify = true;
    if (state.persistTimer) clearTimeout(state.persistTimer);
    state.persistTimer = setTimeout(() => {
      state.persistTimer = null;
      const doAuto = state.pendingNeedsAutoBackup;
      const doNotify = state.pendingAutoBackupNotify;
      state.pendingNeedsAutoBackup = false;
      state.pendingAutoBackupNotify = false;
      flush({ skipAutoBackup: !doAuto, quietAutoBackup: !doNotify });
    }, 60);
  }
  function syncMetaFromDiskQuick() {
    const disk = readMetaFromStorage(state.nsId);
    if (!disk) return null;
    state.meta = {
      ...disk,
      lastActivityAt: Math.max(
        0,
        Number(state.lastActivityAt) || 0,
        Number(state.meta && state.meta.lastActivityAt) || 0,
        Number(disk.lastActivityAt) || 0
      )
    };
    return disk;
  }
  function flush(opts = {}) {
    if (getDemoRuntime()) return Promise.resolve();
    if (!state.unlocked || !state.vaultKey) return Promise.resolve();
    const skipAutoBackup = Boolean(opts && opts.skipAutoBackup);
    const quietAutoBackup = Boolean(opts && opts.quietAutoBackup) && !state.pendingAutoBackupNotify;
    if (state.persistTimer) {
      clearTimeout(state.persistTimer);
      state.persistTimer = null;
    }
    const doAuto = !skipAutoBackup || state.pendingNeedsAutoBackup;
    state.pendingNeedsAutoBackup = false;
    state.pendingAutoBackupNotify = false;
    state.persistQueue = state.persistQueue.then(async () => {
      if (!state.unlocked || !state.vaultKey) return;
      syncMetaFromDiskQuick();
      const localEnv = await encryptPayload(
        state.vaultKey,
        { v: 1, store: state.memStore },
        state.currentSaltB64,
        state.currentIter,
        state.currentRecoveryWrap
      );
      await writeEnvelopeToDisk(state, localEnv, hooks);
      if (doAuto && state.meta.autoBackupEnabled) {
        const backupEnv = await encryptPayload(
          state.vaultKey,
          { v: 1, store: buildBackupStore(state.memStore) },
          state.currentSaltB64,
          state.currentIter,
          state.currentRecoveryWrap
        );
        await syncAutoBackupIfConfigured(state, hooks, backupEnv, { quiet: quietAutoBackup });
      }
    });
    return state.persistQueue;
  }
  function getEffectiveIdleMs() {
    return Math.max(6e4, (Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES) * 60 * 1e3);
  }
  function clampActivityTs(ts) {
    const n = Number(ts) || 0;
    if (n <= 0) return 0;
    const now = Date.now();
    return n > now + 5e3 ? now : n;
  }
  function getLatestKnownActivityTs() {
    const disk = readMetaFromStorage(state.nsId);
    if (disk) {
      if (disk.idleMinutes >= 1 && disk.idleMinutes !== state.meta.idleMinutes) {
        state.meta.idleMinutes = disk.idleMinutes;
      }
    }
    return clampActivityTs(
      Math.max(
        0,
        clampActivityTs(state.lastActivityAt),
        clampActivityTs(state.meta && state.meta.lastActivityAt),
        clampActivityTs(disk && disk.lastActivityAt)
      )
    );
  }
  function scheduleIdleCheck() {
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
    if (!state.unlocked) return;
    const now = Date.now();
    const idleMs = getEffectiveIdleMs();
    const latest = getLatestKnownActivityTs() || now;
    state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, latest);
    const remaining = latest + idleMs - now;
    if (remaining <= 1e3) {
      lock("閒置逾時自動上鎖");
      return;
    }
    state.idleTimer = setTimeout(() => {
      onIdleTimerFire();
    }, remaining);
  }
  function onIdleTimerFire() {
    state.idleTimer = null;
    if (!state.unlocked) return;
    const now = Date.now();
    const latest = getLatestKnownActivityTs();
    const idleMs = getEffectiveIdleMs();
    const remaining = latest + idleMs - now;
    if (remaining > 1e3) {
      state.lastActivityAt = latest;
      scheduleIdleCheck();
      return;
    }
    lock("閒置逾時自動上鎖");
  }
  function recordUserActivity(force = false) {
    if (!state.unlocked) return;
    const now = Date.now();
    if (!force && now - (state.lastLocalActivityStamp || 0) < 1e3) return;
    state.lastLocalActivityStamp = now;
    state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, now);
    state.meta.lastActivityAt = state.lastActivityAt;
    scheduleIdleCheck();
    if (force || now - (state.lastBroadcastActivityStamp || 0) >= 3e3) {
      state.lastBroadcastActivityStamp = now;
      if (state.nsId) {
        patchMeta(state, { lastActivityAt: state.lastActivityAt });
      }
      broadcastActivity(state, state.lastActivityAt);
    }
  }
  function resetIdleTimer() {
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
    if (!state.unlocked) return;
    recordUserActivity(true);
  }
  function handleRemoteActivity({ ts, idleMinutes, pingId, source }) {
    if (idleMinutes >= 1 && idleMinutes !== state.meta.idleMinutes) {
      state.meta.idleMinutes = idleMinutes;
    }
    const stamp = clampActivityTs(ts);
    if (stamp > clampActivityTs(state.lastActivityAt)) {
      state.lastActivityAt = stamp;
      state.meta.lastActivityAt = stamp;
    }
    if (state.unlocked) {
      scheduleIdleCheck();
    }
    if (stamp > 0) {
      broadcastActivity(state, stamp, { pingId, excludeSource: source });
    }
  }
  async function applySyncedMeta(incomingMeta = null) {
    const prevEnabled = Boolean(state.meta.autoBackupEnabled);
    const disk = readMetaFromStorage(state.nsId);
    if (incomingMeta && typeof incomingMeta === "object") {
      const base = disk || state.meta;
      state.meta = {
        ...base,
        ...incomingMeta,
        idleMinutes: Math.max(1, Number(incomingMeta.idleMinutes ?? base.idleMinutes) || DEFAULT_IDLE_MINUTES),
        dirtyCount: Math.max(0, Number(incomingMeta.dirtyCount ?? base.dirtyCount) || 0),
        remindDays: Math.max(1, Number(incomingMeta.remindDays ?? base.remindDays) || DEFAULT_REMIND_DAYS),
        remindChanges: Math.max(1, Number(incomingMeta.remindChanges ?? base.remindChanges) || DEFAULT_REMIND_CHANGES),
        remindDisabled: Boolean(incomingMeta.remindDisabled ?? base.remindDisabled),
        autoBackupEnabled: Boolean(incomingMeta.autoBackupEnabled),
        autoBackupFileName: String(incomingMeta.autoBackupFileName || ""),
        lastActivityAt: Math.max(
          0,
          Number(state.lastActivityAt) || 0,
          Number(base.lastActivityAt) || 0,
          Number(incomingMeta.lastActivityAt) || 0
        )
      };
    } else if (disk) {
      state.meta = {
        ...disk,
        lastActivityAt: Math.max(
          0,
          Number(state.lastActivityAt) || 0,
          Number(state.meta && state.meta.lastActivityAt) || 0,
          Number(disk.lastActivityAt) || 0
        )
      };
    }
    state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, Number(state.meta.lastActivityAt) || 0);
    if (state.meta.autoBackupEnabled) {
      if (!prevEnabled || !state.autoBackupHandle) {
        state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
      }
      await probeAutoBackupPermissionQuietly(state);
    } else {
      state.autoBackupHandle = null;
      state.autoBackupNeedsPerm = false;
      state.autoBackupBannerRequested = false;
      state.permBannerSnoozed = false;
      state.autoBackupLastErr = "";
    }
    if (state.unlocked) {
      scheduleIdleCheck();
      ui.refreshBackupBanner();
      ui.refreshManagerStatusUi();
    }
    hooks.emitMetaChange();
  }
  async function handleRemoteMetaSync({ meta, syncId, source }) {
    if (getDemoRuntime()) return;
    await ensureNamespace(state);
    await applySyncedMeta(meta);
    broadcastMetaSync(state, { syncId, excludeSource: source });
  }
  function bindStorageSyncListener() {
    if (getDemoRuntime()) return;
    if (state.storageListenerBound || typeof globalThis.addEventListener !== "function") return;
    state.storageListenerBound = true;
    globalThis.addEventListener("storage", (ev) => {
      try {
        if (!state.nsId || !ev || ev.key !== lsKeyMeta(state.nsId)) return;
        applySyncedMeta(null);
      } catch (_) {
      }
    });
  }
  function bindActivityListeners() {
    bindStorageSyncListener();
    if (state.activityBound || typeof document === "undefined") return;
    state.activityBound = true;
    ["pointerdown", "pointermove", "keydown", "wheel", "scroll", "input", "change", "touchstart"].forEach((ev) => {
      document.addEventListener(
        ev,
        () => {
          if (state.unlocked) recordUserActivity(false);
        },
        { passive: true, capture: true }
      );
    });
    document.addEventListener("visibilitychange", () => {
      if (!state.unlocked || document.visibilityState !== "visible") return;
      const latest = getLatestKnownActivityTs();
      const idleMs = getEffectiveIdleMs();
      if (latest > 0 && latest + idleMs <= Date.now()) {
        lock("閒置逾時自動上鎖");
      } else {
        recordUserActivity(true);
      }
    });
  }
  async function handleRemoteUnlock({ wrap, secretsWrap, syncId, source }) {
    if (getDemoRuntime()) return false;
    await ensureNamespace(state);
    loadMeta(state);
    if (state.unlocked && state.sessKeyB64 && wrap && wrap.sk === state.sessKeyB64) {
      broadcastUnlock(state, { syncId, excludeSource: source });
      return true;
    }
    const envObj = await readLocalEnvelope(state);
    if (!envObj) return false;
    const ok = await applySessionWrap(state, envObj, wrap, secretsWrap, source);
    if (!ok) return false;
    state.booted = true;
    const gateEl = typeof document !== "undefined" && document.getElementById("twVaultGateOverlay");
    if (gateEl) gateEl.classList.add("hidden");
    if (state.meta.autoBackupEnabled) {
      state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
      await probeAutoBackupPermissionQuietly(state);
    }
    resetIdleTimer();
    ui.refreshBackupBanner();
    hooks.emitUnlock();
    hooks.resolveGate(true);
    broadcastUnlock(state, { syncId, excludeSource: source });
    return true;
  }
  async function lock(reason = "已手動上鎖", opts = {}) {
    if (getDemoRuntime()) {
      return;
    }
    const activeKey = state.unlocked && state.vaultKey ? state.vaultKey : null;
    const snapshotStore = activeKey ? { ...state.memStore } : null;
    const snapshotSalt = state.currentSaltB64;
    const snapshotIter = state.currentIter;
    const snapshotRecovery = state.currentRecoveryWrap;
    if (state.persistTimer) {
      clearTimeout(state.persistTimer);
      state.persistTimer = null;
    }
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
    state.unlocked = false;
    state.vaultKey = null;
    state.sessKey = null;
    state.sessKeyB64 = "";
    state.sessionWrap = null;
    state.sessionSecretsWrap = null;
    state.currentRecoveryWrap = null;
    state.activeModalRecoveryKey = "";
    state.memStore = {};
    state.memSessionSecrets = {};
    const recMod = typeof document !== "undefined" && document.getElementById("twVaultRecoveryModal");
    if (recMod) recMod.classList.add("hidden");
    const bkpBan = typeof document !== "undefined" && document.getElementById("twVaultBackupBanner");
    if (bkpBan) bkpBan.classList.add("hidden");
    clearSessionStorage(state.nsId);
    broadcastLock(state, reason, {
      broadcastId: opts && opts.broadcastId,
      excludeSource: opts && opts.excludeSource
    });
    for (const cb of state.callbacks.onLock) {
      try {
        cb(reason);
      } catch (_) {
      }
    }
    if (activeKey && snapshotStore) {
      state.persistQueue = state.persistQueue.then(async () => {
        const env = await encryptPayload(
          activeKey,
          { v: 1, store: snapshotStore },
          snapshotSalt,
          snapshotIter,
          snapshotRecovery
        );
        await writeEnvelopeToDisk(state, env, hooks);
        if (state.meta.autoBackupEnabled) {
          const bkpEnv = await encryptPayload(
            activeKey,
            { v: 1, store: buildBackupStore(snapshotStore) },
            snapshotSalt,
            snapshotIter,
            snapshotRecovery
          );
          await syncAutoBackupIfConfigured(state, hooks, bkpEnv, { quiet: true });
        }
      });
      try {
        await state.persistQueue;
      } catch (_) {
      }
    }
    if (!opts || !opts.skipGate) {
      await ui.renderUnlockGate(reason);
    }
  }
  function guideReadSessionKey() {
    return `tw_stock_guide_read_sess_${state.nsId || "default"}`;
  }
  function isGuideRead() {
    if (getDemoRuntime()) return true;
    if (state.meta && state.meta.guideRead) return true;
    try {
      return globalThis.sessionStorage.getItem(guideReadSessionKey()) === "1";
    } catch (_) {
      return false;
    }
  }
  async function markGuideRead() {
    await ensureNamespace(state);
    patchMeta(state, {
      guideRead: true,
      guideReadAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    try {
      globalThis.sessionStorage.setItem(guideReadSessionKey(), "1");
    } catch (_) {
    }
    return true;
  }
  async function hasExistingVault() {
    if (getDemoRuntime()) return true;
    await ensureNamespace(state);
    const env = await readLocalEnvelope(state);
    return Boolean(env);
  }
  async function prepare() {
    const demo = getDemoRuntime();
    if (demo) {
      activateDemoVault(demo);
      return {
        nsId: "demo",
        hasVault: true,
        guideRead: true,
        unlocked: true,
        isDemo: true,
        storageBackend: "demo-memory",
        capabilities: detectBrowserCapabilities()
      };
    }
    await ensureNamespace(state);
    loadMeta(state);
    bindActivityListeners();
    installSessionIpcListener(state, hooks);
    const env = await readLocalEnvelope(state);
    return {
      nsId: state.nsId,
      hasVault: Boolean(env),
      guideRead: isGuideRead(),
      unlocked: state.unlocked,
      storageBackend: state.storageBackend,
      capabilities: detectBrowserCapabilities()
    };
  }
  async function tryAutoUnlock() {
    const demo = getDemoRuntime();
    if (demo) {
      activateDemoVault(demo);
      return true;
    }
    if (state.unlocked) return true;
    await ensureNamespace(state);
    loadMeta(state);
    bindActivityListeners();
    installSessionIpcListener(state, hooks);
    if (state.meta.autoBackupEnabled) {
      state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
      await probeAutoBackupPermissionQuietly(state);
    }
    const envToTry = await readLocalEnvelope(state);
    if (envToTry && await tryResumeFromSession(state, envToTry)) {
      state.booted = true;
      resetIdleTimer();
      ui.refreshBackupBanner();
      hooks.emitUnlock();
      return true;
    }
    return false;
  }
  async function ensureOnboardingAcknowledged(opts = {}) {
    if (getDemoRuntime()) return false;
    await ensureNamespace(state);
    loadMeta(state);
    const hasVault = Object.prototype.hasOwnProperty.call(opts, "hasVault") ? Boolean(opts.hasVault) : Boolean(await readLocalEnvelope(state));
    if (hasVault || isGuideRead()) return false;
    if (typeof document === "undefined" || !document.body) return false;
    if (state.onboardingPromise) return state.onboardingPromise;
    const confirmLabel = typeof opts.confirmLabel === "string" && opts.confirmLabel.trim() ? opts.confirmLabel.trim() : "✅ 我已了解並同意，前往建立主密碼";
    state.onboardingPromise = (async () => {
      try {
        const confirmed = await ui.showOnboardingOverlay({ confirmLabel });
        if (confirmed) {
          await markGuideRead();
        }
        return Boolean(confirmed);
      } finally {
        state.onboardingPromise = null;
      }
    })();
    return state.onboardingPromise;
  }
  async function openUnlockGate(noticeText = "", opts = {}) {
    const demo = getDemoRuntime();
    if (demo) {
      activateDemoVault(demo);
      return true;
    }
    await ensureNamespace(state);
    loadMeta(state);
    bindActivityListeners();
    installSessionIpcListener(state, hooks);
    state.bootOpts = { ...state.bootOpts, allowDismiss: Boolean(opts && opts.allowDismiss) };
    const localEnv = await readLocalEnvelope(state);
    if (!localEnv) {
      await ensureOnboardingAcknowledged({
        hasVault: false,
        confirmLabel: "✅ 我已了解並同意，前往建立主密碼"
      });
    }
    await ui.renderUnlockGate(noticeText);
    return new Promise((resolve) => {
      state.resolveGateFn = (ok) => {
        state.booted = true;
        state.bootPromise = null;
        resolve(ok);
      };
    });
  }
  async function boot(opts = {}) {
    const demo = getDemoRuntime();
    if (demo) {
      activateDemoVault(demo);
      return true;
    }
    state.bootOpts = { ...state.bootOpts, ...opts, allowDismiss: Boolean(opts && opts.allowDismiss) };
    if (state.unlocked) return true;
    if (state.bootPromise) return state.bootPromise;
    state.bootPromise = (async () => {
      await ensureNamespace(state);
      loadMeta(state);
      bindActivityListeners();
      installSessionIpcListener(state, hooks);
      if (state.meta.autoBackupEnabled) {
        state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
      }
      const envToTry = await readLocalEnvelope(state);
      if (envToTry && await tryResumeFromSession(state, envToTry)) {
        state.booted = true;
        if (state.meta.autoBackupEnabled) {
          await probeAutoBackupPermissionQuietly(state);
        }
        resetIdleTimer();
        ui.refreshBackupBanner();
        state.bootPromise = null;
        return true;
      }
      if (!envToTry) {
        await ensureOnboardingAcknowledged({
          hasVault: false,
          confirmLabel: "✅ 我已了解並同意，前往建立主密碼"
        });
      }
      await ui.renderUnlockGate();
      return new Promise((resolve) => {
        state.resolveGateFn = (ok) => {
          state.booted = true;
          state.bootPromise = null;
          resolve(ok);
        };
      });
    })();
    return state.bootPromise;
  }
  function getItem(key) {
    if (!state.unlocked) return null;
    return Object.prototype.hasOwnProperty.call(state.memStore, key) ? state.memStore[key] : null;
  }
  function setItem(key, val, opts = {}) {
    if (!state.unlocked) return;
    const nextStr = String(val);
    if (state.memStore[key] === nextStr) return;
    const demo = getDemoRuntime();
    if (demo) {
      state.memStore[key] = nextStr;
      demo.saveSessionStore(state.memStore);
      return;
    }
    const hadPrev = Object.prototype.hasOwnProperty.call(state.memStore, key);
    state.memStore[key] = nextStr;
    const isNonBackup = NON_BACKUP_KEYS.has(key);
    const isSilent = SILENT_CHANGE_KEYS.has(key) || Boolean(opts && opts.silent);
    if (!isSilent && (hadPrev || key !== "tw_stock_portfolio_v1")) {
      patchMeta(state, (cur) => ({
        dirtyCount: (Number(cur.dirtyCount) || 0) + 1
      }));
      if (!isBannerSnoozed(state)) state.permBannerSnoozed = false;
      hooks.broadcastMetaSync();
      ui.refreshBackupBanner();
      hooks.emitMetaChange();
    }
    schedulePersist(!isNonBackup, !isSilent);
  }
  function removeItem(key) {
    if (!state.unlocked) return;
    if (Object.prototype.hasOwnProperty.call(state.memStore, key)) {
      const demo = getDemoRuntime();
      if (demo) {
        delete state.memStore[key];
        demo.saveSessionStore(state.memStore);
        return;
      }
      delete state.memStore[key];
      const isNonBackup = NON_BACKUP_KEYS.has(key);
      const isSilent = SILENT_CHANGE_KEYS.has(key);
      if (!isSilent) {
        patchMeta(state, (cur) => ({
          dirtyCount: (Number(cur.dirtyCount) || 0) + 1
        }));
        if (!isBannerSnoozed(state)) state.permBannerSnoozed = false;
        hooks.broadcastMetaSync();
        ui.refreshBackupBanner();
        hooks.emitMetaChange();
      }
      schedulePersist(!isNonBackup, !isSilent);
    }
  }
  function getSessionSecret(key) {
    if (!state.unlocked) return null;
    return Object.prototype.hasOwnProperty.call(state.memSessionSecrets, key) ? state.memSessionSecrets[key] : null;
  }
  function setSessionSecret(key, val) {
    if (!state.unlocked) return;
    state.memSessionSecrets[key] = val;
    persistSessionSecrets(state);
  }
  function removeSessionSecret(key) {
    if (!state.unlocked) return;
    delete state.memSessionSecrets[key];
    persistSessionSecrets(state);
  }
  function clearSessionSecrets() {
    state.memSessionSecrets = {};
    try {
      if (state.nsId) globalThis.sessionStorage.removeItem(ssKeySecrets(state.nsId));
    } catch (_) {
    }
  }
  async function verifyIntegrity() {
    const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
    if (!state.unlocked || !state.vaultKey) {
      return { ok: false, checkedAt, backend: state.storageBackend, keyCount: 0, message: "金庫尚未解鎖，無法執行完整性測試" };
    }
    try {
      await flush({ skipAutoBackup: true });
      const env = await readLocalEnvelope(state);
      if (!env) {
        return { ok: false, checkedAt, backend: state.storageBackend, keyCount: 0, message: "找不到本機加密金庫密文檔案" };
      }
      const decrypted = await decryptEnvelopeWithKey(state.vaultKey, env);
      const keyCount = decrypted && decrypted.store && typeof decrypted.store === "object" ? Object.keys(decrypted.store).length : 0;
      return {
        ok: true,
        checkedAt,
        backend: state.storageBackend,
        keyCount,
        message: `GCM 完整性驗證通過（儲存層：${state.storageBackend}，共 ${keyCount} 個加密項目，${new Date(checkedAt).toLocaleTimeString("zh-TW")}）`
      };
    } catch (err) {
      return {
        ok: false,
        checkedAt,
        backend: state.storageBackend,
        keyCount: 0,
        message: `解密完整性驗證失敗：${err && err.message ? err.message : "未知錯誤"}`
      };
    }
  }
  async function verifyRecoveryKey(inputKey) {
    if (!state.unlocked) {
      return { ok: false, message: "請先解鎖金庫再驗證救援金鑰" };
    }
    if (!state.currentRecoveryWrap) {
      return { ok: false, message: "目前金庫尚未設定緊急救援金鑰，請先於下方「換發並下載」" };
    }
    const normalized = String(inputKey || "").trim();
    if (!normalized) {
      return { ok: false, message: "請輸入緊急救援金鑰（TWST-...）" };
    }
    let rawBytes = null;
    try {
      rawBytes = await unwrapVaultRawKeyWithRecovery(state.currentRecoveryWrap, normalized);
      const recVaultKey = await importAesKeyNonExtractable(rawBytes);
      const env = await readLocalEnvelope(state);
      if (env) {
        await decryptEnvelopeWithKey(recVaultKey, env);
      }
      return { ok: true, message: "驗證成功！此救援金鑰可正確解密目前金庫（未變更密碼或任何資料）" };
    } catch (_) {
      return { ok: false, message: "救援金鑰驗證失敗，請確認字元是否輸入正確（區分破折號與字元）" };
    } finally {
      if (rawBytes && typeof rawBytes.fill === "function") rawBytes.fill(0);
    }
  }
  async function completeLogout(redirectHref = "") {
    const demo = getDemoRuntime();
    if (demo) {
      demo.resetDemoData({ reload: !redirectHref });
      if (redirectHref && globalThis.location) {
        globalThis.location.href = redirectHref;
      }
      return;
    }
    try {
      const keys = [];
      for (let i = 0; i < globalThis.sessionStorage.length; i++) {
        const k = globalThis.sessionStorage.key(i);
        if (k && (k.startsWith("tw_stock_") || k.startsWith("twstock_") || k.startsWith("TWSTOCK_"))) {
          keys.push(k);
        }
      }
      for (const k of keys) {
        try {
          globalThis.sessionStorage.removeItem(k);
        } catch (_) {
        }
      }
    } catch (_) {
    }
    state.autoBackupHandle = null;
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    await lock("已完整登出並清除工作階段暫存", { skipGate: Boolean(redirectHref) });
    if (redirectHref && globalThis.location) {
      globalThis.location.href = redirectHref;
    }
  }
  async function hardResetAll() {
    const demo = getDemoRuntime();
    if (demo) {
      state.memStore = demo.resetDemoData({ reload: false });
      state.unlocked = true;
      state.booted = true;
      hooks.emitUnlock();
      return;
    }
    if (state.persistTimer) {
      clearTimeout(state.persistTimer);
      state.persistTimer = null;
    }
    if (state.idleTimer) {
      clearTimeout(state.idleTimer);
      state.idleTimer = null;
    }
    const nsId = state.nsId;
    state.unlocked = false;
    state.vaultKey = null;
    state.sessKey = null;
    state.sessKeyB64 = "";
    state.sessionWrap = null;
    state.sessionSecretsWrap = null;
    state.currentRecoveryWrap = null;
    state.activeModalRecoveryKey = "";
    state.memStore = {};
    state.memSessionSecrets = {};
    state.memEnvelope = null;
    state.autoBackupHandle = null;
    state.autoBackupNeedsPerm = false;
    state.meta = {
      mode: "local",
      idleMinutes: DEFAULT_IDLE_MINUTES,
      lastBackupAt: "",
      dirtyCount: 0,
      remindDays: DEFAULT_REMIND_DAYS,
      remindChanges: DEFAULT_REMIND_CHANGES,
      remindDisabled: false,
      autoBackupEnabled: false,
      autoBackupFileName: "",
      guideRead: false,
      guideReadAt: "",
      lastActivityAt: 0
    };
    await clearAllBrowserDataForReset(nsId);
    clearSessionStorage(nsId);
    broadcastLock(state, "已完整重置本機系統");
    for (const cb of state.callbacks.onLock) {
      try {
        cb("已完整重置本機系統");
      } catch (_) {
      }
    }
  }
  async function exportEncryptedBackup() {
    if (getDemoRuntime()) {
      throw new Error("線上示範模式不提供 .vault.enc 加密備份；下載離線正式版即可使用完整 WebCrypto 加密備份");
    }
    if (!state.unlocked || !state.vaultKey) {
      throw new Error("請先解鎖金庫");
    }
    await flush({ skipAutoBackup: true });
    const env = await encryptPayload(
      state.vaultKey,
      { v: 1, store: buildBackupStore(state.memStore) },
      state.currentSaltB64,
      state.currentIter,
      state.currentRecoveryWrap
    );
    const filename = `twstock_backup_${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10)}.vault.enc`;
    triggerBlobDownload(filename, JSON.stringify(env, null, 2));
    markBackupCompleted(state, hooks, ".vault.enc 加密備份");
    return { ok: true, filename };
  }
  function reauthAutoBackup() {
    if (getDemoRuntime()) {
      return Promise.resolve({
        ok: false,
        missingHandle: true,
        message: "線上示範模式不支援自動同步備份"
      });
    }
    return reauthAutoBackupPermission(state, hooks);
  }
  async function syncAutoBackupNow() {
    if (getDemoRuntime()) {
      return {
        ok: false,
        autoBackupNeedsPerm: false,
        message: "線上示範模式不支援自動同步備份"
      };
    }
    await flush();
    const autoBackupNeedsPerm = Boolean(state.autoBackupNeedsPerm);
    return {
      ok: !autoBackupNeedsPerm,
      autoBackupNeedsPerm,
      message: autoBackupNeedsPerm ? state.autoBackupLastErr || "等待重新授權寫入自動同步檔" : `已完成自動同步（${(/* @__PURE__ */ new Date()).toLocaleTimeString("zh-TW")}）`
    };
  }
  async function unbindAutoBackup() {
    if (getDemoRuntime()) return { ok: false, message: "線上示範模式不支援此操作" };
    patchMeta(state, {
      autoBackupEnabled: false,
      autoBackupFileName: ""
    });
    state.autoBackupHandle = null;
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    state.autoBackupLastErr = "";
    await clearAutoBackupHandleInIdb(state.nsId);
    if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
    if (hooks.emitMetaChange) hooks.emitMetaChange();
    ui.refreshManagerStatusUi();
    ui.refreshBackupBanner();
    return { ok: true };
  }
  function saveBackupPrefs({ remindDays, remindChanges, remindDisabled, ackDisableWarn } = {}) {
    if (getDemoRuntime()) {
      return { remindDays: DEFAULT_REMIND_DAYS, remindChanges: DEFAULT_REMIND_CHANGES, remindDisabled: true };
    }
    const hasDisabledArg = remindDisabled !== void 0;
    const nextDisabled = hasDisabledArg ? Boolean(remindDisabled) : Boolean(state.meta.remindDisabled);
    if (hasDisabledArg && nextDisabled && ackDisableWarn !== true) {
      throw new Error("停用備份提醒前，須先閱讀並勾選同意資料遺失風險警告");
    }
    const nextDays = remindDays !== void 0 ? Math.max(1, parseInt(remindDays, 10) || DEFAULT_REMIND_DAYS) : Math.max(1, Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS);
    const nextChanges = remindChanges !== void 0 ? Math.max(1, parseInt(remindChanges, 10) || DEFAULT_REMIND_CHANGES) : Math.max(1, Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES);
    patchMeta(state, {
      remindDays: nextDays,
      remindChanges: nextChanges,
      remindDisabled: nextDisabled
    });
    if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
    if (hooks.emitMetaChange) hooks.emitMetaChange();
    ui.refreshManagerStatusUi();
    ui.refreshBackupBanner();
    return { remindDays: nextDays, remindChanges: nextChanges, remindDisabled: nextDisabled };
  }
  function getStoreSnapshot() {
    if (!state.unlocked) return {};
    return { ...state.memStore };
  }
  function onLock(fn) {
    if (typeof fn === "function") state.callbacks.onLock.push(fn);
  }
  function onUnlock(fn) {
    if (typeof fn === "function") state.callbacks.onUnlock.push(fn);
  }
  function onMetaChange(fn) {
    if (typeof fn === "function") state.callbacks.onMetaChange.push(fn);
  }
  function registerKeyPolicy(key, { nonBackup = false, silent = false } = {}) {
    const k = String(key || "").trim();
    if (!k) return;
    if (nonBackup) NON_BACKUP_KEYS.add(k);
    if (silent) SILENT_CHANGE_KEYS.add(k);
  }
  var TWStockVault = {
    boot,
    prepare,
    hasExistingVault,
    isGuideRead,
    markGuideRead,
    ensureOnboardingAcknowledged,
    tryAutoUnlock,
    openUnlockGate,
    flush,
    lock,
    completeLogout,
    hardResetAll,
    verifyIntegrity,
    verifyRecoveryKey,
    registerKeyPolicy,
    getStoreSnapshot,
    openManagerModal: () => ui.openManagerModal(),
    closeManagerModal: () => ui.closeManagerModal(),
    markBackupCompleted: (reasonLabel = "") => markBackupCompleted(state, hooks, reasonLabel),
    exportEncryptedBackup,
    bindAutoBackupFile: (injectedHandle = null) => bindAutoBackupFile(state, hooks, injectedHandle),
    reauthAutoBackup,
    syncAutoBackupNow,
    unbindAutoBackup,
    saveBackupPrefs,
    getBackupStatus: () => ({
      lastBackupAt: state.meta.lastBackupAt,
      dirtyCount: getDemoRuntime() ? 0 : Number(state.meta.dirtyCount) || 0,
      remindDays: Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS,
      remindChanges: Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES,
      remindDisabled: getDemoRuntime() ? true : Boolean(state.meta.remindDisabled),
      autoBackupEnabled: getDemoRuntime() ? false : Boolean(state.meta.autoBackupEnabled),
      autoBackupFileName: state.meta.autoBackupFileName || "",
      autoBackupNeedsPerm: getDemoRuntime() ? false : Boolean(state.autoBackupNeedsPerm),
      autoBackupLastErr: state.autoBackupLastErr || "",
      hasFileApi: typeof globalThis.showSaveFilePicker === "function",
      overdue: getDemoRuntime() ? false : isBackupOverdue(state),
      hasRecoveryKey: Boolean(state.currentRecoveryWrap),
      isDemo: Boolean(getDemoRuntime())
    }),
    getNonBackupKeys: () => Array.from(NON_BACKUP_KEYS),
    openTrustedTab: (url) => {
      const safeUrl = String(url || "").trim();
      if (!safeUrl || /^(?:https?:|mailto:|javascript:|data:|vbscript:|\/\/)/i.test(safeUrl)) return null;
      if (typeof globalThis.open !== "function") return null;
      const child = globalThis.open(safeUrl, "_blank", "opener");
      if (child && child !== globalThis) {
        if (!state.trustedChildren) state.trustedChildren = /* @__PURE__ */ new Set();
        if (!state.linkedWindows) state.linkedWindows = /* @__PURE__ */ new Set();
        state.trustedChildren.add(child);
        state.linkedWindows.add(child);
      }
      return child;
    },
    getItem,
    setItem,
    removeItem,
    getSessionSecret,
    setSessionSecret,
    removeSessionSecret,
    clearSessionSecrets,
    isUnlocked: () => state.unlocked,
    isBooted: () => state.booted,
    getStatus: () => ({
      unlocked: state.unlocked,
      mode: getDemoRuntime() ? "demo" : "local",
      isDemo: Boolean(getDemoRuntime()),
      idleMinutes: state.meta.idleMinutes,
      nsId: state.nsId,
      storageBackend: state.storageBackend,
      guideRead: isGuideRead(),
      capabilities: detectBrowserCapabilities(),
      hasFileApi: typeof globalThis.showSaveFilePicker === "function"
    }),
    maskKey,
    onLock,
    onUnlock,
    onMetaChange,
    getIdleState: () => ({
      idleMinutes: Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES,
      lastActivityAt: Math.max(Number(state.lastActivityAt) || 0, Number(state.meta.lastActivityAt) || 0),
      unlocked: state.unlocked
    })
  };
  installGlobalErrorBanner();
  installSessionIpcListener(state, hooks);
  installTrustedLinkInterceptor(state);
  globalThis.TWStockVault = TWStockVault;
  globalThis.TWStock = globalThis.TWStock || {};
  globalThis.TWStock.Version = VERSION_INFO;
  globalThis.TWStock.Plugins = Plugins;
})();
