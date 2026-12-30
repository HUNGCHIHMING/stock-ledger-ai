# 第三方開源套件與公開資料來源授權清單

> 本清單與 `guide.html` 頁尾顯示內容保持一致。

## 一、本專案授權與聲明

- **授權條款**：[Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) — Copyright 2026 Alan (https://github.com/HUNGCHIHMING/stock-ledger-ai)（詳見根目錄 `LICENSE` 與 `NOTICE`）
- **AI 協助開發聲明**：由開發者主導架構設計、需求規格制定、功能審核與實測驗證，並由 AI 協助程式碼撰寫、重構最佳化與自動化測試建置。
- **金融與資安免責聲明**：本專案僅供個人投資帳務紀錄、技術指標計算與學習研究參考，不構成投資建議或買賣邀約；交易風險自負，請妥善保管主密碼與 `.vault.enc` 加密備份檔。

## 二、第三方開源套件

| 套件 | 版本 | 版權聲明 | 用途 | 授權條款 | 備註 |
| --- | --- | --- | --- | --- | --- |
| [Tailwind CSS](https://tailwindcss.com) (`vendor/tailwind.min.css`) | `v3.4.16` | Copyright (c) Tailwind Labs, Inc. | UI 樣式（預編譯離線檔，內嵌 modern-normalize） | MIT License | 執行期離線載入；內含 `modern-normalize`（MIT, Sindre Sorhus）；頁面內聯圖示採 Feather / Lucide Icons（MIT / ISC） |
| [Chart.js](https://www.chartjs.org) (`vendor/chart.umd.min.js`) | `v4.4.7` | Copyright (c) 2024 Chart.js Contributors | 淨值、股利、損益等統計圖表（內嵌 `@kurkle/color v0.3.2`） | MIT License | 執行期離線載入；內含 `@kurkle/color v0.3.2`（MIT, Copyright (c) 2023 Jukka Kurkela） |
| [TradingView Lightweight Charts™](https://www.tradingview.com/) (`vendor/lightweight-charts.standalone.production.js`) | `v4.2.1` | Copyright (c) 2024 TradingView, Inc. | K 線、均線、技術指標互動圖表（內嵌 `fancy-canvas v2.1.0`） | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) | 隨附 NOTICE 歸屬聲明與 `analysis.html` 預設圖表歸屬標誌；內含 `fancy-canvas v2.1.0`（MIT, TradingView, Inc.） |
| [SheetJS / `xlsx`](https://sheetjs.com) (`vendor/xlsx.full.min.js`) | `v0.20.3` | Copyright (C) 2013-present SheetJS LLC | 試算表 (`.xlsx` / `.xls` / `.numbers` / `.ods` / `.csv`) 匯入與匯出（CSV 含 UTF-8 BOM） | [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0) | `0.20.3` 離線載入，支援 Mac Numbers 單檔與 LibreOffice `.ods` 格式 |
| [esbuild](https://esbuild.github.io) (`devDependencies`，含 `@esbuild/*` 平台二進位) | `v0.25.0` | Copyright (c) 2020 Evan Wallace | 開發期 ESM 打包工具 | MIT License | 僅開發建置用，終端使用者無需安裝 |

## 三、公開網路資料與外部 API 來源

| 服務 / 網域 | 用途 | 授權 / 使用提醒 |
| --- | --- | --- |
| 臺灣證券交易所 TWSE (`openapi.twse.com.tw` / `www.twse.com.tw` / `mis.twse.com.tw`) | 上市即時／盤後行情、收盤價、三大法人等 | 依臺灣證券交易所公開資料使用規範，僅供個人非商業研究與查閱；請控制請求頻率 |
| 證券櫃檯買賣中心 TPEX (`www.tpex.org.tw`) | 上櫃盤後行情與籌碼資料 | 依櫃買中心公開資訊使用規範，僅供個人非商業研究 |
| FinMind API (`api.finmindtrade.com`) | 台股歷史日 K、月營收、季報、除權息、法人、融資融券、大盤資料、`USStockPrice`（美股主要指數／TSM ADR）與 `TaiwanStockNews`（個股新聞） | 需遵循 FinMind 官方服務條款與呼叫限額；使用者可自備免費／付費 Token（加密存於本機金庫） |
| Yahoo Finance (`query1.finance.yahoo.com`) | 備援 OHLCV / 報價（歷史 K 線／美股指數／收盤價備援） | 非官方公開介面，可能隨時變動或限流，僅作個人研究備援 |
| 鉅亨網 Cnyes (`ess.api.cnyes.com` / `ws.api.cnyes.com`) | 股價備援與財經新聞資訊 | 依鉅亨網使用條款，僅供個人即時查閱，禁止商業轉載 |
| Google 新聞搜尋外連（不直接抓 RSS） | 個股／大盤新聞搜尋外連（點擊另開原站搜尋頁） | 僅提供外部搜尋連結，不直接抓取 RSS；新聞版權歸各媒體所有 |
| 玩股網 WantGoo (`www.wantgoo.com`) / MoneyDJ 理財網 (`www.moneydj.com`)（純外部連結） | ETF 成分股查閱外連（於帳務頁點擊另開原站，以玩股網為主、MoneyDJ 為備援，供手動複製貼上設定集中度穿透） | 僅提供外部網頁連結，不發送背景請求亦不放寬 CSP；資料版權與正確性以原站及各投信官方公告為準 |
| Google Gemini API (`generativelanguage.googleapis.com`) | 使用者自帶 API Key 之 AI 分析 | 需遵守 Google Gemini API 條款；免費方案額度極低，容易達到速率上限 |
| OpenAI API (`api.openai.com`) | 使用者自帶 API Key 之 AI 分析 | 需遵守 OpenAI API 條款；依個人帳務計費 |
| Anthropic API (`api.anthropic.com`) | 使用者自帶 API Key 之 AI 分析 | 需遵守 Anthropic API 條款；依個人帳務計費 |
| Ollama 本機服務 (`http://localhost:11434` / `127.0.0.1:11434`) | 使用者本機執行之開源 LLM | 資料完全不離開本機；模型授權依各模型官方條款 |
| GitHub Releases API（唯讀版本檢查，`api.github.com`） | 唯讀查詢公開最新版本號與 Release 下載連結（僅於功能頁執行，每 12 小時快取 + ETag） | 僅讀取公開發行中繼資料，不傳送任何帳務或本機識別資料，絕不自動下載或覆寫本機檔案 |

> 本工具無任何自有後端伺服器，也不使用任何第三方 CORS 代理轉發敏感資料。所有個人帳務、金鑰與備註僅加密存放於使用者本機瀏覽器與個人備份檔中。

## 四、TradingView Lightweight Charts NOTICE 歸屬聲明

```text
TradingView Lightweight Charts™
Copyright (c) 2024 TradingView, Inc. https://www.tradingview.com/

This product includes software developed at TradingView, Inc.
(https://www.tradingview.com/).

Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at

    https://www.apache.org/licenses/LICENSE-2.0
```

> `analysis.html` 依 TradingView Lightweight Charts 預設值保留圖表內建 `attributionLogo`（點擊連結至 `https://www.tradingview.com/`），未加以隱藏或移除。

## 五、第三方開源套件授權條款全文

### MIT License（適用於 Tailwind CSS、Chart.js、esbuild 及內嵌子套件與圖示）

```text
MIT License

Copyright (c) Tailwind Labs, Inc. (Tailwind CSS v3.4.16)
Copyright (c) Sindre Sorhus (modern-normalize, embedded in Tailwind CSS)
Copyright (c) 2024 Chart.js Contributors (Chart.js v4.4.7)
Copyright (c) 2023 Jukka Kurkela (@kurkle/color v0.3.2, embedded in Chart.js)
Copyright (c) TradingView, Inc. (fancy-canvas v2.1.0, embedded in Lightweight Charts)
Copyright (c) 2020 Evan Wallace (esbuild v0.25.0)
Copyright (c) Cole Bemis / Lucide Contributors (Feather / Lucide Icons, MIT / ISC)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### Apache License, Version 2.0（適用於 TradingView Lightweight Charts™、SheetJS / `xlsx`）

```text
                                 Apache License
                           Version 2.0, January 2004
                        http://www.apache.org/licenses/

   TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION

   1. Definitions.

      "License" shall mean the terms and conditions for use, reproduction,
      and distribution as defined by Sections 1 through 9 of this document.

      "Licensor" shall mean the copyright owner or entity authorized by
      the copyright owner that is granting the License.

      "Legal Entity" shall mean the union of the acting entity and all
      other entities that control, are controlled by, or are under common
      control with that entity. For the purposes of this definition,
      "control" means (i) the power, direct or indirect, to cause the
      direction or management of such entity, whether by contract or
      otherwise, or (ii) ownership of fifty percent (50%) or more of the
      outstanding shares, or (iii) beneficial ownership of such entity.

      "You" (or "Your") shall mean an individual or Legal Entity
      exercising permissions granted by this License.

      "Source" form shall mean the preferred form for making modifications,
      including but not limited to software source code, documentation
      source, and configuration files.

      "Object" form shall mean any form resulting from mechanical
      transformation or translation of a Source form, including but
      not limited to compiled object code, generated documentation,
      and conversions to other media types.

      "Work" shall mean the work of authorship, whether in Source or
      Object form, made available under the License, as indicated by a
      copyright notice that is included in or attached to the work
      (an example is provided in the Appendix below).

      "Derivative Works" shall mean any work, whether in Source or Object
      form, that is based on (or derived from) the Work and for which the
      editorial revisions, annotations, elaborations, or other modifications
      represent, as a whole, an original work of authorship. For the purposes
      of this License, Derivative Works shall not include works that remain
      separable from, or merely link (or bind by name) to the interfaces of,
      the Work and Derivative Works thereof.

      "Contribution" shall mean any work of authorship, including
      the original version of the Work and any modifications or additions
      to that Work or Derivative Works thereof, that is intentionally
      submitted to Licensor for inclusion in the Work by the copyright owner
      or by an individual or Legal Entity authorized to submit on behalf of
      the copyright owner. For the purposes of this definition, "submitted"
      means any form of electronic, verbal, or written communication sent
      to the Licensor or its representatives, including but not limited to
      communication on electronic mailing lists, source code control systems,
      and issue tracking systems that are managed by, or on behalf of, the
      Licensor for the purpose of discussing and improving the Work, but
      excluding communication that is conspicuously marked or otherwise
      designated in writing by the copyright owner as "Not a Contribution."

      "Contributor" shall mean Licensor and any individual or Legal Entity
      on behalf of whom a Contribution has been received by Licensor and
      subsequently incorporated within the Work.

   2. Grant of Copyright License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      copyright license to reproduce, prepare Derivative Works of,
      publicly display, publicly perform, sublicense, and distribute the
      Work and such Derivative Works in Source or Object form.

   3. Grant of Patent License. Subject to the terms and conditions of
      this License, each Contributor hereby grants to You a perpetual,
      worldwide, non-exclusive, no-charge, royalty-free, irrevocable
      (except as stated in this section) patent license to make, have made,
      use, offer to sell, sell, import, and otherwise transfer the Work,
      where such license applies only to those patent claims licensable
      by such Contributor that are necessarily infringed by their
      Contribution(s) alone or by combination of their Contribution(s)
      with the Work to which such Contribution(s) was submitted. If You
      institute patent litigation against any entity (including a
      cross-claim or counterclaim in a lawsuit) alleging that the Work
      or a Contribution incorporated within the Work constitutes direct
      or contributory patent infringement, then any patent licenses
      granted to You under this License for that Work shall terminate
      as of the date such litigation is filed.

   4. Redistribution. You may reproduce and distribute copies of the
      Work or Derivative Works thereof in any medium, with or without
      modifications, and in Source or Object form, provided that You
      meet the following conditions:

      (a) You must give any other recipients of the Work or
          Derivative Works a copy of this License; and

      (b) You must cause any modified files to carry prominent notices
          stating that You changed the files; and

      (c) You must retain, in the Source form of any Derivative Works
          that You distribute, all copyright, patent, trademark, and
          attribution notices from the Source form of the Work,
          excluding those notices that do not pertain to any part of
          the Derivative Works; and

      (d) If the Work includes a "NOTICE" text file as part of its
          distribution, then any Derivative Works that You distribute must
          include a readable copy of the attribution notices contained
          within such NOTICE file, excluding those notices that do not
          pertain to any part of the Derivative Works, in at least one
          of the following places: within a NOTICE text file distributed
          as part of the Derivative Works; within the Source form or
          documentation, if provided along with the Derivative Works; or,
          within a display generated by the Derivative Works, if and
          wherever such third-party notices normally appear. The contents
          of the NOTICE file are for informational purposes only and
          do not modify the License. You may add Your own attribution
          notices within Derivative Works that You distribute, alongside
          or as an addendum to the NOTICE text from the Work, provided
          that such additional attribution notices cannot be construed
          as modifying the License.

      You may add Your own copyright statement to Your modifications and
      may provide additional or different license terms and conditions
      for use, reproduction, or distribution of Your modifications, or
      for any such Derivative Works as a whole, provided Your use,
      reproduction, and distribution of the Work otherwise complies with
      the conditions stated in this License.

   5. Submission of Contributions. Unless You explicitly state otherwise,
      any Contribution intentionally submitted for inclusion in the Work
      by You to the Licensor shall be under the terms and conditions of
      this License, without any additional terms or conditions.
      Notwithstanding the above, nothing herein shall supersede or modify
      the terms of any separate license agreement you may have executed
      with Licensor regarding such Contributions.

   6. Trademarks. This License does not grant permission to use the trade
      names, trademarks, service marks, or product names of the Licensor,
      except as required for reasonable and customary use in describing the
      origin of the Work and reproducing the content of the NOTICE file.

   7. Disclaimer of Warranty. Unless required by applicable law or
      agreed to in writing, Licensor provides the Work (and each
      Contributor provides its Contributions) on an "AS IS" BASIS,
      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or
      implied, including, without limitation, any warranties or conditions
      of TITLE, NON-INFRINGEMENT, MERCHANTABILITY, or FITNESS FOR A
      PARTICULAR PURPOSE. You are solely responsible for determining the
      appropriateness of using or redistributing the Work and assume any
      risks associated with Your exercise of permissions under this License.

   8. Limitation of Liability. In no event and under no legal theory,
      whether in tort (including negligence), contract, or otherwise,
      unless required by applicable law (such as deliberate and grossly
      negligent acts) or agreed to in writing, shall any Contributor be
      liable to You for damages, including any direct, indirect, special,
      incidental, or consequential damages of any character arising as a
      result of this License or out of the use or inability to use the
      Work (including but not limited to damages for loss of goodwill,
      work stoppage, computer failure or malfunction, or any and all
      other commercial damages or losses), even if such Contributor
      has been advised of the possibility of such damages.

   9. Accepting Warranty or Additional Liability. While redistributing
      the Work or Derivative Works thereof, You may choose to offer,
      and charge a fee for, acceptance of support, warranty, indemnity,
      or other liability obligations and/or rights consistent with this
      License. However, in accepting such obligations, You may act only
      on Your own behalf and on Your sole responsibility, not on behalf
      of any other Contributor, and only if You agree to indemnify,
      defend, and hold each Contributor harmless for any liability
      incurred by, or claims asserted against, such Contributor by reason
      of your accepting any such warranty or additional liability.

   END OF TERMS AND CONDITIONS

   APPENDIX: How to apply the Apache License to your work.

      To apply the Apache License to your work, attach the following
      boilerplate notice, with the fields enclosed by brackets "[]"
      replaced with your own identifying information. (Don't include
      the brackets!)  The text should be enclosed in the appropriate
      comment syntax for the file format. We also recommend that a
      file or class name and description of purpose be included on the
      same "printed page" as the copyright notice for easier
      identification within third-party archives.

   Copyright [yyyy] [name of copyright owner]

   Licensed under the Apache License, Version 2.0 (the "License");
   you may not use this file except in compliance with the License.
   You may obtain a copy of the License at

       http://www.apache.org/licenses/LICENSE-2.0

   Unless required by applicable law or agreed to in writing, software
   distributed under the License is distributed on an "AS IS" BASIS,
   WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
   See the License for the specific language governing permissions and
   limitations under the License.
```
