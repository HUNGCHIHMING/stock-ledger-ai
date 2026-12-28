#!/usr/bin/env node
/**
 * 打包純使用者版 Release ZIP：release/stock-ledger-ai-v<version>.zip
 * - ZIP 內層根目錄固定為 `stock-ledger-ai/`（不含版號），覆蓋升級時維持本機 file:// 金庫 nsId 路徑不變
 * - 僅白名單複製終端使用者執行所需檔案，驗證零禁入路徑，並輸出 SHA-256 checksums.txt
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
const version = String(pkg.version || '').trim();
if (!/^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`Invalid package.json version: ${version}`);
}

const versionSrc = fs.readFileSync(path.join(__dirname, 'src', 'shared', 'version.js'), 'utf8');
const verMatch = versionSrc.match(/APP_VERSION_NUM\s*=\s*['"]([^'"]+)['"]/);
if (!verMatch || verMatch[1] !== version) {
  throw new Error(
    `Version mismatch: package.json has "${version}", but src/shared/version.js APP_VERSION_NUM has "${verMatch ? verMatch[1] : 'missing'}"`,
  );
}

const now = new Date();
const BUILD_DATE = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function syncChangelogDate(targetVersion, buildDate) {
  const clPath = path.join(__dirname, 'CHANGELOG.md');
  if (!fs.existsSync(clPath)) return;
  const raw = fs.readFileSync(clPath, 'utf8');
  const re = new RegExp(`^(## \\[${escapeRegExp(targetVersion)}\\] - )\\d{4}-\\d{2}-\\d{2}$`, 'm');
  const m = raw.match(re);
  if (!m) {
    console.log(`[release] CHANGELOG.md 未找到 [${targetVersion}] 日期標題，略過自動同步。`);
    return;
  }
  const updated = raw.replace(re, `$1${buildDate}`);
  if (updated !== raw) {
    fs.writeFileSync(clPath, updated.replace(/\r\n/g, '\n'), 'utf8');
    console.log(`[release] 已同步 CHANGELOG.md [${targetVersion}] 日期 -> ${buildDate}`);
  } else {
    console.log(`[release] CHANGELOG.md [${targetVersion}] 日期已是 ${buildDate}`);
  }
}

syncChangelogDate(version, BUILD_DATE);

const releaseDir = path.join(__dirname, 'release');
const innerRootName = 'stock-ledger-ai';
const stageDir = path.join(releaseDir, innerRootName);
const zipFileName = `stock-ledger-ai-v${version}.zip`;
const zipPath = path.join(releaseDir, zipFileName);
const checksumsPath = path.join(releaseDir, 'checksums.txt');

const ROOT_FILES = [
  'index.html',
  'stock.html',
  'analysis.html',
  'guide.html',
  'styles.css',
  'data.example.js',
  'update_prices.py',
  'update_prices.ps1',
  'update_prices.sh',
  'update_prices.command',
  'update_prices.bat',
  'LICENSE',
  'NOTICE',
  'THIRD_PARTY_LICENSES.md',
  'README.md',
  'SECURITY.md',
  'CHANGELOG.md',
];

const VENDOR_FILES = [
  'vendor/tailwind.min.css',
  'vendor/chart.umd.min.js',
  'vendor/lightweight-charts.standalone.production.js',
  'vendor/xlsx.full.min.js',
];

const FORBIDDEN_SEGMENTS = new Set([
  '.git',
  '.github',
  '.agyignore',
  'private',
  'plugins',
  'src',
  'tests',
  'node_modules',
  'dist',
  'release',
  'SPEC.md',
  'CODEBASE_MAP.md',
  'AGENTS.md',
  'DESIGN.md',
  'CONTRIBUTING.md',
  'package.json',
  'package-lock.json',
  'build.mjs',
  'package_release.mjs',
]);

const EXECUTABLE_POSIX_FILES = new Set([
  'update_prices.sh',
  'update_prices.command',
]);

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyRelFile(relPath) {
  const srcPath = path.join(__dirname, ...relPath.split('/'));
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Missing required release file: ${relPath}`);
  }
  const dstPath = path.join(stageDir, ...relPath.split('/'));
  ensureDir(path.dirname(dstPath));
  fs.copyFileSync(srcPath, dstPath);
  if (process.platform !== 'win32' && EXECUTABLE_POSIX_FILES.has(relPath)) {
    fs.chmodSync(dstPath, 0o755);
  }
}

function copyBundles() {
  const jsSrcDir = path.join(__dirname, 'js');
  const jsDstDir = path.join(stageDir, 'js');
  ensureDir(jsDstDir);
  const files = fs.readdirSync(jsSrcDir).filter((name) => {
    if (!name.endsWith('.bundle.js')) return false;
    if (name.endsWith('.local.js')) return false;
    return fs.statSync(path.join(jsSrcDir, name)).isFile();
  });
  if (files.length === 0) {
    throw new Error('No js/*.bundle.js files found. Run `node build.mjs` first.');
  }
  for (const name of files.sort()) {
    fs.copyFileSync(path.join(jsSrcDir, name), path.join(jsDstDir, name));
  }
  return files.length;
}

function copyRelDir(relDir) {
  const srcDir = path.join(__dirname, ...relDir.split('/'));
  if (!fs.existsSync(srcDir)) {
    throw new Error(`Missing required release directory: ${relDir}`);
  }
  const dstDir = path.join(stageDir, ...relDir.split('/'));
  ensureDir(dstDir);
  const walkCopy = (curSrc, curDst) => {
    for (const entry of fs.readdirSync(curSrc, { withFileTypes: true })) {
      const s = path.join(curSrc, entry.name);
      const d = path.join(curDst, entry.name);
      if (entry.isDirectory()) {
        ensureDir(d);
        walkCopy(s, d);
      } else if (entry.isFile()) {
        fs.copyFileSync(s, d);
      }
    }
  };
  walkCopy(srcDir, dstDir);
}

function verifyNoForbidden(rootDir) {
  const violations = [];
  const walk = (curDir) => {
    for (const entry of fs.readdirSync(curDir, { withFileTypes: true })) {
      const full = path.join(curDir, entry.name);
      const rel = path.relative(rootDir, full).split(path.sep).join('/');
      if (FORBIDDEN_SEGMENTS.has(entry.name)) {
        violations.push(rel);
      } else if (
        entry.name.endsWith('.local.js') ||
        entry.name.endsWith('.vault.enc') ||
        /recovery_kit/i.test(entry.name) ||
        /台股完整資料備份|台股帳務與研究筆記|台股資產與研究筆記報告/.test(entry.name) ||
        entry.name === '.env' ||
        entry.name.startsWith('.env.')
      ) {
        violations.push(rel);
      }
      if (entry.isDirectory()) walk(full);
    }
  };
  walk(rootDir);
  if (violations.length > 0) {
    throw new Error(`Forbidden paths detected in staging dir:\n- ${violations.join('\n- ')}`);
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

// 1. Clean & prepare staging dir
ensureDir(releaseDir);
fs.rmSync(stageDir, { recursive: true, force: true });
fs.rmSync(zipPath, { force: true });
fs.rmSync(checksumsPath, { force: true });
ensureDir(stageDir);

// 2. Whitelist copy
for (const rel of ROOT_FILES) copyRelFile(rel);
for (const rel of VENDOR_FILES) copyRelFile(rel);
const bundleCount = copyBundles();
copyRelDir('example');
copyRelDir('docs/images');

// 3. Audit staging dir
verifyNoForbidden(stageDir);

// 4. Create ZIP archive (inner root folder fixed as `stock-ledger-ai/`)
if (process.platform === 'win32') {
  const escapedSrc = stageDir.replace(/'/g, "''");
  const escapedDst = zipPath.replace(/'/g, "''");
  execFileSync(
    'powershell',
    [
      '-NoProfile',
      '-Command',
      `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -Path '${escapedSrc}' -DestinationPath '${escapedDst}' -CompressionLevel Optimal -Force`,
    ],
    { stdio: 'inherit' }
  );
} else {
  execFileSync('zip', ['-r', '-q', zipPath, innerRootName], { cwd: releaseDir, stdio: 'inherit' });
}

// 5. Generate SHA-256 checksums.txt (standard LF format)
const zipSha256 = crypto.createHash('sha256').update(fs.readFileSync(zipPath)).digest('hex');
fs.writeFileSync(checksumsPath, `${zipSha256}  ${zipFileName}\n`, 'utf8');

// 6. Cleanup staging dir & report
fs.rmSync(stageDir, { recursive: true, force: true });
const stat = fs.statSync(zipPath);
console.log(`Packaged ${bundleCount} bundles into ${zipPath} (${formatBytes(stat.size)})`);
console.log(`Inner root folder: ${innerRootName}/`);
console.log(`SHA-256 (${checksumsPath}): ${zipSha256}`);
