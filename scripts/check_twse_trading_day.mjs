#!/usr/bin/env node
/**
 * 偵測當日（台灣時間 Asia/Taipei）是否為台股開盤日（零外部依賴，Node 22+ 內建 fetch）
 * - 依序查詢 TWSE RWD FMTQIK → TWSE OpenAPI FMTQIK → Yahoo ^TWII 三重備援
 * - 支援 --self-test 執行離線單元自測
 * - 於 GitHub Actions 環境自動寫入 GITHUB_OUTPUT: is_trading_day=true|false
 */
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export function getTaipeiTodayISO(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value;
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return `${y}-${m}-${d}`;
}

export function rocDateToISO(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  let y;
  let m;
  let d;
  const slashMatch = s.match(/^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/);
  const compactMatch = s.match(/^(\d{2,3})(\d{2})(\d{2})$/);
  if (slashMatch) {
    y = Number(slashMatch[1]) + 1911;
    m = Number(slashMatch[2]);
    d = Number(slashMatch[3]);
  } else if (compactMatch) {
    y = Number(compactMatch[1]) + 1911;
    m = Number(compactMatch[2]);
    d = Number(compactMatch[3]);
  } else {
    return null;
  }
  if (!Number.isInteger(y) || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    return null;
  }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function extractLatestTwseRwdDate(json) {
  const rows = Array.isArray(json?.data) ? json.data : [];
  let latest = null;
  for (const row of rows) {
    const iso = Array.isArray(row) ? rocDateToISO(row[0]) : null;
    if (iso && (!latest || iso > latest)) latest = iso;
  }
  return latest;
}

export function extractLatestTwseOpenApiDate(rows) {
  if (!Array.isArray(rows)) return null;
  let latest = null;
  for (const row of rows) {
    const iso = rocDateToISO(row?.Date ?? row?.date);
    if (iso && (!latest || iso > latest)) latest = iso;
  }
  return latest;
}

export function extractLatestYahooTaipeiDate(json) {
  const tsList = json?.chart?.result?.[0]?.timestamp;
  if (!Array.isArray(tsList) || tsList.length === 0) return null;
  let latest = null;
  for (const ts of tsList) {
    const num = Number(ts);
    if (!Number.isFinite(num) || num <= 0) continue;
    const iso = getTaipeiTodayISO(new Date(num * 1000));
    if (iso && (!latest || iso > latest)) latest = iso;
  }
  return latest;
}

async function fetchJsonWithTimeout(url, timeoutMs = 12000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'stock-ledger-ai-demo-scheduler/1.0',
        Accept: 'application/json',
      },
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

async function detectLatestTradingDate() {
  const sources = [
    {
      name: 'TWSE RWD FMTQIK',
      url: 'https://www.twse.com.tw/rwd/zh/afterTrading/FMTQIK?response=json',
      extract: extractLatestTwseRwdDate,
    },
    {
      name: 'TWSE OpenAPI FMTQIK',
      url: 'https://openapi.twse.com.tw/v1/exchangeReport/FMTQIK',
      extract: extractLatestTwseOpenApiDate,
    },
    {
      name: 'Yahoo ^TWII',
      url: 'https://query1.finance.yahoo.com/v8/finance/chart/%5ETWII?interval=1d&range=5d',
      extract: extractLatestYahooTaipeiDate,
    },
  ];

  const errors = [];
  for (const src of sources) {
    try {
      const json = await fetchJsonWithTimeout(src.url, 12000);
      const latestDate = src.extract(json);
      if (latestDate) {
        return { ok: true, source: src.name, latestDate, errors };
      }
      errors.push(`${src.name}: 未取得有效日期`);
    } catch (err) {
      errors.push(`${src.name}: ${err?.message || err}`);
    }
  }
  return { ok: false, source: null, latestDate: null, errors };
}

function writeGithubOutput(key, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  fs.appendFileSync(outFile, `${key}=${value}\n`, 'utf8');
}

function runSelfTest() {
  assert.strictEqual(rocDateToISO('115/12/30'), '2026-12-30');
  assert.strictEqual(rocDateToISO('1151230'), '2026-12-30');
  assert.strictEqual(rocDateToISO('115/1/5'), '2026-01-05');
  assert.strictEqual(rocDateToISO('115/02/30'), null);
  assert.strictEqual(rocDateToISO('invalid'), null);
  assert.strictEqual(rocDateToISO(null), null);

  assert.strictEqual(
    getTaipeiTodayISO(new Date('2026-12-30T10:00:00Z')),
    '2026-12-30'
  );
  assert.strictEqual(
    getTaipeiTodayISO(new Date('2026-12-29T16:30:00Z')),
    '2026-12-30'
  );

  assert.strictEqual(
    extractLatestTwseRwdDate({ data: [['115/12/29', '1'], ['115/12/30', '2']] }),
    '2026-12-30'
  );
  assert.strictEqual(
    extractLatestTwseOpenApiDate([{ Date: '1151229' }, { Date: '1151230' }]),
    '2026-12-30'
  );
  assert.strictEqual(
    extractLatestYahooTaipeiDate({
      chart: { result: [{ timestamp: [Math.floor(Date.parse('2026-12-29T05:30:00Z') / 1000), Math.floor(Date.parse('2026-12-30T05:30:00Z') / 1000)] }] },
    }),
    '2026-12-30'
  );

  const today = '2026-12-30';
  assert.strictEqual(extractLatestTwseRwdDate({ data: [['115/12/30']] }) === today, true);
  assert.strictEqual(extractLatestTwseRwdDate({ data: [['115/12/29']] }) === today, false);
  console.log('[check_twse_trading_day] self-test PASSED');
}

async function main() {
  if (process.argv.includes('--self-test')) {
    runSelfTest();
    return;
  }

  const todayISO = getTaipeiTodayISO();
  const result = await detectLatestTradingDate();
  if (!result.ok) {
    console.warn(`[check_twse_trading_day] 無法取得最新交易日，略過排程部署。今日(台灣)=${todayISO}；錯誤=${result.errors.join(' | ')}`);
    writeGithubOutput('is_trading_day', 'false');
    return;
  }

  const isTradingDay = result.latestDate === todayISO;
  console.log(
    `[check_twse_trading_day] 今日(台灣)=${todayISO}，最新交易日=${result.latestDate}（來源：${result.source}）→ ${isTradingDay ? '開盤日，執行更新' : '休市日，略過部署'}`
  );
  writeGithubOutput('is_trading_day', isTradingDay ? 'true' : 'false');
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    console.warn('[check_twse_trading_day] 非預期錯誤，略過本次排程部署：', err?.message || err);
    writeGithubOutput('is_trading_day', 'false');
  });
}
