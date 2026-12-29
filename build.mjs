import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const watchMode = process.argv.includes('--watch');

const ENTRIES = [
  { entry: 'src/shared/theme_init.js', outfile: 'js/theme-init.bundle.js' },
  { entry: 'src/vault/index.js', outfile: 'js/vault.bundle.js' },
  { entry: 'src/entry/app.js', outfile: 'js/entry.bundle.js' },
  { entry: 'src/guide/app.js', outfile: 'js/guide.bundle.js' },
  { entry: 'src/portfolio/app.js', outfile: 'js/portfolio.bundle.js' },
  { entry: 'src/analysis/app.js', outfile: 'js/analysis.bundle.js' },
  { entry: 'src/dock/index.js', outfile: 'js/dock.bundle.js' },
];

const TARGET = ['chrome100', 'edge100', 'firefox100', 'safari15'];

function formatLocalDate(dateObj) {
  return `${dateObj.getFullYear()}-${String(dateObj.getMonth() + 1).padStart(2, '0')}-${String(dateObj.getDate()).padStart(2, '0')}`;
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
    const dirtySrc = execFileSync('git', ['status', '--porcelain', '--', 'src/'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (!dirtySrc) {
      const committed = execFileSync('git', ['log', '-1', '--format=%cs', '--', 'src/'], {
        cwd: __dirname,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(committed)) return committed;
    }
  } catch (_) {}

  return formatLocalDate(new Date());
}

const BUILD_DATE = resolveBuildDate();

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

const PAGE_BUNDLES = [
  { page: '主題防閃爍初始化', bundle: 'js/theme-init.bundle.js', entry: 'src/shared/theme_init.js' },
  { page: 'index.html', bundle: 'js/entry.bundle.js', entry: 'src/entry/app.js' },
  { page: 'guide.html', bundle: 'js/guide.bundle.js', entry: 'src/guide/app.js' },
  { page: 'stock.html', bundle: 'js/portfolio.bundle.js', entry: 'src/portfolio/app.js' },
  { page: 'analysis.html', bundle: 'js/analysis.bundle.js', entry: 'src/analysis/app.js' },
  { page: '共用導覽列 Dock', bundle: 'js/dock.bundle.js', entry: 'src/dock/index.js' },
  { page: '共用金庫', bundle: 'js/vault.bundle.js', entry: 'src/vault/index.js' },
];

function extractExportsSummary(content) {
  const lines = content.split(/\r?\n/);
  const lineCount = content.endsWith('\n') ? lines.length - 1 : lines.length;
  const items = [];
  let hasReexport = false;
  let hasDefault = false;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const ln = i + 1;
    let m;
    if ((m = line.match(/^export\s+(?:async\s+)?function\s+([A-Za-z0-9_$]+)/))) {
      items.push(`${m[1]}:L${ln}`);
    } else if ((m = line.match(/^export\s+class\s+([A-Za-z0-9_$]+)/))) {
      items.push(`${m[1]}:L${ln}`);
    } else if ((m = line.match(/^export\s+(?:const|let|var)\s+([A-Za-z0-9_$]+)/))) {
      items.push(`${m[1]}:L${ln}`);
    } else if (/^export\s+default\b/.test(line)) {
      if (!hasDefault) {
        items.push(`default:L${ln}`);
        hasDefault = true;
      }
    } else if (/^export\s+(?:\*|\{)/.test(line)) {
      hasReexport = true;
    }
  }

  return { lineCount, items, hasReexport };
}

function listJsFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listJsFiles(full, out);
    else if (/\.(js|mjs)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

function toPosixRel(absPath) {
  return path.relative(__dirname, absPath).split(path.sep).join('/');
}

function generateCodebaseMap() {
  const out = [
    '# CODEBASE_MAP.md（公開核心索引）',
    '',
    `> 由 \`node build.mjs\` 自動產生（${BUILD_DATE}），列於 \`.gitignore\` 不進公開 Repo，請勿手改。`,
    '',
    '## 頁面與打包入口',
    '',
    '| 頁面 | Bundle | 入口 |',
    '| --- | --- | --- |',
  ];

  for (const row of PAGE_BUNDLES) {
    out.push(`| \`${row.page}\` | \`${row.bundle}\` | \`${row.entry}\` |`);
  }

  out.push('', '## 核心原始碼索引（`src/`）');
  const srcRoot = path.resolve(__dirname, 'src');
  if (fs.existsSync(srcRoot)) {
    const groups = fs
      .readdirSync(srcRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b));

    for (const grp of groups) {
      out.push('', `### \`src/${grp}/\``);
      const files = listJsFiles(path.join(srcRoot, grp));
      for (const filePath of files) {
        const rel = toPosixRel(filePath);
        const content = fs.readFileSync(filePath, 'utf8');
        const { lineCount, items, hasReexport } = extractExportsSummary(content);
        let detail;
        if (items.length > 0) {
          detail = items.map((x) => `\`${x}\``).join(', ');
        } else if (hasReexport) {
          detail = 're-exports';
        } else {
          detail = 'entry/side-effect';
        }
        out.push(`- \`${rel}\` (${lineCount}L): ${detail}`);
      }
    }
  }

  out.push('', '## 測試與工具腳本', '');
  const rootScripts = fs
    .readdirSync(__dirname, { withFileTypes: true })
    .filter((d) => d.isFile() && /\.mjs$/i.test(d.name))
    .map((d) => path.join(__dirname, d.name))
    .sort((a, b) => a.localeCompare(b));
  const testScripts = listJsFiles(path.resolve(__dirname, 'tests')).sort((a, b) => a.localeCompare(b));

  for (const filePath of [...rootScripts, ...testScripts]) {
    const rel = toPosixRel(filePath);
    const content = fs.readFileSync(filePath, 'utf8');
    const { lineCount } = extractExportsSummary(content);
    out.push(`- \`${rel}\` (${lineCount}L)`);
  }

  const mapPath = path.resolve(__dirname, 'CODEBASE_MAP.md');
  fs.writeFileSync(mapPath, out.join('\n') + '\n', 'utf8');
  console.log(`[build] 完成自動索引 -> CODEBASE_MAP.md（${out.length} 行）`);
}

async function run() {
  const active = ENTRIES.filter((item) =>
    fs.existsSync(path.resolve(__dirname, item.entry)),
  );

  if (active.length === 0) {
    console.log('[build] 尚無 src/ 入口檔案，略過打包（正常）。');
    return;
  }

  ensureDir(path.resolve(__dirname, 'js'));
  generateCodebaseMap();

  const contexts = [];
  for (const item of active) {
    const options = {
      entryPoints: [path.resolve(__dirname, item.entry)],
      outfile: path.resolve(__dirname, item.outfile),
      bundle: true,
      format: 'iife',
      charset: 'utf8',
      target: TARGET,
      banner: { js: '/*! stock-ledger-ai | Copyright 2026 Alan | Apache-2.0 */' },
      define: {
        __TWSTOCK_BUILD_DATE__: JSON.stringify(BUILD_DATE),
      },
      logLevel: 'info',
      sourcemap: false,
    };

    if (watchMode) {
      const ctx = await esbuild.context(options);
      await ctx.watch();
      contexts.push(ctx);
      console.log(`[build:watch] 已監看 ${item.entry} -> ${item.outfile}`);
    } else {
      await esbuild.build(options);
      console.log(`[build] 完成 ${item.entry} -> ${item.outfile}`);
    }
  }

  if (watchMode && contexts.length > 0) {
    console.log('[build:watch] 持續監看中，按 Ctrl+C 結束。');
  }
}

run().catch((err) => {
  console.error('[build] 失敗：', err);
  process.exit(1);
});
