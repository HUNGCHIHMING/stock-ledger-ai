import { loadAllNotes, buildWebPrompt, parseExternalReply, sanitizeShareUrl } from '../ai/index.js';
import {
  showToast,
  saveTechCacheEntry,
  saveMarketCacheEntry,
  saveFinCacheEntry,
  saveOutlookCacheEntry,
} from './cache.js';

export function createWebAiModal({
  state,
  marketState,
  charts,
  stockTabs,
  marketTabs,
  openKeyConfigModal,
  isCurrentStockEtf,
  getMergedQuarterRows,
}) {
  const WEB_SRC_META = {
    gemini_web: {
      btnId: 'btnWebSrcGemini',
      label: 'Gemini 網頁版',
      activeCls: 'px-2.5 py-1 rounded-lg border bg-violet-500/15 text-violet-300 border-violet-500 font-semibold transition',
      idleCls: 'px-2.5 py-1 rounded-lg border bg-slate-900 text-slate-300 border-slate-700 hover:border-violet-500 transition',
    },
    chatgpt_web: {
      btnId: 'btnWebSrcChatgpt',
      label: 'ChatGPT 網頁版',
      activeCls: 'px-2.5 py-1 rounded-lg border bg-emerald-500/10 text-emerald-300 border-emerald-500 font-semibold transition',
      idleCls: 'px-2.5 py-1 rounded-lg border bg-slate-900 text-slate-300 border-slate-700 hover:border-emerald-500 transition',
    },
    claude_web: {
      btnId: 'btnWebSrcClaude',
      label: 'Claude 網頁版',
      activeCls: 'px-2.5 py-1 rounded-lg border bg-amber-500/15 text-amber-300 border-amber-500 font-semibold transition',
      idleCls: 'px-2.5 py-1 rounded-lg border bg-slate-900 text-slate-300 border-slate-700 hover:border-amber-500 transition',
    },
  };

  let geminiWebKind = 'tech';
  let geminiWebSource = 'gemini_web';

  function buildContextForWebPrompt(kind) {
    if (kind === 'market') {
      if (!marketState.bundle) throw new Error('請先等待大盤資料載入完成');
      return {
        prompt: buildWebPrompt('market', {
          bundle: marketState.bundle,
          txSession: marketState.txSession,
          newsItems: marketState.newsData?.items || [],
          bridge: state.bridge,
        }),
        title: '💬 免費網頁 AI 對話｜台股大盤分析',
        sub: '已整理三指數 K 線、期現價差、三大法人、外資期貨未平倉、融資、美股前夜風向與台股新聞',
      };
    }
    if (!state.bundle) throw new Error('請先載入個股資料');
    const code = state.code;
    const name = state.bundle.name;
    if (kind === 'tech') {
      if (!state.diag?.available) throw new Error('請先載入個股 K 線資料');
      return {
        prompt: buildWebPrompt('tech', {
          stockCode: code,
          stockName: name,
          candles: state.activeCandles,
          ind: state.ind,
          diag: state.diag,
          instRows: state.bundle.institutional,
          strategyResults: state.strategyResults,
          holding: state.bridge.stocksByCode[code] || null,
        }),
        title: `💬 免費網頁 AI 對話｜${code} ${name} 技術面與進出場`,
        sub: '已整理近 60 日 K 線、技術指標精算值、三大法人與技術訊號；貼回回覆即可自動畫出支撐／停利停損線',
      };
    }
    if (kind === 'financials') {
      const extraNote = (stockTabs.getFinExtraDraft(code) ?? document.getElementById('finExtraInput')?.value ?? '').trim();
      return {
        prompt: buildWebPrompt(
          'financials',
          {
            stockCode: code,
            stockName: name,
            closePrice: state.diag?.close || 0,
            holding: state.bridge.stocksByCode[code] || null,
            revRows: state.bundle.revenues || [],
            finRows: getMergedQuarterRows(code),
          },
          extraNote
        ),
        title: `💬 免費網頁 AI 對話｜${code} ${name} 財報與法說解析`,
        sub: '已整理近 12 月營收與近 8 季三率／EPS；可在 Gemini / ChatGPT / Claude 網頁對話框順便拖入季報 PDF 一起分析',
      };
    }
    if (kind === 'outlook') {
      const notesAll = loadAllNotes();
      return {
        prompt: buildWebPrompt('outlook', {
          stockCode: code,
          stockName: name,
          industry: state.bundle.industry,
          isEtf: isCurrentStockEtf(),
          closePrice: state.diag?.close || 0,
          revRows: state.bundle.revenues || [],
          finRows: getMergedQuarterRows(code),
          diag: state.diag,
          existingNote: notesAll[code] || {},
        }),
        title: `💬 免費網頁 AI 對話｜${code} ${name} 基本面展望筆記`,
        sub: '貼回回覆後將自動填入投資邏輯、產業展望、催化劑、風險與觀察價位欄位',
      };
    }
    throw new Error('未知分析類型');
  }

  function setWebReplySource(src) {
    geminiWebSource = Object.prototype.hasOwnProperty.call(WEB_SRC_META, src) ? src : 'gemini_web';
    for (const [key, meta] of Object.entries(WEB_SRC_META)) {
      const btn = document.getElementById(meta.btnId);
      if (btn) btn.className = geminiWebSource === key ? meta.activeCls : meta.idleCls;
    }
  }

  function updateReplyCharCount() {
    const replyEl = document.getElementById('geminiWebReplyInput');
    const countEl = document.getElementById('geminiWebReplyCharCount');
    if (!replyEl || !countEl) return;
    const len = String(replyEl.value || '').length;
    countEl.textContent = len > 0
      ? `已貼上 ${len.toLocaleString('zh-TW')} 字（完整支援長文與 ChatGPT 表格排版）`
      : '';
  }

  async function openGeminiWebModal(kind, opts = {}) {
    let built;
    try {
      built = buildContextForWebPrompt(kind);
    } catch (err) {
      showToast(err.message, 'warn');
      return;
    }
    geminiWebKind = kind;
    setWebReplySource(opts.source || geminiWebSource || 'gemini_web');
    document.getElementById('geminiWebModalTitle').textContent = built.title;
    document.getElementById('geminiWebModalSub').textContent = built.sub;
    document.getElementById('geminiWebPromptPreview').value = built.prompt;
    const replyEl = document.getElementById('geminiWebReplyInput');
    replyEl.value = '';
    replyEl.placeholder = '點選下方 <複製回覆> 後貼到這裡即可';
    updateReplyCharCount();
    const shareEl = document.getElementById('geminiWebShareUrlInput');
    if (shareEl) shareEl.value = '';
    const errEl = document.getElementById('geminiWebImportErr');
    errEl.classList.add('hidden');
    errEl.textContent = '';

    document.getElementById('geminiWebNoKeyNotice').classList.toggle('hidden', !opts.fromMissingKey);
    document.getElementById('geminiWebPdfTip').classList.toggle('hidden', kind !== 'financials');

    const copyStatusEl = document.getElementById('geminiWebCopyStatus');
    copyStatusEl.textContent = '';
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(built.prompt);
        copyStatusEl.textContent = '✅ 已自動複製到剪貼簿！直接去網頁按 Ctrl+V';
      }
    } catch (_) {
      copyStatusEl.textContent = '請點右側「📋 複製完整提問」按鈕';
    }
    document.getElementById('geminiWebModal').classList.remove('hidden');
  }

  function handleApplyGeminiWebReply() {
    const rawText = document.getElementById('geminiWebReplyInput').value;
    const rawShareUrl = document.getElementById('geminiWebShareUrlInput')?.value || '';
    const errEl = document.getElementById('geminiWebImportErr');
    const provKey = Object.prototype.hasOwnProperty.call(WEB_SRC_META, geminiWebSource) ? geminiWebSource : 'gemini_web';
    const srcLabel = WEB_SRC_META[provKey].label;
    try {
      const shareUrl = sanitizeShareUrl(rawShareUrl);
      const res = parseExternalReply(geminiWebKind, rawText, provKey);
      if (shareUrl) res.shareUrl = shareUrl;
      errEl.classList.add('hidden');
      errEl.textContent = '';

      if (geminiWebKind === 'market') {
        saveMarketCacheEntry(res, provKey);
        marketState.aiJob = null;
        charts.applyMarketAiPriceLines();
        marketTabs.renderMarketAiTab();
        showToast(`已匯入 ${srcLabel} 大盤分析結果！`, 'success');
      } else if (geminiWebKind === 'tech') {
        const code = state.code;
        stockTabs.clearJob('tech', code);
        saveTechCacheEntry(code, res, provKey);
        document.getElementById('calcEntryPrice').dataset.forCode = '';
        charts.applyAiPriceLinesToChart();
        stockTabs.renderTechTab();
        showToast(`已匯入 ${code} ${srcLabel} 技術分析！`, 'success');
      } else if (geminiWebKind === 'financials') {
        const code = state.code;
        stockTabs.clearJob('financials', code);
        saveFinCacheEntry(code, res, provKey);
        stockTabs.renderFinAiSection();
        showToast(`已匯入 ${code} ${srcLabel} 財報解析！`, 'success');
      } else if (geminiWebKind === 'outlook') {
        const code = state.code;
        stockTabs.clearJob('outlook', code);
        saveOutlookCacheEntry(
          code,
          res.outlookObj || {},
          { modelTag: `${srcLabel}（免費）`, updatedAt: res.updatedAt, shareUrl },
          provKey
        );
        stockTabs.renderAnalysisTab();
        showToast(`已匯入 ${code} ${srcLabel} 研究筆記！`, 'success');
      }
      document.getElementById('geminiWebModal').classList.add('hidden');
    } catch (err) {
      errEl.textContent = err.message || '匯入失敗，請確認貼上的回覆內容';
      errEl.classList.remove('hidden');
    }
  }

  function bindWebAiModalEvents() {
    document.getElementById('btnCloseGeminiWebModal')?.addEventListener('click', () =>
      document.getElementById('geminiWebModal').classList.add('hidden')
    );
    document.getElementById('btnCancelGeminiWebModal')?.addEventListener('click', () =>
      document.getElementById('geminiWebModal').classList.add('hidden')
    );
    document.getElementById('btnGeminiWebCopyPrompt')?.addEventListener('click', async () => {
      const txt = document.getElementById('geminiWebPromptPreview')?.value || '';
      const statusEl = document.getElementById('geminiWebCopyStatus');
      try {
        await navigator.clipboard.writeText(txt);
        if (statusEl) statusEl.textContent = '✅ 已複製！請按 Ctrl+V 貼給網頁 AI';
        showToast('已複製完整提問到剪貼簿！', 'success');
      } catch (_) {
        if (statusEl) statusEl.textContent = '請展開預覽手動 Ctrl+A / Ctrl+C';
      }
    });
    document.getElementById('btnWebSrcGemini')?.addEventListener('click', () => setWebReplySource('gemini_web'));
    document.getElementById('btnWebSrcChatgpt')?.addEventListener('click', () => setWebReplySource('chatgpt_web'));
    document.getElementById('btnWebSrcClaude')?.addEventListener('click', () => setWebReplySource('claude_web'));
    document.getElementById('linkOpenGeminiWeb')?.addEventListener('click', () => setWebReplySource('gemini_web'));
    document.getElementById('linkOpenChatgptWeb')?.addEventListener('click', () => setWebReplySource('chatgpt_web'));
    document.getElementById('linkOpenClaudeWeb')?.addEventListener('click', () => setWebReplySource('claude_web'));
    document.getElementById('btnGeminiWebApplyReply')?.addEventListener('click', handleApplyGeminiWebReply);
    document.getElementById('geminiWebReplyInput')?.addEventListener('input', updateReplyCharCount);
    document.getElementById('geminiWebShareUrlInput')?.addEventListener('input', (e) => {
      const val = String(e.target.value || '').trim().toLowerCase();
      if (/^https?:\/\/(?:www\.)?(?:chatgpt\.com|chat\.openai\.com)\b/.test(val)) {
        setWebReplySource('chatgpt_web');
      } else if (/^https?:\/\/(?:www\.)?claude\.ai\b/.test(val)) {
        setWebReplySource('claude_web');
      } else if (/^https?:\/\/(?:gemini\.google\.com|g\.co\/gemini)\b/.test(val)) {
        setWebReplySource('gemini_web');
      }
    });
    document.getElementById('btnGeminiWebFallbackLocal')?.addEventListener('click', () => {
      document.getElementById('geminiWebModal').classList.add('hidden');
      if (geminiWebKind === 'market') marketTabs.handleRunMarketLocalDiag();
      else if (geminiWebKind === 'tech') stockTabs.handleRunTechLocalDiag();
      else if (geminiWebKind === 'outlook') stockTabs.handleRunOutlookLocalDiag();
      else if (geminiWebKind === 'financials') document.getElementById('btnLocalFinDiag')?.click();
    });
    document.getElementById('btnGeminiWebGoKeyModal')?.addEventListener('click', () => {
      document.getElementById('geminiWebModal').classList.add('hidden');
      openKeyConfigModal();
    });
  }

  return {
    buildContextForWebPrompt,
    setWebReplySource,
    openGeminiWebModal,
    handleApplyGeminiWebReply,
    bindWebAiModalEvents,
  };
}
