function wrapSvg(paths, extraClass = '') {
  const cls = extraClass ? ` class="${extraClass}"` : '';
  return `<svg${cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

export const DOCK_ICONS = {
  home: (cls) =>
    wrapSvg(
      '<path d="M3 10.5L12 3l9 7.5" /><path d="M5 9.5V20a1 1 0 0 0 1 1h4.5v-6h3v6H18a1 1 0 0 0 1-1V9.5" />',
      cls,
    ),
  portfolio: (cls) =>
    wrapSvg(
      '<rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /><path d="M3 12h18" />',
      cls,
    ),
  analysis: (cls) =>
    wrapSvg(
      '<path d="M4 19h16" /><path d="M6 15l4-4 3 3 5-6" /><path d="M15 8h3v3" />',
      cls,
    ),
  radar: (cls) =>
    wrapSvg(
      '<circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1.5" /><path d="M12 12l6.2-6.2" />',
      cls,
    ),
  settings: (cls) =>
    wrapSvg(
      '<circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.01a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />',
      cls,
    ),
  backup: (cls) =>
    wrapSvg(
      '<path d="M12 3v12" /><path d="M7 10l5 5 5-5" /><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2" />',
      cls,
    ),
  vault: (cls) =>
    wrapSvg(
      '<path d="M12 3l8 3v6c0 4.8-3.4 8.2-8 9-4.6-.8-8-4.2-8-9V6l8-3Z" /><path d="M9.5 12l1.8 1.8L15 10" />',
      cls,
    ),
  key: (cls) =>
    wrapSvg(
      '<circle cx="7.5" cy="15.5" r="4.5" /><path d="M10.7 12.3L20 3" /><path d="M16 7l3 3" /><path d="M14 9l2 2" />',
      cls,
    ),
  palette: (cls) =>
    wrapSvg(
      '<path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2a4 4 0 0 0 4-4c0-4.4-4-7.5-9-7.5Z" /><circle cx="7.5" cy="10.5" r=".8" /><circle cx="10.5" cy="7.5" r=".8" /><circle cx="14.5" cy="7.5" r=".8" /><circle cx="16.8" cy="10.8" r=".8" />',
      cls,
    ),
  trash: (cls) =>
    wrapSvg(
      '<path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12" /><path d="M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" />',
      cls,
    ),
  logout: (cls) =>
    wrapSvg(
      '<path d="M10 17l5-5-5-5" /><path d="M15 12H3" /><path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />',
      cls,
    ),
  update: (cls) =>
    wrapSvg(
      '<path d="M21 12a9 9 0 1 1-2.64-6.36" /><polyline points="21 3 21 9 15 9" /><path d="M12 8v4l2.5 2.5" />',
      cls,
    ),
  puzzle: (cls) =>
    wrapSvg(
      '<path d="M19.4 13a1.6 1.6 0 0 0 .1-3H18V7a2 2 0 0 0-2-2h-3V3.5a1.5 1.5 0 0 0-3 0V5H7a2 2 0 0 0-2 2v3H3.5a1.5 1.5 0 0 0 0 3H5v3a2 2 0 0 0 2 2h3v1.5a1.5 1.5 0 0 0 3 0V18h3a2 2 0 0 0 2-2v-3h1.4Z" />',
      cls,
    ),
};

export function getDockIconSvg(name, cls = 'dock-icon-svg') {
  const fn = DOCK_ICONS[name] || DOCK_ICONS.puzzle;
  return fn(cls);
}
