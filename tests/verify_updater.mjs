import assert from 'node:assert/strict';
import {
  UPDATE_CACHE_KEY,
  UPDATE_CACHE_TTL_MS,
  parseSemVer,
  compareSemVer,
  isAllowedReleaseUrl,
  pickReleaseZipAsset,
  readUpdateCache,
  skipUpdateVersion,
  clearSkippedVersion,
  checkForUpdates,
} from '../src/shared/updater.js';
import { APP_REPO_OWNER, APP_REPO_NAME } from '../src/shared/version.js';
import { NON_VAULT_LOCAL_KEYS } from '../src/shared/constants.js';
import { listLegacyPlaintextKeys } from '../src/vault/storage.js';

function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return Array.from(map.keys())[i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(String(k), String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
    clear() {
      map.clear();
    },
  };
}

// 1. SemVer parsing & comparison
assert.deepEqual(parseSemVer('v0.9.1'), { major: 0, minor: 9, patch: 1, prerelease: [], raw: '0.9.1' });
assert.equal(parseSemVer('invalid'), null);
assert.equal(parseSemVer('1.2'), null);
assert.equal(compareSemVer('0.9.0', '0.9.1'), -1);
assert.equal(compareSemVer('0.9.1', '0.9.0'), 1);
assert.equal(compareSemVer('v1.0.0', '1.0.0'), 0);
assert.equal(compareSemVer('1.0.0-rc.1', '1.0.0'), -1);
assert.equal(compareSemVer('1.0.0-rc.1', '1.0.0-rc.2'), -1);
assert.equal(compareSemVer('1.0.0-alpha', '1.0.0-beta'), -1);
assert.equal(compareSemVer('1.0.0-1', '1.0.0-alpha'), -1);

// 2. Strict release URL allowlist
assert.equal(APP_REPO_OWNER, 'HUNGCHIHMING');
assert.equal(APP_REPO_NAME, 'stock-ledger-ai');
const owner = APP_REPO_OWNER;
const repo = APP_REPO_NAME;
assert.equal(
  isAllowedReleaseUrl(`https://github.com/${owner}/${repo}/releases/download/v0.9.1/stock-ledger-ai-v0.9.1.zip`, owner, repo),
  true,
);
assert.equal(
  isAllowedReleaseUrl(`https://github.com/${owner}/${repo}/releases/tag/v0.9.1`, owner, repo),
  true,
);
assert.equal(
  isAllowedReleaseUrl(`http://github.com/${owner}/${repo}/releases/tag/v0.9.1`, owner, repo),
  false,
  'Must reject non-HTTPS URL',
);
assert.equal(
  isAllowedReleaseUrl(`https://evil.example/${owner}/${repo}/releases/tag/v0.9.1`, owner, repo),
  false,
  'Must reject untrusted host',
);
assert.equal(
  isAllowedReleaseUrl(`https://github.com/other/repo/releases/download/v1.0.0/x.zip`, owner, repo),
  false,
  'Must reject other repository',
);
assert.equal(
  isAllowedReleaseUrl(`https://github.com/${owner}/${repo}/releases/../../other/repo`, owner, repo),
  false,
  'Must reject path traversal',
);
assert.equal(
  isAllowedReleaseUrl('javascript:alert(1)', owner, repo),
  false,
  'Must reject javascript: scheme',
);
assert.equal(
  isAllowedReleaseUrl(`https://github.com/${owner}/${repo}/releases/download/v1.0.0/file name.zip`, owner, repo),
  false,
  'Must reject whitespace',
);

// 3. Asset picking
const picked = pickReleaseZipAsset(
  [
    { name: 'checksums.txt', browser_download_url: `https://github.com/${owner}/${repo}/releases/download/v0.9.1/checksums.txt`, size: 100 },
    { name: 'evil.zip', browser_download_url: 'https://evil.example/a.zip', size: 1000 },
    { name: 'other.zip', browser_download_url: `https://github.com/${owner}/${repo}/releases/download/v0.9.1/other.zip`, size: 500 },
    { name: 'stock-ledger-ai-v0.9.1.zip', browser_download_url: `https://github.com/${owner}/${repo}/releases/download/v0.9.1/stock-ledger-ai-v0.9.1.zip`, size: 3900000 },
  ],
  owner,
  repo,
);
assert.equal(picked?.name, 'stock-ledger-ai-v0.9.1.zip');

// 4. checkForUpdates: 200 new release + TTL cache + 304 ETag + skip + 404/error handling
const store = createMemoryStorage();
let fetchCalls = 0;
let lastIfNoneMatch = '';
const t0 = 1_700_000_000_000;

const mockFetch200 = async (_url, opts) => {
  fetchCalls++;
  lastIfNoneMatch = opts?.headers?.['If-None-Match'] || '';
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (k.toLowerCase() === 'etag' ? 'W/"etag-1"' : null) },
    json: async () => ({
      tag_name: 'v0.9.1',
      html_url: `https://github.com/${owner}/${repo}/releases/tag/v0.9.1`,
      published_at: '2026-12-26T00:00:00Z',
      body: '修復顯示細節\n新增測試版本',
      assets: [
        {
          name: 'stock-ledger-ai-v0.9.1.zip',
          browser_download_url: `https://github.com/${owner}/${repo}/releases/download/v0.9.1/stock-ledger-ai-v0.9.1.zip`,
          size: 3800000,
        },
      ],
    }),
  };
};

const r1 = await checkForUpdates({
  force: false,
  fetchImpl: mockFetch200,
  storage: store,
  currentVersion: '0.9.0',
  owner,
  repo,
  apiUrl: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
  now: t0,
});
assert.equal(fetchCalls, 1);
assert.equal(r1.status, 'update_available');
assert.equal(r1.hasUpdate, true);
assert.equal(r1.latestVersion, '0.9.1');
assert.equal(r1.assetName, 'stock-ledger-ai-v0.9.1.zip');
assert.equal(r1.etag, 'W/"etag-1"');

// Within TTL: should hit cache without fetching
const r2 = await checkForUpdates({
  force: false,
  fetchImpl: mockFetch200,
  storage: store,
  currentVersion: '0.9.0',
  owner,
  repo,
  apiUrl: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
  now: t0 + UPDATE_CACHE_TTL_MS - 1000,
});
assert.equal(fetchCalls, 1, 'Cache hit must not call fetch again');
assert.equal(r2.fromCache, true);
assert.equal(r2.hasUpdate, true);

// Force refresh returning 304 Not Modified: sends If-None-Match and refreshes checkedAt
const mockFetch304 = async (_url, opts) => {
  fetchCalls++;
  lastIfNoneMatch = opts?.headers?.['If-None-Match'] || '';
  return { ok: false, status: 304, headers: { get: () => null } };
};
const r3 = await checkForUpdates({
  force: true,
  fetchImpl: mockFetch304,
  storage: store,
  currentVersion: '0.9.0',
  owner,
  repo,
  apiUrl: `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
  now: t0 + UPDATE_CACHE_TTL_MS + 5000,
});
assert.equal(fetchCalls, 2);
assert.equal(lastIfNoneMatch, 'W/"etag-1"');
assert.equal(r3.hasUpdate, true);
assert.equal(r3.latestVersion, '0.9.1');
assert.equal(readUpdateCache(store)?.checkedAt, t0 + UPDATE_CACHE_TTL_MS + 5000);

// Skip version & clear skip
skipUpdateVersion('0.9.1', store);
const rSkipped = await checkForUpdates({
  force: false,
  fetchImpl: mockFetch200,
  storage: store,
  currentVersion: '0.9.0',
  owner,
  repo,
  now: t0 + UPDATE_CACHE_TTL_MS + 6000,
});
assert.equal(rSkipped.hasUpdate, true);
assert.equal(rSkipped.isSkipped, true);
clearSkippedVersion(store);
const rUnskipped = await checkForUpdates({
  force: false,
  fetchImpl: mockFetch200,
  storage: store,
  currentVersion: '0.9.0',
  owner,
  repo,
  now: t0 + UPDATE_CACHE_TTL_MS + 7000,
});
assert.equal(rUnskipped.isSkipped, false);

// Mock E2E response with only text() and no tag_name: must not throw
const rMockText = await checkForUpdates({
  force: true,
  fetchImpl: async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ status: 200, data: [] }) }),
  storage: createMemoryStorage(),
  currentVersion: '1.0.0',
  owner,
  repo,
  now: t0,
});
assert.equal(rMockText.hasUpdate, false);
assert.equal(rMockText.status, 'no_release');

// 404 & network error must degrade silently
const r404 = await checkForUpdates({
  force: true,
  fetchImpl: async () => ({ ok: false, status: 404, headers: { get: () => null } }),
  storage: createMemoryStorage(),
  currentVersion: '1.0.0',
  owner,
  repo,
  now: t0,
});
assert.equal(r404.status, 'no_release');
assert.equal(r404.hasUpdate, false);

const rErr = await checkForUpdates({
  force: true,
  fetchImpl: async () => { throw new Error('offline'); },
  storage: createMemoryStorage(),
  currentVersion: '1.0.0',
  owner,
  repo,
  now: t0,
});
assert.equal(rErr.status, 'error');
assert.equal(rErr.hasUpdate, false);

// 5. NON_VAULT_LOCAL_KEYS must prevent Vault legacy migration from absorbing update cache or UI prefs
assert.equal(NON_VAULT_LOCAL_KEYS.has(UPDATE_CACHE_KEY), true);
assert.equal(NON_VAULT_LOCAL_KEYS.has('tw_stock_ui_prefs_v1'), true);
const prevLS = globalThis.localStorage;
globalThis.localStorage = createMemoryStorage({
  [UPDATE_CACHE_KEY]: '{"checkedAt":1}',
  tw_stock_ui_prefs_v1: '{"theme":"dark"}',
  tw_stock_portfolio_v1: '{"legacy":true}',
});
try {
  const { dataKeys, cacheKeys } = listLegacyPlaintextKeys();
  assert.equal(dataKeys.includes(UPDATE_CACHE_KEY), false, 'Vault must NOT absorb update check cache key');
  assert.equal(dataKeys.includes('tw_stock_ui_prefs_v1'), false, 'Vault must NOT absorb UI prefs key');
  assert.equal(cacheKeys.includes(UPDATE_CACHE_KEY), false, 'Vault must NOT wipe update check cache key');
  assert.equal(dataKeys.includes('tw_stock_portfolio_v1'), true, 'Vault must still detect genuine legacy portfolio data');
} finally {
  globalThis.localStorage = prevLS;
}

console.log('ALL UPDATER TESTS PASSED: SemVer, URL allowlist, asset pick, TTL/ETag/304/skip, error degradation, and Vault key isolation OK.');
