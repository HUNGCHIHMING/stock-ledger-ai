import {
  APP_VERSION_NUM,
  APP_REPO_OWNER,
  APP_REPO_NAME,
  APP_RELEASES_URL,
  APP_LATEST_RELEASE_API,
} from './version.js';
import { escapeHtml } from './format.js';

export const UPDATE_CACHE_KEY = 'tw_stock_update_check_v1';
export const UPDATE_CACHE_TTL_MS = 12 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_NOTES_LEN = 600;

function getDefaultStorage() {
  try {
    return globalThis.localStorage || null;
  } catch (_) {
    return null;
  }
}

export function parseSemVer(raw) {
  const s = String(raw || '').trim().replace(/^v/i, '');
  const m = s.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    prerelease: m[4] ? m[4].split('.') : [],
    raw: `${m[1]}.${m[2]}.${m[3]}${m[4] ? `-${m[4]}` : ''}`,
  };
}

export function compareSemVer(a, b) {
  const pa = typeof a === 'string' ? parseSemVer(a) : a;
  const pb = typeof b === 'string' ? parseSemVer(b) : b;
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;

  const preA = pa.prerelease || [];
  const preB = pb.prerelease || [];
  if (preA.length === 0 && preB.length === 0) return 0;
  if (preA.length === 0) return 1;
  if (preB.length === 0) return -1;

  const len = Math.max(preA.length, preB.length);
  for (let i = 0; i < len; i++) {
    const idA = preA[i];
    const idB = preB[i];
    if (idA === undefined) return -1;
    if (idB === undefined) return 1;
    const numA = /^\d+$/.test(idA);
    const numB = /^\d+$/.test(idB);
    if (numA && numB) {
      const nA = Number(idA);
      const nB = Number(idB);
      if (nA !== nB) return nA > nB ? 1 : -1;
    } else if (numA && !numB) {
      return -1;
    } else if (!numA && numB) {
      return 1;
    } else if (idA !== idB) {
      return idA > idB ? 1 : -1;
    }
  }
  return 0;
}

export function isAllowedReleaseUrl(url, owner = APP_REPO_OWNER, repo = APP_REPO_NAME) {
  if (typeof url !== 'string' || !url) return false;
  if (/[\s\u0000-\u001f\u007f]/.test(url)) return false;
  let parsed;
  try {
    parsed = new URL(url);
  } catch (_) {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname.toLowerCase() !== 'github.com') return false;
  if (parsed.username || parsed.password || parsed.port) return false;
  const decodedPath = (() => {
    try {
      return decodeURIComponent(parsed.pathname || '');
    } catch (_) {
      return '';
    }
  })();
  if (!decodedPath || decodedPath.includes('..') || decodedPath.includes('\\')) return false;
  const expectedPrefix = `/${String(owner || '').toLowerCase()}/${String(repo || '').toLowerCase()}/releases`;
  const lowerPath = decodedPath.toLowerCase();
  if (lowerPath === expectedPrefix || lowerPath.startsWith(`${expectedPrefix}/`)) {
    return true;
  }
  return false;
}

function sanitizeReleaseNotes(raw) {
  const txt = String(raw || '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!txt) return '';
  return txt.length > MAX_NOTES_LEN ? `${txt.slice(0, MAX_NOTES_LEN)}…` : txt;
}

export function pickReleaseZipAsset(assets, owner = APP_REPO_OWNER, repo = APP_REPO_NAME) {
  if (!Array.isArray(assets)) return null;
  const valid = assets.filter(
    (a) =>
      a &&
      typeof a.name === 'string' &&
      /\.zip$/i.test(a.name) &&
      typeof a.browser_download_url === 'string' &&
      isAllowedReleaseUrl(a.browser_download_url, owner, repo),
  );
  if (valid.length === 0) return null;
  const preferred = valid.find((a) => /^stock-ledger-ai-v.+\.zip$/i.test(a.name));
  const picked = preferred || valid[0];
  return {
    name: picked.name,
    downloadUrl: picked.browser_download_url,
    size: Number(picked.size) || 0,
  };
}

export function readUpdateCache(storage = getDefaultStorage()) {
  if (!storage || typeof storage.getItem !== 'function') return null;
  try {
    const raw = storage.getItem(UPDATE_CACHE_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return obj && typeof obj === 'object' ? obj : null;
  } catch (_) {
    return null;
  }
}

export function writeUpdateCache(data, storage = getDefaultStorage()) {
  if (!storage || typeof storage.setItem !== 'function') return;
  try {
    storage.setItem(UPDATE_CACHE_KEY, JSON.stringify(data));
  } catch (_) {}
}

export function isUpdateCacheFresh(cache, now = Date.now(), ttlMs = UPDATE_CACHE_TTL_MS) {
  if (!cache || typeof cache.checkedAt !== 'number') return false;
  return now - cache.checkedAt >= 0 && now - cache.checkedAt < ttlMs;
}

export function skipUpdateVersion(version, storage = getDefaultStorage()) {
  const pv = parseSemVer(version);
  if (!pv) return;
  const cur = readUpdateCache(storage) || {};
  writeUpdateCache({ ...cur, skippedVersion: pv.raw }, storage);
}

export function clearSkippedVersion(storage = getDefaultStorage()) {
  const cur = readUpdateCache(storage) || {};
  if ('skippedVersion' in cur) {
    const next = { ...cur };
    delete next.skippedVersion;
    writeUpdateCache(next, storage);
  }
}

async function safeParseResponseJson(res) {
  if (!res) return null;
  if (typeof res.json === 'function') {
    try {
      return await res.json();
    } catch (_) {
      return null;
    }
  }
  if (typeof res.text === 'function') {
    try {
      const txt = await res.text();
      return txt ? JSON.parse(txt) : null;
    } catch (_) {
      return null;
    }
  }
  return null;
}

function getHeaderValue(res, name) {
  try {
    if (res && res.headers && typeof res.headers.get === 'function') {
      return String(res.headers.get(name) || '').trim();
    }
  } catch (_) {}
  return '';
}

function buildResultFromCache(cache, currentVersion, owner, repo, fromCache = true) {
  const latestVersion = cache?.latestVersion ? String(cache.latestVersion) : '';
  const latestParsed = latestVersion ? parseSemVer(latestVersion) : null;
  const curParsed = parseSemVer(currentVersion);
  const hasUpdate = Boolean(latestParsed && curParsed && compareSemVer(latestParsed, curParsed) > 0);
  const skippedVersion = cache?.skippedVersion ? String(cache.skippedVersion) : '';
  const isSkipped = Boolean(hasUpdate && skippedVersion && latestParsed && compareSemVer(skippedVersion, latestParsed) === 0);
  const fallbackReleasesUrl = `https://github.com/${owner}/${repo}/releases`;
  const htmlUrl = isAllowedReleaseUrl(cache?.htmlUrl, owner, repo) ? cache.htmlUrl : fallbackReleasesUrl;
  const downloadUrl = isAllowedReleaseUrl(cache?.downloadUrl, owner, repo) ? cache.downloadUrl : '';

  return {
    status: latestParsed ? (hasUpdate ? 'update_available' : 'up_to_date') : (cache?.lastStatus || 'no_release'),
    hasUpdate,
    isSkipped,
    fromCache,
    currentVersion: curParsed ? curParsed.raw : String(currentVersion || ''),
    latestVersion: latestParsed ? latestParsed.raw : '',
    htmlUrl,
    downloadUrl,
    assetName: String(cache?.assetName || ''),
    publishedAt: String(cache?.publishedAt || ''),
    notes: String(cache?.notes || ''),
    skippedVersion,
    checkedAt: Number(cache?.checkedAt) || 0,
    etag: String(cache?.etag || ''),
    error: '',
  };
}

export async function checkForUpdates({
  force = false,
  fetchImpl = globalThis.fetch,
  storage = getDefaultStorage(),
  currentVersion = APP_VERSION_NUM,
  owner = APP_REPO_OWNER,
  repo = APP_REPO_NAME,
  apiUrl = APP_LATEST_RELEASE_API,
  now = Date.now(),
  ttlMs = UPDATE_CACHE_TTL_MS,
} = {}) {
  const repoKey = `${owner}/${repo}`;
  const rawCache = readUpdateCache(storage);
  const cache = rawCache && rawCache.repo === repoKey ? rawCache : null;
  const fallbackReleasesUrl = `https://github.com/${owner}/${repo}/releases`;

  if (globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive()) {
    return {
      status: 'up-to-date',
      hasUpdate: false,
      isSkipped: false,
      isDemo: true,
      fromCache: true,
      currentVersion: String(currentVersion || ''),
      latestVersion: String(currentVersion || ''),
      htmlUrl: fallbackReleasesUrl,
      downloadUrl: '',
      assetName: '',
      publishedAt: '',
      notes: '',
      skippedVersion: '',
      checkedAt: now,
      etag: '',
      error: '',
    };
  }

  if (!force && cache && isUpdateCacheFresh(cache, now, ttlMs)) {
    return buildResultFromCache(cache, currentVersion, owner, repo, true);
  }

  if (typeof fetchImpl !== 'function') {
    return {
      status: 'error',
      hasUpdate: false,
      isSkipped: false,
      fromCache: false,
      currentVersion: String(currentVersion || ''),
      latestVersion: cache?.latestVersion || '',
      htmlUrl: fallbackReleasesUrl,
      downloadUrl: '',
      assetName: '',
      publishedAt: '',
      notes: '',
      skippedVersion: cache?.skippedVersion || '',
      checkedAt: now,
      etag: cache?.etag || '',
      error: '此環境不支援網路請求（fetch）',
    };
  }

  const headers = { Accept: 'application/vnd.github+json' };
  if (cache?.etag) {
    headers['If-None-Match'] = cache.etag;
  }

  let timer = null;
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
  if (ctrl) {
    timer = setTimeout(() => {
      try {
        ctrl.abort();
      } catch (_) {}
    }, FETCH_TIMEOUT_MS);
  }

  try {
    const res = await fetchImpl(apiUrl, {
      method: 'GET',
      headers,
      cache: 'no-store',
      ...(ctrl ? { signal: ctrl.signal } : {}),
    });

    if (res && res.status === 304 && cache) {
      const updated = { ...cache, checkedAt: now };
      writeUpdateCache(updated, storage);
      return buildResultFromCache(updated, currentVersion, owner, repo, true);
    }

    if (res && res.status === 404) {
      const updated = {
        repo: repoKey,
        checkedAt: now,
        lastStatus: 'no_release',
        latestVersion: '',
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: '',
        assetName: '',
        publishedAt: '',
        notes: '',
        etag: '',
        ...(cache?.skippedVersion ? { skippedVersion: cache.skippedVersion } : {}),
      };
      writeUpdateCache(updated, storage);
      return buildResultFromCache(updated, currentVersion, owner, repo, false);
    }

    if (res && (res.status === 403 || res.status === 429)) {
      return {
        status: 'rate_limited',
        hasUpdate: false,
        isSkipped: false,
        fromCache: false,
        currentVersion: String(currentVersion || ''),
        latestVersion: cache?.latestVersion || '',
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: '',
        assetName: '',
        publishedAt: '',
        notes: '',
        skippedVersion: cache?.skippedVersion || '',
        checkedAt: cache?.checkedAt || 0,
        etag: cache?.etag || '',
        error: 'GitHub API 目前達到速率上限，請稍後再試或直接前往 Releases 頁面查看。',
      };
    }

    if (!res || !res.ok) {
      return {
        status: 'error',
        hasUpdate: false,
        isSkipped: false,
        fromCache: false,
        currentVersion: String(currentVersion || ''),
        latestVersion: cache?.latestVersion || '',
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: '',
        assetName: '',
        publishedAt: '',
        notes: '',
        skippedVersion: cache?.skippedVersion || '',
        checkedAt: cache?.checkedAt || 0,
        etag: cache?.etag || '',
        error: `無法連線至 GitHub Releases（HTTP ${res ? res.status : 'unknown'}）`,
      };
    }

    const payload = await safeParseResponseJson(res);
    const tagParsed = payload && typeof payload === 'object' ? parseSemVer(payload.tag_name) : null;
    if (!tagParsed) {
      return {
        status: 'no_release',
        hasUpdate: false,
        isSkipped: false,
        fromCache: false,
        currentVersion: String(currentVersion || ''),
        latestVersion: '',
        htmlUrl: fallbackReleasesUrl,
        downloadUrl: '',
        assetName: '',
        publishedAt: '',
        notes: '',
        skippedVersion: cache?.skippedVersion || '',
        checkedAt: now,
        etag: '',
        error: '',
      };
    }

    const htmlUrl = isAllowedReleaseUrl(payload.html_url, owner, repo)
      ? payload.html_url
      : fallbackReleasesUrl;
    const pickedAsset = pickReleaseZipAsset(payload.assets, owner, repo);
    const etag = getHeaderValue(res, 'etag') || cache?.etag || '';
    const updated = {
      repo: repoKey,
      checkedAt: now,
      lastStatus: 'ok',
      latestVersion: tagParsed.raw,
      htmlUrl,
      downloadUrl: pickedAsset ? pickedAsset.downloadUrl : '',
      assetName: pickedAsset ? pickedAsset.name : '',
      publishedAt: String(payload.published_at || ''),
      notes: sanitizeReleaseNotes(payload.body || ''),
      etag,
      ...(cache?.skippedVersion ? { skippedVersion: cache.skippedVersion } : {}),
    };
    writeUpdateCache(updated, storage);
    return buildResultFromCache(updated, currentVersion, owner, repo, false);
  } catch (err) {
    return {
      status: 'error',
      hasUpdate: false,
      isSkipped: false,
      fromCache: false,
      currentVersion: String(currentVersion || ''),
      latestVersion: cache?.latestVersion || '',
      htmlUrl: fallbackReleasesUrl,
      downloadUrl: '',
      assetName: '',
      publishedAt: '',
      notes: '',
      skippedVersion: cache?.skippedVersion || '',
      checkedAt: cache?.checkedAt || 0,
      etag: cache?.etag || '',
      error: err && err.name === 'AbortError' ? '檢查更新逾時，請稍後再試。' : '目前無法連線至 GitHub，已略過版本檢查。',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function formatCheckTime(ts) {
  if (!ts) return '尚未檢查';
  try {
    return new Date(ts).toLocaleString('zh-TW');
  } catch (_) {
    return '尚未檢查';
  }
}

function buildUpdateModalHtml() {
  return `
    <div id="twDockUpdateModal" class="hidden fixed inset-0 z-[1140] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="twUpdateModalTitle">
      <div class="dock-modal-panel dock-modal-sm">
        <div class="dock-modal-header">
          <div>
            <h3 id="twUpdateModalTitle" class="dock-modal-title">🔄 檢查新版與安全手動更新</h3>
            <p class="dock-modal-sub">唯讀查詢 GitHub Releases 公開版本號；絕不自動覆寫本機程式檔。</p>
          </div>
          <button type="button" id="twUpdateBtnCloseX" class="dock-close-btn" aria-label="關閉">×</button>
        </div>
        <div class="dock-modal-body space-y-3">
          <div id="twUpdateStatusSummary" class="dock-info-grid"></div>
          <div id="twUpdateStatusMsg" class="dock-inline-msg hidden"></div>
          <div id="twUpdateNotesWrap" class="hidden tw-update-notes-box">
            <div class="dock-info-label" style="margin-bottom: 4px;">版本更新摘要（純文字）</div>
            <pre id="twUpdateNotesText" class="tw-update-notes-pre"></pre>
          </div>
          <div class="tw-update-steps">
            <div class="tw-update-step-card">
              <div class="tw-update-step-head">步驟 ①：先下載加密備份（強烈建議）</div>
              <p class="tw-update-step-desc">更新前先匯出完整 <code>.vault.enc</code>，即使更換資料夾也能以主密碼無損還原。</p>
              <button id="twUpdateBtnBackup" type="button" class="dock-btn dock-btn-secondary">⬇ 下載 .vault.enc 加密備份</button>
            </div>
            <div class="tw-update-step-card">
              <div class="tw-update-step-head">步驟 ②：手動下載新版 ZIP 並覆蓋原資料夾</div>
              <p class="tw-update-step-desc">解壓新版 ZIP 後，打開內層 <code>stock-ledger-ai/</code> 資料夾，將<strong>裡面的全部檔案與子資料夾</strong>全選貼上覆蓋至原資料夾（避免多出一層 <code>stock-ledger-ai/stock-ledger-ai/</code>），以維持本機金庫路徑（<code>nsId</code>）不變；可對照 <code>checksums.txt</code> 驗證 SHA-256。</p>
              <div class="flex flex-wrap items-center gap-2">
                <a id="twUpdateLinkDownload" href="${escapeHtml(APP_RELEASES_URL)}" target="_blank" rel="noopener noreferrer" class="dock-btn dock-btn-primary">⬇ 前往下載新版</a>
                <a id="twUpdateLinkReleases" href="${escapeHtml(APP_RELEASES_URL)}" target="_blank" rel="noopener noreferrer" class="dock-btn dock-btn-ghost">查看 Releases / SHA-256 ↗</a>
              </div>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800 dock-divider">
            <div class="flex items-center gap-2">
              <button id="twUpdateBtnRecheck" type="button" class="dock-btn dock-btn-secondary">🔄 立即重新檢查</button>
              <button id="twUpdateBtnSkip" type="button" class="dock-btn dock-btn-ghost hidden">略過此版本</button>
            </div>
            <button id="twUpdateBtnClose" type="button" class="dock-btn dock-btn-ghost">關閉</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function createUpdateController({ onBackupClick, showToast } = {}) {
  let modalMounted = false;
  let toastEl = null;
  let latestResult = null;
  let checking = false;

  function dismissToast() {
    if (toastEl) {
      toastEl.remove();
      toastEl = null;
    }
  }

  function showUpdateToast(res) {
    if (typeof document === 'undefined' || !document.body || !res || !res.hasUpdate || res.isSkipped) return;
    dismissToast();
    const el = document.createElement('div');
    el.id = 'twUpdateBanner';
    el.className = 'tw-update-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="tw-update-toast-text">
        <strong>發現新版本 v${escapeHtml(res.latestVersion)}</strong>
        <span>目前為 v${escapeHtml(res.currentVersion)}（純唯讀通知，不自動覆寫本機檔案）</span>
      </div>
      <div class="tw-update-toast-actions">
        <button id="twUpdateToastOpen" type="button" class="dock-btn dock-btn-primary">查看更新</button>
        <button id="twUpdateToastSkip" type="button" class="dock-btn dock-btn-ghost">略過</button>
        <button id="twUpdateToastClose" type="button" class="dock-close-btn" aria-label="關閉">×</button>
      </div>
    `;
    document.body.appendChild(el);
    toastEl = el;

    el.querySelector('#twUpdateToastOpen')?.addEventListener('click', () => {
      dismissToast();
      openUpdateModal({ forceCheck: false });
    });
    el.querySelector('#twUpdateToastSkip')?.addEventListener('click', () => {
      skipUpdateVersion(res.latestVersion);
      if (latestResult) latestResult = { ...latestResult, isSkipped: true };
      dismissToast();
      if (typeof showToast === 'function') showToast(`已略過 v${res.latestVersion} 更新通知`, 'info');
    });
    el.querySelector('#twUpdateToastClose')?.addEventListener('click', dismissToast);
  }

  function ensureModalMounted() {
    if (modalMounted || typeof document === 'undefined' || !document.body) return;
    modalMounted = true;
    const wrap = document.createElement('div');
    wrap.id = 'twUpdateModalRoot';
    wrap.innerHTML = buildUpdateModalHtml();
    document.body.appendChild(wrap);

    const close = () => closeUpdateModal();
    document.getElementById('twUpdateBtnClose')?.addEventListener('click', close);
    document.getElementById('twUpdateBtnCloseX')?.addEventListener('click', close);
    document.getElementById('twDockUpdateModal')?.addEventListener('click', (e) => {
      if (e.target && e.target.id === 'twDockUpdateModal') close();
    });
    document.getElementById('twUpdateBtnRecheck')?.addEventListener('click', () => {
      runCheck({ force: true, openUi: true });
    });
    document.getElementById('twUpdateBtnSkip')?.addEventListener('click', () => {
      if (latestResult?.latestVersion) {
        skipUpdateVersion(latestResult.latestVersion);
        latestResult = { ...latestResult, isSkipped: true };
        renderModalState(latestResult);
        dismissToast();
        if (typeof showToast === 'function') showToast(`已略過 v${latestResult.latestVersion} 更新通知`, 'info');
      }
    });
    document.getElementById('twUpdateBtnBackup')?.addEventListener('click', async () => {
      if (typeof onBackupClick === 'function') {
        await onBackupClick();
        return;
      }
      const v = globalThis.TWStockVault;
      if (!v || !v.isUnlocked?.() || typeof v.exportEncryptedBackup !== 'function') {
        if (typeof showToast === 'function') showToast('請先解鎖金庫後再下載 .vault.enc 備份', 'warn');
        return;
      }
      await v.exportEncryptedBackup();
      if (typeof showToast === 'function') showToast('已匯出 .vault.enc 加密備份', 'success');
    });
  }

  function renderModalState(res, isLoading = false) {
    ensureModalMounted();
    const summaryEl = document.getElementById('twUpdateStatusSummary');
    const msgEl = document.getElementById('twUpdateStatusMsg');
    const notesWrap = document.getElementById('twUpdateNotesWrap');
    const notesText = document.getElementById('twUpdateNotesText');
    const linkDownload = document.getElementById('twUpdateLinkDownload');
    const linkReleases = document.getElementById('twUpdateLinkReleases');
    const skipBtn = document.getElementById('twUpdateBtnSkip');
    const recheckBtn = document.getElementById('twUpdateBtnRecheck');

    if (recheckBtn) recheckBtn.disabled = Boolean(isLoading);

    const latestLabel = isLoading
      ? '查詢中…'
      : res?.latestVersion
        ? `v${res.latestVersion}`
        : '尚無正式 Release';

    if (summaryEl) {
      summaryEl.innerHTML = `
        <div class="dock-info-cell">
          <div class="dock-info-label">目前版本</div>
          <div class="dock-info-val font-mono">v${escapeHtml(APP_VERSION_NUM)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">GitHub 最新版</div>
          <div class="dock-info-val font-mono ${res?.hasUpdate ? 'text-sky-400' : ''}">${escapeHtml(latestLabel)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">目標 Repo</div>
          <div class="dock-info-val font-mono">${escapeHtml(APP_REPO_NAME)}</div>
        </div>
        <div class="dock-info-cell">
          <div class="dock-info-label">上次檢查時間</div>
          <div class="dock-info-val">${escapeHtml(formatCheckTime(res?.checkedAt))}</div>
        </div>
      `;
    }

    if (msgEl) {
      if (isLoading) {
        msgEl.className = 'dock-inline-msg is-ok';
        msgEl.textContent = '正在向 GitHub Releases API 唯讀查詢最新公開版本…';
      } else if (!res) {
        msgEl.classList.add('hidden');
      } else if (res.status === 'update_available') {
        msgEl.className = 'dock-inline-msg is-ok';
        msgEl.textContent = `發現新版本 v${res.latestVersion}！請依下方兩步驟手動安全更新。`;
      } else if (res.status === 'up_to_date') {
        msgEl.className = 'dock-inline-msg is-ok';
        msgEl.textContent = '目前已經是最新版本。';
      } else if (res.status === 'no_release') {
        msgEl.className = 'dock-inline-msg is-warn';
        msgEl.textContent = '目前目標 Repo 尚未發佈正式 Release（收到 404）。';
      } else {
        msgEl.className = 'dock-inline-msg is-warn';
        msgEl.textContent = res.error || '目前無法取得版本資訊，請稍後再試。';
      }
    }

    if (notesWrap && notesText) {
      if (!isLoading && res?.notes) {
        notesWrap.classList.remove('hidden');
        notesText.textContent = res.notes;
      } else {
        notesWrap.classList.add('hidden');
        notesText.textContent = '';
      }
    }

    const safeReleasesUrl = isAllowedReleaseUrl(res?.htmlUrl) ? res.htmlUrl : APP_RELEASES_URL;
    const safeDownloadUrl = isAllowedReleaseUrl(res?.downloadUrl) ? res.downloadUrl : safeReleasesUrl;
    if (linkDownload) {
      linkDownload.setAttribute('href', safeDownloadUrl);
      linkDownload.textContent = res?.downloadUrl
        ? `⬇ 下載 ${res.assetName || '新版 ZIP'}`
        : '⬇ 前往下載新版';
    }
    if (linkReleases) {
      linkReleases.setAttribute('href', safeReleasesUrl);
    }

    if (skipBtn) {
      skipBtn.classList.toggle('hidden', !(!isLoading && res?.hasUpdate && !res?.isSkipped));
    }
  }

  async function runCheck({ force = false, openUi = false } = {}) {
    if (checking) return latestResult;
    checking = true;
    if (openUi) renderModalState(latestResult, true);
    try {
      const res = await checkForUpdates({ force });
      latestResult = res;
      if (openUi) {
        renderModalState(res, false);
      } else if (res && res.hasUpdate && !res.isSkipped) {
        showUpdateToast(res);
      }
      return res;
    } finally {
      checking = false;
    }
  }

  function openUpdateModal({ forceCheck = true } = {}) {
    ensureModalMounted();
    document.getElementById('twDockUpdateModal')?.classList.remove('hidden');
    if (forceCheck) {
      runCheck({ force: true, openUi: true });
    } else if (latestResult) {
      renderModalState(latestResult, false);
    } else {
      runCheck({ force: false, openUi: true });
    }
  }

  function closeUpdateModal() {
    document.getElementById('twDockUpdateModal')?.classList.add('hidden');
  }

  function startAutoCheck() {
    if (typeof window === 'undefined') return;
    setTimeout(() => {
      runCheck({ force: false, openUi: false });
    }, 1800);
  }

  return {
    startAutoCheck,
    openUpdateModal,
    closeUpdateModal,
    checkNow: (force = true) => runCheck({ force, openUi: false }),
  };
}
