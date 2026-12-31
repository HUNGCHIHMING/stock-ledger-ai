/**
 * 共用頁內「ⓘ 引導模式（帶入真實數字算式）」與「跨分頁互動聚光燈導覽（Spotlight Tour）」
 * - 零外部依賴、純原生 DOM/CSS，完全相容 file:// 與嚴格 CSP（無 inline script）
 * - 自動偵測底部浮動 Dock 高度（--dock-height）避免彈窗遮擋
 */
import { escapeHtml } from './format.js';

export function renderGuideBadgeHtml(key, label = '查看此項目計算方式') {
  return `<button type="button" class="tw-guide-badge" data-guide-badge="${escapeHtml(key)}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">i</button>`;
}

function getDockSafeBottom() {
  try {
    const raw = getComputedStyle(document.documentElement).getPropertyValue('--dock-height');
    const h = parseFloat(raw);
    if (Number.isFinite(h) && h > 0) return Math.ceil(h) + 28;
  } catch (_) {}
  return 96;
}

export function createPageGuideController(config = {}) {
  const getFormulaEntry = typeof config.getFormulaEntry === 'function' ? config.getFormulaEntry : () => null;
  const steps = Array.isArray(config.steps) ? config.steps : [];
  const onStop = typeof config.onStop === 'function' ? config.onStop : null;
  const toggleBtnId = config.toggleBtnId || 'btnToggleGuideMode';
  const tourBtnId = config.tourBtnId || 'btnStartPageTour';

  let guideModeOn = false;
  let activePopoverKey = '';
  let tourRunning = false;
  let tourIdx = -1;
  let tourTransitionId = 0;

  let popoverEl = null;
  let backdropEl = null;
  let highlightEl = null;
  let cardEl = null;

  function ensurePopover() {
    if (popoverEl && document.body.contains(popoverEl)) return popoverEl;
    popoverEl = document.createElement('div');
    popoverEl.id = 'twGuideFormulaPopover';
    popoverEl.className = 'tw-guide-popover hidden';
    popoverEl.setAttribute('role', 'dialog');
    popoverEl.setAttribute('aria-live', 'polite');
    document.body.appendChild(popoverEl);
    return popoverEl;
  }

  function hidePopover() {
    if (popoverEl) popoverEl.classList.add('hidden');
    activePopoverKey = '';
  }

  function showPopoverForButton(btn) {
    if (!btn) return;
    const key = String(btn.dataset.guideBadge || '').trim();
    if (!key) return;
    if (activePopoverKey === key && popoverEl && !popoverEl.classList.contains('hidden')) {
      hidePopover();
      return;
    }
    const entry = getFormulaEntry(key);
    if (!entry) return;

    const pop = ensurePopover();
    const lines = Array.isArray(entry.formulaLines) ? entry.formulaLines : [];
    const mathBlockHtml = entry.formulaMathHtml
      ? `<div class="tw-guide-math-box">${entry.formulaMathHtml}</div>`
      : '';
    const formulaHtml =
      mathBlockHtml || lines.length
        ? `<div class="tw-guide-formula-box">${mathBlockHtml}${lines
            .map((line) => `<div class="tw-guide-formula-line">${escapeHtml(line)}</div>`)
            .join('')}</div>`
        : '';
    const tipHtml = entry.tip ? `<div class="tw-guide-tip">💡 ${escapeHtml(entry.tip)}</div>` : '';

    pop.innerHTML =
      '<div class="tw-guide-popover-head">' +
      `<div class="tw-guide-popover-title">${escapeHtml(entry.title || '計算說明')}</div>` +
      '<button type="button" class="tw-guide-close-btn" data-guide-close="1" aria-label="關閉說明">✕</button>' +
      '</div>' +
      `<div class="tw-guide-popover-summary">${escapeHtml(entry.summary || '')}</div>` +
      formulaHtml +
      tipHtml;

    pop.classList.remove('hidden');
    activePopoverKey = key;

    pop.querySelector('[data-guide-close]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      hidePopover();
    });

    const rect = btn.getBoundingClientRect();
    const popW = pop.offsetWidth || 320;
    const popH = pop.offsetHeight || 160;
    const pad = 12;
    const safeBottom = getDockSafeBottom();
    const maxY = Math.max(pad, window.innerHeight - safeBottom - popH);

    let left = rect.left + rect.width / 2 - popW / 2;
    left = Math.max(pad, Math.min(window.innerWidth - popW - pad, left));
    let top = rect.bottom + 10;
    if (top > maxY) {
      top = rect.top - popH - 10;
    }
    top = Math.max(pad, Math.min(maxY, top));

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
  }

  function syncToggleBtnUi() {
    const btn = document.getElementById(toggleBtnId);
    if (!btn) return;
    btn.classList.toggle('is-active', guideModeOn);
    btn.setAttribute('aria-pressed', guideModeOn ? 'true' : 'false');
    btn.textContent = guideModeOn ? 'ⓘ 引導中' : 'ⓘ 引導';
  }

  function toggleGuideMode(forceState) {
    guideModeOn = typeof forceState === 'boolean' ? forceState : !guideModeOn;
    document.documentElement.classList.toggle('guide-mode-on', guideModeOn);
    syncToggleBtnUi();
    if (!guideModeOn) hidePopover();
    return guideModeOn;
  }

  function ensureTourDom() {
    if (!backdropEl || !document.body.contains(backdropEl)) {
      backdropEl = document.createElement('div');
      backdropEl.id = 'twTourBackdrop';
      backdropEl.className = 'tw-tour-backdrop hidden';
      document.body.appendChild(backdropEl);
    }
    if (!highlightEl || !document.body.contains(highlightEl)) {
      highlightEl = document.createElement('div');
      highlightEl.id = 'twTourHighlight';
      highlightEl.className = 'tw-tour-highlight hidden';
      document.body.appendChild(highlightEl);
    }
    if (!cardEl || !document.body.contains(cardEl)) {
      cardEl = document.createElement('div');
      cardEl.id = 'twTourCard';
      cardEl.className = 'tw-tour-card hidden';
      cardEl.setAttribute('role', 'dialog');
      cardEl.setAttribute('aria-modal', 'true');
      document.body.appendChild(cardEl);
    }
  }

  function isElementVisible(el) {
    if (!el) return false;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    const st = getComputedStyle(el);
    return st.display !== 'none' && st.visibility !== 'hidden' && st.opacity !== '0';
  }

  function positionTourElements(targetEl) {
    if (!tourRunning || !targetEl || !highlightEl || !cardEl) return;
    const rect = targetEl.getBoundingClientRect();
    const pad = 6;
    const hlLeft = Math.max(4, rect.left - pad);
    const hlTop = Math.max(4, rect.top - pad);
    const hlRight = Math.min(window.innerWidth - 4, rect.right + pad);
    const hlBottom = Math.min(window.innerHeight - 4, rect.bottom + pad);
    const hlW = Math.max(24, hlRight - hlLeft);
    const hlH = Math.max(24, hlBottom - hlTop);

    highlightEl.style.left = `${Math.round(hlLeft)}px`;
    highlightEl.style.top = `${Math.round(hlTop)}px`;
    highlightEl.style.width = `${Math.round(hlW)}px`;
    highlightEl.style.height = `${Math.round(hlH)}px`;

    const cardW = Math.min(360, window.innerWidth - 24);
    cardEl.style.width = `${cardW}px`;
    const cardH = cardEl.offsetHeight || 190;
    const safeBottom = getDockSafeBottom();
    const minY = 12;
    const maxY = Math.max(minY, window.innerHeight - safeBottom - cardH);

    let left = hlLeft + hlW / 2 - cardW / 2;
    left = Math.max(12, Math.min(window.innerWidth - cardW - 12, left));

    const spaceBelow = window.innerHeight - safeBottom - hlBottom - 14;
    const spaceAbove = hlTop - 14 - minY;
    let top;
    if (spaceBelow >= cardH) {
      top = hlBottom + 12;
    } else if (spaceAbove >= cardH) {
      top = hlTop - cardH - 12;
    } else {
      top = Math.round((window.innerHeight - safeBottom - cardH) / 2);
    }
    top = Math.max(minY, Math.min(maxY, top));

    cardEl.style.left = `${Math.round(left)}px`;
    cardEl.style.top = `${Math.round(top)}px`;
  }

  function stopTour() {
    if (tourIdx >= 0 && tourIdx < steps.length && typeof steps[tourIdx].afterHide === 'function') {
      try { steps[tourIdx].afterHide(); } catch (_) {}
    }
    if (onStop) {
      try { onStop(); } catch (_) {}
    }
    tourTransitionId++;
    tourRunning = false;
    tourIdx = -1;
    backdropEl?.classList.add('hidden');
    highlightEl?.classList.add('hidden');
    cardEl?.classList.add('hidden');
  }

  function resolveCurrentTarget() {
    if (tourIdx < 0 || tourIdx >= steps.length) return null;
    const step = steps[tourIdx];
    const el = document.querySelector(step.selector);
    return el && isElementVisible(el) ? el : null;
  }

  async function renderTourStep(idx, dir = 1) {
    if (tourIdx >= 0 && tourIdx < steps.length && typeof steps[tourIdx].afterHide === 'function') {
      try { steps[tourIdx].afterHide(); } catch (_) {}
    }
    const myId = ++tourTransitionId;
    if (!steps.length) {
      stopTour();
      return;
    }
    let cur = idx;
    while (cur >= 0 && cur < steps.length) {
      const step = steps[cur];
      if (typeof step.beforeShow === 'function') {
        try { await step.beforeShow(); } catch (_) {}
      }
      await new Promise((r) => setTimeout(r, 120));
      if (myId !== tourTransitionId || !tourRunning) return;

      const targetEl = document.querySelector(step.selector);
      if (targetEl && isElementVisible(targetEl)) {
        tourIdx = cur;
        try {
          targetEl.scrollIntoView({ behavior: 'auto', block: 'center' });
        } catch (_) {}
        await new Promise((r) => setTimeout(r, 60));
        if (myId !== tourTransitionId || !tourRunning) return;

        ensureTourDom();
        backdropEl.classList.remove('hidden');
        highlightEl.classList.remove('hidden');
        cardEl.classList.remove('hidden');

        const isFirst = tourIdx === 0;
        const isLast = tourIdx === steps.length - 1;
        cardEl.innerHTML =
          '<div class="tw-tour-head">' +
          `<span class="tw-tour-step-pill">步驟 ${tourIdx + 1} / ${steps.length}</span>` +
          '<button type="button" class="tw-guide-close-btn" data-tour-action="close" aria-label="結束導覽">✕</button>' +
          '</div>' +
          `<h3 class="tw-tour-title">${escapeHtml(step.title || '')}</h3>` +
          `<p class="tw-tour-body">${escapeHtml(step.body || '')}</p>` +
          (step.tip ? `<div class="tw-guide-tip">💡 ${escapeHtml(step.tip)}</div>` : '') +
          '<div class="tw-tour-actions">' +
          `<button type="button" class="tw-tour-btn" data-tour-action="prev" ${isFirst ? 'disabled' : ''}>← 上一步</button>` +
          (isLast
            ? '<button type="button" class="tw-tour-btn is-primary" data-tour-action="close">完成導覽</button>'
            : '<button type="button" class="tw-tour-btn is-primary" data-tour-action="next">下一步 →</button>') +
          '</div>';

        cardEl.querySelectorAll('[data-tour-action]').forEach((b) => {
          b.addEventListener('click', (e) => {
            e.stopPropagation();
            const act = b.dataset.tourAction;
            if (act === 'close') stopTour();
            else if (act === 'prev' && tourIdx > 0) renderTourStep(tourIdx - 1, -1);
            else if (act === 'next') renderTourStep(tourIdx + 1, 1);
          });
        });

        positionTourElements(targetEl);
        return;
      }
      cur += dir >= 0 ? 1 : -1;
    }
    stopTour();
  }

  function startTour() {
    if (!steps.length) return false;
    hidePopover();
    ensureTourDom();
    tourRunning = true;
    renderTourStep(0, 1);
    return true;
  }

  function bindEvents() {
    document.getElementById(toggleBtnId)?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleGuideMode();
    });
    document.getElementById(tourBtnId)?.addEventListener('click', (e) => {
      e.stopPropagation();
      startTour();
    });

    document.addEventListener('click', (e) => {
      const badge = e.target.closest?.('[data-guide-badge]');
      if (badge) {
        e.preventDefault();
        e.stopPropagation();
        showPopoverForButton(badge);
        return;
      }
      if (popoverEl && !popoverEl.classList.contains('hidden') && !popoverEl.contains(e.target)) {
        hidePopover();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (tourRunning) stopTour();
        else if (activePopoverKey) hidePopover();
        return;
      }
      if (!tourRunning) return;
      if (e.key === 'ArrowRight' && tourIdx < steps.length - 1) {
        e.preventDefault();
        renderTourStep(tourIdx + 1, 1);
      } else if (e.key === 'ArrowLeft' && tourIdx > 0) {
        e.preventDefault();
        renderTourStep(tourIdx - 1, -1);
      }
    });

    window.addEventListener('resize', () => {
      if (tourRunning) {
        const el = resolveCurrentTarget();
        if (el) positionTourElements(el);
      }
    });
    window.addEventListener(
      'scroll',
      () => {
        if (tourRunning) {
          const el = resolveCurrentTarget();
          if (el) positionTourElements(el);
        }
      },
      true
    );
  }

  bindEvents();
  syncToggleBtnUi();

  const api = {
    start: startTour,
    stop: stopTour,
    toggleGuideMode,
    isGuideModeOn: () => guideModeOn,
    isTourRunning: () => tourRunning,
  };

  globalThis.TWStock = globalThis.TWStock || {};
  globalThis.TWStock.Tour = api;
  return api;
}
