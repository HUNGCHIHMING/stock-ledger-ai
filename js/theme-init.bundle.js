/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */
(() => {
  // src/shared/theme_init.js
  try {
    const r = document.documentElement;
    const isDemo = r.dataset.demo === "1";
    const raw = isDemo ? sessionStorage.getItem("twstock_demo_ui_prefs_v1") : localStorage.getItem("tw_stock_ui_prefs_v1");
    const p = JSON.parse(raw || "{}");
    const t = p.theme === "light" ? "light" : "dark";
    r.classList.toggle("dark", t === "dark");
    r.dataset.theme = t;
    r.dataset.colorScheme = p.colorScheme === "intl" ? "intl" : "tw";
    r.dataset.density = p.density || "comfortable";
    r.dataset.fontScale = p.fontScale || "md";
  } catch (_) {
  }
})();
