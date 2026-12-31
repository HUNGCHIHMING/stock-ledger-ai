// 台股代號與股名動態字典（零敏感資料；僅保留 4 檔公開教學範例種子，全市場清單於執行期同步並加密快取於本機金庫）
// 格式：代號|股名|旗標（T=上市個股、E=上市ETF、O=上櫃個股、OE=上櫃ETF）
const DEFAULT_SEED_DICT = `
2330|台積電|T
2317|鴻海|T
2454|聯發科|T
0050|元大台灣50|E
`;

const FLAG_META = {
  T: { market: 'TWSE', category: '個股' },
  E: { market: 'TWSE', category: 'ETF' },
  O: { market: 'TPEx', category: '個股' },
  OE: { market: 'TPEx', category: 'ETF' },
};

const codeMap = new Map();
const nameMap = new Map();
const allEntries = [];

function inferEtfLabel(code, fallbackCat = 'ETF') {
  const c = String(code || '').trim().toUpperCase();
  if (/^00\d{3,4}[LR]$/.test(c)) return '槓反ETF';
  if (/^00\d{3,4}D$/.test(c)) return '主動債券ETF';
  if (/^00\d{3,4}B$/.test(c)) return '債券ETF';
  return fallbackCat || (c.startsWith('00') ? 'ETF' : '個股');
}

function addEntry(entry, overwrite = false) {
  const code = String((entry && entry.code) || '').trim().toUpperCase();
  const name = String((entry && entry.name) || '').trim().replace(/\|/g, '');
  if (!code || !name) return;
  const market = entry.market === 'TPEx' ? 'TPEx' : 'TWSE';
  const rawCat = entry.category || '';
  const category = rawCat && rawCat !== 'ETF' ? rawCat : inferEtfLabel(code, rawCat || (code.startsWith('00') ? 'ETF' : '個股'));
  const norm = { code, name, market, category };
  if (codeMap.has(code)) {
    if (!overwrite) return;
    const idx = allEntries.findIndex((e) => e.code === code);
    if (idx !== -1) allEntries[idx] = norm;
  } else {
    allEntries.push(norm);
  }
  codeMap.set(code, norm);
  nameMap.set(name.toUpperCase(), norm);
  nameMap.set(name.replace(/\s+/g, '').toUpperCase(), norm);
}

export function importCompactDict(compactStr, overwrite = true) {
  if (typeof compactStr !== 'string' || !compactStr.trim()) return 0;
  let added = 0;
  for (const line of compactStr.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [code, name, flag] = trimmed.split('|');
    if (!code || !name) continue;
    const meta = FLAG_META[flag] || FLAG_META.T;
    addEntry({ code, name, market: meta.market, category: meta.category }, overwrite);
    added++;
  }
  return added;
}

export function exportCompactDict() {
  return [...allEntries]
    .sort((a, b) => a.code.localeCompare(b.code))
    .map((e) => {
      const isEtf = String(e.category || '').toUpperCase().includes('ETF') || e.code.startsWith('00');
      const flag = e.market === 'TPEx' ? (isEtf ? 'OE' : 'O') : (isEtf ? 'E' : 'T');
      return `${e.code}|${e.name}|${flag}`;
    })
    .join('\n');
}

importCompactDict(DEFAULT_SEED_DICT, false);

export function registerDynamicStocks(entries, overwrite = true) {
  if (!Array.isArray(entries)) return 0;
  let countAdded = 0;
  for (const item of entries) {
    if (!item || !item.code || !item.name) continue;
    addEntry(item, overwrite);
    countAdded++;
  }
  return countAdded;
}

export function isEligibleSymbolCode(code) {
  const c = String(code || '').trim().toUpperCase();
  return /^\d{4}$/.test(c) || /^00\d{3,4}[A-Z]?$/.test(c);
}

export function parseFinMindStockInfo(rows) {
  const seen = new Map();
  if (!Array.isArray(rows)) return [];
  for (const r of rows) {
    const code = String((r && (r.stock_id ?? r.code)) || '').trim().toUpperCase();
    const name = String((r && (r.stock_name ?? r.name)) || '').trim().replace(/\|/g, '');
    if (!code || !name || !isEligibleSymbolCode(code)) continue;
    const market = String((r && r.type) || '').toLowerCase() === 'tpex' ? 'TPEx' : 'TWSE';
    const industry = String((r && r.industry_category) || '');
    const isEtf = code.startsWith('00') || /ETF/i.test(industry);
    if (!seen.has(code)) {
      seen.set(code, { code, name, market, category: isEtf ? 'ETF' : '個股' });
    }
  }
  return Array.from(seen.values());
}

async function fetchJsonWithTimeout(url, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, { signal: ctrl.signal });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const text = await resp.text();
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchMarketSymbolDict(opts = {}) {
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    const demoEntries = typeof demo.getSymbolDict === 'function' ? demo.getSymbolDict() : [];
    if (demoEntries.length > 0) registerDynamicStocks(demoEntries, true);
    return {
      count: demoEntries.length,
      compact: demoEntries.length > 0 ? exportCompactDict() : '',
      source: 'demo',
    };
  }
  const token = String((opts && opts.token) || '').trim();
  const entriesMap = new Map();

  // 第 1 層：FinMind TaiwanStockInfo（支援瀏覽器 file:// CORS 直連，一次取回上市＋上櫃＋ETF）
  try {
    const params = new URLSearchParams({ dataset: 'TaiwanStockInfo' });
    if (token) params.set('token', token);
    const json = await fetchJsonWithTimeout(`https://api.finmindtrade.com/api/v4/data?${params.toString()}`, 10000);
    if (json && Array.isArray(json.data) && json.data.length > 0) {
      for (const e of parseFinMindStockInfo(json.data)) {
        entriesMap.set(e.code, e);
      }
    }
  } catch (_) {}

  // 第 2 層備援：TWSE + TPEx 官方盤後全市場清單
  if (entriesMap.size === 0) {
    const [twseRes, tpexRes] = await Promise.allSettled([
      fetchJsonWithTimeout('https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', 9000),
      fetchJsonWithTimeout('https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', 9000),
    ]);
    if (twseRes.status === 'fulfilled' && Array.isArray(twseRes.value)) {
      for (const row of twseRes.value) {
        const code = String(row.Code || '').trim().toUpperCase();
        const name = String(row.Name || '').trim().replace(/\|/g, '');
        if (!code || !name || !isEligibleSymbolCode(code)) continue;
        entriesMap.set(code, { code, name, market: 'TWSE', category: code.startsWith('00') ? 'ETF' : '個股' });
      }
    }
    if (tpexRes.status === 'fulfilled' && Array.isArray(tpexRes.value)) {
      for (const row of tpexRes.value) {
        const code = String(row.SecuritiesCompanyCode || '').trim().toUpperCase();
        const name = String(row.CompanyName || '').trim().replace(/\|/g, '');
        if (!code || !name || !isEligibleSymbolCode(code)) continue;
        entriesMap.set(code, { code, name, market: 'TPEx', category: code.startsWith('00') ? 'ETF' : '個股' });
      }
    }
  }

  const entries = Array.from(entriesMap.values());
  if (entries.length > 0) {
    registerDynamicStocks(entries, true);
  }
  return {
    count: entries.length,
    compact: entries.length > 0 ? exportCompactDict() : '',
  };
}

export function lookupStockByCode(rawCode) {
  const raw = String(rawCode || '').trim().toUpperCase();
  if (!raw) return null;
  const token = raw.split(/[\s|()（）]+/)[0];
  return codeMap.get(token) || codeMap.get(raw) || null;
}

export function lookupStockByName(rawName) {
  const raw = String(rawName || '').trim();
  if (!raw) return null;
  const exact = nameMap.get(raw.toUpperCase()) || nameMap.get(raw.replace(/\s+/g, '').toUpperCase());
  if (exact) return exact;
  const mParen = raw.match(/[(（]([0-9A-Za-z]{4,6})[)）]/);
  if (mParen) {
    const byCode = codeMap.get(mParen[1].toUpperCase());
    if (byCode) return byCode;
  }
  const firstTok = raw.split(/[\s|]+/)[0].toUpperCase();
  if (/^[0-9A-Z]{4,6}$/.test(firstTok) && codeMap.has(firstTok)) {
    return codeMap.get(firstTok);
  }
  const stripped = raw.replace(/\s*[（(][^）)]*[）)]\s*$/, '').trim();
  if (stripped && stripped !== raw) {
    return nameMap.get(stripped.toUpperCase()) || nameMap.get(stripped.replace(/\s+/g, '').toUpperCase()) || null;
  }
  return null;
}

export function searchStocksByCode(prefix, limit = 40) {
  const p = String(prefix || '').trim().toUpperCase();
  if (!p) return allEntries.slice(0, limit);
  const starts = [];
  const includes = [];
  for (const e of allEntries) {
    if (e.code.startsWith(p)) starts.push(e);
    else if (e.code.includes(p) || e.name.toUpperCase().includes(p)) includes.push(e);
    if (starts.length >= limit) break;
  }
  return starts.concat(includes).slice(0, limit);
}

export function searchStocksByName(keyword, limit = 40) {
  const k = String(keyword || '').trim().toUpperCase();
  if (!k) return allEntries.slice(0, limit);
  const exact = [];
  const starts = [];
  const includes = [];
  for (const e of allEntries) {
    const nm = e.name.toUpperCase();
    if (nm === k) exact.push(e);
    else if (nm.startsWith(k)) starts.push(e);
    else if (nm.includes(k) || e.code.startsWith(k)) includes.push(e);
    if (exact.length + starts.length >= limit) break;
  }
  return exact.concat(starts, includes).slice(0, limit);
}

export function getDictSize() {
  return allEntries.length;
}
