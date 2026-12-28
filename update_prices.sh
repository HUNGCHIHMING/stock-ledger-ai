#!/usr/bin/env bash
set -u
cd "$(dirname "$0")" || exit 1

echo "=== 台股收盤價 / 即時價更新 (Linux) ==="
if command -v python3 >/dev/null 2>&1; then
  python3 "./update_prices.py" "$@"
elif command -v node >/dev/null 2>&1; then
  node -e '
const fs = require("fs");
(async () => {
  const prices = {}, liveSources = {};
  let watch = [{ Code: "2330", Market: "TWSE" }, { Code: "0050", Market: "TWSE" }];
  if (fs.existsSync("./prices.watchlist.local.json")) {
    try { const r = JSON.parse(fs.readFileSync("./prices.watchlist.local.json", "utf8")); if (Array.isArray(r) && r.length) watch = r; } catch (_) {}
  }
  try { for (const x of await (await fetch("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL")).json()) { const v = parseFloat(x.ClosingPrice); if (x.Code && v > 0) prices[String(x.Code).trim()] = v; } } catch (_) {}
  try { for (const x of await (await fetch("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes")).json()) { const v = parseFloat(x.Close); if (x.SecuritiesCompanyCode && v > 0) prices[String(x.SecuritiesCompanyCode).trim()] = v; } } catch (_) {}
  try {
    const syms = watch.map(w => `TWS:${w.Code}:STOCK`).join(",");
    const j = await (await fetch(`https://ws.api.cnyes.com/ws/api/v1/quote/quotes/${encodeURIComponent(syms)}`)).json();
    for (const row of (j && j.data) || []) { const c = String(row["0"] || "").split(":")[1]; const p = parseFloat(row["6"] || row["21"]); if (c && p > 0) { prices[c] = p; liveSources[c] = "鉅亨網"; } }
  } catch (_) {}
  fs.writeFileSync("./prices.json", JSON.stringify({ updatedAt: new Date().toISOString().slice(0,19).replace("T"," "), count: Object.keys(prices).length, liveCount: Object.keys(liveSources).length, liveSources, prices }, null, 2));
  console.log("已透過 Node 產出 prices.json（共 " + Object.keys(prices).length + " 檔）");
})();
  '
else
  echo "[錯誤] 請先安裝 Python 3 或 Node.js 後再執行。"
  exit 1
fi
