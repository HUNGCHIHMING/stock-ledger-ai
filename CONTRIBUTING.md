# 貢獻指南（Contributing Guide）

感謝您對 `stock-ledger-ai` 的關注與貢獻！本專案採用 **Apache License 2.0** 授權。

## 開發流程

1. 所有修改請回到 `src/` 原始碼（ES Modules），**禁止直接手改 `js/*.bundle.js`**。
2. 執行打包重建 bundle：
   ```bash
   node build.mjs
   ```
   （Windows PowerShell 若阻擋 `npm.ps1`，請改用 `npm.cmd` 或直接執行 `node`。）
3. 執行對應測試，確保全部通過：
   ```bash
   npm test   # 含 audit_privacy、verify_updater、verify_vault、verify_engine、verify_analysis_engine、verify_demo、verify_guide_tour、e2e_suite
   ```
4. 其他常用開發腳本：
   ```bash
   npm run build:demo        # 打包獨立線上互動示範版至 dist/demo-site/（不影響正式離線 ZIP）
   npm run demo:fetch-real   # 抓取公開台股歷史快照供本機示範建置（輸出不進 Git）
   npm run guide:shots       # 重產 docs/images/guide/*.webp 6 張編號介面圖解
   ```

## 檔案與格式規範

- **換行符**：
  - `.bat` / `.ps1`：強制 **CRLF**
  - `.command` / `.sh` / `.py` / `.js` / `.mjs` / `.json` / `.html` / `.css` / `.md`：強制 **LF**
- **跨平台路徑**：Node 腳本請統一使用 `fileURLToPath`、`path.join`、`path.resolve`，勿寫死磁碟機代號或反斜線。
- **Tailwind CSS**：專案使用預編譯離線版 `vendor/tailwind.min.css`（無 JIT）；新增樣式前先確認 class 是否存在，不存在請寫在 `styles.css`。
- **CSP 與離線原則**：禁止新增外部 CDN script / stylesheet；若需新增外部 API 網域，請同步更新對應 HTML 的 `Content-Security-Policy` `connect-src`、`THIRD_PARTY_LICENSES.md` 與 `src/guide/app.js`。

## 零個資與零金鑰紅線

提交 Issue 或 Pull Request 前，請確認內容**絕對不包含**：

- 任何 `.vault.enc` 加密備份檔
- 個人持股資料、真實交易紀錄、券商帳號或資產截圖
- 真實 API Key / Token 或本機絕對路徑

## 授權與貢獻條款

當您提交 Pull Request 至本專案，即表示您同意依據本專案的 [Apache License 2.0](LICENSE) 第 5 條條款，將您的貢獻以相同授權釋出。
