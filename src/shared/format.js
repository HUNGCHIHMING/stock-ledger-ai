export function bytesToB64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function b64ToBytes(b64) {
  const bin = atob(b64);
  const u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return u8;
}

export function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isValidStockCode(code) {
  return /^[0-9A-Z._-]{1,12}$/.test(String(code ?? '').trim());
}

export function isValidIsoDate(s) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? '').trim());
}

export function sanitizeSafeHref(href) {
  const raw = String(href ?? '').trim();
  if (!raw) return { href: '', isExternal: false };
  const stripped = raw.replace(/[\u0000-\u001f\u007f\s]+/g, '');
  if (/^(?:javascript|data|vbscript):/i.test(stripped)) {
    return { href: '', isExternal: false };
  }
  const isExternal = /^(?:https?:\/\/|\/\/)/i.test(raw);
  return { href: raw, isExternal };
}

export function maskKey(k) {
  const s = String(k || '').trim();
  if (!s) return '';
  return s.length <= 4 ? '••••' : `••••${s.slice(-4)}`;
}

export function todayLocalISO(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatNum(val, digits = 0) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '--';
  return n.toLocaleString('zh-TW', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatTwd(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '--';
  const sign = n < 0 ? '-' : '';
  return `${sign}NT$ ${Math.abs(Math.round(n)).toLocaleString('zh-TW')}`;
}

export function formatPct(val, digits = 2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '--';
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toFixed(digits)}%`;
}
