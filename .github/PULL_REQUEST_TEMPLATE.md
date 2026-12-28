## 變更摘要
簡述此 PR 解決的問題或新增的功能。

## 變更範圍
- [ ] UI / 樣式（已確認 `vendor/tailwind.min.css` 無缺 class 或已寫入 `styles.css`）
- [ ] `src/` 原始碼修改（已執行 `node build.mjs` 重新打包 `js/*.bundle.js`）
- [ ] 文件 / 授權同步（`README.md` / `THIRD_PARTY_LICENSES.md` / `src/guide/app.js`）
- [ ] CSP 白名單異動（已同步更新各 HTML 與資料來源清單）

## 驗證清單
- [ ] `node tests/audit_privacy.mjs` 通過
- [ ] `node tests/verify_updater.mjs` 通過
- [ ] `node tests/verify_vault.mjs` 通過
- [ ] `node tests/verify_engine.mjs` 通過
- [ ] `node tests/verify_analysis_engine.mjs` 通過
- [ ] `node tests/e2e_suite.mjs` 通過（若涉及介面或跨頁流程）
- [ ] 換行符符合規範（`.bat`/`.ps1` 為 CRLF；其餘為 LF）

> **資安提醒**：請確認此 PR **未包含**任何 `.vault.enc`、個人持股／交易資料、真實 API Key、本機絕對路徑或私有擴充內容。
