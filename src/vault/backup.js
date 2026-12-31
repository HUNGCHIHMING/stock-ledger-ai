import {
  NON_BACKUP_KEYS,
  DEFAULT_REMIND_DAYS,
  DEFAULT_REMIND_CHANGES,
} from '../shared/constants.js';
import {
  patchMeta,
  loadAutoBackupHandleFromIdb,
  saveAutoBackupHandleToIdb,
} from './storage.js';

export function buildBackupStore(storeObj) {
  const out = {};
  for (const k of Object.keys(storeObj || {})) {
    if (!NON_BACKUP_KEYS.has(k)) {
      out[k] = storeObj[k];
    }
  }
  return out;
}

export function buildPlaintextBackupPayload(memStore) {
  const parseOrNull = (k) => {
    try {
      return Object.prototype.hasOwnProperty.call(memStore, k) ? JSON.parse(memStore[k]) : null;
    } catch (_) {
      return null;
    }
  };
  const rawPort = parseOrNull('tw_stock_portfolio_v1');
  const dataObj = rawPort && rawPort.data ? rawPort.data : rawPort;
  return {
    exportedAt: new Date().toISOString(),
    format: 'twstock_full_v2',
    privacyNote: '純本機個人加密金庫匯出之完整資料備份，絕不經由伺服器上傳，亦刻意排除 API Key 與所有行情／AI 暫存快取。',
    data: dataObj || null,
    notes: parseOrNull('tw_stock_analysis_notes_v1') || {},
    manualFinancials: parseOrNull('tw_stock_analysis_manual_fin_v1') || {},
    watchlist: parseOrNull('tw_stock_analysis_watchlist_v1') || [],
  };
}

export function isBackupOverdue(state) {
  if (!state.unlocked) return false;
  if (state.meta && state.meta.remindDisabled) return false;
  const dirty = Number(state.meta.dirtyCount) || 0;
  if (dirty <= 0) return false;
  if (dirty >= (state.meta.remindChanges || DEFAULT_REMIND_CHANGES)) return true;
  if (state.meta.lastBackupAt) {
    const lastMs = Date.parse(state.meta.lastBackupAt);
    const dayLimit = (state.meta.remindDays || DEFAULT_REMIND_DAYS) * 86400000;
    if (Number.isFinite(lastMs) && Date.now() - lastMs >= dayLimit) return true;
  }
  return false;
}

export function isBannerSnoozed(state) {
  if (state.bannerSnoozedAtCount < 0) return false;
  const step = Math.max(1, Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES);
  return (Number(state.meta.dirtyCount) || 0) < state.bannerSnoozedAtCount + step;
}

export function markBackupCompleted(state, hooks, reasonLabel = '') {
  patchMeta(state, {
    lastBackupAt: new Date().toISOString(),
    dirtyCount: 0,
  });
  // 注意：手動下載備份不會恢復實體檔案控制權的 readwrite 權限，因此不清除 autoBackupNeedsPerm / autoBackupLastErr
  state.autoBackupBannerRequested = false;
  state.bannerSnoozedAtCount = -1;
  if (hooks && hooks.broadcastMetaSync) hooks.broadcastMetaSync();
  if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
  if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
  if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
  return reasonLabel;
}

function isDemoMode() {
  try {
    const demo = globalThis.TWStockDemo;
    return Boolean(demo && typeof demo.isActive === 'function' && demo.isActive());
  } catch (_) {
    return false;
  }
}

export async function probeAutoBackupPermissionQuietly(state) {
  if (isDemoMode()) {
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    state.autoBackupLastErr = '';
    return false;
  }
  if (!state.meta.autoBackupEnabled) {
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    state.autoBackupLastErr = '';
    return false;
  }
  try {
    if (!state.autoBackupHandle) {
      state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
    }
    if (!state.autoBackupHandle) {
      state.autoBackupNeedsPerm = true;
      state.autoBackupLastErr = '尚未選取自動同步檔案或控制權已失效';
      return false;
    }
    const curPerm =
      typeof state.autoBackupHandle.queryPermission === 'function'
        ? await state.autoBackupHandle.queryPermission({ mode: 'readwrite' })
        : 'granted';
    if (curPerm === 'granted') {
      state.autoBackupNeedsPerm = false;
      state.autoBackupBannerRequested = false;
      state.permBannerSnoozed = false;
      state.autoBackupLastErr = '';
      return true;
    }
    state.autoBackupNeedsPerm = true;
    state.autoBackupLastErr = '等待重新授權寫入本機／異地備份檔';
  } catch (err) {
    state.autoBackupNeedsPerm = true;
    state.autoBackupLastErr = (err && err.message) || '無法檢查自動同步檔案權限';
  }
  return false;
}

export async function reauthAutoBackupPermission(state, hooks) {
  if (isDemoMode()) {
    return {
      ok: false,
      missingHandle: true,
      message: '線上示範模式不支援自動同步備份，請下載離線正式版後使用',
    };
  }
  if (!state.meta.autoBackupEnabled) {
    return {
      ok: false,
      missingHandle: true,
      message: '尚未啟用自動同步備份，請先綁定 .vault.enc 檔',
    };
  }
  if (!state.autoBackupHandle) {
    state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
  }
  if (!state.autoBackupHandle) {
    state.autoBackupNeedsPerm = true;
    state.autoBackupLastErr = '找不到原自動同步檔案控制權，請重新綁定 .vault.enc 檔';
    if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
    if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
    if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
    return {
      ok: false,
      missingHandle: true,
      message: state.autoBackupLastErr,
    };
  }
  try {
    const perm =
      typeof state.autoBackupHandle.requestPermission === 'function'
        ? await state.autoBackupHandle.requestPermission({ mode: 'readwrite' })
        : 'granted';
    if (perm !== 'granted') {
      state.autoBackupNeedsPerm = true;
      state.autoBackupLastErr = '尚未授予檔案寫入權限，請再試一次';
      if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
      if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
      if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
      return {
        ok: false,
        missingHandle: false,
        message: state.autoBackupLastErr,
      };
    }
    state.autoBackupNeedsPerm = false;
    state.autoBackupBannerRequested = false;
    state.permBannerSnoozed = false;
    state.autoBackupLastErr = '';
    if (hooks && hooks.flush) await hooks.flush();
    if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
    if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
    if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
    if (state.autoBackupNeedsPerm) {
      return {
        ok: false,
        missingHandle: false,
        fileName: state.meta.autoBackupFileName || '',
        message: state.autoBackupLastErr || '自動同步寫入失敗',
      };
    }
    return {
      ok: true,
      missingHandle: false,
      fileName: state.meta.autoBackupFileName || '',
      message: `已恢復自動同步並完成寫入：${state.meta.autoBackupFileName || '.vault.enc'}`,
    };
  } catch (err) {
    state.autoBackupNeedsPerm = true;
    state.autoBackupLastErr = (err && err.message) || '重新授權自動同步失敗';
    if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
    if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
    if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
    return {
      ok: false,
      missingHandle: false,
      message: state.autoBackupLastErr,
    };
  }
}

export async function syncAutoBackupIfConfigured(state, hooks, env, opts = {}) {
  if (isDemoMode()) return false;
  const quiet = Boolean(opts && opts.quiet);
  const serialized = JSON.stringify(env);
  if (state.meta.autoBackupEnabled) {
    try {
      if (!state.autoBackupHandle) {
        state.autoBackupHandle = await loadAutoBackupHandleFromIdb(state.nsId);
      }
      if (!state.autoBackupHandle) {
        state.autoBackupNeedsPerm = true;
        if (!quiet) state.autoBackupBannerRequested = true;
        state.autoBackupLastErr = '尚未選取自動同步檔案或控制權已失效';
        if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
        if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
        if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
        return false;
      }
      const perm =
        typeof state.autoBackupHandle.queryPermission === 'function'
          ? await state.autoBackupHandle.queryPermission({ mode: 'readwrite' })
          : 'granted';
      if (perm !== 'granted') {
        state.autoBackupNeedsPerm = true;
        if (!quiet) state.autoBackupBannerRequested = true;
        state.autoBackupLastErr = '等待重新授權寫入本機／異地備份檔';
        if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
        if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
        if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
        return false;
      }
      const w = await state.autoBackupHandle.createWritable();
      await w.write(serialized);
      await w.close();
      patchMeta(state, {
        lastBackupAt: new Date().toISOString(),
        dirtyCount: 0,
      });
      state.autoBackupNeedsPerm = false;
      state.autoBackupBannerRequested = false;
      state.permBannerSnoozed = false;
      state.autoBackupLastErr = '';
      state.bannerSnoozedAtCount = -1;
      if (hooks && hooks.broadcastMetaSync) hooks.broadcastMetaSync();
      if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
      if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
      if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
      return true;
    } catch (err) {
      state.autoBackupNeedsPerm = true;
      if (!quiet) state.autoBackupBannerRequested = true;
      state.autoBackupLastErr = (err && err.message) || '寫入自動備份檔失敗';
      if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
      if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
      if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
      return false;
    }
  }
  return false;
}

export async function bindAutoBackupFile(state, hooks, injectedHandle = null) {
  if (isDemoMode()) {
    throw new Error('線上示範模式不支援綁定本機自動同步檔；下載離線正式版即可使用');
  }
  let handle = injectedHandle;
  if (handle != null) {
    if (
      typeof globalThis.FileSystemFileHandle === 'function' &&
      !(handle instanceof globalThis.FileSystemFileHandle)
    ) {
      throw new Error('無效的檔案控制權物件（需為 FileSystemFileHandle）');
    }
  }
  if (!handle) {
    if (typeof globalThis.showSaveFilePicker !== 'function') {
      throw new Error('目前瀏覽器不支援直接寫入實體檔（Firefox / Safari 請使用「下載 .vault.enc 備份」或「匯出完整資料 JSON」）');
    }
    try {
      handle = await globalThis.showSaveFilePicker({
        suggestedName: `twstock_autobackup_${state.nsId || 'vault'}.vault.enc`,
        types: [{ description: 'Encrypted Auto-Backup Vault', accept: { 'application/json': ['.enc'] } }],
      });
    } catch (err) {
      if (err && err.name === 'AbortError') throw err;
      if (err && err.name === 'SecurityError') {
        throw new Error('瀏覽器安全限制拒絕開啟檔案存檔對話框（請確認使用新版 Chrome / Edge / Brave 並直接點擊按鈕操作）');
      }
      throw new Error((err && err.message) || '開啟自動同步備份檔失敗');
    }
  }
  const fileName = handle.name || `twstock_autobackup_${state.nsId || 'vault'}.vault.enc`;
  state.autoBackupHandle = handle;
  patchMeta(state, {
    autoBackupEnabled: true,
    autoBackupFileName: fileName,
  });
  state.autoBackupNeedsPerm = false;
  state.autoBackupBannerRequested = false;
  state.permBannerSnoozed = false;
  state.autoBackupLastErr = '';
  await saveAutoBackupHandleToIdb(state.nsId, handle);
  if (hooks && hooks.flush) await hooks.flush();
  if (hooks && hooks.broadcastMetaSync) hooks.broadcastMetaSync();
  if (hooks && hooks.refreshManagerStatusUi) hooks.refreshManagerStatusUi();
  if (hooks && hooks.refreshBackupBanner) hooks.refreshBackupBanner();
  if (hooks && hooks.emitMetaChange) hooks.emitMetaChange();
  return state.meta.autoBackupFileName;
}
