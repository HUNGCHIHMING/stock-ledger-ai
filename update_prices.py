#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
跨平台台股收盤／盤中三層報價抓取腳本（Windows / macOS / Linux，零第三方套件依賴）
順序：
  [0/3] TWSE / TPEx 盤後官方全市場收盤基底
  [1/3] 鉅亨網即時報價覆蓋關注清單
  [2/3] TWSE MIS 官方即時行情（含 Cookie Session）補抓
  [3/3] Yahoo Finance v8 (.TW / .TWO) 補抓
產出：prices.json（可直接拖曳進 stock.html 離線匯入）
注意：本腳本僅供個人非商業低頻手動查詢使用，請勿用於高頻自動化爬取或商業轉售。
"""

from __future__ import annotations

import argparse
import datetime
import http.cookiejar
import json
import pathlib
import re
import sys
import urllib.error
import urllib.parse
import urllib.request

VALID_CODE_RE = re.compile(r"^[0-9A-Z]{2,10}$")

DEFAULT_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)


def parse_pos_float(raw) -> float | None:
    if raw is None:
        return None
    s = str(raw).replace(",", "").strip()
    if not s or s == "-":
        return None
    try:
        val = float(s)
        return val if val > 0 else None
    except ValueError:
        return None


def parse_twse_mis_price(row: dict) -> float | None:
    if not isinstance(row, dict):
        return None
    p = parse_pos_float(row.get("z"))
    if p is not None:
        return p
    for field in ("b", "a"):
        raw = str(row.get(field) or "")
        if raw and raw != "-":
            for seg in raw.split("_"):
                p2 = parse_pos_float(seg)
                if p2 is not None:
                    return p2
    return parse_pos_float(row.get("y"))


def http_get_json(opener, url: str, headers: dict | None = None, timeout: int = 12):
    hdrs = {"User-Agent": DEFAULT_UA}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, headers=hdrs)
    with opener.open(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw)


def load_watchlist(script_dir: pathlib.Path, codes_arg: str) -> list[dict]:
    items: list[dict] = []
    if codes_arg:
        for part in codes_arg.split(","):
            c = part.strip().upper()
            if c and VALID_CODE_RE.match(c):
                items.append({"Code": c, "Market": "TWSE"})
    else:
        local_path = script_dir / "prices.watchlist.local.json"
        if local_path.is_file():
            try:
                raw_list = json.loads(local_path.read_text(encoding="utf-8-sig"))
                if isinstance(raw_list, list):
                    for item in raw_list:
                        if isinstance(item, dict) and item.get("Code"):
                            c = str(item["Code"]).strip().upper()
                            mkt = str(item.get("Market") or "TWSE").strip() or "TWSE"
                            if c and VALID_CODE_RE.match(c):
                                items.append({"Code": c, "Market": mkt})
            except Exception as exc:
                print(f"[WARN] 讀取 prices.watchlist.local.json 失敗，改用預設範例清單：{exc}", file=sys.stderr)

    if not items:
        items = [
            {"Code": "2330", "Market": "TWSE"},
            {"Code": "0050", "Market": "TWSE"},
        ]
    return items


def build_endpoints(base_url: str) -> dict:
    b = base_url.rstrip("/")
    if b:
        return {
            "twse_eod": f"{b}/twse/STOCK_DAY_ALL",
            "tpex_eod": f"{b}/tpex/tpex_mainboard_daily_close_quotes",
            "cnyes": f"{b}/cnyes/quotes/{{syms}}",
            "mis_home": f"{b}/mis/fibest.jsp",
            "mis_api": f"{b}/mis/getStockInfo.jsp?ex_ch={{ex_ch}}&json=1&delay=0",
            "yahoo": f"{b}/yahoo/{{code}}.{{suf}}?interval=1d&range=5d",
        }
    return {
        "twse_eod": "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
        "tpex_eod": "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
        "cnyes": "https://ws.api.cnyes.com/ws/api/v1/quote/quotes/{syms}",
        "mis_home": "https://mis.twse.com.tw/stock/fibest.jsp",
        "mis_api": "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch={ex_ch}&json=1&delay=0",
        "yahoo": "https://query1.finance.yahoo.com/v8/finance/chart/{code}.{suf}?interval=1d&range=5d",
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="跨平台台股三層即時＋收盤價抓取腳本")
    parser.add_argument("--codes", default="", help="逗號分隔關注代號，例如 2330,0050")
    parser.add_argument("--out", default="", help="輸出 prices.json 路徑")
    parser.add_argument("--base-url", default="", help="自訂測試 API Base URL")
    args = parser.parse_args(argv)

    script_dir = pathlib.Path(__file__).resolve().parent
    out_path = pathlib.Path(args.out).resolve() if args.out else (script_dir / "prices.json")
    watch_list = load_watchlist(script_dir, args.codes)
    ep = build_endpoints(args.base_url)

    cj = http.cookiejar.CookieJar()
    handlers = [urllib.request.HTTPCookieProcessor(cj)]
    if args.base_url:
        parsed_base = urllib.parse.urlparse(args.base_url)
        if parsed_base.hostname in ("127.0.0.1", "localhost", "::1"):
            handlers.append(urllib.request.ProxyHandler({}))
    opener = urllib.request.build_opener(*handlers)

    prices: dict[str, float] = {}
    live_matched: dict[str, bool] = {}
    live_sources: dict[str, str] = {}

    print("=== [0/3] 抓取盤後官方全市場收盤檔作為基底（若盤中尚未更新可略過）===")
    try:
        twse_rows = http_get_json(opener, ep["twse_eod"], timeout=12)
        twse_cnt = 0
        if isinstance(twse_rows, list):
            for row in twse_rows:
                code = str((row or {}).get("Code") or "").strip()
                val = parse_pos_float((row or {}).get("ClosingPrice"))
                if code and val is not None:
                    prices[code] = val
                    twse_cnt += 1
        print(f"  -> 上市 EOD 基底：{twse_cnt} 檔")
    except Exception as exc:
        print(f"  -> 上市 EOD 暫無法取得：{exc}")

    try:
        tpex_rows = http_get_json(opener, ep["tpex_eod"], timeout=12)
        tpex_cnt = 0
        if isinstance(tpex_rows, list):
            for row in tpex_rows:
                code = str((row or {}).get("SecuritiesCompanyCode") or "").strip()
                val = parse_pos_float((row or {}).get("Close"))
                if code and val is not None:
                    prices[code] = val
                    tpex_cnt += 1
        print(f"  -> 上櫃 EOD 基底：{tpex_cnt} 檔")
    except Exception as exc:
        print(f"  -> 上櫃 EOD 暫無法取得：{exc}")

    print(f"=== [1/3] 透過鉅亨網即時報價抓取關注清單 ({len(watch_list)} 檔) ===")
    try:
        syms = ",".join(f"TWS:{w['Code']}:STOCK" for w in watch_list)
        cnyes_url = ep["cnyes"].format(syms=urllib.parse.quote(syms, safe=":,"))
        cnyes_resp = http_get_json(opener, cnyes_url, timeout=10)
        cnyes_hits = 0
        rows = (cnyes_resp or {}).get("data") if isinstance(cnyes_resp, dict) else None
        if isinstance(rows, list):
            for row in rows:
                sym = str((row or {}).get("0") or "")
                code = sym.split(":")[1].strip() if ":" in sym else sym.strip()
                p = parse_pos_float((row or {}).get("6"))
                if p is None:
                    p = parse_pos_float((row or {}).get("21"))
                if code and p is not None:
                    prices[code] = p
                    live_matched[code] = True
                    live_sources[code] = "鉅亨網"
                    cnyes_hits += 1
        print(f"  -> 鉅亨網命中 {cnyes_hits} / {len(watch_list)} 檔")
    except Exception as exc:
        print(f"[WARN] 鉅亨網即時抓取失敗：{exc}")

    need_mis = [w for w in watch_list if w["Code"] not in live_matched]
    if need_mis:
        print(f"=== [2/3] 透過 TWSE MIS 官方即時行情補抓剩餘標的 ({len(need_mis)} 檔) ===")
        try:
            try:
                req_home = urllib.request.Request(ep["mis_home"], headers={"User-Agent": DEFAULT_UA})
                with opener.open(req_home, timeout=8):
                    pass
            except Exception:
                pass
            ex_ch_parts = []
            for w in need_mis:
                prefix = "otc" if w.get("Market") == "TPEx" else "tse"
                ex_ch_parts.append(f"{prefix}_{w['Code']}.tw")
            mis_url = ep["mis_api"].format(ex_ch=urllib.parse.quote("|".join(ex_ch_parts)))
            mis_resp = http_get_json(opener, mis_url, headers={"Referer": ep["mis_home"]}, timeout=12)
            mis_hits = 0
            for row in (mis_resp or {}).get("msgArray") or []:
                code = str((row or {}).get("c") or "").strip()
                p = parse_twse_mis_price(row)
                if code and p is not None:
                    prices[code] = p
                    live_matched[code] = True
                    live_sources[code] = "TWSE MIS"
                    mis_hits += 1
            print(f"  -> TWSE MIS 補抓 {mis_hits} 檔")
        except Exception as exc:
            print(f"[WARN] TWSE MIS 補抓失敗：{exc}")

    need_yahoo = [w for w in watch_list if w["Code"] not in live_matched]
    if need_yahoo:
        print(f"=== [3/3] 透過 Yahoo Finance v8 補抓剩餘標的 ({len(need_yahoo)} 檔) ===")
        y_hits = 0
        for w in need_yahoo:
            primary, secondary = ("TWO", "TW") if w.get("Market") == "TPEx" else ("TW", "TWO")
            for suf in (primary, secondary):
                try:
                    y_url = ep["yahoo"].format(code=urllib.parse.quote(w["Code"], safe=""), suf=suf)
                    y_resp = http_get_json(opener, y_url, timeout=10)
                    res = (((y_resp or {}).get("chart") or {}).get("result") or [])
                    if res:
                        meta_obj = res[0].get("meta") or {}
                        p = (
                            parse_pos_float(meta_obj.get("regularMarketPrice"))
                            or parse_pos_float(meta_obj.get("previousClose"))
                            or parse_pos_float(meta_obj.get("chartPreviousClose"))
                        )
                        if p is not None:
                            prices[w["Code"]] = p
                            live_matched[w["Code"]] = True
                            live_sources[w["Code"]] = "Yahoo"
                            y_hits += 1
                            break
                except Exception:
                    pass
        print(f"  -> Yahoo Finance 補抓 {y_hits} 檔")

    payload = {
        "updatedAt": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "count": len(prices),
        "liveCount": len(live_matched),
        "liveSources": live_sources,
        "prices": prices,
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"\n已寫入 {out_path}（共 {len(prices)} 檔，即時覆蓋 {len(live_matched)}/{len(watch_list)} 檔）")
    for w in watch_list:
        c = w["Code"]
        if c in prices:
            src = live_sources.get(c, "EOD基底")
            print(f"  {c:<6} : {prices[c]:>8}  [{src}]")
        else:
            print(f"  {c:<6} : 未取得")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
