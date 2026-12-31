import { KDF_ITERATIONS } from '../shared/constants.js';
import { bytesToB64, b64ToBytes } from '../shared/format.js';
import {
  getSubtle,
  importAesKeyNonExtractable,
  decryptEnvelopeWithKey,
} from './crypto.js';
import { ssKeyWrap, ssKeySecrets } from './storage.js';

const te = new TextEncoder();
const td = new TextDecoder();

const IPC_CHANNEL = 'TWSTOCK_VAULT_IPC_V1';
const LOCK_BC_NAME = 'twstock_vault_lock_v1';
const MAX_TRACKED_NONCES = 128;

function getOwnOrigin() {
  try {
    return String((globalThis.location && globalThis.location.origin) || 'null');
  } catch (_) {
    return 'null';
  }
}

function isAllowedIpcOrigin(eventOrigin, ownOrigin = getOwnOrigin()) {
  const evOrig = String(eventOrigin || 'null');
  if (ownOrigin && ownOrigin !== 'null') {
    return evOrig === ownOrigin;
  }
  return evOrig === 'null';
}

function isFileProtocol(ownOrigin = getOwnOrigin()) {
  return !ownOrigin || ownOrigin === 'null';
}

function getPostTargetOrigin() {
  const ownOrigin = getOwnOrigin();
  return ownOrigin && ownOrigin !== 'null' ? ownOrigin : '*';
}

function generateNonce() {
  const rnd = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(rnd)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function rememberBounded(setObj, value) {
  if (!setObj || !value) return;
  if (setObj.size >= MAX_TRACKED_NONCES) {
    const oldest = setObj.values().next().value;
    setObj.delete(oldest);
  }
  setObj.add(value);
}

function readWrapFromSessionStorage(nsId) {
  try {
    if (!nsId || !globalThis.sessionStorage) return null;
    const raw = globalThis.sessionStorage.getItem(ssKeyWrap(nsId));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.sk && parsed.iv && parsed.wk ? parsed : null;
  } catch (_) {
    return null;
  }
}

function isAuthorizedFilePeer(state, source, token = '') {
  if (!source || source === globalThis) return false;
  if (state.trustedChildren && state.trustedChildren.has(source)) return true;
  if (state.linkedWindows && state.linkedWindows.has(source)) return true;
  if (token && state.pendingHandshakeTokens && state.pendingHandshakeTokens.has(token)) {
    state.pendingHandshakeTokens.delete(token);
    return true;
  }
  return false;
}

export function installTrustedLinkInterceptor(state) {
  if (!state || state.trustedLinkBound || typeof globalThis.document === 'undefined') return;
  state.trustedLinkBound = true;
  if (!state.trustedChildren) state.trustedChildren = new Set();
  if (!state.linkedWindows) state.linkedWindows = new Set();
  globalThis.document.addEventListener('click', (ev) => {
    try {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
      const anchor = ev.target && typeof ev.target.closest === 'function' ? ev.target.closest('a[target="_blank"][rel="opener"]') : null;
      if (!anchor) return;
      const href = String(anchor.getAttribute('href') || '').trim();
      if (!href || /^(?:https?:|mailto:|javascript:|data:|vbscript:|\/\/)/i.test(href) || /^\.\/example\/?$/i.test(href)) return;
      if (typeof globalThis.open !== 'function') return;
      ev.preventDefault();
      const child = globalThis.open(href, '_blank', 'opener');
      if (child && child !== globalThis) {
        state.trustedChildren.add(child);
        state.linkedWindows.add(child);
      }
    } catch (_) {}
  });
}

function safeGetOpener() {
  try {
    const op = globalThis.opener;
    if (!op || op === globalThis) return null;
    if (op.closed) return null;
    if (typeof op.postMessage !== 'function') return null;
    return op;
  } catch (_) {
    return null;
  }
}

export async function writeSessionWrap(state, rawVaultBytes, saltB64, iterations) {
  try {
    const subtle = getSubtle();
    const sRaw = globalThis.crypto.getRandomValues(new Uint8Array(32));
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    state.sessKey = await subtle.importKey('raw', sRaw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    state.sessKeyB64 = bytesToB64(sRaw);
    sRaw.fill(0);
    const wkBuf = await subtle.encrypt({ name: 'AES-GCM', iv }, state.sessKey, rawVaultBytes);
    const wrapObj = {
      sk: state.sessKeyB64,
      iv: bytesToB64(iv),
      wk: bytesToB64(new Uint8Array(wkBuf)),
      salt: saltB64,
      iter: iterations,
    };
    state.sessionWrap = wrapObj;
    try {
      globalThis.sessionStorage.setItem(ssKeyWrap(state.nsId), JSON.stringify(wrapObj));
    } catch (_) {}
  } catch (_) {}
}

export async function persistSessionSecrets(state) {
  try {
    if (!state.sessKey) return;
    const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
    const ctBuf = await getSubtle().encrypt(
      { name: 'AES-GCM', iv },
      state.sessKey,
      te.encode(JSON.stringify(state.memSessionSecrets)),
    );
    state.sessionSecretsWrap = { iv: bytesToB64(iv), ct: bytesToB64(new Uint8Array(ctBuf)) };
  } catch (_) {}
}

export async function restoreSessionSecrets(state, overrideWrap = null) {
  state.memSessionSecrets = {};
  try {
    const p = overrideWrap || state.sessionSecretsWrap || null;
    if (!p || !p.iv || !p.ct || !state.sessKey) return;
    const ptBuf = await getSubtle().decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(p.iv) },
      state.sessKey,
      b64ToBytes(p.ct),
    );
    const obj = JSON.parse(td.decode(ptBuf));
    if (obj && typeof obj === 'object') {
      state.memSessionSecrets = obj;
      state.sessionSecretsWrap = p;
    }
  } catch (_) {}
}

export async function requestSessionWrapFromOpener(state, timeoutMs = 900) {
  if (!state || !state.nsId || typeof globalThis.addEventListener !== 'function') return null;
  const opener = safeGetOpener();
  if (!opener) return null;

  const ownOrigin = getOwnOrigin();
  const nonce = generateNonce();

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      try {
        globalThis.removeEventListener('message', onMessage);
      } catch (_) {}
    };

    const finish = (result) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onMessage = (ev) => {
      try {
        if (!ev || ev.source !== opener) return;
        if (!isAllowedIpcOrigin(ev.origin, ownOrigin)) return;
        const d = ev.data;
        if (!d || d.channel !== IPC_CHANNEL || d.type !== 'SESSION_WRAP_RES') return;
        if (d.nonce !== nonce || d.nsId !== state.nsId) return;
        if (d.ok && d.wrap && d.wrap.sk && d.wrap.iv && d.wrap.wk) {
          finish({
            wrap: d.wrap,
            secretsWrap: d.secretsWrap || null,
            source: opener,
          });
        } else {
          finish(null);
        }
      } catch (_) {
        finish(null);
      }
    };

    try {
      globalThis.addEventListener('message', onMessage);
      timer = setTimeout(() => finish(null), Math.max(150, Number(timeoutMs) || 900));
      opener.postMessage(
        {
          channel: IPC_CHANNEL,
          type: 'SESSION_WRAP_REQ',
          nonce,
          nsId: state.nsId,
        },
        getPostTargetOrigin(),
      );
    } catch (_) {
      finish(null);
    }
  });
}

export async function applySessionWrap(state, envObj, wrap, secretsWrap = null, peerSource = null) {
  if (!envObj || !wrap || !wrap.sk || !wrap.iv || !wrap.wk) return false;
  try {
    const subtle = getSubtle();
    const skBytes = b64ToBytes(wrap.sk);
    const sKey = await subtle.importKey('raw', skBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
    skBytes.fill(0);
    const rawVaultBuf = await subtle.decrypt(
      { name: 'AES-GCM', iv: b64ToBytes(wrap.iv) },
      sKey,
      b64ToBytes(wrap.wk),
    );
    const vKey = await importAesKeyNonExtractable(new Uint8Array(rawVaultBuf));
    const decrypted = await decryptEnvelopeWithKey(vKey, envObj);

    state.vaultKey = vKey;
    state.sessKey = sKey;
    state.sessKeyB64 = wrap.sk;
    state.sessionWrap = wrap;
    state.currentSaltB64 = envObj.salt || wrap.salt;
    state.currentIter = Number(envObj.iter) || KDF_ITERATIONS;
    state.currentRecoveryWrap = envObj.recovery || null;
    state.memStore = decrypted.store || {};

    try {
      globalThis.sessionStorage.setItem(ssKeyWrap(state.nsId), JSON.stringify(wrap));
    } catch (_) {}
    if (secretsWrap) {
      state.sessionSecretsWrap = secretsWrap;
    }

    await restoreSessionSecrets(state, secretsWrap);
    state.unlocked = true;
    if (peerSource && peerSource !== globalThis && state.linkedWindows) {
      state.linkedWindows.add(peerSource);
    }
    return true;
  } catch (_) {
    return false;
  }
}

function collectPeerTargets(state, excludeSource = null, includeOpener = true) {
  const targets = new Set();
  for (const setObj of [state.linkedWindows, state.trustedChildren]) {
    if (!setObj) continue;
    for (const w of Array.from(setObj)) {
      try {
        if (!w || w.closed) {
          setObj.delete(w);
          continue;
        }
        targets.add(w);
      } catch (_) {
        setObj.delete(w);
      }
    }
  }
  if (includeOpener) {
    const opener = safeGetOpener();
    if (opener) targets.add(opener);
  }
  if (excludeSource) targets.delete(excludeSource);
  targets.delete(globalThis);
  return targets;
}

export function notifyOpenerHello(state) {
  if (!state || !state.nsId) return;
  const opener = safeGetOpener();
  if (!opener) return;
  if (!state.linkedWindows) state.linkedWindows = new Set();
  state.linkedWindows.add(opener);
  try {
    opener.postMessage(
      {
        channel: IPC_CHANNEL,
        type: 'VAULT_PEER_HELLO',
        nsId: state.nsId,
      },
      getPostTargetOrigin(),
    );
  } catch (_) {}
}

export async function tryResumeFromSession(state, envObj) {
  if (!envObj) return false;
  let wrap = readWrapFromSessionStorage(state.nsId) || state.sessionWrap || null;
  let secretsWrap = null;
  let fromOpener = null;

  if (!wrap) {
    const handshake = await requestSessionWrapFromOpener(state);
    if (handshake && handshake.wrap) {
      wrap = handshake.wrap;
      secretsWrap = handshake.secretsWrap || null;
      fromOpener = handshake.source || null;
    }
  }

  if (!wrap || !wrap.sk || !wrap.iv || !wrap.wk) return false;
  const ok = await applySessionWrap(state, envObj, wrap, secretsWrap, fromOpener);
  if (ok) {
    notifyOpenerHello(state);
  }
  return ok;
}

export function installSessionIpcListener(state, hooks) {
  if (!state || state.ipcBound || typeof globalThis.addEventListener !== 'function') return;
  state.ipcBound = true;
  const usedNonces = new Set();
  if (!state.linkedWindows) state.linkedWindows = new Set();
  if (!state.seenBroadcastIds) state.seenBroadcastIds = new Set();
  if (!state.seenUnlockSyncIds) state.seenUnlockSyncIds = new Set();
  if (!state.seenActivityPingIds) state.seenActivityPingIds = new Set();
  if (!state.seenMetaSyncIds) state.seenMetaSyncIds = new Set();

  globalThis.addEventListener('message', (ev) => {
    try {
      const demo = globalThis.TWStockDemo;
      if (demo && typeof demo.isActive === 'function' && demo.isActive()) return;
      const ownOrigin = getOwnOrigin();
      if (!ev || !isAllowedIpcOrigin(ev.origin, ownOrigin)) return;
      const d = ev.data;
      if (!d || d.channel !== IPC_CHANNEL) return;

      if (d.type === 'VAULT_PEER_HELLO') {
        if (!ev.source || ev.source === globalThis) return;
        if (!state.nsId || d.nsId !== state.nsId) return;
        const handshakeToken = typeof d.token === 'string' ? d.token : '';
        if (isFileProtocol(ownOrigin) && !isAuthorizedFilePeer(state, ev.source, handshakeToken)) {
          return;
        }
        state.linkedWindows.add(ev.source);
        return;
      }

      if (d.type === 'SESSION_WRAP_REQ') {
        if (!ev.source || ev.source === globalThis) return;
        if (!state.nsId || d.nsId !== state.nsId) return;
        const nonce = typeof d.nonce === 'string' ? d.nonce : '';
        if (!nonce || nonce.length < 16 || usedNonces.has(nonce)) return;
        const handshakeToken = typeof d.token === 'string' ? d.token : '';
        if (isFileProtocol(ownOrigin) && !isAuthorizedFilePeer(state, ev.source, handshakeToken)) {
          return;
        }
        rememberBounded(usedNonces, nonce);

        state.linkedWindows.add(ev.source);
        const wrap = state.sessionWrap || readWrapFromSessionStorage(state.nsId);
        const secretsWrap = state.sessionSecretsWrap || null;
        const targetOrigin = getPostTargetOrigin();

        if (state.unlocked && wrap) {
          ev.source.postMessage(
            {
              channel: IPC_CHANNEL,
              type: 'SESSION_WRAP_RES',
              nonce,
              nsId: state.nsId,
              ok: true,
              wrap,
              secretsWrap: secretsWrap || null,
            },
            targetOrigin,
          );
        } else {
          ev.source.postMessage(
            {
              channel: IPC_CHANNEL,
              type: 'SESSION_WRAP_RES',
              nonce,
              nsId: state.nsId,
              ok: false,
              reason: 'locked',
            },
            targetOrigin,
          );
        }
        return;
      }

      if (d.type === 'SESSION_UNLOCK_SYNC') {
        if (!state.nsId || d.nsId !== state.nsId) return;
        const sid = typeof d.syncId === 'string' ? d.syncId : '';
        if (!sid || state.seenUnlockSyncIds.has(sid)) return;
        if (!d.wrap || !d.wrap.sk || !d.wrap.iv || !d.wrap.wk) return;
        const opener = safeGetOpener();
        const isKnownPeer =
          (opener && ev.source === opener) ||
          (state.linkedWindows && state.linkedWindows.has(ev.source));
        if (!isKnownPeer) return;
        rememberBounded(state.seenUnlockSyncIds, sid);
        if (hooks && typeof hooks.handleRemoteUnlock === 'function') {
          hooks.handleRemoteUnlock({
            wrap: d.wrap,
            secretsWrap: d.secretsWrap || null,
            syncId: sid,
            source: ev.source,
          });
        }
        return;
      }

      if (d.type === 'VAULT_ACTIVITY_PING') {
        if (!state.nsId || d.nsId !== state.nsId) return;
        const pid = typeof d.pingId === 'string' ? d.pingId : '';
        if (!pid || state.seenActivityPingIds.has(pid)) return;
        const opener = safeGetOpener();
        const isKnownPeer =
          (opener && ev.source === opener) ||
          (state.linkedWindows && state.linkedWindows.has(ev.source));
        if (!isKnownPeer) return;
        rememberBounded(state.seenActivityPingIds, pid);
        if (hooks && typeof hooks.handleRemoteActivity === 'function') {
          hooks.handleRemoteActivity({
            ts: Number(d.ts) || 0,
            idleMinutes: Number(d.idleMinutes) || 0,
            pingId: pid,
            source: ev.source,
          });
        }
        return;
      }

      if (d.type === 'VAULT_META_SYNC') {
        if (!state.nsId || d.nsId !== state.nsId) return;
        const sid = typeof d.syncId === 'string' ? d.syncId : '';
        if (!sid || state.seenMetaSyncIds.has(sid)) return;
        const opener = safeGetOpener();
        const isKnownPeer =
          (opener && ev.source === opener) ||
          (state.linkedWindows && state.linkedWindows.has(ev.source));
        if (!isKnownPeer) return;
        rememberBounded(state.seenMetaSyncIds, sid);
        if (hooks && typeof hooks.handleRemoteMetaSync === 'function') {
          hooks.handleRemoteMetaSync({
            meta: d.meta || null,
            syncId: sid,
            source: ev.source,
          });
        }
        return;
      }

      if (d.type === 'VAULT_LOCK_BROADCAST') {
        if (!state.nsId || d.nsId !== state.nsId) return;
        const bid = typeof d.broadcastId === 'string' ? d.broadcastId : '';
        if (!bid || state.seenBroadcastIds.has(bid)) return;
        const opener = safeGetOpener();
        const isKnownPeer =
          (opener && ev.source === opener) ||
          (state.linkedWindows && state.linkedWindows.has(ev.source));
        if (!isKnownPeer) return;
        rememberBounded(state.seenBroadcastIds, bid);
        if (state.unlocked && hooks && typeof hooks.lock === 'function') {
          hooks.lock(d.reason || '已從關聯分頁同步上鎖', {
            fromBroadcast: true,
            broadcastId: bid,
            excludeSource: ev.source,
          });
        }
      }
    } catch (_) {}
  });

  // 同來源 HTTP/HTTPS 環境額外支援 BroadcastChannel 同步上鎖（file:// 下自動略過）
  try {
    if (typeof globalThis.BroadcastChannel === 'function' && getOwnOrigin() !== 'null') {
      const bc = new globalThis.BroadcastChannel(LOCK_BC_NAME);
      bc.addEventListener('message', (ev) => {
        try {
          const d = ev && ev.data;
          if (!d || d.channel !== IPC_CHANNEL) return;
          if (!state.nsId || d.nsId !== state.nsId) return;
          if (d.type === 'VAULT_ACTIVITY_PING') {
            const pid = typeof d.pingId === 'string' ? d.pingId : '';
            if (!pid || state.seenActivityPingIds.has(pid)) return;
            rememberBounded(state.seenActivityPingIds, pid);
            if (hooks && typeof hooks.handleRemoteActivity === 'function') {
              hooks.handleRemoteActivity({
                ts: Number(d.ts) || 0,
                idleMinutes: Number(d.idleMinutes) || 0,
                pingId: pid,
                source: null,
              });
            }
            return;
          }
          if (d.type === 'VAULT_META_SYNC') {
            const sid = typeof d.syncId === 'string' ? d.syncId : '';
            if (!sid || state.seenMetaSyncIds.has(sid)) return;
            rememberBounded(state.seenMetaSyncIds, sid);
            if (hooks && typeof hooks.handleRemoteMetaSync === 'function') {
              hooks.handleRemoteMetaSync({
                meta: d.meta || null,
                syncId: sid,
                source: null,
              });
            }
            return;
          }
          if (d.type !== 'VAULT_LOCK_BROADCAST') return;
          const bid = typeof d.broadcastId === 'string' ? d.broadcastId : '';
          if (!bid || state.seenBroadcastIds.has(bid)) return;
          rememberBounded(state.seenBroadcastIds, bid);
          if (state.unlocked && hooks && typeof hooks.lock === 'function') {
            hooks.lock(d.reason || '已從關聯分頁同步上鎖', {
              fromBroadcast: true,
              broadcastId: bid,
            });
          }
        } catch (_) {}
      });
      state.broadcastChannel = bc;
    }
  } catch (_) {}
}

export function broadcastUnlock(state, opts = {}) {
  if (!state || !state.nsId || !state.unlocked) return;
  const wrap = state.sessionWrap || readWrapFromSessionStorage(state.nsId);
  if (!wrap) return;
  const secretsWrap = state.sessionSecretsWrap || null;
  if (!state.seenUnlockSyncIds) state.seenUnlockSyncIds = new Set();
  const syncId = opts.syncId || generateNonce();
  rememberBounded(state.seenUnlockSyncIds, syncId);

  const payload = {
    channel: IPC_CHANNEL,
    type: 'SESSION_UNLOCK_SYNC',
    nsId: state.nsId,
    syncId,
    wrap,
    secretsWrap,
  };

  const targetOrigin = getPostTargetOrigin();
  const includeOpener = !isFileProtocol();
  const targets = collectPeerTargets(state, opts.excludeSource, includeOpener);

  for (const w of targets) {
    try {
      w.postMessage(payload, targetOrigin);
    } catch (_) {}
  }
}

export function broadcastActivity(state, ts, opts = {}) {
  if (!state || !state.nsId || !state.unlocked) return;
  const stamp = Number(ts) || 0;
  if (stamp <= 0) return;
  if (!state.seenActivityPingIds) state.seenActivityPingIds = new Set();
  const pingId = opts.pingId || generateNonce();
  rememberBounded(state.seenActivityPingIds, pingId);

  const payload = {
    channel: IPC_CHANNEL,
    type: 'VAULT_ACTIVITY_PING',
    nsId: state.nsId,
    pingId,
    ts: stamp,
    idleMinutes: Number(state.meta && state.meta.idleMinutes) || 0,
  };

  const targetOrigin = getPostTargetOrigin();
  const targets = collectPeerTargets(state, opts.excludeSource);
  for (const w of targets) {
    try {
      w.postMessage(payload, targetOrigin);
    } catch (_) {}
  }

  if (state.broadcastChannel) {
    try {
      state.broadcastChannel.postMessage(payload);
    } catch (_) {}
  }
}

export function broadcastMetaSync(state, opts = {}) {
  if (!state || !state.nsId) return;
  if (!state.seenMetaSyncIds) state.seenMetaSyncIds = new Set();
  const syncId = opts.syncId || generateNonce();
  rememberBounded(state.seenMetaSyncIds, syncId);

  const payload = {
    channel: IPC_CHANNEL,
    type: 'VAULT_META_SYNC',
    nsId: state.nsId,
    syncId,
    meta: { ...(opts.meta || state.meta || {}) },
  };

  const targetOrigin = getPostTargetOrigin();
  const targets = collectPeerTargets(state, opts.excludeSource);
  for (const w of targets) {
    try {
      w.postMessage(payload, targetOrigin);
    } catch (_) {}
  }

  if (state.broadcastChannel) {
    try {
      state.broadcastChannel.postMessage(payload);
    } catch (_) {}
  }
}

export function broadcastLock(state, reason = '已手動上鎖', opts = {}) {
  if (!state || !state.nsId) return;
  if (!state.seenBroadcastIds) state.seenBroadcastIds = new Set();
  const broadcastId = opts.broadcastId || generateNonce();
  rememberBounded(state.seenBroadcastIds, broadcastId);

  const payload = {
    channel: IPC_CHANNEL,
    type: 'VAULT_LOCK_BROADCAST',
    nsId: state.nsId,
    broadcastId,
    reason,
  };

  const targetOrigin = getPostTargetOrigin();
  const targets = collectPeerTargets(state, opts.excludeSource);

  for (const w of targets) {
    try {
      w.postMessage(payload, targetOrigin);
    } catch (_) {}
  }

  if (state.broadcastChannel) {
    try {
      state.broadcastChannel.postMessage(payload);
    } catch (_) {}
  }
}

export function clearSessionStorage(nsId) {
  try {
    if (!nsId) return;
    globalThis.sessionStorage.removeItem(ssKeyWrap(nsId));
    globalThis.sessionStorage.removeItem(ssKeySecrets(nsId));
  } catch (_) {}
}
