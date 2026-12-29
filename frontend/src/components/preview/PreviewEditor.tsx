import {
  AlertTriangle,
  Check,
  Columns2,
  Copy,
  Edit3,
  Globe,
  Hash,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Send,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type {
  SummarizePlatform,
  SummarizePostPayload,
  SummarizePostResponse,
} from '../../types/post';
import { countPostCharacters, X_MAX_CHAR_COUNT } from '../../utils/xWebIntent';
import { useDraftSave } from './useDraftSave';

export { countPostCharacters, X_MAX_CHAR_COUNT };

export type DraftSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const THREADS_MAX_CHAR_COUNT = 500;

const AI_PLATFORM_TABS: Array<{
  id: SummarizePlatform;
  label: string;
  hint: string;
  maxChars: number | null;
}> = [
  { id: 'x', label: 'X (Twitter)', hint: '≤ 280', maxChars: X_MAX_CHAR_COUNT },
  { id: 'threads', label: 'Threads', hint: '≤ 500', maxChars: THREADS_MAX_CHAR_COUNT },
  { id: 'facebook', label: 'Facebook Page', hint: 'Đầy đủ', maxChars: null },
];

const QUICK_FEEDBACK_PRESETS = [
  { label: 'Ngắn gọn hơn', prompt: 'Viết ngắn gọn, súc tích hơn nữa nhưng vẫn giữ đủ ý chính', icon: Scissors },
  { label: 'Tự nhiên hơn', prompt: 'Viết lại với giọng văn tự nhiên, gần gũi và cuốn hút hơn', icon: Wand2 },
  { label: 'Thêm CTA tương tác', prompt: 'Giữ nội dung chính và thêm 1 câu hỏi mở / CTA kêu gọi bình luận ở cuối', icon: MessageSquarePlus },
  { label: 'Dịch tiếng Anh', prompt: 'Dịch sang tiếng Anh tự nhiên, chuẩn phong cách mạng xã hội', icon: Globe },
  { label: 'Thêm hashtag', prompt: 'Giữ nguyên ý chính và thêm 2–3 hashtag tiếng Anh/Việt phù hợp ở cuối', icon: Hash },
];

interface PreviewEditorProps {
  value: string;
  rawContent: string;
  onChange: (nextValue: string) => void;
  onSave: (valueToSave: string) => Promise<void>;
  onSummarize?: (payload: SummarizePostPayload) => Promise<SummarizePostResponse>;
  onSaveStatusChange?: (state: {
    status: DraftSaveStatus;
    error: string;
    retry: () => void;
  }) => void;
  disabled?: boolean;
}

function CharacterProgress({ count, max }: { count: number; max: number }) {
  const ratio = Math.min(1, count / max);
  const radius = 9;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);
  const isOver = count > max;
  const isNear = !isOver && count >= max - 40;
  const stroke = isOver ? 'var(--danger)' : isNear ? 'var(--warning)' : 'var(--accent)';

  return (
    <span className="char-progress-wrap">
      <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
        <circle
          cx="12"
          cy="12"
          r={radius}
          fill="none"
          stroke="var(--border)"
          strokeWidth="2.5"
        />
        <circle
          cx="12"
          cy="12"
          r={radius}
          fill="none"
          stroke={stroke}
          strokeWidth="2.5"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
          strokeLinecap="round"
          transform="rotate(-90 12 12)"
          style={{ transition: 'stroke-dashoffset 150ms ease, stroke 150ms ease' }}
        />
      </svg>
      <span className={isOver ? 'text-danger' : 'text-muted'} style={{ fontWeight: isOver ? 700 : 500 }}>
        <strong>{count}</strong> / {max}
        {isOver ? ` (vượt ${count - max})` : ''}
      </span>
    </span>
  );
}

export function PreviewEditor({
  value,
  rawContent,
  onChange,
  onSave,
  onSummarize,
  onSaveStatusChange,
  disabled = false,
}: PreviewEditorProps) {
  const { saveState, saveError, schedule, flush } = useDraftSave(onSave, 650);
  const [mode, setMode] = useState<'edit' | 'compare'>('edit');
  const [copiedText, setCopiedText] = useState(false);

  // AI Summarize + Feedback state (per-platform)
  const [aiOpen, setAiOpen] = useState(false);
  const [aiPlatform, setAiPlatform] = useState<SummarizePlatform>('x');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSummaries, setAiSummaries] = useState<
    Record<SummarizePlatform, { summary: string; model: string } | null>
  >({
    x: null,
    threads: null,
    facebook: null,
  });
  const [aiError, setAiError] = useState<string | null>(null);
  const [showFeedback, setShowFeedback] = useState(false);
  const [feedbackInput, setFeedbackInput] = useState('');
  const [copiedAi, setCopiedAi] = useState(false);
  const feedbackInputRef = useRef<HTMLInputElement | null>(null);

  const activeAiEntry = aiSummaries[aiPlatform];
  const aiSummary = activeAiEntry?.summary ?? '';
  const aiModel = activeAiEntry?.model ?? '';
  const activeAiMeta = AI_PLATFORM_TABS.find((t) => t.id === aiPlatform) ?? AI_PLATFORM_TABS[0];

  useEffect(() => {
    onSaveStatusChange?.({ status: saveState, error: saveError, retry: flush });
  }, [saveState, saveError, flush, onSaveStatusChange]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault();
        flush();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flush]);

  const edit = (next: string) => {
    onChange(next);
    schedule(next);
  };

  const handleCopyText = async () => {
    if (!value.trim() || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const runSummarize = async (feedback?: string, targetPlatform: SummarizePlatform = aiPlatform) => {
    if (!onSummarize) return;
    const sourceContent = (rawContent || value).trim();
    if (!sourceContent) {
      setAiOpen(true);
      setAiError('Nội dung bài viết đang trống, không thể tóm tắt.');
      return;
    }

    setAiPlatform(targetPlatform);
    setAiOpen(true);
    setAiLoading(true);
    setAiError(null);
    try {
      const prevForPlatform = aiSummaries[targetPlatform]?.summary ?? '';
      const res = await onSummarize({
        content: sourceContent,
        platform: targetPlatform,
        ...(feedback?.trim()
          ? { previous_summary: prevForPlatform || value, feedback: feedback.trim() }
          : {}),
      });
      setAiSummaries((prev) => ({
        ...prev,
        [targetPlatform]: { summary: res.summary, model: res.model },
      }));
      if (feedback?.trim()) {
        setFeedbackInput('');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Không thể tóm tắt bằng AI lúc này.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleSelectAiPlatform = (nextPlatform: SummarizePlatform) => {
    setAiPlatform(nextPlatform);
    setAiError(null);
    if (!aiSummaries[nextPlatform] && !aiLoading) {
      void runSummarize(undefined, nextPlatform);
    }
  };

  const handleApplyAiSummary = () => {
    if (!aiSummary.trim()) return;
    edit(aiSummary);
    setMode('edit');
  };

  const handleCopyAiSummary = async () => {
    if (!aiSummary.trim() || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(aiSummary);
      setCopiedAi(true);
      window.setTimeout(() => setCopiedAi(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  const handleFeedbackSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackInput.trim() || aiLoading) return;
    void runSummarize(feedbackInput);
  };

  const charCount = countPostCharacters(value);
  const isOverXLimit = charCount > X_MAX_CHAR_COUNT;
  const isOverThreadsLimit = charCount > THREADS_MAX_CHAR_COUNT;
  const aiSummaryCharCount = countPostCharacters(aiSummary);

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: 10 }}>
        <div>
          <h2 className="section-title">Nội dung bài đăng</h2>
          <p className="section-subtitle">
            Soạn thảo chung cho X, Facebook Page và Threads; bản gốc tiếng Việt từ Mezon luôn được giữ nguyên.
          </p>
        </div>

        {onSummarize && (
          <button
            type="button"
            className="btn btn-sm btn-ai"
            onClick={() => void runSummarize()}
            disabled={disabled || aiLoading || !(rawContent || value).trim()}
            title="Dùng AI MezonLLM tóm tắt bài viết đa nền tảng"
          >
            {aiLoading ? <Loader2 size={14} className="spin" /> : <Sparkles size={14} />}
            {aiLoading ? 'Đang tóm tắt...' : 'AI Tóm tắt'}
          </button>
        )}
      </div>

      {aiOpen && (
        <div className="ai-summary-panel" aria-live="polite">
          <div className="ai-summary-header">
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 9 }}>
              <span className="ai-badge-icon" aria-hidden="true">
                <Sparkles size={13} />
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
                <strong style={{ fontSize: 13.5, letterSpacing: '-0.01em' }}>
                  Trợ lý AI MezonLLM
                </strong>
                {aiModel && <span className="ai-model-pill">{aiModel}</span>}
              </div>
            </div>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              {aiSummary && !aiLoading && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-icon"
                  onClick={() => void runSummarize(undefined, aiPlatform)}
                  title={`Tạo bản tóm tắt mới cho ${activeAiMeta.label}`}
                  aria-label={`Tạo bản tóm tắt mới cho ${activeAiMeta.label}`}
                  style={{ width: 26, height: 26 }}
                >
                  <RefreshCw size={13} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-icon"
                onClick={() => setAiOpen(false)}
                aria-label="Đóng khung AI tóm tắt"
                style={{ width: 26, height: 26 }}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          <div className="ai-platform-tabs" role="tablist" aria-label="Chọn nền tảng để AI tóm tắt">
            {AI_PLATFORM_TABS.map((tab) => {
              const hasCached = Boolean(aiSummaries[tab.id]);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={aiPlatform === tab.id}
                  className={`ai-platform-tab${aiPlatform === tab.id ? ' active' : ''}`}
                  disabled={aiLoading}
                  onClick={() => handleSelectAiPlatform(tab.id)}
                >
                  <span>{tab.label}</span>
                  <span className="ai-platform-hint">{tab.hint}</span>
                  {hasCached && <span className="ai-platform-ready-dot" aria-hidden="true" />}
                </button>
              );
            })}
          </div>

          {aiError && (
            <div className="alert alert-danger" style={{ marginTop: 10, marginBottom: 0 }}>
              <AlertTriangle size={14} />
              <span>{aiError}</span>
            </div>
          )}

          {aiLoading ? (
            <div className="ai-skeleton-wrap">
              <div className="ai-skeleton-label">
                <Loader2 size={14} className="spin" />
                <span>Đang biên tập bản tóm tắt tối ưu cho {activeAiMeta.label}...</span>
              </div>
              <div className="skeleton ai-skel-line" style={{ width: '96%' }} />
              <div className="skeleton ai-skel-line" style={{ width: '84%' }} />
              <div className="skeleton ai-skel-line" style={{ width: '58%' }} />
            </div>
          ) : (
            aiSummary && (
              <>
                <div className="ai-summary-body">{aiSummary}</div>

                <div className="ai-summary-actions">
                  <span
                    className={`ai-char-pill${
                      activeAiMeta.maxChars !== null && aiSummaryCharCount > activeAiMeta.maxChars
                        ? ' over'
                        : ''
                    }`}
                  >
                    <span className="ai-char-dot" aria-hidden="true" />
                    {activeAiMeta.maxChars !== null ? (
                      <>
                        <strong>{aiSummaryCharCount}</strong> / {activeAiMeta.maxChars} ký tự ({activeAiMeta.label})
                      </>
                    ) : (
                      <>
                        <strong>{aiSummaryCharCount}</strong> ký tự ({activeAiMeta.label})
                      </>
                    )}
                  </span>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      onClick={() => void handleCopyAiSummary()}
                      title="Sao chép bản tóm tắt"
                    >
                      {copiedAi ? <Check size={13} className="text-success" /> : <Copy size={13} />}
                      {copiedAi ? 'Đã chép' : 'Sao chép'}
                    </button>

                    <button
                      type="button"
                      className={`btn btn-sm${showFeedback ? ' btn-secondary-active' : ''}`}
                      onClick={() => {
                        setShowFeedback((prev) => {
                          const next = !prev;
                          if (next) {
                            window.setTimeout(() => feedbackInputRef.current?.focus(), 30);
                          }
                          return next;
                        });
                      }}
                    >
                      <MessageSquarePlus size={13} />
                      Góp ý viết lại
                    </button>

                    <button
                      type="button"
                      className="btn btn-sm btn-accent"
                      onClick={handleApplyAiSummary}
                      disabled={disabled}
                    >
                      <Check size={13} />
                      Áp dụng vào bài đăng
                    </button>
                  </div>
                </div>

                {showFeedback && (
                  <div className="ai-feedback-box">
                    <div className="ai-feedback-presets">
                      {QUICK_FEEDBACK_PRESETS.map((preset) => {
                        const Icon = preset.icon;
                        return (
                          <button
                            key={preset.label}
                            type="button"
                            className="ai-preset-chip"
                            onClick={() => void runSummarize(preset.prompt)}
                            disabled={aiLoading}
                          >
                            <Icon size={12} />
                            <span>{preset.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    <form onSubmit={handleFeedbackSubmit} className="ai-feedback-command">
                      <input
                        ref={feedbackInputRef}
                        type="text"
                        className="ai-feedback-input"
                        value={feedbackInput}
                        onChange={(e) => setFeedbackInput(e.target.value)}
                        placeholder="Nhập góp ý để AI viết lại (vd: nhấn mạnh số liệu, bỏ emoji, thêm CTA)..."
                        disabled={aiLoading}
                        aria-label="Feedback để AI tóm tắt lại"
                      />
                      <button
                        type="submit"
                        className="btn btn-sm btn-accent"
                        disabled={aiLoading || !feedbackInput.trim()}
                        style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                      >
                        <Send size={13} />
                        Tóm tắt lại
                      </button>
                    </form>
                  </div>
                )}
              </>
            )
          )}
        </div>
      )}

      <div className="editor-toolbar">
        <div className="status-tabs" role="tablist" aria-label="Chế độ soạn thảo">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'edit'}
            className={`tab-btn${mode === 'edit' ? ' active' : ''}`}
            onClick={() => setMode('edit')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Edit3 size={13} /> Soạn thảo
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'compare'}
            className={`tab-btn${mode === 'compare' ? ' active' : ''}`}
            onClick={() => setMode('compare')}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Columns2 size={13} /> So sánh bản gốc
            </span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopyText()}
            disabled={!value.trim()}
          >
            {copiedText ? <Check size={13} className="text-success" /> : <Copy size={13} />}
            {copiedText ? 'Đã sao chép' : 'Sao chép'}
          </button>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => edit(rawContent)}
            disabled={disabled || value === rawContent}
            title="Khôi phục nội dung gốc từ Mezon"
          >
            <RotateCcw size={13} />
            Khôi phục gốc
          </button>

          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={flush}
            disabled={disabled || (saveState !== 'dirty' && saveState !== 'error')}
            title="Lưu thay đổi (Ctrl+S)"
          >
            {saveState === 'saving' ? <Loader2 size={13} className="spin" /> : <Save size={13} />}
            Lưu
          </button>
        </div>
      </div>

      {mode === 'edit' ? (
        <textarea
          className={`textarea editor-textarea${isOverThreadsLimit ? ' textarea-error' : ''}`}
          rows={8}
          value={value}
          onChange={(e) => edit(e.target.value)}
          placeholder="Nhập hoặc dán nội dung bài đăng (áp dụng chung cho X, Facebook Page & Threads)..."
          disabled={disabled}
          aria-label="Nội dung bài đăng đa nền tảng"
        />
      ) : (
        <div className="compare-grid">
          <div>
            <div className="compare-label">Nội dung gốc (Mezon)</div>
            <div className="compare-pane">{rawContent || '(Trống)'}</div>
          </div>
          <div>
            <div className="compare-label">Nội dung đã chỉnh sửa</div>
            <div className="compare-pane" style={{ background: 'var(--surface)' }}>
              {value || '(Trống)'}
            </div>
          </div>
        </div>
      )}

      <div className="editor-footer">
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          {saveState === 'saving' && (
            <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Loader2 size={13} className="spin" /> Đang lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Check size={13} /> Đã lưu tự động
            </span>
          )}
          {saveState === 'dirty' && <span className="text-muted">Có thay đổi chưa lưu · Ctrl+S</span>}
          {saveState === 'error' && (
            <span className="text-danger" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              {saveError || 'Lưu thất bại'}
              <button type="button" className="link-btn" onClick={flush}>
                Thử lại
              </button>
            </span>
          )}
        </div>

        <div className="platform-limit-bar" aria-label="Giới hạn ký tự theo nền tảng">
          <span className={`limit-pill${isOverXLimit ? ' over' : ''}`}>
            X: <strong>{charCount}</strong>/{X_MAX_CHAR_COUNT}
          </span>
          <span className={`limit-pill${isOverThreadsLimit ? ' over' : ''}`}>
            Threads: <strong>{charCount}</strong>/{THREADS_MAX_CHAR_COUNT}
          </span>
          <span className="limit-pill ok">FB: OK</span>
          <CharacterProgress count={charCount} max={X_MAX_CHAR_COUNT} />
        </div>
      </div>

      {isOverThreadsLimit ? (
        <div className="alert alert-warning" role="alert">
          <AlertTriangle size={15} />
          <span>
            Nội dung dài {charCount} ký tự — vượt giới hạn <strong>X (280)</strong> và{' '}
            <strong>Threads (500)</strong> (Threads sẽ tự rút gọn còn 500 ký tự; Facebook Page đăng đầy đủ bình thường).
          </span>
        </div>
      ) : isOverXLimit ? (
        <div className="alert alert-warning" role="alert">
          <AlertTriangle size={15} />
          <span>
            Nội dung vượt giới hạn <strong>X tiêu chuẩn ({charCount}/{X_MAX_CHAR_COUNT})</strong>, nhưng vẫn hợp lệ cho{' '}
            <strong>Threads (≤ 500)</strong> và <strong>Facebook Page</strong>.
          </span>
        </div>
      ) : null}
    </section>
  );
}
