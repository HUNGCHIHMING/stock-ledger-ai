export const UI_PREFS_STORAGE_KEY = 'tw_stock_ui_prefs_v1';

export const DEFAULT_UI_PREFS = Object.freeze({
  theme: 'dark',
  colorScheme: 'tw',
  density: 'comfortable',
  fontScale: 'md',
});

const VALID_THEMES = new Set(['dark', 'light']);
const VALID_COLOR_SCHEMES = new Set(['tw', 'intl']);
const VALID_DENSITIES = new Set(['compact', 'comfortable', 'spacious']);
const VALID_FONT_SCALES = new Set(['sm', 'md', 'lg']);

function normalizeUiPrefs(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    theme: VALID_THEMES.has(src.theme) ? src.theme : DEFAULT_UI_PREFS.theme,
    colorScheme: VALID_COLOR_SCHEMES.has(src.colorScheme)
      ? src.colorScheme
      : DEFAULT_UI_PREFS.colorScheme,
    density: VALID_DENSITIES.has(src.density)
      ? src.density
      : DEFAULT_UI_PREFS.density,
    fontScale: VALID_FONT_SCALES.has(src.fontScale)
      ? src.fontScale
      : DEFAULT_UI_PREFS.fontScale,
  };
}

function getPrefsStorage() {
  const demo = globalThis.TWStockDemo;
  if (demo && typeof demo.isActive === 'function' && demo.isActive()) {
    return {
      storage: globalThis.sessionStorage,
      key: demo.DEMO_UI_PREFS_KEY || 'twstock_demo_ui_prefs_v1',
    };
  }
  return {
    storage: globalThis.localStorage,
    key: UI_PREFS_STORAGE_KEY,
  };
}

export function getUiPrefs() {
  try {
    const { storage, key } = getPrefsStorage();
    if (!storage) return { ...DEFAULT_UI_PREFS };
    const raw = storage.getItem(key);
    if (!raw) return { ...DEFAULT_UI_PREFS };
    return normalizeUiPrefs(JSON.parse(raw));
  } catch (_) {
    return { ...DEFAULT_UI_PREFS };
  }
}

export function applyUiPrefsToDocument(prefs) {
  const normalized = normalizeUiPrefs(prefs);
  if (typeof document !== 'undefined' && document.documentElement) {
    const root = document.documentElement;
    root.classList.toggle('dark', normalized.theme === 'dark');
    root.dataset.theme = normalized.theme;
    root.dataset.colorScheme = normalized.colorScheme;
    root.dataset.density = normalized.density;
    root.dataset.fontScale = normalized.fontScale;
  }
  return normalized;
}

function emitUiPrefsChange(prefs) {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(
        new CustomEvent('twstock-ui-prefs-change', { detail: { ...prefs } }),
      );
    }
  } catch (_) {}
}

export function saveUiPrefs(patch) {
  const current = getUiPrefs();
  const next = normalizeUiPrefs({ ...current, ...(patch || {}) });
  try {
    const { storage, key } = getPrefsStorage();
    if (storage) {
      storage.setItem(key, JSON.stringify(next));
    }
  } catch (_) {}
  applyUiPrefsToDocument(next);
  emitUiPrefsChange(next);
  return next;
}

export function resetUiPrefs() {
  const next = { ...DEFAULT_UI_PREFS };
  try {
    const { storage, key } = getPrefsStorage();
    if (storage) {
      storage.setItem(key, JSON.stringify(next));
    }
  } catch (_) {}
  applyUiPrefsToDocument(next);
  emitUiPrefsChange(next);
  return next;
}

export function getRiseFallColors(prefs) {
  const p = normalizeUiPrefs(prefs || getUiPrefs());
  const isDark = p.theme === 'dark';
  const twRise = isDark ? '#f43f5e' : '#e11d48';
  const twFall = isDark ? '#10b981' : '#059669';
  const twRiseAlpha = isDark ? 'rgba(244,63,94,0.65)' : 'rgba(225,29,72,0.58)';
  const twFallAlpha = isDark ? 'rgba(16,185,129,0.65)' : 'rgba(5,150,105,0.58)';
  if (p.colorScheme === 'intl') {
    return {
      rise: twFall,
      fall: twRise,
      riseAlpha: twFallAlpha,
      fallAlpha: twRiseAlpha,
      riseLabel: '綠漲',
      fallLabel: '紅跌',
    };
  }
  return {
    rise: twRise,
    fall: twFall,
    riseAlpha: twRiseAlpha,
    fallAlpha: twFallAlpha,
    riseLabel: '紅漲',
    fallLabel: '綠跌',
  };
}

let storageSyncBound = false;

export function onUiPrefsChange(fn) {
  if (typeof fn !== 'function' || typeof window === 'undefined') return () => {};
  const handler = (ev) => {
    const next = ev && ev.detail ? normalizeUiPrefs(ev.detail) : getUiPrefs();
    fn(next);
  };
  window.addEventListener('twstock-ui-prefs-change', handler);

  if (!storageSyncBound) {
    storageSyncBound = true;
    window.addEventListener('storage', (ev) => {
      if (ev && ev.key === UI_PREFS_STORAGE_KEY) {
        const next = getUiPrefs();
        applyUiPrefsToDocument(next);
        emitUiPrefsChange(next);
      }
    });
  }

  return () => {
    window.removeEventListener('twstock-ui-prefs-change', handler);
  };
}
