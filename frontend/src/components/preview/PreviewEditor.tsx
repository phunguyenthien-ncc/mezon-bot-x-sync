import { AlertTriangle, Check, Copy, Loader2, RotateCcw, Save } from 'lucide-react';
import { useState } from 'react';
import { useDraftSave } from './useDraftSave';

export const X_MAX_CHAR_COUNT = 280;

export function countPostCharacters(text: string): number {
  return Array.from(text).length;
}

interface PreviewEditorProps {
  value: string;
  rawContent: string;
  onChange: (nextValue: string) => void;
  onSave: (valueToSave: string) => Promise<void>;
  disabled?: boolean;
}

export function PreviewEditor({
  value,
  rawContent,
  onChange,
  onSave,
  disabled = false,
}: PreviewEditorProps) {
  const { saveState, saveError, schedule, flush } = useDraftSave(onSave, 650);
  const [copiedText, setCopiedText] = useState(false);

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
      // Ignore clipboard write errors
    }
  };

  const charCount = countPostCharacters(value);
  const isOverLimit = charCount > X_MAX_CHAR_COUNT;
  const isNearLimit = !isOverLimit && charCount >= 240;
  const remaining = X_MAX_CHAR_COUNT - charCount;
  const progressPct = Math.min(100, Math.round((charCount / X_MAX_CHAR_COUNT) * 100));

  return (
    <section className="card compose-card">
      <div className="section-header">
        <div>
          <h2 className="section-title">Nội dung đăng lên X</h2>
          <p className="section-subtitle">
            Chỉnh sửa hoặc dán nội dung trực tiếp. Dữ liệu gốc từ Mezon luôn được giữ nguyên.
          </p>
        </div>

        <div className="editor-actions">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopyText()}
            disabled={!value.trim()}
            title="Sao chép toàn bộ nội dung văn bản"
          >
            {copiedText ? <Check size={14} className="text-success" /> : <Copy size={14} />}
            {copiedText ? 'Đã copy' : 'Copy text'}
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => edit(rawContent)}
            disabled={disabled || value === rawContent}
            title="Khôi phục nội dung gốc từ Mezon"
          >
            <RotateCcw size={14} />
            Khôi phục bản gốc
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={flush}
            disabled={disabled || (saveState !== 'dirty' && saveState !== 'error')}
          >
            {saveState === 'saving' ? (
              <Loader2 size={14} className="spin" />
            ) : (
              <Save size={14} />
            )}
            Lưu
          </button>
        </div>
      </div>

      <textarea
        className={`textarea editor-textarea ${isOverLimit ? 'textarea-error' : ''}`}
        rows={8}
        value={value}
        onChange={(e) => edit(e.target.value)}
        placeholder="Nhập hoặc dán nội dung sẽ đăng lên X..."
        disabled={disabled}
        aria-label="Nội dung bài đăng X"
      />

      <div className="editor-footer">
        <div className="save-status">
          {saveState === 'saving' && (
            <span className="text-muted">
              <Loader2 size={13} className="spin" /> Đang tự động lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success">
              <Check size={13} /> Đã lưu thay đổi
            </span>
          )}
          {saveState === 'dirty' && <span className="text-muted">Chưa lưu...</span>}
          {saveState === 'error' && (
            <span className="text-danger">{saveError ?? 'Lỗi khi lưu nội dung'}</span>
          )}
        </div>

        <div className="char-meter">
          <div className="char-bar-track" aria-hidden="true">
            <div
              className={`char-bar-fill${isOverLimit ? ' over' : isNearLimit ? ' near' : ''}`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className={`char-counter ${isOverLimit ? 'char-counter-over' : ''}`}>
            <strong>{charCount}</strong> / {X_MAX_CHAR_COUNT} ký tự
            {isOverLimit && <span> (vượt {Math.abs(remaining)})</span>}
          </div>
        </div>
      </div>

      {isOverLimit && (
        <div className="alert alert-warning" role="alert">
          <AlertTriangle size={16} />
          <span>
            Nội dung đang vượt quá giới hạn {X_MAX_CHAR_COUNT} ký tự của X ({charCount}/
            {X_MAX_CHAR_COUNT}). Hãy rút gọn trước khi đăng nếu không dùng X Premium.
          </span>
        </div>
      )}
    </section>
  );
}
