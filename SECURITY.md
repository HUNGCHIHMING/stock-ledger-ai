# 資安政策（Security Policy）

## 支援版本

| 版本 | 是否提供安全更新 |
| --- | --- |
| `1.x`（現行正式版） | 是 |
| `< 1.0` | 否 |

## 漏洞回報管道

若您發現任何安全弱點（例如 XSS、CSP 繞過、金庫加解密 flaws、跨分頁 IPC 問題或個資洩漏風險），請**不要**直接公開開立 Issue，請透過 GitHub 內建私密通報功能提交：

- **私密通報連結**：[GitHub Security Advisories（私密漏洞通報）](https://github.com/HUNGCHIHMING/stock-ledger-ai/security/advisories/new)
- **操作路徑**：前往本專案 **Security → Advisories → Report a vulnerability**

請盡可能附上重現步驟、瀏覽器版本、開啟方式（`file://` 或本機 `http://`）與影響範圍。收到後會盡速確認並回覆修補時程。

## 安全模型與已知設計權衡（1B 決策揭露）

1. **零後端與零遙測**
   - 本工具為純靜態 HTML，沒有自有後端伺服器、不植入任何分析追蹤碼或遙測回傳。
   - 所有敏感帳務、筆記與 API Key 皆在瀏覽器本機透過 WebCrypto（主密碼採 `PBKDF2-SHA256` 600,000 次迭代 + `AES-256-GCM`；緊急救援金鑰封裝採獨立 `PBKDF2-SHA256` 200,000 次迭代 + `AES-256-GCM` AAD 綁定）加密保存。
   - **金庫信封 `v: 3` 完整認證**：主信封 AAD（`additionalData`）完整涵蓋 `recovery.iter`、`recovery.salt`、`recovery.iv`、`recovery.wk` 與 `recovery.hint`，避免救援金鑰密文遭靜默竄改（向下相容讀取既有 `v: 1` / `v: 2` 舊信封）。
   - **解壓縮防 OOM 上限**：Gzip 解壓採 Stream Reader 逐塊累計位元組並限制上限 `64 MB`，防範異常高壓縮比備份檔耗盡分頁記憶體。
   - **匯出與外部 Token 遮罩**：CSV 匯出公式注入防禦涵蓋前導 `\n` 與 `|`；FinMind 錯誤訊息自動遮罩 Token，建置期 Node 抓取腳本改用 `Authorization: Bearer` Header 傳送。
   - **Clickjacking 防護**：啟動時檢測 `window.top !== window.self`，若遭外部 iframe 內嵌則顯示阻擋遮罩。

2. **Session 解鎖態與 `sessionStorage`（1B 決策揭露）**
   - `sessionOnlyKeys`（如記憶體級解鎖態金鑰）僅存放於當前分頁 JS 記憶體。
   - `sessionWrap`（用於免重輸密碼之包覆金鑰）會暫存於單分頁 `sessionStorage`，以支援同一分頁內透過 Dock 切頁與 `F5` 重新整理時維持解鎖狀態；關閉該分頁或瀏覽器後會自動清除。
   - 若於公用或共用電腦使用，請務必在離開前點擊「**立即上鎖**」並關閉分頁。

3. **`file://` 受信任子視窗 IPC 與獨立 Origin `http(s)://` 威脅模型**
   - 直接雙擊 `file://` 開啟時，為支援跨分頁免重輸密碼，子視窗會與 `window.opener` 進行一次性隨機 nonce 記憶體級交握；僅在受信任的同源／`file://` 關聯視窗下接受，並由接收端以本機密文實際 AES-GCM 解密驗章後才會解鎖。
   - 若使用者自行將靜態檔架設於 `http(s)://` 獨立 Origin，請確保啟用 HTTPS 並限制存取來源，避免與不信任的網頁共用同一 Origin（`localStorage` / `sessionStorage` 為 Origin 層級隔離）。
   - 嚴格 CSP 白名單已限制僅能載入本機腳本與樣式，並僅允許連線至清單內公開金融 API 與使用者自選 LLM 端點；禁止外部 CDN script / stylesheet。

4. **唯讀版本檢查與零自我覆寫原則**
   - `index.html` 與 `guide.html` 維持 `connect-src 'none'`（零外連）。
   - `stock.html` 與 `analysis.html` 僅額外放行 `https://api.github.com` 供唯讀查詢最新公開 Release 版號（12 小時快取 + `If-None-Match` ETag，不傳送任何帳務或本機識別資料）。
   - 所有更新下載連結強制白名單驗證（僅允許目標 Repo 的 `https://github.com/HUNGCHIHMING/stock-ledger-ai/releases` 路徑，由 `src/shared/version.js` 單一設定來源控制），且**絕不自動下載或覆寫本機程式碼**；更新一律由使用者先備份 `.vault.enc` 後手動下載 ZIP（可比對 `checksums.txt` SHA-256）覆蓋更新。

5. **金鑰與備份提醒**
   - 匯報 bug 或提交 PR 時，請勿附上真實 `.vault.enc`、緊急救援金鑰檔（`twstock_recovery_kit_*.txt`）、明文匯出備份／交易檔（JSON/CSV/TSV/XLSX/ODS/MD）、API Key 或截圖中的個人資產數字。

6. **線上互動示範版（GitHub Pages）安全隔離**
   - 線上示範版由 `build_demo_site.mjs` 獨立輸出至 `dist/demo-site/`，與正式離線 Release ZIP 完全分離。
   - 建置期強制將所有 Demo HTML 頁面的 CSP 收斂為 `connect-src 'none'`（零外連，含阻擋 loopback `127.0.0.1:11434` 與雲端 API），並於 `<html>` 標記 `data-demo="1"` 使主題初始化改讀 `sessionStorage`。
   - 示範版僅使用純分頁 `sessionStorage` 模擬金庫與公開／模擬示範資料，強制鎖定 API Key / FinMind Token 輸入、金庫管理密碼變更／救援金鑰／自動同步、`.vault.enc` 備份還原，並停用跨視窗 IPC，避免訪客誤寫 `localStorage`/`IndexedDB` 或誤填真實密碼／帳務。
   - 部署與 CI GitHub Actions 工作流程（`.github/workflows/pages.yml`、`ci.yml`）均將第三方 Action 釘選為完整 40 碼 Commit SHA。
