import { todayLocalISO, escapeHtml } from '../shared/format.js';
import {
  AI_CONFIG_KEY,
  NOTES_STORAGE_KEY,
  AI_PROVIDER_LABELS,
  PRESET_MODELS,
  sanitizeApiKey,
  detectApiKeyProvider,
  getVault,
  readStoreRaw,
  writeStoreRaw,
  getEffectiveConfig,
  saveConfig,
  clearKeys,
  loadAllNotes,
  saveAllNotes,
} from './config.js';
import {
  isDeprecatedOrLegacyModel,
  matchesMainlineGrammar,
  extractCanonicalModelKey,
  isSuitableForStockAnalysis,
  extractModelReleaseTimestamp,
  extractModelFamilyKey,
  parseModelVersionScore,
  parseModelDateScore,
  parseModelTierRank,
  isDatedSnapshotId,
  sortModelsNewestFirst,
  formatYearMonthTag,
  classifyModelCapability,
  describeModelTrait,
  formatModelOptionLabel,
  filterRecentModels,
  buildDynamicModelCatalog,
  fetchAvailableModels,
  pickGeminiFallbackModels,
} from './models.js';
import {
  uploadPdfToGeminiFiles,
  parseGeminiErrorDetails,
  formatAiErrorGuide,
  sleepWithSignal,
  isRetryableOverload,
  fileToBase64,
  extractGeminiGroundingSources,
  formatUsageBadge,
  clearAnthropicCompatCache,
  clearProviderCompatCaches,
  isAnthropicNoSamplingParamsModel,
  isAnthropicSamplingDeprecatedError,
  isOpenAiTempUnsupportedError,
  isGeminiTempUnsupportedError,
  buildAnthropicRequestPayload,
  callLlmRaw,
} from './providers.js';
import {
  buildStructuredSystemPrompt,
  formatIndexDiagLine,
  buildTechnicalPrompt,
  buildFinancialPrompt,
  buildOutlookPrompt,
  buildMarketPrompt,
  buildWebPrompt,
  MODEL_ADVISOR_WEB_META,
  buildModelAdvisorPrompt,
} from './prompts.js';
import {
  sanitizeShareUrl,
  sanitizeExternalReplyText,
  tryParseLenientJson,
  extractJsonObject,
  normalizeActionPlanText,
  parseExternalReply,
  parseModelAdvisorReply,
} from './parser.js';
import {
  renderShareLinkBadgeHtml,
  renderGroundingSourcesHtml,
  highlightInlineSemantics,
  headingToneClasses,
  formatLatexFormulaToText,
  isConcatenatedChartAxisNoise,
  renderAiReportHtml,
  renderStructuredPlanHtml,
  renderHorizonsStripHtml,
} from './renderer.js';
import {
  extractKeyLevels,
  roundTwPrice,
  calcSimpleAtr,
  diagnoseFinancials,
  diagnoseTechnicalLocal,
  diagnoseFundamentalLocal,
  diagnoseMarketLocal,
} from './local_diag.js';

function getActiveDemoRuntime() {
  const d = globalThis.TWStockDemo;
  return d && typeof d.isActive === 'function' && d.isActive() ? d : null;
}

export async function runTechnicalDecision(ctx) {
  const demo = getActiveDemoRuntime();
  if (demo) return demo.getDemoCloudAiResult('tech', ctx);
  const prompt = buildTechnicalPrompt(ctx);
  const res = await callLlmRaw({ prompt, jsonMode: true });
  const parsed = extractJsonObject(res.text);
  return {
    decision: parsed,
    modelTag: res.modelTag,
    sources: res.sources || [],
    searchQueries: res.searchQueries || [],
    updatedAt: todayLocalISO(),
  };
}

export async function runFinancialAnalysis(ctx, pdfFile = null, extraNote = '', opts = {}) {
  const demo = getActiveDemoRuntime();
  if (demo) return demo.getDemoCloudAiResult('financials', ctx);
  const prompt = buildFinancialPrompt(ctx, extraNote);
  const res = await callLlmRaw({
    prompt,
    pdfFile,
    jsonMode: false,
    promptCache: Boolean(opts.promptCache),
    maxTokens: 16384,
    timeoutMs: 180000,
  });
  return {
    summary: res.text,
    model: res.modelTag,
    updatedAt: todayLocalISO(),
    sources: res.sources || [],
    searchQueries: res.searchQueries || [],
    usage: res.usage || null,
    _sessionMeta: {
      basePrompt: prompt,
      pdfBase64: res.pdfBase64 || null,
      geminiFileUri: res.geminiFileUri || null,
      pdfName: pdfFile ? pdfFile.name : '',
    },
  };
}

export async function runFinancialFollowUp(sessionCtx, question) {
  const q = String(question || '').trim();
  if (!q) throw new Error('請輸入要追問的問題');
  const demo = getActiveDemoRuntime();
  if (demo) {
    return demo.getDemoCloudAiResult('fin_followup', {
      code: sessionCtx?.code || '2330',
      name: sessionCtx?.name || '',
      question: q,
    });
  }
  const cfg = getEffectiveConfig();
  const messages = [
    { role: 'user', content: String(sessionCtx?.basePrompt || '') },
    { role: 'assistant', content: String(sessionCtx?.initialReport || '') },
    ...((Array.isArray(sessionCtx?.history) ? sessionCtx.history : []).map((h) => ({
      role: h.role === 'assistant' ? 'assistant' : 'user',
      content: String(h.text || ''),
    }))),
    { role: 'user', content: q },
  ];
  const canPdf = cfg.provider === 'gemini' || cfg.provider === 'claude';
  const res = await callLlmRaw({
    messages,
    pdfFile: canPdf && !sessionCtx?.pdfBase64 && !sessionCtx?.geminiFileUri ? sessionCtx?.pdfFile || null : null,
    pdfBase64: canPdf ? sessionCtx?.pdfBase64 || null : null,
    geminiFileUri: canPdf ? sessionCtx?.geminiFileUri || null : null,
    jsonMode: false,
    promptCache: cfg.provider === 'claude' && sessionCtx?.promptCache !== false,
    maxTokens: 8192,
  });
  return {
    answer: res.text,
    modelTag: res.modelTag,
    sources: res.sources || [],
    searchQueries: res.searchQueries || [],
    usage: res.usage || null,
    pdfBase64: res.pdfBase64 || sessionCtx?.pdfBase64 || null,
    geminiFileUri: res.geminiFileUri || sessionCtx?.geminiFileUri || null,
    updatedAt: todayLocalISO(),
  };
}

export async function runFundamentalOutlook(ctx) {
  const demo = getActiveDemoRuntime();
  if (demo) return demo.getDemoCloudAiResult('outlook', ctx);
  const prompt = buildOutlookPrompt(ctx);
  const res = await callLlmRaw({ prompt, jsonMode: true });
  const parsed = extractJsonObject(res.text);
  return {
    outlookObj: parsed,
    modelTag: res.modelTag,
    sources: res.sources || [],
    searchQueries: res.searchQueries || [],
    updatedAt: todayLocalISO(),
  };
}

export async function runMarketAnalysis(ctx) {
  const demo = getActiveDemoRuntime();
  if (demo) return demo.getDemoCloudAiResult('market', ctx);
  const prompt = buildMarketPrompt(ctx);
  const res = await callLlmRaw({ prompt, jsonMode: true });
  const parsed = extractJsonObject(res.text);
  return {
    decision: parsed,
    modelTag: res.modelTag,
    sources: res.sources || [],
    searchQueries: res.searchQueries || [],
    updatedAt: todayLocalISO(),
    isLocalDiag: false,
  };
}

export {
  AI_CONFIG_KEY,
  NOTES_STORAGE_KEY,
  AI_PROVIDER_LABELS,
  PRESET_MODELS,
  sanitizeApiKey,
  detectApiKeyProvider,
  getVault,
  readStoreRaw,
  writeStoreRaw,
  getEffectiveConfig,
  saveConfig,
  clearKeys,
  loadAllNotes,
  saveAllNotes,
  isDeprecatedOrLegacyModel,
  matchesMainlineGrammar,
  extractCanonicalModelKey,
  isSuitableForStockAnalysis,
  extractModelReleaseTimestamp,
  extractModelFamilyKey,
  parseModelVersionScore,
  parseModelDateScore,
  parseModelTierRank,
  isDatedSnapshotId,
  sortModelsNewestFirst,
  formatYearMonthTag,
  classifyModelCapability,
  describeModelTrait,
  formatModelOptionLabel,
  filterRecentModels,
  buildDynamicModelCatalog,
  fetchAvailableModels,
  pickGeminiFallbackModels,
  uploadPdfToGeminiFiles,
  parseGeminiErrorDetails,
  formatAiErrorGuide,
  sleepWithSignal,
  isRetryableOverload,
  fileToBase64,
  extractGeminiGroundingSources,
  formatUsageBadge,
  clearAnthropicCompatCache,
  clearProviderCompatCaches,
  isAnthropicNoSamplingParamsModel,
  isAnthropicSamplingDeprecatedError,
  isOpenAiTempUnsupportedError,
  isGeminiTempUnsupportedError,
  buildAnthropicRequestPayload,
  callLlmRaw,
  buildStructuredSystemPrompt,
  formatIndexDiagLine,
  buildTechnicalPrompt,
  buildFinancialPrompt,
  buildOutlookPrompt,
  buildMarketPrompt,
  buildWebPrompt,
  MODEL_ADVISOR_WEB_META,
  buildModelAdvisorPrompt,
  sanitizeShareUrl,
  sanitizeExternalReplyText,
  tryParseLenientJson,
  extractJsonObject,
  normalizeActionPlanText,
  parseExternalReply,
  parseModelAdvisorReply,
  renderShareLinkBadgeHtml,
  renderGroundingSourcesHtml,
  highlightInlineSemantics,
  headingToneClasses,
  formatLatexFormulaToText,
  isConcatenatedChartAxisNoise,
  renderAiReportHtml,
  renderStructuredPlanHtml,
  renderHorizonsStripHtml,
  extractKeyLevels,
  roundTwPrice,
  calcSimpleAtr,
  diagnoseFinancials,
  diagnoseTechnicalLocal,
  diagnoseFundamentalLocal,
  diagnoseMarketLocal,
  escapeHtml,
};

export const AI = {
  PRESET_MODELS,
  AI_PROVIDER_LABELS,
  sanitizeApiKey,
  detectApiKeyProvider,
  getEffectiveConfig,
  saveConfig,
  clearKeys,
  fetchAvailableModels,
  sortModelsNewestFirst,
  isDeprecatedOrLegacyModel,
  matchesMainlineGrammar,
  extractCanonicalModelKey,
  isSuitableForStockAnalysis,
  extractModelReleaseTimestamp,
  extractModelFamilyKey,
  classifyModelCapability,
  describeModelTrait,
  formatModelOptionLabel,
  filterRecentModels,
  buildDynamicModelCatalog,
  pickGeminiFallbackModels,
  clearAnthropicCompatCache,
  clearProviderCompatCaches,
  isAnthropicNoSamplingParamsModel,
  isAnthropicSamplingDeprecatedError,
  isOpenAiTempUnsupportedError,
  isGeminiTempUnsupportedError,
  buildAnthropicRequestPayload,
  callLlmRaw,
  buildStructuredSystemPrompt,
  formatAiErrorGuide,
  parseGeminiErrorDetails,
  runTechnicalDecision,
  runFinancialAnalysis,
  runFinancialFollowUp,
  runFundamentalOutlook,
  runMarketAnalysis,
  diagnoseMarketLocal,
  diagnoseTechnicalLocal,
  diagnoseFundamentalLocal,
  diagnoseFinancials,
  formatUsageBadge,
  renderShareLinkBadgeHtml,
  renderGroundingSourcesHtml,
  formatLatexFormulaToText,
  isConcatenatedChartAxisNoise,
  renderAiReportHtml,
  renderStructuredPlanHtml,
  renderHorizonsStripHtml,
  buildTechnicalPrompt,
  buildFinancialPrompt,
  buildOutlookPrompt,
  buildMarketPrompt,
  buildWebPrompt,
  MODEL_ADVISOR_WEB_META,
  buildModelAdvisorPrompt,
  normalizeActionPlanText,
  sanitizeShareUrl,
  sanitizeExternalReplyText,
  parseExternalReply,
  parseModelAdvisorReply,
  extractJsonObject,
  loadAllNotes,
  saveAllNotes,
  escapeHtml,
};
