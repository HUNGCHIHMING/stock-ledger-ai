function resolveEl(elOrId, root = typeof document !== 'undefined' ? document : null) {
  if (!elOrId) return null;
  if (typeof elOrId === 'string') {
    return root && typeof root.getElementById === 'function' ? root.getElementById(elOrId) : null;
  }
  return elOrId;
}

export function qs(sel, root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.querySelector !== 'function') return null;
  return root.querySelector(sel);
}

export function qsa(sel, root = typeof document !== 'undefined' ? document : null) {
  if (!root || typeof root.querySelectorAll !== 'function') return [];
  return Array.from(root.querySelectorAll(sel));
}

export function setText(elOrId, text) {
  const el = resolveEl(elOrId);
  if (el) el.textContent = String(text ?? '');
}

export function toggleHidden(elOrId, hidden) {
  const el = resolveEl(elOrId);
  if (el && el.classList) {
    el.classList.toggle('hidden', Boolean(hidden));
  }
}

export function triggerBlobDownload(filename, contentStr, mimeType = 'application/json;charset=utf-8') {
  const blob = new Blob([contentStr], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(url);
    } catch (_) {}
  }, 1500);
}
