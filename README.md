<div align="center">

# <img src="docs/images/logo.svg" alt="stock-ledger-ai" width="36" height="36" align="absmiddle" /> stock-ledger-ai

**免安裝、雙擊就能用的台股記帳與 AI 看盤工作台**

把你的持股紀錄、資產曲線、研究筆記與 K 線分析放在同一個本機網頁裡。  
**沒有伺服器、不用註冊帳號**，所有資料與金鑰都只存在你自己的電腦裡，並用主密碼加密保護。

<p>
  <a href="CHANGELOG.md"><img alt="版本" src="https://img.shields.io/badge/版本-v1.2.0-2563eb?style=flat-square" /></a>
  <a href="LICENSE"><img alt="授權" src="https://img.shields.io/badge/授權-Apache--2.0-16a34a?style=flat-square" /></a>
  <a href="#快速開始"><img alt="安裝" src="https://img.shields.io/badge/安裝-免安裝%20雙擊即用-f59e0b?style=flat-square" /></a>
  <a href="#資料安全嗎"><img alt="隱私" src="https://img.shields.io/badge/隱私-資料只留本機-7c3aed?style=flat-square" /></a>
</p>

[開發初衷](#-開發初衷) · [核心功能](#-核心功能) · [頁面導覽](#-主要頁面) · [AI 三種用法](#-ai-看盤有三種用法) · [線上示範](#-線上互動示範免下載試用) · [快速開始](#-快速開始) · [備份與匯出](#-備份匯出與更新) · [信任邊界](#-信任邊界與已知限制) · [常見問題](#-常見問題)

<br />

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/preview-dark.png" />
  <source media="(prefers-color-scheme: light)" srcset="docs/images/preview-light.png" />
  <img alt="stock-ledger-ai 畫面預覽" src="docs/images/preview-dark.png" width="100%" />
</picture>

</div>

---

## 💡 開發初衷

很多人都有日常記帳的習慣，但往往忽略了為「股票買賣」留下完整的紀錄，時間一長，根本不知道資產到底經歷了哪些變化。過去我習慣用 Excel 手動記錄每一筆交易，但維護繁瑣，也很難一眼掌握整體資產與個股損益。

透過 AI 協作開發，我打造出一套視覺化的看盤與記帳看板，並引入 AI 分析功能，協助自己梳理投資脈絡、釐清操作方向。

這是一個「免安裝、沒有作者伺服器、帳務不傳給作者」的純本機工具（查股價、呼叫自備金鑰 AI、唯讀檢查新版時才會直接連線至對應公開服務），希望能分享給同樣在台股市場努力的投資朋友，讓管理資產與覆盤交易變得更輕鬆安心。

---

## ✨ 核心功能

| 模組 | 幫你解決什麼事 |
| :--- | :--- |
| **📊 持股記帳總管** | 支援現股買賣、融資融券、多筆借貸還款、當沖、除權息（含漏登推算）、ETF 成分股穿透曝險與資金進出紀錄；依最新法規支援債券 ETF／公司債／金融債免徵證交稅至 `2036/12/31` 及主動式債券 ETF `2027/1/1` 起免稅（槓反 ETF 不適用）；持股總表內建表尾 `<tfoot>` 小計與「目標價與趨勢」短／中／長切換。 |
| **📈 互動 K 線與技術圖表** | 支援 1 個月到全歷史區間切換、均線與常用技術指標、以及除權息價格還原檢視，看盤免切來切去。 |
| **🤖 免金鑰也能看的分析** | 技術面、財報（ETF 自動略過）、基本面展望與大盤戰情室，一次產出「短期／中期／長期」三期趨勢與量化指標判讀，打開就能自動產生快速重點整理，想更深入再接自己的 AI 帳號。 |
| **📝 研究筆記與自選清單** | 幫每檔股票記下短／中／長目標價、停損價、投資論點、催化劑與風險提醒；目標價與三期多空燈號自動同步至帳務頁並只顯示目前採用來源（點開可切換來源與週期並檢視算式）。 |
| **📂 跨平台匯入與匯出** | 支援 Excel、Numbers、LibreOffice、CSV、TSV、JSON 批次匯入，內建「📥 下載範例範本」互動視窗，自動略過重複交易；也能匯出成 Markdown 放進 Obsidian / Notion。 |
| **🧭 頁內引導與聚光燈導覽** | 內建「`ⓘ 引導`（代入當下真實數字算式）」與「`🎯 導覽`（跨分頁聚光燈教學，涵蓋底部設定選單）」，搭配 `guide.html` 6 張編號介面圖解，新手也能快速上手。 |
| **🔒 本機加密、隨時帶走** | 所有敏感資料與金鑰都以主密碼加密保存；內建「緊急救援金鑰」，忘了主密碼也能無損救回資料。 |

---

## 🗂 主要頁面

| 頁面 | 定位 | 裡面有什麼 |
| :--- | :--- | :--- |
| `index.html` | 首頁入口 | 建立／解鎖／上鎖主密碼、查看版本資訊、一鍵切換各功能頁 |
| `stock.html` | 持股帳務 | 交易紀錄、當沖、配息、歷史資產曲線、連續月份股利與損益趨勢圖、批次匯入匯出 |
| `analysis.html` | AI 看盤 | K 線圖、免金鑰快速診斷、雲端或本機 AI 分析、網頁版 AI 貼回視窗 |
| `guide.html` | 使用說明 | 6 張編號介面圖解（點擊可放大）、新手圖文步驟、備份格式對照、第三方套件與公開資料來源清單 |

| 持股帳務 (`stock.html`) | AI 看盤 (`analysis.html`) |
| :---: | :---: |
| ![持股帳務畫面](docs/images/stock.png) | ![AI 看盤畫面](docs/images/analysis.png) |

---

## 🤖 AI 看盤有三種用法

不需要一開始就付費買金鑰，可以照自己的習慣挑：

1. **完全免金鑰 · 內建快速診斷**  
   更新股價、手動重抓或把股票加入自選時，瀏覽器會直接根據技術指標與財報規則產生重點整理，不會覆蓋你原本的手寫筆記。
2. **完全免金鑰 · 網頁版 AI 貼回**  
   一鍵複製系統幫你整理好的股票資料提問，貼到你平常在用的免費網頁版 AI，再把回答貼回來解析存檔。
3. **自備金鑰 · 直接連線 AI**  
   支援填入自己的 Google Gemini、OpenAI、Anthropic 金鑰，或連線自己電腦跑的 Ollama 模型；金鑰只加密存在你的電腦裡，不會經過任何中介伺服器。

---

## 🌐 線上互動示範（免下載試用）

想先體驗完整介面與操作流程，可直接瀏覽 **[線上互動示範站（GitHub Pages）](https://hungchihming.github.io/stock-ledger-ai/)**：

- **獨立建置、正式版純淨**：示範版由 `build_demo_site.mjs` 獨立打包至 `dist/demo-site/`，正式離線 Release ZIP **完全不含**任何示範模擬程式。
- **真實歷史快照＋平滑模擬延伸**：台股開盤日盤後由 GitHub Actions 自動更新公開台股歷史收盤快照並建置部署（不產生任何 git commit），超過快照日或來源暫時無法連線時，自動由前端確定性引擎平滑延伸。
- **全面安全隔離與零外連 CSP**：示範版所有頁面強制收斂為 `connect-src 'none'`，鎖定 API Key / Token、密碼變更、救援金鑰、自動同步與備份還原，且絕不寫入 `localStorage` / `IndexedDB`。

---

## 🚀 快速開始

1. 前往 [GitHub Releases 最新版頁面](https://github.com/HUNGCHIHMING/stock-ledger-ai/releases/latest) 下載壓縮檔（`stock-ledger-ai-v*.zip`）並解壓縮（內含 `example/` 範例檔可直接試用）。
2. **雙擊 `index.html`** 用瀏覽器打開。
3. 看完第一次開啟的三點提醒後，設定一組**至少 8 碼的主密碼**。
4. **立刻把「緊急救援金鑰」抄好收著**，忘記主密碼時全靠它救回資料。
5. （推薦）用 Chrome、Edge 或 Brave 的話，到「設定 → 備份 / 匯出」打開**自動同步備份**，把 `.vault.enc` 存在你平常會同步的資料夾（如雲端硬碟或 NAS）。

---

## 🔒 資料安全嗎？

```mermaid
flowchart LR
  A[你的電腦] --> B[用主密碼加密保存]
  B --> C[加密備份檔 .vault.enc]
  A -. 查股價 / 問 AI / 檢查新版 .-> D[公開服務]
```

- **沒有後端伺服器**：你的持股、成交紀錄、研究筆記與金鑰不會傳給我們。
- **首頁與說明頁完全不連外網**：只有進入「持股帳務」或「AI 看盤」頁查股價、呼叫 AI 或確認新版時，才會直接連到對應的公開服務。
- **一鍵上鎖**：點任一頁面的「立即上鎖」會清除暫存密碼，已打開的其他相關分頁也會一起鎖起來。
- **忘記密碼有救**：建立金庫時會給你一組 `TWST-...` 開頭的緊急救援金鑰，靠它就能重設主密碼且不掉任何資料。

---

## 💾 備份、匯出與更新

### 加密備份 vs. 一般檔案匯出

| 比較項目 | 加密備份（`.vault.enc`） | 一般匯出（Excel / CSV / JSON 等） |
| :--- | :--- | :--- |
| **有沒有加密** | 有，需要主密碼或救援金鑰才能打開，可放心放雲端 | 沒有，屬於明文檔案，請避免公開上傳 |
| **包含金鑰嗎** | 包含全部 API 金鑰與金庫設定 | **不含** API 金鑰與金庫設定 |
| **適合用途** | 日常自動備份、換電腦搬家、更新前封存 | 用試算表自己看、放筆記軟體歸檔、資料交換 |

<details>
<summary><b>展開：6 種明文匯出格式一覽</b></summary>

| 格式 | 適合情境 | 能不能匯回系統 |
| :--- | :--- | :--- |
| `JSON (.json)` | 完整資料結構備份（不含金鑰） | 可於「還原備份」比對合併或覆蓋 |
| `Excel (.xlsx)` | Microsoft Excel / Google Sheets（可選個股分頁） | 筆記與自選走「還原備份」，交易走「批次匯入」 |
| `ODS (.ods)` | macOS Numbers / LibreOffice 跨系統使用 | 同 `.xlsx` |
| `交易 CSV` | 標準交易明細，中文開檔不亂碼 | 至持股頁「批次匯入」，會自動跳過重複交易 |
| `研究筆記 CSV` | 個股目標價、停損價、論點、風險等紀錄 | 至「還原備份」預覽差異後匯回 |
| `Markdown (.md)` | 放進 Obsidian / Notion 閱讀歸檔 | 唯讀，不提供匯回 |

</details>

<details>
<summary><b>展開：手動更新收盤價腳本（不想在瀏覽器抓價時）</b></summary>

執行後會在資料夾產生 `prices.json`，到 `stock.html` 匯入即可離線更新：

- **Windows**：雙擊 `update_prices.bat`
- **macOS**：雙擊 `update_prices.command`
- **Linux**：執行 `./update_prices.sh`
- **通用**：`python3 update_prices.py`

</details>

<details>
<summary><b>展開：如何安全更新到新版？</b></summary>

工具只會提醒你有新版，**不會自動改動你電腦裡的檔案**，更新只要兩步：

1. 先下載一份 `.vault.enc` 加密備份（確認主密碼與救援金鑰都在手邊）。
2. 前往 [GitHub Releases 最新版頁面](https://github.com/HUNGCHIHMING/stock-ledger-ai/releases/latest) 下載新版壓縮檔，解壓後打開裡面的 `stock-ledger-ai` 資料夾，**全選裡面的檔案覆蓋原本的資料夾**（注意不要變成多一層 `stock-ledger-ai/stock-ledger-ai/`），原本電腦裡的資料就會直接保留。

</details>

---

## 🛡️ 信任邊界與已知限制

| 面向 | 系統口徑與已知限制 | 使用與核對責任 |
| :--- | :--- | :--- |
| **帳務與計算邊界** | 融資應計利息統一依「先進先出（FIFO）批次 × 實際動用本金 × 天數 ÷ 365」估算，**不隨 AVG／FIFO 成本法切換而變動**；除權息推算與還原圖表為公開資料試算，無法自動覆蓋所有減資、分割、券商指定沖銷批次或 T+2 交割計息差。 | 若多筆融資指定沖銷特定批次、跨年利率變動，或遇除權息／減資／股票分割，請以券商對帳單與股利通知書為準人工核對。 |
| **備份與資安責任** | 本機加密架構（PBKDF2-SHA256 + AES-256-GCM），**沒有作者伺服器、帳務不傳給作者**，也無後端可協助找回密碼。**Chrome / Edge / Brave** 支援自動覆寫 `.vault.enc`；**Safari / Firefox** 改採手動一鍵下載 `.vault.enc`（加密強度一致）。另解鎖期間 `sessionWrap` 暫存於 `sessionStorage`，且 `plugins/local.bundle.js` 與 `data.local.js` 以同源權限執行。 | **主密碼**、**緊急救援金鑰（`TWST-...`）**與 **`.vault.enc`** 由使用者自行保存，三者皆遺失無法復原；**請勿放入來路不明的 plugin 或腳本，解鎖狀態下同源腳本可讀取帳務**；明文匯出檔請避免公開上傳。 |
| **AI 分析定位** | 免金鑰快速診斷、網頁 AI 貼回與自備金鑰雲端／Ollama 分析皆為輔助整理，可能含行情時間差或模型推論誤差。 | 僅供研究整理與覆盤參考，**不構成投資建議、買賣邀約或漲跌預測**；投資風險由使用者自行承擔。 |

---

## ❓ 常見問題

<details>
<summary><b>一定要用 Chrome 嗎？Safari 或 Firefox 可以嗎？</b></summary>

都可以正常記帳、看盤和加密備份。唯一的差別是 **Chrome / Edge / Brave** 支援直接覆寫檔案，可以開「自動同步備份」；**Firefox / Safari** 會改用「一鍵下載 `.vault.enc`」，安全等級完全一樣。

</details>

<details>
<summary><b>我完全沒有買 AI 的 API 金鑰，也能用嗎？</b></summary>

可以。你可以用內建的免金鑰快速診斷，或是用「網頁版 AI 貼回」功能，把系統整理好的資料貼到免費網頁版 AI 問完再貼回來存檔。

</details>

<details>
<summary><b>換電腦或重裝瀏覽器怎麼搬資料？</b></summary>

把 `.vault.enc` 加密備份檔複製到新電腦，雙擊打開新版 `index.html`，匯入該檔案並輸入主密碼（或救援金鑰），所有持股、筆記、自選清單與金鑰就會完整回來。

</details>

---

## 🛠 給開發者

<details>
<summary><b>展開：開發、打包與測試指令</b></summary>

```bash
npm install               # Windows PowerShell 若被阻擋請改用 npm.cmd
node build.mjs            # 打包原始碼（支援 --watch）
npm run build:demo        # 打包獨立線上互動示範版（輸出至 dist/demo-site/）
npm run demo:fetch-real   # 抓取公開台股歷史快照供本機示範建置使用（不進 Git）
npm run guide:shots       # 自動化重產 6 張編號介面圖解（docs/images/guide/*.webp）
npm test                  # 執行隱私稽核、示範版、引導導覽、金庫、引擎與 E2E 測試
npm run package:release   # 產出發布用壓縮檔與 SHA-256 驗證檔
```

</details>

<details>
<summary><b>展開：專案目錄結構</b></summary>

```text
stock-ledger-ai/
├── index.html / stock.html / analysis.html / guide.html       # 主要頁面（雙擊即開）
├── styles.css                                                 # 全站自訂樣式與深淺色主題
├── js/                                                        # 打包後腳本（零安裝直接執行）
├── vendor/                                                    # 離線第三方套件（Tailwind / Chart.js / Lightweight Charts / SheetJS）
├── example/                                                   # 7 種格式批次匯入範本、10 年測試範例與欄位說明（README.md）
├── data.example.js                                            # 範例持股初始資料結構
├── update_prices.{bat,ps1,sh,command,py}                      # 跨平台離線更新收盤價腳本
├── src/                                                       # 開發用 ESM 原始碼
│   ├── shared/      # 版本、常數、格式化、介面偏好、唯讀新版檢查、共用金鑰視窗、頁內引導與導覽
│   ├── vault/       # WebCrypto 加密金庫、儲存降級、跨分頁續用與自動備份
│   ├── dock/        # 全站底部導覽列、設定視窗與多格式匯出／還原
│   ├── entry/       # 入口頁（index.html）
│   ├── guide/       # 新手指引與授權資料來源頁（guide.html）
│   ├── portfolio/   # 持股帳務引擎、XIRR、淨值重建、除權息推算、ETF 穿透與圖表
│   ├── data/        # TWSE / TPEX / FinMind / Yahoo / 鉅亨網資料抓取與本機橋接
│   ├── indicators/  # 技術指標（SMA / EMA / BB / MACD / KD / RSI）、快速診斷與多週期趨勢（短／中／長期）
│   ├── ai/          # 多供應商 LLM、動態模型篩選與免金鑰本機規則診斷
│   ├── analysis/    # 個股／大盤 K 線看盤、多供應商快取與網頁 AI 貼回視窗
│   └── demo/        # 獨立線上互動示範模式（僅 build_demo_site.mjs 打包，不進正式 ZIP）
├── scripts/                                                   # 真實示範快照抓取與自動化介面圖解截圖腳本
├── tests/                                                     # 隱私稽核、單元測試、示範／導覽驗證與 Chrome E2E 測試
├── build.mjs / build_demo_site.mjs / package_release.mjs      # esbuild 打包、獨立示範站與 Release ZIP 產出腳本
├── docs/images/                                               # 品牌 Logo、介面預覽圖與 guide/ 6 張編號介面圖解
├── README.md / CHANGELOG.md / SECURITY.md / CONTRIBUTING.md   # 專案說明、更新紀錄、資安政策與貢獻指南
├── LICENSE / NOTICE / THIRD_PARTY_LICENSES.md                 # Apache 2.0 授權、歸屬免責聲明與第三方套件／資料來源清單
└── .github/                                                   # GitHub Actions CI / Pages 部署與 Issue / PR 範本
```

</details>

---

## 📄 授權與聲明

- **授權**：Apache License 2.0 — Copyright 2026 Alan · [LICENSE](LICENSE) · [NOTICE](NOTICE) · [第三方套件與資料來源](THIRD_PARTY_LICENSES.md)
- **相關文件**：[資安政策](SECURITY.md) · [更新紀錄](CHANGELOG.md) · [貢獻方式](CONTRIBUTING.md)
- **開發聲明**：由開發者主導架構設計、需求審核與實測驗證，並由 AI 協助程式碼撰寫、重構與自動化測試建置。
- **免責聲明**：本工具僅供個人投資記帳、圖表整理與學習研究參考，不構成任何投資建議；交易風險請自負，並妥善保管主密碼、救援金鑰與 `.vault.enc` 備份檔。
