export const KDF_ITERATIONS = 600000;
export const REC_KDF_ITERATIONS = 200000;
export const REC_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const VAULT_MAGIC = 'TWSTOCK_VAULT_V1';
export const LEGACY_PREFIX = 'tw_stock_';
export const VAULT_KEY_PREFIX = 'tw_stock_vault_';
export const DEFAULT_IDLE_MINUTES = 15;
export const DEFAULT_REMIND_DAYS = 7;
export const DEFAULT_REMIND_CHANGES = 5;

// 不納入外部 .vault.enc 備份之非核心暫存鍵
export const NON_BACKUP_KEYS = new Set([
  'tw_stock_versions_v1',
  'tw_stock_hist_price_cache_v1',
  'tw_stock_symbol_dict_v1',
]);

// 不計入「尚未備份異動次數」提醒之鍵
export const SILENT_CHANGE_KEYS = new Set([
  'tw_stock_versions_v1',
  'tw_stock_hist_price_cache_v1',
  'tw_stock_symbol_dict_v1',
  'tw_stock_analysis_tech_ai_v1',
  'tw_stock_market_ai_v1',
]);

// 屬於純介面偏好或非敏感快取，禁止被金庫當成舊版明文帳務吸收或清除
export const NON_VAULT_LOCAL_KEYS = new Set([
  'tw_stock_ui_prefs_v1',
  'tw_stock_update_check_v1',
]);
