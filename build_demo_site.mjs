#!/usr/bin/env node
/**
 * 建置 GitHub Pages 專用之「線上互動示範站」靜態輸出 -> dist/demo-site/
 * - 選項 A：根目錄 HTML、js/*.bundle.js 與 Release ZIP 維持 100% 純淨，不含 demo.bundle.js / demo-snapshot.js
 * - 若存在真實快照（src/demo/real_snapshot.local.json 或 --snapshot <path>），輸出為 dist/demo-site/js/demo-snapshot.js
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const outDir = path.join(__dirname, 'dist', 'demo-site');

const TARGET = ['chrome100', 'edge100', 'firefox100', 'safari15'];
const HTML_PAGES = ['index.html', 'stock.html', 'analysis.html', 'guide.html'];
const COPY_ROOT_FILES = ['styles.css', 'data.example.js'];
const COPY_DIRS = ['vendor', 'example', 'docs/images'];

function parseSnapshotArg(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--snapshot' && argv[i + 1]) {
      return path.resolve(argv[i + 1]);
    }
  }
  return path.join(__dirname, 'src', 'demo', 'real_snapshot.local.json');
}

function resolveBuildDate() {
  const envDate = String(process.env.TWSTOCK_BUILD_DATE || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(envDate)) return envDate;
  const epochRaw = String(process.env.SOURCE_DATE_EPOCH || '').trim();
  if (/^\d+$/.test(epochRaw)) {
    const d = new Date(Number(epochRaw) * 1000);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  try {
    const committed = execFileSync('git', ['log', '-1', '--format=%cs', '--', 'src/'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(committed)) return committed;
  } catch (_) {}
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyDirRecursive(srcDir, dstDir) {
  ensureDir(dstDir);
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const dstPath = path.join(dstDir, entry.name);
    if (entry.isDirectory()) copyDirRecursive(srcPath, dstPath);
    else if (entry.isFile()) fs.copyFileSync(srcPath, dstPath);
  }
}

function transformHtmlForDemo(rawHtml, pageName) {
  let html = rawHtml;
  const cspConnectRe = /connect-src\s+[^;]+;/i;
  if (!cspConnectRe.test(html)) {
    throw new Error(`${pageName} missing CSP connect-src directive`);
  }
  html = html.replace(cspConnectRe, "connect-src 'none';");
  html = html.replace(/<html(\s|>)/i, '<html data-demo="1"$1');
  const vaultTag = '<script defer src="js/vault.bundle.js"></script>';
  if (!html.includes(vaultTag)) {
    throw new Error(`${pageName} missing expected script tag: ${vaultTag}`);
  }
  html = html.replace(
    vaultTag,
    `<script defer src="js/demo-snapshot.js"></script>\n  <script defer src="js/demo.bundle.js"></script>\n  ${vaultTag}`
  );
  html = html.replace(/[ \t]*<script defer src="plugins\/local\.bundle\.js"><\/script>\r?\n?/g, '');
  html = html.replace(/[ \t]*<script defer src="data\.local\.js"><\/script>\r?\n?/g, '');
  html = html.replace(/<title>([^<]+)<\/title>/i, '<title>$1（線上互動示範）</title>');
  return html;
}

function writeSnapshotScript(snapshotPath) {
  const dstPath = path.join(outDir, 'js', 'demo-snapshot.js');
  if (fs.existsSync(snapshotPath)) {
    const raw = fs.readFileSync(snapshotPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.snapshotDate && parsed.stocks && parsed.market) {
      const content = `/*! stock-ledger-ai demo real snapshot | snapshotDate=${parsed.snapshotDate} */\nglobalThis.__TWSTOCK_DEMO_REAL_SNAPSHOT__ = ${JSON.stringify(parsed)};\n`;
      fs.writeFileSync(dstPath, content, 'utf8');
      console.log(`[build:demo] 已注入真實歷史快照（snapshotDate=${parsed.snapshotDate}，${(content.length / 1024).toFixed(1)} KB）`);
      return;
    }
  }
  fs.writeFileSync(
    dstPath,
    '/*! stock-ledger-ai demo real snapshot (fallback synthetic) */\nglobalThis.__TWSTOCK_DEMO_REAL_SNAPSHOT__ = null;\n',
    'utf8'
  );
  console.log('[build:demo] 未偵測到真實快照檔，改用純確定性模擬保底資料。');
}

async function run() {
  const buildDate = resolveBuildDate();
  const snapshotPath = parseSnapshotArg(process.argv.slice(2));
  if (fs.existsSync(outDir)) {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  ensureDir(path.join(outDir, 'js'));

  const jsSrcDir = path.join(__dirname, 'js');
  const jsFiles = fs.readdirSync(jsSrcDir).filter((name) => {
    if (!name.endsWith('.bundle.js')) return false;
    if (name.endsWith('.local.js') || name === 'demo.bundle.js') return false;
    return fs.statSync(path.join(jsSrcDir, name)).isFile();
  });
  if (jsFiles.length === 0) {
    throw new Error('js/*.bundle.js not found. Please run `node build.mjs` first.');
  }
  for (const name of jsFiles.sort()) {
    fs.copyFileSync(path.join(jsSrcDir, name), path.join(outDir, 'js', name));
  }

  writeSnapshotScript(snapshotPath);

  await esbuild.build({
    entryPoints: [path.join(__dirname, 'src', 'demo', 'index.js')],
    outfile: path.join(outDir, 'js', 'demo.bundle.js'),
    bundle: true,
    format: 'iife',
    charset: 'utf8',
    target: TARGET,
    banner: { js: '/*! stock-ledger-ai demo | Copyright 2026 Alan | Apache-2.0 */' },
    define: {
      __TWSTOCK_BUILD_DATE__: JSON.stringify(buildDate),
    },
    logLevel: 'info',
    sourcemap: false,
  });

  for (const rel of COPY_ROOT_FILES) {
    const src = path.join(__dirname, rel);
    if (!fs.existsSync(src)) throw new Error(`Missing required file: ${rel}`);
    fs.copyFileSync(src, path.join(outDir, rel));
  }
  for (const dir of COPY_DIRS) {
    const src = path.join(__dirname, dir);
    if (!fs.existsSync(src)) throw new Error(`Missing required directory: ${dir}`);
    copyDirRecursive(src, path.join(outDir, dir));
  }

  for (const page of HTML_PAGES) {
    const raw = fs.readFileSync(path.join(__dirname, page), 'utf8');
    fs.writeFileSync(path.join(outDir, page), transformHtmlForDemo(raw, page).replace(/\r\n/g, '\n'), 'utf8');
  }
  fs.writeFileSync(path.join(outDir, '.nojekyll'), '', 'utf8');

  console.log(`[build:demo] 完成線上互動示範站建置 -> dist/demo-site/（含 ${jsFiles.length} 支核心 bundle + demo-snapshot.js + demo.bundle.js）`);
}

run().catch((err) => {
  console.error('[build:demo] 失敗：', err);
  process.exit(1);
});
