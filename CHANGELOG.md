# 變更紀錄（Changelog）

本專案遵循 [Semantic Versioning](https://semver.org/) 語意化版本規範。

## [1.0.0] - 2026-12-28

### 新增功能里程碑
- **統一入口頁 (`index.html`)**：整合加密金庫建立／解鎖／上鎖、版本資訊、功能卡片導覽與 `#twVaultOnboardingOverlay` 首次使用前導提醒遮罩。
- **新手圖文操作指引 (`guide.html`)**：內置完整操作步驟、`.vault.enc` 與明文跨平台匯出對照表、第三方套件與公開資料來源完整清單。
- **持股帳務總管 (`stock.html`)**：交易明細、融資融券、多筆借貸與還款追蹤、當沖、除權息（含歷史漏登自動推算）、ETF 成分股穿透曝險、XIRR、歷史淨值重建補抓、連續月份股利／損益趨勢圖、匯入交易／當沖後自動刷新報價與淨值快照、停用逾期備份提醒之風險確認選項，以及 `.xlsx` / `.xls` / `.ods` / `.numbers` / `.csv` / `.tsv` / `.json`（`twstock_full_v2`）批次匯入匯出（CSV 含 UTF-8 BOM）。
- **AI 看盤分析 (`analysis.html`)**：TradingView Lightweight Charts K 線圖（預設 `3M` 區間、支援 `1M / 3M / 6M / 1Y / 3Y / 5Y / 10Y / 全歷史` 分批補抓與免費除權息前復權切換，並保留歸屬標誌）、技術指標快速診斷、四個 AI 分析分頁自動免 Key 本機快速診斷（靜默寫入且保留雲端 AI `activeProvider` 與手寫研究筆記）、動態 12 個月模型篩選與標籤、Anthropic 新版模型無 `temperature`/`top_p`/`top_k` 相容修復、對話 AI 網頁版（Gemini / ChatGPT / Claude）貼回視窗。
- **全站共用底部 Dock (`src/dock/`)**：統一管理切頁導覽、設定彈窗、`.vault.enc` 備份與多格式匯出／還原。
- **純唯讀 GitHub 新版自動檢查 (`src/shared/updater.js`)**：於功能頁每 12 小時 + `If-None-Match` ETag 唯讀查詢最新公開 Release 版號，下載連結強制白名單驗證，內建兩步驟更新引導（先備份 `.vault.enc` 再手動下載 ZIP 覆蓋原 `stock-ledger-ai/`），絕不自動覆寫本機檔案。
- **跨平台收盤價更新腳本**：提供 `update_prices.py`、`update_prices.ps1`、`update_prices.sh`、`update_prices.command` 與 `update_prices.bat`。
- **Release 打包工具 (`package_release.mjs`)**：白名單產出純使用者版 `release/stock-ledger-ai-v<version>.zip`（內層固定根目錄 `stock-ledger-ai/` 以維持金庫 `nsId`）、自動產出 SHA-256 `release/checksums.txt`、自動同步當前版本 `CHANGELOG.md` 日期並驗證版號一致性與零禁入路徑。

### 資安硬化與合規
- **WebCrypto 加密金庫 (`src/vault/`)**：`PBKDF2-SHA256`（600,000 次迭代）+ `AES-256-GCM`；支援 `NON_BACKUP_KEYS` / `SILENT_CHANGE_KEYS` 分層、`registerKeyPolicy` 動態策略註冊與 `{ silent: true }` 靜默寫入。
- **跨分頁 IPC 硬化**：一次性隨機 nonce 交握並以本地密文驗章，`rel="opener"` 僅限受信任內部跨頁連結；實作 `sessionOnlyKeys` 與 `sessionWrap` 分離（見 [SECURITY.md](SECURITY.md)）。
- **嚴格 CSP 與離線套件**：全部頁面套用 CSP 白名單與 `theme-init.bundle.js` 防閃白初始化，零外部 CDN 腳本；升級開發期打包工具 `esbuild` 至 `0.25.0`。
- **完整自動化測試**：納入 `tests/audit_privacy.mjs`、`tests/verify_updater.mjs`、`tests/verify_vault.mjs`、`tests/verify_engine.mjs`、`tests/verify_analysis_engine.mjs` 與 `tests/e2e_suite.mjs` 至 `npm test`。
- **開源授權合規**：根目錄維持純標準 Apache License 2.0 原文，補充 `NOTICE`、`THIRD_PARTY_LICENSES.md`（含 `@kurkle/color`、`fancy-canvas`、`modern-normalize`、Feather / Lucide Icons 歸屬）、`SECURITY.md` 與 `CONTRIBUTING.md`。
