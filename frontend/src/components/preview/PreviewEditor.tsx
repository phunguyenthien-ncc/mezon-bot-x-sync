import { AlertTriangle, Check, Loader2, RotateCcw, Save } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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
  const [saveState, setSaveState] = useState<'idle' | 'dirty' | 'saving' | 'saved' | 'error'>(
    'idle',
  );
  const [saveError, setSaveError] = useState<string | null>(null);

  const lastSavedRef = useRef<string>(value);
  const latestValueRef = useRef<string>(value);
  const onSaveRef = useRef(onSave);
  const saveSeqRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  latestValueRef.current = value;
  onSaveRef.current = onSave;

  useEffect(() => {
    if (value === lastSavedRef.current) {
      return;
    }

    setSaveState('dirty');
    setSaveError(null);

    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }

    const valueSnapshot = value;
    debounceRef.current = window.setTimeout(async () => {
      const seq = ++saveSeqRef.current;
      try {
        setSaveState('saving');
        await onSaveRef.current(valueSnapshot);
        lastSavedRef.current = valueSnapshot;
        if (seq === saveSeqRef.current && latestValueRef.current === valueSnapshot) {
          setSaveState('saved');
        }
      } catch (err) {
        if (seq === saveSeqRef.current) {
          setSaveState('error');
          setSaveError(err instanceof Error ? err.message : 'Không thể lưu nội dung');
        }
      }
    }, 650);

    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, [value]);

  const charCount = countPostCharacters(value);
  const isOverLimit = charCount > X_MAX_CHAR_COUNT;
  const remaining = X_MAX_CHAR_COUNT - charCount;

  const handleManualSave = async () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const valueSnapshot = value;
    const seq = ++saveSeqRef.current;
    try {
      setSaveState('saving');
      setSaveError(null);
      await onSaveRef.current(valueSnapshot);
      lastSavedRef.current = valueSnapshot;
      if (seq === saveSeqRef.current && latestValueRef.current === valueSnapshot) {
        setSaveState('saved');
      }
    } catch (err) {
      if (seq === saveSeqRef.current) {
        setSaveState('error');
        setSaveError(err instanceof Error ? err.message : 'Không thể lưu nội dung');
      }
    }
  };

  const handleResetToRaw = () => {
    onChange(rawContent);
  };

  return (
    <section className="card">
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
            onClick={handleResetToRaw}
            disabled={disabled || value === rawContent}
            title="Khôi phục nội dung gốc từ Mezon"
          >
            <RotateCcw size={14} />
            Khôi phục bản gốc
          </button>
          <button
            type="button"
            className="btn btn-sm btn-primary"
            onClick={handleManualSave}
            disabled={disabled || saveState === 'saving' || value === lastSavedRef.current}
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
        onChange={(e) => onChange(e.target.value)}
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

        <div className={`char-counter ${isOverLimit ? 'char-counter-over' : ''}`}>
          <strong>{charCount}</strong> / {X_MAX_CHAR_COUNT} ký tự
          {isOverLimit && <span> (vượt {Math.abs(remaining)} ký tự)</span>}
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
