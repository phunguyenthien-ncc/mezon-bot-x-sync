import { Check, ExternalLink, Link2, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface UrlAttachmentBoxProps {
  includeUrl: boolean;
  customUrl: string;
  onChange: (next: { includeUrl: boolean; customUrl: string }) => void;
  onSave: (payload: { include_url: boolean; custom_url: string | null }) => Promise<void>;
  disabled?: boolean;
}

function isValidHttpUrl(value: string): boolean {
  if (!value.trim()) return true;
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function UrlAttachmentBox({
  includeUrl,
  customUrl,
  onChange,
  onSave,
  disabled = false,
}: UrlAttachmentBoxProps) {
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
      }
    };
  }, []);

  const persist = async (nextInclude: boolean, nextUrl: string) => {
    try {
      setSaveState('saving');
      setErrorMsg(null);
      await onSave({
        include_url: nextInclude,
        custom_url: nextUrl.trim() ? nextUrl.trim() : null,
      });
      setSaveState('saved');
    } catch (err) {
      setSaveState('error');
      setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu cấu hình URL');
    }
  };

  const handleToggle = (checked: boolean) => {
    onChange({ includeUrl: checked, customUrl });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    void persist(checked, customUrl);
  };

  const handleUrlChange = (nextUrl: string) => {
    onChange({ includeUrl, customUrl: nextUrl });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }
    debounceRef.current = window.setTimeout(() => {
      void persist(includeUrl, nextUrl);
    }, 550);
  };

  const trimmedUrl = customUrl.trim();
  const urlValid = isValidHttpUrl(trimmedUrl);

  return (
    <section className="card">
      <div className="url-box-header">
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={includeUrl}
            onChange={(e) => handleToggle(e.target.checked)}
            disabled={disabled}
          />
          <Link2 size={16} />
          <span>Thêm URL vào bài đăng</span>
        </label>

        <div className="save-status">
          {saveState === 'saving' && (
            <span className="text-muted">
              <Loader2 size={13} className="spin" /> Đang lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success">
              <Check size={13} /> Đã lưu
            </span>
          )}
          {saveState === 'error' && <span className="text-danger">{errorMsg}</span>}
        </div>
      </div>

      {includeUrl && (
        <div className="url-input-wrap">
          <div className="inline-form" style={{ marginTop: 10 }}>
            <input
              type="url"
              className={`input ${!urlValid ? 'textarea-error' : ''}`}
              value={customUrl}
              onChange={(e) => handleUrlChange(e.target.value)}
              placeholder="Dán link bài viết hoặc OG share page (https://...)"
              disabled={disabled}
              aria-label="URL đính kèm bài đăng"
            />
            {trimmedUrl && urlValid && (
              <a
                href={trimmedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn"
                title="Mở thử URL"
              >
                <ExternalLink size={15} />
              </a>
            )}
          </div>
          {!urlValid && (
            <p className="field-hint text-danger">
              URL nên bắt đầu bằng <code>http://</code> hoặc <code>https://</code>.
            </p>
          )}
          {urlValid && (
            <p className="field-hint text-muted">
              URL này sẽ tự động gắn vào tham số <code>url=</code> khi mở X Web Intent.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
