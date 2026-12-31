import {
  VAULT_MAGIC,
  LEGACY_PREFIX,
  VAULT_KEY_PREFIX,
  DEFAULT_IDLE_MINUTES,
  DEFAULT_REMIND_DAYS,
  DEFAULT_REMIND_CHANGES,
  NON_VAULT_LOCAL_KEYS,
} from '../shared/constants.js';
import { getSubtle } from './crypto.js';

const te = new TextEncoder();

export function resolveVaultRootDir(loc = globalThis.location, doc = globalThis.document) {
  const pathPart = String((loc && loc.pathname) || '/').replace(/\\/g, '/');
  const defaultDir = pathPart.replace(/\/[^/]*$/, '/') || '/';
  try {
    const metaEl =
      doc && typeof doc.querySelector === 'function'
        ? doc.querySelector('meta[name="twstock-vault-root"]')
        : null;
    const content = metaEl && metaEl.getAttribute ? String(metaEl.getAttribute('content') || '').trim() : '';
    if (content && loc && loc.href) {
      const normalized = content.endsWith('/') ? content : `${content}/`;
      const resolvedUrl = new URL(normalized, loc.href);
      const resolvedPath = String(resolvedUrl.pathname || '/').replace(/\\/g, '/');
      return resolvedPath.endsWith('/') ? resolvedPath : `${resolvedPath}/`;
    }
  } catch (_) {}
  return defaultDir;
}

export async function ensureNamespace(state, loc = globalThis.location, doc = globalThis.document) {
  if (state.nsId) return state.nsId;
  const dirPath = resolveVaultRootDir(loc, doc);
  const digest = await getSubtle().digest('SHA-256', te.encode(dirPath.toLowerCase()));
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  state.nsId = hex.slice(0, 10);
  return state.nsId;
}

export function lsKeyVault(nsId) {
  return `tw_stock_vault_v1_${nsId}`;
}

export function lsKeyMeta(nsId) {
  return `tw_stock_vault_meta_v1_${nsId}`;
}

export function ssKeyWrap(nsId) {
  return `tw_stock_vault_sess_v1_${nsId}`;
}

export function ssKeySecrets(nsId) {
  return `tw_stock_vault_ssec_v1_${nsId}`;
}

export function idbName(nsId) {
  return `tw_stock_vault_idb_${nsId}`;
}

function normalizeMetaObj(p, fallback = null) {
  const base = fallback && typeof fallback === 'object' ? fallback : {};
  const src = p && typeof p === 'object' ? p : {};
  return {
    mode: 'local',
    idleMinutes: Math.max(1, Number(src.idleMinutes ?? base.idleMinutes) || DEFAULT_IDLE_MINUTES),
    lastBackupAt: String(src.lastBackupAt ?? base.lastBackupAt ?? ''),
    dirtyCount: Math.max(0, Number(src.dirtyCount ?? base.dirtyCount) || 0),
    remindDays: Math.max(1, Number(src.remindDays ?? base.remindDays) || DEFAULT_REMIND_DAYS),
    remindChanges: Math.max(1, Number(src.remindChanges ?? base.remindChanges) || DEFAULT_REMIND_CHANGES),
    remindDisabled: Boolean(src.remindDisabled ?? base.remindDisabled),
    autoBackupEnabled: Boolean(src.autoBackupEnabled ?? base.autoBackupEnabled),
    autoBackupFileName: String(src.autoBackupFileName ?? base.autoBackupFileName ?? ''),
    guideRead: Boolean(src.guideRead ?? base.guideRead),
    guideReadAt: String(src.guideReadAt ?? base.guideReadAt ?? ''),
    lastActivityAt: Math.max(0, Number(src.lastActivityAt ?? base.lastActivityAt) || 0),
  };
}

export function readMetaFromStorage(nsId) {
  if (!nsId) return null;
  try {
    const raw = globalThis.localStorage.getItem(lsKeyMeta(nsId));
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && typeof p === 'object' ? normalizeMetaObj(p) : null;
  } catch (_) {
    return null;
  }
}

function isDemoMode() {
  try {
    const demo = globalThis.TWStockDemo;
    return Boolean(demo && typeof demo.isActive === 'function' && demo.isActive());
  } catch (_) {
    return false;
  }
}

export function loadMeta(state) {
  if (isDemoMode()) {
    state.meta = normalizeMetaObj({
      mode: 'demo',
      autoBackupEnabled: false,
      autoBackupFileName: '',
      remindDisabled: true,
      dirtyCount: 0,
    });
    return;
  }
  const disk = readMetaFromStorage(state.nsId);
  if (disk) {
    state.meta = disk;
  } else {
    state.meta = normalizeMetaObj(state.meta);
  }
}

export function saveMeta(state) {
  if (isDemoMode()) return;
  try {
    globalThis.localStorage.setItem(lsKeyMeta(state.nsId), JSON.stringify(state.meta));
  } catch (_) {}
}

export function patchMeta(state, patchOrUpdater) {
  if (isDemoMode()) {
    state.meta = normalizeMetaObj({
      ...state.meta,
      mode: 'demo',
      autoBackupEnabled: false,
      autoBackupFileName: '',
      remindDisabled: true,
      dirtyCount: 0,
    });
    return state.meta;
  }
  const disk = readMetaFromStorage(state.nsId);
  const base = disk
    ? normalizeMetaObj(disk, state.meta)
    : normalizeMetaObj(state.meta);
  const delta =
    typeof patchOrUpdater === 'function'
      ? patchOrUpdater(base) || {}
      : patchOrUpdater || {};
  const merged = normalizeMetaObj({ ...base, ...delta }, base);
  if (delta.lastActivityAt !== 0) {
    merged.lastActivityAt = Math.max(
      0,
      Number(base.lastActivityAt) || 0,
      Number(state.meta && state.meta.lastActivityAt) || 0,
      Number(delta.lastActivityAt) || 0,
    );
  }
  state.meta = merged;
  saveMeta(state);
  return state.meta;
}

export function openIdb(nsId) {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error('不支援 IndexedDB'));
    const req = globalThis.indexedDB.open(idbName(nsId), 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('handles')) db.createObjectStore('handles');
      if (!db.objectStoreNames.contains('vault')) db.createObjectStore('vault');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        try { db.close(); } catch (_) {}
      };
      resolve(db);
    };
    req.onerror = () => reject(req.error || new Error('IndexedDB 開啟失敗'));
  });
}

export async function saveEnvelopeToIdb(nsId, env) {
  if (isDemoMode()) return;
  const db = await openIdb(nsId);
  try {
    await new Promise((res, rej) => {
      const tx = db.transaction('vault', 'readwrite');
      tx.objectStore('vault').put(env, 'envelope');
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error('IndexedDB 寫入失敗'));
    });
  } finally {
    try { db.close(); } catch (_) {}
  }
}

export async function loadEnvelopeFromIdb(nsId) {
  try {
    const db = await openIdb(nsId);
    try {
      const env = await new Promise((res, rej) => {
        const tx = db.transaction('vault', 'readonly');
        const req = tx.objectStore('vault').get('envelope');
        req.onsuccess = () => res(req.result || null);
        req.onerror = () => rej(tx.error);
      });
      return env && env.magic === VAULT_MAGIC ? env : null;
    } finally {
      try { db.close(); } catch (_) {}
    }
  } catch (_) {
    return null;
  }
}

export async function clearEnvelopeInIdb(nsId) {
  if (isDemoMode()) return;
  try {
    const db = await openIdb(nsId);
    try {
      await new Promise((res) => {
        const tx = db.transaction('vault', 'readwrite');
        tx.objectStore('vault').delete('envelope');
        tx.oncomplete = () => res();
        tx.onerror = () => res();
      });
    } finally {
      try { db.close(); } catch (_) {}
    }
  } catch (_) {}
}

export async function saveIdbHandle(nsId, slot, handle) {
  if (isDemoMode()) return;
  try {
    const db = await openIdb(nsId);
    try {
      await new Promise((res, rej) => {
        const tx = db.transaction('handles', 'readwrite');
        tx.objectStore('handles').put(handle, slot);
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
    } finally {
      try { db.close(); } catch (_) {}
    }
  } catch (_) {}
}

export async function loadIdbHandle(nsId, slot) {
  try {
    const db = await openIdb(nsId);
    try {
      return await new Promise((res, rej) => {
        const tx = db.transaction('handles', 'readonly');
        const req = tx.objectStore('handles').get(slot);
        req.onsuccess = () => res(req.result || null);
        req.onerror = () => rej(tx.error);
      });
    } finally {
      try { db.close(); } catch (_) {}
    }
  } catch (_) {
    return null;
  }
}

export async function clearIdbHandle(nsId, slot) {
  if (isDemoMode()) return;
  try {
    const db = await openIdb(nsId);
    try {
      await new Promise((res) => {
        const tx = db.transaction('handles', 'readwrite');
        tx.objectStore('handles').delete(slot);
        tx.oncomplete = () => res();
        tx.onerror = () => res();
      });
    } finally {
      try { db.close(); } catch (_) {}
    }
  } catch (_) {}
}

export const saveAutoBackupHandleToIdb = (nsId, h) => saveIdbHandle(nsId, 'autoBackupFileHandle', h);
export const loadAutoBackupHandleFromIdb = (nsId) => loadIdbHandle(nsId, 'autoBackupFileHandle');
export const clearAutoBackupHandleInIdb = (nsId) => clearIdbHandle(nsId, 'autoBackupFileHandle');

export async function readLocalEnvelope(state) {
  const idbEnv = await loadEnvelopeFromIdb(state.nsId);
  if (idbEnv) {
    state.storageBackend = 'idb';
    state.memEnvelope = idbEnv;
    return idbEnv;
  }
  try {
    const raw = globalThis.localStorage.getItem(lsKeyVault(state.nsId));
    if (raw) {
      const p = JSON.parse(raw);
      if (p && p.magic === VAULT_MAGIC) {
        try {
          await saveEnvelopeToIdb(state.nsId, p);
          try {
            globalThis.localStorage.removeItem(lsKeyVault(state.nsId));
          } catch (_) {}
          state.storageBackend = 'idb';
        } catch (_) {
          state.storageBackend = 'localStorage';
        }
        state.memEnvelope = p;
        return p;
      }
    }
  } catch (_) {}
  return state.memEnvelope || null;
}

export async function writeEnvelopeToDisk(state, env, hooks = null) {
  if (isDemoMode()) return 'demo-session';
  state.memEnvelope = env;
  const serialized = JSON.stringify(env);
  try {
    await saveEnvelopeToIdb(state.nsId, env);
    state.storageBackend = 'idb';
    try {
      globalThis.localStorage.removeItem(lsKeyVault(state.nsId));
    } catch (_) {}
    return 'idb';
  } catch (_) {}
  try {
    globalThis.localStorage.setItem(lsKeyVault(state.nsId), serialized);
    state.storageBackend = 'localStorage';
    return 'localStorage';
  } catch (_) {
    state.storageBackend = 'memory';
    if (hooks && typeof hooks.onStorageDegraded === 'function') {
      try {
        hooks.onStorageDegraded('memory');
      } catch (_) {}
    }
    return 'memory';
  }
}

export function listLegacyPlaintextKeys() {
  const dataKeys = [];
  const cacheKeys = [];
  try {
    for (let i = 0; i < globalThis.localStorage.length; i++) {
      const k = globalThis.localStorage.key(i);
      if (!k || !k.startsWith(LEGACY_PREFIX) || k.startsWith(VAULT_KEY_PREFIX)) continue;
      if (NON_VAULT_LOCAL_KEYS.has(k)) continue;
      if (k.includes('_cache_') || k.includes('_live_')) {
        cacheKeys.push(k);
      } else {
        dataKeys.push(k);
      }
    }
  } catch (_) {}
  return { dataKeys, cacheKeys };
}

export async function clearAllBrowserDataForReset(nsId) {
  if (nsId) {
    await clearEnvelopeInIdb(nsId);
    await clearAutoBackupHandleInIdb(nsId);
    try {
      globalThis.localStorage.removeItem(lsKeyVault(nsId));
      globalThis.localStorage.removeItem(lsKeyMeta(nsId));
    } catch (_) {}
  }
  const shouldClearKey = (k) =>
    typeof k === 'string' &&
    (k.startsWith('tw_stock_') || k.startsWith('twstock_') || k.startsWith('TWSTOCK_'));

  try {
    const lsKeys = [];
    for (let i = 0; i < globalThis.localStorage.length; i++) {
      const k = globalThis.localStorage.key(i);
      if (shouldClearKey(k)) lsKeys.push(k);
    }
    for (const k of lsKeys) {
      try { globalThis.localStorage.removeItem(k); } catch (_) {}
    }
  } catch (_) {}

  try {
    const ssKeys = [];
    for (let i = 0; i < globalThis.sessionStorage.length; i++) {
      const k = globalThis.sessionStorage.key(i);
      if (shouldClearKey(k)) ssKeys.push(k);
    }
    for (const k of ssKeys) {
      try { globalThis.sessionStorage.removeItem(k); } catch (_) {}
    }
  } catch (_) {}
}

export function absorbAndWipeLegacyKeys(state, importData) {
  const { dataKeys, cacheKeys } = listLegacyPlaintextKeys();
  let count = 0;
  if (importData) {
    for (const k of dataKeys) {
      try {
        const val = globalThis.localStorage.getItem(k);
        if (val !== null) {
          state.memStore[k] = val;
          count++;
        }
      } catch (_) {}
    }
  }
  return {
    importedCount: count,
    wipeCachesOnly: () => {
      for (const k of cacheKeys) {
        try {
          globalThis.localStorage.removeItem(k);
        } catch (_) {}
      }
    },
    wipeAll: () => {
      for (const k of [...dataKeys, ...cacheKeys]) {
        try {
          globalThis.localStorage.removeItem(k);
        } catch (_) {}
      }
    },
  };
}
