import { sanitizeSafeHref } from './format.js';

const SLOTS = ['entryCards', 'topLinks', 'analysisTabs', 'guideSteps', 'dockItems'];

function sortByOrder(list) {
  return [...list].sort((a, b) => {
    const oa = Number.isFinite(Number(a.order)) ? Number(a.order) : 100;
    const ob = Number.isFinite(Number(b.order)) ? Number(b.order) : 100;
    return oa - ob;
  });
}

function upsertById(bucket, item) {
  if (!item || typeof item !== 'object') {
    throw new Error('Plugin item must be an object');
  }
  const id = String(item.id || '').trim();
  if (!id) {
    throw new Error('Plugin item requires a non-empty string id');
  }
  const normalized = { ...item, id };
  const idx = bucket.findIndex((entry) => entry.id === id);
  if (idx >= 0) {
    bucket[idx] = normalized;
  } else {
    bucket.push(normalized);
  }
  return normalized;
}

export function createPluginRegistry() {
  const store = {
    entryCards: [],
    topLinks: [],
    analysisTabs: [],
    guideSteps: [],
    dockItems: [],
  };
  const listeners = new Set();

  function emit(slot) {
    for (const fn of listeners) {
      try {
        fn(slot, getRegistered());
      } catch (_) {}
    }
  }

  function sanitizePluginLinkItem(item) {
    if (!item || typeof item !== 'object') return item;
    if (item.href === undefined || item.href === null || String(item.href).trim() === '') {
      return item;
    }
    const safe = sanitizeSafeHref(item.href);
    if (!safe.href) return null;
    return { ...item, href: safe.href };
  }

  function registerEntryCard(card) {
    const cleaned = sanitizePluginLinkItem(card);
    if (!cleaned) return null;
    const item = upsertById(store.entryCards, cleaned);
    emit('entryCards');
    return item;
  }

  function registerTopLink(link) {
    const cleaned = sanitizePluginLinkItem(link);
    if (!cleaned) return null;
    const item = upsertById(store.topLinks, cleaned);
    emit('topLinks');
    return item;
  }

  function registerAnalysisTab(tab) {
    const item = upsertById(store.analysisTabs, tab);
    emit('analysisTabs');
    return item;
  }

  function registerGuideStep(step) {
    const item = upsertById(store.guideSteps, step);
    emit('guideSteps');
    return item;
  }

  function registerDockItem(item) {
    const cleaned = sanitizePluginLinkItem(item);
    if (!cleaned) return null;
    const normalized = upsertById(store.dockItems, cleaned);
    emit('dockItems');
    return normalized;
  }

  function getRegistered(slot) {
    if (slot) {
      if (!SLOTS.includes(slot)) return [];
      return sortByOrder(store[slot]).map((item) => ({ ...item }));
    }
    return {
      entryCards: sortByOrder(store.entryCards).map((item) => ({ ...item })),
      topLinks: sortByOrder(store.topLinks).map((item) => ({ ...item })),
      analysisTabs: sortByOrder(store.analysisTabs).map((item) => ({ ...item })),
      guideSteps: sortByOrder(store.guideSteps).map((item) => ({ ...item })),
      dockItems: sortByOrder(store.dockItems).map((item) => ({ ...item })),
    };
  }

  function onChange(fn) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }

  return {
    registerEntryCard,
    registerTopLink,
    registerAnalysisTab,
    registerGuideStep,
    registerDockItem,
    getRegistered,
    onChange,
  };
}

export const Plugins = createPluginRegistry();
