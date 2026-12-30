import fs from 'fs';
import vm from 'vm';
import path from 'path';
import crypto from 'crypto';
import assert from 'assert';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function toPosix(relPath) {
  return relPath.split(path.sep).join('/');
}

function walkDir(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === 'private' || entry.name === 'release') {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkDir(full, base, out);
    else out.push(toPosix(path.relative(base, full)));
  }
  return out;
}

function getTrackedFiles() {
  try {
    const out = execFileSync('git', ['-c', 'core.fsmonitor=false', 'ls-files', '--cached', '--others', '--exclude-standard'], {
      cwd: rootDir,
      encoding: 'utf8',
    });
    return Array.from(
      new Set(
        out
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  } catch (_) {
    return walkDir(rootDir);
  }
}

function existsExactCase(absPath) {
  const resolved = path.resolve(absPath);
  const parsed = path.parse(resolved);
  const rel = resolved.slice(parsed.root.length);
  if (!rel) return fs.existsSync(resolved);
  const parts = rel.split(path.sep).filter(Boolean);
  let cur = parsed.root;
  for (const part of parts) {
    if (!fs.existsSync(cur)) return false;
    const entries = fs.readdirSync(cur);
    if (!entries.includes(part)) return false;
    cur = path.join(cur, part);
  }
  return true;
}

const trackedFiles = getTrackedFiles();
assert(trackedFiles.length > 0, 'No tracked files discovered for audit');

// 1. 確保私有與敏感檔案完全未被外層 Git 追蹤
const forbiddenTracked = trackedFiles.filter((f) => {
  if (f.startsWith('private/')) return true;
  if (
    [
      'data.js',
      'data.local.js',
      'prices.json',
      'prices.watchlist.local.json',
      'SPEC.md',
      'CODEBASE_MAP.md',
      'AGENTS.md',
      'DESIGN.md',
      '.agyignore',
      'build_data.py',
    ].includes(f)
  ) {
    return true;
  }
  if (
    /recovery_kit/i.test(f) ||
    /台股完整資料備份|台股帳務與研究筆記|台股資產與研究筆記報告|台股研究筆記匯出|台股交易明細匯出/.test(f)
  ) {
    return true;
  }
  if (/\.local\.js$/i.test(f) || /\.vault\.enc$/i.test(f)) return true;
  if (/(?:^|\/)\.env(?:\..+)?$/i.test(f)) return true;
  if (/\.(?:pdf|key|pem)$/i.test(f)) return true;
  if (!f.includes('/') && /\.(?:csv|tsv|xlsx|xls|ods|numbers)$/i.test(f)) return true;
  if (f.startsWith('release/')) return true;
  return false;
});
assert.strictEqual(
  forbiddenTracked.length,
  0,
  `Forbidden private/local files tracked in outer repo: ${JSON.stringify(forbiddenTracked)}`
);

// 2. .gitignore 與離線 vendor/ 檢查
const gitignorePath = path.join(rootDir, '.gitignore');
assert(fs.existsSync(gitignorePath), 'Missing .gitignore');
const gitignoreText = fs.readFileSync(gitignorePath, 'utf8');
for (const mustIgnore of [
  'private/',
  'SPEC.md',
  'CODEBASE_MAP.md',
  'AGENTS.md',
  'DESIGN.md',
  '.agyignore',
  'release/',
  'data.js',
  'data.local.js',
  'prices.json',
  'prices.watchlist.local.json',
  '*.local.js',
  '*.vault.enc',
  'twstock_recovery_kit*.txt',
  '*.tsv',
  'plugins/',
  '!example/*.csv',
  '!example/*.xlsx',
  '!example/*.xls',
  '!example/*.ods',
  '!example/*.numbers',
  '!example/*.tsv',
  '!example/*.json',
  '.env',
  '*secret*',
  'node_modules/',
]) {
  assert(gitignoreText.includes(mustIgnore), `.gitignore missing required entry: ${mustIgnore}`);
}

const vendorHashes = {
  'vendor/tailwind.min.css': 'aa7ce31d1d2f0fa4b9f9d6585c8c79045e4fcc4cee556d7065d9fcaa7286ecb2',
  'vendor/chart.umd.min.js': '206b6e8bb00fc7bba2c7ee80ca41db3e9e05ba7be0aa35abeba9cfd5357f5d0e',
  'vendor/xlsx.full.min.js': 'cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41',
  'vendor/lightweight-charts.standalone.production.js': '197180bdf2185bb33f3cad878d0d29d2128b4fca96ed847a0de4dc64da1c5e97',
};
for (const [vf, expectedHash] of Object.entries(vendorHashes)) {
  const fullVf = path.join(rootDir, vf);
  assert(existsExactCase(fullVf), `Missing offline vendor file (exact case): ${vf}`);
  const actualHash = crypto.createHash('sha256').update(fs.readFileSync(fullVf)).digest('hex');
  assert.strictEqual(
    actualHash,
    expectedHash,
    `Vendor file SHA-256 mismatch for ${vf}: expected ${expectedHash}, got ${actualHash}`
  );
}

// 3. 通用安全規則與私有耦合禁則（不包含任何個人資料）
const genericRules = [
  {
    name: 'Gemini/Google API key pattern',
    re: /AIza[0-9A-Za-z\-_]{25,}/,
  },
  {
    name: 'Google OAuth/AQ token pattern',
    re: /AQ\.[0-9A-Za-z_.-]{20,}/,
  },
  {
    name: 'FinMind JWT token pattern',
    re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/,
  },
  {
    name: 'xAI API key pattern',
    re: /xai-[0-9A-Za-z_-]{20,}/,
  },
  {
    name: 'OpenAI/Anthropic API key pattern',
    re: /sk-(?:ant-)?[0-9A-Za-z\-_]{20,}/,
  },
  {
    name: 'GitHub token pattern',
    re: /gh[pousr]_[0-9A-Za-z]{25,}/,
  },
  {
    name: 'TWStock emergency recovery key pattern',
    re: /TWST-(?!([A-HJ-NP-Z2-9])\1{3}(?:-\1{4}){7}\b)[A-HJ-NP-Z2-9]{4}(?:-[A-HJ-NP-Z2-9]{4}){7}/,
  },
  {
    name: 'Local filesystem path',
    re: new RegExp(
      [
        'file:' + '//' + '/',
        '(?:^|[\\s"\'`(])[A-Za-z]:\\\\',
        '(?:^|[\\s"\'`(])[A-Za-z]:/(?:Users|Documents|Desktop|Program Files|Windows)',
        '/(?:Users|home)/[A-Za-z0-9_.-]+/',
      ].join('|')
    ),
  },
  {
    name: 'Open third-party CORS proxy leak',
    re: /corsproxy\.io|allorigins\.win|codetabs\.com/i,
    skipMd: true,
  },
  {
    name: 'Personal Gmail address leak',
    re: /[A-Za-z0-9._%+-]+@gmail\.com\b/i,
    skipSelf: true,
  },
];

// 4. 自動偵測並合併本機 private/privacy_rules.local.json 嚴格黑名單與私有目錄清潔目標
const localRulesPath = path.join(rootDir, 'private', 'privacy_rules.local.json');
let localRules = [];
let privateCleanTargets = [];
let privateCleanDirs = [];
if (fs.existsSync(localRulesPath)) {
  const rawLocal = JSON.parse(fs.readFileSync(localRulesPath, 'utf8'));
  const patterns = Array.isArray(rawLocal?.patterns) ? rawLocal.patterns : [];
  localRules = patterns
    .filter((p) => p && typeof p.pattern === 'string' && p.pattern.length > 0)
    .map((p) => ({
      name: `[LOCAL] ${p.name || 'Custom rule'}`,
      re: new RegExp(p.pattern, p.flags || ''),
      isLocal: true,
    }));
  if (Array.isArray(rawLocal?.privateCleanTargets)) {
    privateCleanTargets = rawLocal.privateCleanTargets.filter((x) => typeof x === 'string' && x.length > 0);
  }
  if (Array.isArray(rawLocal?.privateCleanDirs)) {
    privateCleanDirs = rawLocal.privateCleanDirs.filter((x) => typeof x === 'string' && x.length > 0);
  }
}

const allContentRules = [...genericRules, ...localRules];
const selfRel = toPosix(path.relative(rootDir, __filename));
const hits = [];

function maskSecretSample(raw) {
  const s = String(raw || '');
  if (!s) return '***';
  if (s.length <= 6) return `${s.slice(0, 1)}***(${s.length})`;
  return `${s.slice(0, 3)}***(${s.length})${s.slice(-2)}`;
}

const TEXT_SKIP_PREFIXES = ['vendor/'];
const TEXT_SKIP_EXACT = new Set(['package-lock.json']);
const BINARY_EXTS = new Set(['.xlsx', '.xls', '.ods', '.numbers', '.png', '.jpg', '.jpeg', '.gif', '.ico', '.pdf', '.zip', '.woff', '.woff2']);

// 5. 掃描外層所有追蹤文字檔
for (const rel of trackedFiles) {
  if (TEXT_SKIP_EXACT.has(rel)) continue;
  if (TEXT_SKIP_PREFIXES.some((p) => rel.startsWith(p))) continue;
  const ext = path.extname(rel).toLowerCase();
  if (BINARY_EXTS.has(ext)) continue;

  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    hits.push({ file: rel, rule: 'Missing tracked file', sample: rel });
    continue;
  }
  const content = fs.readFileSync(full, 'utf8');
  const isSelf = rel === selfRel;

  for (const rule of allContentRules) {
    if (rule.skipMd && ext === '.md') continue;
    if (rule.skipSelf && isSelf) continue;
    const m = content.match(rule.re);
    if (m) {
      hits.push({ file: rel, rule: rule.name, sample: maskSecretSample(m[0]) });
    }
  }
}

// 6. 掃描二進位範例試算表（example/*.xlsx / .xls / .ods / .numbers）
const xlsxFiles = trackedFiles.filter((f) => /\.(xlsx|xls|ods|numbers)$/i.test(f));
if (xlsxFiles.length > 0) {
  const xlsxBox = { window: {}, globalThis: {} };
  xlsxBox.window = xlsxBox;
  xlsxBox.globalThis = xlsxBox;
  vm.runInNewContext(fs.readFileSync(path.join(rootDir, 'vendor', 'xlsx.full.min.js'), 'utf8'), xlsxBox);
  const XLSX = xlsxBox.XLSX || xlsxBox.window.XLSX;
  for (const bx of xlsxFiles) {
    const full = path.join(rootDir, bx);
    assert(fs.existsSync(full), `Missing tracked workbook: ${bx}`);
    const wb = XLSX.read(fs.readFileSync(full), { type: 'buffer' });
    const allTxt = wb.SheetNames.map((sn) => JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1 }))).join('\n');
    for (const rule of allContentRules) {
      const m = allTxt.match(rule.re);
      if (m) hits.push({ file: bx, rule: rule.name, sample: maskSecretSample(m[0]) });
    }
  }
}

// 7. HTML 安全、CSP、ES Module 禁用、中性外掛掛載與內部 _blank rel="opener" 檢查
const htmlFiles = trackedFiles.filter((f) => f.endsWith('.html'));
for (const htmlRel of htmlFiles) {
  const full = path.join(rootDir, htmlRel);
  const html = fs.readFileSync(full, 'utf8');
  const htmlDir = path.dirname(full);

  assert(html.includes('Content-Security-Policy'), `${htmlRel} missing Content-Security-Policy`);
  assert(html.includes("default-src 'self' file:"), `${htmlRel} CSP missing default-src 'self' file:`);
  assert(html.includes('connect-src '), `${htmlRel} CSP missing connect-src`);
  assert(html.includes("object-src 'none'"), `${htmlRel} CSP missing object-src 'none'`);
  assert(html.includes("base-uri 'none'"), `${htmlRel} CSP missing base-uri 'none'`);
  assert(html.includes("form-action 'none'"), `${htmlRel} CSP missing form-action 'none'`);
  assert(
    !/script-src\s+[^;"']*'unsafe-inline'/i.test(html),
    `${htmlRel} CSP script-src must NOT allow 'unsafe-inline'`
  );
  assert(
    !/raw\.githubusercontent\.com/i.test(html),
    `${htmlRel} must NOT allow raw.githubusercontent.com`
  );
  if (htmlRel === 'index.html' || htmlRel === 'guide.html') {
    assert(
      html.includes("connect-src 'none'"),
      `${htmlRel} must maintain connect-src 'none'`
    );
  }
  assert(
    !/<script[^>]+src\s*=\s*["'][^"']*config\.(?:example|local)\.js["']/i.test(html),
    `${htmlRel} must NOT reference config.example.js or config.local.js`
  );
  assert(!/<script[^>]+src\s*=\s*["']https?:\/\//i.test(html), `${htmlRel} must NOT load external CDN scripts`);
  assert(!/<link[^>]+href\s*=\s*["']https?:\/\//i.test(html), `${htmlRel} must NOT load external CDN stylesheets`);
  assert(!/<script[^>]+type\s*=\s*["']module["']/i.test(html), `${htmlRel} must NOT use type="module"`);

  // 禁止公開 HTML 出現 private/ 路徑，僅允許中性外掛掛載點 plugins/local.bundle.js
  assert(!/private\//i.test(html), `${htmlRel} must NOT contain private/ references`);
  const pluginRefs = html.match(/plugins\/[^"' >]+/gi) || [];
  for (const pref of pluginRefs) {
    assert.strictEqual(
      pref,
      'plugins/local.bundle.js',
      `${htmlRel} contains unexpected plugins reference: ${pref}`
    );
  }

  // 內部 target="_blank" 連結必用 rel="opener"（靜態 ./example/ 資料夾連結允許 rel="noopener"）
  const blankTags = html.match(/<a\b[^>]*target=["']_blank["'][^>]*>/gi) || [];
  for (const tag of blankTags) {
    const hm = tag.match(/href=["']([^"']+)["']/i);
    const href = hm ? hm[1] : '';
    if (!href || /^https?:\/\//i.test(href) || /^mailto:/i.test(href)) continue;
    if (/^\.\/example\/?$/i.test(href)) {
      assert(/rel=["']noopener(?:\s+noreferrer)?["']/i.test(tag), `${htmlRel} ./example/ link should use rel="noopener": ${tag}`);
      continue;
    }
    assert(/rel=["']opener["']/i.test(tag), `${htmlRel} internal _blank link must use rel="opener": ${tag}`);
    assert(!/noopener/i.test(tag), `${htmlRel} internal _blank link must not use noopener: ${tag}`);
  }

  // 檢查 <script src> / <link href> 存在且大小寫完全一致
  const assetRe = /<(?:script|link)\b[^>]*(?:src|href)=["']([^"']+)["'][^>]*>/gi;
  let am;
  while ((am = assetRe.exec(html))) {
    const fullTag = am[0];
    const ref = am[1];
    if (/^https?:\/\//i.test(ref) || ref.startsWith('data:') || ref.startsWith('#')) continue;
    if (/onerror\s*=/i.test(fullTag) || /\.local\.js$/i.test(ref) || ref.startsWith('plugins/')) continue;
    const cleanRef = ref.split('?')[0].split('#')[0];
    const targetPath = path.resolve(htmlDir, cleanRef);
    assert(
      existsExactCase(targetPath),
      `${htmlRel} references missing or wrong-case asset: ${ref}`
    );
  }

  // 檢查本機 <a href> 存在性與大小寫一致
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let lm;
  while ((lm = anchorRe.exec(html))) {
    const ref = lm[1];
    if (/^https?:\/\//i.test(ref) || /^mailto:/i.test(ref) || ref.startsWith('#') || ref.startsWith('javascript:')) continue;
    const cleanRef = ref.split('?')[0].split('#')[0];
    if (!cleanRef) continue;
    const targetPath = path.resolve(htmlDir, cleanRef);
    const relFromRoot = toPosix(path.relative(rootDir, targetPath));
    if (fs.existsSync(targetPath)) {
      assert(existsExactCase(targetPath), `${htmlRel} link has wrong filename case: ${ref}`);
    } else {
      assert.fail(`${htmlRel} references missing local page: ${ref}`);
    }
  }
}

// 8. 檢查靜態相對 import / export ... from 路徑存在與大小寫一致
const codeFiles = trackedFiles.filter(
  (f) => (f.startsWith('src/') || f.startsWith('tests/') || f === 'build.mjs') && (f.endsWith('.js') || f.endsWith('.mjs'))
);
const importRe = /(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"](\.{1,2}\/[^'"]+)['"]/g;
for (const rel of codeFiles) {
  const full = path.join(rootDir, rel);
  const content = fs.readFileSync(full, 'utf8');
  const dir = path.dirname(full);
  let im;
  while ((im = importRe.exec(content))) {
    const spec = im[1];
    const target = path.resolve(dir, spec);
    assert(existsExactCase(target), `${rel} imports missing or wrong-case module: ${spec}`);
  }
}

// 9. 換行符一致性檢查
const LF_EXTS = new Set(['.command', '.sh', '.py', '.js', '.mjs', '.json', '.html', '.css', '.md', '.yml', '.yaml']);
for (const rel of trackedFiles) {
  if (rel.startsWith('vendor/') || rel === 'package-lock.json') continue;
  const full = path.join(rootDir, rel);
  if (!fs.existsSync(full)) {
    hits.push({ file: rel, rule: 'Missing tracked file', sample: rel });
    continue;
  }
  const ext = path.extname(rel).toLowerCase();
  const base = path.basename(rel);
  const content = fs.readFileSync(full, 'utf8');
  if (ext === '.bat' || ext === '.ps1') {
    assert(content.includes('\r\n'), `${rel} MUST use CRLF line endings`);
    assert(!content.replace(/\r\n/g, '').includes('\n'), `${rel} MUST NOT contain bare LF line endings`);
  } else if (LF_EXTS.has(ext) || base === '.gitattributes' || base === '.gitignore' || base === 'NOTICE') {
    assert(!content.includes('\r\n'), `${rel} MUST use LF line endings (not CRLF)`);
  }
}

// 10. 若偵測到 private/privacy_rules.local.json，額外執行私有目錄前 3 項清潔檢查
if (localRules.length > 0 && (privateCleanTargets.length > 0 || privateCleanDirs.length > 0)) {
  const cleanChecks = localRules.slice(0, 3);
  const scanTargets = [...privateCleanTargets];
  for (const relDir of privateCleanDirs) {
    const absDir = path.join(rootDir, relDir);
    if (!fs.existsSync(absDir)) continue;
    const walkPriv = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkPriv(full);
        else if (/\.(js|mjs|html|md)$/i.test(entry.name)) {
          scanTargets.push(toPosix(path.relative(rootDir, full)));
        }
      }
    };
    walkPriv(absDir);
  }
  for (const rel of scanTargets) {
    const full = path.join(rootDir, rel);
    if (!fs.existsSync(full)) continue;
    const content = fs.readFileSync(full, 'utf8');
    for (const rule of cleanChecks) {
      const m = content.match(rule.re);
      if (m) hits.push({ file: rel, rule: `${rule.name} (private clean check)`, sample: maskSecretSample(m[0]) });
    }
  }
}

console.log(`Scanned outer tracked files: ${trackedFiles.length}`);
if (localRules.length > 0) {
  console.log(`Merged ${localRules.length} local privacy rules from private/privacy_rules.local.json`);
} else {
  console.log('Local privacy rules not present; ran generic rules only.');
}
assert.strictEqual(hits.length, 0, `Privacy/Security audit FAILED:\n${JSON.stringify(hits, null, 2)}`);
console.log('PRIVACY_AND_SECURITY_AUDIT_PASSED: 0 leaks, 0 API keys, 0 CDN/ESM, CSP/case/EOL OK.');
