#!/usr/bin/env bash
set -u
cd "$(dirname "$0")" || exit 1

has_real_python3() {
  local py_bin
  py_bin="$(command -v python3 2>/dev/null || true)"
  if [ -z "$py_bin" ]; then
    return 1
  fi
  if [ "$(uname -s)" = "Darwin" ] && [ "$py_bin" = "/usr/bin/python3" ]; then
    if ! xcode-select -p >/dev/null 2>&1; then
      return 1
    fi
  fi
  return 0
}

echo "=== 台股收盤價 / 即時價跨平台更新 (macOS / Linux) ==="
if has_real_python3; then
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
elif [ "$(uname -s)" = "Darwin" ] && [ -x "/usr/bin/osascript" ]; then
  echo "未偵測到 Python3 / Node，改用 macOS 內建 curl + osascript 備援抓價..."
  /usr/bin/osascript -l JavaScript <<'JXA_EOF'
ObjC.import('Foundation');
function fetchJson(url) {
  var task = $.NSTask.alloc.init;
  task.launchPath = '/usr/bin/curl';
  task.arguments = ['-fsSL', '--max-time', '12', url];
  var pipe = $.NSPipe.pipe;
  task.standardOutput = pipe;
  task.launch;
  var data = pipe.fileHandleForReading.readDataToEndOfFile;
  task.waitUntilExit;
  if (task.terminationStatus !== 0) return null;
  var str = ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding));
  return JSON.parse(str);
}
var prices = {}, liveSources = {}, watch = [{Code:'2330'},{Code:'0050'}];
try {
  var fm = $.NSFileManager.defaultManager;
  if (fm.fileExistsAtPath('./prices.watchlist.local.json')) {
    var wd = $.NSString.stringWithContentsOfFileEncodingError('./prices.watchlist.local.json', $.NSUTF8StringEncoding, null);
    var parsed = JSON.parse(ObjC.unwrap(wd));
    if (Array.isArray(parsed) && parsed.length) watch = parsed;
  }
} catch(e) {}
try { (fetchJson('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL') || []).forEach(function(r){ var v = parseFloat(r.ClosingPrice); if (r.Code && v > 0) prices[String(r.Code).trim()] = v; }); } catch(e) {}
try { (fetchJson('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes') || []).forEach(function(r){ var v = parseFloat(r.Close); if (r.SecuritiesCompanyCode && v > 0) prices[String(r.SecuritiesCompanyCode).trim()] = v; }); } catch(e) {}
try {
  var syms = watch.map(function(w){ return 'TWS:' + w.Code + ':STOCK'; }).join(',');
  var cj = fetchJson('https://ws.api.cnyes.com/ws/api/v1/quote/quotes/' + encodeURIComponent(syms));
  ((cj && cj.data) || []).forEach(function(row){ var c = String(row['0'] || '').split(':')[1]; var p = parseFloat(row['6'] || row['21']); if (c && p > 0) { prices[c] = p; liveSources[c] = '鉅亨網'; } });
} catch(e) {}
var out = { updatedAt: new Date().toISOString().slice(0,19).replace('T',' '), count: Object.keys(prices).length, liveCount: Object.keys(liveSources).length, liveSources: liveSources, prices: prices };
$(JSON.stringify(out, null, 2)).writeToFileAtomicallyEncodingError('./prices.json', true, $.NSUTF8StringEncoding, null);
'已寫入 prices.json，共 ' + out.count + ' 檔';
JXA_EOF
else
  echo "[錯誤] 請先安裝 Python 3（macOS 可執行 brew install python）或 Node.js 後再執行。"
  exit 1
fi

echo ""
read -r -p "執行完成，按 Enter 鍵關閉視窗..."
