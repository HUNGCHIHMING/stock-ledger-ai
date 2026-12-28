/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
  // src/shared/theme_init.js
  try {
    const p = JSON.parse(localStorage.getItem("tw_stock_ui_prefs_v1") || "{}");
    const r = document.documentElement;
    const t = p.theme === "light" ? "light" : "dark";
    r.classList.toggle("dark", t === "dark");
    r.dataset.theme = t;
    r.dataset.colorScheme = p.colorScheme === "intl" ? "intl" : "tw";
    r.dataset.density = p.density || "comfortable";
    r.dataset.fontScale = p.fontScale || "md";
  } catch (_) {
  }
})();
