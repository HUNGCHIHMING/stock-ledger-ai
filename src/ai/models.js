import { getEffectiveConfig, saveConfig, sanitizeApiKey } from './config.js';

const DEPRECATED_RE = /(?:^|[\s\-_.:/])(deprecated|legacy|retired|discontinued|preview-old|old|archive|archived|babbage|davinci)(?:$|[\s\-_.:/])/i;
const FAST_KW_RE = /(?:^|[\s\-_.:/])(flash|haiku|luna|hydrogen|helium|mini|nano|lite|turbo|fast|small|air|instant)(?:$|[\s\-_.:/])|:(?:[1-9]|1[0-4])b\b/i;
const DEEP_KW_RE = /(?:^|[\s\-_.:/])(reason|reasoner|reasoning|thinking|think|r1|fable|opus|astra|carbon|pro|ultra|max|deep|heavy)(?:$|[\s\-_.:/])|^o\d/i;
const FORCE_DEEP_RE = /(?:^|[\s\-_.:/])(reasoner|reasoning|thinking|think|fable|opus|astra|carbon)(?:$|[\s\-_.:/])/i;
const NON_ANALYSIS_ID_RE = /(?:banana|imagen|veo|lyria|omni|dall-e|sora|whisper|moderation|embedding|aqa|tts|transcribe|realtime|audio|speech|music|robotics|computer-use|bisociative|codex|babbage|davinci|learnlm|shield|guard|embed|instruct(?=$|[-_])|image-generation|(?:^|[-_.:/])image(?:$|[-_.:/])|(?:^|[-_.:/])video(?:$|[-_.:/])|(?:^|[-_.:/])live(?:$|[-_.:/])|(?:^|[-_.:/])vision(?:$|[-_.:/])|search-api|decision)/i;
const NON_ANALYSIS_META_RE = /(?:nano[\s\-_]*banana|image\s*generation|generate\s*images?|image\s*editing|text[\s\-]*to[\s\-]*speech|text[\s\-]*to[\s\-]*image|video\s*generation|video\s*editing|generate\s*videos?|music\s*generation|audio\s*generation|speech\s*synthesis|computer\s*use|robotics|embedding\s*model)/i;

const FLOATING_ALIAS_RE = /(?:-latest$|^chatgpt-)/i;
const MAINLINE_GEMINI_RE = /^gemini-(\d+(?:\.\d+)?)-(?:flash-lite|[a-z]+)(?:-(?:preview|thinking|exp)(?:-\d{2}-\d{2})?)?(?:-\d{3})?$/i;
const MAINLINE_CLAUDE_RE = /^claude-(?:[a-z]+-\d+(?:[-.]\d+)?|\d+(?:[-.]\d+)?-[a-z]+)(?:-\d{8})?$/i;
const MAINLINE_OPENAI_GPT_RE = /^gpt-(\d+(?:\.\d+)?)(o)?(?:-[a-z]{3,10})?(?:-\d{4}-\d{2}-\d{2})?$/i;
const MAINLINE_OPENAI_O_RE = /^o([1-9]\d*)(?:-(?:pro|mini))?(?:-\d{4}-\d{2}-\d{2})?$/i;
const MAINLINE_DEEPSEEK_RE = /^deepseek-(?:chat|reasoner|v\d+(?:\.\d+)?|r\d+(?:\.\d+)?)$/i;
const CLOUD_STRICT_PROVS = new Set(['gemini', 'claude', 'openai']);
const MIN_INPUT_TOKENS = 128000;
const MIN_OUTPUT_TOKENS = 8192;

export function matchesMainlineGrammar(prov, id) {
  const s = String(id || '').trim();
  if (!s) return false;
  if (prov === 'gemini') return MAINLINE_GEMINI_RE.test(s);
  if (prov === 'claude') return MAINLINE_CLAUDE_RE.test(s);
  if (prov === 'openai') {
    return MAINLINE_OPENAI_GPT_RE.test(s) || MAINLINE_OPENAI_O_RE.test(s) || MAINLINE_DEEPSEEK_RE.test(s);
  }
  return true;
}

export function extractCanonicalModelKey(prov, id) {
  let s = String(id || '').trim().toLowerCase();
  if (!s) return '';
  if (!CLOUD_STRICT_PROVS.has(prov)) return s;
  let prev = '';
  while (s !== prev) {
    prev = s;
    s = s
      .replace(/-(?:20\d{2}-\d{2}-\d{2}|\d{8})$/, '')
      .replace(/-\d{3}$/, '')
      .replace(/-(?:preview|exp)(?:-\d{2}-\d{2})?$/, '');
  }
  return s;
}

export function isSuitableForStockAnalysis(prov, id, meta = null) {
  const idLower = String(id || '').toLowerCase().trim();
  if (!idLower) return false;
  if (FLOATING_ALIAS_RE.test(idLower)) return false;
  if (NON_ANALYSIS_ID_RE.test(idLower)) return false;
  const displayLower = String(meta?.displayName || meta?.display_name || '').toLowerCase();
  const descLower = String(meta?.description || '').toLowerCase();
  if ((displayLower || descLower) && NON_ANALYSIS_META_RE.test(`${displayLower} ${descLower}`)) {
    return false;
  }
  const inLim = Number(meta?.inputTokenLimit) || 0;
  if (inLim > 0 && inLim < MIN_INPUT_TOKENS) return false;
  const outLim = Number(meta?.outputTokenLimit) || 0;
  if (outLim > 0 && outLim < MIN_OUTPUT_TOKENS) return false;
  if (prov === 'gemini' && !idLower.includes('gemini')) {
    return false;
  }
  return true;
}

function filterByMainlineWithFallback(prov, list) {
  const suitable = (list || []).filter((item) => item && item.id && isSuitableForStockAnalysis(prov, item.id, item));
  if (!CLOUD_STRICT_PROVS.has(prov)) return suitable;
  const strict = suitable.filter((item) => matchesMainlineGrammar(prov, item.id));
  // 安全閥 A：廠商大改名導致主線正規表示式篩完為 0 筆時，自動降級為「第 2 層規格門檻＋黑名單」，防選單空白
  return strict.length > 0 ? strict : suitable;
}

function normalizeTimestampMs(raw) {
  if (raw === null || raw === undefined || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    // Unix seconds (< 1e12) -> ms
    return raw < 1e12 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return 0;
    if (/^\d{9,13}$/.test(trimmed)) {
      const n = Number(trimmed);
      return n < 1e12 ? n * 1000 : n;
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  return 0;
}

export function isDeprecatedOrLegacyModel(id, meta = null) {
  if (meta && (meta.deprecated === true || meta.legacy === true || meta.retired === true)) {
    return true;
  }
  const s = String(id || '').toLowerCase();
  if (!s) return false;
  return DEPRECATED_RE.test(s);
}

export function extractModelReleaseTimestamp(id, meta = null, now = new Date()) {
  const refNow = now instanceof Date ? now : new Date(now || Date.now());

  // 優先順序 ①：API 回傳的時間戳欄位
  if (meta && typeof meta === 'object') {
    const apiCandidates = [
      meta.createdAtMs,
      meta.created,
      meta.created_at,
      meta.releasedAt,
      meta.release_date,
      meta.releaseDate,
      meta.modified_at,
    ];
    for (const c of apiCandidates) {
      const ts = normalizeTimestampMs(c);
      if (ts > Date.UTC(2019, 0, 1)) {
        return { ts, source: 'api' };
      }
    }
  }

  // 優先順序 ②：模型 ID 內嵌日期碼（YYYY-MM-DD / YYYYMMDD / YYYY-MM / YY-MM / preview-MM-DD）
  const s = String(id || '');

  const mYmdDash = s.match(/(?:^|[^0-9])(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/);
  if (mYmdDash) {
    return {
      ts: Date.UTC(Number(mYmdDash[1]), Number(mYmdDash[2]) - 1, Number(mYmdDash[3])),
      source: 'id',
    };
  }

  const mYmd = s.match(/(?:^|[^0-9])(20\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/);
  if (mYmd) {
    return {
      ts: Date.UTC(Number(mYmd[1]), Number(mYmd[2]) - 1, Number(mYmd[3])),
      source: 'id',
    };
  }

  const mYm = s.match(/(?:^|[^0-9])(20\d{2})-(0[1-9]|1[0-2])(?:$|[^0-9])/);
  if (mYm) {
    return {
      ts: Date.UTC(Number(mYm[1]), Number(mYm[2]) - 1, 15),
      source: 'id',
    };
  }

  const mYyMm = s.match(/(?:^|[-_])([2-9]\d)-(0[1-9]|1[0-2])(?:$|[-_])/);
  if (mYyMm) {
    const yy = Number(mYyMm[1]);
    const mm = Number(mYyMm[2]);
    if (yy >= 20 && yy <= 99) {
      return {
        ts: Date.UTC(2000 + yy, mm - 1, 15),
        source: 'id',
      };
    }
  }

  const mMmDd = s.match(/(?:preview|exp)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])(?:$|[^0-9])/i);
  if (mMmDd) {
    const refYear = refNow.getUTCFullYear();
    const mm = Number(mMmDd[1]);
    const dd = Number(mMmDd[2]);
    let ts = Date.UTC(refYear, mm - 1, dd);
    if (ts > refNow.getTime() + 30 * 86400000) {
      ts = Date.UTC(refYear - 1, mm - 1, dd);
    }
    return { ts, source: 'id' };
  }

  return { ts: 0, source: 'none' };
}

export function parseModelDateScore(id, createdAtMs = 0, now = new Date()) {
  return extractModelReleaseTimestamp(id, { createdAtMs }, now).ts;
}

export function extractModelFamilyKey(prov, id) {
  const s = String(id || '').toLowerCase().trim();
  if (!s) return 'default';
  if (prov === 'gemini') return 'gemini';
  if (prov === 'claude') return 'claude';
  if (prov === 'openai') {
    if (/^o\d/.test(s)) return 'o-series';
    if (s.startsWith('gpt-') || s.startsWith('chatgpt-')) return 'gpt';
    if (s.startsWith('deepseek-')) return 'deepseek';
    const seg = s.split(/[-_:]/)[0];
    return seg || 'openai';
  }
  if (prov === 'ollama') {
    const base = s.split(':')[0] || s;
    return base.replace(/\d+(?:\.\d+)?$/, '').replace(/[-_]+$/, '') || base;
  }
  return s.split(/[-_:]/)[0] || 'default';
}

export function parseModelVersionScore(prov, id) {
  const s = String(id || '').toLowerCase();
  if (prov === 'gemini') {
    const m = s.match(/gemini-(\d+)(?:\.(\d+))?/);
    if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) * 10 : 0);
    if (s.includes('gemini-exp')) return 240;
    if (s.includes('latest')) return 260;
    return 0;
  }
  if (prov === 'claude') {
    const m1 = s.match(/claude-[a-z]+-(\d+)(?:[-.](\d+))?/);
    if (m1) return Number(m1[1]) * 100 + (m1[2] ? Number(m1[2]) * 10 : 0);
    const m2 = s.match(/claude-(\d+)(?:[-.](\d+))?-[a-z]+/);
    if (m2) return Number(m2[1]) * 100 + (m2[2] ? Number(m2[2]) * 10 : 0);
    const m3 = s.match(/claude-(\d+)(?:[-.](\d+))?/);
    if (m3) return Number(m3[1]) * 100 + (m3[2] ? Number(m3[2]) * 10 : 0);
    return 0;
  }
  if (prov === 'openai') {
    const mGpt = s.match(/gpt-(\d+)(?:\.(\d+))?(o)?/);
    if (mGpt) {
      const maj = Number(mGpt[1]) * 100;
      const min = mGpt[2] ? Number(mGpt[2]) * 10 : 0;
      const isO = mGpt[3] ? 5 : 0;
      return maj + min + isO;
    }
    const mO = s.match(/^o(\d+)(?:\.(\d+))?/);
    if (mO) return 400 + Number(mO[1]) * 12 + (mO[2] ? Number(mO[2]) : 0);
    if (s.startsWith('chatgpt-4o')) return 406;
    const mAny = s.match(/(\d+)(?:\.(\d+))?/);
    if (mAny) return Number(mAny[1]) * 100 + (mAny[2] ? Number(mAny[2]) * 10 : 0);
    return 0;
  }
  if (prov === 'ollama') {
    const base = s.split(':')[0] || s;
    const m = base.match(/(\d+)(?:\.(\d+))?/);
    if (m) return Number(m[1]) * 100 + (m[2] ? Number(m[2]) * 10 : 0);
    return 0;
  }
  const mGen = s.match(/(\d+)(?:\.(\d+))?/);
  return mGen ? Number(mGen[1]) * 100 + (mGen[2] ? Number(mGen[2]) * 10 : 0) : 0;
}

export function parseModelTierRank(prov, id) {
  const s = String(id || '').toLowerCase();
  if (prov === 'gemini') {
    if (s.includes('neon')) return 92;
    if (s.includes('carbon') || s.includes('ultra')) return 90;
    if (s.includes('pro')) return 85;
    if (s.includes('hydrogen') || s.includes('helium')) return 74;
    if (s.includes('flash-lite') || s.includes('lite')) return 55;
    if (s.includes('flash')) return 72;
    return 80;
  }
  if (prov === 'claude') {
    if (s.includes('sonnet')) return 92;
    if (s.includes('opus')) return 88;
    if (s.includes('fable')) return 86;
    if (s.includes('haiku')) return 70;
    return 60;
  }
  if (prov === 'openai') {
    if (s.includes('sol')) return 92;
    if (s.includes('astra') || s.includes('pro')) return 90;
    if (s.includes('terra')) return 82;
    if (s.includes('luna') || s.includes('nano')) return 58;
    if (s.includes('mini')) return 70;
    return 85;
  }
  return 60;
}

export function isDatedSnapshotId(id) {
  return /(?:20\d{2}-?\d{2}-?\d{2}|-\d{3}$|-preview-|-exp-)/.test(String(id || ''));
}

export function sortModelsNewestFirst(prov, entries, now = new Date()) {
  return [...(entries || [])].sort((a, b) => {
    const itemA = typeof a === 'string' ? { id: a } : (a || {});
    const itemB = typeof b === 'string' ? { id: b } : (b || {});
    const idA = String(itemA.id || '');
    const idB = String(itemB.id || '');
    const vA = parseModelVersionScore(prov, idA);
    const vB = parseModelVersionScore(prov, idB);
    const dA = extractModelReleaseTimestamp(idA, itemA, now).ts;
    const dB = extractModelReleaseTimestamp(idB, itemB, now).ts;

    if (prov === 'ollama') {
      if (dB !== dA) return dB - dA;
      if (vB !== vA) return vB - vA;
      return idA.localeCompare(idB);
    }

    if (prov === 'openai') {
      if (vB !== vA) return vB - vA;
      if (dB !== dA) return dB - dA;
      const snapDiff = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
      if (snapDiff !== 0) return snapDiff;
      const tDiff = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
      if (tDiff !== 0) return tDiff;
      return idB.localeCompare(idA);
    }

    // Gemini & Claude：依世代版本號由新到舊 → 同世代依發布時間由新到舊 → 穩定別名優先於日期快照 → 同版型等級排序
    if (vB !== vA) return vB - vA;
    if (prov === 'claude') {
      const snapDiff = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
      if (dB !== dA && Math.abs(dB - dA) > 86400000 * 14) return dB - dA;
      if (snapDiff !== 0) return snapDiff;
      const tDiff = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
      if (tDiff !== 0) return tDiff;
      if (dB !== dA) return dB - dA;
      return idB.localeCompare(idA);
    }

    const expA = /(?:preview|exp)/.test(idA.toLowerCase()) ? 1 : 0;
    const expB = /(?:preview|exp)/.test(idB.toLowerCase()) ? 1 : 0;
    if (expA !== expB) return expA - expB;
    const snapDiff = Number(isDatedSnapshotId(idA)) - Number(isDatedSnapshotId(idB));
    if (snapDiff !== 0) return snapDiff;
    if (dB !== dA) return dB - dA;
    const tDiff = parseModelTierRank(prov, idB) - parseModelTierRank(prov, idA);
    if (tDiff !== 0) return tDiff;
    return idB.localeCompare(idA);
  });
}

export function formatYearMonthTag(id, createdAtMs = 0, now = new Date()) {
  const ms = extractModelReleaseTimestamp(id, { createdAtMs }, now).ts;
  if (!ms || ms < Date.UTC(2020, 0, 1)) return '';
  const d = new Date(ms);
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function classifyModelCapability(prov, id, meta = null) {
  const s = `${String(id || '')} ${String(meta?.displayName || '')}`.trim().toLowerCase();
  const isLocal = prov === 'ollama';
  const isFast = FAST_KW_RE.test(s) && !FORCE_DEEP_RE.test(s);
  const isDeep = !isFast && (DEEP_KW_RE.test(s) || FORCE_DEEP_RE.test(s));

  let capability = '均衡主力';
  let tone = 'balanced';
  let desc = isLocal
    ? '資料完全不離開本機，適合隱私優先的日常看盤與問答。'
    : '速度與推論深度均衡，適合每日個股診斷與盤後整理。';

  if (isDeep) {
    capability = '深度思考';
    tone = 'deep';
    desc = isLocal
      ? '本機強化推論模型，適合長篇情境與大盤邏輯推演。'
      : '適合長篇財報拆解、複雜大盤推演與多因子比對。';
  } else if (isFast) {
    capability = '高速省費';
    tone = 'fast';
    desc = isLocal
      ? '低記憶體佔用、回應迅速，適合日常快速掃描。'
      : '回應快、額度寬鬆，適合日常看盤與高頻摘要。';
  }

  const extras = [];
  const inLim = Number(meta && meta.inputTokenLimit) || 0;
  if (inLim >= 1000000) extras.push(`${Math.round(inLim / 1000000)}M長文`);
  if (meta && meta.paramSize) extras.push(String(meta.paramSize));
  if (/(?:^|[-_])(preview|exp)(?:$|[-_])/i.test(String(id || ''))) extras.push('預覽版');

  return {
    capability,
    tone,
    desc: extras.length > 0 ? `${desc}（${extras.join('・')}）` : desc,
    extras,
  };
}

export function describeModelTrait(prov, id, meta = null, now = new Date()) {
  const info = classifyModelCapability(prov, id, meta);
  const parts = [info.capability, ...info.extras];
  const ym = formatYearMonthTag(id, Number(meta?.createdAtMs) || 0, now);
  if (ym) parts.push(ym);
  if (isDeprecatedOrLegacyModel(id, meta)) parts.push('較舊／已停用');
  return parts.filter(Boolean).join('・');
}

export function formatModelOptionLabel(prov, id, meta = null, now = new Date()) {
  const trait = describeModelTrait(prov, id, meta, now);
  return trait ? `${id}（${trait}）` : id;
}

export function filterRecentModels(prov, entries, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
  const windowMonths = Number.isFinite(opts.windowMonths) && opts.windowMonths > 0 ? opts.windowMonths : 12;
  const keepGenerations = Number.isFinite(opts.keepGenerations) && opts.keepGenerations > 0 ? opts.keepGenerations : 2;
  const includeOlder = Boolean(opts.includeOlder);
  const metaMap = opts.metaMap && typeof opts.metaMap === 'object' ? opts.metaMap : {};

  const cutoffDate = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  cutoffDate.setUTCMonth(cutoffDate.getUTCMonth() - windowMonths);
  const cutoffMs = cutoffDate.getTime();
  const cutoffIso = cutoffDate.toISOString().slice(0, 10);
  const referenceDateIso = now.toISOString().slice(0, 10);

  const normalized = (entries || [])
    .map((e) => {
      if (typeof e === 'string') return { id: e, ...(metaMap[e] || {}) };
      if (!e || !e.id) return null;
      return { ...(metaMap[e.id] || {}), ...e };
    })
    .filter((e) => e && e.id);

  const isCloudStrict = CLOUD_STRICT_PROVS.has(prov);

  // 計算全部非停用模型的最高主世代（供有日期與無日期兩條路徑共同收斂）
  const familyMajorsAll = new Map();
  const familyMajorsUndated = new Map();
  for (const item of normalized) {
    if (isDeprecatedOrLegacyModel(item.id, item)) continue;
    const rel = extractModelReleaseTimestamp(item.id, item, now);
    const fam = extractModelFamilyKey(prov, item.id);
    const v = parseModelVersionScore(prov, item.id);
    const major = v >= 100 ? Math.floor(v / 100) : 0;
    if (major > 0) {
      if (!familyMajorsAll.has(fam)) familyMajorsAll.set(fam, 0);
      if (major > familyMajorsAll.get(fam)) familyMajorsAll.set(fam, major);
      if (rel.ts === 0) {
        if (!familyMajorsUndated.has(fam)) familyMajorsUndated.set(fam, new Set());
        familyMajorsUndated.get(fam).add(major);
      }
    }
  }
  const familyAllowedMajors = new Map();
  for (const [fam, majorSet] of familyMajorsUndated.entries()) {
    const descMajors = Array.from(majorSet).sort((a, b) => b - a);
    familyAllowedMajors.set(fam, new Set(descMajors.slice(0, keepGenerations)));
  }

  const recentCandidates = [];
  const older = [];
  for (const item of normalized) {
    const rel = extractModelReleaseTimestamp(item.id, item, now);
    const fam = extractModelFamilyKey(prov, item.id);
    const vScore = parseModelVersionScore(prov, item.id);
    const major = vScore >= 100 ? Math.floor(vScore / 100) : 0;
    const maxFamilyMajor = familyMajorsAll.get(fam) || 0;
    const deprecated = isDeprecatedOrLegacyModel(item.id, item);

    let isRecent = true;
    let filterReason = 'recent';

    if (deprecated) {
      isRecent = false;
      filterReason = 'deprecated';
    } else if (rel.ts > 0) {
      if (rel.ts < cutoffMs) {
        isRecent = false;
        filterReason = 'older_than_12m';
      } else if (isCloudStrict && maxFamilyMajor >= 3 && major > 0 && major < maxFamilyMajor - 1) {
        isRecent = false;
        filterReason = 'older_generation';
      } else {
        isRecent = true;
        filterReason = rel.source === 'api' ? 'recent_api_date' : 'recent_id_date';
      }
    } else {
      const allowedMajors = familyAllowedMajors.get(fam);
      if (isCloudStrict && maxFamilyMajor > 0 && vScore === 0) {
        isRecent = false;
        filterReason = 'older_generation';
      } else if (major > 0 && allowedMajors && allowedMajors.size > 0 && !allowedMajors.has(major)) {
        isRecent = false;
        filterReason = 'older_generation';
      } else {
        isRecent = true;
        filterReason = 'latest_generation';
      }
    }

    const enriched = {
      ...item,
      createdAtMs: rel.ts,
      releaseSource: rel.source,
      familyKey: fam,
      versionScore: vScore,
      isRecent,
      isOlder: !isRecent,
      filterReason,
    };
    if (isRecent) recentCandidates.push(enriched);
    else older.push(enriched);
  }

  // 第 3 層：同款分身去重（已有 GA 正式版就隱藏 preview/exp/-001/日期快照；無 GA 則保留最新 preview）
  const recent = [];
  const seenCanonical = new Set();
  for (const item of recentCandidates) {
    const canonKey = extractCanonicalModelKey(prov, item.id);
    if (isCloudStrict && canonKey && seenCanonical.has(canonKey)) {
      older.push({
        ...item,
        isRecent: false,
        isOlder: true,
        filterReason: 'duplicate_variant',
      });
      continue;
    }
    if (canonKey) seenCanonical.add(canonKey);
    recent.push(item);
  }

  const fallbackToAll = !includeOlder && recent.length === 0 && older.length > 0;
  const visible = includeOlder ? [...recent, ...older] : fallbackToAll ? [...older] : [...recent];

  return {
    visible,
    recent,
    older,
    fallbackToAll,
    totalCount: normalized.length,
    olderCount: older.length,
    cutoffIso,
    referenceDateIso,
  };
}

export function buildDynamicModelCatalog(prov, entries, opts = {}) {
  const now = opts.now instanceof Date ? opts.now : new Date(opts.now || Date.now());
  const metaMap = opts.metaMap && typeof opts.metaMap === 'object' ? opts.metaMap : {};
  const advisorNote = opts.advisorNote && typeof opts.advisorNote === 'object' ? opts.advisorNote : null;

  const dedupedRaw = [];
  const seen = new Set();
  for (const raw of entries || []) {
    const obj = typeof raw === 'string' ? { id: raw, ...(metaMap[raw] || {}) } : { ...(metaMap[raw?.id] || {}), ...(raw || {}) };
    if (!obj.id || seen.has(obj.id)) continue;
    seen.add(obj.id);
    dedupedRaw.push(obj);
  }
  const deduped = filterByMainlineWithFallback(prov, dedupedRaw);

  const sorted = sortModelsNewestFirst(prov, deduped, now);
  const filtered = filterRecentModels(prov, sorted, { ...opts, now, metaMap: {} });

  const decorate = (item) => {
    const cls = classifyModelCapability(prov, item.id, item);
    const ymTag = formatYearMonthTag(item.id, item.createdAtMs, now);
    const noSamplingParams = prov === 'claude' && parseModelVersionScore('claude', item.id) >= 470;
    return {
      id: item.id,
      displayName: item.displayName || '',
      inputTokenLimit: Number(item.inputTokenLimit) || 0,
      paramSize: item.paramSize || '',
      capability: cls.capability,
      capabilityTone: cls.tone,
      desc: cls.desc,
      extras: cls.extras,
      ymTag,
      isRecent: item.isRecent,
      isOlder: item.isOlder,
      filterReason: item.filterReason,
      createdAtMs: item.createdAtMs,
      releaseSource: item.releaseSource,
      familyKey: item.familyKey,
      versionScore: item.versionScore,
      noSamplingParams,
      statusTags: [],
      tags: [],
      isLatest: false,
    };
  };

  const recentItems = filtered.recent.map(decorate);
  const olderItems = filtered.older.map(decorate);

  // 計算動態「最新」狀態標籤（官方 API 未提供推薦欄位，不自行臆測「推薦」，由使用者自選）
  const recentDated = recentItems.filter((m) => m.createdAtMs > 0);
  const maxDateMs = recentDated.length ? Math.max(...recentDated.map((m) => m.createdAtMs)) : 0;
  const maxVersion = recentItems.length ? Math.max(...recentItems.map((m) => m.versionScore || 0)) : 0;

  for (const m of recentItems) {
    if (m.createdAtMs > 0 && maxDateMs > 0) {
      if (maxDateMs - m.createdAtMs <= 90 * 86400000) m.isLatest = true;
    } else if (maxVersion > 0 && m.versionScore === maxVersion) {
      m.isLatest = true;
    } else if (maxVersion === 0 && recentItems[0]?.id === m.id) {
      m.isLatest = true;
    }
  }

  const finalizeTags = (m) => {
    const statusTags = [];
    const tags = [];
    const advId = m.id;
    const advEntry = advisorNote && advisorNote.models && advisorNote.models[advId] ? advisorNote.models[advId] : null;
    const isPrimary = Boolean(advisorNote && advisorNote.primary === advId);
    const isDaily = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.daily === advId && !isPrimary);
    const isDeep = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.deep === advId);
    const isBudget = Boolean(advisorNote && advisorNote.picks && advisorNote.picks.budget === advId);
    const isRecommended = isPrimary || isDaily || isDeep || isBudget;
    const isAvoid = Boolean(
      advisorNote &&
        !isRecommended &&
        Array.isArray(advisorNote.avoid) &&
        advisorNote.avoid.includes(advId)
    );

    if (isPrimary) {
      statusTags.push('主力推薦');
      tags.push({ text: '⭐ 主力推薦', kind: 'advisor-primary' });
    }
    if (isDaily) {
      statusTags.push('日常高CP');
      tags.push({ text: '⚡ 日常高CP', kind: 'advisor-daily' });
    }
    if (isDeep) {
      statusTags.push('財報首選');
      tags.push({ text: '📘 財報首選', kind: 'advisor-deep' });
    }
    if (isBudget) {
      statusTags.push('省錢首選');
      tags.push({ text: '💰 省錢首選', kind: 'advisor-budget' });
    }
    if (isAvoid) {
      statusTags.push('建議避開');
      tags.push({ text: '⚠ 建議避開', kind: 'advisor-avoid' });
    }
    if (m.isLatest) {
      statusTags.push('最新');
      tags.push({ text: '最新', kind: 'latest' });
    }
    tags.push({ text: m.capability, kind: m.capabilityTone });
    if (m.isOlder) {
      tags.push({
        text:
          m.filterReason === 'deprecated'
            ? '較舊／停用'
            : m.filterReason === 'duplicate_variant'
            ? '快照／預覽'
            : m.filterReason === 'older_generation'
            ? '較舊世代'
            : '超過 12 個月',
        kind: 'older',
      });
    }
    m.statusTags = statusTags;
    m.tags = tags;
    m.advisorPrice = advEntry && advEntry.price ? String(advEntry.price).trim() : '';
    m.advisorAvoid = isAvoid;
    m.advisorRank = isPrimary ? 0 : isDaily ? 1 : isDeep ? 2 : isBudget ? 3 : isAvoid ? 8 : 5;
    if (advEntry && advEntry.note) {
      m.desc = String(advEntry.note).trim();
    }
    return m;
  };

  recentItems.forEach(finalizeTags);
  olderItems.forEach(finalizeTags);

  const visibleIds = new Set(filtered.visible.map((x) => x.id));
  const combined = [...recentItems, ...olderItems];
  const visible = combined.filter((m) => visibleIds.has(m.id));
  if (advisorNote) {
    visible.sort((a, b) => (a.advisorRank ?? 5) - (b.advisorRank ?? 5));
  }

  return {
    visible,
    recent: recentItems,
    older: olderItems,
    fallbackToAll: filtered.fallbackToAll,
    totalCount: filtered.totalCount,
    olderCount: filtered.olderCount,
    cutoffIso: filtered.cutoffIso,
    referenceDateIso: filtered.referenceDateIso,
  };
}

export async function fetchAvailableModels(prov, apiKey, endpoint) {
  const cleanKey = sanitizeApiKey(apiKey);
  let entries = [];
  if (prov === 'gemini') {
    const resp = await globalThis.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
      headers: { 'x-goog-api-key': cleanKey },
    });
    const json = await resp.json();
    if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
    const mapped = (json.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => {
        const id = String(m.name || '').replace(/^models\//, '');
        const rel = extractModelReleaseTimestamp(id, m);
        return {
          id,
          createdAtMs: rel.ts,
          displayName: m.displayName || '',
          description: String(m.description || '').slice(0, 160),
          inputTokenLimit: Number(m.inputTokenLimit) || 0,
          outputTokenLimit: Number(m.outputTokenLimit) || 0,
        };
      });
    entries = filterByMainlineWithFallback('gemini', mapped);
  } else if (prov === 'claude') {
    const resp = await globalThis.fetch('https://api.anthropic.com/v1/models?limit=100', {
      headers: {
        'x-api-key': cleanKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
    });
    const json = await resp.json();
    if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
    const mapped = (json.data || [])
      .filter((m) => m && m.id)
      .map((m) => ({
        id: m.id,
        createdAtMs: extractModelReleaseTimestamp(m.id, m).ts,
        displayName: m.display_name || '',
      }));
    entries = filterByMainlineWithFallback('claude', mapped);
  } else if (prov === 'ollama') {
    const baseUrl = (endpoint || 'http://localhost:11434/v1/chat/completions').replace(/\/v1\/.*$/, '').replace(/\/+$/, '');
    const resp = await globalThis.fetch(`${baseUrl}/api/tags`);
    const json = await resp.json();
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const mapped = (json.models || [])
      .filter((m) => m && m.name)
      .map((m) => ({
        id: m.name,
        createdAtMs: extractModelReleaseTimestamp(m.name, m).ts,
        paramSize: (m.details && m.details.parameter_size) || '',
      }));
    entries = filterByMainlineWithFallback('ollama', mapped);
  } else {
    const baseUrl = (endpoint || 'https://api.openai.com/v1/chat/completions').replace(/\/chat\/completions.*$/, '').replace(/\/+$/, '');
    const resp = await globalThis.fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${cleanKey}` } });
    const json = await resp.json();
    if (!resp.ok) throw new Error(json.error?.message || `HTTP ${resp.status}`);
    const mapped = (json.data || [])
      .filter((m) => m && m.id)
      .map((m) => ({
        id: m.id,
        createdAtMs: extractModelReleaseTimestamp(m.id, m).ts,
      }));
    entries = filterByMainlineWithFallback('openai', mapped);
  }

  const sorted = sortModelsNewestFirst(prov, entries);
  const seen = new Set();
  const modelIds = [];
  const metaMap = {};
  for (const item of sorted) {
    if (!item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    modelIds.push(item.id);
    metaMap[item.id] = {
      createdAtMs: item.createdAtMs || 0,
      displayName: item.displayName || '',
      description: item.description || '',
      inputTokenLimit: item.inputTokenLimit || 0,
      outputTokenLimit: item.outputTokenLimit || 0,
      paramSize: item.paramSize || '',
    };
  }

  if (modelIds.length === 0) throw new Error('未取得任何可用模型');
  const cfg = getEffectiveConfig();
  cfg.cachedModels = cfg.cachedModels || {};
  cfg.cachedModels[prov] = modelIds;
  cfg.cachedModelMeta = cfg.cachedModelMeta || {};
  cfg.cachedModelMeta[prov] = metaMap;
  saveConfig(cfg);
  return modelIds;
}

export function pickGeminiFallbackModels(activeModel, cachedGeminiList = []) {
  const cached = Array.isArray(cachedGeminiList) ? cachedGeminiList.filter(Boolean) : [];
  const stableFlash = cached.filter((m) => /flash/i.test(m) && !/preview|exp|tts|image|audio|lite/i.test(m));
  const stableLite = cached.filter((m) => /flash-lite/i.test(m) && !/preview|exp/i.test(m));
  const anyFlash = cached.filter((m) => /flash/i.test(m));
  const pool = [...stableFlash, ...stableLite, ...anyFlash, ...cached];
  const seen = new Set([String(activeModel || '').trim()]);
  const picked = [];
  for (const m of pool) {
    const id = String(m || '').trim();
    if (!id || seen.has(id)) continue;
    if (!isSuitableForStockAnalysis('gemini', id)) continue;
    seen.add(id);
    picked.push(id);
    if (picked.length >= 2) break;
  }
  return picked;
}
