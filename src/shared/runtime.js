let globalErrorInstalled = false;
let pendingErrorPayload = null;

function canUseStorage(kind) {
  try {
    const store = globalThis[kind];
    if (!store) return false;
    const probeKey = '__twstock_probe__';
    store.setItem(probeKey, '1');
    store.removeItem(probeKey);
    return true;
  } catch (_) {
    return false;
  }
}

export function detectBrowserCapabilities() {
  return {
    hasWebCrypto: Boolean(globalThis.crypto && globalThis.crypto.subtle),
    hasIndexedDb: Boolean(globalThis.indexedDB),
    hasLocalStorage: canUseStorage('localStorage'),
    hasSessionStorage: canUseStorage('sessionStorage'),
    hasCompressionStream:
      typeof globalThis.CompressionStream === 'function' &&
      typeof globalThis.DecompressionStream === 'function',
    hasFileApi: typeof globalThis.showSaveFilePicker === 'function',
  };
}

function mountErrorBanner(message, detail = '') {
  if (typeof document === 'undefined' || !document.body) {
    pendingErrorPayload = { message, detail };
    return;
  }
  let el = document.getElementById('twGlobalErrorBanner');
  if (!el) {
    el = document.createElement('div');
    el.id = 'twGlobalErrorBanner';
    el.className = 'global-error-banner';
    el.setAttribute('role', 'alert');
    el.innerHTML =
      '<div class="global-error-content">' +
      '<div class="global-error-title">系統發生預期外例外</div>' +
      '<div id="twGlobalErrorMsg" class="global-error-msg"></div>' +
      '<div id="twGlobalErrorDetail" class="global-error-detail hidden"></div>' +
      '</div>' +
      '<div class="global-error-actions">' +
      '<button id="twGlobalErrorReload" type="button" class="global-error-btn global-error-btn-primary">重新整理頁面</button>' +
      '<button id="twGlobalErrorClose" type="button" class="global-error-btn">關閉</button>' +
      '</div>';
    document.body.appendChild(el);
    const reloadBtn = document.getElementById('twGlobalErrorReload');
    const closeBtn = document.getElementById('twGlobalErrorClose');
    if (reloadBtn) {
      reloadBtn.addEventListener('click', () => {
        try {
          globalThis.location.reload();
        } catch (_) {}
      });
    }
    if (closeBtn) {
      closeBtn.addEventListener('click', () => {
        el.classList.add('hidden');
      });
    }
  }
  const msgEl = document.getElementById('twGlobalErrorMsg');
  const detailEl = document.getElementById('twGlobalErrorDetail');
  if (msgEl) {
    msgEl.textContent = String(
      message || '頁面執行期間發生未預期的錯誤，建議重新整理頁面後再試一次。'
    );
  }
  if (detailEl) {
    const cleanDetail = String(detail || '').trim();
    if (cleanDetail) {
      detailEl.textContent = cleanDetail;
      detailEl.classList.remove('hidden');
    } else {
      detailEl.textContent = '';
      detailEl.classList.add('hidden');
    }
  }
  el.classList.remove('hidden');
}

export function showGlobalErrorBanner(message, detail = '') {
  mountErrorBanner(message, detail);
}

let frameGuardInstalled = false;

export function installFrameGuard() {
  if (frameGuardInstalled || typeof globalThis.window === 'undefined' || typeof document === 'undefined') return;
  let isFramed = false;
  try {
    isFramed = globalThis.window.top !== globalThis.window.self;
  } catch (_) {
    isFramed = true;
  }
  if (!isFramed) return;
  frameGuardInstalled = true;
  const mountGuard = () => {
    if (!document.body || document.getElementById('twFrameGuardOverlay')) return;
    const overlay = document.createElement('div');
    overlay.id = 'twFrameGuardOverlay';
    overlay.className = 'frame-guard-overlay';
    overlay.setAttribute('role', 'alertdialog');
    overlay.setAttribute('aria-modal', 'true');
    const href = String(globalThis.location?.href || '');
    const safeHref = /^https?:|^file:/i.test(href) ? href : '#';
    overlay.innerHTML =
      '<div class="frame-guard-card">' +
      '<div class="frame-guard-title">🛡 資安防護：禁止於外部框架內嵌執行</div>' +
      '<p class="frame-guard-desc">偵測到本頁面正被嵌入於 iframe 框架中。為避免點擊劫持（Clickjacking）風險，請於獨立分頁開啟使用。</p>' +
      `<a class="frame-guard-btn" href="${safeHref.replace(/"/g, '&quot;')}" target="_top" rel="noopener noreferrer">於獨立視窗開啟</a>` +
      '</div>';
    document.body.appendChild(overlay);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mountGuard, { once: true });
  } else {
    mountGuard();
  }
}

export function installGlobalErrorBanner() {
  installFrameGuard();
  if (globalErrorInstalled || typeof globalThis.addEventListener !== 'function') return;
  globalErrorInstalled = true;

  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        if (pendingErrorPayload) {
          const p = pendingErrorPayload;
          pendingErrorPayload = null;
          mountErrorBanner(p.message, p.detail);
        }
      },
      { once: true }
    );
  }

  globalThis.addEventListener('error', (ev) => {
    try {
      const target = ev && ev.target;
      // 忽略選用資源載入失敗（如不存在的 *.local.js 或 optional plugin bundle）
      if (target && target !== globalThis && target.tagName) return;
      const msg = ev && ev.message ? String(ev.message) : '';
      if (/ResizeObserver loop/i.test(msg)) return;
      if (!msg && !(ev && ev.error)) return;
      const loc =
        ev && ev.filename
          ? `${String(ev.filename).split('/').pop()}:${ev.lineno || 0}`
          : '';
      showGlobalErrorBanner(
        msg || (ev && ev.error && ev.error.message) || '發生未知頁面錯誤，請重新整理頁面。',
        loc
      );
    } catch (_) {}
  });

  globalThis.addEventListener('unhandledrejection', (ev) => {
    try {
      const reason = ev && ev.reason;
      const msg =
        reason && typeof reason === 'object' && reason.message
          ? String(reason.message)
          : String(reason || '');
      if (!msg || /ResizeObserver loop/i.test(msg)) return;
      showGlobalErrorBanner(`非同步作業發生異常：${msg}（建議重新整理頁面）`);
    } catch (_) {}
  });
}
