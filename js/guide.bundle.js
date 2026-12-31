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

  // src/guide/app.js
  installGlobalErrorBanner();
  var CORE_GUIDE_STEPS = [
    {
      id: "step-local-vault",
      badge: "步驟 1",
      icon: "shield",
      title: "認識本工具：沒有作者伺服器、帳務不傳給作者、加密金庫原理",
      description: "所有頁面、圖表套件與樣式皆離線內置，雙擊 index.html 即可在瀏覽器開啟，沒有作者伺服器；僅查詢股價、呼叫自備金鑰 AI 或唯讀檢查新版時，會直接連線至對應的公開服務。",
      bullets: [
        "敏感帳務、筆記與 API Key 全程透過瀏覽器內建 WebCrypto（PBKDF2-SHA256 60 萬次迭代 + AES-256-GCM）加密存放。",
        "嚴格禁止明文寫入 localStorage；跨分頁免重輸密碼僅在記憶體與單分頁 sessionStorage 間以一次性隨機 nonce 交握傳遞。",
        "同源腳本安全提醒：金庫解鎖期間，同源載入的 plugins/local.bundle.js 與 data.local.js 皆具同源執行權限，請勿放入來路不明的外掛或腳本。",
        "點擊任一頁面的「立即上鎖」會清除記憶體金鑰，並同步通知已開啟的關聯分頁一併鎖定。"
      ],
      plugin: false
    },
    {
      id: "step-password-backup",
      badge: "步驟 2",
      icon: "key",
      title: "建立主密碼與備份還原（.vault.enc 加密整包 vs. 明文匯出）",
      description: "首次使用請設定至少 8 碼的專屬主密碼；建立後請保存「緊急救援金鑰（TWST-...）」，並於底部 Dock「設定 → 備份 / 匯出」統一管理加密備份與明文匯出。",
      bullets: [
        "若未來忘記主密碼，可透過「緊急救援金鑰」無損保留所有帳務與筆記並重設主密碼。",
        "完整加密備份（.vault.enc）：使用 AES-256-GCM 加密，唯一包含 API 金鑰、全部帳務、研究筆記、自選清單與金庫設定；換電腦或重裝瀏覽器時直接以主密碼或救援金鑰解鎖還原。",
        "建議於 Chrome / Edge / Brave 綁定本機或雲端同步資料夾（NAS / 雲端硬碟）的 .vault.enc 啟用「自動同步備份」，資料異動即自動鏡像加密寫入；Firefox / Safari 不支援直接覆寫檔案，會改以「一鍵下載 .vault.enc」提供相同安全等級。",
        "安全手動更新：功能頁（stock.html / analysis.html）會唯讀檢查 GitHub Releases 公開版號（不自動覆寫本機檔案）。更新前請先下載 .vault.enc，再下載新版 ZIP，解壓後打開內層 stock-ledger-ai/ 全選裡面的檔案與子資料夾覆蓋原資料夾（避免多出一層 stock-ledger-ai/stock-ledger-ai/），以維持金庫路徑不變；若更換資料夾，直接匯入 .vault.enc 即可無損還原。",
        "明文跨平台匯出（不含 API 金鑰）：可隨時輸出 .json / .xlsx / .ods / 交易 CSV / 研究筆記 CSV / Markdown (.md)，詳細差異請見下方「.vault.enc 加密備份 vs. 明文跨平台匯出對照表」。"
      ],
      plugin: false
    },
    {
      id: "step-import-prices",
      badge: "步驟 3",
      icon: "upload",
      title: "新增／匯入持股、跨平台匯出與更新收盤價腳本",
      description: "可手動單筆登錄、透過多種試算表格式批次匯入，亦可一鍵匯出跨作業系統通用格式（Excel / ODS / CSV / JSON / Markdown）。",
      bullets: [
        "手動單筆新增：在持股帳務總管切換至「新增交易與每月繳款」分頁（快捷鍵 N），選擇「單筆新增」即可登錄買進、賣出、融資買賣、現金償還、融券賣買、配息與配股，自動試算手續費、證交稅（含債券 ETF 免稅延至 2036/12/31、主動式債券 ETF 2027/1/1 起免稅、槓反不適用）與淨現金流。",
        "批次試算表匯入：支援 Excel（.xlsx / .xls）、LibreOffice（.ods）、Apple Numbers（.numbers）、CSV、TSV 與 JSON（含本系統 twstock_full_v2 完整 JSON 備份）；讀取多工作表檔案時會自動偵測「交易明細」或「當沖紀錄」分頁。",
        "跨平台匯出與匯回：.xlsx 與 .ods 可選擇同步為每檔個股建立獨立交易分頁，並含「研究筆記」與「自選清單」工作表；交易 CSV 與研究筆記 CSV 皆自動附加 UTF-8 BOM（Mac Numbers / Windows Excel / Google Sheets 開啟中文不亂碼）；Markdown（.md）為純閱讀歸檔格式（唯讀），適合放進 Obsidian / Notion 查閱。",
        "「設定 → 備份 / 匯出 → 還原備份」支援匯入完整 .json 備份、研究筆記 .csv，或本系統匯出之 .xlsx / .ods（會自動讀取並比對研究筆記與自選清單差異）；交易明細 CSV 請改至持股頁「新增交易 → 批次匯入」。",
        "範例檔與更新收盤價腳本：點擊「📥 下載範例範本」可直接下載空白或示範檔（離線版亦位於 example/ 資料夾）；Windows 雙擊 update_prices.bat（或 update_prices.ps1），macOS 執行 update_prices.command，Linux 執行 update_prices.sh 或 python3 update_prices.py。"
      ],
      plugin: false
    },
    {
      id: "step-ai-keys",
      badge: "步驟 4",
      icon: "spark",
      title: "AI 看盤與金鑰設定（支援免金鑰模式）",
      description: "可自備 Google Gemini、OpenAI、Anthropic API Key 或連線本機 Ollama 模型，也可以完全免金鑰使用。",
      bullets: [
        "免 Key 方式一：「本機快速診斷」直接依據技術指標與財報規則於瀏覽器離線計算，並一次產出短／中／長期三期趨勢評估與關鍵價位；看盤分析的四個 AI 分頁（個股技術面／財報［ETF 略過］／基本面展望與大盤戰情室）在每日更新行情、手動重新抓取或新加入個股／自選時也會自動靜默執行（保留既有雲端 AI 結果與手寫研究筆記，不增加未備份提醒次數）。",
        "免 Key 方式二：「免費網頁 AI 對話貼回」一鍵複製系統整理的資料提問，貼至網頁版 AI 後再貼回報告解析儲存。",
        "所有 API Key 僅加密存放於您的本機金庫中，不會透過任何中介伺服器轉發。"
      ],
      plugin: false
    }
  ];
  var BACKUP_COMPARE_ROWS = [
    {
      item: "加密保護",
      enc: "AES-256-GCM 高強度加密（需主密碼或救援金鑰才能解密，可安心放雲端硬碟或 NAS）",
      plain: "明文檔案（無加密，請自行妥善保管，避免公開上傳）"
    },
    {
      item: "涵蓋內容",
      enc: "最完整：含所有 API 金鑰、全部帳務交易、借款／繳款／資金進出、淨值快照、研究筆記、自選清單與金庫設定",
      plain: "不含 API 金鑰與金庫設定；僅輸出所選範圍的帳務、快照、研究筆記或自選清單"
    },
    {
      item: "還原方式",
      enc: "首次進入頁面或「金庫管理」匯入 .vault.enc，以主密碼或救援金鑰直接整包解鎖",
      plain: "依格式於「備份 / 匯出 → 還原備份」比對差異還原，或於持股頁「批次匯入」匯回交易"
    },
    {
      item: "適用情境",
      enc: "日常自動同步備份、換電腦搬家、重裝瀏覽器前完整封存",
      plain: "Excel / Numbers / LibreOffice 試算表查閱分析、Obsidian / Notion 筆記歸檔、部分資料交換"
    }
  ];
  var EXPORT_FORMAT_ROWS = [
    {
      format: "JSON 備份（.json）",
      desc: "完整明文結構（twstock_full_v2），含帳務、當沖、借款、快照、研究筆記、自選清單與手動季報（不含 API 金鑰）。",
      restore: "「備份 / 匯出 → 還原備份」完整比對合併／覆蓋；亦可於持股頁批次匯入讀取交易與當沖。"
    },
    {
      format: "Excel（.xlsx）",
      desc: "含資產總覽、持股總表、22 欄交易明細、當沖紀錄、淨值快照、研究筆記、自選清單與選用個股獨立分頁；適合 Microsoft Excel / Google Sheets。",
      restore: "「還原備份」可自動讀取「研究筆記／自選清單」合併匯回；「交易明細／當沖紀錄」可至持股頁批次匯入。"
    },
    {
      format: "ODS（.ods）",
      desc: "開放試算表格式，工作表結構與 .xlsx 完全一致；適合 macOS Numbers、LibreOffice Calc 與 Google Sheets 跨 OS 開啟。",
      restore: "同 .xlsx：「還原備份」匯回筆記與自選；交易／當沖至持股頁批次匯入（自動識別分頁名稱）。"
    },
    {
      format: "交易 CSV（UTF-8 BOM）",
      desc: "22 欄標準格式並附加 UTF-8 BOM，在 Excel / Numbers / Google Sheets 開啟中文不亂碼。",
      restore: "請至持股帳務總管「新增交易 → 批次匯入」上傳匯回（系統會自動比對日期、代號、價格與股數，略過已存在的重複交易）。"
    },
    {
      format: "研究筆記 CSV（UTF-8 BOM）",
      desc: "11 欄結構（代號、股名、自選、目標價、停損價、論點、展望、催化劑、風險、AI 財報摘要、更新時間）。",
      restore: "直接於「備份 / 匯出 → 還原備份」上傳匯回，並預覽新增與既有筆記／自選數量。"
    },
    {
      format: "Markdown（.md）",
      desc: "跨平台純文字排版報告（含資產總覽、持股表、自選與個股筆記），適合 Obsidian / Notion 查閱。",
      restore: "純閱讀歸檔格式（唯讀），不提供反向匯回系統。"
    }
  ];
  var TRUST_BOUNDARY_ROWS = [
    {
      scope: "帳務與計算邊界",
      boundary: "融資應計利息統一依「先進先出（FIFO）融資批次 × 實際動用本金 × 持有天數 ÷ 365」估算，不隨 AVG／FIFO 成本法切換而改變。除權息推算、還原權息圖表係依公開資料試算，不自動涵蓋所有現金／股票減資、分割、券商指定批次沖銷、T+2 交割計息差或零股特殊低消。",
      responsibility: "若多筆融資向券商指定沖銷特定批次、涉及跨年利率調整，或遇除權息／減資／股票分割等公司行動，請一律以券商交割單與對帳單為準並人工核對調整。"
    },
    {
      scope: "備份與資安責任",
      boundary: "採本機加密架構（WebCrypto PBKDF2-SHA256 + AES-256-GCM），沒有作者伺服器、帳務不傳給作者，也無法代管或重設密碼。Chrome / Edge / Brave 支援自動覆寫 .vault.enc；Safari / Firefox 因瀏覽器限制改採「一鍵下載 .vault.enc」，安全等級相同。另解鎖期間 sessionWrap 暫存於 sessionStorage，plugins/local.bundle.js 與 data.local.js 以同源權限執行。",
      responsibility: "使用者須自行妥善保存「主密碼」、「緊急救援金鑰（TWST-...）」與 .vault.enc 備份檔；若三者同時遺失或未備份即清除瀏覽器資料，系統無法復原。請勿放入來路不明的外掛或腳本（解鎖狀態下同源腳本可讀取帳務）；明文匯出檔（JSON / Excel / CSV）不含加密，請勿公開上傳。"
    },
    {
      scope: "AI 分析定位",
      boundary: "免金鑰本機快速診斷、網頁 AI 貼回與自帶金鑰雲端／Ollama 分析皆屬於規則整理或大型語言模型生成內容，可能存在行情時間差、財報口徑誤差或模型幻覺。",
      responsibility: "所有 AI 報告僅供個人覆盤、資訊整理與研究輔助，不構成任何投資建議、買賣邀約或漲跌預測；實際下單決策與交易風險概由使用者自負。"
    }
  ];
  var VENDOR_LIBRARIES = [
    {
      name: "Tailwind CSS",
      version: "v3.4.16",
      path: "vendor/tailwind.min.css",
      homepage: "https://tailwindcss.com",
      copyright: "Copyright (c) Tailwind Labs, Inc.",
      purpose: "UI 樣式（預編譯離線檔，內嵌 modern-normalize）",
      license: "MIT License",
      licenseUrl: "",
      note: "執行期離線載入；內含 modern-normalize（MIT, Sindre Sorhus）與 Feather / Lucide Icons（MIT / ISC）"
    },
    {
      name: "Chart.js",
      version: "v4.4.7",
      path: "vendor/chart.umd.min.js",
      homepage: "https://www.chartjs.org",
      copyright: "Copyright (c) 2024 Chart.js Contributors",
      purpose: "淨值、股利、損益等統計圖表（內嵌 @kurkle/color v0.3.2）",
      license: "MIT License",
      licenseUrl: "",
      note: "執行期離線載入；內含 @kurkle/color v0.3.2（MIT, (c) 2023 Jukka Kurkela）"
    },
    {
      name: "TradingView Lightweight Charts™",
      version: "v4.2.1",
      path: "vendor/lightweight-charts.standalone.production.js",
      homepage: "https://www.tradingview.com/",
      copyright: "Copyright (c) 2024 TradingView, Inc.",
      purpose: "K 線、均線、技術指標互動圖表（內嵌 fancy-canvas v2.1.0）",
      license: "Apache License 2.0",
      licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
      note: "圖表保留內建 TradingView 歸屬標誌與連結；內含 fancy-canvas v2.1.0（MIT, TradingView, Inc.）",
      attributionLabel: "TradingView",
      attributionUrl: "https://www.tradingview.com/"
    },
    {
      name: "SheetJS / xlsx",
      version: "v0.20.3",
      path: "vendor/xlsx.full.min.js",
      homepage: "https://sheetjs.com",
      copyright: "Copyright (C) 2013-present SheetJS LLC",
      purpose: "試算表 (.xlsx / .xls / .numbers / .ods / .csv) 匯入與匯出（CSV 含 UTF-8 BOM）",
      license: "Apache License 2.0",
      licenseUrl: "https://www.apache.org/licenses/LICENSE-2.0",
      note: "0.20.3 離線載入，支援 Mac Numbers 單檔與 LibreOffice .ods 格式"
    },
    {
      name: "esbuild",
      version: "v0.25.0",
      path: "devDependencies",
      homepage: "https://esbuild.github.io",
      copyright: "Copyright (c) 2020 Evan Wallace",
      purpose: "開發期 ESM 打包工具",
      license: "MIT License",
      licenseUrl: "",
      note: "僅開發建置用，終端使用者無需安裝"
    }
  ];
  var PUBLIC_DATA_SOURCES = [
    {
      service: "臺灣證券交易所 TWSE",
      domains: "openapi.twse.com.tw / www.twse.com.tw / mis.twse.com.tw",
      purpose: "上市即時／盤後行情、收盤價、三大法人等",
      note: "依臺灣證券交易所公開資料使用規範，僅供個人非商業研究與查閱；請控制請求頻率"
    },
    {
      service: "證券櫃檯買賣中心 TPEX",
      domains: "www.tpex.org.tw",
      purpose: "上櫃盤後行情與籌碼資料",
      note: "依櫃買中心公開資訊使用規範，僅供個人非商業研究"
    },
    {
      service: "FinMind API",
      domains: "api.finmindtrade.com",
      purpose: "台股歷史日 K、月營收、季報、除權息、法人、融資融券、大盤資料、USStockPrice（美股主要指數／TSM ADR）與 TaiwanStockNews（個股新聞）",
      note: "需遵循 FinMind 官方服務條款與呼叫限額；使用者可自備免費／付費 Token（加密存於本機金庫）"
    },
    {
      service: "Yahoo Finance",
      domains: "query1.finance.yahoo.com",
      purpose: "備援 OHLCV / 報價（歷史 K 線／美股指數／收盤價備援）",
      note: "非官方公開介面，可能隨時變動或限流，僅作個人研究備援"
    },
    {
      service: "鉅亨網 Cnyes",
      domains: "ess.api.cnyes.com / ws.api.cnyes.com",
      purpose: "股價備援與財經新聞資訊",
      note: "依鉅亨網使用條款，僅供個人即時查閱，禁止商業轉載"
    },
    {
      service: "Google 新聞搜尋外連（不直接抓 RSS）",
      domains: "news.google.com 外部搜尋",
      purpose: "個股／大盤新聞搜尋外連（點擊另開原站搜尋頁）",
      note: "僅提供外部搜尋連結，不直接抓取 RSS；新聞版權歸各媒體所有"
    },
    {
      service: "玩股網 WantGoo / MoneyDJ 理財網（純外部連結）",
      domains: "www.wantgoo.com / www.moneydj.com 外部連結",
      purpose: "ETF 成分股查閱外連（於帳務頁點擊另開原站，以玩股網為主、MoneyDJ 為備援，供手動複製貼上設定集中度穿透）",
      note: "僅提供外部網頁連結，不發送背景請求亦不放寬 CSP；資料版權與正確性以原站及各投信官方公告為準"
    },
    {
      service: "Google Gemini API",
      domains: "generativelanguage.googleapis.com",
      purpose: "使用者自帶 API Key 之 AI 分析",
      note: "需遵守 Google Gemini API 條款；免費方案額度極低，容易達到速率上限"
    },
    {
      service: "OpenAI API",
      domains: "api.openai.com",
      purpose: "使用者自帶 API Key 之 AI 分析",
      note: "需遵守 OpenAI API 條款；依個人帳務計費"
    },
    {
      service: "Anthropic API",
      domains: "api.anthropic.com",
      purpose: "使用者自帶 API Key 之 AI 分析",
      note: "需遵守 Anthropic API 條款；依個人帳務計費"
    },
    {
      service: "Ollama 本機服務",
      domains: "http://localhost:11434 / 127.0.0.1:11434",
      purpose: "使用者本機執行之開源 LLM",
      note: "資料完全不離開本機；模型授權依各模型官方條款"
    },
    {
      service: "GitHub Releases API（唯讀版本檢查）",
      domains: "api.github.com",
      purpose: "唯讀查詢公開最新版本號與 Release 下載連結（僅於功能頁執行，每 12 小時快取 + ETag）",
      note: "僅讀取公開發行中繼資料，不傳送任何帳務或本機識別資料，絕不自動下載或覆寫本機檔案"
    }
  ];
  function renderStepSvg(iconName) {
    const icons = {
      shield: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>',
      key: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#a5b4fc" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6"/><path d="M15.5 7.5l3 3L22 7l-3-3"/></svg>',
      upload: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#34d399" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
      spark: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fbbf24" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3z"/></svg>',
      radar: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fb7185" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 12l6-4"/><circle cx="12" cy="12" r="1.2" fill="#fb7185"/></svg>',
      extension: '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#c7d2fe" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 4a2 2 0 1 1-4 0H5v5a2 2 0 1 1 0 4v5h5a2 2 0 1 0 4 0h5v-5a2 2 0 1 0 0-4V4h-5z"/></svg>'
    };
    return icons[iconName] || icons.extension;
  }
  function getPluginRegistry() {
    const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
    return reg && typeof reg.getRegistered === "function" ? reg : null;
  }
  function collectPluginSteps() {
    const reg = getPluginRegistry();
    if (!reg) return [];
    const registeredSteps = (reg.getRegistered("guideSteps") || []).filter(
      (s) => s && s.id && s.title
    );
    if (registeredSteps.length > 0) {
      return registeredSteps.map((s) => ({
        id: s.id,
        badge: s.badge || "選用擴充",
        icon: s.icon || "extension",
        title: s.title,
        description: s.description || "",
        bullets: Array.isArray(s.bullets) ? s.bullets : [],
        plugin: true
      }));
    }
    const entryCards = (reg.getRegistered("entryCards") || []).filter((c) => c && c.title);
    if (entryCards.length > 0) {
      return [
        {
          id: "plugin-auto-quickstart",
          badge: "選用擴充",
          icon: "extension",
          title: "已偵測選用擴充模組快速上手",
          description: "本環境已自動掛載下列選用擴充功能，開啟後會與核心頁面共用同一座加密金庫並支援跨分頁免重輸密碼。",
          bullets: entryCards.map((c) => `${c.title}：${c.description || "透過外掛介面動態註冊。"}`),
          plugin: true
        }
      ];
    }
    return [];
  }
  function formatInlineCodeHtml(rawText) {
    const escaped = escapeHtml(String(rawText ?? ""));
    return escaped.replace(
      /(\.vault\.enc|index\.html|TWST-\.{3}|example\/|twstock_full_v2|localStorage|sessionStorage|UTF-8 BOM|update_prices\.(?:bat|ps1|command|sh|py))/g,
      '<span class="guide-inline-code">$1</span>'
    );
  }
  function renderStepBulletHtml(text) {
    const s = String(text ?? "");
    const idx = s.indexOf("：");
    if (idx > 0 && idx <= 20) {
      const lead = s.slice(0, idx + 1);
      const rest = s.slice(idx + 1).trim();
      return `<strong class="guide-bullet-lead">${escapeHtml(lead)}</strong>${formatInlineCodeHtml(rest)}`;
    }
    return formatInlineCodeHtml(s);
  }
  function resolveStepTone(iconName, isPlugin) {
    if (isPlugin) return "indigo";
    if (iconName === "shield") return "sky";
    if (iconName === "key") return "indigo";
    if (iconName === "upload") return "emerald";
    if (iconName === "spark") return "amber";
    if (iconName === "radar") return "rose";
    return "indigo";
  }
  function renderSteps() {
    const listEl = document.getElementById("guideStepsList");
    if (!listEl) return;
    const allSteps = [...CORE_GUIDE_STEPS, ...collectPluginSteps()];
    listEl.innerHTML = allSteps.map((step) => {
      const tone = resolveStepTone(step.icon, step.plugin);
      const cardCls = step.plugin ? "guide-step-card guide-step-plugin" : "guide-step-card";
      const badgeCls = step.plugin ? "pill-badge pill-plugin" : "pill-badge pill-info";
      const pluginAttr = step.plugin ? ` data-guide-plugin-step="${escapeHtml(step.id)}"` : "";
      const bulletsHtml = (step.bullets || []).map((b) => `<li>${renderStepBulletHtml(b)}</li>`).join("");
      return `<article${pluginAttr} class="${cardCls}" data-step-tone="${tone}"><div class="guide-step-icon">${renderStepSvg(step.icon)}</div><div class="guide-step-body"><h3 class="guide-step-title"><span class="${badgeCls}">${escapeHtml(step.badge)}</span><span>${escapeHtml(step.title)}</span></h3><p class="guide-step-desc">${formatInlineCodeHtml(step.description)}</p>` + (bulletsHtml ? `<ul class="guide-step-list">${bulletsHtml}</ul>` : "") + "</div></article>";
    }).join("");
  }
  function renderFooterInfo() {
    const verBadge = document.getElementById("guideVersionBadge");
    const headerBuildDate = document.getElementById("guideHeaderBuildDate");
    const footerVer = document.getElementById("guideFooterVersion");
    const footerBuildDate = document.getElementById("guideFooterBuildDate");
    const footerAuthor = document.getElementById("guideFooterAuthor");
    const footerRepo = document.getElementById("guideFooterRepo");
    const footerEmail = document.getElementById("guideFooterEmail");
    const licOwner = document.getElementById("guideLicenseOwner");
    const licEmail = document.getElementById("guideLicenseEmail");
    if (verBadge) verBadge.textContent = VERSION_INFO.version;
    if (headerBuildDate) headerBuildDate.textContent = `最後編譯：${VERSION_INFO.buildDate}`;
    if (footerVer) footerVer.textContent = VERSION_INFO.version;
    if (footerBuildDate) footerBuildDate.textContent = `最後編譯：${VERSION_INFO.buildDate}`;
    if (footerAuthor) footerAuthor.textContent = `開發者：${VERSION_INFO.author}`;
    if (footerRepo && VERSION_INFO.repoUrl) {
      footerRepo.setAttribute("href", VERSION_INFO.repoUrl);
      footerRepo.textContent = "GitHub Repo ↗";
    }
    if (footerEmail) {
      if (VERSION_INFO.email) {
        footerEmail.textContent = VERSION_INFO.email;
        footerEmail.setAttribute("href", `mailto:${VERSION_INFO.email}`);
      } else {
        footerEmail.remove();
      }
    }
    if (licOwner) licOwner.textContent = VERSION_INFO.author;
    if (licEmail) {
      if (VERSION_INFO.email) {
        licEmail.textContent = VERSION_INFO.email;
        licEmail.setAttribute("href", `mailto:${VERSION_INFO.email}`);
      } else {
        licEmail.remove();
      }
    }
    const renderExtLink = (url, label) => {
      if (!url || !/^https:\/\//.test(url)) return escapeHtml(label);
      return `<a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="text-sky-300 hover:underline">${escapeHtml(label)}</a>`;
    };
    const backupCompareBody = document.getElementById("guideBackupCompareBody");
    if (backupCompareBody) {
      backupCompareBody.innerHTML = BACKUP_COMPARE_ROWS.map(
        (row) => `<tr><td><strong>${escapeHtml(row.item)}</strong></td><td>${escapeHtml(row.enc)}</td><td>${escapeHtml(row.plain)}</td></tr>`
      ).join("");
    }
    const exportFormatsBody = document.getElementById("guideExportFormatsBody");
    if (exportFormatsBody) {
      exportFormatsBody.innerHTML = EXPORT_FORMAT_ROWS.map(
        (row) => `<tr><td><span class="guide-format-pill">${escapeHtml(row.format)}</span></td><td>${formatInlineCodeHtml(row.desc)}</td><td>${formatInlineCodeHtml(row.restore)}</td></tr>`
      ).join("");
    }
    const trustBoundaryBody = document.getElementById("guideTrustBoundaryBody");
    if (trustBoundaryBody) {
      trustBoundaryBody.innerHTML = TRUST_BOUNDARY_ROWS.map(
        (row) => `<tr><td><span class="guide-format-pill">${escapeHtml(row.scope)}</span></td><td>${formatInlineCodeHtml(row.boundary)}</td><td>${formatInlineCodeHtml(row.responsibility)}</td></tr>`
      ).join("");
    }
    const vendorBody = document.getElementById("guideVendorTableBody");
    if (vendorBody) {
      vendorBody.innerHTML = VENDOR_LIBRARIES.map((lib) => {
        const titleHtml = `${renderExtLink(lib.homepage, `${lib.name} ${lib.version || ""}`.trim())}`;
        const licenseHtml = renderExtLink(lib.licenseUrl, lib.license);
        const copyrightHtml = lib.copyright ? `<br /><span class="text-slate-400" style="font-size: 0.72rem;">${escapeHtml(lib.copyright)}</span>` : "";
        const noteHtml = lib.attributionUrl && lib.attributionLabel ? `${escapeHtml(lib.note)}（${renderExtLink(lib.attributionUrl, lib.attributionLabel)}）` : escapeHtml(lib.note);
        return `<tr><td><strong>${titleHtml}</strong><br /><span class="guide-inline-code">${escapeHtml(lib.path)}</span>${copyrightHtml}</td><td>${escapeHtml(lib.purpose)}</td><td>${licenseHtml}</td><td>${noteHtml}</td></tr>`;
      }).join("");
    }
    const srcBody = document.getElementById("guideDataSourceTableBody");
    if (srcBody) {
      srcBody.innerHTML = PUBLIC_DATA_SOURCES.map(
        (src) => `<tr><td><strong>${escapeHtml(src.service)}</strong><br /><span class="guide-inline-code">${escapeHtml(src.domains)}</span></td><td>${escapeHtml(src.purpose)}</td><td>${escapeHtml(src.note)}</td></tr>`
      ).join("");
    }
  }
  function scrollToHashTarget() {
    try {
      const hash = String(globalThis.location && globalThis.location.hash || "");
      if (!hash || hash.length < 2) return;
      const target = document.getElementById(hash.slice(1));
      if (target && typeof target.scrollIntoView === "function") {
        target.scrollIntoView({ behavior: "auto", block: "start" });
      }
    } catch (_) {
    }
  }
  var VISUAL_GUIDE_SCENES = [
    {
      id: "portfolio-dashboard",
      label: "總覽儀表板",
      img: "docs/images/guide/01-portfolio-dashboard.webp",
      alt: "持股帳務總管總覽儀表板編號說明圖",
      title: "總覽儀表板：資產全貌與回撤監控",
      subtitle: "掌握總資產淨權益、累計總收益、XIRR 年化與歷史淨值走勢。",
      callouts: [
        { num: "1", title: "四大核心 KPI 與維持率", desc: "即時顯示帳面淨權益、已實現＋未實現總收益、整體報酬率與股票／自有資金雙 XIRR。" },
        { num: "2", title: "成本法切換與更新股價", desc: "可隨時在「移動平均」與「FIFO 先進先出」間切換重算，並一鍵更新今日收盤價與快照。" },
        { num: "3", title: "資產淨值與最大回撤走勢", desc: "支援 3M～ALL 時間區間與「疊加回撤曲線」，看清獲利與風險回檔幅度。" },
        { num: "4", title: "引導模式與互動導覽", desc: "點擊「ⓘ 引導」可查看代入真實數字的算式，點擊「🎯 導覽」可啟動聚光燈導覽。" }
      ]
    },
    {
      id: "portfolio-stocks",
      label: "股票總表與明細",
      img: "docs/images/guide/02-portfolio-stocks.webp",
      alt: "股票總表與明細檢視編號說明圖",
      title: "股票總表：篩選排序與除權息推算",
      subtitle: "集中管理所有現股、融資融券與已出清標的。",
      callouts: [
        { num: "1", title: "持股篩選、目標價視角與即時搜尋", desc: "可切換「僅看目前持股」或顯示全部歷史標的，切換目標價視角（各股設定／看短／看中／看長），並支援代號、名稱與筆記關鍵字篩選。" },
        { num: "2", title: "目標價與趨勢及表尾小計", desc: "自動同步看盤頁「基本面與展望」短／中／長目標價並僅顯示目前採用來源（點開彈窗可直接切換來源與週期、檢視算式），附三期迷你多空燈號與表尾淨值加權空間小計；點擊列中其餘位置開啟右側明細抽屜。" },
        { num: "3", title: "除權息自動推算", desc: "比對歷年除權息紀錄與當下持股數，快速補齊漏記的現金股利與股票股利。" }
      ]
    },
    {
      id: "portfolio-import",
      label: "新增與批次匯入",
      img: "docs/images/guide/03-portfolio-import.webp",
      alt: "新增交易與批次匯入面板編號說明圖",
      title: "新增交易與多格式批次匯入",
      subtitle: "支援單筆登錄，也能直接上傳 Excel / ODS / CSV / Numbers / JSON 批次匯入。",
      callouts: [
        { num: "1", title: "單筆／批次模式切換", desc: "平時新增一兩筆可用單筆表單自動算稅費；補登多筆歷史交易則切至批次匯入。" },
        { num: "2", title: "多格式檔案上傳與預覽", desc: "自動識別 Big5/UTF-8 編碼、民國年日期與工作表名稱，匯入前先預覽並自動跳過重複交易。" },
        { num: "3", title: "標準範本下載", desc: "提供 CSV 與 Excel 範本，直接套用欄位即可零錯誤匯入。" }
      ]
    },
    {
      id: "analysis-stock",
      label: "個股 K 線與 AI",
      img: "docs/images/guide/04-analysis-stock.webp",
      alt: "個股 K 線與 AI 技術分析編號說明圖",
      title: "個股看盤：互動 K 線與三軌 AI 診斷",
      subtitle: "整合技術指標、三大法人籌碼、財報與免 Key 快速診斷。",
      callouts: [
        { num: "1", title: "大盤／個股切換與自選標籤", desc: "一鍵在個股與大盤戰情室間切換，快速點選自選清單與本機持股。" },
        { num: "2", title: "4 秒快速位階診斷列", desc: "濃縮收盤價、52 週高低位階、20/60MA 乖離率、量能比、KD/RSI 與三大法人近 5 日籌碼。" },
        { num: "3", title: "互動 K 線與還原權息", desc: "支援日／週／月 K、均線、布林通道、未還原／還原切換與 AI 支撐壓力價位線。" },
        { num: "4", title: "免 Key 本機診斷與 AI 策略", desc: "不用 API Key 也能跑本機快速診斷與免費網頁 AI 對話貼回；離線版亦可自備金鑰或接 Ollama。" }
      ]
    },
    {
      id: "analysis-market",
      label: "大盤戰情室",
      img: "docs/images/guide/05-analysis-market.webp",
      alt: "大盤戰情室編號說明圖",
      title: "大盤戰情室：美股風向與法人籌碼",
      subtitle: "一次掌握加權、櫃買、台指期日夜盤與三大法人動態。",
      callouts: [
        { num: "1", title: "美股前夜風向", desc: "即時整理道瓊、標普 500、那斯達克、費城半導體與台積電 ADR 表現。" },
        { num: "2", title: "三大指數與期貨總覽", desc: "並排顯示加權指數、櫃買指數與台指期近月收盤、成交金額／口數與均線乖離率。" },
        { num: "3", title: "正逆價差與外資期貨未平倉", desc: "追蹤期現貨價差、權值 vs 櫃買強弱、三大法人現貨買賣超與融資餘額變化。" }
      ]
    },
    {
      id: "dock-settings",
      label: "設定與備份",
      img: "docs/images/guide/06-dock-settings.webp",
      alt: "底部浮動 Dock 與設定子選單編號說明圖",
      title: "共用設定選單、金庫與跨平台備份",
      subtitle: "隨時從任一功能頁底部展開「設定」管理備份、金鑰、風格與版本更新。",
      callouts: [
        { num: "1", title: "底部浮動 Dock 跨頁導覽", desc: "快速切換首頁、持股帳務總管與 AI 看盤分析（快捷鍵 Alt+1～Alt+4），且支援跨分頁免重輸密碼。" },
        { num: "2", title: "七大共用設定項目", desc: "包含備份／匯出（.vault.enc 與 Excel/ODS/CSV/JSON/Markdown）、資安金庫、金鑰與 AI 設定、風格主題（深淺色／紅漲綠跌／密度）、檢查更新、清除與重置及登出。" }
      ]
    }
  ];
  var activeVisualSceneId = VISUAL_GUIDE_SCENES[0].id;
  function openGuideLightbox(scene) {
    const modal = document.getElementById("guideLightboxModal");
    const img = document.getElementById("guideLightboxImg");
    const cap = document.getElementById("guideLightboxCaption");
    if (!modal || !img || !scene) return;
    img.src = scene.img;
    img.alt = scene.alt;
    if (cap) cap.textContent = scene.title;
    modal.classList.remove("hidden");
  }
  function closeGuideLightbox() {
    document.getElementById("guideLightboxModal")?.classList.add("hidden");
  }
  function renderVisualGuide() {
    const tabsEl = document.getElementById("guideVisualTabs");
    const bodyEl = document.getElementById("guideVisualBody");
    if (!tabsEl || !bodyEl) return;
    const scene = VISUAL_GUIDE_SCENES.find((s) => s.id === activeVisualSceneId) || VISUAL_GUIDE_SCENES[0];
    tabsEl.innerHTML = VISUAL_GUIDE_SCENES.map(
      (s) => `<button type="button" role="tab" aria-selected="${s.id === scene.id ? "true" : "false"}" data-guide-scene="${escapeHtml(s.id)}" class="guide-visual-tab${s.id === scene.id ? " is-active" : ""}">${escapeHtml(s.label)}</button>`
    ).join("");
    bodyEl.innerHTML = `<button type="button" id="btnGuideVisualZoom" class="guide-visual-img-btn" aria-label="點擊放大檢視介面截圖"><img src="${escapeHtml(scene.img)}" alt="${escapeHtml(scene.alt)}" /><span class="guide-visual-zoom-hint">🔍 點圖放大</span></button><div><h3 class="guide-subsection-title" style="margin: 0 0 6px;">${escapeHtml(scene.title)}</h3><p class="guide-section-sub" style="margin: 0;">${escapeHtml(scene.subtitle)}</p><ul class="guide-visual-callout-list">${scene.callouts.map(
      (c) => `<li class="guide-visual-callout-item"><span class="guide-visual-num">${escapeHtml(c.num)}</span><div><div class="font-bold text-slate-100" style="font-size: 0.82rem;">${escapeHtml(c.title)}</div><div class="text-xs text-slate-400" style="margin-top: 2px; line-height: 1.55;">${escapeHtml(c.desc)}</div></div></li>`
    ).join("")}</ul></div>`;
    tabsEl.querySelectorAll("[data-guide-scene]").forEach((btn) => {
      btn.addEventListener("click", () => {
        activeVisualSceneId = btn.dataset.guideScene;
        renderVisualGuide();
      });
    });
    document.getElementById("btnGuideVisualZoom")?.addEventListener("click", () => openGuideLightbox(scene));
  }
  function init() {
    renderFooterInfo();
    renderSteps();
    renderVisualGuide();
    scrollToHashTarget();
    document.getElementById("btnCloseGuideLightbox")?.addEventListener("click", closeGuideLightbox);
    const lb = document.getElementById("guideLightboxModal");
    if (lb) {
      lb.addEventListener("click", (e) => {
        if (e.target === lb) closeGuideLightbox();
      });
    }
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeGuideLightbox();
    });
    const reg = getPluginRegistry();
    if (reg && typeof reg.onChange === "function") {
      reg.onChange(() => {
        renderSteps();
        scrollToHashTarget();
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
