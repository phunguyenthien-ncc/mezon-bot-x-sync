import { Check, ExternalLink, Link2, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

interface UrlAttachmentBoxProps {
  includeUrl: boolean;
  customUrl: string;
  onChange: (next: { includeUrl: boolean; customUrl: string }) => void;
  onSave: (payload: { include_url: boolean; custom_url: string | null }) => Promise<void>;
  disabled?: boolean;
}

export function isValidHttpUrl(value: string): boolean {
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
  const saveSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, []);

  const persist = async (nextInclude: boolean, nextUrl: string) => {
    const trimmed = nextUrl.trim();
    if (trimmed && !isValidHttpUrl(trimmed)) return;

    const seq = ++saveSeqRef.current;
    try {
      setSaveState('saving');
      setErrorMsg(null);
      await onSave({
        include_url: nextInclude,
        custom_url: trimmed ? trimmed : null,
      });
      if (seq === saveSeqRef.current) setSaveState('saved');
    } catch (err) {
      if (seq === saveSeqRef.current) {
        setSaveState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu cấu hình URL');
      }
    }
  };

  const handleToggle = (checked: boolean) => {
    onChange({ includeUrl: checked, customUrl });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const safeUrl = isValidHttpUrl(customUrl) ? customUrl : '';
    void persist(checked, safeUrl);
  };

  const handleUrlChange = (nextUrl: string) => {
    onChange({ includeUrl, customUrl: nextUrl });
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    if (nextUrl.trim() && !isValidHttpUrl(nextUrl)) {
      setSaveState('idle');
      return;
    }
    debounceRef.current = window.setTimeout(() => {
      void persist(includeUrl, nextUrl);
    }, 550);
  };

  const handleClear = () => {
    onChange({ includeUrl, customUrl: '' });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    void persist(includeUrl, '');
  };

  const trimmedUrl = customUrl.trim();
  const urlValid = isValidHttpUrl(trimmedUrl);
  let hostname = '';
  if (trimmedUrl && urlValid) {
    try {
      hostname = new URL(trimmedUrl).host;
    } catch {
      hostname = '';
    }
  }

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: includeUrl ? 10 : 0 }}>
        <label
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            fontWeight: 600,
            fontSize: 14,
            cursor: 'pointer',
            userSelect: 'none',
          }}
        >
          <input
            type="checkbox"
            checked={includeUrl}
            onChange={(e) => handleToggle(e.target.checked)}
            disabled={disabled}
            style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <Link2 size={15} />
          <span>Thêm link riêng cho bài này</span>
        </label>

        <div style={{ fontSize: 12 }}>
          {saveState === 'saving' && (
            <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Loader2 size={12} className="spin" /> Đang lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={12} /> Đã lưu
            </span>
          )}
          {saveState === 'error' && <span className="text-danger">{errorMsg}</span>}
        </div>
      </div>

      {includeUrl && (
        <div>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <div style={{ position: 'relative', flex: 1 }}>
              <input
                type="url"
                className={`input${!urlValid ? ' input-error' : ''}`}
                style={{ paddingRight: trimmedUrl ? 34 : 12 }}
                value={customUrl}
                onChange={(e) => handleUrlChange(e.target.value)}
                placeholder="Dán đường dẫn bài viết (https://...)"
                disabled={disabled}
                aria-label="URL đính kèm bài đăng"
              />
              {trimmedUrl && !disabled && (
                <button
                  type="button"
                  className="search-clear"
                  onClick={handleClear}
                  aria-label="Xóa URL"
                  title="Xóa URL"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            {trimmedUrl && urlValid && (
              <a
                href={trimmedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-sm btn-icon"
                title="Mở liên kết ở tab mới"
                aria-label="Mở liên kết ở tab mới"
              >
                <ExternalLink size={14} />
              </a>
            )}
          </div>

          {!urlValid ? (
            <p className="text-danger" style={{ margin: '6px 0 0', fontSize: 12 }}>
              URL phải bắt đầu bằng <code>http://</code> hoặc <code>https://</code>.
            </p>
          ) : trimmedUrl && hostname ? (
            <div className="url-preview-row">
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: 'var(--text)' }}>{hostname}</div>
                <div
                  className="text-muted"
                  style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
                >
                  {trimmedUrl}
                </div>
              </div>
              <span className="badge badge-scheduled">url=</span>
            </div>
          ) : (
            <p className="text-muted" style={{ margin: '6px 0 0', fontSize: 12 }}>
              Liên kết hợp lệ sẽ tự động gắn vào tham số <code>url=</code> của X Web Intent.
            </p>
          )}
        </div>
      )}
    </section>
  );
}
