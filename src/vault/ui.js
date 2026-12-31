import {
  KDF_ITERATIONS,
  VAULT_MAGIC,
  DEFAULT_IDLE_MINUTES,
  DEFAULT_REMIND_DAYS,
  DEFAULT_REMIND_CHANGES,
} from '../shared/constants.js';
import { bytesToB64, b64ToBytes, escapeHtml } from '../shared/format.js';
import { triggerBlobDownload } from '../shared/dom.js';
import {
  deriveRawKeyBytes,
  importAesKeyNonExtractable,
  generateRecoveryKey,
  wrapVaultRawKeyWithRecovery,
  unwrapVaultRawKeyWithRecovery,
  downloadRecoveryKitTxt,
  encryptPayload,
  decryptEnvelopeWithKey,
  validateKdfIterations,
} from './crypto.js';
import {
  lsKeyVault,
  loadMeta,
  saveMeta,
  patchMeta,
  clearAutoBackupHandleInIdb,
  readLocalEnvelope,
  writeEnvelopeToDisk,
  listLegacyPlaintextKeys,
  absorbAndWipeLegacyKeys,
} from './storage.js';
import { writeSessionWrap } from './session.js';
import {
  buildBackupStore,
  buildPlaintextBackupPayload,
  isBackupOverdue,
  isBannerSnoozed,
  markBackupCompleted,
  probeAutoBackupPermissionQuietly,
  reauthAutoBackupPermission,
  syncAutoBackupIfConfigured,
  bindAutoBackupFile,
} from './backup.js';

const EYE_SHOW_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />' +
  '<circle cx="12" cy="12" r="3" />' +
  '</svg>';

const EYE_HIDE_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.16 3.19" />' +
  '<path d="M6.61 6.61A17.7 17.7 0 0 0 2 12s3.5 7 10 7a10.4 10.4 0 0 0 5.39-1.61" />' +
  '<path d="M14.12 14.12a3 3 0 0 1-4.24-4.24" />' +
  '<line x1="2" y1="2" x2="22" y2="22" />' +
  '</svg>';

const PWD_RULE_CREATE_TEXT =
  '密碼規則：至少 8 個字元（區分大小寫）；無強制大小寫、數字或特殊符號要求，支援空白與符號，建議混用英數符號或 12 碼以上長片語。';

const PWD_RULE_UNLOCK_TEXT =
  '提示：主密碼區分大小寫（建立規則為至少 8 個字元，無強制特殊字元限制）。';

export function evaluatePasswordStrength(pwd) {
  const s = String(pwd ?? '');
  if (!s) {
    return { level: 'empty', score: 0, label: '', cls: 'text-slate-400' };
  }
  if (s.length < 8) {
    return {
      level: 'too_short',
      score: 1,
      label: `密碼強度：過短（目前 ${s.length} 碼，至少需 8 碼）`,
      cls: 'text-rose-400',
    };
  }
  let variety = 0;
  if (/[a-z]/.test(s)) variety += 1;
  if (/[A-Z]/.test(s)) variety += 1;
  if (/[0-9]/.test(s)) variety += 1;
  if (/[^A-Za-z0-9]/.test(s)) variety += 1;

  if (s.length >= 16 || (s.length >= 12 && variety >= 3)) {
    return {
      level: 'strong',
      score: 4,
      label: '密碼強度：強（長度與字元組合佳）',
      cls: 'text-emerald-400',
    };
  }
  if (s.length >= 12 || (s.length >= 10 && variety >= 2) || variety >= 3) {
    return {
      level: 'medium',
      score: 3,
      label: '密碼強度：中（建議 12 碼以上長片語或混用符號更安全）',
      cls: 'text-amber-300',
    };
  }
  return {
    level: 'weak',
    score: 2,
    label: '密碼強度：偏弱（已達 8 碼下限，建議加長至 12 碼以上）',
    cls: 'text-amber-300',
  };
}

function renderPwdFieldHtml(inputHtml, inputId, extraWrapClass = '') {
  const wrapClass = extraWrapClass ? `vault-pwd-field ${extraWrapClass}` : 'vault-pwd-field';
  return (
    `<div class="${wrapClass}">` +
    inputHtml +
    `<button type="button" class="vault-pwd-toggle" data-vault-pwd-toggle="${inputId}" aria-label="顯示密碼" aria-pressed="false" title="顯示密碼">${EYE_SHOW_SVG}</button>` +
    '</div>'
  );
}

function setPwdToggleState(btn, visible) {
  btn.classList.toggle('is-visible', visible);
  btn.setAttribute('aria-pressed', visible ? 'true' : 'false');
  const label = visible ? '隱藏密碼' : '顯示密碼';
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
  btn.innerHTML = visible ? EYE_HIDE_SVG : EYE_SHOW_SVG;
}

function resetPwdVisibility(container) {
  if (!container) return;
  container.querySelectorAll('[data-vault-pwd-toggle]').forEach((btn) => {
    const targetId = btn.getAttribute('data-vault-pwd-toggle');
    const inp = targetId ? document.getElementById(targetId) : null;
    if (inp) inp.type = 'password';
    setPwdToggleState(btn, false);
  });
}

function buildCreateWarnMessage(hasRecovery) {
  const base =
    '警告：重建空白金庫會覆寫瀏覽器內的舊密文（會清空網頁新增的交易、筆記與 API Key；但不會刪除你硬碟上的 .vault.enc / .json 備份檔與 *.local.js）。';
  if (hasRecovery) {
    return `${base}若你有「緊急救援金鑰」或備份檔，請改點下方「🆘 用救援金鑰重設密碼」或「📂 掛載 .vault.enc 檔」。`;
  }
  return `${base}若你有備份檔，請改點下方「📂 掛載 .vault.enc 檔」。`;
}

const UNLOCK_MAX_FAILS = 5;
const UNLOCK_COOLDOWN_MS = 30000;

export function createVaultUi(state, hooks) {
  let failedUnlockAttempts = 0;
  let cooldownUntil = 0;
  let cooldownTimer = null;
  let idleCountdownTimer = null;
  let pendingExportEncConfirm = false;

  function hasDockSettingsModal() {
    return Boolean(
      globalThis.TWStock &&
        globalThis.TWStock.Dock &&
        typeof globalThis.TWStock.Dock.openSettingsModal === 'function',
    );
  }

  function stopIdleCountdownTimer() {
    if (idleCountdownTimer) {
      clearInterval(idleCountdownTimer);
      idleCountdownTimer = null;
    }
  }

  function updateIdleCountdownLabel() {
    const el = document.getElementById('twVaultIdleCountdown');
    if (!el) return;
    if (!state.unlocked) {
      el.textContent = '--:--';
      return;
    }
    const idleMs = Math.max(60000, (Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES) * 60 * 1000);
    const lastTs = Math.max(Number(state.lastActivityAt) || 0, Number(state.meta.lastActivityAt) || 0) || Date.now();
    const remainSec = Math.max(0, Math.floor((lastTs + idleMs - Date.now()) / 1000));
    const mm = String(Math.floor(remainSec / 60)).padStart(2, '0');
    const ss = String(remainSec % 60).padStart(2, '0');
    el.textContent = `${mm}:${ss}`;
  }

  function startIdleCountdownTimer() {
    stopIdleCountdownTimer();
    updateIdleCountdownLabel();
    idleCountdownTimer = setInterval(() => {
      const modal = document.getElementById('twVaultManagerModal');
      if (!modal || modal.classList.contains('hidden') || !state.unlocked) {
        stopIdleCountdownTimer();
        return;
      }
      updateIdleCountdownLabel();
    }, 1000);
  }

  function syncUnlockCooldownUi() {
    const btn = document.getElementById('twVaultBtnSubmit');
    const remainMs = cooldownUntil - Date.now();
    if (remainMs <= 0) {
      if (cooldownTimer) {
        clearInterval(cooldownTimer);
        cooldownTimer = null;
      }
      if (btn && state.gateState && (state.gateState.mode === 'unlock_local' || state.gateState.mode === 'unlock_imported')) {
        btn.disabled = false;
        btn.textContent = state.gateState.mode === 'unlock_imported' ? '🔓 解鎖並載入備份金庫' : '🔓 解鎖進入';
      }
      return false;
    }
    const sec = Math.ceil(remainMs / 1000);
    if (btn) {
      btn.disabled = true;
      btn.textContent = `⏳ 已暫時鎖定（${sec}s）`;
    }
    setGateError(`連續輸入錯誤達 ${UNLOCK_MAX_FAILS} 次，已啟動防誤試冷卻鎖定，請於 ${sec} 秒後再試。`);
    return true;
  }

  function triggerUnlockCooldown() {
    cooldownUntil = Date.now() + UNLOCK_COOLDOWN_MS;
    if (cooldownTimer) clearInterval(cooldownTimer);
    syncUnlockCooldownUi();
    cooldownTimer = setInterval(() => {
      if (!syncUnlockCooldownUi()) {
        setGateError('');
      }
    }, 500);
  }
  function setGateError(msg) {
    const errEl = document.getElementById('twVaultGateError');
    if (!errEl) return;
    if (!msg) {
      errEl.classList.add('hidden');
      errEl.textContent = '';
    } else {
      errEl.classList.remove('hidden');
      errEl.textContent = msg;
    }
  }

  function setFeedbackMsg(elId, msg, tone = 'success') {
    const el = document.getElementById(elId);
    if (!el) return;
    if (tone === 'error') {
      el.className = 'vault-subtext text-rose-400';
    } else if (tone === 'warn') {
      el.className = 'vault-subtext text-amber-300';
    } else {
      el.className = 'vault-subtext text-emerald-400';
    }
    el.textContent = msg || '';
  }

  let bannerProbeInFlight = false;

  function refreshBackupBanner() {
    if (typeof document === 'undefined' || !document.body) return;
    const ban = document.getElementById('twVaultBackupBanner');
    if (!state.unlocked) {
      if (ban) ban.classList.add('hidden');
      return;
    }
    const permAlert = Boolean(
      state.meta.autoBackupEnabled &&
        state.autoBackupNeedsPerm &&
        state.autoBackupBannerRequested &&
        !state.permBannerSnoozed,
    );
    const overdue = !isBannerSnoozed(state) && isBackupOverdue(state);
    if (!permAlert && !overdue) {
      if (ban) ban.classList.add('hidden');
      return;
    }
    ensureVaultUiMounted();
    const bEl = document.getElementById('twVaultBackupBanner');
    const titleEl = document.getElementById('twVaultBackupBannerTitle');
    const descEl = document.getElementById('twVaultBackupBannerDesc');
    const reauthBtn = document.getElementById('twVaultBtnBannerReauth');
    if (!bEl) return;

    const lastTxt = state.meta.lastBackupAt
      ? new Date(state.meta.lastBackupAt).toLocaleString('zh-TW')
      : '尚未匯出過實體檔';
    const fileLabel = state.meta.autoBackupFileName || '.vault.enc';
    const dirtyCount = state.meta.dirtyCount || 0;
    if (state.meta.autoBackupEnabled) {
      if (state.autoBackupNeedsPerm || !state.autoBackupHandle) {
        titleEl.textContent = '🔄 自動同步備份待重新授權';
        descEl.textContent = `上次備份：${lastTxt} ｜ 尚未同步異動：${dirtyCount} 次。點擊「一鍵重新授權自動同步」即可恢復寫入 ${fileLabel}，或改用手動下載。`;
        reauthBtn.classList.remove('hidden');
      } else {
        titleEl.textContent = '🔄 自動同步備份尚未完成同步';
        descEl.textContent = `上次備份：${lastTxt} ｜ 尚未同步異動：${dirtyCount} 次。點擊「一鍵重新授權自動同步」立即授權並同步 ${fileLabel}，或改用手動下載。`;
        reauthBtn.classList.remove('hidden');
        if (!bannerProbeInFlight) {
          bannerProbeInFlight = true;
          probeAutoBackupPermissionQuietly(state)
            .finally(() => {
              bannerProbeInFlight = false;
            })
            .then(() => {
              if (state.unlocked) refreshBackupBanner();
            });
        }
      }
    } else {
      titleEl.textContent = '⚠ 提醒：太久沒備份囉（避免意外清快取遺失）';
      descEl.textContent = `上次備份：${lastTxt} ｜ 尚未備份異動：${dirtyCount} 次。建議立即下載加密檔或 JSON 備份。`;
      reauthBtn.classList.add('hidden');
    }
    bEl.classList.remove('hidden');
  }

  function openRecoveryModal(recKey, msgText = '') {
    ensureVaultUiMounted();
    state.activeModalRecoveryKey = recKey;
    document.getElementById('twVaultRecoveryKeyDisplay').textContent = recKey;
    if (msgText) document.getElementById('twVaultRecoveryBannerMsg').textContent = msgText;
    document.getElementById('twVaultRecoveryModal').classList.remove('hidden');
  }

  function syncVaultRemindControls() {
    const disChk = document.getElementById('twVaultRemindDisabled');
    const ackChk = document.getElementById('twVaultRemindDisableAck');
    const warnBox = document.getElementById('twVaultRemindWarnBox');
    const remDays = document.getElementById('twVaultRemindDays');
    const remChanges = document.getElementById('twVaultRemindChanges');
    const saveBtn = document.getElementById('twVaultBtnSaveBackupPrefs');
    const disabled = Boolean(disChk && disChk.checked);
    const acked = Boolean(ackChk && ackChk.checked);
    if (remDays) remDays.disabled = disabled;
    if (remChanges) remChanges.disabled = disabled;
    if (warnBox) warnBox.classList.toggle('hidden', !disabled);
    if (saveBtn) saveBtn.disabled = disabled && !acked;
  }

  async function refreshManagerStatusUi() {
    const box = document.getElementById('twVaultMgrStatusBox');
    const mgrMeta = document.getElementById('twVaultMgrMeta');
    const seedWarn = document.getElementById('twVaultMgrSeedWarn');
    const idleSel = document.getElementById('twVaultIdleSelect');
    const abBadge = document.getElementById('twVaultAutoBackupBadge');
    const abStatus = document.getElementById('twVaultAutoBackupStatus');
    const bindBtn = document.getElementById('twVaultBtnBindAutoBackup');
    const reauthAbBtn = document.getElementById('twVaultBtnReauthAutoBackup');
    const syncNowBtn = document.getElementById('twVaultBtnSyncAutoBackupNow');
    const unbindBtn = document.getElementById('twVaultBtnUnbindAutoBackup');
    const remDays = document.getElementById('twVaultRemindDays');
    const remChanges = document.getElementById('twVaultRemindChanges');
    const recTxt = document.getElementById('twVaultRecoveryStatusText');
    if (!box) return;

    const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    const demoNotice = document.getElementById('twVaultDemoLockNotice');
    if (demoNotice) demoNotice.classList.toggle('hidden', !isDemo);
    const demoDisableIds = [
      'twVaultOldPwd', 'twVaultNewPwd1', 'twVaultNewPwd2',
      'twVaultRecRegenPwd', 'twVaultRecVerifyInput',
      'twVaultIdleSelect', 'twVaultBtnSaveIdle',
      'twVaultBtnBindAutoBackup', 'twVaultBtnReauthAutoBackup',
      'twVaultBtnSyncAutoBackupNow', 'twVaultBtnUnbindAutoBackup',
      'twVaultRemindDays', 'twVaultRemindChanges',
      'twVaultRemindDisabled', 'twVaultRemindDisableAck',
      'twVaultBtnSaveBackupPrefs', 'twVaultBtnExportEnc',
      'twVaultBtnIntegrityCheck',
    ];
    for (const id of demoDisableIds) {
      const el = document.getElementById(id);
      if (el) el.disabled = isDemo;
    }
    ['twVaultFormChangePwd', 'twVaultFormRegenRecovery', 'twVaultFormVerifyRecovery'].forEach((formId) => {
      const form = document.getElementById(formId);
      if (!form) return;
      form.querySelectorAll('button[type="submit"], input').forEach((ctrl) => {
        ctrl.disabled = isDemo;
      });
    });

    if (isDemo) {
      if (mgrMeta) mgrMeta.textContent = '線上互動示範模式（純分頁記憶體，絕不寫入本機磁碟／localStorage／IndexedDB）';
      box.innerHTML = `
        <div class="vault-kpi-grid">
          <div class="vault-kpi-cell">
            <div class="vault-kpi-label">運作模式</div>
            <div class="vault-kpi-value text-amber-300">公開示範環境</div>
            <div class="vault-subtext text-slate-400">未啟用主密碼與 WebCrypto 加密</div>
          </div>
          <div class="vault-kpi-cell">
            <div class="vault-kpi-label">儲存範圍</div>
            <div class="vault-kpi-value text-sky-300">單分頁 sessionStorage</div>
            <div class="vault-subtext text-slate-400">關閉分頁即自動清除</div>
          </div>
        </div>
      `;
      if (abBadge) {
        abBadge.textContent = '示範模式已停用';
        abBadge.className = 'text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300';
      }
      if (abStatus) abStatus.textContent = '線上示範環境不會要求檔案寫入權限，也不會寫入 localStorage 或 IndexedDB。';
      if (reauthAbBtn) reauthAbBtn.classList.add('hidden');
      if (syncNowBtn) syncNowBtn.classList.add('hidden');
      if (unbindBtn) unbindBtn.classList.add('hidden');
      if (recTxt) recTxt.textContent = '示範模式未啟用救援金鑰';
      if (seedWarn) seedWarn.classList.add('hidden');
      return;
    }

    const hasDock = hasDockSettingsModal();
    const backupTabBtn = document.querySelector('#twVaultManagerModal [data-vault-tab="backup"]');
    if (backupTabBtn) backupTabBtn.textContent = hasDock ? '金庫狀態' : '狀態與備份';
    const dockHintEl = document.getElementById('twVaultDockBackupHint');
    if (dockHintEl) dockHintEl.classList.toggle('hidden', !hasDock);

    const localEnv = await readLocalEnvelope(state);
    const vaultSize = localEnv ? JSON.stringify(localEnv).length : 0;
    let lsVaultSize = 0;
    try {
      const rawLs = globalThis.localStorage.getItem(lsKeyVault(state.nsId));
      lsVaultSize = rawLs ? rawLs.length : 0;
    } catch (_) {}
    const modeLabel =
      state.storageBackend === 'memory'
        ? '純記憶體降級'
        : state.storageBackend === 'localStorage'
          ? 'localStorage 降級'
          : 'IndexedDB 加密庫';
    if (mgrMeta) mgrMeta.textContent = `ID：${state.nsId} ｜ 純本機 AES-256-GCM`;
    if (idleSel) idleSel.value = String(state.meta.idleMinutes || DEFAULT_IDLE_MINUTES);

    const lastBkpText = state.meta.lastBackupAt
      ? new Date(state.meta.lastBackupAt).toLocaleString('zh-TW')
      : '尚未匯出';
    const dirtyCount = Number(state.meta.dirtyCount) || 0;
    const compSuffix = localEnv && localEnv.comp === 'gzip' ? ' (GZIP)' : '';
    const iterLabel = Number(state.currentIter || KDF_ITERATIONS).toLocaleString('zh-TW');
    box.innerHTML = `
      <div class="vault-kpi-grid">
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">儲存層 / 加密版本</div>
          <div class="vault-kpi-value text-sky-300">${modeLabel}</div>
          <div class="vault-subtext text-slate-400">AES-256-GCM · PBKDF2 ${iterLabel} 次</div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">自動上鎖倒數</div>
          <div id="twVaultIdleCountdown" class="vault-kpi-value font-mono text-emerald-400">--:--</div>
          <div class="vault-subtext text-slate-400">目前設定 ${Number(state.meta.idleMinutes) || DEFAULT_IDLE_MINUTES} 分鐘無操作</div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">密文大小 / 明文殘留</div>
          <div class="vault-kpi-value font-mono">${vaultSize.toLocaleString('zh-TW')} B${compSuffix} <span class="${lsVaultSize === 0 ? 'text-emerald-400' : 'text-amber-300'}">(${lsVaultSize} B)</span></div>
        </div>
        <div class="vault-kpi-cell">
          <div class="vault-kpi-label">最近備份 / 未備份異動</div>
          <div class="vault-kpi-value">${escapeHtml(lastBkpText)}</div>
          <div class="vault-subtext font-mono ${dirtyCount > 0 ? 'text-amber-300' : 'text-emerald-400'}">未備份 ${dirtyCount} 筆${state.meta.remindDisabled ? ' · 已停用提醒' : ''}</div>
        </div>
      </div>
    `;
    updateIdleCountdownLabel();

    if (abBadge && abStatus && unbindBtn) {
      const hasFileApi = typeof globalThis.showSaveFilePicker === 'function';
      if (state.meta.autoBackupEnabled) {
        abBadge.textContent = state.autoBackupNeedsPerm ? '待授權同步' : '已啟用自動同步';
        abBadge.className = state.autoBackupNeedsPerm
          ? 'text-xs px-2 py-0.5 rounded bg-amber-500/20 text-amber-300'
          : 'text-xs px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300';
        abStatus.textContent = `同步目標檔案：${state.meta.autoBackupFileName || 'twstock_auto_backup.vault.enc'}${state.autoBackupLastErr ? `（${state.autoBackupLastErr}）` : '（核心異動自動加密同步；不含行情與 AI 暫存快取）'}`;
        if (bindBtn) bindBtn.textContent = '📂 更換同步檔案';
        if (reauthAbBtn) reauthAbBtn.classList.toggle('hidden', !state.autoBackupNeedsPerm);
        if (syncNowBtn) syncNowBtn.classList.toggle('hidden', Boolean(state.autoBackupNeedsPerm));
        unbindBtn.classList.remove('hidden');
      } else {
        abBadge.textContent = hasFileApi
          ? '未綁定（Chrome / Edge / Brave 支援直寫）'
          : '瀏覽器未開放直寫（自動切換為一鍵下載 .vault.enc）';
        abBadge.className = 'text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400';
        abStatus.textContent = hasFileApi
          ? '綁定本機／異地資料夾之 .vault.enc 檔後，每次核心資料變更將自動鏡像加密寫入（不經雲端上傳，僅含核心帳務、筆記與設定）。'
          : '目前瀏覽器（如 Firefox / Safari）不支援直接覆寫實體檔案，請點擊上方「下載 .vault.enc 加密備份」或「匯出完整資料 JSON」保存。';
        if (bindBtn) bindBtn.textContent = '📂 綁定自動同步檔 (.vault.enc)';
        if (reauthAbBtn) reauthAbBtn.classList.add('hidden');
        if (syncNowBtn) syncNowBtn.classList.add('hidden');
        unbindBtn.classList.add('hidden');
      }
    }
    if (remDays) remDays.value = String(state.meta.remindDays || DEFAULT_REMIND_DAYS);
    if (remChanges) remChanges.value = String(state.meta.remindChanges || DEFAULT_REMIND_CHANGES);
    const remDis = document.getElementById('twVaultRemindDisabled');
    const remAck = document.getElementById('twVaultRemindDisableAck');
    const isRemindDisabled = Boolean(state.meta.remindDisabled);
    if (remDis) remDis.checked = isRemindDisabled;
    if (remAck) remAck.checked = isRemindDisabled;
    syncVaultRemindControls();
    if (recTxt) {
      recTxt.textContent = state.currentRecoveryWrap
        ? `已綁定（末 4 碼：••••${escapeHtml(state.currentRecoveryWrap.hint || '****')}）`
        : '尚未設定救援金鑰（建議立即補建）';
    }

    const hasSeed = Boolean(
      globalThis.INITIAL_PORTFOLIO_DATA &&
      Array.isArray(globalThis.INITIAL_PORTFOLIO_DATA.stocks) &&
      globalThis.INITIAL_PORTFOLIO_DATA.stocks.length > 0,
    );
    if (seedWarn) {
      if (hasSeed && Object.keys(state.memStore).length > 0) {
        seedWarn.classList.remove('hidden');
        seedWarn.textContent = '提醒：你的初始資料已加密存入本金庫。建議綁定自動備份檔或匯出 JSON，並妥善保存「緊急救援金鑰（TWST-...）」。';
      } else {
        seedWarn.classList.add('hidden');
      }
    }
  }

  function updateDismissButton({ visible, label, returnToUnlock }) {
    const btnDismiss = document.getElementById('twVaultBtnDismissGate');
    if (btnDismiss) {
      btnDismiss.textContent = label;
      btnDismiss.classList.toggle('hidden', !visible);
    }
    state.gateState.returnToUnlock = Boolean(returnToUnlock);
  }

  function updatePwdRuleHint(isCreateOrRecover) {
    const hintEl = document.getElementById('twVaultPwdRuleHint');
    if (hintEl) {
      hintEl.textContent = isCreateOrRecover ? PWD_RULE_CREATE_TEXT : PWD_RULE_UNLOCK_TEXT;
    }
    updatePwdStrengthHint(isCreateOrRecover);
  }

  function updatePwdStrengthHint(forceShow) {
    const strengthEl = document.getElementById('twVaultPwdStrength');
    if (!strengthEl) return;
    const mode = state.gateState && state.gateState.mode;
    const show = typeof forceShow === 'boolean' ? forceShow : mode === 'create' || mode === 'recover';
    if (!show) {
      strengthEl.classList.add('hidden');
      strengthEl.textContent = '';
      return;
    }
    const pwdInp = document.getElementById('twVaultPwdInput');
    const res = evaluatePasswordStrength(pwdInp ? pwdInp.value : '');
    if (!res.label) {
      strengthEl.classList.add('hidden');
      strengthEl.textContent = '';
      return;
    }
    strengthEl.className = `vault-subtext mt-1 ${res.cls}`;
    strengthEl.textContent = res.label;
    strengthEl.classList.remove('hidden');
  }

  async function renderUnlockGate(noticeText = '') {
    ensureVaultUiMounted();
    const overlay = document.getElementById('twVaultGateOverlay');
    const titleEl = document.getElementById('twVaultGateTitle');
    const noticeEl = document.getElementById('twVaultGateNotice');
    const permBox = document.getElementById('twVaultHandlePermBox');
    const recWrap = document.getElementById('twVaultRecoveryInputWrap');
    const recInp = document.getElementById('twVaultRecoveryInput');
    const pwdLabel = document.getElementById('twVaultPwdLabel');
    const confirmWrap = document.getElementById('twVaultPwdConfirmWrap');
    const createWarnBox = document.getElementById('twVaultCreateWarnBox');
    const legacyWrap = document.getElementById('twVaultLegacyWrap');
    const chkLegacy = document.getElementById('twVaultChkImportLegacy');
    const btnRecover = document.getElementById('twVaultBtnSwitchRecovery');
    const btnCreate = document.getElementById('twVaultBtnSwitchCreate');
    const btnSubmit = document.getElementById('twVaultBtnSubmit');
    const pwdInp = document.getElementById('twVaultPwdInput');
    const pwd2Inp = document.getElementById('twVaultPwdConfirm');

    setGateError('');
    pwdInp.value = '';
    pwd2Inp.value = '';
    recInp.value = '';
    resetPwdVisibility(overlay);
    recWrap.classList.add('hidden');
    pwdLabel.textContent = '主密碼（Master Password）';
    createWarnBox.classList.add('hidden');
    if (noticeText) {
      noticeEl.classList.remove('hidden');
      noticeEl.textContent = noticeText;
    } else {
      noticeEl.classList.add('hidden');
    }

    const localEnv = await readLocalEnvelope(state);
    if (permBox) permBox.classList.add('hidden');
    if (localEnv) {
      state.gateState = {
        mode: 'unlock_local',
        pendingEnv: localEnv,
        pendingHandle: null,
        prevEnv: localEnv,
        returnToUnlock: false,
      };
      titleEl.textContent = '解鎖本機資安加密金庫';
      confirmWrap.classList.add('hidden');
      legacyWrap.classList.add('hidden');
      btnRecover.classList.toggle('hidden', !(localEnv && localEnv.recovery));
      btnCreate.classList.remove('hidden');
      btnSubmit.textContent = '🔓 解鎖進入';
      updatePwdRuleHint(false);
    } else {
      state.gateState = {
        mode: 'create',
        pendingEnv: null,
        pendingHandle: null,
        prevEnv: null,
        returnToUnlock: false,
      };
      titleEl.textContent = '建立本機資安加密金庫';
      confirmWrap.classList.remove('hidden');
      createWarnBox.classList.remove('hidden');
      btnRecover.classList.add('hidden');
      btnCreate.classList.add('hidden');
      btnSubmit.textContent = '🛡️ 建立並加密進入';
      updatePwdRuleHint(true);
      const legacy = listLegacyPlaintextKeys();
      if (legacy.dataKeys.length > 0) {
        legacyWrap.classList.remove('hidden');
        chkLegacy.checked = Boolean(state.bootOpts.hasLocalSeed);
      } else {
        legacyWrap.classList.add('hidden');
        chkLegacy.checked = false;
      }
    }

    updateDismissButton({
      visible: Boolean(state.bootOpts && state.bootOpts.allowDismiss),
      label: '✕ 稍後再說',
      returnToUnlock: false,
    });
    overlay.classList.remove('hidden');
    setTimeout(() => { try { pwdInp.focus(); } catch (_) {} }, 50);
  }

  function setActiveManagerTab(tabKey = 'backup') {
    const modal = document.getElementById('twVaultManagerModal');
    if (!modal) return;
    modal.querySelectorAll('[data-vault-tab]').forEach((btn) => {
      const active = btn.getAttribute('data-vault-tab') === tabKey;
      btn.classList.toggle('is-active', active);
    });
    modal.querySelectorAll('[data-vault-panel]').forEach((panel) => {
      const active = panel.getAttribute('data-vault-panel') === tabKey;
      panel.classList.toggle('hidden', !active);
    });
  }

  function openManagerModal() {
    if (!state.unlocked) {
      renderUnlockGate('請先解鎖金庫');
      return;
    }
    ensureVaultUiMounted();
    const isDemo = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    if (!isDemo) {
      loadMeta(state);
    }
    refreshManagerStatusUi();
    setActiveManagerTab('backup');
    document.getElementById('twVaultChgPwdMsg').textContent = '';
    document.getElementById('twVaultRecRegenMsg').textContent = '';
    document.getElementById('twVaultBackupPrefsMsg').textContent = '';
    setFeedbackMsg('twVaultAutoBackupMsg', '', 'success');
    setFeedbackMsg('twVaultIdlePrefMsg', '', 'success');
    document.getElementById('twVaultOldPwd').value = '';
    document.getElementById('twVaultNewPwd1').value = '';
    document.getElementById('twVaultNewPwd2').value = '';
    document.getElementById('twVaultRecRegenPwd').value = '';
    const mgrModal = document.getElementById('twVaultManagerModal');
    pendingExportEncConfirm = false;
    document.getElementById('twVaultExportEncConfirmBar')?.classList.add('hidden');
    const integrityMsg = document.getElementById('twVaultIntegrityMsg');
    if (integrityMsg) integrityMsg.textContent = isDemo ? '線上示範模式不寫入加密密文，免執行完整性自檢。' : '';
    const verifyRecMsg = document.getElementById('twVaultRecVerifyMsg');
    if (verifyRecMsg) verifyRecMsg.textContent = '';
    const verifyRecInp = document.getElementById('twVaultRecVerifyInput');
    if (verifyRecInp) verifyRecInp.value = '';
    resetPwdVisibility(mgrModal);
    mgrModal.classList.remove('hidden');
    startIdleCountdownTimer();
    if (!isDemo && state.meta.autoBackupEnabled) {
      probeAutoBackupPermissionQuietly(state).then(() => {
        if (!state.unlocked) return;
        refreshManagerStatusUi();
        refreshBackupBanner();
      });
    }
  }

  function closeManagerModal() {
    const mgrModal = document.getElementById('twVaultManagerModal');
    if (!mgrModal || mgrModal.classList.contains('hidden')) return;
    stopIdleCountdownTimer();
    pendingExportEncConfirm = false;
    document.getElementById('twVaultExportEncConfirmBar')?.classList.add('hidden');
    resetPwdVisibility(mgrModal);
    mgrModal.classList.add('hidden');
  }

  function showOnboardingOverlay(opts = {}) {
    ensureVaultUiMounted();
    const overlay = document.getElementById('twVaultOnboardingOverlay');
    const confirmBtn = document.getElementById('twVaultBtnConfirmOnboarding');
    if (!overlay || !confirmBtn) return Promise.resolve(false);
    const label =
      typeof opts.confirmLabel === 'string' && opts.confirmLabel.trim()
        ? opts.confirmLabel.trim()
        : '✅ 我已了解並同意，進入操作頁面';
    confirmBtn.textContent = label;
    overlay.classList.remove('hidden');
    setTimeout(() => {
      try { confirmBtn.focus(); } catch (_) {}
    }, 50);
    return new Promise((resolve) => {
      const onConfirm = () => {
        overlay.classList.add('hidden');
        resolve(true);
      };
      confirmBtn.addEventListener('click', onConfirm, { once: true });
    });
  }

  function showStorageDegradedBanner() {
    ensureVaultUiMounted();
    const banner = document.getElementById('twVaultStorageBanner');
    if (banner) banner.classList.remove('hidden');
  }

  function bindVaultUiEvents() {
    const uiRoot = document.getElementById('twVaultUiRoot');
    if (uiRoot) {
      uiRoot.querySelectorAll('[data-vault-pwd-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const targetId = btn.getAttribute('data-vault-pwd-toggle');
          const inp = targetId ? document.getElementById(targetId) : null;
          if (!inp) return;
          const nextVisible = inp.type === 'password';
          inp.type = nextVisible ? 'text' : 'password';
          setPwdToggleState(btn, nextVisible);
        });
      });
    }

    const pwdInputEl = document.getElementById('twVaultPwdInput');
    if (pwdInputEl) {
      pwdInputEl.addEventListener('input', () => updatePwdStrengthHint());
    }

    const dismissBtn = document.getElementById('twVaultBtnDismissGate');
    if (dismissBtn) {
      dismissBtn.addEventListener('click', () => {
        if (state.gateState && state.gateState.returnToUnlock) {
          renderUnlockGate();
          return;
        }
        resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
        document.getElementById('twVaultGateOverlay').classList.add('hidden');
        hooks.resolveGate(false);
      });
    }
    const closeStorageBannerBtn = document.getElementById('twVaultBtnCloseStorageBanner');
    if (closeStorageBannerBtn) {
      closeStorageBannerBtn.addEventListener('click', () => {
        document.getElementById('twVaultStorageBanner').classList.add('hidden');
      });
    }
    document.getElementById('twVaultBtnSwitchRecovery').addEventListener('click', () => {
      const prevEnv = state.gateState.prevEnv || state.gateState.pendingEnv || null;
      state.gateState = {
        mode: 'recover',
        pendingEnv: state.gateState.pendingEnv || prevEnv,
        pendingHandle: state.gateState.pendingHandle,
        prevEnv,
        returnToUnlock: true,
      };
      resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
      document.getElementById('twVaultGateTitle').textContent = '透過救援金鑰無損重設主密碼';
      document.getElementById('twVaultRecoveryInputWrap').classList.remove('hidden');
      document.getElementById('twVaultPwdLabel').textContent = '設定新主密碼（至少 8 碼）';
      document.getElementById('twVaultPwdConfirmWrap').classList.remove('hidden');
      document.getElementById('twVaultCreateWarnBox').classList.add('hidden');
      document.getElementById('twVaultLegacyWrap').classList.add('hidden');
      document.getElementById('twVaultBtnSwitchRecovery').classList.add('hidden');
      document.getElementById('twVaultBtnSwitchCreate').classList.remove('hidden');
      document.getElementById('twVaultBtnSubmit').textContent = '🆘 驗證救援金鑰並重設主密碼';
      updatePwdRuleHint(true);
      updateDismissButton({ visible: true, label: '✕ 取消', returnToUnlock: true });
      setGateError('');
      setTimeout(() => { try { document.getElementById('twVaultRecoveryInput').focus(); } catch (_) {} }, 50);
    });

    document.getElementById('twVaultBtnSwitchCreate').addEventListener('click', () => {
      const prevEnv = state.gateState.prevEnv || state.gateState.pendingEnv || null;
      const hasRecovery = Boolean(prevEnv && prevEnv.recovery);
      state.gateState = {
        mode: 'create',
        pendingEnv: null,
        pendingHandle: null,
        prevEnv,
        returnToUnlock: true,
      };
      resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
      document.getElementById('twVaultGateTitle').textContent = '重建全新加密金庫（警告：將清除瀏覽器內資料）';
      document.getElementById('twVaultRecoveryInputWrap').classList.add('hidden');
      document.getElementById('twVaultPwdLabel').textContent = '主密碼（Master Password）';
      document.getElementById('twVaultPwdConfirmWrap').classList.remove('hidden');
      document.getElementById('twVaultCreateWarnBox').classList.remove('hidden');
      document.getElementById('twVaultBtnSwitchRecovery').classList.toggle('hidden', !hasRecovery);
      document.getElementById('twVaultBtnSwitchCreate').classList.add('hidden');
      document.getElementById('twVaultBtnSubmit').textContent = '🛡️ 建立全新金庫（覆蓋舊檔）';
      updatePwdRuleHint(true);
      updateDismissButton({ visible: true, label: '✕ 取消', returnToUnlock: true });
      const legacy = listLegacyPlaintextKeys();
      const lw = document.getElementById('twVaultLegacyWrap');
      if (legacy.dataKeys.length > 0) {
        lw.classList.remove('hidden');
        document.getElementById('twVaultChkImportLegacy').checked = Boolean(state.bootOpts.hasLocalSeed);
      } else {
        lw.classList.add('hidden');
      }
      setGateError(buildCreateWarnMessage(hasRecovery));
    });

    document.getElementById('twVaultGateFileInput').addEventListener('change', async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        if (!parsed || parsed.magic !== VAULT_MAGIC) throw new Error('檔案不是有效的 TWSTOCK 加密金庫');
        const prevEnv = state.gateState.prevEnv || (await readLocalEnvelope(state));
        state.gateState = {
          mode: 'unlock_imported',
          pendingEnv: parsed,
          pendingHandle: null,
          prevEnv,
          returnToUnlock: Boolean(prevEnv),
        };
        resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
        document.getElementById('twVaultGateTitle').textContent = `從備份檔解鎖：${f.name}`;
        document.getElementById('twVaultRecoveryInputWrap').classList.add('hidden');
        document.getElementById('twVaultPwdLabel').textContent = '主密碼（Master Password）';
        document.getElementById('twVaultPwdConfirmWrap').classList.add('hidden');
        document.getElementById('twVaultCreateWarnBox').classList.add('hidden');
        document.getElementById('twVaultLegacyWrap').classList.add('hidden');
        document.getElementById('twVaultBtnSwitchRecovery').classList.toggle('hidden', !parsed.recovery);
        document.getElementById('twVaultBtnSwitchCreate').classList.toggle('hidden', !prevEnv);
        document.getElementById('twVaultBtnSubmit').textContent = '🔓 解鎖並載入備份金庫';
        updatePwdRuleHint(false);
        if (prevEnv) {
          updateDismissButton({ visible: true, label: '✕ 取消', returnToUnlock: true });
        } else {
          updateDismissButton({
            visible: Boolean(state.bootOpts && state.bootOpts.allowDismiss),
            label: '✕ 稍後再說',
            returnToUnlock: false,
          });
        }
        setGateError('');
      } catch (err) {
        setGateError(`讀取檔案失敗：${err.message}`);
      }
      e.target.value = '';
    });

    document.getElementById('twVaultGateForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      if ((state.gateState.mode === 'unlock_local' || state.gateState.mode === 'unlock_imported') && syncUnlockCooldownUi()) {
        return;
      }
      setGateError('');
      const pwd = document.getElementById('twVaultPwdInput').value;
      const pwd2 = document.getElementById('twVaultPwdConfirm').value;
      const recInp = document.getElementById('twVaultRecoveryInput').value;
      const btn = document.getElementById('twVaultBtnSubmit');
      const origTxt = btn.textContent;
      btn.disabled = true;
      btn.textContent = '⏳ 加密運算中...';

      try {
        if (state.gateState.mode === 'create') {
          if (!pwd || pwd.length < 8) throw new Error('主密碼長度至少需 8 個字元');
          if (pwd !== pwd2) throw new Error('兩次輸入的主密碼不一致');
          const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
          const saltB64 = bytesToB64(salt);
          const rawKey = await deriveRawKeyBytes(pwd, salt, KDF_ITERATIONS);
          const vKey = await importAesKeyNonExtractable(rawKey);
          const recKey = generateRecoveryKey();
          state.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(rawKey, recKey);

          state.vaultKey = vKey;
          state.currentSaltB64 = saltB64;
          state.currentIter = KDF_ITERATIONS;
          state.memStore = {};
          state.memSessionSecrets = {};
          state.meta.mode = 'local';
          state.meta.lastBackupAt = '';
          state.meta.dirtyCount = 0;
          const importLegacy = Boolean(document.getElementById('twVaultChkImportLegacy')?.checked);
          const mig = absorbAndWipeLegacyKeys(state, importLegacy);
          mig.wipeCachesOnly();
          const env = await encryptPayload(state.vaultKey, { v: 1, store: state.memStore }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
          await writeEnvelopeToDisk(state, env);
          mig.wipeAll();
          saveMeta(state);
          await writeSessionWrap(state, rawKey, state.currentSaltB64, state.currentIter);
          rawKey.fill(0);

          state.unlocked = true;
          if (hooks.broadcastUnlock) hooks.broadcastUnlock();
          resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
          document.getElementById('twVaultGateOverlay').classList.add('hidden');
          hooks.resetIdleTimer();
          hooks.emitUnlock();
          hooks.resolveGate(true);
          openRecoveryModal(recKey, '首次建立加密金庫完成！請立即複製或下載保存「緊急救援金鑰」');
        } else if (state.gateState.mode === 'recover') {
          if (!pwd || pwd.length < 8) throw new Error('新主密碼長度至少需 8 個字元');
          if (pwd !== pwd2) throw new Error('兩次輸入的新主密碼不一致');
          let env = state.gateState.pendingEnv;
          if (!env) env = await readLocalEnvelope(state);
          if (!env) throw new Error('找不到可供救援的金庫密文');
          if (!env.recovery) throw new Error('此金庫尚未綁定緊急救援金鑰，無法透過救援金鑰復原');

          const oldRawKey = await unwrapVaultRawKeyWithRecovery(env.recovery, recInp);
          const oldVKey = await importAesKeyNonExtractable(oldRawKey);
          oldRawKey.fill(0);
          let decrypted;
          try {
            decrypted = await decryptEnvelopeWithKey(oldVKey, env);
          } catch (_) {
            throw new Error('救援金鑰雖驗證但金庫內容損毀，無法解密');
          }

          const newSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
          const newSaltB64 = bytesToB64(newSalt);
          const newRawKey = await deriveRawKeyBytes(pwd, newSalt, KDF_ITERATIONS);
          const newVKey = await importAesKeyNonExtractable(newRawKey);
          state.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(newRawKey, recInp);

          state.vaultKey = newVKey;
          state.currentSaltB64 = newSaltB64;
          state.currentIter = KDF_ITERATIONS;
          state.memStore = decrypted.store || {};
          state.memSessionSecrets = {};
          const nextEnv = await encryptPayload(state.vaultKey, { v: 1, store: state.memStore }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
          await writeEnvelopeToDisk(state, nextEnv);
          await syncAutoBackupIfConfigured(state, hooks, nextEnv);
          await writeSessionWrap(state, newRawKey, state.currentSaltB64, state.currentIter);
          newRawKey.fill(0);

          state.unlocked = true;
          if (hooks.broadcastUnlock) hooks.broadcastUnlock();
          await probeAutoBackupPermissionQuietly(state);
          resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
          document.getElementById('twVaultGateOverlay').classList.add('hidden');
          hooks.resetIdleTimer();
          refreshBackupBanner();
          hooks.emitUnlock();
          hooks.resolveGate(true);
        } else {
          if (!pwd) throw new Error('請輸入主密碼');
          const env = state.gateState.pendingEnv;
          if (!env) throw new Error('找不到可用的金庫檔案');
          const salt = b64ToBytes(env.salt);
          const iter = validateKdfIterations(env.iter);
          const rawKey = await deriveRawKeyBytes(pwd, salt, iter);
          const vKey = await importAesKeyNonExtractable(rawKey);

          let decrypted;
          try {
            decrypted = await decryptEnvelopeWithKey(vKey, env);
            failedUnlockAttempts = 0;
            cooldownUntil = 0;
          } catch (_) {
            rawKey.fill(0);
            failedUnlockAttempts += 1;
            if (failedUnlockAttempts >= UNLOCK_MAX_FAILS) {
              failedUnlockAttempts = 0;
              triggerUnlockCooldown();
              return;
            }
            const left = UNLOCK_MAX_FAILS - failedUnlockAttempts;
            throw new Error(`主密碼錯誤或金庫內容已遭竄改（GCM 驗證失敗，再錯 ${left} 次將啟動冷卻鎖定）`);
          }

          state.vaultKey = vKey;
          state.currentSaltB64 = env.salt;
          state.currentIter = iter;
          state.currentRecoveryWrap = env.recovery || null;
          state.memStore = decrypted.store || {};
          state.memSessionSecrets = {};
          await writeSessionWrap(state, rawKey, state.currentSaltB64, state.currentIter);
          rawKey.fill(0);

          if (state.gateState.mode === 'unlock_imported') {
            state.meta.mode = 'local';
            saveMeta(state);
            await hooks.flush();
          }

          state.unlocked = true;
          if (hooks.broadcastUnlock) hooks.broadcastUnlock();
          await probeAutoBackupPermissionQuietly(state);
          resetPwdVisibility(document.getElementById('twVaultGateOverlay'));
          document.getElementById('twVaultGateOverlay').classList.add('hidden');
          hooks.resetIdleTimer();
          refreshBackupBanner();
          hooks.emitUnlock();
          hooks.resolveGate(true);
        }
      } catch (err) {
        setGateError(err.message || '操作失敗');
      } finally {
        btn.disabled = false;
        btn.textContent = origTxt;
      }
    });

    // 救援金鑰視窗事件
    document.getElementById('twVaultBtnCopyRecovery').addEventListener('click', async () => {
      const txt = state.activeModalRecoveryKey || document.getElementById('twVaultRecoveryKeyDisplay').textContent;
      if (!txt || txt === '--') return;
      try { await navigator.clipboard.writeText(txt); } catch (_) {}
      document.getElementById('twVaultRecoveryBannerMsg').textContent = '已複製救援金鑰到剪貼簿，請貼入密碼管理器並關閉視窗！';
    });
    document.getElementById('twVaultBtnDownloadRecoveryTxt').addEventListener('click', () => {
      const txt = state.activeModalRecoveryKey || document.getElementById('twVaultRecoveryKeyDisplay').textContent;
      if (!txt || txt === '--') return;
      downloadRecoveryKitTxt(txt, state.nsId);
    });
    document.getElementById('twVaultBtnCloseRecoveryModal').addEventListener('click', () => {
      state.activeModalRecoveryKey = '';
      document.getElementById('twVaultRecoveryKeyDisplay').textContent = '--';
      document.getElementById('twVaultRecoveryModal').classList.add('hidden');
    });

    // 逾期未備份提醒列事件
    document.getElementById('twVaultBtnBannerReauth').addEventListener('click', async () => {
      const res = await reauthAutoBackupPermission(state, hooks);
      if (res && res.ok) {
        setFeedbackMsg('twVaultAutoBackupMsg', res.message, 'success');
        return;
      }
      openManagerModal();
      setFeedbackMsg(
        'twVaultAutoBackupMsg',
        (res && res.message) || '請重新授權或重新綁定自動同步檔案',
        res && res.missingHandle ? 'warn' : 'error',
      );
    });
    document.getElementById('twVaultBtnBannerEnc').addEventListener('click', async () => {
      await hooks.flush({ skipAutoBackup: true });
      const env = await encryptPayload(state.vaultKey, { v: 1, store: buildBackupStore(state.memStore) }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
      triggerBlobDownload(`twstock_backup_${new Date().toISOString().slice(0, 10)}.vault.enc`, JSON.stringify(env, null, 2));
      markBackupCompleted(state, hooks, '手動下載 .vault.enc 加密備份');
    });
    document.getElementById('twVaultBtnBannerJson').addEventListener('click', () => {
      const exportBtn = document.getElementById('btnExportJson');
      if (exportBtn) {
        exportBtn.click();
        return;
      }
      const d = new Date().toISOString().slice(0, 10);
      triggerBlobDownload(`台股完整資料備份_${d}.json`, JSON.stringify(buildPlaintextBackupPayload(state.memStore), null, 2));
      markBackupCompleted(state, hooks, '匯出完整資料 JSON');
    });
    document.getElementById('twVaultBtnBannerSnooze').addEventListener('click', () => {
      state.bannerSnoozedAtCount = Number(state.meta.dirtyCount) || 0;
      if (state.autoBackupNeedsPerm) {
        state.permBannerSnoozed = true;
        state.autoBackupBannerRequested = false;
      }
      document.getElementById('twVaultBackupBanner').classList.add('hidden');
    });

    // 金庫管理彈窗分頁與按鈕
    const mgrModal = document.getElementById('twVaultManagerModal');
    if (mgrModal) {
      mgrModal.querySelectorAll('[data-vault-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          setActiveManagerTab(btn.getAttribute('data-vault-tab') || 'backup');
        });
      });
    }
    document.getElementById('twVaultMgrClose').addEventListener('click', closeManagerModal);
    const mgrOverlay = document.getElementById('twVaultManagerModal');
    if (mgrOverlay) {
      mgrOverlay.addEventListener('click', (e) => {
        if (e.target === mgrOverlay) closeManagerModal();
      });
    }
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const recModal = document.getElementById('twVaultRecoveryModal');
      if (recModal && !recModal.classList.contains('hidden')) return;
      closeManagerModal();
    });
    document.getElementById('twVaultBtnLockNow').addEventListener('click', () => {
      stopIdleCountdownTimer();
      pendingExportEncConfirm = false;
      resetPwdVisibility(document.getElementById('twVaultManagerModal'));
      document.getElementById('twVaultManagerModal').classList.add('hidden');
      hooks.lock('已手動立即上鎖');
    });
    document.getElementById('twVaultBtnOpenDockBackup')?.addEventListener('click', () => {
      closeManagerModal();
      if (hasDockSettingsModal()) {
        globalThis.TWStock.Dock.openSettingsModal('backup');
      }
    });
    document.getElementById('twVaultBtnExportEnc').addEventListener('click', () => {
      pendingExportEncConfirm = true;
      document.getElementById('twVaultExportEncConfirmBar')?.classList.remove('hidden');
    });
    document.getElementById('twVaultBtnCancelExportEnc')?.addEventListener('click', () => {
      pendingExportEncConfirm = false;
      document.getElementById('twVaultExportEncConfirmBar')?.classList.add('hidden');
    });
    document.getElementById('twVaultBtnConfirmExportEnc')?.addEventListener('click', async () => {
      if (!pendingExportEncConfirm) return;
      pendingExportEncConfirm = false;
      document.getElementById('twVaultExportEncConfirmBar')?.classList.add('hidden');
      await hooks.flush({ skipAutoBackup: true });
      const env = await encryptPayload(state.vaultKey, { v: 1, store: buildBackupStore(state.memStore) }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
      triggerBlobDownload(`twstock_backup_${new Date().toISOString().slice(0, 10)}.vault.enc`, JSON.stringify(env, null, 2));
      markBackupCompleted(state, hooks, '.vault.enc 加密備份');
      setFeedbackMsg('twVaultIntegrityMsg', '已匯出加密金庫備份檔（.vault.enc），請妥善離線保存。', 'success');
    });
    document.getElementById('twVaultBtnIntegrityCheck')?.addEventListener('click', async () => {
      setFeedbackMsg('twVaultIntegrityMsg', '正在執行 AES-256-GCM 解密完整性測試...', 'warn');
      const vaultApi = globalThis.TWStockVault;
      const res = vaultApi && typeof vaultApi.verifyIntegrity === 'function'
        ? await vaultApi.verifyIntegrity()
        : { ok: false, message: '完整性測試模組尚未載入' };
      setFeedbackMsg('twVaultIntegrityMsg', res.message, res.ok ? 'success' : 'error');
    });
    document.getElementById('twVaultFormVerifyRecovery')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) return;
      const inp = document.getElementById('twVaultRecVerifyInput');
      const key = inp ? inp.value : '';
      setFeedbackMsg('twVaultRecVerifyMsg', '驗證中...', 'warn');
      const vaultApi = globalThis.TWStockVault;
      const res = vaultApi && typeof vaultApi.verifyRecoveryKey === 'function'
        ? await vaultApi.verifyRecoveryKey(key)
        : { ok: false, message: '救援金鑰驗證功能尚未載入' };
      setFeedbackMsg('twVaultRecVerifyMsg', res.message, res.ok ? 'success' : 'error');
      if (res.ok && inp) inp.value = '';
    });
    document.getElementById('twVaultBtnBindAutoBackup').addEventListener('click', async () => {
      setFeedbackMsg('twVaultAutoBackupMsg', '', 'success');
      try {
        const fname = await bindAutoBackupFile(state, hooks);
        setFeedbackMsg('twVaultAutoBackupMsg', `已綁定並完成首次自動同步：${fname}`, 'success');
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        setFeedbackMsg('twVaultAutoBackupMsg', (err && err.message) || '未綁定自動同步備份檔', 'error');
      }
    });
    document.getElementById('twVaultBtnReauthAutoBackup').addEventListener('click', async () => {
      const res = await reauthAutoBackupPermission(state, hooks);
      if (res && res.ok) {
        setFeedbackMsg('twVaultAutoBackupMsg', res.message, 'success');
        return;
      }
      if (res && res.missingHandle) {
        setFeedbackMsg('twVaultAutoBackupMsg', `${res.message}，請點擊「更換同步檔案」重新綁定。`, 'warn');
        return;
      }
      setFeedbackMsg('twVaultAutoBackupMsg', (res && res.message) || '重新授權失敗', 'error');
    });
    document.getElementById('twVaultBtnSyncAutoBackupNow').addEventListener('click', async () => {
      setFeedbackMsg('twVaultAutoBackupMsg', '正在同步寫入...', 'warn');
      await hooks.flush();
      refreshManagerStatusUi();
      refreshBackupBanner();
      if (state.autoBackupNeedsPerm) {
        setFeedbackMsg(
          'twVaultAutoBackupMsg',
          state.autoBackupLastErr || '等待重新授權寫入自動同步檔，請點擊「重新授權並立即同步」',
          'warn',
        );
      } else {
        setFeedbackMsg(
          'twVaultAutoBackupMsg',
          `已完成自動同步（${new Date().toLocaleTimeString('zh-TW')}）`,
          'success',
        );
      }
    });
    document.getElementById('twVaultBtnUnbindAutoBackup').addEventListener('click', async () => {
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
      refreshManagerStatusUi();
      refreshBackupBanner();
      setFeedbackMsg('twVaultAutoBackupMsg', '已停用自動同步備份', 'warn');
    });
    document.getElementById('twVaultRemindDisabled')?.addEventListener('change', () => {
      const ackChk = document.getElementById('twVaultRemindDisableAck');
      if (ackChk) ackChk.checked = false;
      syncVaultRemindControls();
      setFeedbackMsg('twVaultBackupPrefsMsg', '', 'success');
    });
    document.getElementById('twVaultRemindDisableAck')?.addEventListener('change', () => {
      syncVaultRemindControls();
    });
    document.getElementById('twVaultBtnSaveBackupPrefs').addEventListener('click', () => {
      const disChk = document.getElementById('twVaultRemindDisabled');
      const ackChk = document.getElementById('twVaultRemindDisableAck');
      const remindDisabled = Boolean(disChk && disChk.checked);
      const ackDisableWarn = Boolean(ackChk && ackChk.checked);
      if (remindDisabled && !ackDisableWarn) {
        setFeedbackMsg('twVaultBackupPrefsMsg', '請先閱讀並勾選同意資料遺失風險警告後再套用', 'warn');
        return;
      }
      const remDaysEl = document.getElementById('twVaultRemindDays');
      const remChangesEl = document.getElementById('twVaultRemindChanges');
      const rawDays = remDaysEl ? parseInt(remDaysEl.value, 10) : NaN;
      const rawChanges = remChangesEl ? parseInt(remChangesEl.value, 10) : NaN;
      const remindDays = remindDisabled
        ? undefined
        : Number.isFinite(rawDays) && rawDays >= 1
          ? rawDays
          : Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS;
      const remindChanges = remindDisabled
        ? undefined
        : Number.isFinite(rawChanges) && rawChanges >= 1
          ? rawChanges
          : Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES;
      try {
        const payload = { remindDays, remindChanges, remindDisabled, ackDisableWarn };
        const saved =
          hooks && typeof hooks.saveBackupPrefs === 'function'
            ? hooks.saveBackupPrefs(payload)
            : (() => {
                patchMeta(state, {
                  remindDays: remindDays ?? (Number(state.meta.remindDays) || DEFAULT_REMIND_DAYS),
                  remindChanges: remindChanges ?? (Number(state.meta.remindChanges) || DEFAULT_REMIND_CHANGES),
                  remindDisabled,
                });
                if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
                if (hooks.emitMetaChange) hooks.emitMetaChange();
                refreshManagerStatusUi();
                refreshBackupBanner();
                return { remindDisabled };
              })();
        if (saved && saved.remindDisabled) {
          setFeedbackMsg('twVaultBackupPrefsMsg', '已停用逾期未備份提醒（仍保留自動同步權限失效提示）', 'warn');
        } else {
          setFeedbackMsg('twVaultBackupPrefsMsg', '已更新備份提醒規則', 'success');
        }
      } catch (err) {
        setFeedbackMsg('twVaultBackupPrefsMsg', (err && err.message) || '儲存失敗', 'error');
      }
    });
    document.getElementById('twVaultFormRegenRecovery').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) return;
      const pwdInp = document.getElementById('twVaultRecRegenPwd');
      const msgEl = document.getElementById('twVaultRecRegenMsg');
      const pwd = pwdInp.value;
      msgEl.className = 'vault-subtext text-rose-400';
      if (!pwd) { msgEl.textContent = '請輸入目前主密碼'; return; }
      try {
        const testBytes = await deriveRawKeyBytes(pwd, b64ToBytes(state.currentSaltB64), state.currentIter);
        const testKey = await importAesKeyNonExtractable(testBytes);
        const verifyEnv = await encryptPayload(state.vaultKey, { v: 1, store: state.memStore }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
        try {
          await decryptEnvelopeWithKey(testKey, verifyEnv);
        } catch (_) {
          testBytes.fill(0);
          msgEl.textContent = '目前主密碼驗證失敗';
          return;
        }
        const recKey = generateRecoveryKey();
        state.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(testBytes, recKey);
        testBytes.fill(0);
        await hooks.flush();
        pwdInp.value = '';
        resetPwdVisibility(document.getElementById('twVaultFormRegenRecovery'));
        msgEl.className = 'vault-subtext text-emerald-400';
        msgEl.textContent = `已換發新救援金鑰（末 4 碼：••••${state.currentRecoveryWrap.hint}）`;
        refreshManagerStatusUi();
        openRecoveryModal(recKey, '已成功換發新的緊急救援金鑰（舊金鑰已失效），請保存並下載下方救援包');
      } catch (err) {
        msgEl.textContent = `換發失敗：${err.message}`;
      }
    });
    document.getElementById('twVaultBtnSaveIdle').addEventListener('click', () => {
      if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) return;
      const minutes = Math.max(1, parseInt(document.getElementById('twVaultIdleSelect').value, 10) || DEFAULT_IDLE_MINUTES);
      patchMeta(state, { idleMinutes: minutes });
      if (hooks.broadcastMetaSync) hooks.broadcastMetaSync();
      hooks.resetIdleTimer();
      refreshManagerStatusUi();
      if (hooks.emitMetaChange) hooks.emitMetaChange();
      setFeedbackMsg('twVaultIdlePrefMsg', `已套用：所有頁面無操作滿 ${minutes} 分鐘後自動上鎖`, 'success');
    });
    document.getElementById('twVaultFormChangePwd').addEventListener('submit', async (e) => {
      e.preventDefault();
      if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) return;
      const msgEl = document.getElementById('twVaultChgPwdMsg');
      const oldPwd = document.getElementById('twVaultOldPwd').value;
      const new1 = document.getElementById('twVaultNewPwd1').value;
      const new2 = document.getElementById('twVaultNewPwd2').value;
      msgEl.className = 'vault-subtext text-rose-400';
      if (!oldPwd) { msgEl.textContent = '請輸入目前主密碼'; return; }
      if (!new1 || new1.length < 8) { msgEl.textContent = '新主密碼至少需 8 碼'; return; }
      if (new1 !== new2) { msgEl.textContent = '兩次新主密碼不一致'; return; }
      try {
        const testBytes = await deriveRawKeyBytes(oldPwd, b64ToBytes(state.currentSaltB64), state.currentIter);
        const testKey = await importAesKeyNonExtractable(testBytes);
        testBytes.fill(0);
        const verifyEnv = await encryptPayload(state.vaultKey, { v: 1, store: state.memStore }, state.currentSaltB64, state.currentIter, state.currentRecoveryWrap);
        try {
          await decryptEnvelopeWithKey(testKey, verifyEnv);
        } catch (_) {
          msgEl.textContent = '目前主密碼驗證失敗';
          return;
        }
        const nextSalt = globalThis.crypto.getRandomValues(new Uint8Array(16));
        const nextSaltB64 = bytesToB64(nextSalt);
        const nextRaw = await deriveRawKeyBytes(new1, nextSalt, KDF_ITERATIONS);
        const nextKey = await importAesKeyNonExtractable(nextRaw);
        const recKey = generateRecoveryKey();
        state.currentRecoveryWrap = await wrapVaultRawKeyWithRecovery(nextRaw, recKey);

        state.vaultKey = nextKey;
        state.currentSaltB64 = nextSaltB64;
        state.currentIter = KDF_ITERATIONS;
        await hooks.flush();
        await writeSessionWrap(state, nextRaw, state.currentSaltB64, state.currentIter);
        nextRaw.fill(0);
        if (hooks.broadcastUnlock) hooks.broadcastUnlock();
        document.getElementById('twVaultOldPwd').value = '';
        document.getElementById('twVaultNewPwd1').value = '';
        document.getElementById('twVaultNewPwd2').value = '';
        resetPwdVisibility(document.getElementById('twVaultFormChangePwd'));
        msgEl.className = 'vault-subtext text-emerald-400';
        msgEl.textContent = '已成功更換主密碼並同步換發新救援金鑰';
        refreshManagerStatusUi();
        openRecoveryModal(recKey, '主密碼變更成功！系統已同步為新密碼換發「最新緊急救援金鑰」，請取代舊救援包保存');
      } catch (err) {
        msgEl.textContent = `變更失敗：${err.message}`;
      }
    });
  }

  function ensureVaultUiMounted() {
    if (state.uiMounted || typeof document === 'undefined' || !document.body) return;
    state.uiMounted = true;
    const wrap = document.createElement('div');
    wrap.id = 'twVaultUiRoot';
    wrap.innerHTML = `
      <!-- 首次使用安全原理與備份提醒（未建立金庫且未確認過時顯示一次） -->
      <div id="twVaultOnboardingOverlay" class="vault-onboarding-overlay hidden" role="dialog" aria-modal="true" aria-labelledby="twVaultOnboardingTitle">
        <div class="vault-onboarding-dialog">
          <div class="vault-onboarding-header">
            <div class="vault-onboarding-badge">首次使用說明</div>
            <h2 id="twVaultOnboardingTitle" class="vault-onboarding-title">台股帳務與 AI 看盤・開始前 3 個重點</h2>
            <p class="vault-onboarding-sub">閱讀並確認後，此提示在本瀏覽器不會再次出現。</p>
          </div>
          <div class="vault-onboarding-body">
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">1</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">本工具原理（純本機、零上傳、加密金庫）</h3>
                <p class="vault-onboarding-item-text">純靜態本機運作、無任何自有後端伺服器、資料絕不上傳；帳務、筆記與 API Key 全程透過瀏覽器 WebCrypto（<code class="vault-onboarding-code">PBKDF2-SHA256</code> 60 萬次迭代 + <code class="vault-onboarding-code">AES-256-GCM</code>）加密保存。</p>
              </div>
            </div>
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">2</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">建立主密碼與備份還原檔（<code class="vault-onboarding-code">.vault.enc</code>）</h3>
                <p class="vault-onboarding-item-text">首次使用需建立至少 8 碼主密碼並妥善保存「緊急救援金鑰（<code class="vault-onboarding-code">TWST-...</code>）」；<strong>強烈建議於建立後在「金庫管理」啟用「自動同步備份」</strong>（Chrome / Edge / Brave 綁定本機 <code class="vault-onboarding-code">.vault.enc</code> 後異動自動加密寫入，<strong>就不會再反覆跳出備份提醒</strong>；Firefox / Safari 則改採一鍵下載 <code class="vault-onboarding-code">.vault.enc</code> 或 JSON 備份）。</p>
              </div>
            </div>
            <div class="vault-onboarding-item">
              <div class="vault-onboarding-num" aria-hidden="true">3</div>
              <div class="vault-onboarding-item-content">
                <h3 class="vault-onboarding-item-title">程式碼開源供檢視審查與授權內容</h3>
                <p class="vault-onboarding-item-text">本專案採 <strong>Apache License 2.0</strong> 開源授權，純靜態原始碼透明開放供檢視與安全審查；僅供個人帳務紀錄與研究參考，不構成投資建議，交易風險自負。</p>
              </div>
            </div>
          </div>
          <div class="vault-onboarding-footer">
            <p class="vault-onboarding-consent">點擊下方確認按鈕，即表示您已閱讀並同意本工具之使用方式、免責聲明與 Apache License 2.0 授權條款</p>
            <button id="twVaultBtnConfirmOnboarding" type="button" class="vault-onboarding-confirm">✅ 我已了解並同意，進入操作頁面</button>
          </div>
        </div>
      </div>

      <!-- 啟動／上鎖加密金庫閘門（未解鎖前遮蔽畫面） -->
      <div id="twVaultGateOverlay" class="hidden fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/95 backdrop-blur-md text-slate-100 text-sm">
        <div class="vault-gate-dialog rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <div class="flex items-center gap-3 min-w-0">
              <div class="w-9 h-9 shrink-0 rounded-xl bg-sky-500/20 border border-sky-500/40 flex items-center justify-center text-sky-400 text-lg">🛡️</div>
              <div class="min-w-0">
                <h2 id="twVaultGateTitle" class="text-lg font-bold text-slate-100 leading-snug">本機資安加密金庫</h2>
                <p id="twVaultGateSub" class="vault-subtext text-slate-400 mt-0.5">AES-256-GCM ＋ PBKDF2-SHA256（60 萬次迭代）端對端加密保護</p>
              </div>
            </div>
            <button id="twVaultBtnDismissGate" type="button" class="hidden shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 font-medium whitespace-nowrap transition">✕ 稍後再說</button>
          </div>

          <form id="twVaultGateForm" class="p-5 space-y-4">
            <div class="vault-note rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-emerald-200">
              🔒 <span class="font-semibold">零上傳加密保證：</span>本系統無任何後端伺服器，絕不會上傳您的任何帳務、筆記或金鑰；全部資料僅限您自己使用，並於本機以 AES-256-GCM 加密保存。
            </div>
            <div id="twVaultGateNotice" class="hidden vault-note rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200"></div>
            <div id="twVaultGateError" class="hidden vault-note rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-rose-200"></div>

            <div id="twVaultPwdInputs" class="space-y-3.5">
              <div id="twVaultRecoveryInputWrap" class="hidden">
                <label class="block text-amber-300 font-semibold mb-1.5">🆘 緊急救援金鑰（Emergency Recovery Key）</label>
                <input id="twVaultRecoveryInput" type="text" autocomplete="off" placeholder="TWST-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                  class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-amber-500/50 text-amber-200 font-mono text-xs uppercase focus:outline-none focus:border-amber-400" />
                <p class="vault-subtext text-slate-400 mt-1.5">驗證救援金鑰後可無損保留全部加密帳務與筆記，並重設下方新主密碼。</p>
              </div>
              <div>
                <label id="twVaultPwdLabel" class="block text-slate-200 font-medium mb-1.5">主密碼（Master Password）</label>
                ${renderPwdFieldHtml(
                  '<input id="twVaultPwdInput" type="password" autocomplete="new-password" placeholder="請輸入至少 8 碼主密碼..." class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500" />',
                  'twVaultPwdInput',
                )}
                <p id="twVaultPwdRuleHint" class="vault-subtext text-slate-400 mt-1.5">${PWD_RULE_UNLOCK_TEXT}</p>
                <p id="twVaultPwdStrength" class="hidden vault-subtext mt-1"></p>
              </div>
              <div id="twVaultPwdConfirmWrap" class="hidden">
                <label class="block text-slate-200 font-medium mb-1.5">再次確認主密碼</label>
                ${renderPwdFieldHtml(
                  '<input id="twVaultPwdConfirm" type="password" autocomplete="new-password" placeholder="請再次輸入相同主密碼..." class="w-full rounded-lg px-3 py-2.5 bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:outline-none focus:border-sky-500" />',
                  'twVaultPwdConfirm',
                )}
              </div>
              <div id="twVaultCreateWarnBox" class="hidden vault-note rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 text-sky-200">
                💡 <span class="font-semibold">防忘記保護：</span>本金庫採 AES-256-GCM 零後門加密。建立成功後將立即產生一組「緊急救援金鑰（TWST-...）」，請務必複製或下載保管於密碼管理器中。
              </div>
              <label id="twVaultLegacyWrap" class="hidden flex items-start gap-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3 cursor-pointer">
                <input id="twVaultChkImportLegacy" type="checkbox" class="mt-1 rounded text-emerald-500" />
                <span class="vault-note text-emerald-200">偵測到瀏覽器中存有舊版明文帳務／金鑰紀錄，建立金庫時自動加密匯入並徹底抹除所有明文資料。</span>
              </label>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <label class="px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200 cursor-pointer transition">
                  📂 掛載 .vault.enc 檔
                  <input id="twVaultGateFileInput" type="file" accept=".enc,.json" class="hidden" />
                </label>
                <button id="twVaultBtnSwitchRecovery" type="button" class="hidden px-3 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs text-amber-300 transition">🆘 用救援金鑰重設密碼</button>
                <button id="twVaultBtnSwitchCreate" type="button" class="hidden px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-rose-300 transition">忘記密碼 / 重建空白金庫</button>
              </div>
              <button id="twVaultBtnSubmit" type="submit" class="px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold shadow-sm transition">
                🔓 解鎖進入
              </button>
            </div>
          </form>
        </div>
      </div>

      <!-- 首次建庫／換發密碼之緊急救援金鑰視窗 -->
      <div id="twVaultRecoveryModal" class="hidden fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xs text-slate-100 text-sm">
        <div class="vault-modal-dialog rounded-2xl bg-[#0f172a] border border-amber-500/60 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center gap-3">
            <div class="w-9 h-9 shrink-0 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400 text-lg">🆘</div>
            <div class="min-w-0">
              <h3 class="text-lg font-bold text-amber-300 leading-snug">緊急救援金鑰（務必立即保存）</h3>
              <p id="twVaultRecoveryBannerMsg" class="vault-subtext text-slate-300 mt-0.5">若未來忘記主密碼，此金鑰是唯一能無損救回金庫資料的憑證</p>
            </div>
          </div>
          <div class="p-5 space-y-4">
            <div class="rounded-xl border border-amber-500/40 bg-slate-950 p-3.5 space-y-2.5">
              <div class="vault-subtext text-slate-400">您的專屬於本金庫之 32 碼救援金鑰（僅此刻顯示一次，關閉後請從系統管理中查看末 4 碼）：</div>
              <div id="twVaultRecoveryKeyDisplay" class="font-mono text-base font-bold text-amber-300 tracking-wider break-all select-all p-3 rounded-lg bg-slate-900 border border-slate-800 text-center">--</div>
            </div>
            <div class="vault-note rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 text-slate-300 space-y-1">
              <div>• 建議存入 1Password／Bitwarden／iCloud 鑰匙圈，或點下方下載 <span class="font-mono text-amber-300">.txt</span> 並收妥至異地資料夾／隨身碟。</div>
              <div>• 請勿將此金鑰或 <span class="font-mono">.txt</span> 放入公開 GitHub 儲存庫。</div>
            </div>
            <div class="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div class="flex flex-wrap items-center gap-2">
                <button id="twVaultBtnCopyRecovery" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-semibold transition">📋 複製金鑰</button>
                <button id="twVaultBtnDownloadRecoveryTxt" type="button" class="px-3.5 py-2 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/50 text-amber-300 font-semibold transition">⬇ 下載救援包 (.txt)</button>
              </div>
              <button id="twVaultBtnCloseRecoveryModal" type="button" class="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition">✅ 我已妥善保存，進入系統</button>
            </div>
          </div>
        </div>
      </div>

      <!-- 儲存降級提醒橫幅（無痕／嚴格限制下無法寫入 IndexedDB 與 localStorage） -->
      <div id="twVaultStorageBanner" class="hidden storage-degraded-banner" role="alert">
        <div class="flex items-start justify-between gap-2.5">
          <div>
            <div class="font-bold text-amber-300">⚠ 目前處於純記憶體降級模式</div>
            <p class="mt-1">瀏覽器封鎖了 IndexedDB 與 localStorage（常見於無痕視窗或嚴格隱私設定）。關閉頁面後資料將會清空，請在離開前手動下載 <span class="font-mono">.vault.enc</span> 備份檔。</p>
          </div>
          <button id="twVaultBtnCloseStorageBanner" type="button" class="px-2 py-1 rounded bg-slate-800 text-slate-300 text-xs">✕</button>
        </div>
      </div>

      <!-- 逾期未備份／需重新授權自動備份之非阻斷右下提示列 -->
      <div id="twVaultBackupBanner" class="vault-backup-banner hidden fixed bottom-4 right-4 z-[95] w-full rounded-2xl bg-[#0f172a] border border-amber-500/60 shadow-2xl p-4 text-slate-100 text-sm space-y-3">
        <div class="flex items-start justify-between gap-2.5">
          <div>
            <div id="twVaultBackupBannerTitle" class="font-bold text-amber-300 text-base">⚠ 提醒：距上次匯出備份已累積較多異動</div>
            <p id="twVaultBackupBannerDesc" class="vault-note text-slate-300 mt-1">--</p>
          </div>
          <button id="twVaultBtnBannerSnooze" type="button" class="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs whitespace-nowrap">稍後提醒</button>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button id="twVaultBtnBannerReauth" type="button" class="hidden px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition">📂 一鍵重新授權自動同步</button>
          <button id="twVaultBtnBannerEnc" type="button" class="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold transition">⬇ 下載 .vault.enc</button>
          <button id="twVaultBtnBannerJson" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-medium transition">⬇ 匯出 JSON 備份</button>
        </div>
      </div>

      <!-- 資安金庫管理彈窗（精簡三分頁） -->
      <div id="twVaultManagerModal" class="hidden fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs text-slate-100 text-sm">
        <div class="vault-modal-dialog rounded-2xl bg-[#0f172a] border border-slate-700 shadow-2xl overflow-hidden">
          <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
            <div class="min-w-0">
              <h3 class="text-lg font-bold leading-snug">🛡️ 資安金庫管理</h3>
              <p id="twVaultMgrMeta" class="vault-subtext text-slate-400 mt-0.5">--</p>
            </div>
            <button id="twVaultMgrClose" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sm">✕</button>
          </div>
          <div class="p-5 space-y-4">
            <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button id="twVaultBtnLockNow" type="button" class="px-3.5 py-2.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white font-semibold transition">🔒 立即上鎖金庫</button>
              <button id="twVaultBtnExportEnc" type="button" class="px-3.5 py-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-300 font-semibold transition">⬇ 匯出加密金庫 (.vault.enc)</button>
            </div>
            <div id="twVaultExportEncConfirmBar" class="hidden rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2">
              <div class="vault-subtext text-amber-200">確認匯出 <span class="font-mono">.vault.enc</span>？此檔需搭配主密碼或救援金鑰解鎖，切勿上傳至公開儲存庫。</div>
              <div class="flex items-center gap-2">
                <button id="twVaultBtnCancelExportEnc" type="button" class="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-slate-200">取消</button>
                <button id="twVaultBtnConfirmExportEnc" type="button" class="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-semibold">確認匯出</button>
              </div>
            </div>

            <div class="vault-mgr-tabs" role="tablist">
              <button type="button" data-vault-tab="backup" class="vault-mgr-tab is-active">狀態與備份</button>
              <button type="button" data-vault-tab="security" class="vault-mgr-tab">密碼與救援</button>
              <button type="button" data-vault-tab="prefs" class="vault-mgr-tab">安全偏好</button>
            </div>

            <!-- 分頁 1：狀態與備份 / 金庫狀態 -->
            <div data-vault-panel="backup" class="space-y-3.5">
              <div id="twVaultDockBackupHint" class="hidden flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-2.5">
                <span class="vault-subtext text-sky-200">加密備份與自動同步已整合至「設定 → 備份 / 匯出」。</span>
                <button id="twVaultBtnOpenDockBackup" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs text-white font-semibold whitespace-nowrap transition">前往備份 / 匯出</button>
              </div>
              <div id="twVaultMgrSeedWarn" class="hidden vault-note rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-200"></div>
              <div id="twVaultMgrStatusBox"></div>

              <div class="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/50 px-4 py-2.5">
                <span id="twVaultIntegrityMsg" class="vault-subtext text-slate-400">可定期執行本機密文解密完整性自檢（不修改任何資料）。</span>
                <button id="twVaultBtnIntegrityCheck" type="button" class="shrink-0 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs text-sky-300 font-semibold whitespace-nowrap">🧪 執行解密完整性測試</button>
              </div>

              <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">🔄 自動同步備份</div>
                  <span id="twVaultAutoBackupBadge" class="text-xs px-2 py-0.5 rounded bg-slate-800 text-slate-400">未綁定</span>
                </div>
                <div id="twVaultAutoBackupStatus" class="vault-note text-slate-400">--</div>
                <div class="flex flex-wrap items-center gap-2 pt-0.5">
                  <button id="twVaultBtnReauthAutoBackup" type="button" class="hidden px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold transition">📂 重新授權並立即同步</button>
                  <button id="twVaultBtnSyncAutoBackupNow" type="button" class="hidden px-3.5 py-2 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/40 text-sky-300 font-semibold transition">🔄 立即同步</button>
                  <button id="twVaultBtnBindAutoBackup" type="button" class="px-3.5 py-2 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/40 text-emerald-300 font-semibold transition">📂 綁定自動同步檔 (.vault.enc)</button>
                  <button id="twVaultBtnUnbindAutoBackup" type="button" class="hidden px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 transition">停用同步</button>
                </div>
                <div id="twVaultAutoBackupMsg" class="vault-subtext text-emerald-400"></div>
              </div>

              <details class="vault-details">
                <summary>⚙️ 備份提醒條件與納入範圍</summary>
                <div class="space-y-3">
                  <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label class="block vault-subtext text-slate-400 mb-1">未備份提醒天數</label>
                      <select id="twVaultRemindDays" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                        <option value="3">每 3 天</option>
                        <option value="7">每 7 天（建議）</option>
                        <option value="14">每 14 天</option>
                        <option value="30">每 30 天</option>
                      </select>
                    </div>
                    <div>
                      <label class="block vault-subtext text-slate-400 mb-1">累計異動達幾筆提醒</label>
                      <select id="twVaultRemindChanges" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                        <option value="3">滿 3 次異動</option>
                        <option value="5">滿 5 次異動（建議）</option>
                        <option value="10">滿 10 次異動</option>
                        <option value="20">滿 20 次異動</option>
                      </select>
                    </div>
                  </div>
                  <label class="flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                    <input id="twVaultRemindDisabled" type="checkbox" />
                    <span>不提醒（停用逾期未備份提醒）</span>
                  </label>
                  <div id="twVaultRemindWarnBox" class="hidden vault-remind-warn-box">
                    <div class="vault-remind-warn-title">⚠ 風險警告：停用逾期未備份提醒</div>
                    <p class="vault-remind-warn-text">本工具為純本機加密架構，無任何雲端備份伺服器。停用後，若清除瀏覽器快取、重灌系統或更換裝置，尚未匯出之帳務、研究筆記與 API 金鑰將<strong>永久遺失且無法復原</strong>（若已綁定自動同步但瀏覽器權限失效，仍會保留重新授權提示）。</p>
                    <label class="vault-remind-warn-ack">
                      <input id="twVaultRemindDisableAck" type="checkbox" />
                      <span>我已了解資料遺失風險並自負責任，同意停用備份提醒</span>
                    </label>
                  </div>
                  <div class="flex items-center justify-between gap-2">
                    <span id="twVaultBackupPrefsMsg" class="vault-subtext text-emerald-400"></span>
                    <button id="twVaultBtnSaveBackupPrefs" type="button" class="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-medium">套用規則</button>
                  </div>
                  <div class="vault-note text-slate-400 pt-2 border-t border-slate-800">
                    <div><span class="text-emerald-400 font-semibold">納入：</span>帳務明細、筆記、AI 報告、自選與設定。</div>
                    <div><span class="text-amber-300 font-semibold">排除：</span>行情快取與掃描暫存。</div>
                  </div>
                </div>
              </details>
            </div>

            <!-- 分頁 2：密碼與救援 -->
            <div data-vault-panel="security" class="hidden space-y-3.5">
              <form id="twVaultFormChangePwd" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="font-semibold text-slate-200">🔑 變更主密碼</div>
                <div class="vault-subtext rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-rose-200">⚠ 本系統為純本機零後端架構，主密碼遺失時<strong>無法由系統代為重設</strong>，請務必保存緊急救援金鑰。</div>
                <p class="vault-subtext text-slate-400">密碼規則：至少 8 個字元（區分大小寫），無強制大小寫、數字或特殊符號要求，支援空白與符號，建議混用英數符號。</p>
                ${renderPwdFieldHtml(
                  '<input id="twVaultOldPwd" type="password" placeholder="目前主密碼" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
                  'twVaultOldPwd',
                )}
                <div id="twVaultDemoLockNotice" class="hidden vault-note rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-amber-200">
              ⚠ <strong>線上互動示範模式：</strong>此公開示範環境不會建立主密碼、不寫入 localStorage／IndexedDB／本機磁碟，已鎖定密碼變更、救援金鑰、加密備份與自動同步。<strong>切勿輸入你的個人真實密碼。</strong>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  ${renderPwdFieldHtml(
                    '<input id="twVaultNewPwd1" type="password" placeholder="新主密碼（至少 8 碼）" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
                    'twVaultNewPwd1',
                  )}
                  ${renderPwdFieldHtml(
                    '<input id="twVaultNewPwd2" type="password" placeholder="確認新主密碼" class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
                    'twVaultNewPwd2',
                  )}
                </div>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <span id="twVaultChgPwdMsg" class="vault-subtext text-slate-400"></span>
                  <button type="submit" class="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold">更新主密碼</button>
                </div>
              </form>

              <form id="twVaultFormRegenRecovery" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div class="font-semibold text-slate-200">🆘 緊急救援金鑰</div>
                  <span id="twVaultRecoveryStatusText" class="vault-subtext text-amber-300">--</span>
                </div>
                <div class="flex items-center gap-2">
                  ${renderPwdFieldHtml(
                    '<input id="twVaultRecRegenPwd" type="password" placeholder="輸入目前主密碼驗證..." class="w-full rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 text-sm" />',
                    'twVaultRecRegenPwd',
                    'flex-1',
                  )}
                  <button type="submit" class="shrink-0 px-3.5 py-2 rounded-lg bg-amber-600/25 hover:bg-amber-600/40 border border-amber-500/40 text-amber-300 font-semibold whitespace-nowrap">換發並下載</button>
                </div>
                <div id="twVaultRecRegenMsg" class="vault-subtext"></div>
              </form>

              <form id="twVaultFormVerifyRecovery" class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-2.5">
                <div class="font-semibold text-slate-200">🔍 驗證現有救援金鑰（不變更密碼）</div>
                <div class="flex items-center gap-2">
                  <input id="twVaultRecVerifyInput" type="text" autocomplete="off" placeholder="貼上 TWST-XXXX-... 驗證是否有效" class="flex-1 rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-100 font-mono text-xs uppercase focus:outline-none focus:border-sky-500" />
                  <button type="submit" class="shrink-0 px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 font-semibold whitespace-nowrap">驗證金鑰</button>
                </div>
                <div id="twVaultRecVerifyMsg" class="vault-subtext"></div>
              </form>
            </div>

            <!-- 分頁 3：安全偏好 -->
            <div data-vault-panel="prefs" class="hidden space-y-3.5">
              <div class="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3">
                <div class="font-semibold text-slate-200">⏱ 閒置自動上鎖</div>
                <div class="flex items-center gap-2">
                  <select id="twVaultIdleSelect" class="flex-1 rounded-lg px-3 py-2 bg-slate-950 border border-slate-700 text-slate-200 text-sm">
                    <option value="5">5 分鐘無操作自動上鎖</option>
                    <option value="15">15 分鐘無操作自動上鎖（建議）</option>
                    <option value="30">30 分鐘無操作自動上鎖</option>
                    <option value="60">60 分鐘無操作自動上鎖</option>
                  </select>
                  <button id="twVaultBtnSaveIdle" type="button" class="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 font-medium">套用</button>
                </div>
                <p class="vault-subtext text-slate-400">僅於所有已開啟頁面皆無操作滿設定時間後自動上鎖；滑鼠移動、滾輪看盤、點擊與鍵盤輸入皆會自動重設計時。</p>
                <div id="twVaultIdlePrefMsg" class="vault-subtext text-emerald-400"></div>
              </div>

              <div class="vault-note rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3.5 text-emerald-200">
                🔒 純本機零上傳：所有資料僅加密保存於本機瀏覽器與個人備份檔。
              </div>

              <div class="vault-note rounded-xl border border-slate-800 bg-slate-900/40 p-3.5 text-slate-300 space-y-1">
                <div>1. 主密碼與 <span class="font-mono">TWST-...</span> 救援金鑰請存入密碼管理器。</div>
                <div>2. Chrome / Edge / Brave 可綁定異地 <span class="font-mono">.vault.enc</span> 自動同步。</div>
                <div>3. 大筆異動後建議另存 JSON 或 Excel 備份。</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    bindVaultUiEvents();
  }

  return {
    ensureVaultUiMounted,
    setGateError,
    openRecoveryModal,
    refreshBackupBanner,
    showOnboardingOverlay,
    showStorageDegradedBanner,
    renderUnlockGate,
    refreshManagerStatusUi,
    openManagerModal,
    closeManagerModal,
  };
}
