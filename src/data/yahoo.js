function createAbortError(message = '已取消抓取') {
  const err = new Error(message);
  err.name = 'AbortError';
  return err;
}

async function fetchYahooText(url, ms = 9000, externalSignal = null) {
  if (externalSignal && externalSignal.aborted) {
    throw createAbortError();
  }
  const ctrl = new AbortController();
  let timedOut = false;
  const onExternalAbort = () => {
    try {
      ctrl.abort(createAbortError());
    } catch (_) {}
  };
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    ctrl.abort(new Error(`連線逾時 (${ms / 1000}s)`));
  }, ms);
  try {
    const resp = await globalThis.fetch(url, { signal: ctrl.signal });
    const txt = await resp.text();
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    return txt;
  } catch (err) {
    if (externalSignal && externalSignal.aborted) {
      throw createAbortError();
    }
    if (timedOut) {
      throw new Error(`連線逾時 (${ms / 1000}s)`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

export function parseYahooChartCandles(json, fallbackCode = '', market = 'TWSE') {
  const res = json && json.chart && json.chart.result && json.chart.result[0];
  if (!res || !Array.isArray(res.timestamp)) return null;
  const quote = res.indicators?.quote?.[0] || {};
  const adjArr = res.indicators?.adjclose?.[0]?.adjclose || null;
  const candles = [];
  for (let i = 0; i < res.timestamp.length; i++) {
    const ts = res.timestamp[i];
    const o = Number(quote.open?.[i]);
    const h = Number(quote.high?.[i]);
    const l = Number(quote.low?.[i]);
    const c = Number(quote.close?.[i]);
    const v = Number(quote.volume?.[i]) || 0;
    if (!Number.isFinite(c) || c <= 0) continue;
    const dStr = new Date(ts * 1000).toISOString().slice(0, 10);
    const bar = {
      time: dStr,
      open: Number.isFinite(o) && o > 0 ? Math.round(o * 100) / 100 : Math.round(c * 100) / 100,
      high: Number.isFinite(h) && h > 0 ? Math.round(h * 100) / 100 : Math.round(c * 100) / 100,
      low: Number.isFinite(l) && l > 0 ? Math.round(l * 100) / 100 : Math.round(c * 100) / 100,
      close: Math.round(c * 100) / 100,
      volume: Math.max(0, Math.round(v)),
    };
    const adjRaw = adjArr ? Number(adjArr[i]) : NaN;
    if (Number.isFinite(adjRaw) && adjRaw > 0) {
      bar.adjClose = Math.round(adjRaw * 10000) / 10000;
    }
    candles.push(bar);
  }
  if (candles.length === 0) return null;
  candles.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
  return {
    candles,
    name: res.meta?.shortName || res.meta?.symbol || fallbackCode,
    market,
  };
}

export async function fetchYahooCandlesFallback(code, yearsOrRange = 3, opts = {}) {
  const signal = opts.signal || null;
  const timeoutMs = Number(opts.timeoutMs) || 9000;
  const rangeParam =
    typeof yearsOrRange === 'string' && yearsOrRange.trim()
      ? yearsOrRange.trim()
      : `${yearsOrRange}y`;
  const candidates = [`${code}.TW`, `${code}.TWO`];
  for (const sym of candidates) {
    if (signal && signal.aborted) {
      throw createAbortError();
    }
    const target = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=${encodeURIComponent(rangeParam)}`;
    try {
      const json = JSON.parse(await fetchYahooText(target, timeoutMs, signal));
      const market = sym.endsWith('.TWO') ? 'TPEx' : 'TWSE';
      const parsed = parseYahooChartCandles(json, code, market);
      if (parsed && parsed.candles.length > 0) return parsed;
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
    }
  }
  return null;
}

export async function fetchYahooCandles(code, market = 'TWSE', opts = {}) {
  const range = opts.range || '2y';
  const timeoutMs = Number(opts.timeoutMs) || 12000;
  const baseUrl = opts.baseUrl ? String(opts.baseUrl).replace(/\/+$/, '') : '';
  const suffix = market === 'TPEx' ? '.TWO' : '.TW';
  const sym = `${code}${suffix}`;
  const url = baseUrl
    ? `${baseUrl}/yahoo/${encodeURIComponent(sym)}`
    : `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=1d&range=${encodeURIComponent(range)}`;
  const json = JSON.parse(await fetchYahooText(url, timeoutMs));
  const parsed = parseYahooChartCandles(json, code, market);
  return parsed ? parsed.candles : [];
}
