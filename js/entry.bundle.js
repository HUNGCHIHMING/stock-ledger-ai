/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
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

  // src/shared/runtime.js
  var globalErrorInstalled = false;
  var pendingErrorPayload = null;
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

  // src/entry/app.js
  installGlobalErrorBanner();
  var PRIMARY_CORE_CARDS = [
    {
      id: "core-portfolio",
      icon: "💼",
      title: "持股帳務總管",
      description: "管理台股交易明細、移動平均／FIFO 成本、XIRR 年化報酬、淨值曲線、股利與批次匯入匯出。",
      href: "stock.html",
      newTab: false,
      plugin: false
    },
    {
      id: "core-analysis",
      icon: "📈",
      title: "AI 看盤分析",
      description: "個股與大盤雙模式互動 K 線、技術指標診斷、免 Key 快速判讀與多供應商／網頁 AI 分析。",
      href: "analysis.html",
      newTab: false,
      plugin: false
    }
  ];
  var GUIDE_CARD = {
    id: "core-guide",
    icon: "📖",
    title: "新手操作指引",
    description: "圖示化分步驟上手教學、加密備份與更新收盤價指引，並集中列出版本、授權與公開資料來源。",
    href: "guide.html",
    newTab: false,
    plugin: false
  };
  var pageState = {
    hasVault: false,
    nsId: "",
    storageBackend: "idb"
  };
  function getVault() {
    return globalThis.TWStockVault || null;
  }
  function getPluginRegistry() {
    const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
    return reg && typeof reg.getRegistered === "function" ? reg : null;
  }
  function renderVersionLabels() {
    const verBadge = document.getElementById("entryVersionBadge");
    const buildBadge = document.getElementById("entryBuildDateBadge");
    const footerVer = document.getElementById("entryFooterVersion");
    const footerRepoLink = document.getElementById("entryFooterRepoLink");
    if (verBadge) verBadge.textContent = VERSION_INFO.version;
    if (buildBadge) buildBadge.textContent = `最後編譯 ${VERSION_INFO.buildDate}`;
    if (footerVer) {
      footerVer.textContent = `${VERSION_INFO.name} ${VERSION_INFO.version}（最後編譯：${VERSION_INFO.buildDate}）`;
    }
    if (footerRepoLink && VERSION_INFO.repoUrl) {
      footerRepoLink.setAttribute("href", VERSION_INFO.repoUrl);
      footerRepoLink.textContent = `GitHub（${VERSION_INFO.repoName}）`;
    }
  }
  function formatStorageLabel(backend) {
    if (backend === "memory") return "純記憶體降級模式";
    if (backend === "localStorage") return "localStorage 降級";
    return "IndexedDB 加密庫";
  }
  function renderVaultPanel() {
    const vault = getVault();
    const pill = document.getElementById("entryVaultPill");
    const panel = document.getElementById("entryVaultPanel");
    if (!panel) return;
    const unlocked = Boolean(vault && vault.isUnlocked());
    const st = vault && typeof vault.getStatus === "function" ? vault.getStatus() : {};
    const bkp = vault && typeof vault.getBackupStatus === "function" ? vault.getBackupStatus() : {};
    const isDemoMode = Boolean(st.isDemo || globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === "function" && globalThis.TWStockDemo.isActive());
    const nsId = st.nsId || pageState.nsId || "--";
    const backendLabel = formatStorageLabel(st.storageBackend || pageState.storageBackend);
    if (isDemoMode) {
      if (pill) {
        pill.className = "pill-badge pill-info";
        pill.textContent = "示範模式就緒";
      }
      panel.className = "entry-vault-panel is-unlocked";
      panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-4"><div style="flex: 1 1 320px;"><div class="font-bold text-sky-300" style="font-size: 16px;">✓ 線上互動示範模式已就緒・免設主密碼</div><p class="text-xs text-slate-300" style="margin: 6px 0 0; line-height: 1.6;">已載入 5 檔虛構台股投資組合、2 年離線 K 線、籌碼、財報與模擬 AI 報告。所有操作皆在瀏覽器分頁記憶體真算（重整保留、關閉即清），不會寫入您的本機硬碟。</p></div><div class="flex flex-wrap items-center gap-2"><button id="btnEntryDemoReset" type="button" class="entry-btn-secondary">↺ 重置示範資料</button><a href="${escapeHtml(VERSION_INFO.releasesUrl)}" target="_blank" rel="noopener noreferrer" class="entry-btn-primary">⬇ 下載離線正式版</a></div></div>`;
      const resetBtn = document.getElementById("btnEntryDemoReset");
      if (resetBtn) {
        resetBtn.addEventListener("click", () => {
          globalThis.TWStockDemo?.resetDemoData?.({ reload: true });
        });
      }
      return;
    }
    if (unlocked) {
      if (pill) {
        pill.className = "pill-badge pill-ok";
        pill.textContent = "🔓 金庫已解鎖";
      }
      panel.className = "entry-vault-panel is-unlocked";
      const lastBkpText = bkp.lastBackupAt ? new Date(bkp.lastBackupAt).toLocaleString("zh-TW") : "尚未匯出";
      const dirtyCount = Number(bkp.dirtyCount) || 0;
      const autoSyncText = bkp.autoBackupEnabled ? bkp.autoBackupNeedsPerm ? '<span class="text-amber-300">待重新授權</span>' : `<span class="text-emerald-300">已啟用（${escapeHtml(bkp.autoBackupFileName || ".vault.enc")}）</span>` : '<span class="text-slate-400">未綁定</span>';
      panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-4"><div style="flex: 1 1 320px;"><div class="font-bold text-emerald-300" style="font-size: 16px;">✓ 金庫已解鎖・跨分頁免重輸密碼就緒</div><p class="text-xs text-slate-300" style="margin: 6px 0 0; line-height: 1.6;">命名空間：<span class="font-mono text-sky-300">${escapeHtml(nsId)}</span> ｜ 儲存層：${escapeHtml(backendLabel)} ｜ 自動同步：${autoSyncText} ｜ 最近備份：${escapeHtml(lastBkpText)} ｜ 未備份異動：<span class="font-mono ${dirtyCount > 0 ? "text-amber-300" : "text-emerald-300"}">${dirtyCount}</span> 筆</p><p class="text-xs text-slate-400" style="margin: 4px 0 0;">Session wrap key 僅存於記憶體與單分頁 sessionStorage；從本頁開啟功能分頁免重輸密碼，點擊「立即上鎖」會同步鎖定關聯分頁。</p></div><div class="flex flex-wrap items-center gap-2"><button id="btnEntryVaultMgr" type="button" class="entry-btn-secondary">🛡️ 金庫與備份管理</button><button id="btnEntryLockVault" type="button" class="entry-btn-danger">🔒 立即上鎖</button></div></div>`;
      const mgrBtn = document.getElementById("btnEntryVaultMgr");
      if (mgrBtn) {
        mgrBtn.addEventListener("click", () => {
          if (vault) vault.openManagerModal();
        });
      }
      const lockBtn = document.getElementById("btnEntryLockVault");
      if (lockBtn) {
        lockBtn.addEventListener("click", async () => {
          if (vault) {
            await vault.lock("已手動立即上鎖", { skipGate: true });
            pageState.hasVault = await vault.hasExistingVault();
            renderVaultPanel();
          }
        });
      }
      return;
    }
    if (!pageState.hasVault) {
      if (pill) {
        pill.className = "pill-badge pill-info";
        pill.textContent = "✨ 尚未建立金庫";
      }
      panel.className = "entry-vault-panel is-fresh";
      panel.innerHTML = '<div class="flex flex-wrap items-center justify-between gap-4"><div style="flex: 1 1 320px;"><div class="font-bold text-sky-300" style="font-size: 16px;">尚未建立本機加密金庫</div><p class="text-xs text-slate-300" style="margin: 6px 0 0; line-height: 1.6;">設定一組主密碼即可建立零後門加密金庫（AES-256-GCM），並會產生專屬緊急救援金鑰以防遺忘密碼。</p></div><div class="flex flex-wrap items-center gap-2"><button id="btnEntryOpenVaultGate" type="button" class="entry-btn-primary">🛡️ 建立本機加密金庫</button></div></div>';
    } else {
      if (pill) {
        pill.className = "pill-badge pill-warn";
        pill.textContent = "🔒 金庫已上鎖";
      }
      panel.className = "entry-vault-panel is-locked";
      panel.innerHTML = `<div class="flex flex-wrap items-center justify-between gap-4"><div style="flex: 1 1 320px;"><div class="font-bold text-amber-300" style="font-size: 16px;">金庫已上鎖</div><p class="text-xs text-slate-300" style="margin: 6px 0 0; line-height: 1.6;">命名空間：<span class="font-mono text-sky-300">${escapeHtml(nsId)}</span> ｜ 請輸入主密碼解鎖，亦可從視窗掛載 <span class="font-mono">.vault.enc</span> 備份檔或使用緊急救援金鑰重設密碼。</p></div><div class="flex flex-wrap items-center gap-2"><button id="btnEntryOpenVaultGate" type="button" class="entry-btn-primary">🔓 輸入主密碼解鎖金庫</button></div></div>`;
    }
    const openBtn = document.getElementById("btnEntryOpenVaultGate");
    if (openBtn) {
      openBtn.addEventListener("click", async () => {
        if (!vault) return;
        await vault.openUnlockGate("", { allowDismiss: true });
        pageState.hasVault = await vault.hasExistingVault();
        renderVaultPanel();
      });
    }
  }
  function renderCards() {
    const grid = document.getElementById("entryCardsGrid");
    if (!grid) return;
    const reg = getPluginRegistry();
    const pluginCards = reg ? (reg.getRegistered("entryCards") || []).filter((c) => c && c.href) : [];
    const allCards = [
      ...PRIMARY_CORE_CARDS,
      ...pluginCards.map((c) => ({
        id: c.id,
        icon: c.icon || "🧩",
        badge: c.badge || "選用擴充",
        title: c.title || c.id,
        description: c.description || "已透過外掛介面動態掛載的選用功能模組。",
        href: c.href,
        newTab: false,
        plugin: true
      })),
      GUIDE_CARD
    ];
    grid.className = allCards.length >= 4 ? "entry-cards-grid cols-4" : "entry-cards-grid";
    grid.innerHTML = allCards.map((card) => {
      const safe = sanitizeSafeHref(card.href);
      if (!safe.href) return "";
      const cardClass = card.plugin ? "entry-card entry-card-plugin" : "entry-card";
      const targetAttr = safe.isExternal ? ' target="_blank" rel="noopener noreferrer"' : card.newTab ? ' target="_blank" rel="opener"' : ' rel="opener"';
      const pluginAttr = card.plugin ? ` data-entry-plugin-card="${escapeHtml(card.id)}"` : "";
      return `<a${pluginAttr} href="${escapeHtml(safe.href)}"${targetAttr} class="${cardClass}"><div class="entry-card-icon">${escapeHtml(card.icon)}</div><h3 class="entry-card-title">${escapeHtml(card.title)}</h3><p class="entry-card-desc">${escapeHtml(card.description)}</p></a>`;
    }).join("");
  }
  async function init() {
    renderVersionLabels();
    renderCards();
    const reg = getPluginRegistry();
    if (reg && typeof reg.onChange === "function") {
      reg.onChange(() => renderCards());
    }
    const vault = getVault();
    if (!vault) {
      renderVaultPanel();
      return;
    }
    const prep = await vault.prepare();
    pageState = {
      hasVault: Boolean(prep.hasVault),
      nsId: prep.nsId || "",
      storageBackend: prep.storageBackend || "idb"
    };
    let fromGuide = false;
    try {
      const params = new URLSearchParams(globalThis.location.search);
      fromGuide = params.get("from") === "guide";
    } catch (_) {
    }
    if (fromGuide && !prep.guideRead) {
      await vault.markGuideRead();
      prep.guideRead = true;
    }
    const autoUnlocked = await vault.tryAutoUnlock();
    vault.onUnlock(async () => {
      pageState.hasVault = true;
      renderVaultPanel();
    });
    vault.onLock(async () => {
      pageState.hasVault = await vault.hasExistingVault();
      renderVaultPanel();
    });
    if (typeof vault.onMetaChange === "function") {
      vault.onMetaChange(() => {
        renderVaultPanel();
      });
    }
    renderVaultPanel();
    if (!prep.hasVault && !prep.guideRead && !autoUnlocked) {
      await vault.ensureOnboardingAcknowledged({
        hasVault: false,
        confirmLabel: "✅ 我已了解並同意，進入操作頁面"
      });
      prep.guideRead = true;
    }
    if (fromGuide && !autoUnlocked) {
      vault.openUnlockGate("", { allowDismiss: true }).then(async () => {
        pageState.hasVault = await vault.hasExistingVault();
        renderVaultPanel();
      });
    }
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
