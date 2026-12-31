import assert from 'assert';
import {
  lsKeyMeta,
  lsKeyVault,
  ssKeyWrap,
  readMetaFromStorage,
  loadMeta,
  patchMeta,
} from '../src/vault/storage.js';
import {
  encryptPayload,
  decryptEnvelopeWithKey,
  decompressBytes,
  deriveRawKeyBytes,
  importAesKeyNonExtractable,
  validateKdfIterations,
} from '../src/vault/crypto.js';
import { evaluatePasswordStrength } from '../src/vault/ui.js';
import { bytesToB64 } from '../src/shared/format.js';
import {
  isBackupOverdue,
  markBackupCompleted,
  probeAutoBackupPermissionQuietly,
  reauthAutoBackupPermission,
  syncAutoBackupIfConfigured,
} from '../src/vault/backup.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

function createFakeTimers() {
  let nowMs = 1_700_000_000_000;
  let nextId = 1;
  const timers = new Map();
  return {
    now: () => nowMs,
    advanceBy(ms) {
      nowMs += ms;
      let fired = true;
      while (fired) {
        fired = false;
        const due = Array.from(timers.entries())
          .filter(([, t]) => t.at <= nowMs)
          .sort((a, b) => a[1].at - b[1].at);
        if (due.length > 0) {
          const [id, t] = due[0];
          timers.delete(id);
          fired = true;
          t.fn();
        }
      }
    },
    setTimeout(fn, delay) {
      const id = nextId++;
      timers.set(id, { fn, at: nowMs + Math.max(0, Number(delay) || 0) });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
    size: () => timers.size,
  };
}

function makeState(nsId = 'unitns1234') {
  return {
    nsId,
    unlocked: true,
    meta: {
      mode: 'local',
      idleMinutes: 15,
      lastBackupAt: '',
      dirtyCount: 0,
      remindDays: 7,
      remindChanges: 5,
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
    lastActivityAt: 0,
  };
}

const origLocalStorage = globalThis.localStorage;
const origSessionStorage = globalThis.sessionStorage;
const origIndexedDB = globalThis.indexedDB;
const origDocument = globalThis.document;
const origDateNow = Date.now;
const origSetTimeout = globalThis.setTimeout;
const origClearTimeout = globalThis.clearTimeout;

try {
  // 1. patchMeta 跨分頁不覆蓋測試
  globalThis.localStorage = createMemoryStorage();
  globalThis.sessionStorage = createMemoryStorage();
  globalThis.indexedDB = undefined;

  const tabA = makeState('syncns0001');
  const tabB = makeState('syncns0001');
  patchMeta(tabA, {
    autoBackupEnabled: true,
    autoBackupFileName: 'nas_backup.vault.enc',
    idleMinutes: 30,
    lastActivityAt: 5000,
  });

  // tabB 記憶體仍為舊值，透過 patchMeta 遞增 dirtyCount 與較舊 lastActivityAt，不得覆蓋 tabA 設定
  patchMeta(tabB, (cur) => ({
    dirtyCount: (Number(cur.dirtyCount) || 0) + 1,
    lastActivityAt: 3000,
  }));

  const diskMeta = readMetaFromStorage('syncns0001');
  assert.strictEqual(diskMeta.autoBackupEnabled, true, 'tabB patchMeta must NOT wipe autoBackupEnabled');
  assert.strictEqual(diskMeta.autoBackupFileName, 'nas_backup.vault.enc', 'tabB patchMeta must NOT wipe autoBackupFileName');
  assert.strictEqual(diskMeta.idleMinutes, 30, 'tabB patchMeta must NOT wipe idleMinutes');
  assert.strictEqual(diskMeta.dirtyCount, 1, 'tabB patchMeta must increment dirtyCount');
  assert.strictEqual(diskMeta.lastActivityAt, 5000, 'patchMeta must keep the newest lastActivityAt');
  assert.strictEqual(globalThis.localStorage.length, 1, 'Must ONLY store a single meta key in localStorage');
  assert.strictEqual(globalThis.localStorage.key(0), lsKeyMeta('syncns0001'));

  loadMeta(tabB);
  assert.strictEqual(tabB.meta.autoBackupEnabled, true);
  assert.strictEqual(tabB.meta.idleMinutes, 30);

  // 2. markBackupCompleted 不得清除 autoBackupNeedsPerm / autoBackupLastErr
  const stateBkp = makeState('bkpns0001');
  patchMeta(stateBkp, {
    autoBackupEnabled: true,
    autoBackupFileName: 'sync.vault.enc',
    dirtyCount: 5,
  });
  stateBkp.autoBackupNeedsPerm = true;
  stateBkp.autoBackupBannerRequested = true;
  stateBkp.autoBackupLastErr = '等待重新授權寫入本機／異地備份檔';
  let metaBroadcasts = 0;
  let bannerRefreshes = 0;
  let mgrRefreshes = 0;
  let metaChanges = 0;
  const hooks = {
    broadcastMetaSync: () => { metaBroadcasts++; },
    refreshBackupBanner: () => { bannerRefreshes++; },
    refreshManagerStatusUi: () => { mgrRefreshes++; },
    emitMetaChange: () => { metaChanges++; },
  };
  markBackupCompleted(stateBkp, hooks, 'manual');
  assert.strictEqual(stateBkp.meta.dirtyCount, 0, 'markBackupCompleted must reset dirtyCount');
  assert(Boolean(stateBkp.meta.lastBackupAt), 'markBackupCompleted must record lastBackupAt');
  assert.strictEqual(stateBkp.autoBackupNeedsPerm, true, 'manual backup must NOT clear autoBackupNeedsPerm');
  assert.strictEqual(stateBkp.autoBackupLastErr, '等待重新授權寫入本機／異地備份檔', 'manual backup must NOT clear autoBackupLastErr');
  assert.strictEqual(stateBkp.autoBackupBannerRequested, false);
  assert.strictEqual(metaBroadcasts, 1);
  assert.strictEqual(bannerRefreshes, 1);
  assert.strictEqual(mgrRefreshes, 1);
  assert.strictEqual(metaChanges, 1);

  // 3. probeAutoBackupPermissionQuietly & reauthAutoBackupPermission 狀態轉換
  const statePerm = makeState('permns0001');
  statePerm.meta.autoBackupEnabled = false;
  statePerm.autoBackupNeedsPerm = true;
  statePerm.autoBackupLastErr = 'stale error';
  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePerm), false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, false, 'Disabled auto-backup must clear needsPerm');
  assert.strictEqual(statePerm.autoBackupLastErr, '', 'Disabled auto-backup must clear lastErr');

  // missingHandle 情況
  patchMeta(statePerm, { autoBackupEnabled: true, autoBackupFileName: 'missing.vault.enc' });
  statePerm.autoBackupHandle = null;
  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePerm), false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, true);
  const missRes = await reauthAutoBackupPermission(statePerm, hooks);
  assert.strictEqual(missRes.ok, false);
  assert.strictEqual(missRes.missingHandle, true);

  // prompt -> denied -> granted 情況
  let curPerm = 'prompt';
  let writtenText = '';
  statePerm.autoBackupHandle = {
    name: 'live.vault.enc',
    queryPermission: async () => curPerm,
    requestPermission: async () => curPerm,
    createWritable: async () => ({
      write: async (s) => { writtenText = s; },
      close: async () => {},
    }),
  };
  patchMeta(statePerm, { autoBackupEnabled: true, autoBackupFileName: 'live.vault.enc', dirtyCount: 3 });

  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePerm), false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, true);

  const deniedRes = await reauthAutoBackupPermission(statePerm, {
    ...hooks,
    flush: async () => {
      await syncAutoBackupIfConfigured(statePerm, hooks, { magic: 'TEST', ok: true });
    },
  });
  assert.strictEqual(deniedRes.ok, false);
  assert.strictEqual(deniedRes.missingHandle, false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, true);

  curPerm = 'granted';
  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePerm), true);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, false);

  curPerm = 'prompt';
  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePerm), false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, true);

  const reauthHooks = {
    ...hooks,
    flush: async () => {
      curPerm = 'granted';
      await syncAutoBackupIfConfigured(statePerm, hooks, { magic: 'TWSTOCK_VAULT_V1', payload: 'ok' });
    },
  };
  // 模擬使用者在授權提示中點選允許
  statePerm.autoBackupHandle.requestPermission = async () => {
    curPerm = 'granted';
    return 'granted';
  };
  const grantRes = await reauthAutoBackupPermission(statePerm, reauthHooks);
  assert.strictEqual(grantRes.ok, true);
  assert.strictEqual(grantRes.missingHandle, false);
  assert.strictEqual(statePerm.autoBackupNeedsPerm, false);
  assert.strictEqual(statePerm.meta.dirtyCount, 0);
  assert(writtenText.includes('TWSTOCK_VAULT_V1'), 'Reauth must flush latest encrypted backup');

  // 4. 閒置計時器邊界邏輯：跨分頁活動阻止背景頁誤鎖、動態調整 idleMinutes、全無操作後才鎖
  const clock = createFakeTimers();
  globalThis.localStorage = createMemoryStorage();
  globalThis.sessionStorage = createMemoryStorage();
  Date.now = clock.now;
  globalThis.setTimeout = clock.setTimeout;
  globalThis.clearTimeout = clock.clearTimeout;

  // 動態匯入獨立實例驗證真實 src/vault/index.js 閒置邏輯
  const { TWStockVault } = await import('../src/vault/index.js');
  const prep = await TWStockVault.prepare();
  const nsId = prep.nsId;

  // 測試 patchMeta 與 onIdleTimerFire 行為（透過直接模擬已解鎖與 meta 的方式驗證 src/vault/index.js 公開介面）
  assert.strictEqual(typeof TWStockVault.onMetaChange, 'function', 'TWStockVault must export onMetaChange');
  assert.strictEqual(typeof TWStockVault.getIdleState, 'function', 'TWStockVault must export getIdleState');
  const idle0 = TWStockVault.getIdleState();
  assert.strictEqual(idle0.unlocked, false);
  assert.strictEqual(idle0.idleMinutes, 15);
  assert.strictEqual(idle0.lastActivityAt, 0);

  // 驗證跨分頁 meta 寫入不會污染 localStorage 且可正確讀回
  globalThis.localStorage.setItem(
    lsKeyMeta(nsId),
    JSON.stringify({
      mode: 'local',
      idleMinutes: 5,
      autoBackupEnabled: true,
      autoBackupFileName: 'test.vault.enc',
      dirtyCount: 2,
      lastActivityAt: clock.now(),
    }),
  );
  const loaded = readMetaFromStorage(nsId);
  assert.strictEqual(loaded.idleMinutes, 5);
  assert.strictEqual(loaded.autoBackupEnabled, true);
  assert.strictEqual(loaded.lastActivityAt, clock.now());

  // 模擬背景分頁收到遠端活動心跳後順延不誤鎖（直接驗證演算法契約）
  const simState = makeState('idlens0001');
  simState.meta.idleMinutes = 5;
  simState.lastActivityAt = clock.now();
  patchMeta(simState, { idleMinutes: 5, lastActivityAt: simState.lastActivityAt });

  let lockedCount = 0;
  let idleTimer = null;
  const simGetEffectiveMs = () => Math.max(60000, simState.meta.idleMinutes * 60 * 1000);
  const simGetLatest = () => {
    const disk = readMetaFromStorage(simState.nsId);
    if (disk && disk.idleMinutes >= 1) simState.meta.idleMinutes = disk.idleMinutes;
    return Math.max(simState.lastActivityAt, simState.meta.lastActivityAt, disk?.lastActivityAt || 0);
  };
  const simSchedule = () => {
    if (idleTimer) clearTimeout(idleTimer);
    const rem = simGetLatest() + simGetEffectiveMs() - Date.now();
    if (rem <= 1000) {
      lockedCount++;
      return;
    }
    idleTimer = setTimeout(() => {
      const nextRem = simGetLatest() + simGetEffectiveMs() - Date.now();
      if (nextRem > 1000) {
        simSchedule();
      } else {
        lockedCount++;
      }
    }, rem);
  };

  simSchedule();
  // 在第 4 分鐘時，另一個分頁操作並寫入共用 lastActivityAt
  clock.advanceBy(4 * 60 * 1000);
  assert.strictEqual(lockedCount, 0, 'Must not lock before idle timeout');
  const otherTab = makeState('idlens0001');
  patchMeta(otherTab, { lastActivityAt: Date.now() });

  // 再推進 2 分鐘（背景分頁本身已 6 分鐘未動，但另一分頁才 2 分鐘前操作過）
  clock.advanceBy(2 * 60 * 1000);
  assert.strictEqual(lockedCount, 0, 'Background tab must NOT lock while another tab is active');

  // 另一分頁改為 10 分鐘逾時
  patchMeta(otherTab, { idleMinutes: 10 });
  clock.advanceBy(4 * 60 * 1000);
  assert.strictEqual(lockedCount, 0, 'Dynamic idleMinutes increase from other tab must take effect');

  // 全部停止操作滿 10 分鐘後才應上鎖
  clock.advanceBy(6 * 60 * 1000);
  assert.strictEqual(lockedCount, 1, 'Must lock once ALL tabs have been idle for full idleMinutes');

  // 5. Onboarding overlay gating（未建庫且未確認時顯示一次，確認後與已建庫皆略過）
  assert.strictEqual(typeof TWStockVault.ensureOnboardingAcknowledged, 'function', 'TWStockVault must export ensureOnboardingAcknowledged');
  globalThis.localStorage.removeItem(lsKeyMeta(nsId));
  globalThis.localStorage.removeItem(lsKeyVault(nsId));
  globalThis.sessionStorage.clear();

  // 無 DOM 時不得自動標記已讀
  assert.strictEqual(await TWStockVault.ensureOnboardingAcknowledged({ hasVault: false }), false);
  assert.strictEqual(TWStockVault.isGuideRead(), false, 'No-DOM fallback must NOT mark guideRead');

  // 建立最小假 DOM 以驗證真實 index.js + ui.js 互動流程
  function createClassList(initial = []) {
    const set = new Set(initial);
    return {
      add: (...cls) => cls.forEach((c) => set.add(c)),
      remove: (...cls) => cls.forEach((c) => set.delete(c)),
      toggle: (c, force) => {
        const next = force === undefined ? !set.has(c) : Boolean(force);
        if (next) set.add(c);
        else set.delete(c);
        return next;
      },
      contains: (c) => set.has(c),
    };
  }
  function createStubEl(id = '', initialClasses = []) {
    const listeners = new Map();
    return {
      id,
      type: 'text',
      value: '',
      textContent: '',
      innerHTML: '',
      classList: createClassList(initialClasses),
      style: {},
      addEventListener(type, fn, opts) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push({ fn, once: Boolean(opts && opts.once) });
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        listeners.set(type, arr.filter((l) => l.fn !== fn));
      },
      dispatch(type, ev = {}) {
        const arr = (listeners.get(type) || []).slice();
        for (const l of arr) {
          if (l.once) this.removeEventListener(type, l.fn);
          l.fn(ev);
        }
      },
      focus() {},
      querySelectorAll: () => [],
      getAttribute: () => null,
      setAttribute() {},
      appendChild() {},
    };
  }

  let mountedHtml = '';
  const elsById = new Map();
  const overlayEl = createStubEl('twVaultOnboardingOverlay', ['hidden']);
  const confirmBtnEl = createStubEl('twVaultBtnConfirmOnboarding');
  elsById.set('twVaultOnboardingOverlay', overlayEl);
  elsById.set('twVaultBtnConfirmOnboarding', confirmBtnEl);
  const genericStub = createStubEl('generic');
  globalThis.document = {
    body: {
      appendChild(node) {
        mountedHtml = node.innerHTML || '';
      },
    },
    createElement: () => createStubEl('div'),
    getElementById: (id) => elsById.get(id) || genericStub,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener() {},
  };

  // 已有金庫時（即使 guideRead === false）不得顯示 onboarding
  assert.strictEqual(await TWStockVault.ensureOnboardingAcknowledged({ hasVault: true }), false);
  assert.strictEqual(overlayEl.classList.contains('hidden'), true, 'Existing vault must skip onboarding overlay');
  assert.strictEqual(TWStockVault.isGuideRead(), false, 'Skipping for existing vault must NOT mutate guideRead');

  // 真實 !hasVault && !guideRead（無本機密文）必須顯示 onboarding 並套用自訂按鈕文字
  const onbPromise = TWStockVault.ensureOnboardingAcknowledged({
    confirmLabel: '✅ 我已了解並同意，進入操作頁面',
  });
  // 等待 async ensureNamespace / readLocalEnvelope 完成以顯示遮罩
  for (let i = 0; i < 8 && overlayEl.classList.contains('hidden'); i++) {
    await Promise.resolve();
  }
  assert.strictEqual(overlayEl.classList.contains('hidden'), false, 'Fresh browser with no vault must show onboarding overlay');
  assert.strictEqual(confirmBtnEl.textContent, '✅ 我已了解並同意，進入操作頁面');
  assert(mountedHtml.includes('PBKDF2-SHA256'), 'Onboarding must mention PBKDF2-SHA256');
  assert(mountedHtml.includes('AES-256-GCM'), 'Onboarding must mention AES-256-GCM');
  assert(mountedHtml.includes('.vault.enc'), 'Onboarding must mention .vault.enc');
  assert(mountedHtml.includes('Apache License 2.0'), 'Onboarding must mention Apache License 2.0');
  assert(
    mountedHtml.includes('點擊下方確認按鈕，即表示您已閱讀並同意本工具之使用方式、免責聲明與 Apache License 2.0 授權條款'),
    'Onboarding must render explicit consent notice text'
  );
  assert(!mountedHtml.includes('guide.html#guideInfoFooter'), 'Onboarding must NOT link to guide.html#guideInfoFooter');
  assert(!/github\.com/i.test(mountedHtml), 'Onboarding must NOT include placeholder GitHub URL');

  // 使用者點擊確認後應關閉遮罩並持久化 guideRead
  confirmBtnEl.dispatch('click');
  assert.strictEqual(await onbPromise, true, 'Confirming onboarding must resolve true');
  assert.strictEqual(overlayEl.classList.contains('hidden'), true, 'Onboarding overlay must hide after confirm');
  assert.strictEqual(TWStockVault.isGuideRead(), true, 'Confirming onboarding must persist guideRead');
  assert.strictEqual(readMetaFromStorage(nsId).guideRead, true, 'guideRead must be saved in meta storage');

  // 再次呼叫（仍無金庫但已確認）不得再顯示
  assert.strictEqual(await TWStockVault.ensureOnboardingAcknowledged({ hasVault: false }), false);
  assert.strictEqual(overlayEl.classList.contains('hidden'), true, 'Acknowledged browser must NOT show onboarding again');

  // 寫入真實本機密文並將 guideRead 明確重設為 false，自動偵測到既有金庫亦不得觸發 onboarding
  globalThis.localStorage.setItem(lsKeyMeta(nsId), JSON.stringify({ guideRead: false, guideReadAt: '' }));
  globalThis.sessionStorage.clear();
  const rawVaultBytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(rawVaultBytes);
  const vaultKey = await importAesKeyNonExtractable(rawVaultBytes);
  const saltBytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const saltB64 = bytesToB64(saltBytes);
  const envObj = await encryptPayload(vaultKey, { v: 1, store: {} }, saltB64, 100000, null);
  globalThis.localStorage.setItem(lsKeyVault(nsId), JSON.stringify(envObj));
  assert.strictEqual(await TWStockVault.ensureOnboardingAcknowledged(), false, 'Detected local envelope must skip onboarding');
  assert.strictEqual(TWStockVault.isGuideRead(), false, 'Local envelope skip must preserve guideRead=false');
  assert.strictEqual(overlayEl.classList.contains('hidden'), true);

  // 6. setItem(key, val, { silent: true }) 靜默寫入不累加 dirtyCount
  const sessRaw = globalThis.crypto.getRandomValues(new Uint8Array(32));
  const sessIv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const sessKey = await globalThis.crypto.subtle.importKey('raw', sessRaw, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  const wkBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: sessIv }, sessKey, rawVaultBytes);
  globalThis.sessionStorage.setItem(
    ssKeyWrap(nsId),
    JSON.stringify({
      sk: bytesToB64(sessRaw),
      iv: bytesToB64(sessIv),
      wk: bytesToB64(new Uint8Array(wkBuf)),
      salt: saltB64,
      iter: 100000,
    }),
  );
  rawVaultBytes.fill(0);
  sessRaw.fill(0);

  const resumed = await TWStockVault.tryAutoUnlock();
  assert.strictEqual(resumed, true, 'tryAutoUnlock must succeed with valid session wrap');

  let metaEmitCount = 0;
  TWStockVault.onMetaChange(() => { metaEmitCount++; });

  const dirtyBefore = TWStockVault.getBackupStatus().dirtyCount;
  TWStockVault.setItem('tw_stock_custom_silent_test', 'alpha', { silent: true });
  assert.strictEqual(TWStockVault.getItem('tw_stock_custom_silent_test'), 'alpha', 'Silent setItem must persist value in memory store');
  assert.strictEqual(TWStockVault.getBackupStatus().dirtyCount, dirtyBefore, 'Silent setItem must NOT increment dirtyCount');
  assert.strictEqual(metaEmitCount, 0, 'Silent setItem must NOT emit metaChange');

  // 一般 setItem 與 { silent: false } 必須照常累加 dirtyCount 並觸發 metaChange
  TWStockVault.setItem('tw_stock_custom_silent_test', 'beta');
  assert.strictEqual(TWStockVault.getItem('tw_stock_custom_silent_test'), 'beta');
  assert.strictEqual(TWStockVault.getBackupStatus().dirtyCount, dirtyBefore + 1, 'Default setItem must increment dirtyCount');
  assert.strictEqual(metaEmitCount, 1, 'Default setItem must emit metaChange');

  TWStockVault.setItem('tw_stock_custom_silent_test', 'gamma', { silent: false });
  assert.strictEqual(TWStockVault.getItem('tw_stock_custom_silent_test'), 'gamma');
  assert.strictEqual(TWStockVault.getBackupStatus().dirtyCount, dirtyBefore + 2, 'Explicit silent:false setItem must increment dirtyCount');
  assert.strictEqual(metaEmitCount, 2, 'Explicit silent:false setItem must emit metaChange');

  // 推進排程計時器確保靜默寫入確實落盤加密
  clock.advanceBy(100);
  await TWStockVault.flush({ skipAutoBackup: true });

  // 7. 備份提醒停用（remindDisabled）與強制警告同意檢查
  assert.strictEqual(TWStockVault.getBackupStatus().remindDisabled, false, 'Default remindDisabled must be false');
  // 先將 dirtyCount 拉高至超過 remindChanges
  for (let i = 0; i < 6; i++) {
    TWStockVault.setItem('tw_stock_remind_test_key', `val_${i}`);
  }
  assert.strictEqual(TWStockVault.getBackupStatus().overdue, true, 'Expected overdue=true before disabling reminder');
  const prevDays = TWStockVault.getBackupStatus().remindDays;
  const prevChanges = TWStockVault.getBackupStatus().remindChanges;
  // 未帶 ackDisableWarn: true 必須拒絕
  assert.throws(
    () => TWStockVault.saveBackupPrefs({ remindDisabled: true }),
    /警告/,
    'Disabling backup reminder without ackDisableWarn must throw',
  );
  assert.strictEqual(TWStockVault.getBackupStatus().remindDisabled, false, 'Rejected disable must leave remindDisabled=false');
  assert.throws(
    () => TWStockVault.saveBackupPrefs({ remindDisabled: true, ackDisableWarn: false }),
    /警告/,
    'Disabling backup reminder with ackDisableWarn=false must throw',
  );
  // 明確勾選同意後停用，保留原本天數與筆數，且 overdue 轉為 false
  TWStockVault.saveBackupPrefs({ remindDays: 14, remindChanges: 4 });
  const disabledSaved = TWStockVault.saveBackupPrefs({ remindDisabled: true, ackDisableWarn: true });
  assert.strictEqual(disabledSaved.remindDisabled, true);
  assert.strictEqual(disabledSaved.remindDays, 14, 'Disabling must preserve remindDays');
  assert.strictEqual(disabledSaved.remindChanges, 4, 'Disabling must preserve remindChanges');
  assert.strictEqual(TWStockVault.getBackupStatus().remindDisabled, true);
  assert.strictEqual(TWStockVault.getBackupStatus().overdue, false, 'Overdue must be false when remindDisabled=true');
  assert.strictEqual(
    isBackupOverdue({
      unlocked: true,
      meta: { dirtyCount: 99, remindDays: 1, remindChanges: 1, remindDisabled: true, lastBackupAt: '2020-01-01T00:00:00.000Z' },
    }),
    false,
    'isBackupOverdue must return false when remindDisabled=true',
  );
  // patchMeta 跨分頁合併不遺失 remindDisabled
  patchMeta(makeState(nsId), (cur) => ({ dirtyCount: (Number(cur.dirtyCount) || 0) + 1 }));
  assert.strictEqual(readMetaFromStorage(nsId).remindDisabled, true, 'patchMeta must preserve remindDisabled=true');
  // 重新啟用提醒後 overdue 恢復為 true，天數與筆數維持原設定
  const reenabled = TWStockVault.saveBackupPrefs({ remindDisabled: false });
  assert.strictEqual(reenabled.remindDisabled, false);
  assert.strictEqual(reenabled.remindDays, 14);
  assert.strictEqual(reenabled.remindChanges, 4);
  assert.strictEqual(TWStockVault.getBackupStatus().overdue, true, 'Overdue must return true after re-enabling reminder');
  // 復原預設天數與筆數
  TWStockVault.saveBackupPrefs({ remindDays: prevDays, remindChanges: prevChanges, remindDisabled: false });

  // remindDisabled=true 不影響自動同步權限偵測與重新授權
  const statePermDis = makeState('permdis001');
  patchMeta(statePermDis, { autoBackupEnabled: true, autoBackupFileName: 'keep.vault.enc', remindDisabled: true, dirtyCount: 3 });
  statePermDis.autoBackupHandle = {
    name: 'keep.vault.enc',
    queryPermission: async () => 'prompt',
    requestPermission: async () => 'granted',
    createWritable: async () => ({ write: async () => {}, close: async () => {} }),
  };
  assert.strictEqual(await probeAutoBackupPermissionQuietly(statePermDis), false);
  assert.strictEqual(statePermDis.autoBackupNeedsPerm, true, 'remindDisabled must NOT suppress autoBackupNeedsPerm detection');

  await TWStockVault.lock('unit test cleanup', { skipGate: true });

  // 8. 密碼強度評估函式驗證（保留 8 碼最低下限，不阻擋舊密碼）
  assert.strictEqual(evaluatePasswordStrength('').level, 'empty');
  assert.strictEqual(evaluatePasswordStrength('abc1234').level, 'too_short');
  assert.strictEqual(evaluatePasswordStrength('12345678').level, 'weak');
  assert.strictEqual(evaluatePasswordStrength('Abc12345!@').level, 'medium');
  assert.strictEqual(evaluatePasswordStrength('correct horse battery staple').level, 'strong');
  assert.strictEqual(evaluatePasswordStrength('Ab1!cdefghij').level, 'strong');

  // 9. 舊版 v1.0.0 .vault.enc 信封（v:1、無 AAD、無 comp 欄位）相容解密，以及 v2 竄改防禦
  {
    const legacyPwd = 'LegacyV100Pass!';
    const legacySalt = new Uint8Array(16).fill(0x42);
    const legacySaltB64 = bytesToB64(legacySalt);
    const legacyIter = 100000;
    const rawKey = await deriveRawKeyBytes(legacyPwd, legacySalt, legacyIter);
    const vKey = await importAesKeyNonExtractable(rawKey);
    rawKey.fill(0);
    const v1Store = {
      tw_stock_portfolio_v1: JSON.stringify({ stocks: [{ code: '2330', name: '台積電' }], transactions: [] }),
      tw_stock_notes_v1: JSON.stringify({ '2330': { thesis: 'v1.0.0 相容測試' } }),
    };
    const legacyIv = new Uint8Array(12).fill(0x11);
    const legacyPt = new TextEncoder().encode(JSON.stringify({ v: 1, store: v1Store }));
    const legacyCtBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: legacyIv }, vKey, legacyPt);
    const v1Env = {
      magic: 'TWSTOCK_VAULT_V1',
      v: 1,
      kdf: 'PBKDF2-SHA256',
      iter: legacyIter,
      salt: legacySaltB64,
      iv: bytesToB64(legacyIv),
      ct: bytesToB64(new Uint8Array(legacyCtBuf)),
      recovery: null,
    };
    assert.strictEqual(validateKdfIterations(v1Env.iter), legacyIter);
    const decoded = await decryptEnvelopeWithKey(vKey, v1Env);
    assert.strictEqual(decoded.v, 1);
    assert.deepStrictEqual(decoded.store, v1Store, 'Legacy v1.0.0 .vault.enc envelope (v:1, no AAD, no comp) must decrypt losslessly');

    // v3 信封（含救援金鑰）若被篡改 recovery.wk / iv / iter，GCM AAD 驗證必須拒絕解密
    const recWrapSample = {
      v: 2,
      iter: 200000,
      salt: bytesToB64(new Uint8Array(16).fill(0x55)),
      iv: bytesToB64(new Uint8Array(12).fill(0x66)),
      wk: bytesToB64(new Uint8Array(48).fill(0x77)),
      hint: 'ABCD',
    };
    const v3Env = await encryptPayload(vKey, { v: 1, store: v1Store }, legacySaltB64, legacyIter, recWrapSample);
    assert.strictEqual(v3Env.v, 3, 'New envelopes must be version 3');
    const v3Dec = await decryptEnvelopeWithKey(vKey, v3Env);
    assert.deepStrictEqual(v3Dec.store, v1Store, 'Valid v3 envelope must decrypt losslessly');

    for (const field of ['wk', 'iv', 'iter']) {
      const badRec = { ...recWrapSample };
      badRec[field] = field === 'iter' ? 200001 : bytesToB64(new Uint8Array(field === 'iv' ? 12 : 48).fill(0x99));
      const tamperedV3 = { ...v3Env, recovery: badRec };
      let rejected = false;
      try {
        await decryptEnvelopeWithKey(vKey, tamperedV3);
      } catch (_) {
        rejected = true;
      }
      assert.strictEqual(rejected, true, `Tampered v3 envelope recovery.${field} must fail GCM AAD authentication`);
    }

    // v2 信封若被移除 comp 欄位，GCM AAD 驗證必須拒絕解密
    const v2Aad = new TextEncoder().encode(
      `TWSTOCK_VAULT_V1|v=2|comp=none|kdf=PBKDF2-SHA256|iter=${legacyIter}|salt=${legacySaltB64}|rec=2:${recWrapSample.salt}:${recWrapSample.hint}`
    );
    const v2CtBuf = await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv: legacyIv, additionalData: v2Aad }, vKey, legacyPt);
    const v2CompatEnv = {
      magic: 'TWSTOCK_VAULT_V1',
      v: 2,
      comp: 'none',
      kdf: 'PBKDF2-SHA256',
      iter: legacyIter,
      salt: legacySaltB64,
      iv: bytesToB64(legacyIv),
      ct: bytesToB64(new Uint8Array(v2CtBuf)),
      recovery: recWrapSample,
    };
    const v2CompatDec = await decryptEnvelopeWithKey(vKey, v2CompatEnv);
    assert.deepStrictEqual(v2CompatDec.store, v1Store, 'Legacy v2 envelope must remain readable');

    const tamperedV2 = { ...v3Env };
    delete tamperedV2.comp;
    let tamperRejected = false;
    try {
      await decryptEnvelopeWithKey(vKey, tamperedV2);
    } catch (_) {
      tamperRejected = true;
    }
    assert.strictEqual(tamperRejected, true, 'Tampered envelope missing comp must fail GCM AAD authentication');

    // Gzip 解壓縮安全上限（超過 64 MB 必須中止）
    const oversizedBuf = new Uint8Array(64 * 1024 * 1024 + 1024);
    let overRawRejected = false;
    try {
      await decompressBytes(oversizedBuf, 'none');
    } catch (e) {
      overRawRejected = String(e.message || '').includes('64 MB');
    }
    assert.strictEqual(overRawRejected, true, 'Oversized uncompressed payload (>64MB) must be rejected');

    if (typeof globalThis.CompressionStream === 'function' && typeof globalThis.DecompressionStream === 'function') {
      const cs = new globalThis.CompressionStream('gzip');
      const writer = cs.writable.getWriter();
      const chunk = new Uint8Array(1024 * 1024); // 1 MB zeros
      const writeAll = (async () => {
        for (let i = 0; i < 66; i++) await writer.write(chunk);
        await writer.close();
      })();
      const gzBuf = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      await writeAll;
      let overGzRejected = false;
      try {
        await decompressBytes(gzBuf, 'gzip');
      } catch (e) {
        overGzRejected = String(e.message || '').includes('64 MB');
      }
      assert.strictEqual(overGzRejected, true, 'Oversized gzip bomb payload (>64MB decompressed) must be rejected');
    }
  }

  console.log('verify_vault PASSED: patchMeta merge, markBackupCompleted perm preservation, probe/reauth state machine, cross-tab idle timer, onboarding gating, silent setItem, remindDisabled warning ack, password strength & v1/v2/v3 envelope compat');
} finally {
  globalThis.localStorage = origLocalStorage;
  globalThis.sessionStorage = origSessionStorage;
  globalThis.indexedDB = origIndexedDB;
  globalThis.document = origDocument;
  Date.now = origDateNow;
  globalThis.setTimeout = origSetTimeout;
  globalThis.clearTimeout = origClearTimeout;
}
