import {
  KDF_ITERATIONS,
  REC_KDF_ITERATIONS,
  REC_ALPHABET,
  VAULT_MAGIC,
} from '../shared/constants.js';
import { bytesToB64, b64ToBytes } from '../shared/format.js';
import { triggerBlobDownload } from '../shared/dom.js';

const te = new TextEncoder();
const td = new TextDecoder();

const MIN_KDF_ITER = 100000;
const MAX_KDF_ITER = 2000000;
const MAX_DECOMPRESSED_BYTES = 64 * 1024 * 1024;

export function validateKdfIterations(iter) {
  const n = Number(iter);
  if (!Number.isInteger(n) || n < MIN_KDF_ITER || n > MAX_KDF_ITER) {
    throw new Error(`金庫 KDF 迭代次數異常（${iter}），拒絕解密`);
  }
  return n;
}

function buildEnvelopeAad(env) {
  const rec = env.recovery && typeof env.recovery === 'object' ? env.recovery : null;
  let recTag = '';
  if (rec) {
    if (Number(env.v) >= 3) {
      recTag = `${rec.v || 1}:${rec.iter || ''}:${rec.salt || ''}:${rec.iv || ''}:${rec.wk || ''}:${rec.hint || ''}`;
    } else {
      recTag = `${rec.v || 1}:${rec.salt || ''}:${rec.hint || ''}`;
    }
  }
  return te.encode(
    `${env.magic}|v=${env.v}|comp=${env.comp || 'none'}|kdf=${env.kdf || 'PBKDF2-SHA256'}|iter=${env.iter}|salt=${env.salt || ''}|rec=${recTag}`,
  );
}

function buildRecoveryAad(saltB64) {
  return te.encode(`recovery-wrap-v2|${saltB64 || ''}`);
}

export function getSubtle() {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('目前瀏覽器不支援 WebCrypto 加密引擎（請使用新版 Chrome / Edge）');
  return s;
}

export async function deriveRawKeyBytes(password, saltBytes, iterations = KDF_ITERATIONS) {
  const subtle = getSubtle();
  const baseKey = await subtle.importKey('raw', te.encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: saltBytes, iterations },
    baseKey,
    256,
  );
  return new Uint8Array(bits);
}

export async function importAesKeyNonExtractable(rawBytes) {
  return getSubtle().importKey('raw', rawBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function compressBytes(u8) {
  if (typeof globalThis.CompressionStream === 'function') {
    try {
      const cs = new globalThis.CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      writer.write(u8);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return { bytes: new Uint8Array(buf), comp: 'gzip' };
    } catch (_) {}
  }
  return { bytes: u8, comp: 'none' };
}

export async function decompressBytes(u8, comp) {
  if (comp === 'gzip') {
    if (typeof globalThis.DecompressionStream !== 'function') {
      throw new Error('瀏覽器不支援 DecompressionStream 解壓縮');
    }
    const ds = new globalThis.DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(u8).catch(() => {});
    const closePromise = writer.close().catch(() => {});
    const reader = ds.readable.getReader();
    const chunks = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_DECOMPRESSED_BYTES) {
          try { await reader.cancel(); } catch (_) {}
          throw new Error('解密後資料體積超過安全上限（64 MB），已中止載入');
        }
        chunks.push(value);
      }
    } finally {
      try { await Promise.all([writePromise, closePromise]); } catch (_) {}
    }
    const out = new Uint8Array(totalBytes);
    let offset = 0;
    for (const ch of chunks) {
      out.set(ch, offset);
      offset += ch.byteLength;
    }
    return out;
  }
  if (u8 && u8.byteLength > MAX_DECOMPRESSED_BYTES) {
    throw new Error('解密後資料體積超過安全上限（64 MB），已中止載入');
  }
  return u8;
}

export function generateRecoveryKey() {
  const rnd = globalThis.crypto.getRandomValues(new Uint8Array(32));
  let raw = '';
  for (let i = 0; i < 32; i++) raw += REC_ALPHABET[rnd[i] & 31];
  const groups = [];
  for (let i = 0; i < 32; i += 4) groups.push(raw.slice(i, i + 4));
  return `TWST-${groups.join('-')}`;
}

export function normalizeRecoveryKey(str) {
  return String(str || '')
    .toUpperCase()
    .replace(/^TWST-?/i, '')
    .replace(/[^A-Z2-9]/g, '');
}

export async function wrapVaultRawKeyWithRecovery(rawVaultBytes, recKeyStr) {
  const norm = normalizeRecoveryKey(recKeyStr);
  if (norm.length !== 32) throw new Error('救援金鑰格式不正確');
  const recSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const recIv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const saltB64 = bytesToB64(recSalt);
  const wrapBytes = await deriveRawKeyBytes(norm, recSalt, REC_KDF_ITERATIONS);
  const wrapKey = await importAesKeyNonExtractable(wrapBytes);
  wrapBytes.fill(0);
  const wkBuf = await getSubtle().encrypt(
    { name: 'AES-GCM', iv: recIv, additionalData: buildRecoveryAad(saltB64) },
    wrapKey,
    rawVaultBytes,
  );
  return {
    v: 2,
    iter: REC_KDF_ITERATIONS,
    salt: saltB64,
    iv: bytesToB64(recIv),
    wk: bytesToB64(new Uint8Array(wkBuf)),
    hint: norm.slice(-4),
    updatedAt: new Date().toISOString(),
  };
}

export async function unwrapVaultRawKeyWithRecovery(recoveryObj, recKeyStr) {
  const norm = normalizeRecoveryKey(recKeyStr);
  if (norm.length !== 32) throw new Error('緊急救援金鑰長度或格式不符（應為 TWST-XXXX-... 共 32 碼英數）');
  if (!recoveryObj || !recoveryObj.salt || !recoveryObj.iv || !recoveryObj.wk) {
    throw new Error('金庫未設定救援金鑰或格式損毀');
  }
  const recSalt = b64ToBytes(recoveryObj.salt);
  const recIv = b64ToBytes(recoveryObj.iv);
  const wkBytes = b64ToBytes(recoveryObj.wk);
  const iter = validateKdfIterations(recoveryObj.iter);
  const wrapBytes = await deriveRawKeyBytes(norm, recSalt, iter);
  const wrapKey = await importAesKeyNonExtractable(wrapBytes);
  wrapBytes.fill(0);
  try {
    const decryptParams = { name: 'AES-GCM', iv: recIv };
    if (Number(recoveryObj.v) >= 2) {
      decryptParams.additionalData = buildRecoveryAad(recoveryObj.salt);
    }
    const ptBuf = await getSubtle().decrypt(decryptParams, wrapKey, wkBytes);
    return new Uint8Array(ptBuf);
  } catch (_) {
    throw new Error('緊急救援金鑰錯誤，無法解開金庫（請檢查是否少字或誤輸入不同金庫之金鑰）');
  }
}

export function downloadRecoveryKitTxt(recKeyStr, nsId) {
  const d = new Date().toISOString().slice(0, 10);
  const txt = [
    '====================================================================',
    '台股投資組合與看盤系統 — 緊急救援金鑰（Emergency Recovery Key）',
    '====================================================================',
    `建立日期：${new Date().toLocaleString('zh-TW')}`,
    `金庫命名空間 ID：${nsId || '--'}`,
    '',
    '【緊急救援金鑰（忘記主密碼時用於無損救回全部資料並重設主密碼）】',
    '',
    `  ${recKeyStr}`,
    '',
    '【重要使用說明與保管建議】',
    '1. 本金鑰與主密碼具備同等解鎖權限：只要擁有此金鑰＋加密金庫，即使忘記主密碼也能救回所有帳務與筆記。',
    '2. 請將本檔案存放在與本機資料夾「不同位置」的異地安全空間（例如：密碼管理器 1Password/Bitwarden、加密隨身碟或個人專屬異地保險箱），切勿放入公開 Git 儲存庫（Repo）。',
    '3. 若變更過「主密碼」，系統會同時換發一組新的救援金鑰，請以最新版取代舊檔。',
    '====================================================================',
    '',
  ].join('\n');
  triggerBlobDownload(`twstock_recovery_kit_${d}_${nsId || 'vault'}.txt`, txt, 'text/plain;charset=utf-8');
}

export async function encryptPayload(aesKey, obj, saltB64, iterations = KDF_ITERATIONS, recoveryWrap = null) {
  const iter = validateKdfIterations(iterations);
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const rawPt = te.encode(JSON.stringify(obj));
  const { bytes: pt, comp } = await compressBytes(rawPt);
  const envMeta = {
    magic: VAULT_MAGIC,
    v: 3,
    comp,
    kdf: 'PBKDF2-SHA256',
    iter,
    salt: saltB64,
    recovery: recoveryWrap || null,
  };
  const ctBuf = await getSubtle().encrypt(
    { name: 'AES-GCM', iv, additionalData: buildEnvelopeAad(envMeta) },
    aesKey,
    pt,
  );
  return {
    ...envMeta,
    iv: bytesToB64(iv),
    ct: bytesToB64(new Uint8Array(ctBuf)),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptEnvelopeWithKey(aesKey, env) {
  if (!env || env.magic !== VAULT_MAGIC || !env.iv || !env.ct) {
    throw new Error('金庫格式無效或已損毀');
  }
  validateKdfIterations(env.iter);
  const iv = b64ToBytes(env.iv);
  const ct = b64ToBytes(env.ct);
  const decryptParams = { name: 'AES-GCM', iv };
  if (Number(env.v) >= 2) {
    decryptParams.additionalData = buildEnvelopeAad(env);
  }
  const ptBuf = await getSubtle().decrypt(decryptParams, aesKey, ct);
  const ptBytes = await decompressBytes(new Uint8Array(ptBuf), env.comp || 'none');
  const parsed = JSON.parse(td.decode(ptBytes));
  if (!parsed || typeof parsed.store !== 'object') {
    throw new Error('金庫內容結構異常');
  }
  return parsed;
}
