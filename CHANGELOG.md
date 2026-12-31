# 變更紀錄（Changelog）

本專案遵循 [Semantic Versioning](https://semver.org/) 語意化版本規範。

## [1.2.0] - 2026-12-31

### 資安強化與 Demo 隔離
- **線上互動示範站強制隔離 (`build_demo_site.mjs`、`src/vault/*`、`src/dock/settings_modals.js`、`src/shared/theme_init.js`)**：
  - 建置期將示範站 4 個 HTML 頁面的 CSP `connect-src` 強制收斂為 `'none'`（零外連，阻擋 loopback 與雲端端點），並加上 `data-demo="1"` 使主題初始化改讀 `sessionStorage`。
  - 示範模式下全面攔截 `localStorage` / `IndexedDB` / 檔案寫入與跨視窗 IPC，鎖定金庫管理密碼變更、救援金鑰、自動同步綁定、`.vault.enc` 匯出與檔案還原，並將安全標章替換為公開示範環境明文警示。
- **密碼學完整性與縱深防禦 (`src/vault/crypto.js`、`src/portfolio/batch_import.js`、`src/data/finmind.js`、`scripts/fetch_demo_real_data.mjs`、`src/shared/runtime.js`、`.github/workflows/*`)**：
  - 金庫信封升為 `v: 3`，主信封 AES-GCM AAD 完整綁定 `recovery.iter`、`recovery.salt`、`recovery.iv`、`recovery.wk` 與 `recovery.hint`（保留 `v: 1` / `v: 2` 向下相容讀取）。
  - Gzip 解壓縮改用 Stream Reader 限制 `64 MB` 安全上限；CSV 公式注入防禦正則擴充涵蓋 `\n` 與 `|`。
  - FinMind 前端錯誤訊息自動遮罩 Token；建置期 Node 腳本改以 `Authorization: Bearer` Header 傳遞。
  - 新增頂層視窗 Clickjacking 防護遮罩；`.github/workflows/ci.yml` 與 `pages.yml` 之第三方 Actions 全數釘選完整 40 碼 Commit SHA。

### 債券 ETF 免徵證交稅修法支援
- **集中式台股證交稅率引擎 (`src/portfolio/engine.js`、`src/portfolio/tables.js`、`src/portfolio/batch_import.js`、`stock.html`)**：
  - 公司債、金融債與被動式債券 ETF（`00xxxB`）免徵證交稅延長至 `2036-12-31`。
  - 主動式債券 ETF（`00xxxD`）自 `2027-01-01`～`2036-12-31` 免徵證交稅（`2027/1/4` 首個交易日適用，之前維持 `0.1%`）。
  - 槓桿型（`L`／正2）與反向型（`R`／反1）維持不免稅（`0.1%`）；主動式股票 ETF 維持 `0.1%`。
  - 同步修正 `estimateEquityAtPrice` 未實現預估賣出稅、全站 `isEtfCategory()` 類別判斷，以及本機診斷 `detectEtfSubtype()` 中 `00680L` 誤判為債券型之缺陷。

### 短、中、長期趨勢分析與持股總表升級
- **前端多週期量化引擎與四大分析接入 (`src/indicators/horizons.js`、`src/ai/prompts.js`、`src/ai/local_diag.js`、`src/ai/parser.js`、`src/ai/renderer.js`、`src/analysis/*`、`analysis.html`)**：
  - 個股技術面 (`tech`)、基本面展望 (`outlook`)、財報解析 (`financials`) 與大盤戰情室 (`market`) 一次產出短期、中期、長期三期趨勢評估與關鍵價位（含週／月 K 聚合）；`outlook` 同步產出 `horizonTargets` 三期目標價且不覆蓋手寫研究筆記。
- **持股總表保留 11 欄結構並精簡目標價欄位 (`stock.html`、`src/portfolio/tables.js`、`src/portfolio/app.js`、`styles.css`)**：
  - 新增「目標價視角」切換（各股設定／看短／看中／看長）與表尾 `<tfoot>` 小計列（含淨值加權空間）。
  - 「目標價與趨勢」欄移除截斷摘要文字、來源徽章僅顯示目前採用來源、新增三期迷你多空燈號與 `?` 導覽小解說；點擊來源徽章彈窗內可直接切換來源與短／中／長週期。

## [1.1.1] - 2026-12-30

### 新增功能與體驗改善
- **帳務頁與看盤頁目標價同步及來源／算式揭露 (`src/shared/target_price_meta.js`、`src/portfolio/*`、`src/analysis/*`、`src/ai/*`、`analysis.html`、`styles.css`)**：
  - 帳務頁（`stock.html`）優先讀取看盤頁「基本面與展望」筆記（`tw_stock_analysis_notes_v1`），無筆記時 fallback 至舊 `stock.analysis`，支援即時同步目標價／停損價／展望摘要與手動清空。
  - 本機診斷引擎（`src/ai/local_diag.js`）與 AI 展望 Prompt（`src/ai/prompts.js`）輸出具體目標價計算依據（`targetPriceBasis`），快取與筆記儲存同步追蹤目標價來源（本機／各家 AI／網頁匯入／手動／舊資料）。
  - 帳務頁目標價旁新增來源膠囊按鈕，懸浮或點擊展開寬版卡片，明確區隔「基本面與展望」與「技術分析（TP1/TP2）」分頁、列出實際算式與本機／AI 雙源對照，點擊卡片可直接跳轉該股 `analysis.html?code=<代號>&tab=analysis`；看盤頁個人目標價欄下方亦同步呈現來源與對照清單。
  - 修正線上互動示範模式筆記／自選 Vault 鍵名以同步展示目標價與來源對照（`src/demo/mode.js`、`src/demo/seed_portfolio.js`、`src/demo/seed_market.js`）。
- **ETF 成分股穿透支援玩股網外連與多行貼上解析 (`stock.html`、`src/portfolio/etf_lookthrough.js`、`src/guide/app.js`、`THIRD_PARTY_LICENSES.md`)**：
  - ETF 成分股設定視窗新增「玩股網成分股（推薦）」外部連結並保留 MoneyDJ 作為備援（純外部連結、不發背景請求、不放寬 CSP），並同步登錄於公開資料來源清單。
  - `parseEtfHoldingsText` 支援多行一筆貼上格式（如玩股網「股名／代號／數據列」或「代號／數據列」跨行結構）與對應單元／E2E 測試；並修正除權息推算與 ETF 權重設定視窗關閉鈕換行擠壓（`whitespace-nowrap shrink-0`）。

## [1.1.0] - 2026-12-30

### 新增功能
- **線上互動示範版（GitHub Pages）**：提供免下載試用的獨立示範站，以公開台股歷史行情搭配模擬延伸展示介面，並停用示範模式下的 API Key 與 Token 輸入；正式離線版維持純淨不含示範程式。
- **頁內引導模式與聚光燈導覽**：於功能頁新增「`ⓘ 引導`」（檢視代入當下數字的計算說明）與「`🎯 導覽`」（跨分頁與底部設定選單的互動導覽）。
- **介面圖解手冊與範例範本下載**：`guide.html` 新增 6 張編號介面圖解（支援點擊放大）；批次匯入頁新增「📥 下載範例範本」視窗，可直接下載各格式空白與示範檔。

### 調整與修正
- **文件與用語調整**：統一全站介面與文件為台灣常用說法，並移除授權清單中的個人信箱改連 GitHub 儲存庫。

## [1.0.3] - 2026-12-29

### 帳務匯入與還原修正
- **多重集合（multiset）去重比對 (`src/dock/backup_restore.js`、`src/portfolio/batch_import.js`)**：交易明細、當沖、借款帳本、每月繳款與資金進出於批次匯入與備份合併還原時，改採「ID 優先＋簽名計數扣減」比對既有紀錄，不再對匯入清單內部自行去重，完整保留同日同價同股數的多筆合法成交。

### 介面文案與跨平台細節
- **看盤與 AI 診斷文案精修 (`analysis.html`、`src/ai/local_diag.js`、`src/ai/prompts.js`、`src/analysis/tabs_stock.js`)**：統一將技術／籌碼「共振」相關顯示與提示詞調整為「三面向多空燈號」「偏多訊號」「同步」與「綜合判讀」，語意更貼近實際指標計算。
- **跨平台更新腳本權限復原 (`update_prices.sh`、`update_prices.command`)**：補回 `main` 分支中 macOS / Linux 收盤價更新腳本之 `100755` 可執行權限。

### 測試補齊
- **去重與診斷回歸測試 (`tests/verify_engine.mjs`、`tests/verify_analysis_engine.mjs`)**：新增批次匯入與備份還原之同日同價多筆成交保留邊界測試，並同步更新分析引擎斷言。

## [1.0.2] - 2026-12-29

### 資安與隱私強化
- **移除公開信箱與補齊社群治理 (`src/shared/version.js`、`guide.html`、`src/guide/app.js`、`CODE_OF_CONDUCT.md`、`SECURITY.md`)**：移除個人 Gmail，頁尾改連 GitHub Repo；漏洞回報改用 GitHub Private Vulnerability Reporting 私密通報管道，並新增 Contributor Covenant v2.1 社群行為準則。
- **補齊同源腳本安全警告與措辭精準化 (`README.md`、`src/guide/app.js`)**：明示金庫解鎖期間 `sessionWrap` 暫存於 `sessionStorage`，且 `plugins/local.bundle.js` 與 `data.local.js` 以同源權限執行，提醒切勿放入來路不明的外掛或腳本；並將「資料零上傳」措辭精確調整為「沒有作者伺服器、帳務不傳給作者」。
- **AI 提示注入隔離與資料基準日標示 (`src/ai/prompts.js`)**：新增 `wrapUntrustedExternalData` 隔離新聞標題與法說補充文字（自動中和偽造閉合標籤），於結構化系統與各分析 Prompt 補上安全紀律與資料基準日。
- **主密碼強度即時提示 (`src/vault/ui.js`)**：新增 `evaluatePasswordStrength` 並於建立／重設主密碼時即時顯示強度提示（保留 8 碼最低下限，不影響舊金庫相容性）。

### CI 與長期穩定性測試
- **決定性建置與 CI 同步守門 (`build.mjs`、`.github/workflows/ci.yml`)**：新增 `resolveBuildDate()` 決定性日期解析；CI 改用 `fetch-depth: 0` 並於打包後執行 `git diff --exit-code -- js/` 確保原始碼與 bundle 同步；新增每週 `windows-latest` + `macos-latest` 跨平台排程回歸與手動 `workflow_dispatch`。
- **長期相容性與邊界測試 (`tests/verify_vault.mjs`、`verify_engine.mjs`、`verify_analysis_engine.mjs`)**：新增 `v1.0.0`（`v: 1` 無 AAD／無 `comp`）信封相容解密與 `v2` 竄改拒絕驗證、密碼強度測試、二代健保補充保費 2.11% 邊界（`19,999` / `20,000` / ETF 開關）、10,000 筆交易 AVG/FIFO/零借款閉合壓測，以及提示注入隔離測試。

## [1.0.1] - 2026-12-29

### 帳務與計算修正
- **融資利息與成本法完全解耦 (`src/portfolio/engine.js`、`tables.js`)**：拆離成本批次與融資計息批次，融資應計利息統一依實際動用本金、持有天數（÷365）與利率按先進先出（FIFO）批次計算，切換 AVG／FIFO 成本法不再影響總資產淨值與總損益；表單試算改以 `estimateMarginRepayFifo` 對齊並標註口徑。
- **部分現金償還與歷史融資計息修正 (`src/portfolio/engine.js`、`nav_backfill.js`)**：區分「僅降本金（`shares=0`）」與「指定股數／全額清償轉現股」，避免部分還款時誤將未清償負債歸零；歷史淨值回放與每日回補同步計入當日融資應計利息，消除歷史曲線與今日即時淨值斷層。
- **對齊台股實務稅費口徑 (`src/portfolio/engine.js`、`tables.js`、`batch_import.js`)**：手續費、證交稅與融券借券費統一改採角以下無條件捨去（`Math.floor`）至整數元；修正 ETF 勾選當沖時稅率誤套用 0.15%（維持固定 0.1%）；未實現預估賣出稅費改動態沿用該股最後一筆交易折數與低消（預設回退 `0.18` 折／`20` 元），並修正表單最低手續費填 `0` 被強制改回 `20` 的問題。
- **帳務與指標邊界修補 (`src/portfolio/engine.js`、`charts.js`、`indicators.js`、`finmind.js`)**：
  - 未列於庫存清單之獨立當沖標的（`linkedToLedger: false`）完整計入總覽已實現損益、現金餘額、總淨值與 XIRR。
  - `calcAnnualStats` 期初僅納入首年以前撥款並扣除當年度新增借款撥款，避免後續年份新借款回溯污染早年績效。
  - 歷史補錄或批次匯入融資賣出／融券買進留空還款額或保證金時自動導正有效現金流與已實現損益。
  - 儀表板日／週淨值差異卡片漲跌幅改以扣除資金進出之純變動計算，不再把增資計入報酬率。
  - 修正 `calcRSI` 全平盤誤判 `100`（改中立 `50`）與 `parseMonthlyRevenues` 缺月跨月誤算 MoM（改 `null`）。

### 工程品質與文件強化
- **GitHub Actions CI 回歸守門 (`.github/workflows/ci.yml`)**：於 `push` 與 `pull_request` 自動執行可重現建置（`node build.mjs`）與全套測試（`npm test` 含隱私稽核、金庫、引擎與無頭 Chrome E2E），維持零金鑰、唯讀權限。
- **隱私稽核涵蓋擴充 (`tests/audit_privacy.mjs`)**：納入未暫存之新增公開檔案掃描，並對 `.yml` / `.yaml` 強制檢查 LF 換行符。
- **信任邊界與已知限制文件 (`guide.html`、`README.md`)**：增補精簡對照表，明確標示帳務試算口徑（融資 FIFO 計息、除權息／減資／分割核對）、備份與資安責任（主密碼、救援金鑰、`.vault.enc` 及瀏覽器差異）與 AI 輔助定位。

## [1.0.0] - 2026-12-28

### 新增功能里程碑
- **統一入口頁 (`index.html`)**：整合加密金庫建立／解鎖／上鎖、版本資訊、功能卡片導覽與 `#twVaultOnboardingOverlay` 首次使用前導提醒遮罩。
- **新手圖文操作指引 (`guide.html`)**：內置完整操作步驟、`.vault.enc` 與明文跨平台匯出對照表、第三方套件與公開資料來源完整清單。
- **持股帳務總管 (`stock.html`)**：交易明細、融資融券、多筆借貸與還款追蹤、當沖、除權息（含歷史漏登自動推算）、ETF 成分股穿透曝險、XIRR、歷史淨值重建補抓、連續月份股利／損益趨勢圖、匯入交易／當沖後自動更新報價與淨值快照、停用逾期備份提醒之風險確認選項，以及 `.xlsx` / `.xls` / `.ods` / `.numbers` / `.csv` / `.tsv` / `.json`（`twstock_full_v2`）批次匯入匯出（CSV 含 UTF-8 BOM）。
- **AI 看盤分析 (`analysis.html`)**：TradingView Lightweight Charts K 線圖（預設 `3M` 區間、支援 `1M / 3M / 6M / 1Y / 3Y / 5Y / 10Y / 全歷史` 分批補抓與免費除權息前還原切換，並保留歸屬標誌）、技術指標快速診斷、四個 AI 分析分頁自動免 Key 本機快速診斷（靜默寫入且保留雲端 AI `activeProvider` 與手寫研究筆記）、動態 12 個月模型篩選與標籤、Anthropic 新版模型無 `temperature`/`top_p`/`top_k` 相容修復、對話 AI 網頁版（Gemini / ChatGPT / Claude）貼回視窗。
- **全站共用底部 Dock (`src/dock/`)**：統一管理切頁導覽、設定視窗、`.vault.enc` 備份與多格式匯出／還原。
- **純唯讀 GitHub 新版自動檢查 (`src/shared/updater.js`)**：於功能頁每 12 小時 + `If-None-Match` ETag 唯讀查詢最新公開 Release 版號，下載連結強制白名單驗證，內建兩步驟更新引導（先備份 `.vault.enc` 再手動下載 ZIP 覆蓋原 `stock-ledger-ai/`），絕不自動覆寫本機檔案。
- **跨平台收盤價更新腳本**：提供 `update_prices.py`、`update_prices.ps1`、`update_prices.sh`、`update_prices.command` 與 `update_prices.bat`。
- **Release 打包工具 (`package_release.mjs`)**：白名單產出純使用者版 `release/stock-ledger-ai-v<version>.zip`（內層固定根目錄 `stock-ledger-ai/` 以維持金庫 `nsId`）、自動產出 SHA-256 `release/checksums.txt`、自動同步當前版本 `CHANGELOG.md` 日期並驗證版號一致性與零禁入路徑。

### 資安硬化與合規
- **WebCrypto 加密金庫 (`src/vault/`)**：`PBKDF2-SHA256`（600,000 次迭代）+ `AES-256-GCM`；支援 `NON_BACKUP_KEYS` / `SILENT_CHANGE_KEYS` 分層、`registerKeyPolicy` 動態策略註冊與 `{ silent: true }` 靜默寫入。
- **跨分頁 IPC 硬化**：一次性隨機 nonce 交握並以本機密文驗章，`rel="opener"` 僅限受信任內部跨頁連結；實作 `sessionOnlyKeys` 與 `sessionWrap` 分離（見 [SECURITY.md](SECURITY.md)）。
- **嚴格 CSP 與離線套件**：全部頁面套用 CSP 白名單與 `theme-init.bundle.js` 防閃白初始化，零外部 CDN 腳本；升級開發期打包工具 `esbuild` 至 `0.25.0`。
- **完整自動化測試**：納入 `tests/audit_privacy.mjs`、`tests/verify_updater.mjs`、`tests/verify_vault.mjs`、`tests/verify_engine.mjs`、`tests/verify_analysis_engine.mjs` 與 `tests/e2e_suite.mjs` 至 `npm test`。
- **開源授權合規**：根目錄維持純標準 Apache License 2.0 原文，補充 `NOTICE`、`THIRD_PARTY_LICENSES.md`（含 `@kurkle/color`、`fancy-canvas`、`modern-normalize`、Feather / Lucide Icons 歸屬）、`SECURITY.md` 與 `CONTRIBUTING.md`。
