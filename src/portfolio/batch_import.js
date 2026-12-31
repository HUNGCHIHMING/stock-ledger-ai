import { escapeHtml } from '../shared/format.js';
import { registerDynamicStocks } from '../shared/tw_stocks_dict.js';
import { calcTradeFees, inferDefaultCategoryByCode, isEtfCategory, todayLocalISO } from './engine.js';

export function normalizeImportDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 20000 && raw <= 80000) {
    const utc = new Date(Math.round((raw - 25569) * 86400000));
    if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
  }
  const s = String(raw).trim();
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const num = parseFloat(s);
    if (num >= 20000 && num <= 80000) {
      const utc = new Date(Math.round((num - 25569) * 86400000));
      if (!isNaN(utc.getTime())) return utc.toISOString().slice(0, 10);
    }
  }
  let y;
  let m;
  let d;
  const m1 = s.match(/^(\d{3,4})[\/.\-](\d{1,2})[\/.\-](\d{1,2})(?:[\sT].*)?$/);
  const mZh = !m1 ? s.match(/^(\d{3,4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?(?:\s.*)?$/) : null;
  if (m1 || mZh) {
    const hit = m1 || mZh;
    y = parseInt(hit[1], 10);
    m = parseInt(hit[2], 10);
    d = parseInt(hit[3], 10);
    if (y < 1900) y += 1911;
  } else {
    const m2 = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m2) return null;
    y = parseInt(m2[1], 10);
    m = parseInt(m2[2], 10);
    d = parseInt(m2[3], 10);
  }
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function parseImportNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : NaN;
  let s = String(raw)
    .replace(/[\u2212\uFF0D]/g, '-')
    .replace(/TWD|元|[,\s$NT＋+]/gi, '')
    .trim();
  const paren = s.match(/^[（(]([^()]+)[)）]$/);
  if (paren) s = `-${paren[1]}`;
  if (!s || s === '-' || s === '--') return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function parseImportBool(raw) {
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw === 1;
  return /^(true|1|y|yes|是|已含|已計入|連動|已連動|v|✓)$/i.test(String(raw ?? '').trim());
}

function parseDelimitedRows(text, delimiter) {
  const rows = [];
  let row = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (inQ && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (ch === delimiter && !inQ) {
      row.push(cur.trim());
      cur = '';
    } else if (ch === '\n' && !inQ) {
      row.push(cur.trim());
      if (row.some((c) => c !== '')) rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  row.push(cur.trim());
  if (row.some((c) => c !== '')) rows.push(row);
  return rows;
}

function stripCommentLines(cleanText) {
  const lines = cleanText.split('\n');
  const kept = [];
  let inQ = false;
  for (const line of lines) {
    if (!inQ) {
      const t = line.trim();
      if (t.length === 0 || t.startsWith('#')) continue;
    }
    kept.push(line);
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') {
        if (inQ && line[i + 1] === '"') i++;
        else inQ = !inQ;
      }
    }
  }
  return kept.join('\n');
}

function detectTabularDelimiter(cleanText) {
  const sampleLines = cleanText.split('\n').slice(0, 8);
  let tabCount = 0;
  let commaCount = 0;
  let linesWithTab = 0;
  for (const line of sampleLines) {
    let inQ = false;
    let rowHasTab = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') i++;
        else inQ = !inQ;
      } else if (!inQ) {
        if (ch === '\t') {
          tabCount++;
          rowHasTab = true;
        } else if (ch === ',') {
          commaCount++;
        }
      }
    }
    if (rowHasTab) linesWithTab++;
  }
  if (tabCount > 0 && (tabCount >= commaCount || linesWithTab === sampleLines.length)) {
    return '\t';
  }
  return ',';
}

export function parseClipboardTabular(rawText) {
  const normalized = String(rawText ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed) return { format: 'EMPTY', delimiter: null, rows: [] };
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : (parsed.transactions || parsed.dayTrades || parsed.rows || []);
      if (Array.isArray(arr)) {
        return { format: 'JSON', delimiter: null, rows: arr };
      }
    } catch (_) {}
  }
  const clean = stripCommentLines(normalized);
  if (!clean.trim()) return { format: 'EMPTY', delimiter: null, rows: [] };
  const delimiter = detectTabularDelimiter(clean);
  const rows = parseDelimitedRows(clean, delimiter);
  return {
    format: delimiter === '\t' ? 'TSV' : 'CSV',
    delimiter,
    rows,
  };
}

export function parseTabularText(rawText) {
  const res = parseClipboardTabular(rawText);
  if (res.format === 'JSON') {
    const clean = stripCommentLines(
      String(rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    );
    if (!clean.trim()) return [];
    return parseDelimitedRows(clean, detectTabularDelimiter(clean));
  }
  return res.rows;
}

export function normHeaderToken(h) {
  return String(h ?? '')
    .replace(/（[^）]*）|\([^)]*\)/g, '')
    .replace(/[\s*_／\/\-]+/g, '')
    .toLowerCase();
}

export function resolveAliasColMap(headerRow, aliasGroups) {
  const map = {};
  let matched = 0;
  headerRow.forEach((cell, idx) => {
    const tok = normHeaderToken(cell);
    if (!tok) return;
    for (const [key, aliases] of Object.entries(aliasGroups)) {
      if (aliases.some((a) => tok === normHeaderToken(a))) {
        if (map[key] === undefined) {
          map[key] = idx;
          matched++;
        }
        break;
      }
    }
  });
  return { map, matched };
}

export const TX_COL_ALIASES = {
  date: ['交易日期', '日期', '成交日期', 'date', 'tradeDate'],
  code: ['股票代號', '代號', '股號', '證券代號', 'code', 'stockId', 'symbol', 'ticker'],
  name: ['股名', '股票名稱', '名稱', '證券名稱', 'name'],
  category: ['類別', '分類', 'category'],
  market: ['市場別', '市場', 'market'],
  type: ['交易類型', '類型', '買賣別', '類別操作', 'type', 'action', 'side'],
  price: ['成交價格', '成交價', '單價', '價格', 'price'],
  shares: ['股數', '成交股數', '數量', 'shares', 'qty', 'quantity'],
  discount: ['手續費折數', '折數', 'discount'],
  minFee: ['最低手續費', '低消', 'minFee'],
  isDayTrade: ['當沖減半稅', '當沖減半', '當沖', 'isDayTrade'],
  feeBefore: ['折扣前手續費', '原手續費', 'feeBefore'],
  fee: ['折扣後手續費', '手續費', 'fee'],
  tax: ['證交稅', '交易稅', '稅額', 'tax'],
  dividend: ['現金股利總額', '現金股利', '股利', '配息金額', 'dividend'],
  incomeTax: ['所得稅補充保費', '所得稅與補充保費', '所得稅', '補充保費', '二代健保', 'incomeTax'],
  wireFee: ['匯款手續費', '匯費', 'wireFee'],
  netCashflow: ['淨現金流', '交割金額', '淨額', 'netCashflow'],
  marginLoan: ['融資金額', '償還融資', '融資本金', 'marginLoan'],
  shortMargin: ['融券保證金', '保證金', 'shortMargin'],
  shortCollateral: ['融券擔保品', '擔保品', 'shortCollateral'],
  borrowFee: ['借券費', '標借費', 'borrowFee'],
  interest: ['融資利息', '融券利息', '利息', 'interest'],
};

export const DT_COL_ALIASES = {
  date: ['交易日期', '日期', 'date'],
  code: ['股票代號', '代號', '股號', 'code', 'symbol', 'ticker'],
  name: ['股名', '股票名稱', '名稱', 'name'],
  codeOrName: ['股票代號或股名', '代號或股名', '標的', 'codeOrName'],
  netPnl: ['當沖淨損益', '淨損益', '損益', 'netPnl', 'pnl', 'p&l', 'profit'],
  linkedToLedger: ['已含於個股明細', '已另記於個股明細', '連動個股明細', '連動', '不重複計入淨值', 'linkedToLedger', 'linked'],
  note: ['備註', '說明', 'note'],
};

export function normalizeTxType(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  if (!s) return null;
  if (['融資買進', '資買', '融資買', 'margin_buy', 'marginbuy'].includes(s)) return '融資買進';
  if (['融資賣出', '資賣', '融資賣', 'margin_sell', 'marginsell'].includes(s)) return '融資賣出';
  if (['現金償還', '現償', '融資現償', 'repay', 'margin_repay'].includes(s)) return '現金償還';
  if (['融券賣出', '券賣', '融券賣', '放空', 'short_sell', 'shortsell'].includes(s)) return '融券賣出';
  if (['融券買進', '券買', '融券回補', '回補', 'short_cover', 'shortcover'].includes(s)) return '融券買進';
  if (['買進', '買', 'buy', 'b'].includes(s) || (s.includes('買') && !s.includes('賣'))) return '買進';
  if (['賣出', '賣', 'sell', 's', '當沖賣出', '現股當沖賣'].includes(s) || (s.includes('賣') && !s.includes('買'))) return '賣出';
  if (['配息', '現金股利', '股息', '除息', 'dividend', 'cash'].includes(s)) return '配息';
  if (['配股', '股票股利', '除權', 'stock_dividend', 'stock'].includes(s)) return '配股';
  return null;
}

export function normalizeImportMarket(raw, fallback = 'TWSE') {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  if (/tpex|otc|上櫃/i.test(s)) return 'TPEx';
  if (/twse|tse|上市/i.test(s)) return 'TWSE';
  return fallback;
}

export function buildTxSignature(tx) {
  return [
    String(tx.date || ''),
    String(tx.code || '').toUpperCase(),
    String(tx.type || ''),
    Math.round((Number(tx.price) || 0) * 100),
    Math.round((Number(tx.shares) || 0) * 100),
    Math.round(Number(tx.netCashflow) || 0),
    Math.round((Number(tx.dividend) || 0) * 100),
  ].join('|');
}

export function buildDayTradeSignature(dt) {
  const idPart = String(dt.code || dt.name || '').trim().toUpperCase();
  return `${dt.date}|${idPart}|${Math.round(Number(dt.netPnl) || 0)}`;
}

export function parseBatchTransactionsRows(input, existingStocks = [], existingTxs = []) {
  const stockMap = new Map((existingStocks || []).map((s) => [String(s.code || '').toUpperCase(), s]));
  const existingSigCounts = new Map();
  for (const tx of existingTxs || []) {
    const sig = buildTxSignature(tx);
    existingSigCounts.set(sig, (existingSigCounts.get(sig) || 0) + 1);
  }
  const validRows = [];
  const errors = [];
  let duplicateCount = 0;

  if (!Array.isArray(input) || input.length === 0) {
    return { validRows, duplicateCount, errors };
  }

  const isObjectList = !Array.isArray(input[0]) && typeof input[0] === 'object' && input[0] !== null;
  let records = [];

  if (isObjectList) {
    records = input.map((obj, idx) => {
      const keys = Object.keys(obj);
      const { map } = resolveAliasColMap(keys, TX_COL_ALIASES);
      const get = (field) => {
        if (Object.prototype.hasOwnProperty.call(obj, field)) return obj[field];
        const colIdx = map[field];
        return colIdx !== undefined ? obj[keys[colIdx]] : undefined;
      };
      return { rowNum: idx + 1, raw: obj, get };
    });
  } else {
    const { map, matched } = resolveAliasColMap(input[0], TX_COL_ALIASES);
    const hasHeader = matched >= 2;
    const startIdx = hasHeader ? 1 : 0;
    const colOrder = hasHeader
      ? null
      : normalizeTxType(input[0][3])
      ? ['date', 'code', 'name', 'type', 'price', 'shares', 'discount', 'isDayTrade', 'fee', 'tax', 'dividend', 'incomeTax', 'wireFee', 'netCashflow']
      : ['date', 'code', 'name', 'category', 'market', 'type', 'price', 'shares', 'discount', 'minFee', 'isDayTrade', 'fee', 'tax', 'dividend', 'incomeTax', 'wireFee', 'netCashflow'];

    for (let i = startIdx; i < input.length; i++) {
      const arr = input[i] || [];
      if (!arr.some((c) => String(c ?? '').trim() !== '')) continue;
      const get = (field) => {
        const idx = hasHeader ? map[field] : colOrder.indexOf(field);
        return idx !== undefined && idx >= 0 ? arr[idx] : undefined;
      };
      records.push({ rowNum: i + 1, raw: arr, get });
    }
  }

  for (const rec of records) {
    const { rowNum, raw, get } = rec;
    const date = normalizeImportDate(get('date'));
    const code = String(get('code') ?? '').trim().toUpperCase();
    const rawType = String(get('type') ?? '').trim();
    const type = normalizeTxType(rawType);

    if (!date) {
      errors.push({ rowNum, message: `無法辨識交易日期「${get('date') ?? ''}」`, raw });
      continue;
    }
    if (!code || !/^[0-9A-Z]+$/i.test(code)) {
      errors.push({ rowNum, message: `股票代號無效「${get('code') ?? ''}」`, raw });
      continue;
    }
    if (!type) {
      errors.push({ rowNum, message: `無法辨識交易類型「${rawType}」（限：買進/賣出/融資買進/融資賣出/現金償還/融券賣出/融券買進/配息/配股）`, raw });
      continue;
    }

    const existSt = stockMap.get(code);
    const name = String(get('name') ?? '').trim() || (existSt ? existSt.name : code);
    const category = String(get('category') ?? '').trim() || (existSt ? existSt.category : inferDefaultCategoryByCode(code));
    const market = normalizeImportMarket(get('market'), existSt ? existSt.market : 'TWSE');

    const priceVal = parseImportNumber(get('price'));
    const sharesVal = parseImportNumber(get('shares'));
    const discVal = parseImportNumber(get('discount'));
    const minFeeVal = parseImportNumber(get('minFee'));
    const isDayTrade = parseImportBool(get('isDayTrade')) || /當沖/.test(rawType);
    const feeBeforeVal = parseImportNumber(get('feeBefore'));
    const feeVal = parseImportNumber(get('fee'));
    const taxVal = parseImportNumber(get('tax'));
    const divVal = parseImportNumber(get('dividend'));
    const incTaxVal = parseImportNumber(get('incomeTax'));
    const wireVal = parseImportNumber(get('wireFee'));
    const netCfVal = parseImportNumber(get('netCashflow'));
    const marginLoanVal = parseImportNumber(get('marginLoan'));
    const shortMarginVal = parseImportNumber(get('shortMargin'));
    const shortCollateralVal = parseImportNumber(get('shortCollateral'));
    const borrowFeeVal = parseImportNumber(get('borrowFee'));
    const interestVal = parseImportNumber(get('interest'));

    const price = Number.isFinite(priceVal) && priceVal >= 0 ? priceVal : 0;
    const shares = Number.isFinite(sharesVal) && sharesVal >= 0 ? sharesVal : 0;
    const discount = Number.isFinite(discVal) && discVal > 0 ? discVal : 0.18;
    const minFee = Number.isFinite(minFeeVal) && minFeeVal >= 0 ? minFeeVal : 20;
    const dividend = Number.isFinite(divVal) && divVal >= 0 ? divVal : 0;
    const incomeTax = Number.isFinite(incTaxVal) && incTaxVal >= 0 ? incTaxVal : 0;
    const wireFee = type === '配息' ? (Number.isFinite(wireVal) && wireVal >= 0 ? wireVal : 10) : 0;

    const isPriceType = ['買進', '賣出', '融資買進', '融資賣出', '融券賣出', '融券買進'].includes(type);
    if (isPriceType && (price <= 0 || shares <= 0)) {
      errors.push({ rowNum, message: `${type} 紀錄必須填寫大於 0 的成交價格與股數`, raw });
      continue;
    }
    if (type === '配股' && shares <= 0) {
      errors.push({ rowNum, message: '配股紀錄必須填寫大於 0 的配發股數', raw });
      continue;
    }
    if (type === '配息' && dividend <= 0 && !Number.isFinite(netCfVal)) {
      errors.push({ rowNum, message: '配息紀錄必須填寫現金股利總額或淨現金流', raw });
      continue;
    }

    const autoCalc = calcTradeFees({
      type,
      code,
      name,
      date,
      price,
      shares,
      discount,
      minFee,
      category,
      market,
      isDayTrade: type === '賣出' && isDayTrade,
      dividend,
      incomeTax,
      wireFee,
      marginLoan: Number.isFinite(marginLoanVal) ? marginLoanVal : null,
      shortMargin: Number.isFinite(shortMarginVal) ? shortMarginVal : null,
      shortCollateral: Number.isFinite(shortCollateralVal) ? shortCollateralVal : null,
      borrowFee: Number.isFinite(borrowFeeVal) ? borrowFeeVal : null,
      interest: Number.isFinite(interestVal) ? interestVal : 0,
      fee: Number.isFinite(feeVal) ? feeVal : null,
    });
    const finalFeeBefore = Number.isFinite(feeBeforeVal) ? feeBeforeVal : autoCalc.feeBefore;
    const finalFee = Number.isFinite(feeVal) ? feeVal : autoCalc.fee;
    const finalTax = Number.isFinite(taxVal) ? taxVal : autoCalc.tax;
    let finalNetCf = autoCalc.netCashflow;
    if (Number.isFinite(netCfVal)) {
      finalNetCf = netCfVal;
    } else if (type === '買進' && Number.isFinite(feeVal)) {
      finalNetCf = -(price * shares + finalFee);
    } else if (type === '賣出' && (Number.isFinite(feeVal) || Number.isFinite(taxVal))) {
      finalNetCf = price * shares - finalFee - finalTax;
    } else if (type === '融資買進' && Number.isFinite(feeVal)) {
      finalNetCf = -(price * shares - autoCalc.marginLoan + finalFee);
    } else if (type === '融資賣出' && (Number.isFinite(feeVal) || Number.isFinite(taxVal))) {
      finalNetCf = price * shares - finalFee - finalTax - autoCalc.marginLoan - autoCalc.interest;
    } else if (type === '融券買進' && Number.isFinite(feeVal)) {
      finalNetCf = autoCalc.shortMargin + autoCalc.shortCollateral - (price * shares + finalFee) + autoCalc.interest;
    } else if (type === '配息' && Number.isFinite(netCfVal) === false) {
      finalNetCf = dividend - incomeTax - wireFee;
    }

    const txObj = {
      code,
      name,
      category,
      market,
      date,
      type,
      price: isPriceType ? price : 0,
      shares: type === '配息' ? 0 : shares,
      discount: Math.round(discount * 10000) / 10000,
      minFee: Math.round(minFee * 100) / 100,
      feeBefore: Math.round(finalFeeBefore * 100) / 100,
      fee: Math.round(finalFee * 100) / 100,
      tax: Math.round(finalTax * 100) / 100,
      dividend: type === '配息' ? Math.round(dividend * 100) / 100 : 0,
      incomeTax: type === '配息' ? Math.round(incomeTax * 100) / 100 : 0,
      wireFee: type === '配息' ? Math.round(wireFee * 100) / 100 : 0,
      netCashflow: Math.round(finalNetCf * 100) / 100,
    };
    if (['融資買進', '融資賣出', '現金償還'].includes(type)) {
      txObj.marginLoan = Math.round((autoCalc.marginLoan || 0) * 100) / 100;
      if (autoCalc.interest) txObj.interest = Math.round(autoCalc.interest * 100) / 100;
    }
    if (['融券賣出', '融券買進'].includes(type)) {
      txObj.shortMargin = Math.round((autoCalc.shortMargin || 0) * 100) / 100;
      txObj.shortCollateral = Math.round((autoCalc.shortCollateral || 0) * 100) / 100;
      if (autoCalc.borrowFee) txObj.borrowFee = Math.round(autoCalc.borrowFee * 100) / 100;
      if (autoCalc.interest) txObj.interest = Math.round(autoCalc.interest * 100) / 100;
    }

    const sig = buildTxSignature(txObj);
    const remaining = existingSigCounts.get(sig) || 0;
    const isDuplicate = remaining > 0;
    if (isDuplicate) {
      duplicateCount++;
      existingSigCounts.set(sig, remaining - 1);
    }

    validRows.push({ rowNum, isDuplicate, tx: txObj });
  }

  return { validRows, duplicateCount, errors };
}

export function parseBatchDayTradeRows(input, existingStocks = [], existingDayTrades = []) {
  const stockList = existingStocks || [];
  const existingSigCounts = new Map();
  for (const dt of existingDayTrades || []) {
    const sig = buildDayTradeSignature(dt);
    existingSigCounts.set(sig, (existingSigCounts.get(sig) || 0) + 1);
  }
  const validRows = [];
  const errors = [];
  let duplicateCount = 0;

  if (!Array.isArray(input) || input.length === 0) {
    return { validRows, duplicateCount, errors };
  }

  const isObjectList = !Array.isArray(input[0]) && typeof input[0] === 'object' && input[0] !== null;
  let records = [];

  if (isObjectList) {
    records = input.map((obj, idx) => {
      const keys = Object.keys(obj);
      const { map } = resolveAliasColMap(keys, DT_COL_ALIASES);
      const get = (field) => {
        if (Object.prototype.hasOwnProperty.call(obj, field)) return obj[field];
        const colIdx = map[field];
        return colIdx !== undefined ? obj[keys[colIdx]] : undefined;
      };
      return { rowNum: idx + 1, raw: obj, get };
    });
  } else {
    const { map, matched } = resolveAliasColMap(input[0], DT_COL_ALIASES);
    const hasHeader = matched >= 2;
    const startIdx = hasHeader ? 1 : 0;
    let colOrder = null;
    if (!hasHeader) {
      const col2IsNum = Number.isFinite(parseImportNumber(input[0][2]));
      colOrder = col2IsNum
        ? ['date', 'codeOrName', 'netPnl', 'linkedToLedger', 'note']
        : ['date', 'code', 'name', 'netPnl', 'linkedToLedger', 'note'];
    }

    for (let i = startIdx; i < input.length; i++) {
      const arr = input[i] || [];
      if (!arr.some((c) => String(c ?? '').trim() !== '')) continue;
      const get = (field) => {
        const idx = hasHeader ? map[field] : colOrder.indexOf(field);
        return idx !== undefined && idx >= 0 ? arr[idx] : undefined;
      };
      records.push({ rowNum: i + 1, raw: arr, get });
    }
  }

  for (const rec of records) {
    const { rowNum, raw, get } = rec;
    const date = normalizeImportDate(get('date'));
    const rawCode = String(get('code') ?? '').trim().toUpperCase();
    const rawName = String(get('name') ?? '').trim();
    const rawQuery = String(get('codeOrName') ?? '').trim();
    const q = rawCode || rawName || rawQuery;
    const netPnl = parseImportNumber(get('netPnl'));

    if (!date) {
      errors.push({ rowNum, message: `無法辨識交易日期「${get('date') ?? ''}」`, raw });
      continue;
    }
    if (!q) {
      errors.push({ rowNum, message: '缺少股票代號或股名', raw });
      continue;
    }
    if (!Number.isFinite(netPnl)) {
      errors.push({ rowNum, message: `當沖淨損益無效「${get('netPnl') ?? ''}」`, raw });
      continue;
    }

    const matchedSt = stockList.find(
      (s) => (rawCode && s.code === rawCode) || (rawName && s.name === rawName) || s.code === q.toUpperCase() || s.name === q
    );
    const code = rawCode || (matchedSt ? matchedSt.code : /^[0-9A-Z]+$/i.test(q) ? q.toUpperCase() : '');
    const name = rawName || (matchedSt ? matchedSt.name : q);
    const linked = parseImportBool(get('linkedToLedger'));
    const noteRaw = String(get('note') ?? '').trim();
    const dtObj = {
      date,
      code,
      name,
      netPnl,
      linkedToLedger: linked,
      note: noteRaw || (linked ? '已含於個股買賣明細' : '獨立當沖損益'),
    };

    const sig = buildDayTradeSignature(dtObj);
    const remaining = existingSigCounts.get(sig) || 0;
    const isDuplicate = remaining > 0;
    if (isDuplicate) {
      duplicateCount++;
      existingSigCounts.set(sig, remaining - 1);
    }

    validRows.push({ rowNum, isDuplicate, dayTrade: dtObj });
  }

  return { validRows, duplicateCount, errors };
}

export const TX_TEMPLATE_HEADERS = [
  '交易日期', '股票代號', '股名', '類別', '市場別', '交易類型',
  '成交價格', '股數', '手續費折數', '最低手續費', '當沖減半稅',
  '折扣後手續費', '證交稅', '現金股利總額', '所得稅補充保費', '匯款手續費',
  '淨現金流', '融資金額', '融券保證金', '融券擔保品', '借券費', '融資利息',
];

export const TX_TEMPLATE_SAMPLE_ROWS = [
  ['2026-06-15', '2330', '台積電', '個股', 'TWSE', '買進', 1050, 1000, 0.18, 20, '否', '', '', '', '', '', '', '', '', '', '', ''],
  ['2026-06-20', '2330', '台積電', '個股', 'TWSE', '賣出', 1120, 500, 0.18, 20, '否', '', '', '', '', '', '', '', '', '', '', ''],
  ['2026-07-02', '0050', '元大台灣50', 'ETF', 'TWSE', '買進', 192.5, 2000, 0.18, 20, '否', '', '', '', '', '', '', '', '', '', '', ''],
  ['2026-07-10', '2317', '鴻海', '個股', 'TWSE', '賣出', 215, 1000, 0.18, 20, '是', '', '', '', '', '', '', '', '', '', '', ''],
  ['2026-08-18', '2330', '台積電', '個股', 'TWSE', '配息', '', '', '', '', '', '', '', 4500, 0, 10, '', '', '', '', '', ''],
  ['2026-09-05', '2454', '聯發科', '個股', 'TWSE', '配股', '', 50, '', '', '', '', '', '', '', '', 0, '', '', '', '', ''],
];

export const DT_TEMPLATE_HEADERS = ['交易日期', '股票代號', '股名', '當沖淨損益', '已含於個股明細', '備註'];

export const DT_TEMPLATE_SAMPLE_ROWS = [
  ['2026-07-03', '2330', '台積電', 4200, '否', '早盤突破加碼當沖'],
  ['2026-07-10', '2317', '鴻海', -1850, '是', '已含於個股明細減半稅'],
  ['2026-07-15', '0050', '元大台灣50', 2600, '否', '獨立當沖紀錄'],
];

export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[\t\r\n ]*[=+\-@|]/.test(s) && !/^-?\d+(?:\.\d+)?$/.test(s.trim())) {
    s = "'" + s;
  }
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsvWithBom(headers, rows) {
  const lines = [];
  if (Array.isArray(headers) && headers.length > 0) {
    lines.push(headers.map(csvCell).join(','));
  }
  for (const r of Array.isArray(rows) ? rows : []) {
    if (Array.isArray(r)) lines.push(r.map(csvCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export function downloadTemplateCsv(filename, headers, sampleRows) {
  const csvContent = buildCsvWithBom(headers, sampleRows);
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadTemplateXlsx(filename, sheetName, headers, sampleRows, guideRows, showToast) {
  const XLSX = globalThis.XLSX;
  if (typeof XLSX === 'undefined') {
    if (typeof showToast === 'function') showToast('SheetJS 元件未載入，改以下載 CSV 範本', 'warn');
    downloadTemplateCsv(filename.replace(/\.xlsx$/i, '.csv'), headers, sampleRows);
    return;
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...sampleRows]), sheetName);
  if (guideRows && guideRows.length) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guideRows), '欄位說明');
  }
  XLSX.writeFile(wb, filename);
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const MAX_SHEET_ROWS = 20001;
const MAX_SHEET_COLS = 64;
const MAX_SHEET_COUNT = 20;

export async function readUploadedTabularFile(file, opts = {}) {
  if (!file) throw new Error('未選擇檔案');
  if (Number(file.size) > MAX_UPLOAD_BYTES) {
    throw new Error('檔案大小超過 15 MB 上限，請拆分後再匯入');
  }
  const XLSX = globalThis.XLSX;
  const mode = opts && (opts.mode === 'dt' || opts.mode === 'tx') ? opts.mode : '';
  const lower = (file.name || '').toLowerCase();
  if (/\.(xlsx|xls|ods|numbers)$/i.test(lower)) {
    if (typeof XLSX === 'undefined') throw new Error('SheetJS 未載入，無法讀取試算表檔');
    const buf = await file.arrayBuffer();
    if (lower.endsWith('.numbers')) {
      const head = new Uint8Array(buf.slice(0, 2));
      if (head.length < 2 || head[0] !== 0x50 || head[1] !== 0x4b) {
        throw new Error('無法讀取 .numbers 檔案（請確認在 Mac Numbers 儲存為「單一檔案」格式，或直接框選複製貼上）');
      }
    }
    let wb;
    try {
      wb = XLSX.read(buf, { type: 'array', sheetRows: MAX_SHEET_ROWS });
    } catch (err) {
      if (lower.endsWith('.numbers')) {
        throw new Error(`無法讀取 .numbers 檔案（請確認在 Mac Numbers 儲存為「單一檔案」格式，或直接框選複製貼上）：${err.message}`);
      }
      throw err;
    }
    if (!wb || !Array.isArray(wb.SheetNames) || wb.SheetNames.length === 0) {
      throw new Error('試算表檔案沒有工作表');
    }
    if (wb.SheetNames.length > MAX_SHEET_COUNT) {
      throw new Error(`試算表工作表數量超過 ${MAX_SHEET_COUNT} 張上限`);
    }

    const nonEmptySheets = [];
    for (const sName of wb.SheetNames) {
      const sheet = wb.Sheets[sName];
      if (!sheet) continue;
      if (sheet['!ref'] && XLSX.utils && typeof XLSX.utils.decode_range === 'function') {
        const range = XLSX.utils.decode_range(sheet['!ref']);
        const colCount = range.e.c - range.s.c + 1;
        if (colCount > MAX_SHEET_COLS) {
          throw new Error(`工作表「${sName}」欄數 (${colCount}) 超過 ${MAX_SHEET_COLS} 欄上限`);
        }
      }
      const mat = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
      const hasContent = mat.some((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
      if (hasContent) nonEmptySheets.push({ name: sName, data: mat });
    }

    let chosen = null;
    if (mode && nonEmptySheets.length > 0) {
      const preferredNames = mode === 'dt'
        ? ['當沖紀錄', '當沖', 'daytrades']
        : ['交易明細', '交易紀錄', 'transactions'];
      chosen = nonEmptySheets.find((s) => {
        const norm = String(s.name || '').trim().toLowerCase();
        return preferredNames.includes(norm);
      }) || null;

      if (!chosen) {
        const aliases = mode === 'dt' ? DT_COL_ALIASES : TX_COL_ALIASES;
        chosen = nonEmptySheets.find((s) => {
          const sampleRows = s.data.slice(0, 10);
          return sampleRows.some((row) => {
            if (!Array.isArray(row)) return false;
            const { map } = resolveAliasColMap(row, aliases);
            if (mode === 'dt') return map.date !== undefined && map.netPnl !== undefined;
            return map.date !== undefined && map.code !== undefined && map.type !== undefined;
          });
        }) || null;
      }
    }
    if (!chosen && nonEmptySheets.length > 0) {
      chosen = nonEmptySheets[0];
    }

    return {
      kind: 'matrix',
      format: lower.slice(lower.lastIndexOf('.') + 1).toUpperCase(),
      sheetName: chosen ? chosen.name : '',
      data: chosen ? chosen.data : [],
    };
  }
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  let text = new TextDecoder('utf-8').decode(rawBytes);
  if (text.includes('\uFFFD')) {
    try {
      const big5Text = new TextDecoder('big5').decode(rawBytes);
      if (!big5Text.includes('\uFFFD')) text = big5Text;
    } catch (_) {}
  }
  if (lower.endsWith('.json') || text.trim().startsWith('{') || text.trim().startsWith('[')) {
    const parsed = JSON.parse(text);
    const arr = Array.isArray(parsed)
      ? parsed
      : mode === 'dt'
      ? (parsed.data?.dayTrades || parsed.dayTrades || parsed.data?.transactions || parsed.transactions || parsed.rows || [])
      : (parsed.data?.transactions || parsed.transactions || parsed.data?.dayTrades || parsed.dayTrades || parsed.rows || []);
    if (!Array.isArray(arr)) throw new Error('JSON 必須為陣列或含 transactions / dayTrades 陣列');
    return { kind: 'json', format: 'JSON', data: arr };
  }
  const tabRes = parseClipboardTabular(text);
  return { kind: 'text', format: tabRes.format, text, data: tabRes.rows };
}

function createBatchImportController(cfg, showToast) {
  let pendingResult = null;
  let uploadedInput = null;
  let detectedSourceLabel = '';
  let isCommitting = false;
  const btnSingle = document.getElementById(cfg.btnSingleId);
  const btnBatch = document.getElementById(cfg.btnBatchId);
  const formEl = document.getElementById(cfg.formId);
  const panelEl = document.getElementById(cfg.panelId);
  const fileInp = document.getElementById(cfg.fileInpId);
  const pasteBtn = cfg.pasteBtnId ? document.getElementById(cfg.pasteBtnId) : null;
  const textEl = document.getElementById(cfg.textId);
  const skipChk = document.getElementById(cfg.skipChkId);
  const parseBtn = document.getElementById(cfg.parseBtnId);
  const commitBtn = document.getElementById(cfg.commitBtnId);
  const previewEl = document.getElementById(cfg.previewId);

  const activeCls = 'px-2.5 py-1 rounded-md font-semibold bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs transition';
  const idleCls = 'px-2.5 py-1 rounded-md font-medium text-slate-500 dark:text-slate-400 transition';

  function switchMode(mode) {
    const isBatch = mode === 'batch';
    formEl.classList.toggle('hidden', isBatch);
    panelEl.classList.toggle('hidden', !isBatch);
    btnSingle.className = isBatch ? idleCls : activeCls;
    btnBatch.className = isBatch ? activeCls : idleCls;
    if (isBatch && globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) {
      const warnId = `${cfg.panelId}_demoWarn`;
      if (!document.getElementById(warnId)) {
        const warn = document.createElement('div');
        warn.id = warnId;
        warn.className = 'rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200 mb-2';
        warn.textContent = '⚠ 線上示範環境（明文暫存於分頁記憶體），僅供測試範例檔，請勿匯入真實個人帳務';
        panelEl.insertBefore(warn, panelEl.firstChild);
      }
    }
  }

  function renderPreview() {
    if (!pendingResult) {
      previewEl.classList.add('hidden');
      commitBtn.disabled = true;
      return;
    }
    const skipDup = skipChk.checked;
    const targetRows = skipDup ? pendingResult.validRows.filter((r) => !r.isDuplicate) : pendingResult.validRows;
    commitBtn.disabled = targetRows.length === 0;

    const errs = pendingResult.errors || [];
    const fmtBadgeHtml = detectedSourceLabel
      ? `<span class="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400 font-medium">${escapeHtml(detectedSourceLabel)}</span>`
      : '';
    const summaryHtml = `
      <div class="flex flex-wrap items-center gap-2 text-[11px]">
        ${fmtBadgeHtml}
        <span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-semibold">可匯入 ${targetRows.length} 筆</span>
        <span class="px-2 py-0.5 rounded bg-amber-500/15 text-amber-400">重複 ${pendingResult.duplicateCount} 筆（${skipDup ? '已略過' : '將一併寫入'}）</span>
        ${errs.length > 0 ? `<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-400">格式錯誤 ${errs.length} 筆</span>` : ''}
      </div>
    `;
    const errHtml = errs.length > 0
      ? `<div class="max-h-24 overflow-y-auto text-[11px] text-rose-400 space-y-0.5">${errs.slice(0, 8).map((er) => `<div>第 ${er.rowNum} 列：${escapeHtml(er.message)}</div>`).join('')}${errs.length > 8 ? `<div>…其餘 ${errs.length - 8} 筆錯誤</div>` : ''}</div>`
      : '';
    const rowsHtml = pendingResult.validRows.length > 0
      ? `<div class="overflow-x-auto max-h-40"><table class="w-full text-[11px] text-left border-collapse">
          <thead class="border-b border-slate-200 dark:border-slate-700 text-slate-400">${cfg.previewHeadHtml}</thead>
          <tbody class="divide-y divide-slate-200/60 dark:divide-slate-800">${pendingResult.validRows.slice(0, 10).map((r) => cfg.previewRowHtml(r, skipDup)).join('')}</tbody>
        </table>${pendingResult.validRows.length > 10 ? `<div class="text-[10px] text-slate-400 pt-1">僅顯示前 10 筆，共解析 ${pendingResult.validRows.length} 筆</div>` : ''}</div>`
      : '';
    previewEl.innerHTML = summaryHtml + errHtml + rowsHtml;
    previewEl.classList.remove('hidden');
  }

  function runParse() {
    const rawText = textEl.value.trim();
    let input = uploadedInput;
    if (!input || rawText) {
      if (rawText) {
        const parsed = parseClipboardTabular(rawText);
        input = parsed.rows;
        detectedSourceLabel = parsed.format === 'TSV'
          ? 'TSV (Tab 分隔)'
          : parsed.format === 'CSV'
          ? 'CSV (逗號分隔)'
          : parsed.format === 'JSON'
          ? 'JSON'
          : '';
      } else {
        input = [];
        detectedSourceLabel = '';
      }
    }
    if (!input || input.length === 0) {
      pendingResult = { validRows: [], duplicateCount: 0, errors: [{ rowNum: 1, message: '沒有可解析的資料，請貼上多列資料或上傳檔案' }] };
      renderPreview();
      return null;
    }
    pendingResult = cfg.parseFn(input);
    renderPreview();
    return detectedSourceLabel;
  }

  btnSingle.addEventListener('click', () => switchMode('single'));
  btnBatch.addEventListener('click', () => switchMode('batch'));
  textEl.addEventListener('input', () => { uploadedInput = null; });
  textEl.addEventListener('paste', () => {
    uploadedInput = null;
    setTimeout(() => {
      if (textEl.value.trim()) runParse();
    }, 0);
  });
  if (pasteBtn) {
    pasteBtn.addEventListener('click', async () => {
      try {
        if (!navigator.clipboard || typeof navigator.clipboard.readText !== 'function') {
          throw new Error('clipboard_unavailable');
        }
        const clipText = await navigator.clipboard.readText();
        if (!clipText || !clipText.trim()) {
          textEl.focus();
          showToast('剪貼簿目前是空的，請先在 Google Sheets / Numbers / Excel 框選並複製資料列。', 'warn');
          return;
        }
        uploadedInput = null;
        textEl.value = clipText;
        const label = runParse();
        showToast(`已從剪貼簿貼上並解析（${label || '純文字'}）`, 'info');
      } catch (_) {
        textEl.focus();
        showToast('瀏覽器未授權直接讀取剪貼簿，請在輸入欄按 Ctrl+V（macOS ⌘+V）貼上，貼上後將自動解析。', 'info');
      }
    });
  }
  fileInp.addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      const res = await readUploadedTabularFile(f, { mode: cfg.mode });
      uploadedInput = res.data;
      detectedSourceLabel = res.kind === 'matrix'
        ? `試算表檔 (${res.format || 'SHEET'}${res.sheetName ? ` / ${res.sheetName}` : ''})`
        : res.format === 'TSV'
        ? 'TSV (Tab 分隔)'
        : res.format === 'CSV'
        ? 'CSV (逗號分隔)'
        : res.format || '';
      textEl.value = '';
      pendingResult = cfg.parseFn(res.data);
      renderPreview();
      showToast(`已解析檔案「${f.name}」`, 'info');
    } catch (err) {
      showToast(`讀取檔案失敗：${err.message}`, 'error');
    }
    e.target.value = '';
  });
  skipChk.addEventListener('change', renderPreview);
  parseBtn.addEventListener('click', runParse);
  commitBtn.addEventListener('click', async () => {
    if (isCommitting || !pendingResult) return;
    const skipDup = skipChk.checked;
    const rows = skipDup ? pendingResult.validRows.filter((r) => !r.isDuplicate) : pendingResult.validRows;
    if (rows.length === 0) return;
    pendingResult = null;
    uploadedInput = null;
    detectedSourceLabel = '';
    textEl.value = '';
    previewEl.classList.add('hidden');
    commitBtn.disabled = true;
    const maybePromise = cfg.onCommit(rows);
    if (maybePromise && typeof maybePromise.then === 'function') {
      isCommitting = true;
      const origHtml = commitBtn.innerHTML;
      commitBtn.disabled = true;
      commitBtn.textContent = cfg.committingLabel || '⏳ 匯入並更新最新行情中...';
      try {
        await maybePromise;
      } finally {
        isCommitting = false;
        commitBtn.innerHTML = origHtml;
        const hasValidPending = Boolean(
          pendingResult &&
            (skipChk.checked
              ? pendingResult.validRows.filter((r) => !r.isDuplicate)
              : pendingResult.validRows
            ).length > 0
        );
        commitBtn.disabled = !hasValidPending;
      }
    }
  });
}

export function bindBatchImportControllers(ctx) {
  const { fmtInt, fmtNum, fmtSigned, pnlClass, showToast } = ctx;

  createBatchImportController({
    mode: 'dt',
    btnSingleId: 'btnDtModeSingle',
    btnBatchId: 'btnDtModeBatch',
    formId: 'formAddDayTrade',
    panelId: 'dtBatchPanel',
    fileInpId: 'inputDtBatchFile',
    pasteBtnId: 'btnDtBatchPaste',
    textId: 'dtBatchText',
    skipChkId: 'chkDtBatchSkipDup',
    parseBtnId: 'btnDtBatchParse',
    commitBtnId: 'btnDtBatchCommit',
    previewId: 'dtBatchPreview',
    parseFn: (input) => {
      const appData = ctx.getAppData();
      return parseBatchDayTradeRows(input, appData.stocks, appData.dayTrades);
    },
    previewHeadHtml: '<tr><th class="py-1 pr-2">日期</th><th class="py-1 pr-2">標的</th><th class="py-1 pr-2 text-right">淨損益</th><th class="py-1 pr-2">口徑</th><th class="py-1">狀態</th></tr>',
    previewRowHtml: (r, skipDup) => {
      const d = r.dayTrade;
      const dimCls = r.isDuplicate && skipDup ? 'opacity-45 line-through' : '';
      const status = r.isDuplicate ? (skipDup ? '略過重複' : '重複仍匯入') : '新增';
      return `<tr class="${dimCls}"><td class="py-1 pr-2 font-mono">${escapeHtml(d.date)}</td><td class="py-1 pr-2">${escapeHtml(d.code)} ${escapeHtml(d.name)}</td><td class="py-1 pr-2 text-right tabular-nums ${pnlClass(d.netPnl)}">${fmtSigned(d.netPnl)}</td><td class="py-1 pr-2">${d.linkedToLedger ? '已含個股' : '獨立'}</td><td class="py-1">${status}</td></tr>`;
    },
    onCommit: (rows) => {
      const appData = ctx.getAppData();
      const ts = Date.now();
      rows.forEach((r, idx) => {
        appData.dayTrades.push({ id: `dt-${ts}-${idx}`, ...r.dayTrade });
      });
      ctx.saveState('批次匯入當沖紀錄', `批次匯入 ${rows.length} 筆當沖紀錄`);
      ctx.recomputeAndRenderAll();
      showToast(`已成功批次匯入 ${rows.length} 筆當沖紀錄！`, 'success');
    },
  }, showToast);

  createBatchImportController({
    mode: 'tx',
    btnSingleId: 'btnTxModeSingle',
    btnBatchId: 'btnTxModeBatch',
    formId: 'formAddTx',
    panelId: 'txBatchPanel',
    fileInpId: 'inputTxBatchFile',
    pasteBtnId: 'btnTxBatchPaste',
    textId: 'txBatchText',
    skipChkId: 'chkTxBatchSkipDup',
    parseBtnId: 'btnTxBatchParse',
    commitBtnId: 'btnTxBatchCommit',
    previewId: 'txBatchPreview',
    committingLabel: '⏳ 匯入並更新最新行情中...',
    parseFn: (input) => {
      const appData = ctx.getAppData();
      return parseBatchTransactionsRows(input, appData.stocks, appData.transactions);
    },
    previewHeadHtml: '<tr><th class="py-1 pr-2">日期</th><th class="py-1 pr-2">標的</th><th class="py-1 pr-2">類型</th><th class="py-1 pr-2 text-right">股數/價</th><th class="py-1 pr-2 text-right">淨現金流</th><th class="py-1">狀態</th></tr>',
    previewRowHtml: (r, skipDup) => {
      const t = r.tx;
      const dimCls = r.isDuplicate && skipDup ? 'opacity-45 line-through' : '';
      const status = r.isDuplicate ? (skipDup ? '略過重複' : '重複仍匯入') : '新增';
      const qtyTxt = t.type === '配息' ? `股利$${fmtInt(t.dividend)}` : `${fmtInt(t.shares)}@${fmtNum(t.price, 2)}`;
      return `<tr class="${dimCls}"><td class="py-1 pr-2 font-mono">${escapeHtml(t.date)}</td><td class="py-1 pr-2">${escapeHtml(t.code)} ${escapeHtml(t.name)}</td><td class="py-1 pr-2">${escapeHtml(t.type)}</td><td class="py-1 pr-2 text-right tabular-nums">${qtyTxt}</td><td class="py-1 pr-2 text-right tabular-nums ${pnlClass(t.netCashflow)}">${fmtSigned(t.netCashflow)}</td><td class="py-1">${status}</td></tr>`;
    },
    onCommit: (rows) => {
      const appData = ctx.getAppData();
      const ts = Date.now();
      const addedStocks = [];
      rows.forEach((r, idx) => {
        const t = r.tx;
        let st = appData.stocks.find((s) => s.code === t.code);
        if (!st) {
          st = {
            code: t.code,
            name: t.name,
            category: t.category,
            market: t.market,
            currentPrice: t.price > 0 ? t.price : 0,
            analysis: { thesis: '', outlook: '', catalysts: '', risks: '', targetPrice: null, stopLossPrice: null, updatedAt: todayLocalISO() },
            dividendInfo: { frequency: isEtfCategory(t.category, t.code) ? '季配/半年配' : '年配', nextDividend: { exDate: null, payDate: null, cashDividend: null, stockDividend: 0, status: '待公告', note: '' }, history: [], updatedAt: todayLocalISO() },
            financialReports: { quarterly: [], annual: [], aiAnalysis: { summary: '', model: '', updatedAt: '' }, updatedAt: todayLocalISO() },
          };
          appData.stocks.push(st);
          addedStocks.push(st);
        } else if (t.price > 0 && st.currentPrice <= 0) {
          st.currentPrice = t.price;
        }
        appData.transactions.push({
          id: `tx-${ts}-${idx}`,
          code: t.code,
          name: st.name,
          date: t.date,
          type: t.type,
          price: t.price,
          shares: t.shares,
          discount: t.discount,
          feeBefore: t.feeBefore,
          fee: t.fee,
          tax: t.tax,
          dividend: t.dividend,
          incomeTax: t.incomeTax,
          wireFee: t.wireFee,
          netCashflow: t.netCashflow,
          ...(t.marginLoan ? { marginLoan: t.marginLoan } : {}),
          ...(t.shortMargin ? { shortMargin: t.shortMargin } : {}),
          ...(t.shortCollateral ? { shortCollateral: t.shortCollateral } : {}),
          ...(t.borrowFee ? { borrowFee: t.borrowFee } : {}),
          ...(t.interest ? { interest: t.interest } : {}),
        });
      });
      if (addedStocks.length > 0) {
        registerDynamicStocks(addedStocks, true);
      }
      ctx.saveState('批次匯入交易明細', `批次匯入 ${rows.length} 筆交易／配息／配股`, { skipBackfillTrigger: true });
      ctx.recomputeAndRenderAll();
      if (typeof ctx.syncAfterLedgerChange === 'function') {
        const latestSummary = typeof ctx.getLatestSummary === 'function' ? ctx.getLatestSummary() : null;
        const hasOpenPositions = Boolean(
          latestSummary &&
            Array.isArray(latestSummary.stockMetrics) &&
            latestSummary.stockMetrics.some((m) => m.hasPosition || m.shares > 0 || (m.shortShares || 0) > 0)
        );
        if (hasOpenPositions) {
          showToast(`已批次匯入 ${rows.length} 筆交易明細，正在更新最新行情…`, 'info');
        } else {
          showToast(`已成功批次匯入 ${rows.length} 筆交易明細！`, 'success');
        }
        return ctx.syncAfterLedgerChange({ reason: 'batch_import', forceSnapshot: true, warnOnFail: true });
      }
      showToast(`已成功批次匯入 ${rows.length} 筆交易明細！`, 'success');
    },
  }, showToast);

  function closeExampleTemplatesModal() {
    document.getElementById('exampleTemplatesModal')?.classList.add('hidden');
  }

  function ensureExampleTemplatesModal() {
    let modal = document.getElementById('exampleTemplatesModal');
    if (modal) return modal;
    modal = document.createElement('div');
    modal.id = 'exampleTemplatesModal';
    modal.className = 'hidden fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', '下載批次匯入範例範本');
    modal.innerHTML =
      '<div class="w-full max-w-xl rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden text-xs text-slate-100">' +
      '<div class="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-3">' +
      '<div>' +
      '<h3 id="exampleTemplatesModalTitle" class="text-base font-bold">📥 下載範例範本</h3>' +
      '<p class="text-[11px] text-slate-400 mt-0.5">點擊即可直接下載檔案（相容 Excel / LibreOffice / Mac Numbers / Google Sheets）</p>' +
      '</div>' +
      '<button type="button" id="btnCloseExampleTemplatesModal" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700">✕</button>' +
      '</div>' +
      '<div id="exampleTemplatesModalBody" class="p-5 space-y-4"></div>' +
      '<div class="px-5 py-3 border-t border-slate-800 bg-slate-900/60 text-[11px] text-slate-400 leading-relaxed">' +
      '💡 瀏覽器基於安全限制無法直接喚起作業系統檔案總管；離線正式版的所有範本檔案也同步放在解壓目錄下的 <span class="font-mono text-sky-300">example/</span> 子資料夾中。' +
      '</div>' +
      '</div>';
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeExampleTemplatesModal();
    });
    modal.querySelector('#btnCloseExampleTemplatesModal')?.addEventListener('click', closeExampleTemplatesModal);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modal.classList.contains('hidden')) closeExampleTemplatesModal();
    });
    return modal;
  }

  function openExampleTemplatesModal(mode = 'tx') {
    const isDt = mode === 'dt';
    const base = isDt ? 'day_trading' : 'individual_stock_trading';
    const modal = ensureExampleTemplatesModal();
    const titleEl = modal.querySelector('#exampleTemplatesModalTitle');
    const bodyEl = modal.querySelector('#exampleTemplatesModalBody');
    if (titleEl) {
      titleEl.textContent = isDt ? '📥 下載當沖紀錄範例範本' : '📥 下載交易明細範例範本';
    }
    const blankFormats = [
      { ext: 'xlsx', label: 'Excel (.xlsx)', cls: 'bg-sky-600 hover:bg-sky-500 text-white' },
      { ext: 'csv', label: 'CSV (UTF-8 BOM)', cls: 'bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 border border-emerald-500/40' },
      { ext: 'ods', label: 'LibreOffice (.ods)', cls: 'bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100' },
      { ext: 'xls', label: '舊版 Excel (.xls)', cls: 'bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100' },
      { ext: 'numbers', label: 'Mac Numbers', cls: 'bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100' },
      { ext: 'json', label: 'JSON (.json)', cls: 'bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100' },
    ];
    const sampleFormats = [
      { ext: 'xlsx', label: '示範資料 (.xlsx)' },
      { ext: 'ods', label: '示範資料 (.ods)' },
      { ext: 'csv', label: '示範資料 (.csv)' },
      { ext: 'json', label: '示範資料 (.json)' },
    ];
    if (bodyEl) {
      bodyEl.innerHTML =
        '<div class="space-y-2">' +
        '<div class="font-semibold text-slate-200">1. 空白標準範本（直接填入自己的紀錄）</div>' +
        '<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">' +
        blankFormats
          .map((f) => {
            const fname = `${base}.${f.ext}`;
            if (f.ext === 'xlsx' || f.ext === 'csv') {
              return `<button type="button" data-gen-template="${isDt ? 'dt' : 'tx'}:${f.ext}" class="px-3 py-2 rounded-lg font-semibold text-center transition ${f.cls}">${escapeHtml(f.label)}</button>`;
            }
            return `<a href="./example/${encodeURIComponent(fname)}" download="${escapeHtml(fname)}" class="px-3 py-2 rounded-lg font-semibold text-center transition block ${f.cls}">${escapeHtml(f.label)}</a>`;
          })
          .join('') +
        '</div>' +
        '</div>' +
        '<div class="space-y-2 pt-2 border-t border-slate-800">' +
        '<div class="font-semibold text-slate-200">2. 含多筆示範資料的完整範例（測試批次匯入用）</div>' +
        '<div class="grid grid-cols-2 sm:grid-cols-4 gap-2">' +
        sampleFormats
          .map((f) => {
            const fname = `${base}_example.${f.ext}`;
            return `<a href="./example/${encodeURIComponent(fname)}" download="${escapeHtml(fname)}" class="px-2.5 py-2 rounded-lg font-medium text-center bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 transition block">${escapeHtml(f.label)}</a>`;
          })
          .join('') +
        '</div>' +
        '</div>';

      bodyEl.querySelectorAll('[data-gen-template]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [kind, ext] = String(btn.dataset.genTemplate || '').split(':');
          if (kind === 'dt') {
            if (ext === 'csv') downloadTemplateCsv('day_trading.csv', DT_TEMPLATE_HEADERS, DT_TEMPLATE_SAMPLE_ROWS);
            else downloadTemplateXlsx('day_trading.xlsx', '當沖紀錄', DT_TEMPLATE_HEADERS, DT_TEMPLATE_SAMPLE_ROWS, null, showToast);
          } else {
            if (ext === 'csv') downloadTemplateCsv('individual_stock_trading.csv', TX_TEMPLATE_HEADERS, TX_TEMPLATE_SAMPLE_ROWS);
            else downloadTemplateXlsx('individual_stock_trading.xlsx', '交易明細', TX_TEMPLATE_HEADERS, TX_TEMPLATE_SAMPLE_ROWS, null, showToast);
          }
          showToast(`已下載 ${kind === 'dt' ? '當沖紀錄' : '交易明細'} ${ext.toUpperCase()} 標準範本`, 'success');
        });
      });
    }
    modal.classList.remove('hidden');
  }

  document.getElementById('btnOpenDtExamples')?.addEventListener('click', (e) => {
    e.preventDefault();
    openExampleTemplatesModal('dt');
  });
  document.getElementById('btnOpenTxExamples')?.addEventListener('click', (e) => {
    e.preventDefault();
    openExampleTemplatesModal('tx');
  });
}
