import {
  AlertTriangle,
  Check,
  Columns2,
  Copy,
  Edit3,
  Loader2,
  RotateCcw,
  Save,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { countPostCharacters, X_MAX_CHAR_COUNT } from '../../utils/xWebIntent';
import { useDraftSave } from './useDraftSave';

export { countPostCharacters, X_MAX_CHAR_COUNT };

export type DraftSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

interface PreviewEditorProps {
  value: string;
  rawContent: string;
  onChange: (nextValue: string) => void;
  onSave: (valueToSave: string) => Promise<void>;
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
  onSaveStatusChange,
  disabled = false,
}: PreviewEditorProps) {
  const { saveState, saveError, schedule, flush } = useDraftSave(onSave, 650);
  const [mode, setMode] = useState<'edit' | 'compare'>('edit');
  const [copiedText, setCopiedText] = useState(false);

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

  const charCount = countPostCharacters(value);
  const isOverLimit = charCount > X_MAX_CHAR_COUNT;

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: 10 }}>
        <div>
          <h2 className="section-title">Nội dung đăng lên X</h2>
          <p className="section-subtitle">
            Soạn thảo trực tiếp; bản gốc tiếng Việt từ Mezon luôn được giữ nguyên.
          </p>
        </div>
      </div>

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
          className={`textarea editor-textarea${isOverLimit ? ' textarea-error' : ''}`}
          rows={8}
          value={value}
          onChange={(e) => edit(e.target.value)}
          placeholder="Nhập hoặc dán nội dung sẽ đăng lên X..."
          disabled={disabled}
          aria-label="Nội dung bài đăng X"
        />
      ) : (
        <div className="compare-grid">
          <div>
            <div className="compare-label">Nội dung gốc (Mezon)</div>
            <div className="compare-pane">{rawContent || '(Trống)'}</div>
          </div>
          <div>
            <div className="compare-label">Nội dung đã chỉnh sửa (X)</div>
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

        <CharacterProgress count={charCount} max={X_MAX_CHAR_COUNT} />
      </div>

      {isOverLimit && (
        <div className="alert alert-warning" role="alert">
          <AlertTriangle size={15} />
          <span>
            Nội dung vượt quá giới hạn {X_MAX_CHAR_COUNT} ký tự của X tiêu chuẩn ({charCount}/
            {X_MAX_CHAR_COUNT}). Hãy rút gọn trước khi đăng nếu tài khoản không dùng X Premium.
          </span>
        </div>
      )}
    </section>
  );
}
