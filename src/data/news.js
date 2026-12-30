import { todayLocalISO } from '../shared/format.js';
import { shiftDaysISO, fetchTextWithTimeout, fetchFinMind } from './finmind.js';

const NEWS_CACHE_KEY = 'tw_stock_news_cache_v3';
const NEWS_CACHE_TTL_MS = 15 * 60 * 1000;
const MARKET_NEWS_CACHE_KEY = 'tw_stock_market_news_v1';
const MARKET_CACHE_TTL_MS = 30 * 60 * 1000;

function loadNewsCache() {
  try {
    const store = globalThis.sessionStorage;
    const raw = store ? store.getItem(NEWS_CACHE_KEY) : null;
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function saveNewsCache(cacheObj) {
  try {
    const store = globalThis.sessionStorage;
    if (!store) return;
    const entries = Object.entries(cacheObj).sort((a, b) => (Number(a[1]?.fetchedAtTs) || 0) < (Number(b[1]?.fetchedAtTs) || 0) ? 1 : -1);
    const trimmed = Object.fromEntries(entries.slice(0, 10));
    store.setItem(NEWS_CACHE_KEY, JSON.stringify(trimmed));
  } catch (_) {}
}

function loadMarketNewsCache() {
  try {
    const store = globalThis.sessionStorage;
    const raw = store ? store.getItem(MARKET_NEWS_CACHE_KEY) : null;
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function saveMarketNewsCache(data) {
  try {
    const store = globalThis.sessionStorage;
    if (!store) return;
    store.setItem(MARKET_NEWS_CACHE_KEY, JSON.stringify(data));
  } catch (_) {}
}

export function parseNewsTimestamp(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const t = Date.parse(`${s}T00:00:00+08:00`);
    return Number.isFinite(t) ? t : 0;
  }
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(s)) {
    const norm = s.replace(' ', 'T');
    const withSec = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(norm) ? `${norm}:00` : norm;
    const t = Date.parse(`${withSec}+08:00`);
    return Number.isFinite(t) ? t : 0;
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : 0;
}

export function formatNewsTime(ts, rawDate) {
  const raw = String(rawDate || '').trim();
  if (!ts || !Number.isFinite(ts) || ts <= 0) return raw || '--';
  const d = new Date(ts);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw) && hm === '00:00') return ymd;
  return `${ymd} ${hm}`;
}

export function sanitizeNewsUrl(url, fallbackQuery) {
  const u = String(url || '').trim();
  if (/^https?:\/\//i.test(u)) return u;
  return `https://news.google.com/search?q=${encodeURIComponent(fallbackQuery || '台股')}&hl=zh-TW&gl=TW&ceid=TW:zh-Hant`;
}

export function stripHtmlTags(s) {
  const cleaned = String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > 160 ? `${cleaned.slice(0, 157)}...` : cleaned;
}

export function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

export function parseGoogleNewsRss(xmlText, code) {
  const xml = String(xmlText || '').trim();
  if (!xml || !xml.includes('<item')) return [];
  const items = [];

  const cleanTitleAndSource = (rawTitle, rawSource) => {
    let title = decodeXmlEntities(rawTitle).replace(/\s+/g, ' ').trim();
    let source = decodeXmlEntities(rawSource).trim();
    const dashIdx = title.lastIndexOf(' - ');
    if (dashIdx > 4) {
      const tail = title.slice(dashIdx + 3).trim();
      if (!source) source = tail;
      if (tail && source && tail === source) {
        title = title.slice(0, dashIdx).trim();
      }
    }
    return { title, source: source || 'Google 新聞' };
  };

  if (typeof globalThis.DOMParser !== 'undefined') {
    try {
      const doc = new globalThis.DOMParser().parseFromString(xml, 'text/xml');
      const nodes = Array.from(doc.querySelectorAll('item'));
      for (const node of nodes) {
        const getText = (sel) => node.querySelector(sel)?.textContent || '';
        const { title, source } = cleanTitleAndSource(getText('title'), getText('source'));
        const link = decodeXmlEntities(getText('link'));
        const pubDate = decodeXmlEntities(getText('pubDate'));
        const desc = stripHtmlTags(getText('description'));
        if (!title) continue;
        items.push({ title, link, source, description: desc === title ? '' : desc, date: pubDate, code });
      }
      return items;
    } catch (_) {}
  }

  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches) {
    const pick = (tag) => {
      const m = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? m[1] : '';
    };
    const { title, source } = cleanTitleAndSource(pick('title'), pick('source'));
    const link = decodeXmlEntities(pick('link'));
    const pubDate = decodeXmlEntities(pick('pubDate'));
    const desc = stripHtmlTags(pick('description'));
    if (!title) continue;
    items.push({ title, link, source, description: desc === title ? '' : desc, date: pubDate, code });
  }
  return items;
}

export function normalizeAndSortNews(rawList, code) {
  const byKey = new Map();
  const normTitleKey = (t) =>
    String(t || '')
      .toLowerCase()
      .replace(/[\s\p{P}\p{S}]+/gu, '')
      .slice(0, 32);

  for (const raw of rawList || []) {
    const title = decodeXmlEntities(String(raw.title || '').replace(/<[^>]+>/g, ''))
      .replace(/&nbsp;/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!title) continue;
    const publishedTs = Number.isFinite(raw.publishedTs) ? raw.publishedTs : parseNewsTimestamp(raw.date);
    const link = sanitizeNewsUrl(raw.link, `${code} ${title}`);
    const source = String(raw.source || '財經新聞').trim();
    const description = stripHtmlTags(raw.description || '');
    const cleanDesc = description === title ? '' : description;
    const dateStr = formatNewsTime(publishedTs, raw.date);

    const candidate = {
      title,
      link,
      source,
      description: cleanDesc,
      publishedTs: publishedTs || 0,
      dateStr,
    };

    const tKey = normTitleKey(title);
    const uKey = link.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const dedupKey = tKey || uKey;
    const prev = byKey.get(dedupKey);
    if (!prev) {
      byKey.set(dedupKey, candidate);
    } else {
      const preferCandidate =
        candidate.publishedTs > prev.publishedTs ||
        (candidate.publishedTs === prev.publishedTs && (candidate.description.length > prev.description.length || candidate.link.length > prev.link.length));
      if (preferCandidate) byKey.set(dedupKey, candidate);
    }
  }

  return Array.from(byKey.values()).sort((a, b) => (b.publishedTs || 0) - (a.publishedTs || 0));
}

export function parseCnyesKeywordResponse(json) {
  const rawItems = Array.isArray(json?.data?.items)
    ? json.data.items
    : Array.isArray(json?.data?.items?.data)
    ? json.data.items.data
    : Array.isArray(json?.items?.data)
    ? json.items.data
    : [];
  const out = [];
  for (const r of rawItems) {
    if (!r || !r.title) continue;
    if (r.objectType && r.objectType !== 'NEWS') continue;
    const nid = r.newsId || r.id;
    out.push({
      title: r.title,
      link: nid ? `https://news.cnyes.com/news/id/${nid}` : '',
      source: '鉅亨網',
      description: r.summary || '',
      date: r.publishAt,
    });
  }
  return out;
}

export async function fetchCnyesKeywordDirect(keyword) {
  const url = `https://ess.api.cnyes.com/ess/api/v1/news/keyword?q=${encodeURIComponent(keyword)}&limit=15`;
  const jsonText = await fetchTextWithTimeout(url, 4500);
  return parseCnyesKeywordResponse(JSON.parse(jsonText));
}

export async function fetchStockNews(code, stockName = '', opts = {}) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) throw new Error('缺少股票代號');
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return demo.getStockNews(cleanCode);
  }
  const cleanName = String(stockName || '').trim();
  const force = Boolean(opts.force);
  const token = String(opts.finmindToken || '').trim();

  if (!force) {
    const cache = loadNewsCache();
    const hit = cache[cleanCode];
    if (hit && Date.now() - (Number(hit.fetchedAtTs) || 0) <= NEWS_CACHE_TTL_MS && Array.isArray(hit.items)) {
      return { ...hit, fromCache: true };
    }
  }

  const today = todayLocalISO();
  const isEtf = cleanCode.startsWith('00');
  const cnyesPrimaryQuery = isEtf || !cleanName || cleanName === cleanCode ? cleanCode : cleanName;
  const recentDates = [0, -1, -2, -3].map((d) => shiftDaysISO(today, d));

  const rawCombined = [];
  const sourcesUsed = [];
  const warnings = [];

  // 雙直連來源（皆原生支援 Access-Control-Allow-Origin: *，file:// 免代理）：
  // A. 鉅亨網關鍵字 API（即時財經新聞）
  // B. FinMind TaiwanStockNews 最近 4 日逐日並行（此端點嚴禁帶 end_date，帶了會回 400）
  const [cnyesRes, ...fmWave1] = await Promise.allSettled([
    fetchCnyesKeywordDirect(cnyesPrimaryQuery),
    ...recentDates.map((dStr) => fetchFinMind('TaiwanStockNews', cleanCode, dStr, token)),
  ]);

  let cnyesCount = 0;
  if (cnyesRes.status === 'fulfilled') {
    if (cnyesRes.value.length > 0) {
      sourcesUsed.push('鉅亨網');
      cnyesCount = cnyesRes.value.length;
      rawCombined.push(...cnyesRes.value);
    }
  } else {
    warnings.push(`鉅亨網新聞：${cnyesRes.reason?.message || '抓取失敗'}`);
  }

  let fmAdded = 0;
  let fmRejected = 0;
  for (const res of fmWave1) {
    if (res.status === 'fulfilled' && Array.isArray(res.value) && res.value.length > 0) {
      fmAdded += res.value.length;
      for (const r of res.value) {
        rawCombined.push({
          title: r.title,
          link: r.link,
          source: r.source || 'FinMind 財經新聞',
          description: r.description || '',
          date: r.date,
        });
      }
    } else if (res.status === 'rejected') {
      fmRejected++;
    }
  }
  if (fmAdded > 0) {
    sourcesUsed.push('FinMind');
  } else if (fmRejected === recentDates.length) {
    warnings.push('FinMind 新聞：最近 4 日無法取得');
  }

  // 第二波補抓（冷門股或 ETF）：合計不足 8 則時，補查鉅亨網代號與 FinMind 前第 5～7 日
  if (rawCombined.length < 8) {
    const wave2Tasks = [-4, -5, -6].map((d) =>
      fetchFinMind('TaiwanStockNews', cleanCode, shiftDaysISO(today, d), token).then((rows) => ({ kind: 'fm', rows }))
    );
    if (cnyesCount === 0 && cnyesPrimaryQuery !== cleanCode) {
      wave2Tasks.unshift(fetchCnyesKeywordDirect(cleanCode).then((rows) => ({ kind: 'cnyes', rows })));
    }
    const wave2Res = await Promise.allSettled(wave2Tasks);
    for (const res of wave2Res) {
      if (res.status !== 'fulfilled') continue;
      const { kind, rows } = res.value;
      if (!Array.isArray(rows) || rows.length === 0) continue;
      if (kind === 'cnyes') {
        if (!sourcesUsed.includes('鉅亨網')) sourcesUsed.push('鉅亨網');
        rawCombined.push(...rows);
      } else {
        if (!sourcesUsed.includes('FinMind')) sourcesUsed.push('FinMind');
        for (const r of rows) {
          rawCombined.push({
            title: r.title,
            link: r.link,
            source: r.source || 'FinMind 財經新聞',
            description: r.description || '',
            date: r.date,
          });
        }
      }
    }
  }

  const items = normalizeAndSortNews(rawCombined, cleanCode).slice(0, 50);
  const nowTs = Date.now();
  const result = {
    code: cleanCode,
    name: cleanName || cleanCode,
    items,
    sourcesUsed,
    warnings,
    fetchedAtTs: nowTs,
    fetchedAt: formatNewsTime(nowTs, ''),
    fromCache: false,
  };

  if (items.length > 0) {
    const cache = loadNewsCache();
    cache[cleanCode] = result;
    saveNewsCache(cache);
  }
  return result;
}

export function classifyMarketNewsTag(item) {
  const text = `${item.title || ''} ${item.description || ''}`;
  if (/台指期|期貨|夜盤|美股|費半|那斯達克|台積電ADR|ADR|道瓊|聯準會|Fed/i.test(text)) return '期貨美股';
  if (/外資|投信|自營商|三大法人|買超|賣超|籌碼|融資|融券/.test(text)) return '外資籌碼';
  return '大盤焦點';
}

export async function fetchMarketNews(opts = {}) {
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return demo.getMarketNews();
  }
  const force = Boolean(opts.force);
  if (!force) {
    const hit = loadMarketNewsCache();
    if (hit && Date.now() - (Number(hit.fetchedAtTs) || 0) <= MARKET_CACHE_TTL_MS && Array.isArray(hit.items)) {
      return { ...hit, fromCache: true };
    }
  }

  const keywords = ['台股', '加權指數', '台指期'];
  const results = await Promise.allSettled(
    keywords.map(async (kw) => {
      const url = `https://ess.api.cnyes.com/ess/api/v1/news/keyword?q=${encodeURIComponent(kw)}&limit=20&page=1`;
      const jsonText = await fetchTextWithTimeout(url, 6000);
      return parseCnyesKeywordResponse(JSON.parse(jsonText));
    })
  );

  const rawCombined = [];
  const warnings = [];
  let okFeeds = 0;
  results.forEach((res, idx) => {
    if (res.status === 'fulfilled') {
      okFeeds++;
      rawCombined.push(...res.value);
    } else {
      warnings.push(`鉅亨網「${keywords[idx]}」：${res.reason?.message || '抓取失敗'}`);
    }
  });

  const sorted = normalizeAndSortNews(rawCombined, '台股')
    .slice(0, 50)
    .map((it) => ({ ...it, categoryTag: classifyMarketNewsTag(it) }));

  const nowTs = Date.now();
  const out = {
    items: sorted,
    sourcesUsed: okFeeds > 0 ? ['鉅亨網'] : [],
    warnings,
    fetchedAtTs: nowTs,
    fetchedAt: formatNewsTime(nowTs, ''),
    fromCache: false,
  };
  if (sorted.length > 0) saveMarketNewsCache(out);
  return out;
}
