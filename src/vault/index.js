/**
 * 零信任加密金庫模組（WebCrypto PBKDF2-SHA256 600,000 次迭代 + AES-256-GCM）
 * - 純本機運作、絕不連網或上傳任何資料
 * - 整合共用版號（VERSION_INFO）與中性外掛註冊中心（Plugins）
 */
import {
  KDF_ITERATIONS,
  DEFAULT_IDLE_MINUTES,
  DEFAULT_REMIND_DAYS,
  DEFAULT_REMIND_CHANGES,
  NON_BACKUP_KEYS,
  SILENT_CHANGE_KEYS,
} from '../shared/constants.js';
import { VERSION_INFO } from '../shared/version.js';
import { maskKey } from '../shared/format.js';
import { triggerBlobDownload } from '../shared/dom.js';
import { Plugins } from '../shared/plugins.js';
import {
  detectBrowserCapabilities,
  installGlobalErrorBanner,
} from '../shared/runtime.js';
import {
  encryptPayload,
  decryptEnvelopeWithKey,
  unwrapVaultRawKeyWithRecovery,
  importAesKeyNonExtractable,
} from './crypto.js';
import {
  ensureNamespace,
  lsKeyMeta,
  readMetaFromStorage,
  loadMeta,
  patchMeta,
  ssKeySecrets,
  loadAutoBackupHandleFromIdb,
  clearAutoBackupHandleInIdb,
  readLocalEnvelope,
  writeEnvelopeToDisk,
  clearAllBrowserDataForReset,
} from './storage.js';
import {
  applySessionWrap,
  tryResumeFromSession,
  persistSessionSecrets,
  clearSessionStorage,
  installSessionIpcListener,
  installTrustedLinkInterceptor,
  broadcastUnlock,
  broadcastActivity,
  broadcastMetaSync,
  broadcastLock,
} from './session.js';
import {
  buildBackupStore,
  isBackupOverdue,
  isBannerSnoozed,
  markBackupCompleted as markBackupCompletedImpl,
  probeAutoBackupPermissionQuietly,
  reauthAutoBackupPermission,
  syncAutoBackupIfConfigured,
  bindAutoBackupFile as bindAutoBackupFileImpl,
} from './backup.js';
import { createVaultUi } from './ui.js';

const state = {
  nsId: null,
  vaultKey: null,
  sessKey: null,
  sessKeyB64: '',
  sessionWrap: null,
  sessionSecretsWrap: null,
  memEnvelope: null,
  storageBackend: 'idb',
  currentSaltB64: '',
  currentIter: KDF_ITERATIONS,
  currentRecoveryWrap: null,
  activeModalRecoveryKey: '',
  memStore: {},
  memSessionSecrets: {},
  unlocked: false,
  booted: false,
  bootOpts: { hasLocalSeed: false, allowDismiss: false },
  meta: {
    mode: 'local',
    idleMinutes: DEFAULT_IDLE_MINUTES,
    lastBackupAt: '',
    dirtyCount: 0,
    remindDays: DEFAULT_REMIND_DAYS,
    remindChanges: DEFAULT_REMIND_CHANGES,
    remindDisabled: false,
    autoBackupEnabled: false,
    autoBackupFileName: '',
    guideRead: false,
    guideReadAt: '',
    lastActivityAt: 0,
  },
  autoBackupHandle: null,
  autoBackupNeedsPerm: false,
  autoBackupBannerRequested: false,
  permBannerSnoozed: false,
  autoBackupLastErr: '',
  bannerSnoozedAtCount: -1,
  persistQueue: Promise.resolve(),
  persistTimer: null,
  pendingNeedsAutoBackup: false,
  pendingAutoBackupNotify: false,
  idleTimer: null,
  lastActivityAt: 0,
  lastLocalActivityStamp: 0,
  lastBroadcastActivityStamp: 0,
  activityBound: false,
  storageListenerBound: false,
  ipcBound: false,
  linkedWindows: new Set(),
  seenBroadcastIds: new Set(),
  seenUnlockSyncIds: new Set(),
  seenActivityPingIds: new Set(),
  seenMetaSyncIds: new Set(),
  broadcastChannel: null,
  uiMounted: false,
  bootPromise: null,
  onboardingPromise: null,
  resolveGateFn: null,
  gateState: {
    mode: 'create',
    pendingEnv: null,
    pendingHandle: null,
  },
  callbacks: { onLock: [], onUnlock: [], onMetaChange: [] },
};

const hooks = {
  flush: (opts) => flush(opts),
  lock: (reason, opts) => lock(reason, opts),
  broadcastUnlock: (opts) => broadcastUnlock(state, opts),
  broadcastMetaSync: (opts) => broadcastMetaSync(state, opts),
  handleRemoteUnlock: (payload) => handleRemoteUnlock(payload),
  handleRemoteActivity: (payload) => handleRemoteActivity(payload),
  handleRemoteMetaSync: (payload) => handleRemoteMetaSync(payload),
  resetIdleTimer: () => resetIdleTimer(),
  refreshBackupBanner: () => ui.refreshBackupBanner(),
  refreshManagerStatusUi: () => ui.refreshManagerStatusUi(),
  saveBackupPrefs: (prefs) => saveBackupPrefs(prefs),
  onStorageDegraded: () => ui.showStorageDegradedBanner(),
  emitUnlock: () => {
    for (const cb of state.callbacks.onUnlock) {
      try { cb(); } catch (_) {}
    }
  },
  emitMetaChange: () => {
    for (const cb of state.callbacks.onMetaChange) {
      try { cb({ ...state.meta }); } catch (_) {}
    }
  },
  resolveGate: (ok) => {
    if (state.resolveGateFn) {
      const fn = state.resolveGateFn;
      state.resolveGateFn = null;
      fn(ok);
    }
  },
};

const ui = createVaultUi(state, hooks);

function getDemoRuntime() {
  const d = globalThis.TWStockDemo;
  return d && typeof d.isActive === 'function' && d.isActive() ? d : null;
}

function activateDemoVault(demo) {
  if (!state.unlocked || state.storageBackend !== 'demo-memory') {
    state.nsId = 'demo';
    state.storageBackend = 'demo-memory';
    state.unlocked = true;
    state.booted = true;
    state.memStore = demo.loadSessionStore();
    state.meta = {
      ...state.meta,
      mode: 'demo',
      guideRead: true,
      guideReadAt: new Date().toISOString(),
      remindDisabled: true,
      dirtyCount: 0,
      autoBackupEnabled: false,
      autoBackupFileName: '',
    };
  }
  return true;
}

function schedulePersist(needsAutoBackup = true, notifyOnNoPerm = true) {
  if (!state.unlocked || !state.vaultKey) return;
  if (needsAutoBackup) state.pendingNeedsAutoBackup = true;
  if (needsAutoBackup && notifyOnNoPerm) state.pendingAutoBackupNotify = true;
  if (state.persistTimer) clearTimeout(state.persistTimer);
  state.persistTimer = setTimeout(() => {
    state.persistTimer = null;
    const doAuto = state.pendingNeedsAutoBackup;
    const doNotify = state.pendingAutoBackupNotify;
    state.pendingNeedsAutoBackup = false;
    state.pendingAutoBackupNotify = false;
    flush({ skipAutoBackup: !doAuto, quietAutoBackup: !doNotify });
  }, 60);
}

function syncMetaFromDiskQuick() {
  const disk = readMetaFromStorage(state.nsId);
  if (!disk) return null;
  state.meta = {
    ...disk,
    lastActivityAt: Math.max(
      0,
      Number(state.lastActivityAt) || 0,
      Number(state.meta && state.meta.lastActivityAt) || 0,
      Number(disk.lastActivityAt) || 0,
    ),
  };
  return disk;
}

function flush(opts = {}) {
  if (getDemoRuntime()) return Promise.resolve();
  if (!state.unlocked || !state.vaultKey) return Promise.resolve();
  const skipAutoBackup = Boolean(opts && opts.skipAutoBackup);
  const quietAutoBackup = Boolean(opts && opts.quietAutoBackup) && !state.pendingAutoBackupNotify;
  if (state.persistTimer) {
    clearTimeout(state.persistTimer);
    state.persistTimer = null;
  }
  const doAuto = !skipAutoBackup || state.pendingNeedsAutoBackup;
  state.pendingNeedsAutoBackup = false;
  state.pendingAutoBackupNotify = false;
  state.persistQueue = state.persistQueue.then(async () => {
    if (!state.unlocked || !state.vaultKey) return;
    syncMetaFromDiskQuick();
    const localEnv = await encryptPayload(
      state.vaultKey,
      { v: 1, store: state.memStore },
      state.currentSaltB64,
      state.currentIter,
      state.currentRecoveryWrap,
    );
    await writeEnvelopeToDisk(state, localEnv, hooks);
    if (doAuto && state.meta.autoBackupEnabled) {
      const backupEnv = await encryptPayload(
        state.vaultKey,
        { v: 1, store: buildBackupStore(state.memStore) },
        state.currentSaltB64,
        state.currentIter,
        state.currentRecoveryWrap,
      );
      await syncAutoBackupIfConfigured(state, hooks, backupEnv, { quiet: quietAutoBackup });
    }
  });
  return state.persistQueue;
}

function getEffectiveIdleMs() {
  return Math.max(60000, (Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES) * 60 * 1000);
}

function clampActivityTs(ts) {
  const n = Number(ts) || 0;
  if (n <= 0) return 0;
  const now = Date.now();
  return n > now + 5000 ? now : n;
}

function getLatestKnownActivityTs() {
  const disk = readMetaFromStorage(state.nsId);
  if (disk) {
    if (disk.idleMinutes >= 1 && disk.idleMinutes !== state.meta.idleMinutes) {
      state.meta.idleMinutes = disk.idleMinutes;
    }
  }
  return clampActivityTs(
    Math.max(
      0,
      clampActivityTs(state.lastActivityAt),
      clampActivityTs(state.meta && state.meta.lastActivityAt),
      clampActivityTs(disk && disk.lastActivityAt),
    ),
  );
}

function scheduleIdleCheck() {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  if (!state.unlocked) return;
  const now = Date.now();
  const idleMs = getEffectiveIdleMs();
  const latest = getLatestKnownActivityTs() || now;
  state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, latest);
  const remaining = latest + idleMs - now;
  if (remaining <= 1000) {
    lock('閒置逾時自動上鎖');
    return;
  }
  state.idleTimer = setTimeout(() => {
    onIdleTimerFire();
  }, remaining);
}

function onIdleTimerFire() {
  state.idleTimer = null;
  if (!state.unlocked) return;
  const now = Date.now();
  const latest = getLatestKnownActivityTs();
  const idleMs = getEffectiveIdleMs();
  const remaining = latest + idleMs - now;
  if (remaining > 1000) {
    state.lastActivityAt = latest;
    scheduleIdleCheck();
    return;
  }
  lock('閒置逾時自動上鎖');
}

function recordUserActivity(force = false) {
  if (!state.unlocked) return;
  const now = Date.now();
  if (!force && now - (state.lastLocalActivityStamp || 0) < 1000) return;
  state.lastLocalActivityStamp = now;
  state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, now);
  state.meta.lastActivityAt = state.lastActivityAt;
  scheduleIdleCheck();
  if (force || now - (state.lastBroadcastActivityStamp || 0) >= 3000) {
    state.lastBroadcastActivityStamp = now;
    if (state.nsId) {
      patchMeta(state, { lastActivityAt: state.lastActivityAt });
    }
    broadcastActivity(state, state.lastActivityAt);
  }
}

function resetIdleTimer() {
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  if (!state.unlocked) return;
  recordUserActivity(true);
}

function handleRemoteActivity({ ts, idleMinutes, pingId, source }) {
  if (idleMinutes >= 1 && idleMinutes !== state.meta.idleMinutes) {
    state.meta.idleMinutes = idleMinutes;
  }
  const stamp = clampActivityTs(ts);
  if (stamp > clampActivityTs(state.lastActivityAt)) {
    state.lastActivityAt = stamp;
    state.meta.lastActivityAt = stamp;
  }
  if (state.unlocked) {
    scheduleIdleCheck();
  }
  if (stamp > 0) {
    broadcastActivity(state, stamp, { pingId, excludeSource: source });
  }
}

async function applySyncedMeta(incomingMeta = null) {
  const prevEnabled = Boolean(state.meta.autoBackupEnabled);
  const disk = readMetaFromStorage(state.nsId);
  if (incomingMeta && typeof incomingMeta === 'object') {
    const base = disk || state.meta;
    state.meta = {
      ...base,
      ...incomingMeta,
      idleMinutes: Math.max(1, Number(incomingMeta.idleMinutes ?? base.idleMinutes) || DEFAULT_IDLE_MINUTES),
      dirtyCount: Math.max(0, Number(incomingMeta.dirtyCount ?? base.dirtyCount) || 0),
      remindDays: Math.max(1, Number(incomingMeta.remindDays ?? base.remindDays) || DEFAULT_REMIND_DAYS),
      remindChanges: Math.max(1, Number(incomingMeta.remindChanges ?? base.remindChanges) || DEFAULT_REMIND_CHANGES),
      remindDisabled: Boolean(incomingMeta.remindDisabled ?? base.remindDisabled),
      autoBackupEnabled: Boolean(incomingMeta.autoBackupEnabled),
      autoBackupFileName: String(incomingMeta.autoBackupFileName || ''),
      lastActivityAt: Math.max(
        0,
        Number(state.lastActivityAt) || 0,
        Number(base.lastActivityAt) || 0,
        Number(incomingMeta.lastActivityAt) || 0,
      ),
    };
  } else if (disk) {
    state.meta = {
      ...disk,
      lastActivityAt: Math.max(
        0,
        Number(state.lastActivityAt) || 0,
        Number(state.meta && state.meta.lastActivityAt) || 0,
        Number(disk.lastActivityAt) || 0,
      ),
    };
  }
  state.lastActivityAt = Math.max(Number(state.lastActivityAt) || 0, Number(state.meta.lastActivityAt) || 0);

  if (state.meta.autoBackupEnabled) {
    if (!prevEnabled || !state.autoBackupHandle) {
      state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
    }
    await probeAutoBackupPermissionQuietly(state);
  } else {
    state.autoBackupHandle = null;
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    state.autoBackupLastErr = '';
  }

  if (state.unlocked) {
    scheduleIdleCheck();
    ui.refreshBackupBanner();
    ui.refreshManagerStatusUi();
  }
  hooks.emitMetaChange();
}

async function handleRemoteMetaSync({ meta, syncId, source }) {
  if (getDemoRuntime()) return;
  await ensureNamespace(state);
  await applySyncedMeta(meta);
  broadcastMetaSync(state, { syncId, excludeSource: source });
}

function bindStorageSyncListener() {
  if (getDemoRuntime()) return;
  if (state.storageListenerBound || typeof globalThis.addEventListener !== 'function') return;
  state.storageListenerBound = true;
  globalThis.addEventListener('storage', (ev) => {
    try {
      if (!state.nsId || !ev || ev.key !== lsKeyMeta(state.nsId)) return;
      applySyncedMeta(null);
    } catch (_) {}
  });
}

function bindActivityListeners() {
  bindStorageSyncListener();
  if (state.activityBound || typeof document === 'undefined') return;
  state.activityBound = true;
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'scroll', 'input', 'change', 'touchstart'].forEach((ev) => {
    document.addEventListener(
      ev,
      () => {
        if (state.unlocked) recordUserActivity(false);
      },
      { passive: true, capture: true },
    );
  });
  document.addEventListener('visibilitychange', () => {
    if (!state.unlocked || document.visibilityState !== 'visible') return;
    const latest = getLatestKnownActivityTs();
    const idleMs = getEffectiveIdleMs();
    if (latest > 0 && latest + idleMs <= Date.now()) {
      lock('閒置逾時自動上鎖');
    } else {
      recordUserActivity(true);
    }
  });
}

async function handleRemoteUnlock({ wrap, secretsWrap, syncId, source }) {
  if (getDemoRuntime()) return false;
  await ensureNamespace(state);
  loadMeta(state);
  if (state.unlocked && state.sessKeyB64 && wrap && wrap.sk === state.sessKeyB64) {
    broadcastUnlock(state, { syncId, excludeSource: source });
    return true;
  }
  const envObj = await readLocalEnvelope(state);
  if (!envObj) return false;
  const ok = await applySessionWrap(state, envObj, wrap, secretsWrap, source);
  if (!ok) return false;
  state.booted = true;
  const gateEl = typeof document !== 'undefined' && document.getElementById('twVaultGateOverlay');
  if (gateEl) gateEl.classList.add('hidden');
  if (state.meta.autoBackupEnabled) {
    state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
    await probeAutoBackupPermissionQuietly(state);
  }
  resetIdleTimer();
  ui.refreshBackupBanner();
  hooks.emitUnlock();
  hooks.resolveGate(true);
  broadcastUnlock(state, { syncId, excludeSource: source });
  return true;
}

async function lock(reason = '已手動上鎖', opts = {}) {
  if (getDemoRuntime()) {
    return;
  }
  const activeKey = state.unlocked && state.vaultKey ? state.vaultKey : null;
  const snapshotStore = activeKey ? { ...state.memStore } : null;
  const snapshotSalt = state.currentSaltB64;
  const snapshotIter = state.currentIter;
  const snapshotRecovery = state.currentRecoveryWrap;
  if (state.persistTimer) {
    clearTimeout(state.persistTimer);
    state.persistTimer = null;
  }
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  state.unlocked = false;
  state.vaultKey = null;
  state.sessKey = null;
  state.sessKeyB64 = '';
  state.sessionWrap = null;
  state.sessionSecretsWrap = null;
  state.currentRecoveryWrap = null;
  state.activeModalRecoveryKey = '';
  state.memStore = {};
  state.memSessionSecrets = {};
  const recMod = typeof document !== 'undefined' && document.getElementById('twVaultRecoveryModal');
  if (recMod) recMod.classList.add('hidden');
  const bkpBan = typeof document !== 'undefined' && document.getElementById('twVaultBackupBanner');
  if (bkpBan) bkpBan.classList.add('hidden');
  clearSessionStorage(state.nsId);
  broadcastLock(state, reason, {
    broadcastId: opts && opts.broadcastId,
    excludeSource: opts && opts.excludeSource,
  });
  for (const cb of state.callbacks.onLock) {
    try { cb(reason); } catch (_) {}
  }
  if (activeKey && snapshotStore) {
    state.persistQueue = state.persistQueue.then(async () => {
      const env = await encryptPayload(
        activeKey,
        { v: 1, store: snapshotStore },
        snapshotSalt,
        snapshotIter,
        snapshotRecovery,
      );
      await writeEnvelopeToDisk(state, env, hooks);
      if (state.meta.autoBackupEnabled) {
        const bkpEnv = await encryptPayload(
          activeKey,
          { v: 1, store: buildBackupStore(snapshotStore) },
          snapshotSalt,
          snapshotIter,
          snapshotRecovery,
        );
        await syncAutoBackupIfConfigured(state, hooks, bkpEnv, { quiet: true });
      }
    });
    try {
      await state.persistQueue;
    } catch (_) {}
  }
  if (!opts || !opts.skipGate) {
    await ui.renderUnlockGate(reason);
  }
}

function guideReadSessionKey() {
  return `tw_stock_guide_read_sess_${state.nsId || 'default'}`;
}

function isGuideRead() {
  if (getDemoRuntime()) return true;
  if (state.meta && state.meta.guideRead) return true;
  try {
    return globalThis.sessionStorage.getItem(guideReadSessionKey()) === '1';
  } catch (_) {
    return false;
  }
}

async function markGuideRead() {
  await ensureNamespace(state);
  patchMeta(state, {
    guideRead: true,
    guideReadAt: new Date().toISOString(),
  });
  try {
    globalThis.sessionStorage.setItem(guideReadSessionKey(), '1');
  } catch (_) {}
  return true;
}

async function hasExistingVault() {
  if (getDemoRuntime()) return true;
  await ensureNamespace(state);
  const env = await readLocalEnvelope(state);
  return Boolean(env);
}

async function prepare() {
  const demo = getDemoRuntime();
  if (demo) {
    activateDemoVault(demo);
    return {
      nsId: 'demo',
      hasVault: true,
      guideRead: true,
      unlocked: true,
      isDemo: true,
      storageBackend: 'demo-memory',
      capabilities: detectBrowserCapabilities(),
    };
  }
  await ensureNamespace(state);
  loadMeta(state);
  bindActivityListeners();
  installSessionIpcListener(state, hooks);
  const env = await readLocalEnvelope(state);
  return {
    nsId: state.nsId,
    hasVault: Boolean(env),
    guideRead: isGuideRead(),
    unlocked: state.unlocked,
    storageBackend: state.storageBackend,
    capabilities: detectBrowserCapabilities(),
  };
}

async function tryAutoUnlock() {
  const demo = getDemoRuntime();
  if (demo) {
    activateDemoVault(demo);
    return true;
  }
  if (state.unlocked) return true;
  await ensureNamespace(state);
  loadMeta(state);
  bindActivityListeners();
  installSessionIpcListener(state, hooks);
  if (state.meta.autoBackupEnabled) {
    state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
    await probeAutoBackupPermissionQuietly(state);
  }
  const envToTry = await readLocalEnvelope(state);
  if (envToTry && (await tryResumeFromSession(state, envToTry))) {
    state.booted = true;
    resetIdleTimer();
    ui.refreshBackupBanner();
    hooks.emitUnlock();
    return true;
  }
  return false;
}

async function ensureOnboardingAcknowledged(opts = {}) {
  if (getDemoRuntime()) return false;
  await ensureNamespace(state);
  loadMeta(state);
  const hasVault = Object.prototype.hasOwnProperty.call(opts, 'hasVault')
    ? Boolean(opts.hasVault)
    : Boolean(await readLocalEnvelope(state));
  if (hasVault || isGuideRead()) return false;
  if (typeof document === 'undefined' || !document.body) return false;
  if (state.onboardingPromise) return state.onboardingPromise;
  const confirmLabel =
    typeof opts.confirmLabel === 'string' && opts.confirmLabel.trim()
      ? opts.confirmLabel.trim()
      : '✅ 我已了解並同意，前往建立主密碼';
  state.onboardingPromise = (async () => {
    try {
      const confirmed = await ui.showOnboardingOverlay({ confirmLabel });
      if (confirmed) {
        await markGuideRead();
      }
      return Boolean(confirmed);
    } finally {
      state.onboardingPromise = null;
    }
  })();
  return state.onboardingPromise;
}

async function openUnlockGate(noticeText = '', opts = {}) {
  const demo = getDemoRuntime();
  if (demo) {
    activateDemoVault(demo);
    return true;
  }
  await ensureNamespace(state);
  loadMeta(state);
  bindActivityListeners();
  installSessionIpcListener(state, hooks);
  state.bootOpts = { ...state.bootOpts, allowDismiss: Boolean(opts && opts.allowDismiss) };
  const localEnv = await readLocalEnvelope(state);
  if (!localEnv) {
    await ensureOnboardingAcknowledged({
      hasVault: false,
      confirmLabel: '✅ 我已了解並同意，前往建立主密碼',
    });
  }
  await ui.renderUnlockGate(noticeText);
  return new Promise((resolve) => {
    state.resolveGateFn = (ok) => {
      state.booted = true;
      state.bootPromise = null;
      resolve(ok);
    };
  });
}

async function boot(opts = {}) {
  const demo = getDemoRuntime();
  if (demo) {
    activateDemoVault(demo);
    return true;
  }
  state.bootOpts = { ...state.bootOpts, ...opts, allowDismiss: Boolean(opts && opts.allowDismiss) };
  if (state.unlocked) return true;
  if (state.bootPromise) return state.bootPromise;

  state.bootPromise = (async () => {
    await ensureNamespace(state);
    loadMeta(state);
    bindActivityListeners();
    installSessionIpcListener(state, hooks);
    if (state.meta.autoBackupEnabled) {
      state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
    }

    const envToTry = await readLocalEnvelope(state);
    if (envToTry && (await tryResumeFromSession(state, envToTry))) {
      state.booted = true;
      if (state.meta.autoBackupEnabled) {
        await probeAutoBackupPermissionQuietly(state);
      }
      resetIdleTimer();
      ui.refreshBackupBanner();
      state.bootPromise = null;
      return true;
    }

    if (!envToTry) {
      await ensureOnboardingAcknowledged({
        hasVault: false,
        confirmLabel: '✅ 我已了解並同意，前往建立主密碼',
      });
    }

    await ui.renderUnlockGate();
    return new Promise((resolve) => {
      state.resolveGateFn = (ok) => {
        state.booted = true;
        state.bootPromise = null;
        resolve(ok);
      };
    });
  })();

  return state.bootPromise;
}

function getItem(key) {
  if (!state.unlocked) return null;
  return Object.prototype.hasOwnProperty.call(state.memStore, key) ? state.memStore[key] : null;
}

function setItem(key, val, opts = {}) {
  if (!state.unlocked) return;
  const nextStr = String(val);
  if (state.memStore[key] === nextStr) return;
  const demo = getDemoRuntime();
  if (demo) {
    state.memStore[key] = nextStr;
    demo.saveSessionStore(state.memStore);
    return;
  }
  const hadPrev = Object.prototype.hasOwnProperty.call(state.memStore, key);
  state.memStore[key] = nextStr;
  const isNonBackup = NON_BACKUP_KEYS.has(key);
  const isSilent = SILENT_CHANGE_KEYS.has(key) || Boolean(opts && opts.silent);
  if (!isSilent && (hadPrev || key !== 'tw_stock_portfolio_v1')) {
    patchMeta(state, (cur) => ({
      dirtyCount: (Number(cur.dirtyCount) || 0) + 1,
    }));
    if (!isBannerSnoozed(state)) state.permBannerSnoozed = false;
    hooks.broadcastMetaSync();
    ui.refreshBackupBanner();
    hooks.emitMetaChange();
  }
  schedulePersist(!isNonBackup, !isSilent);
}

function removeItem(key) {
  if (!state.unlocked) return;
  if (Object.prototype.hasOwnProperty.call(state.memStore, key)) {
    const demo = getDemoRuntime();
    if (demo) {
      delete state.memStore[key];
      demo.saveSessionStore(state.memStore);
      return;
    }
    delete state.memStore[key];
    const isNonBackup = NON_BACKUP_KEYS.has(key);
    const isSilent = SILENT_CHANGE_KEYS.has(key);
    if (!isSilent) {
      patchMeta(state, (cur) => ({
        dirtyCount: (Number(cur.dirtyCount) || 0) + 1,
      }));
      if (!isBannerSnoozed(state)) state.permBannerSnoozed = false;
      hooks.broadcastMetaSync();
      ui.refreshBackupBanner();
      hooks.emitMetaChange();
    }
    schedulePersist(!isNonBackup, !isSilent);
  }
}

function getSessionSecret(key) {
  if (!state.unlocked) return null;
  return Object.prototype.hasOwnProperty.call(state.memSessionSecrets, key)
    ? state.memSessionSecrets[key]
    : null;
}

function setSessionSecret(key, val) {
  if (!state.unlocked) return;
  state.memSessionSecrets[key] = val;
  persistSessionSecrets(state);
}

function removeSessionSecret(key) {
  if (!state.unlocked) return;
  delete state.memSessionSecrets[key];
  persistSessionSecrets(state);
}

function clearSessionSecrets() {
  state.memSessionSecrets = {};
  try {
    if (state.nsId) globalThis.sessionStorage.removeItem(ssKeySecrets(state.nsId));
  } catch (_) {}
}

async function verifyIntegrity() {
  const checkedAt = new Date().toISOString();
  if (!state.unlocked || !state.vaultKey) {
    return { ok: false, checkedAt, backend: state.storageBackend, keyCount: 0, message: '金庫尚未解鎖，無法執行完整性測試' };
  }
  try {
    await flush({ skipAutoBackup: true });
    const env = await readLocalEnvelope(state);
    if (!env) {
      return { ok: false, checkedAt, backend: state.storageBackend, keyCount: 0, message: '找不到本機加密金庫密文檔案' };
    }
    const decrypted = await decryptEnvelopeWithKey(state.vaultKey, env);
    const keyCount = decrypted && decrypted.store && typeof decrypted.store === 'object'
      ? Object.keys(decrypted.store).length
      : 0;
    return {
      ok: true,
      checkedAt,
      backend: state.storageBackend,
      keyCount,
      message: `GCM 完整性驗證通過（儲存層：${state.storageBackend}，共 ${keyCount} 個加密項目，${new Date(checkedAt).toLocaleTimeString('zh-TW')}）`,
    };
  } catch (err) {
    return {
      ok: false,
      checkedAt,
      backend: state.storageBackend,
      keyCount: 0,
      message: `解密完整性驗證失敗：${err && err.message ? err.message : '未知錯誤'}`,
    };
  }
}

async function verifyRecoveryKey(inputKey) {
  if (!state.unlocked) {
    return { ok: false, message: '請先解鎖金庫再驗證救援金鑰' };
  }
  if (!state.currentRecoveryWrap) {
    return { ok: false, message: '目前金庫尚未設定緊急救援金鑰，請先於下方「換發並下載」' };
  }
  const normalized = String(inputKey || '').trim();
  if (!normalized) {
    return { ok: false, message: '請輸入緊急救援金鑰（TWST-...）' };
  }
  let rawBytes = null;
  try {
    rawBytes = await unwrapVaultRawKeyWithRecovery(state.currentRecoveryWrap, normalized);
    const recVaultKey = await importAesKeyNonExtractable(rawBytes);
    const env = await readLocalEnvelope(state);
    if (env) {
      await decryptEnvelopeWithKey(recVaultKey, env);
    }
    return { ok: true, message: '驗證成功！此救援金鑰可正確解密目前金庫（未變更密碼或任何資料）' };
  } catch (_) {
    return { ok: false, message: '救援金鑰驗證失敗，請確認字元是否輸入正確（區分破折號與字元）' };
  } finally {
    if (rawBytes && typeof rawBytes.fill === 'function') rawBytes.fill(0);
  }
}

async function completeLogout(redirectHref = '') {
  const demo = getDemoRuntime();
  if (demo) {
    demo.resetDemoData({ reload: !redirectHref });
    if (redirectHref && globalThis.location) {
      globalThis.location.href = redirectHref;
    }
    return;
  }
  try {
    const keys = [];
    for (let i = 0; i < globalThis.sessionStorage.length; i++) {
      const k = globalThis.sessionStorage.key(i);
      if (k && (k.startsWith('tw_stock_') || k.startsWith('twstock_') || k.startsWith('TWSTOCK_'))) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      try { globalThis.sessionStorage.removeItem(k); } catch (_) {}
    }
  } catch (_) {}
  state.autoBackupHandle = null;
  state.autoBackupNeedsPerm = false;
  state.autoBackupBannerRequested = false;
  state.permBannerSnoozed = false;
  await lock('已完整登出並清除工作階段暫存', { skipGate: Boolean(redirectHref) });
  if (redirectHref && globalThis.location) {
    globalThis.location.href = redirectHref;
  }
}

async function hardResetAll() {
  const demo = getDemoRuntime();
  if (demo) {
    state.memStore = demo.resetDemoData({ reload: false });
    state.unlocked = true;
    state.booted = true;
    hooks.emitUnlock();
    return;
  }
  if (state.persistTimer) {
    clearTimeout(state.persistTimer);
    state.persistTimer = null;
  }
  if (state.idleTimer) {
    clearTimeout(state.idleTimer);
    state.idleTimer = null;
  }
  const nsId = state.nsId;
  state.unlocked = false;
  state.vaultKey = null;
  state.sessKey = null;
  state.sessKeyB64 = '';
  state.sessionWrap = null;
  state.sessionSecretsWrap = null;
  state.currentRecoveryWrap = null;
  state.activeModalRecoveryKey = '';
  state.memStore = {};
  state.memSessionSecrets = {};
  state.memEnvelope = null;
  state.autoBackupHandle = null;
  state.autoBackupNeedsPerm = false;
  state.meta = {
    mode: 'local',
    idleMinutes: DEFAULT_IDLE_MINUTES,
    lastBackupAt: '',
    dirtyCount: 0,
    remindDays: DEFAULT_REMIND_DAYS,
    remindChanges: DEFAULT_REMIND_CHANGES,
    remindDisabled: false,
    autoBackupEnabled: false,
    autoBackupFileName: '',
    guideRead: false,
    guideReadAt: '',
    lastActivityAt: 0,
  };
  await clearAllBrowserDataForReset(nsId);
  clearSessionStorage(nsId);
  broadcastLock(state, '已完整重置本機系統');
  for (const cb of state.callbacks.onLock) {
    try { cb('已完整重置本機系統'); } catch (_) {}
  }
}

async function exportEncryptedBackup() {
  if (getDemoRuntime()) {
    throw new Error('線上示範模式不提供 .vault.enc 加密備份；下載離線正式版即可使用完整 WebCrypto 加密備份');
  }
  if (!state.unlocked || !state.vaultKey) {
    throw new Error('請先解鎖金庫');
  }
  await flush({ skipAutoBackup: true });
  const env = await encryptPayload(
    state.vaultKey,
    { v: 1, store: buildBackupStore(state.memStore) },
    state.currentSaltB64,
    state.currentIter,
    state.currentRecoveryWrap,
  );
  const filename = `twstock_backup_${new Date().toISOString().slice(0, 10)}.vault.enc`;
  triggerBlobDownload(filename, JSON.stringify(env, null, 2));
  markBackupCompletedImpl(state, hooks, '.vault.enc 加密備份');
  return { ok: true, filename };
}

function reauthAutoBackup() {
  if (getDemoRuntime()) {
    return Promise.resolve({
      ok: false,
      missingHandle: true,
      message: '線上示範模式不支援自動同步備份',
    });
  }
  return reauthAutoBackupPermission(state, hooks);
}

async function syncAutoBackupNow() {
  if (getDemoRuntime()) {
    return {
      ok: false,
      autoBackupNeedsPerm: false,
      message: '線上示範模式不支援自動同步備份',
    };
  }
  await flush();
  const autoBackupNeedsPerm = Boolean(state.autoBackupNeedsPerm);
  return {
    ok: !autoBackupNeedsPerm,
    autoBackupNeedsPerm,
    message: autoBackupNeedsPerm
      ? state.autoBackupLastErr || '等待重新授權寫入自動同步檔'
      : `已完成自動同步（${new Date().toLocaleTimeString('zh-TW')}）`,
  };
}

async function unbindAutoBackup() {
  if (getDemoRuntime()) return { ok: false, message: '線上示範模式不支援此操作' };
  patchMeta(state, {
    autoBackupEnabled: false,
    autoBackupFileName: '',
  });
  state.autoBackupHandle = null;
  state.autoBackupNeedsPerm = false;
  state.autoBackupBannerRequested = false;
  state.permBannerSnoozed = false;
  state.autoBackupLastErr = '';
  await clearAutoBackupHandleInIdb(state.nsId);
  if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
  if (hooks.emitMetaChange) hooks.emitMetaChange();
  ui.refreshManagerStatusUi();
  ui.refreshBackupBanner();
  return { ok: true };
}

function saveBackupPrefs({ remindDays, remindChanges, remindDisabled, ackDisableWarn } = {}) {
  if (getDemoRuntime()) {
    return { remindDays: DEFAULT_REMIND_DAYS, remindChanges: DEFAULT_REMIND_CHANGES, remindDisabled: true };
  }
  const hasDisabledArg = remindDisabled !== undefined;
  const nextDisabled = hasDisabledArg
    ? Boolean(remindDisabled)
    : Boolean(state.meta.remindDisabled);
  if (hasDisabledArg && nextDisabled && ackDisableWarn !== true) {
    throw new Error('停用備份提醒前，須先閱讀並勾選同意資料遺失風險警告');
  }
  const nextDays =
    remindDays !== undefined
      ? Math.max(1, parseInt(remindDays, 10) || DEFAULT_REMIND_DAYS)
      : Math.max(1, Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS);
  const nextChanges =
    remindChanges !== undefined
      ? Math.max(1, parseInt(remindChanges, 10) || DEFAULT_REMIND_CHANGES)
      : Math.max(1, Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES);
  patchMeta(state, {
    remindDays: nextDays,
    remindChanges: nextChanges,
    remindDisabled: nextDisabled,
  });
  if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
  if (hooks.emitMetaChange) hooks.emitMetaChange();
  ui.refreshManagerStatusUi();
  ui.refreshBackupBanner();
  return { remindDays: nextDays, remindChanges: nextChanges, remindDisabled: nextDisabled };
}

function getStoreSnapshot() {
  if (!state.unlocked) return {};
  return { ...state.memStore };
}

function onLock(fn) {
  if (typeof fn === 'function') state.callbacks.onLock.push(fn);
}

function onUnlock(fn) {
  if (typeof fn === 'function') state.callbacks.onUnlock.push(fn);
}

function onMetaChange(fn) {
  if (typeof fn === 'function') state.callbacks.onMetaChange.push(fn);
}

function registerKeyPolicy(key, { nonBackup = false, silent = false } = {}) {
  const k = String(key || '').trim();
  if (!k) return;
  if (nonBackup) NON_BACKUP_KEYS.add(k);
  if (silent) SILENT_CHANGE_KEYS.add(k);
}

export const TWStockVault = {
  boot,
  prepare,
  hasExistingVault,
  isGuideRead,
  markGuideRead,
  ensureOnboardingAcknowledged,
  tryAutoUnlock,
  openUnlockGate,
  flush,
  lock,
  completeLogout,
  hardResetAll,
  verifyIntegrity,
  verifyRecoveryKey,
  registerKeyPolicy,
  getStoreSnapshot,
  openManagerModal: () => ui.openManagerModal(),
  closeManagerModal: () => ui.closeManagerModal(),
  markBackupCompleted: (reasonLabel = '') => markBackupCompletedImpl(state, hooks, reasonLabel),
  exportEncryptedBackup,
  bindAutoBackupFile: (injectedHandle = null) => bindAutoBackupFileImpl(state, hooks, injectedHandle),
  reauthAutoBackup,
  syncAutoBackupNow,
  unbindAutoBackup,
  saveBackupPrefs,
  getBackupStatus: () => ({
    lastBackupAt: state.meta.lastBackupAt,
    dirtyCount: getDemoRuntime() ? 0 : Number(state.meta.dirtyCount) || 0,
    remindDays: Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS,
    remindChanges: Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES,
    remindDisabled: getDemoRuntime() ? true : Boolean(state.meta.remindDisabled),
    autoBackupEnabled: getDemoRuntime() ? false : Boolean(state.meta.autoBackupEnabled),
    autoBackupFileName: state.meta.autoBackupFileName || '',
    autoBackupNeedsPerm: getDemoRuntime() ? false : Boolean(state.autoBackupNeedsPerm),
    autoBackupLastErr: state.autoBackupLastErr || '',
    hasFileApi: typeof globalThis.showSaveFilePicker === 'function',
    overdue: getDemoRuntime() ? false : isBackupOverdue(state),
    hasRecoveryKey: Boolean(state.currentRecoveryWrap),
    isDemo: Boolean(getDemoRuntime()),
  }),
  getNonBackupKeys: () => Array.from(NON_BACKUP_KEYS),
  openTrustedTab: (url) => {
    const safeUrl = String(url || '').trim();
    if (!safeUrl || /^(?:https?:|mailto:|javascript:|data:|vbscript:|\/\/)/i.test(safeUrl)) return null;
    if (typeof globalThis.open !== 'function') return null;
    const child = globalThis.open(safeUrl, '_blank', 'opener');
    if (child && child !== globalThis) {
      if (!state.trustedChildren) state.trustedChildren = new Set();
      if (!state.linkedWindows) state.linkedWindows = new Set();
      state.trustedChildren.add(child);
      state.linkedWindows.add(child);
    }
    return child;
  },
  getItem,
  setItem,
  removeItem,
  getSessionSecret,
  setSessionSecret,
  removeSessionSecret,
  clearSessionSecrets,
  isUnlocked: () => state.unlocked,
  isBooted: () => state.booted,
  getStatus: () => ({
    unlocked: state.unlocked,
    mode: getDemoRuntime() ? 'demo' : 'local',
    isDemo: Boolean(getDemoRuntime()),
    idleMinutes: state.meta.idleMinutes,
    nsId: state.nsId,
    storageBackend: state.storageBackend,
    guideRead: isGuideRead(),
    capabilities: detectBrowserCapabilities(),
    hasFileApi: typeof globalThis.showSaveFilePicker === 'function',
  }),
  maskKey,
  onLock,
  onUnlock,
  onMetaChange,
  getIdleState: () => ({
    idleMinutes: Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES,
    lastActivityAt: Math.max(Number(state.lastActivityAt) || 0, Number(state.meta.lastActivityAt) || 0),
    unlocked: state.unlocked,
  }),
};

installGlobalErrorBanner();
installSessionIpcListener(state, hooks);
installTrustedLinkInterceptor(state);

// 掛載至全域（供傳統 IIFE <script defer> 頁面直接存取）
globalThis.TWStockVault = TWStockVault;
globalThis.TWStock = globalThis.TWStock || {};
globalThis.TWStock.Version = VERSION_INFO;
globalThis.TWStock.Plugins = Plugins;

export { Plugins, VERSION_INFO };
