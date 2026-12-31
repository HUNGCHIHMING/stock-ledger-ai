import { escapeHtml } from '../shared/format.js';
import {
  getUiPrefs,
  saveUiPrefs,
  resetUiPrefs,
  onUiPrefsChange,
} from '../shared/ui_prefs.js';
import {
  readVaultPortfolioSummary,
  exportVaultJsonBackup,
  exportVaultTransactionsCsv,
  exportVaultSpreadsheet,
  exportVaultNotesCsv,
  exportVaultMarkdownReport,
  parseIncomingRestoreFile,
  analyzeBackupRestoreDiff,
  applyBackupRestore,
  clearVaultPortfolioHistory,
} from './backup_restore.js';

function showDockToast(msg, type = 'info') {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    container.className = 'fixed right-5 z-[100] flex flex-col gap-2 max-w-sm pointer-events-none';
    document.body.appendChild(container);
  }
  const colors = {
    info: 'bg-slate-900 text-slate-100 border-slate-700',
    success: 'bg-emerald-950/95 text-emerald-200 border-emerald-700',
    warn: 'bg-amber-950/95 text-amber-200 border-amber-700',
    error: 'bg-rose-950/95 text-rose-200 border-rose-700',
  };
  const el = document.createElement('div');
  el.className = `pointer-events-auto px-4 py-2.5 rounded-xl border text-xs shadow-xl transition-all duration-200 ${colors[type] || colors.info}`;
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 220);
  }, 3800);
}

function buildModalsHtml() {
  return `
    <!-- 1. 備份 / 匯出 Modal -->
    <div id="twDockBackupModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">備份 / 匯出</h3>
            <p class="dock-modal-sub">統一管理加密整包備份（.vault.enc）、明文跨平台匯出與差異還原</p>
          </div>
          <button type="button" data-dock-close="twDockBackupModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="dock-safe-badge">🔒 純本機加密處理，所有備份與匯出皆不會上傳至任何伺服器</div>

          <div id="twDockBackupSummaryBox" class="dock-info-grid"></div>

          <!-- 區塊 1：加密整包備份（.vault.enc） -->
          <div class="dock-section-card dock-enc-card space-y-3">
            <div class="dock-section-head">
              <div class="font-semibold dock-card-heading">1. 加密整包備份（.vault.enc，含 API 金鑰與全部設定）</div>
              <span id="twDockAutoSyncBadge" class="dock-status-pill is-idle">未啟用自動同步</span>
            </div>

            <div class="flex flex-wrap items-center gap-2">
              <button id="twDockBtnExportEnc" type="button" class="dock-btn dock-btn-primary">⬇ 一鍵下載 .vault.enc</button>
              <button id="twDockBtnBindAutoBackup" type="button" class="dock-btn dock-btn-secondary">🔗 綁定自動同步檔</button>
              <button id="twDockBtnReauthAutoBackup" type="button" class="dock-btn dock-btn-amber hidden">🔐 重新授權並立即同步</button>
              <button id="twDockBtnSyncAutoBackupNow" type="button" class="dock-btn dock-btn-secondary hidden">🔄 立即同步</button>
              <button id="twDockBtnUnbindAutoBackup" type="button" class="dock-btn dock-btn-ghost hidden">停用同步</button>
            </div>

            <div id="twDockEncConfirmMsg" class="hidden dock-inline-msg is-ok"></div>
            <div id="twDockSyncPathHint" class="dock-field-hint">可綁定本機或雲端同步資料夾（NAS / 雲端硬碟）的 .vault.enc 檔，資料異動即自動加密寫入。</div>

            <details class="dock-details">
              <summary>⚙ 備份提醒條件（天數／未備份異動筆數／不提醒）</summary>
              <div class="space-y-2.5 pt-1">
                <div class="flex flex-wrap items-end gap-2.5">
                  <div class="w-28">
                    <label class="dock-field-label" for="twDockPrefRemindDays">超過幾天提醒</label>
                    <input id="twDockPrefRemindDays" type="number" min="1" max="365" value="7" class="dock-input font-mono" />
                  </div>
                  <div class="w-28">
                    <label class="dock-field-label" for="twDockPrefRemindChanges">累積幾筆異動提醒</label>
                    <input id="twDockPrefRemindChanges" type="number" min="1" max="500" value="10" class="dock-input font-mono" />
                  </div>
                  <button id="twDockBtnSaveBackupPrefs" type="button" class="dock-btn dock-btn-secondary">儲存提醒條件</button>
                </div>
                <label class="dock-check-inline">
                  <input id="twDockPrefRemindDisabled" type="checkbox" />
                  <span>不提醒（停用逾期未備份提醒）</span>
                </label>
                <div id="twDockPrefRemindWarnBox" class="hidden dock-remind-warn-box">
                  <div class="dock-remind-warn-title">⚠ 風險警告：停用逾期未備份提醒</div>
                  <p class="dock-remind-warn-text">本工具為純本機加密架構，無任何雲端備份伺服器。停用後，若清除瀏覽器快取、重灌系統或更換裝置，尚未匯出之帳務、研究筆記與 API 金鑰將<strong>永久遺失且無法復原</strong>（若已綁定自動同步但瀏覽器權限失效，仍會保留重新授權提示）。</p>
                  <label class="dock-remind-warn-ack">
                    <input id="twDockPrefRemindDisableAck" type="checkbox" />
                    <span>我已了解資料遺失風險並自負責任，同意停用備份提醒</span>
                  </label>
                </div>
              </div>
            </details>

            <details class="dock-details">
              <summary>ⓘ .vault.enc 加密備份 vs. 明文跨平台匯出差在哪？</summary>
              <div class="dock-compare-table-wrap mt-2">
                <table class="dock-compare-table">
                  <thead>
                    <tr>
                      <th>比較項目</th>
                      <th>.vault.enc（加密整包）</th>
                      <th>明文跨平台匯出（JSON/試算表/CSV/MD）</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>加密</strong></td>
                      <td>AES-256-GCM 加密，需主密碼或救援金鑰才能解密</td>
                      <td>無加密（明文檔案），請避免公開上傳</td>
                    </tr>
                    <tr>
                      <td><strong>涵蓋內容</strong></td>
                      <td>最完整：含所有 API 金鑰、帳務、筆記、自選與金庫設定</td>
                      <td>不含 API 金鑰與金庫設定；依所選範圍輸出帳務／筆記／自選</td>
                    </tr>
                    <tr>
                      <td><strong>還原方式</strong></td>
                      <td>首次進入或「金庫管理」匯入 .vault.enc 直接整包解鎖</td>
                      <td>下方「還原備份」匯回 JSON / 筆記 / 自選；交易 CSV 至持股頁批次匯入</td>
                    </tr>
                    <tr>
                      <td><strong>適用情境</strong></td>
                      <td>日常自動同步、換電腦搬家、重裝瀏覽器前封存</td>
                      <td>Excel / Numbers / LibreOffice 查閱分析、Obsidian / Notion 歸檔</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </details>
          </div>

          <!-- 區塊 2：明文跨平台匯出（不含 API 金鑰） -->
          <div class="dock-section-card space-y-3">
            <div class="dock-section-head">
              <div class="font-semibold dock-card-heading">2. 明文跨平台匯出（不含 API 金鑰）</div>
              <span class="dock-field-hint">不含暫存快取與敏感金鑰</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label class="dock-field-label" for="twDockExportScope">匯出範圍</label>
                <select id="twDockExportScope" class="dock-input">
                  <option value="all">全部資料（含筆記與自選）</option>
                  <option value="codes">指定標的代號</option>
                  <option value="date">指定日期區間</option>
                </select>
              </div>
              <div id="twDockExportCodesWrap" class="hidden sm:col-span-2">
                <label class="dock-field-label" for="twDockExportCodes">標的代號（空白或逗號分隔）</label>
                <input id="twDockExportCodes" type="text" placeholder="例如：2330, 0050" class="dock-input font-mono uppercase" />
              </div>
              <div id="twDockExportDateWrap" class="hidden sm:col-span-2 grid grid-cols-2 gap-2">
                <div>
                  <label class="dock-field-label" for="twDockExportFrom">起始日期</label>
                  <input id="twDockExportFrom" type="date" class="dock-input font-mono" />
                </div>
                <div>
                  <label class="dock-field-label" for="twDockExportTo">結束日期</label>
                  <input id="twDockExportTo" type="date" class="dock-input font-mono" />
                </div>
              </div>
            </div>

            <label class="dock-check-inline">
              <input id="twDockExportPerStockSheets" type="checkbox" checked />
              <span>同時為每檔個股建立獨立交易分頁（適用 .xlsx / .ods）</span>
            </label>

            <div class="dock-export-grid">
              <button id="twDockBtnExportJson" type="button" class="dock-export-btn is-primary">
                <span>⬇ 匯出 JSON 備份</span>
                <span class="dock-export-btn-sub">完整明文結構（twstock_full_v2），可差異還原</span>
              </button>
              <button id="twDockBtnExportXlsx" type="button" class="dock-export-btn">
                <span>📊 匯出 Excel (.xlsx)</span>
                <span class="dock-export-btn-sub">總覽／持股／22欄交易／筆記／自選（免跳頁）</span>
              </button>
              <button id="twDockBtnExportOds" type="button" class="dock-export-btn">
                <span>📑 匯出 ODS (.ods)</span>
                <span class="dock-export-btn-sub">跨 OS：Numbers / LibreOffice / Google Sheets</span>
              </button>
              <button id="twDockBtnExportMd" type="button" class="dock-export-btn">
                <span>📝 匯出 Markdown (.md)</span>
                <span class="dock-export-btn-sub">跨平台筆記／報告（純閱讀歸檔，唯讀）</span>
              </button>
              <button id="twDockBtnExportCsv" type="button" class="dock-export-btn">
                <span>📄 匯出交易 CSV (UTF-8 BOM)</span>
                <span class="dock-export-btn-sub">22 欄範本對齊，供持股頁批次匯入</span>
              </button>
              <button id="twDockBtnExportNotesCsv" type="button" class="dock-export-btn">
                <span>🗒 匯出研究筆記 CSV (UTF-8 BOM)</span>
                <span class="dock-export-btn-sub">11 欄結構，可於下方直接匯回合併</span>
              </button>
            </div>
          </div>

          <!-- 區塊 3：還原備份（先比對差異再確認） -->
          <div class="dock-section-card space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div class="font-semibold dock-card-heading">3. 還原備份（先比對差異再確認）</div>
                <div class="dock-field-hint">支援完整 .json 備份、研究筆記 .csv、或本系統匯出之 .xlsx/.ods（筆記與自選）</div>
              </div>
              <label class="dock-btn dock-btn-secondary cursor-pointer">
                ⬆ 選擇備份 / 筆記檔
                <input id="twDockInputRestoreJson" type="file" accept=".json,.csv,.xlsx,.ods" class="hidden" />
              </label>
            </div>
            <div id="twDockRestorePreview" class="hidden space-y-3">
              <div id="twDockRestoreDiffText" class="dock-field-hint"></div>
              <div id="twDockDupModeRow" class="flex flex-wrap items-center gap-3 text-xs">
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="skip" checked />
                  <span>略過重複交易（預設）</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="duplicate" />
                  <span>建立副本合併</span>
                </label>
                <label class="inline-flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name="twDockDupMode" value="overwrite" />
                  <span>整包覆蓋目前帳務</span>
                </label>
              </div>
              <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button id="twDockBtnBackupBeforeRestore" type="button" class="dock-btn dock-btn-secondary">⬇ 先下載目前完整 JSON 備份</button>
                <div class="flex items-center gap-2">
                  <button id="twDockBtnCancelRestore" type="button" class="dock-btn dock-btn-ghost">取消</button>
                  <button id="twDockBtnConfirmRestore" type="button" class="dock-btn dock-btn-amber">確認還原</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 2. 風格 Modal -->
    <div id="twDockStyleModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">風格與顯示偏好</h3>
            <p class="dock-modal-sub">即時預覽並同步至本機所有分頁（純非敏感視覺設定）</p>
          </div>
          <button type="button" data-dock-close="twDockStyleModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="space-y-2">
            <label class="dock-field-label">整頁佈景主題</label>
            <div class="grid grid-cols-2 gap-2.5">
              <button type="button" data-style-theme="dark" class="dock-choice-card">
                <span class="font-semibold">深色模式</span>
                <span class="dock-field-hint">低眩光夜間看盤</span>
              </button>
              <button type="button" data-style-theme="light" class="dock-choice-card">
                <span class="font-semibold">淺色模式</span>
                <span class="dock-field-hint">高對比日間閱讀</span>
              </button>
            </div>
          </div>

          <div class="space-y-2">
            <label class="dock-field-label">漲跌色制</label>
            <div class="grid grid-cols-2 gap-2.5">
              <button type="button" data-style-color="tw" class="dock-choice-card">
                <span class="font-semibold">台股慣例</span>
                <span class="dock-field-hint">紅漲 / 綠跌</span>
              </button>
              <button type="button" data-style-color="intl" class="dock-choice-card">
                <span class="font-semibold">國際慣例</span>
                <span class="dock-field-hint">綠漲 / 紅跌</span>
              </button>
            </div>
          </div>

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label class="dock-field-label">介面密度</label>
              <select id="twDockStyleDensity" class="dock-input">
                <option value="compact">緊湊</option>
                <option value="comfortable">標準（預設）</option>
                <option value="spacious">寬鬆</option>
              </select>
            </div>
            <div>
              <label class="dock-field-label">全域字級比例</label>
              <select id="twDockStyleFontScale" class="dock-input">
                <option value="sm">偏小 (94%)</option>
                <option value="md">標準（預設）</option>
                <option value="lg">偏大 (108%)</option>
              </select>
            </div>
          </div>

          <div class="flex items-center justify-between pt-2 border-t border-slate-800 dock-divider">
            <span class="dock-field-hint">已自動儲存至 localStorage</span>
            <button id="twDockBtnResetStyle" type="button" class="dock-btn dock-btn-secondary">↺ 一鍵恢復預設</button>
          </div>
        </div>
      </div>
    </div>

    <!-- 3. 清除與重置 Modal -->
    <div id="twDockClearResetModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">清除與重置</h3>
            <p class="dock-modal-sub">區分「清除歷史交易紀錄」與「完整重置所有個人資料」</p>
          </div>
          <button type="button" data-dock-close="twDockClearResetModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div class="dock-section-card space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="font-semibold dock-card-heading">1. 清除歷史交易紀錄（保留金庫密碼與 API 金鑰）</div>
              <button id="twDockBtnBackupBeforeClear" type="button" class="dock-btn dock-btn-secondary">⬇ 先匯出 JSON 備份</button>
            </div>
            <div id="twDockClearCounts" class="dock-field-hint">--</div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <label class="dock-check-row"><input id="twDockChkClearStocks" type="checkbox" checked /><span>股票庫存與買賣配息明細</span></label>
              <label class="dock-check-row"><input id="twDockChkClearSnaps" type="checkbox" checked /><span>歷史淨值快照與股價快取</span></label>
              <label class="dock-check-row"><input id="twDockChkClearDt" type="checkbox" /><span>當沖戰績紀錄</span></label>
              <label class="dock-check-row"><input id="twDockChkClearLoans" type="checkbox" /><span>借款帳本／繳款／資金進出</span></label>
            </div>
            <div class="flex justify-end">
              <button id="twDockBtnDoClear" type="button" class="dock-btn dock-btn-amber">清除勾選紀錄</button>
            </div>
          </div>

          <div class="dock-section-card dock-danger-card space-y-3">
            <div class="font-semibold text-rose-400">2. 完整重置系統（不可復原）</div>
            <p class="dock-field-hint">
              將清空瀏覽器內的：<strong>加密金庫主密碼、緊急救援金鑰、全部 API 金鑰、歷史交易紀錄、研究筆記、自選清單與所有偏好暫存</strong>。不會刪除您硬碟上已匯出的 <span class="font-mono">.vault.enc</span> / <span class="font-mono">.json</span> 備份檔。
            </p>
            <div class="flex flex-wrap items-center gap-2">
              <input id="twDockHardResetConfirm" type="text" autocomplete="off" placeholder="請輸入 RESET 以解鎖重置按鈕" class="dock-input font-mono flex-1" />
              <button id="twDockBtnHardReset" type="button" disabled class="dock-btn dock-btn-danger">完整重置並回首頁</button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- 4. 登出 Modal -->
    <div id="twDockLogoutModal" class="hidden fixed inset-0 dock-modal-overlay flex items-center justify-center p-4 bg-black/75 backdrop-blur-xs">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 class="dock-modal-title">登出 / 鎖定工作階段</h3>
            <p class="dock-modal-sub">請選擇僅上鎖或完整清除本次工作階段暫存</p>
          </div>
          <button type="button" data-dock-close="twDockLogoutModal" class="dock-modal-close">✕</button>
        </div>
        <div class="dock-modal-body space-y-4">
          <div id="twDockLogoutSummary" class="dock-info-grid"></div>
          <div id="twDockLogoutWarn" class="hidden rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs text-amber-200 space-y-1"></div>

          <div class="grid grid-cols-1 gap-2">
            <label class="dock-check-row is-radio">
              <input type="radio" name="twDockLogoutMode" value="lock_only" checked />
              <div>
                <div class="font-semibold">僅上鎖金庫（留在本頁）</div>
                <div class="dock-field-hint">清除記憶體金鑰並顯示解鎖遮罩，保留此頁狀態。</div>
              </div>
            </label>
            <label class="dock-check-row is-radio">
              <input type="radio" name="twDockLogoutMode" value="full_logout" />
              <div>
                <div class="font-semibold">完整登出（清暫存並跳回首頁）</div>
                <div class="dock-field-hint">上鎖金庫、清除 sessionStorage 暫存與自動同步授權快取，並返回首頁（加密帳本仍保留）。</div>
              </div>
            </label>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 dock-divider">
            <button id="twDockBtnBackupAndLogout" type="button" class="dock-btn dock-btn-secondary">⬇ 先備份再執行</button>
            <div class="flex items-center gap-2">
              <button type="button" data-dock-close="twDockLogoutModal" class="dock-btn dock-btn-ghost">取消</button>
              <button id="twDockBtnConfirmLogout" type="button" class="dock-btn dock-btn-danger">確認執行</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function createSettingsModals({ rootPrefix = '', getPageHooks = () => ({}) } = {}) {
  let mounted = false;
  let pendingRestoreObj = null;

  function ensureMounted() {
    if (mounted || typeof document === 'undefined' || !document.body) return;
    mounted = true;
    const wrap = document.createElement('div');
    wrap.id = 'twDockModalsRoot';
    wrap.innerHTML = buildModalsHtml();
    document.body.appendChild(wrap);
    bindEvents();
  }

  function closeModal(id) {
    document.getElementById(id)?.classList.add('hidden');
  }

  function closeAllModals() {
    ['twDockBackupModal', 'twDockStyleModal', 'twDockClearResetModal', 'twDockLogoutModal'].forEach(closeModal);
  }

  function setInlineEncMsg(text, tone = 'ok') {
    const el = document.getElementById('twDockEncConfirmMsg');
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      el.textContent = '';
      return;
    }
    el.className = `dock-inline-msg ${tone === 'err' ? 'is-err' : tone === 'warn' ? 'is-warn' : 'is-ok'}`;
    el.textContent = text;
  }

  function syncDockRemindControls() {
    const disChk = document.getElementById('twDockPrefRemindDisabled');
    const ackChk = document.getElementById('twDockPrefRemindDisableAck');
    const warnBox = document.getElementById('twDockPrefRemindWarnBox');
    const daysInp = document.getElementById('twDockPrefRemindDays');
    const chgInp = document.getElementById('twDockPrefRemindChanges');
    const saveBtn = document.getElementById('twDockBtnSaveBackupPrefs');
    const disabled = Boolean(disChk && disChk.checked);
    const acked = Boolean(ackChk && ackChk.checked);
    if (daysInp) daysInp.disabled = disabled;
    if (chgInp) chgInp.disabled = disabled;
    if (warnBox) warnBox.classList.toggle('hidden', !disabled);
    if (saveBtn) saveBtn.disabled = disabled && !acked;
  }

  function refreshBackupModal() {
    const v = globalThis.TWStockVault;
    const st = v && typeof v.getStatus === 'function' ? v.getStatus() : {};
    const bkpStatus = v && typeof v.getBackupStatus === 'function' ? v.getBackupStatus() : {};
    const unlocked = Boolean(st.unlocked || (v && typeof v.isUnlocked === 'function' && v.isUnlocked()));
    const hasFileApi = bkpStatus.hasFileApi !== undefined
      ? Boolean(bkpStatus.hasFileApi)
      : (st.hasFileApi !== undefined ? Boolean(st.hasFileApi) : typeof globalThis.showSaveFilePicker === 'function');
    const pf = readVaultPortfolioSummary();
    const box = document.getElementById('twDockBackupSummaryBox');
    if (box) {
      const lastTxt = bkpStatus.lastBackupAt
        ? new Date(bkpStatus.lastBackupAt).toLocaleString('zh-TW')
        : '尚未匯出備份';
      const dirty = Number(bkpStatus.dirtyCount) || 0;
      const remindDisabled = Boolean(bkpStatus.remindDisabled);
      box.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">最近備份時間</div>
          <div class="dock-info-val">${escapeHtml(lastTxt)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未備份異動</div>
          <div class="dock-info-val font-mono ${dirty > 0 ? 'text-amber-400' : 'text-emerald-400'}">${dirty} 筆${remindDisabled ? '<span class="dock-field-hint">（已停用逾期提醒）</span>' : ''}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">帳務筆數摘要</div>
          <div class="dock-info-val font-mono">${pf.stocksCount} 檔 / ${pf.txCount} 筆</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">快照 / 筆記 / 自選</div>
          <div class="dock-info-val font-mono">${pf.snapshotCount} / ${pf.notesCount} / ${pf.watchlistCount}</div>
        </div>
      `;
    }

    const isDemo = Boolean(bkpStatus.isDemo || (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()));
    const safeBadge = document.querySelector('#twDockBackupModal .dock-safe-badge');
    if (safeBadge) {
      if (isDemo) {
        safeBadge.classList.add('is-demo-warn');
        safeBadge.textContent = '⚠ 目前為公開示範環境（明文暫存於分頁 sessionStorage，關閉分頁即清除），請勿匯入真實個人帳務';
      } else {
        safeBadge.classList.remove('is-demo-warn');
        safeBadge.textContent = '🔒 純本機加密處理，所有備份與匯出皆不會上傳至任何伺服器';
      }
    }
    const restoreInp = document.getElementById('twDockInputRestoreJson');
    const restoreLbl = restoreInp ? restoreInp.closest('label') : null;
    if (restoreInp) restoreInp.disabled = isDemo;
    if (restoreLbl) {
      restoreLbl.classList.toggle('opacity-50', isDemo);
      restoreLbl.classList.toggle('pointer-events-none', isDemo);
      restoreLbl.title = isDemo ? '線上示範環境停用備份還原，避免誤上傳真實個人帳務' : '';
    }

    const encBtn = document.getElementById('twDockBtnExportEnc');
    if (encBtn) encBtn.disabled = isDemo || !unlocked || typeof v?.exportEncryptedBackup !== 'function';

    const autoEnabled = Boolean(bkpStatus.autoBackupEnabled);
    const needsPerm = Boolean(bkpStatus.autoBackupNeedsPerm);
    const badge = document.getElementById('twDockAutoSyncBadge');
    if (badge) {
      if (autoEnabled && needsPerm) {
        badge.className = 'dock-status-pill is-warn';
        badge.textContent = '⚠ 自動同步待重新授權';
      } else if (autoEnabled) {
        badge.className = 'dock-status-pill is-ok';
        badge.textContent = '● 自動同步啟用中';
      } else {
        badge.className = 'dock-status-pill is-idle';
        badge.textContent = '未啟用自動同步';
      }
    }

    const bindBtn = document.getElementById('twDockBtnBindAutoBackup');
    if (bindBtn) {
      bindBtn.textContent = autoEnabled ? '🔗 更換綁定檔' : '🔗 綁定自動同步檔';
      bindBtn.disabled = isDemo || !unlocked || !hasFileApi || typeof v?.bindAutoBackupFile !== 'function';
      bindBtn.title = isDemo
        ? '線上示範環境已停用自動同步綁定'
        : hasFileApi
          ? '選擇本機或雲端同步資料夾內的 .vault.enc 檔'
          : '此瀏覽器不支援直接覆寫檔案，請使用一鍵下載 .vault.enc';
    }
    const reauthBtn = document.getElementById('twDockBtnReauthAutoBackup');
    if (reauthBtn) {
      reauthBtn.classList.toggle('hidden', isDemo || !(autoEnabled && needsPerm));
      reauthBtn.disabled = isDemo || !unlocked || typeof v?.reauthAutoBackup !== 'function';
    }
    const syncNowBtn = document.getElementById('twDockBtnSyncAutoBackupNow');
    if (syncNowBtn) {
      syncNowBtn.classList.toggle('hidden', isDemo || !autoEnabled);
      syncNowBtn.disabled = isDemo || !unlocked || typeof v?.syncAutoBackupNow !== 'function';
    }
    const unbindBtn = document.getElementById('twDockBtnUnbindAutoBackup');
    if (unbindBtn) {
      unbindBtn.classList.toggle('hidden', isDemo || !autoEnabled);
      unbindBtn.disabled = isDemo || !unlocked || typeof v?.unbindAutoBackup !== 'function';
    }

    const hint = document.getElementById('twDockSyncPathHint');
    if (hint) {
      if (isDemo) {
        hint.textContent = '線上示範環境已停用 .vault.enc 加密備份、自動同步與備份提醒（下載離線正式版後即可使用完整加密備份）。';
      } else if (autoEnabled) {
        const errSuffix = bkpStatus.autoBackupLastErr ? ` — ${bkpStatus.autoBackupLastErr}` : '';
        hint.textContent = `目前自動同步目標檔：${bkpStatus.autoBackupFileName || '.vault.enc'}${needsPerm ? '（待重新授權）' : '（同步中）'}${errSuffix}`;
      } else if (!hasFileApi) {
        hint.textContent = '目前瀏覽器不支援直接覆寫檔案（例如 Firefox / Safari），請改用「一鍵下載 .vault.enc」手動備份，安全等級相同。';
      } else {
        hint.textContent = '可綁定本機或雲端同步資料夾（NAS / 雲端硬碟）的 .vault.enc 檔，核心資料異動即自動加密寫入。';
      }
    }

    const daysInp = document.getElementById('twDockPrefRemindDays');
    if (daysInp && bkpStatus.remindDays) daysInp.value = String(bkpStatus.remindDays);
    const chgInp = document.getElementById('twDockPrefRemindChanges');
    if (chgInp && bkpStatus.remindChanges) chgInp.value = String(bkpStatus.remindChanges);
    const disChk = document.getElementById('twDockPrefRemindDisabled');
    const ackChk = document.getElementById('twDockPrefRemindDisableAck');
    const remindDisabled = Boolean(bkpStatus.remindDisabled);
    if (disChk) disChk.checked = remindDisabled;
    if (ackChk) ackChk.checked = remindDisabled;
    if (isDemo) {
      if (disChk) disChk.disabled = true;
      if (ackChk) ackChk.disabled = true;
      if (daysInp) daysInp.disabled = true;
      if (chgInp) chgInp.disabled = true;
      const savePrefsBtn = document.getElementById('twDockBtnSaveBackupPrefs');
      if (savePrefsBtn) savePrefsBtn.disabled = true;
    } else {
      if (disChk) disChk.disabled = false;
      if (ackChk) ackChk.disabled = false;
      syncDockRemindControls();
    }
  }

  function refreshStyleModal() {
    const prefs = getUiPrefs();
    document.querySelectorAll('[data-style-theme]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.styleTheme === prefs.theme);
    });
    document.querySelectorAll('[data-style-color]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.styleColor === prefs.colorScheme);
    });
    const dens = document.getElementById('twDockStyleDensity');
    if (dens) dens.value = prefs.density;
    const fsc = document.getElementById('twDockStyleFontScale');
    if (fsc) fsc.value = prefs.fontScale;
  }

  function refreshClearResetModal() {
    const pf = readVaultPortfolioSummary();
    const el = document.getElementById('twDockClearCounts');
    if (el) {
      el.textContent = pf.unlocked
        ? `目前帳上：${pf.stocksCount} 檔標的、${pf.txCount} 筆明細、${pf.snapshotCount} 筆快照、${pf.dayTradeCount} 筆當沖、${pf.loanCount} 筆借款／${pf.paymentCount} 筆繳款／${pf.flowCount} 筆資金進出`
        : '金庫尚未解鎖，解鎖後可清除歷史交易紀錄；完整重置仍可執行。';
    }
    const clearBtn = document.getElementById('twDockBtnDoClear');
    if (clearBtn) clearBtn.disabled = !pf.unlocked;
    const rstInp = document.getElementById('twDockHardResetConfirm');
    if (rstInp) rstInp.value = '';
    const rstBtn = document.getElementById('twDockBtnHardReset');
    if (rstBtn) rstBtn.disabled = true;
  }

  function collectSessionRisk() {
    const v = globalThis.TWStockVault;
    const st = v && typeof v.getStatus === 'function' ? v.getStatus() : {};
    const bkp = v && typeof v.getBackupStatus === 'function' ? v.getBackupStatus() : {};
    const hooks = getPageHooks();
    const pageStatus = typeof hooks.getSessionStatus === 'function' ? hooks.getSessionStatus() || {} : {};
    const draftCount = Number(pageStatus.draftCount) || 0;
    const runningTasks = Array.isArray(pageStatus.runningTasks) ? pageStatus.runningTasks : [];
    const dirtyCount = Number(bkp.dirtyCount) || 0;
    return {
      nsId: st.nsId || '--',
      unlocked: Boolean(st.unlocked),
      dirtyCount,
      draftCount,
      runningTasks,
      hasRisk: dirtyCount > 0 || draftCount > 0 || runningTasks.length > 0,
    };
  }

  function refreshLogoutModal() {
    const risk = collectSessionRisk();
    const sumEl = document.getElementById('twDockLogoutSummary');
    if (sumEl) {
      sumEl.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">金庫命名空間</div>
          <div class="dock-info-val font-mono">${escapeHtml(risk.nsId)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未備份異動</div>
          <div class="dock-info-val font-mono ${risk.dirtyCount > 0 ? 'text-amber-400' : 'text-emerald-400'}">${risk.dirtyCount} 筆</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">未存檔草稿</div>
          <div class="dock-info-val font-mono ${risk.draftCount > 0 ? 'text-amber-400' : ''}">${risk.draftCount} 項</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">進行中任務</div>
          <div class="dock-info-val ${risk.runningTasks.length > 0 ? 'text-amber-400' : ''}">${risk.runningTasks.length > 0 ? escapeHtml(risk.runningTasks.join('、')) : '無'}</div>
        </div>
      `;
    }
    const warnEl = document.getElementById('twDockLogoutWarn');
    const confirmBtn = document.getElementById('twDockBtnConfirmLogout');
    const bkpBtn = document.getElementById('twDockBtnBackupAndLogout');
    if (warnEl) {
      if (risk.hasRisk) {
        const parts = [];
        if (risk.dirtyCount > 0) parts.push(`尚有 ${risk.dirtyCount} 筆未備份異動`);
        if (risk.draftCount > 0) parts.push(`本頁有 ${risk.draftCount} 項未送出草稿`);
        if (risk.runningTasks.length > 0) parts.push(`正在執行：${risk.runningTasks.join('、')}`);
        warnEl.innerHTML = `<strong>⚠ 離開前提醒：</strong>${escapeHtml(parts.join('；'))}。建議先備份再登出／上鎖。`;
        warnEl.classList.remove('hidden');
      } else {
        warnEl.classList.add('hidden');
      }
    }
    if (confirmBtn) confirmBtn.textContent = risk.hasRisk ? '仍要執行' : '確認執行';
    if (bkpBtn) bkpBtn.classList.toggle('hidden', !risk.unlocked);
  }

  function openBackupModal() {
    ensureMounted();
    pendingRestoreObj = null;
    setInlineEncMsg('');
    document.getElementById('twDockRestorePreview')?.classList.add('hidden');
    refreshBackupModal();
    document.getElementById('twDockBackupModal')?.classList.remove('hidden');
  }

  function openStyleModal() {
    ensureMounted();
    refreshStyleModal();
    document.getElementById('twDockStyleModal')?.classList.remove('hidden');
  }

  function openClearResetModal() {
    ensureMounted();
    refreshClearResetModal();
    document.getElementById('twDockClearResetModal')?.classList.remove('hidden');
  }

  function openLogoutModal() {
    ensureMounted();
    refreshLogoutModal();
    document.getElementById('twDockLogoutModal')?.classList.remove('hidden');
  }

  function readExportOpts() {
    const scope = document.getElementById('twDockExportScope')?.value || 'all';
    const perStockChk = document.getElementById('twDockExportPerStockSheets');
    return {
      scope,
      codes: document.getElementById('twDockExportCodes')?.value || '',
      fromDate: document.getElementById('twDockExportFrom')?.value || '',
      toDate: document.getElementById('twDockExportTo')?.value || '',
      includePerStockSheets: perStockChk ? Boolean(perStockChk.checked) : true,
    };
  }

  async function executeLogoutChoice() {
    const v = globalThis.TWStockVault;
    const mode = document.querySelector('input[name="twDockLogoutMode"]:checked')?.value || 'lock_only';
    closeModal('twDockLogoutModal');
    if (!v) return;
    if (mode === 'full_logout' && typeof v.completeLogout === 'function') {
      await v.completeLogout(`${rootPrefix}index.html`);
    } else {
      await v.lock('已手動立即上鎖');
    }
  }

  function bindEvents() {
    document.querySelectorAll('[data-dock-close]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.dockClose));
    });
    ['twDockBackupModal', 'twDockStyleModal', 'twDockClearResetModal', 'twDockLogoutModal'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('click', (e) => {
          if (e.target === el) closeModal(id);
        });
      }
    });

    // 區塊 1：加密整包備份（.vault.enc）
    document.getElementById('twDockBtnExportEnc')?.addEventListener('click', async () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.exportEncryptedBackup !== 'function') {
        showDockToast('加密備份模組尚未就緒', 'error');
        return;
      }
      try {
        const res = await v.exportEncryptedBackup();
        const fname = res && res.filename ? res.filename : '.vault.enc';
        setInlineEncMsg(`✓ 已下載加密備份檔：${fname}（含 API 金鑰與全部設定）`, 'ok');
        refreshBackupModal();
        showDockToast(`已下載加密備份檔 ${fname}`, 'success');
      } catch (err) {
        setInlineEncMsg(`匯出失敗：${err.message}`, 'err');
        showDockToast(`加密備份失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnBindAutoBackup')?.addEventListener('click', async () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.bindAutoBackupFile !== 'function') return;
      try {
        const res = await v.bindAutoBackupFile();
        if (res && res.ok) {
          setInlineEncMsg(`✓ ${res.message || '已綁定自動同步備份檔'}`, 'ok');
          showDockToast(res.message || '已綁定自動同步備份檔', 'success');
        } else if (res && !res.cancelled && res.message) {
          setInlineEncMsg(res.message, 'warn');
          showDockToast(res.message, 'warn');
        }
        refreshBackupModal();
      } catch (err) {
        setInlineEncMsg(`綁定失敗：${err.message}`, 'err');
        showDockToast(`綁定失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnReauthAutoBackup')?.addEventListener('click', async () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.reauthAutoBackup !== 'function') return;
      try {
        const res = await v.reauthAutoBackup();
        const ok = Boolean(res && res.ok);
        const msg = (res && res.message) || (ok ? '已完成授權並立即同步' : '尚未取得檔案寫入授權');
        setInlineEncMsg(ok ? `✓ ${msg}` : msg, ok ? 'ok' : 'warn');
        refreshBackupModal();
        showDockToast(msg, ok ? 'success' : 'warn');
      } catch (err) {
        setInlineEncMsg(`授權失敗：${err.message}`, 'err');
        showDockToast(`授權失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnSyncAutoBackupNow')?.addEventListener('click', async () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.syncAutoBackupNow !== 'function') return;
      try {
        const res = await v.syncAutoBackupNow();
        const ok = Boolean(res && res.ok);
        const msg = (res && res.message) || (ok ? '已完成自動同步' : '等待重新授權寫入自動同步檔');
        setInlineEncMsg(ok ? `✓ ${msg}` : msg, ok ? 'ok' : 'warn');
        refreshBackupModal();
        showDockToast(msg, ok ? 'success' : 'warn');
      } catch (err) {
        setInlineEncMsg(`同步失敗：${err.message}`, 'err');
        showDockToast(`同步失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnUnbindAutoBackup')?.addEventListener('click', async () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.unbindAutoBackup !== 'function') return;
      try {
        await v.unbindAutoBackup();
        setInlineEncMsg('已停用自動同步備份（您仍可隨時一鍵下載 .vault.enc）。', 'warn');
        refreshBackupModal();
        showDockToast('已停用自動同步備份', 'info');
      } catch (err) {
        showDockToast(`停用失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockPrefRemindDisabled')?.addEventListener('change', () => {
      const ackChk = document.getElementById('twDockPrefRemindDisableAck');
      if (ackChk) ackChk.checked = false;
      syncDockRemindControls();
    });
    document.getElementById('twDockPrefRemindDisableAck')?.addEventListener('change', () => {
      syncDockRemindControls();
    });
    document.getElementById('twDockBtnSaveBackupPrefs')?.addEventListener('click', () => {
      const v = globalThis.TWStockVault;
      if (!v || typeof v.saveBackupPrefs !== 'function') return;
      const disChk = document.getElementById('twDockPrefRemindDisabled');
      const ackChk = document.getElementById('twDockPrefRemindDisableAck');
      const remindDisabled = Boolean(disChk && disChk.checked);
      const ackDisableWarn = Boolean(ackChk && ackChk.checked);
      if (remindDisabled && !ackDisableWarn) {
        showDockToast('請先閱讀並勾選同意資料遺失風險警告後再儲存', 'warn');
        return;
      }
      const remindDays = remindDisabled
        ? undefined
        : Math.max(1, Number(document.getElementById('twDockPrefRemindDays')?.value) || 7);
      const remindChanges = remindDisabled
        ? undefined
        : Math.max(1, Number(document.getElementById('twDockPrefRemindChanges')?.value) || 10);
      try {
        const saved = v.saveBackupPrefs({ remindDays, remindChanges, remindDisabled, ackDisableWarn });
        refreshBackupModal();
        if (saved && saved.remindDisabled) {
          showDockToast('已停用逾期未備份提醒（仍保留自動同步權限失效提示）', 'warn');
        } else {
          const d = saved && saved.remindDays ? saved.remindDays : remindDays;
          const c = saved && saved.remindChanges ? saved.remindChanges : remindChanges;
          showDockToast(`已儲存提醒條件：超過 ${d} 天或累積 ${c} 筆異動`, 'success');
        }
      } catch (err) {
        showDockToast(`儲存失敗：${err.message}`, 'error');
      }
    });
    if (globalThis.TWStockVault && typeof globalThis.TWStockVault.onMetaChange === 'function') {
      globalThis.TWStockVault.onMetaChange(() => {
        if (!document.getElementById('twDockBackupModal')?.classList.contains('hidden')) {
          refreshBackupModal();
        }
      });
    }

    // 區塊 2：明文跨平台匯出
    document.getElementById('twDockExportScope')?.addEventListener('change', (e) => {
      const val = e.target.value;
      document.getElementById('twDockExportCodesWrap')?.classList.toggle('hidden', val !== 'codes');
      document.getElementById('twDockExportDateWrap')?.classList.toggle('hidden', val !== 'date');
    });
    document.getElementById('twDockBtnExportJson')?.addEventListener('click', () => {
      try {
        const res = exportVaultJsonBackup(readExportOpts());
        refreshBackupModal();
        showDockToast(`已匯出 JSON 備份（${res.stocksCount} 檔 / ${res.txCount} 筆，不含 API 金鑰）`, 'success');
      } catch (err) {
        showDockToast(`匯出失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnExportXlsx')?.addEventListener('click', () => {
      try {
        const res = exportVaultSpreadsheet('xlsx', readExportOpts());
        showDockToast(`已匯出 Excel 活頁簿（${res?.filename || '.xlsx'}，${res?.sheetCount ? `${res.sheetCount} 張工作表` : '含總覽與明細'}）`, 'success');
      } catch (err) {
        showDockToast(`匯出 Excel 失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnExportOds')?.addEventListener('click', () => {
      try {
        const res = exportVaultSpreadsheet('ods', readExportOpts());
        showDockToast(`已匯出 ODS 試算表（${res?.filename || '.ods'}，${res?.sheetCount ? `${res.sheetCount} 張工作表` : '跨 OS 通用'}）`, 'success');
      } catch (err) {
        showDockToast(`匯出 ODS 失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnExportMd')?.addEventListener('click', () => {
      try {
        const res = exportVaultMarkdownReport(readExportOpts());
        showDockToast(`已匯出 Markdown 報告（${res?.filename || '.md'}，純閱讀歸檔）`, 'success');
      } catch (err) {
        showDockToast(`匯出 Markdown 失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnExportCsv')?.addEventListener('click', () => {
      try {
        const res = exportVaultTransactionsCsv(readExportOpts());
        showDockToast(`已匯出交易明細 CSV（${res.txCount} 筆，UTF-8 BOM）`, 'success');
      } catch (err) {
        showDockToast(`匯出失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnExportNotesCsv')?.addEventListener('click', () => {
      try {
        const res = exportVaultNotesCsv(readExportOpts());
        showDockToast(`已匯出研究筆記 CSV（${res?.notesCount ?? 0} 筆，UTF-8 BOM）`, 'success');
      } catch (err) {
        showDockToast(`匯出研究筆記失敗：${err.message}`, 'error');
      }
    });

    // 區塊 3：還原備份
    document.getElementById('twDockInputRestoreJson')?.addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      try {
        const incoming = await parseIncomingRestoreFile(f);
        const diff = analyzeBackupRestoreDiff(incoming.kind === 'notes_import' ? incoming : (incoming.parsed || incoming));
        pendingRestoreObj = incoming;
        const diffEl = document.getElementById('twDockRestoreDiffText');
        const dupRow = document.getElementById('twDockDupModeRow');
        if (incoming.kind === 'notes_import') {
          if (dupRow) dupRow.classList.add('hidden');
          const curNotes = diff.current?.notes ?? 0;
          const curWl = diff.current?.watchlist ?? 0;
          const inNotes = diff.incoming?.notes ?? Object.keys(incoming.notes || {}).length;
          const inWl = diff.incoming?.watchlist ?? (Array.isArray(incoming.watchlist) ? incoming.watchlist.length : 0);
          const newNotes = diff.diff?.newNotes ?? inNotes;
          const existingNotes = diff.diff?.existingNotes ?? 0;
          const newWl = diff.diff?.newWatchlist ?? inWl;
          const existingWl = diff.diff?.existingWatchlist ?? 0;
          if (diffEl) {
            diffEl.innerHTML =
              `檔案：<strong>${escapeHtml(f.name)}</strong>（研究筆記／自選清單匯入）<br />` +
              `目前本機：${curNotes} 筆研究筆記 / ${curWl} 檔自選清單<br />` +
              `匯入檔含：${inNotes} 筆研究筆記 / ${inWl} 檔自選清單<br />` +
              `預估差異：<span class="text-emerald-400 font-semibold">新增 ${newNotes} 筆筆記</span>（既有 ${existingNotes} 筆將合併更新）、` +
              `<span class="text-emerald-400 font-semibold">新增 ${newWl} 檔自選</span>（既有 ${existingWl} 檔保留）`;
          }
        } else {
          if (dupRow) dupRow.classList.remove('hidden');
          if (diffEl) {
            diffEl.innerHTML =
              `檔案：<strong>${escapeHtml(f.name)}</strong>（完整 JSON 備份）<br />` +
              `目前帳上：${diff.current.stocks} 檔 / ${diff.current.tx} 筆交易 / ${diff.current.snapshots} 筆快照 / ${diff.current.notes} 筆筆記<br />` +
              `備份檔含：${diff.incoming.stocks} 檔 / ${diff.incoming.tx} 筆交易 / ${diff.incoming.snapshots} 筆快照 / ${diff.incoming.notes} 筆筆記<br />` +
              `預估差異：<span class="text-emerald-400 font-semibold">新增 ${diff.diff.newTx} 筆交易</span>、<span class="text-amber-400 font-semibold">重複 ${diff.diff.duplicateTx} 筆交易</span>（新標的 ${diff.diff.newStocks} 檔／既有 ${diff.diff.existingStocks} 檔）`;
          }
        }
        document.getElementById('twDockRestorePreview')?.classList.remove('hidden');
      } catch (err) {
        pendingRestoreObj = null;
        showDockToast(`讀取備份檔失敗：${err.message}`, 'error');
      }
      e.target.value = '';
    });
    document.getElementById('twDockBtnBackupBeforeRestore')?.addEventListener('click', () => {
      try {
        exportVaultJsonBackup({ scope: 'all' });
        showDockToast('已下載目前完整 JSON 備份（還原前安全備份）', 'success');
      } catch (err) {
        showDockToast(`備份失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnCancelRestore')?.addEventListener('click', () => {
      pendingRestoreObj = null;
      document.getElementById('twDockRestorePreview')?.classList.add('hidden');
    });
    document.getElementById('twDockBtnConfirmRestore')?.addEventListener('click', () => {
      if (!pendingRestoreObj) return;
      const isNotesImport = pendingRestoreObj.kind === 'notes_import';
      const dupMode = document.querySelector('input[name="twDockDupMode"]:checked')?.value || 'skip';
      try {
        const res = applyBackupRestore(pendingRestoreObj, dupMode);
        pendingRestoreObj = null;
        document.getElementById('twDockRestorePreview')?.classList.add('hidden');
        refreshBackupModal();
        const hooks = getPageHooks();
        if (typeof hooks.onPortfolioRestored === 'function') hooks.onPortfolioRestored(res);
        if (isNotesImport) {
          showDockToast(`已匯入研究筆記／自選清單（共 ${res.notesCount ?? 0} 筆筆記 / ${res.watchlistCount ?? 0} 檔自選）`, 'success');
        } else {
          showDockToast(`還原完成（共 ${res.stocksCount} 檔 / ${res.txCount} 筆交易）`, 'success');
        }
      } catch (err) {
        showDockToast(`還原失敗：${err.message}`, 'error');
      }
    });

    // 風格
    document.querySelectorAll('[data-style-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveUiPrefs({ theme: btn.dataset.styleTheme });
        refreshStyleModal();
      });
    });
    document.querySelectorAll('[data-style-color]').forEach((btn) => {
      btn.addEventListener('click', () => {
        saveUiPrefs({ colorScheme: btn.dataset.styleColor });
        refreshStyleModal();
      });
    });
    document.getElementById('twDockStyleDensity')?.addEventListener('change', (e) => {
      saveUiPrefs({ density: e.target.value });
      refreshStyleModal();
    });
    document.getElementById('twDockStyleFontScale')?.addEventListener('change', (e) => {
      saveUiPrefs({ fontScale: e.target.value });
      refreshStyleModal();
    });
    document.getElementById('twDockBtnResetStyle')?.addEventListener('click', () => {
      resetUiPrefs();
      refreshStyleModal();
      showDockToast('已恢復預設風格設定', 'info');
    });
    onUiPrefsChange(() => {
      if (!document.getElementById('twDockStyleModal')?.classList.contains('hidden')) {
        refreshStyleModal();
      }
    });

    // 清除與重置
    document.getElementById('twDockBtnBackupBeforeClear')?.addEventListener('click', () => {
      try {
        exportVaultJsonBackup({ scope: 'all' });
        showDockToast('已先下載完整 JSON 備份', 'success');
      } catch (err) {
        showDockToast(`備份失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnDoClear')?.addEventListener('click', () => {
      const scopes = {
        stocksAndTx: Boolean(document.getElementById('twDockChkClearStocks')?.checked),
        snapshots: Boolean(document.getElementById('twDockChkClearSnaps')?.checked),
        dayTrades: Boolean(document.getElementById('twDockChkClearDt')?.checked),
        loansAndFlows: Boolean(document.getElementById('twDockChkClearLoans')?.checked),
      };
      if (!Object.values(scopes).some(Boolean)) {
        showDockToast('請至少勾選一項要清除的紀錄', 'warn');
        return;
      }
      try {
        const hooks = getPageHooks();
        const cleared = typeof hooks.clearPortfolioHistory === 'function'
          ? hooks.clearPortfolioHistory(scopes)
          : clearVaultPortfolioHistory(scopes);
        refreshClearResetModal();
        showDockToast(`已清除：${(cleared || []).join('、')}`, 'success');
      } catch (err) {
        showDockToast(`清除失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockHardResetConfirm')?.addEventListener('input', (e) => {
      const ok = String(e.target.value || '').trim() === 'RESET';
      const btn = document.getElementById('twDockBtnHardReset');
      if (btn) btn.disabled = !ok;
    });
    document.getElementById('twDockBtnHardReset')?.addEventListener('click', async () => {
      const inp = document.getElementById('twDockHardResetConfirm');
      if (!inp || inp.value.trim() !== 'RESET') return;
      const v = globalThis.TWStockVault;
      closeAllModals();
      if (v && typeof v.hardResetAll === 'function') {
        await v.hardResetAll();
      }
      globalThis.location.href = `${rootPrefix}index.html`;
    });

    // 登出
    document.getElementById('twDockBtnBackupAndLogout')?.addEventListener('click', async () => {
      try {
        exportVaultJsonBackup({ scope: 'all' });
        showDockToast('已完成備份下載，正在執行登出／上鎖...', 'success');
        await executeLogoutChoice();
      } catch (err) {
        showDockToast(`備份失敗：${err.message}`, 'error');
      }
    });
    document.getElementById('twDockBtnConfirmLogout')?.addEventListener('click', executeLogoutChoice);
  }

  return {
    openBackupModal,
    openStyleModal,
    openClearResetModal,
    openLogoutModal,
    closeAllModals,
    showDockToast,
  };
}
