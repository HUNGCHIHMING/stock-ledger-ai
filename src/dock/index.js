import { escapeHtml, sanitizeSafeHref } from '../shared/format.js';
import { getUiPrefs, applyUiPrefsToDocument, onUiPrefsChange } from '../shared/ui_prefs.js';
import { createSharedKeyModal } from '../shared/key_settings_modal.js';
import { createUpdateController } from '../shared/updater.js';
import { getDockIconSvg } from './icons.js';
import { createSettingsModals } from './settings_modals.js';

function detectRootPrefix() {
  if (typeof document === 'undefined') return '';
  const meta = document.querySelector('meta[name="twstock-vault-root"]');
  const val = meta ? String(meta.getAttribute('content') || '').trim() : '';
  if (!val) return '';
  return val.endsWith('/') ? val : `${val}/`;
}

function resolveHrefWithRoot(href, rootPrefix) {
  const raw = String(href || '').trim();
  if (!raw || /^(?:https?:|mailto:|#)/i.test(raw)) return raw;
  if (raw.startsWith('../') || raw.startsWith('./') || raw.startsWith('/')) return raw;
  return `${rootPrefix}${raw}`;
}

function getCurrentPathNorm() {
  try {
    return String(globalThis.location.pathname || '').replace(/\\/g, '/').toLowerCase();
  } catch (_) {
    return '';
  }
}

const SETTINGS_MENU_ITEMS = [
  { key: 'backup', label: '備份 / 匯出', icon: 'backup', danger: false },
  { key: 'vault', label: '資安金庫', icon: 'vault', danger: false },
  { key: 'ai', label: '金鑰與 AI 設定', icon: 'key', danger: false },
  { key: 'style', label: '風格', icon: 'palette', danger: false },
  { key: 'update', label: '檢查更新', icon: 'update', danger: false },
  { key: 'reset', label: '清除與重置', icon: 'trash', danger: false },
  { type: 'divider' },
  { key: 'logout', label: '登出', icon: 'logout', danger: true },
];

function createFloatingDock() {
  const rootPrefix = detectRootPrefix();
  let pageHooks = {};
  let submenuOpen = false;
  let closeTimer = null;
  let resizeObserver = null;
  let activeDockKey = '';
  let dockNavEl = null;
  let dockIndicatorEl = null;
  let submenuEl = null;
  let settingsBtnEl = null;
  let keyModalCtrl = null;
  let modalsCtrl = null;
  let updateCtrl = null;
  let dockItemsList = [];

  function getPageHooks() {
    return pageHooks;
  }

  function ensureModals() {
    if (!modalsCtrl) {
      modalsCtrl = createSettingsModals({ rootPrefix, getPageHooks });
    }
    if (!updateCtrl) {
      updateCtrl = createUpdateController({
        showToast: modalsCtrl.showDockToast,
      });
    }
    if (!keyModalCtrl) {
      keyModalCtrl = createSharedKeyModal({
        updateKeyStatusDot: () => {
          if (typeof pageHooks.updateKeyStatusDot === 'function') pageHooks.updateKeyStatusDot();
        },
        refreshActiveAiView: () => {
          if (typeof pageHooks.onAiConfigSaved === 'function') pageHooks.onAiConfigSaved();
        },
        showToast: modalsCtrl.showDockToast,
      });
    }
  }

  function buildDockItems() {
    const curPath = getCurrentPathNorm();
    const core = [
      {
        id: 'home',
        label: '首頁',
        href: `${rootPrefix}index.html`,
        icon: 'home',
        active: curPath.endsWith('/index.html') || curPath === '/',
      },
      {
        id: 'portfolio',
        label: '持股帳務總管',
        href: `${rootPrefix}stock.html`,
        icon: 'portfolio',
        active: curPath.endsWith('/stock.html'),
      },
      {
        id: 'analysis',
        label: 'AI看盤分析',
        href: `${rootPrefix}analysis.html`,
        icon: 'analysis',
        active: curPath.endsWith('/analysis.html'),
      },
    ];

    const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
    const pluginItems =
      reg && typeof reg.getRegistered === 'function'
        ? (reg.getRegistered('dockItems') || []).filter((item) => item && item.href)
        : [];

    const mappedPlugins = pluginItems
      .map((item) => {
        const resolved = resolveHrefWithRoot(item.href, rootPrefix);
        const safe = sanitizeSafeHref(resolved);
        if (!safe.href) return null;
        const matchHint = String(item.matchPath || item.href || '').toLowerCase();
        return {
          id: item.id,
          label: item.label || item.id,
          href: safe.href,
          isExternal: safe.isExternal,
          icon: item.icon || 'radar',
          active: !safe.isExternal && Boolean(matchHint && curPath.endsWith(matchHint.replace(/^\.\.\//, '/').replace(/^\/?/, '/'))),
        };
      })
      .filter(Boolean);

    const settingsItem = {
      id: 'settings',
      label: '設定',
      icon: 'settings',
      isSettings: true,
      active: false,
    };

    const list = [...core, ...mappedPlugins, settingsItem];
    const foundActive = list.find((i) => i.active);
    activeDockKey = foundActive ? foundActive.id : 'portfolio';
    return list;
  }

  function syncDockHeightVar() {
    if (!dockNavEl || typeof document === 'undefined') return;
    const rect = dockNavEl.getBoundingClientRect();
    if (rect.height > 0) {
      document.documentElement.style.setProperty('--dock-height', `${Math.ceil(rect.height)}px`);
    }
  }

  function positionIndicator(targetEl) {
    if (!dockIndicatorEl || !dockNavEl) return;
    const el = targetEl || dockNavEl.querySelector('.dock-item.is-active') || dockNavEl.querySelector('.dock-item');
    if (!el) return;
    const left = el.offsetLeft;
    const width = el.offsetWidth;
    if (width <= 0) return;
    dockIndicatorEl.style.width = `${width}px`;
    dockIndicatorEl.style.transform = `translateX(${left}px)`;
    dockIndicatorEl.classList.add('is-ready');
  }

  function positionSubmenu() {
    if (!submenuEl || !settingsBtnEl || !dockNavEl) return;
    const btnRect = settingsBtnEl.getBoundingClientRect();
    const dockRect = dockNavEl.getBoundingClientRect();
    const menuWidth = submenuEl.offsetWidth || 260;
    let left = btnRect.left + btnRect.width / 2 - menuWidth / 2;
    const minLeft = 12;
    const maxLeft = Math.max(minLeft, window.innerWidth - menuWidth - 12);
    left = Math.min(Math.max(left, minLeft), maxLeft);
    const bottom = Math.max(12, window.innerHeight - dockRect.top + 10);
    submenuEl.style.left = `${Math.round(left)}px`;
    submenuEl.style.bottom = `${Math.round(bottom)}px`;
  }

  function cancelCloseTimer() {
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
  }

  function scheduleCloseSubmenu() {
    cancelCloseTimer();
    closeTimer = setTimeout(() => {
      closeSubmenu();
    }, 120);
  }

  function openSubmenu() {
    cancelCloseTimer();
    if (!submenuEl || !settingsBtnEl) return;
    submenuOpen = true;
    submenuEl.classList.remove('hidden');
    settingsBtnEl.setAttribute('aria-expanded', 'true');
    settingsBtnEl.classList.add('is-menu-open');
    positionSubmenu();
    positionIndicator(settingsBtnEl);
  }

  function closeSubmenu() {
    cancelCloseTimer();
    submenuOpen = false;
    if (submenuEl) submenuEl.classList.add('hidden');
    if (settingsBtnEl) {
      settingsBtnEl.setAttribute('aria-expanded', 'false');
      settingsBtnEl.classList.remove('is-menu-open');
    }
    positionIndicator();
  }

  function closeAllOpenModals() {
    if (modalsCtrl) modalsCtrl.closeAllModals();
    if (updateCtrl) updateCtrl.closeUpdateModal();
    document.getElementById('keyConfigModal')?.classList.add('hidden');
    globalThis.TWStockVault?.closeManagerModal?.();
  }

  function openSettings(actionKey) {
    closeSubmenu();
    ensureModals();
    closeAllOpenModals();
    if (actionKey === 'backup') {
      modalsCtrl.openBackupModal();
    } else if (actionKey === 'vault') {
      globalThis.TWStockVault?.openManagerModal();
    } else if (actionKey === 'ai') {
      keyModalCtrl.openKeyConfigModal();
    } else if (actionKey === 'style') {
      modalsCtrl.openStyleModal();
    } else if (actionKey === 'update') {
      updateCtrl.openUpdateModal({ forceCheck: true });
    } else if (actionKey === 'reset') {
      modalsCtrl.openClearResetModal();
    } else if (actionKey === 'logout') {
      modalsCtrl.openLogoutModal();
    }
  }

  function renderDock() {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.classList.add('has-floating-dock');

    dockItemsList = buildDockItems();
    const existingDock = document.getElementById('twFloatingDock');
    if (existingDock) existingDock.remove();
    const existingMenu = document.getElementById('twDockSettingsMenu');
    if (existingMenu) existingMenu.remove();

    dockNavEl = document.createElement('nav');
    dockNavEl.id = 'twFloatingDock';
    dockNavEl.className = 'floating-dock';
    dockNavEl.setAttribute('aria-label', '主導覽列');

    const itemsHtml = dockItemsList
      .map((item, idx) => {
        const iconHtml = getDockIconSvg(item.icon);
        const activeCls = item.active ? ' is-active' : '';
        const shortcutHint = `Alt+${idx + 1}`;
        if (item.isSettings) {
          return `<button type="button" id="twDockBtnSettings" class="dock-item${activeCls}" data-dock-key="${escapeHtml(item.id)}" aria-haspopup="menu" aria-expanded="false" title="${escapeHtml(item.label)} (${shortcutHint})">${iconHtml}<span class="dock-item-label">${escapeHtml(item.label)}</span></button>`;
        }
        const safe = sanitizeSafeHref(item.href);
        if (!safe.href) return '';
        const linkAttrs = safe.isExternal
          ? 'target="_blank" rel="noopener noreferrer"'
          : 'rel="opener"';
        return `<a href="${escapeHtml(safe.href)}" ${linkAttrs} class="dock-item${activeCls}" data-dock-key="${escapeHtml(item.id)}" title="${escapeHtml(item.label)} (${shortcutHint})">${iconHtml}<span class="dock-item-label">${escapeHtml(item.label)}</span></a>`;
      })
      .join('');

    dockNavEl.innerHTML = `<span class="dock-indicator" aria-hidden="true"></span>${itemsHtml}`;

    submenuEl = document.createElement('div');
    submenuEl.id = 'twDockSettingsMenu';
    submenuEl.className = 'dock-submenu hidden';
    submenuEl.setAttribute('role', 'menu');
    submenuEl.innerHTML =
      '<div class="dock-submenu-bridge" aria-hidden="true"></div>' +
      '<div class="dock-submenu-panel">' +
      SETTINGS_MENU_ITEMS.map((entry) => {
        if (entry.type === 'divider') {
          return '<div class="dock-submenu-divider" role="separator"></div>';
        }
        const dangerCls = entry.danger ? ' is-danger' : '';
        return `<button type="button" role="menuitem" class="dock-submenu-item${dangerCls}" data-dock-settings-action="${escapeHtml(entry.key)}">${getDockIconSvg(entry.icon, 'dock-submenu-icon')}<span>${escapeHtml(entry.label)}</span></button>`;
      }).join('') +
      '</div>';

    document.body.appendChild(dockNavEl);
    document.body.appendChild(submenuEl);

    dockIndicatorEl = dockNavEl.querySelector('.dock-indicator');
    settingsBtnEl = dockNavEl.querySelector('#twDockBtnSettings');

    bindDockEvents();
    observeDockSizes();
    syncDockHeightVar();
    requestAnimationFrame(() => {
      syncDockHeightVar();
      positionIndicator();
    });
  }

  function observeDockSizes() {
    if (resizeObserver) {
      resizeObserver.disconnect();
      resizeObserver = null;
    }
    if (typeof ResizeObserver === 'function' && dockNavEl) {
      resizeObserver = new ResizeObserver(() => {
        syncDockHeightVar();
        positionIndicator(submenuOpen ? settingsBtnEl : undefined);
        if (submenuOpen) positionSubmenu();
      });
      resizeObserver.observe(dockNavEl);
      dockNavEl.querySelectorAll('.dock-item').forEach((el) => resizeObserver.observe(el));
    }
  }

  function bindDockEvents() {
    const items = dockNavEl.querySelectorAll('.dock-item');
    items.forEach((el) => {
      el.addEventListener('mouseenter', () => {
        if (el === settingsBtnEl) {
          openSubmenu();
        } else {
          positionIndicator(el);
        }
      });
      el.addEventListener('focus', () => {
        positionIndicator(el);
      });
    });

    dockNavEl.addEventListener('mouseleave', () => {
      if (submenuOpen) {
        scheduleCloseSubmenu();
      } else {
        positionIndicator();
      }
    });

    if (settingsBtnEl) {
      settingsBtnEl.addEventListener('click', (e) => {
        e.stopPropagation();
        if (submenuOpen) closeSubmenu();
        else openSubmenu();
      });
    }

    submenuEl.addEventListener('mouseenter', cancelCloseTimer);
    submenuEl.addEventListener('mouseleave', scheduleCloseSubmenu);
    submenuEl.querySelectorAll('[data-dock-settings-action]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        openSettings(btn.dataset.dockSettingsAction);
      });
    });

    // Roving tabindex arrow keys only when focus is inside Dock
    dockNavEl.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const list = Array.from(dockNavEl.querySelectorAll('.dock-item'));
      const curIdx = list.indexOf(document.activeElement);
      if (curIdx < 0) return;
      e.preventDefault();
      const nextIdx = e.key === 'ArrowRight'
        ? (curIdx + 1) % list.length
        : (curIdx - 1 + list.length) % list.length;
      list[nextIdx].focus();
    });
  }

  function bindGlobalListeners() {
    document.addEventListener('click', (e) => {
      if (!submenuOpen) return;
      if (submenuEl && submenuEl.contains(e.target)) return;
      if (settingsBtnEl && settingsBtnEl.contains(e.target)) return;
      closeSubmenu();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (submenuOpen) closeSubmenu();
        closeAllOpenModals();
        return;
      }
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const num = parseInt(e.key, 10);
        if (num >= 1 && num <= dockItemsList.length) {
          e.preventDefault();
          const item = dockItemsList[num - 1];
          if (!item) return;
          if (item.isSettings) {
            if (submenuOpen) closeSubmenu();
            else openSubmenu();
          } else if (item.href) {
            const safe = sanitizeSafeHref(item.href);
            if (!safe.href) return;
            if (safe.isExternal) {
              globalThis.open(safe.href, '_blank', 'noopener,noreferrer');
            } else {
              globalThis.location.href = safe.href;
            }
          }
        }
      }
    });

    window.addEventListener('resize', () => {
      syncDockHeightVar();
      positionIndicator(submenuOpen ? settingsBtnEl : undefined);
      if (submenuOpen) positionSubmenu();
    });

    if (document.fonts && typeof document.fonts.ready?.then === 'function') {
      document.fonts.ready.then(() => {
        syncDockHeightVar();
        positionIndicator();
      });
    }

    onUiPrefsChange(() => {
      syncDockHeightVar();
      positionIndicator(submenuOpen ? settingsBtnEl : undefined);
      if (submenuOpen) positionSubmenu();
    });

    const reg = globalThis.TWStock && globalThis.TWStock.Plugins;
    if (reg && typeof reg.onChange === 'function') {
      reg.onChange((slot) => {
        if (slot === 'dockItems') renderDock();
      });
    }
  }

  function handleUrlOpenSettings() {
    try {
      const params = new URLSearchParams(globalThis.location.search);
      const target = (params.get('openSettings') || '').trim().toLowerCase();
      if (!target) return;
      const run = () => openSettings(target);
      const v = globalThis.TWStockVault;
      if (v && typeof v.isUnlocked === 'function' && !v.isUnlocked()) {
        if (typeof v.onUnlock === 'function') {
          let fired = false;
          v.onUnlock(() => {
            if (fired) return;
            fired = true;
            setTimeout(run, 80);
          });
        }
      } else {
        setTimeout(run, 80);
      }
    } catch (_) {}
  }

  function init() {
    applyUiPrefsToDocument(getUiPrefs());
    ensureModals();
    renderDock();
    bindGlobalListeners();
    handleUrlOpenSettings();
    const curPath = getCurrentPathNorm();
    const isDemoMode = Boolean(globalThis.TWStockDemo && typeof globalThis.TWStockDemo.isActive === 'function' && globalThis.TWStockDemo.isActive());
    if (!isDemoMode && (curPath.endsWith('/stock.html') || curPath.endsWith('/analysis.html'))) {
      updateCtrl.startAutoCheck();
    }
  }

  return {
    init,
    registerPageHooks(nextHooks = {}) {
      pageHooks = { ...pageHooks, ...(nextHooks || {}) };
    },
    openSettings,
    openSubmenu,
    closeSubmenu,
    refreshIndicator: () => positionIndicator(),
  };
}

const dockInstance = createFloatingDock();

globalThis.TWStock = globalThis.TWStock || {};
globalThis.TWStock.Dock = {
  registerPageHooks: dockInstance.registerPageHooks,
  openSettings: dockInstance.openSettings,
  openSubmenu: dockInstance.openSubmenu,
  closeSubmenu: dockInstance.closeSubmenu,
  refreshIndicator: dockInstance.refreshIndicator,
};

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', dockInstance.init);
  } else {
    dockInstance.init();
  }
}
