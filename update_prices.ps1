# -*- coding: utf-8 -*-
# 本機直連三層即時報價 + 盤後官方全市場基底，產出 prices.json 供 stock.html 匯入
# 順序：全市場 EOD 基底 (TWSE/TPEx) -> 自選關注清單三層即時覆蓋 (TWSE MIS -> 鉅亨網 -> Yahoo Finance)
# 可於同目錄建立 prices.watchlist.local.json（已列入 .gitignore）自訂關注代號清單，或傳入 -Codes "2330,0050"

param(
    [string]$Codes = ""
)

$ErrorActionPreference = "Stop"
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$outPath = Join-Path $scriptDir "prices.json"
$localWatchPath = Join-Path $scriptDir "prices.watchlist.local.json"
$prices = @{}
$liveSources = @{}
$headers = @{ "User-Agent" = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }

$watchList = @()
if ($Codes) {
    foreach ($c in ($Codes -split ",")) {
        $codeTrim = $c.Trim().ToUpper()
        if ($codeTrim -and $codeTrim -match '^[0-9A-Z]{2,10}$') {
            $watchList += @{ Code = $codeTrim; Market = "TWSE" }
        }
    }
} elseif (Test-Path $localWatchPath) {
    try {
        $rawList = Get-Content -Path $localWatchPath -Raw -Encoding UTF8 | ConvertFrom-Json
        foreach ($item in $rawList) {
            if ($item.Code) {
                $codeTrim = ([string]$item.Code).Trim().ToUpper()
                if ($codeTrim -match '^[0-9A-Z]{2,10}$') {
                    $mkt = "TWSE"
                    if ($item.Market) { $mkt = [string]$item.Market }
                    $watchList += @{ Code = $codeTrim; Market = $mkt }
                }
            }
        }
    } catch {
        Write-Warning "讀取 prices.watchlist.local.json 失敗，改用預設範例清單：$($_.Exception.Message)"
    }
}

if ($watchList.Count -eq 0) {
    $watchList = @(
        @{ Code = "2330"; Market = "TWSE" },
        @{ Code = "0050"; Market = "TWSE" }
    )
}

function Parse-PosDouble {
    param([object]$Raw)
    if ($null -eq $Raw) { return $null }
    $s = ([string]$Raw).Replace(",", "").Trim()
    if (-not $s -or $s -eq "-") { return $null }
    $val = 0.0
    if ([double]::TryParse($s, [System.Globalization.NumberStyles]::Float, [System.Globalization.CultureInfo]::InvariantCulture, [ref]$val) -and $val -gt 0) {
        return $val
    }
    return $null
}

function Parse-TwseMisPrice {
    param([object]$Row)
    if ($null -eq $Row) { return $null }
    $p = Parse-PosDouble $Row.z
    if ($null -ne $p) { return $p }
    foreach ($field in @($Row.b, $Row.a)) {
        if ($field -and ([string]$field) -ne "-") {
            foreach ($seg in (([string]$field) -split "_")) {
                $p2 = Parse-PosDouble $seg
                if ($null -ne $p2) { return $p2 }
            }
        }
    }
    return (Parse-PosDouble $Row.y)
}

Write-Host "=== [0/3] 抓取盤後官方全市場收盤檔作為基底（若盤中尚未更新可略過）===" -ForegroundColor DarkGray
try {
    $twse = Invoke-RestMethod -Uri "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL" -TimeoutSec 12 -Headers $headers
    $twseCount = 0
    foreach ($row in $twse) {
        $code = ([string]$row.Code).Trim()
        $val = Parse-PosDouble $row.ClosingPrice
        if ($code -and $null -ne $val) {
            $prices[$code] = $val
            $twseCount++
        }
    }
    Write-Host "  -> 上市 EOD 基底：$twseCount 檔" -ForegroundColor Green
} catch {
    Write-Host "  -> 上市 EOD 暫無法取得：$($_.Exception.Message)" -ForegroundColor DarkYellow
}

try {
    $tpex = Invoke-RestMethod -Uri "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes" -TimeoutSec 12 -Headers $headers
    $tpexCount = 0
    foreach ($row in $tpex) {
        $code = ([string]$row.SecuritiesCompanyCode).Trim()
        $val = Parse-PosDouble $row.Close
        if ($code -and $null -ne $val) {
            $prices[$code] = $val
            $tpexCount++
        }
    }
    Write-Host "  -> 上櫃 EOD 基底：$tpexCount 檔" -ForegroundColor Green
} catch {
    Write-Host "  -> 上櫃 EOD 暫無法取得：$($_.Exception.Message)" -ForegroundColor DarkYellow
}

$liveMatched = @{}

Write-Host "=== [1/3] 透過鉅亨網即時報價抓取關注清單 ($($watchList.Count) 檔) ===" -ForegroundColor Cyan
try {
    $syms = ($watchList | ForEach-Object { "TWS:$($_.Code):STOCK" }) -join ","
    $cnyesUrl = "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/$syms"
    $cnyesResp = Invoke-RestMethod -Uri $cnyesUrl -TimeoutSec 10 -Headers $headers
    $cnyesHits = 0
    if ($cnyesResp -and $cnyesResp.data) {
        foreach ($row in $cnyesResp.data) {
            $sym = [string]$row."0"
            $code = $sym
            if ($sym.Contains(":")) { $code = ($sym -split ":")[1].Trim() }
            $p = Parse-PosDouble $row."6"
            if ($null -eq $p) { $p = Parse-PosDouble $row."21" }
            if ($code -and $null -ne $p) {
                $prices[$code] = $p
                $liveMatched[$code] = $true
                $liveSources[$code] = "鉅亨網"
                $cnyesHits++
            }
        }
    }
    Write-Host "  -> 鉅亨網命中 $cnyesHits / $($watchList.Count) 檔" -ForegroundColor Green
} catch {
    Write-Warning "鉅亨網即時抓取失敗：$($_.Exception.Message)"
}

$needMis = @()
foreach ($w in $watchList) {
    if (-not $liveMatched.ContainsKey($w.Code)) { $needMis += $w }
}

if ($needMis.Count -gt 0) {
    Write-Host "=== [2/3] 透過 TWSE MIS 官方即時行情補抓剩餘標的 ($($needMis.Count) 檔) ===" -ForegroundColor Cyan
    try {
        $exChList = @()
        foreach ($w in $needMis) {
            $prefix = "tse"
            if ($w.Market -eq "TPEx") { $prefix = "otc" }
            $exChList += "${prefix}_$($w.Code).tw"
        }
        $exCh = $exChList -join "|"
        $misSession = $null
        try {
            $null = Invoke-WebRequest -Uri "https://mis.twse.com.tw/stock/fibest.jsp" -SessionVariable misSession -TimeoutSec 8 -Headers $headers -UseBasicParsing
        } catch {}
        $misHeaders = @{
            "User-Agent" = $headers["User-Agent"]
            "Referer"    = "https://mis.twse.com.tw/stock/fibest.jsp"
        }
        $misUrl = "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=$([Uri]::EscapeDataString($exCh))&json=1&delay=0"
        if ($null -ne $misSession) {
            $misResp = Invoke-RestMethod -Uri $misUrl -WebSession $misSession -TimeoutSec 12 -Headers $misHeaders
        } else {
            $misResp = Invoke-RestMethod -Uri $misUrl -TimeoutSec 12 -Headers $misHeaders
        }
        $misHits = 0
        if ($misResp -and $misResp.msgArray) {
            foreach ($row in $misResp.msgArray) {
                $code = ([string]$row.c).Trim()
                $p = Parse-TwseMisPrice $row
                if ($code -and $null -ne $p) {
                    $prices[$code] = $p
                    $liveMatched[$code] = $true
                    $liveSources[$code] = "TWSE MIS"
                    $misHits++
                }
            }
        }
        Write-Host "  -> TWSE MIS 補抓 $misHits 檔" -ForegroundColor Green
    } catch {
        Write-Warning "TWSE MIS 補抓失敗：$($_.Exception.Message)"
    }
}

$needYahoo = @()
foreach ($w in $watchList) {
    if (-not $liveMatched.ContainsKey($w.Code)) { $needYahoo += $w }
}

if ($needYahoo.Count -gt 0) {
    Write-Host "=== [3/3] 透過 Yahoo Finance v8 補抓剩餘標的 ($($needYahoo.Count) 檔) ===" -ForegroundColor Cyan
    $yHits = 0
    foreach ($w in $needYahoo) {
        $primary = "TW"
        $secondary = "TWO"
        if ($w.Market -eq "TPEx") { $primary = "TWO"; $secondary = "TW" }
        foreach ($suf in @($primary, $secondary)) {
            try {
                $yUrl = "https://query1.finance.yahoo.com/v8/finance/chart/$([Uri]::EscapeDataString($w.Code)).$($suf)?interval=1d&range=5d"
                $yResp = Invoke-RestMethod -Uri $yUrl -TimeoutSec 10 -Headers $headers
                if ($yResp -and $yResp.chart -and $yResp.chart.result -and $yResp.chart.result.Count -gt 0) {
                    $meta = $yResp.chart.result[0].meta
                    $p = Parse-PosDouble $meta.regularMarketPrice
                    if ($null -eq $p) { $p = Parse-PosDouble $meta.previousClose }
                    if ($null -eq $p) { $p = Parse-PosDouble $meta.chartPreviousClose }
                    if ($null -ne $p) {
                        $prices[$w.Code] = $p
                        $liveMatched[$w.Code] = $true
                        $liveSources[$w.Code] = "Yahoo"
                        $yHits++
                        break
                    }
                }
            } catch {}
        }
    }
    Write-Host "  -> Yahoo Finance 補抓 $yHits 檔" -ForegroundColor Green
}

$payload = [ordered]@{
    updatedAt   = (Get-Date -Format "yyyy-MM-dd HH:mm:ss")
    count       = $prices.Count
    liveCount   = $liveMatched.Count
    liveSources = $liveSources
    prices      = $prices
}

$json = $payload | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($outPath, $json, (New-Object System.Text.UTF8Encoding($false)))

Write-Host ""
Write-Host "已寫入 $outPath（共 $($prices.Count) 檔，即時覆蓋 $($liveMatched.Count)/$($watchList.Count) 檔）" -ForegroundColor Yellow

Write-Host "關注清單最新價預覽："
foreach ($w in $watchList) {
    $c = $w.Code
    if ($prices.ContainsKey($c)) {
        $src = "EOD基底"
        if ($liveSources.ContainsKey($c)) { $src = $liveSources[$c] }
        Write-Host ("  {0,-6} : {1,8}  [{2}]" -f $c, $prices[$c], $src)
    } else {
        Write-Host ("  {0,-6} : 未取得" -f $c) -ForegroundColor Red
    }
}
Write-Host ""
Write-Host "請將 prices.json 拖曳進 stock.html「股票總表 -> 離線收盤 CSV / JSON 匯入」即可一鍵更新！" -ForegroundColor Cyan
