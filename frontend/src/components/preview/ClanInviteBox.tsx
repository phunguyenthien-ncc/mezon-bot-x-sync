import { AlertTriangle, Check, ExternalLink, Loader2, RotateCcw, Users, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_CLAN_INVITE_PREFIX,
  DEFAULT_CLAN_INVITE_URL,
  formatClanInviteLine,
} from '../../utils/xWebIntent';
import { isValidHttpUrl } from './UrlAttachmentBox';

interface ClanInviteBoxProps {
  includeClanInvite: boolean;
  clanInviteUrl: string;
  clanInvitePrefix: string;
  onChange: (next: {
    includeClanInvite: boolean;
    clanInviteUrl: string;
    clanInvitePrefix: string;
  }) => void;
  onSaveToggle: (includeClanInvite: boolean) => Promise<void>;
  onSaveSettings: (payload: {
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
  }) => Promise<void>;
  disabled?: boolean;
}

export function ClanInviteBox({
  includeClanInvite,
  clanInviteUrl,
  clanInvitePrefix,
  onChange,
  onSaveToggle,
  onSaveSettings,
  disabled = false,
}: ClanInviteBoxProps) {
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const debounceRef = useRef<number | null>(null);
  const saveSeqRef = useRef(0);
  const mountedRef = useRef(true);
  const pendingPayloadRef = useRef<{
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
  } | null>(null);
  const onSaveSettingsRef = useRef(onSaveSettings);
  onSaveSettingsRef.current = onSaveSettings;

  const persistSettings = async (payload: {
    clan_invite_url?: string | null;
    clan_invite_prefix?: string;
  }) => {
    if (
      payload.clan_invite_url !== undefined &&
      payload.clan_invite_url !== null &&
      !isValidHttpUrl(payload.clan_invite_url)
    ) {
      return;
    }

    const seq = ++saveSeqRef.current;
    try {
      if (mountedRef.current) {
        setSaveState('saving');
        setErrorMsg(null);
      }
      await onSaveSettingsRef.current(payload);
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('saved');
      }
    } catch (err) {
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Không thể lưu link mời clan');
      }
    }
  };

  const flushPendingSettings = () => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    const pending = pendingPayloadRef.current;
    if (!pending) return;
    pendingPayloadRef.current = null;
    void persistSettings(pending);
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flushPendingSettings();
    };
  }, []);

  const scheduleSettingsSave = (nextUrl: string, nextPrefix: string) => {
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
    }

    const trimmedUrl = nextUrl.trim();
    const urlIsValid = isValidHttpUrl(trimmedUrl);

    const payload: { clan_invite_url?: string | null; clan_invite_prefix?: string } = {
      clan_invite_prefix: nextPrefix.trim(),
    };
    if (urlIsValid) {
      payload.clan_invite_url = trimmedUrl ? trimmedUrl : null;
    }

    pendingPayloadRef.current = payload;
    debounceRef.current = window.setTimeout(() => {
      flushPendingSettings();
    }, 550);
  };

  const handleToggle = async (checked: boolean) => {
    onChange({ includeClanInvite: checked, clanInviteUrl, clanInvitePrefix });
    const seq = ++saveSeqRef.current;
    try {
      setSaveState('saving');
      setErrorMsg(null);
      await onSaveToggle(checked);
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('saved');
      }
    } catch (err) {
      if (mountedRef.current && seq === saveSeqRef.current) {
        setSaveState('error');
        setErrorMsg(err instanceof Error ? err.message : 'Không thể cập nhật tùy chọn link clan');
      }
    }
  };

  const handlePrefixChange = (nextPrefix: string) => {
    onChange({ includeClanInvite, clanInviteUrl, clanInvitePrefix: nextPrefix });
    scheduleSettingsSave(clanInviteUrl, nextPrefix);
  };

  const handleUrlChange = (nextUrl: string) => {
    onChange({ includeClanInvite, clanInviteUrl: nextUrl, clanInvitePrefix });
    if (nextUrl.trim() && !isValidHttpUrl(nextUrl)) {
      if (debounceRef.current !== null) {
        window.clearTimeout(debounceRef.current);
        debounceRef.current = null;
      }
      pendingPayloadRef.current = null;
      setSaveState('idle');
      return;
    }
    scheduleSettingsSave(nextUrl, clanInvitePrefix);
  };

  const handleClearUrl = () => {
    onChange({ includeClanInvite, clanInviteUrl: '', clanInvitePrefix });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingPayloadRef.current = null;
    void persistSettings({ clan_invite_url: null });
  };

  const handleResetDefault = () => {
    onChange({
      includeClanInvite,
      clanInviteUrl: DEFAULT_CLAN_INVITE_URL,
      clanInvitePrefix: DEFAULT_CLAN_INVITE_PREFIX,
    });
    if (debounceRef.current !== null) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    pendingPayloadRef.current = null;
    void persistSettings({
      clan_invite_url: DEFAULT_CLAN_INVITE_URL,
      clan_invite_prefix: DEFAULT_CLAN_INVITE_PREFIX,
    });
  };

  const trimmedUrl = clanInviteUrl.trim();
  const isCustomOrModified =
    trimmedUrl !== DEFAULT_CLAN_INVITE_URL ||
    clanInvitePrefix.trim() !== DEFAULT_CLAN_INVITE_PREFIX;
  const urlValid = isValidHttpUrl(trimmedUrl);
  const previewLine = urlValid ? formatClanInviteLine(trimmedUrl, clanInvitePrefix) : '';

  return (
    <section className="card">
      <div className="section-header" style={{ marginBottom: includeClanInvite ? 10 : 0 }}>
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
            checked={includeClanInvite}
            onChange={(e) => void handleToggle(e.target.checked)}
            disabled={disabled}
            style={{ width: 16, height: 16, accentColor: 'var(--accent)', cursor: 'pointer' }}
          />
          <Users size={15} />
          <span>Đính kèm link mời tham gia clan</span>
        </label>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
          {includeClanInvite && isCustomOrModified && !disabled && (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={handleResetDefault}
              title="Khôi phục câu dẫn và link mời cộng đồng mặc định"
              style={{ padding: '2px 8px', fontSize: 11.5 }}
            >
              <RotateCcw size={12} /> Mặc định
            </button>
          )}
          {saveState === 'saving' && (
            <span className="text-muted" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Loader2 size={12} className="spin" /> Đang lưu...
            </span>
          )}
          {saveState === 'saved' && (
            <span className="text-success" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Check size={12} /> Đã lưu tự động
            </span>
          )}
          {saveState === 'error' && <span className="text-danger">{errorMsg}</span>}
        </div>
      </div>

      {includeClanInvite && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="clan-invite-grid">
            <input
              type="text"
              className="input"
              value={clanInvitePrefix}
              onChange={(e) => handlePrefixChange(e.target.value)}
              onBlur={flushPendingSettings}
              maxLength={200}
              placeholder="Chữ dẫn trước link mời cộng đồng"
              disabled={disabled}
              aria-label="Chữ dẫn trước link mời clan"
            />

            <div style={{ display: 'flex', gap: 6, alignItems: 'center', minWidth: 0 }}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <input
                  type="url"
                  className={`input${!urlValid || !trimmedUrl ? ' input-error' : ''}`}
                  style={{ paddingRight: trimmedUrl ? 34 : 12 }}
                  value={clanInviteUrl}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  onBlur={flushPendingSettings}
                  placeholder="Dán link mời tham gia clan (https://...)"
                  disabled={disabled}
                  aria-label="Link mời tham gia clan"
                />
                {trimmedUrl && !disabled && (
                  <button
                    type="button"
                    className="search-clear"
                    onClick={handleClearUrl}
                    aria-label="Xóa link mời clan"
                    title="Xóa link mời clan"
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
                  title="Mở link mời clan ở tab mới"
                  aria-label="Mở link mời clan ở tab mới"
                >
                  <ExternalLink size={14} />
                </a>
              )}
            </div>
          </div>

          {!urlValid ? (
            <p className="text-danger" style={{ margin: 0, fontSize: 12 }}>
              Link mời clan phải bắt đầu bằng <code>http://</code> hoặc <code>https://</code>.
            </p>
          ) : !trimmedUrl ? (
            <div className="alert alert-warning" style={{ margin: 0, padding: '8px 10px', fontSize: 12 }}>
              <AlertTriangle size={14} style={{ flexShrink: 0 }} />
              <span>
                Vui lòng nhập link mời clan trước khi đăng bài (hoặc bỏ tích nếu bài này không cần).
                Link và chữ dẫn sẽ tự động lưu chung để điền sẵn ở các bài viết sau.
              </span>
            </div>
          ) : (
            <div className="url-preview-row" style={{ marginTop: 0 }}>
              <div style={{ minWidth: 0 }}>
                <div
                  style={{
                    fontWeight: 500,
                    color: 'var(--text)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {previewLine}
                </div>
                <div className="text-muted" style={{ fontSize: 11.5 }}>
                  Tự động lưu chung &amp; điền sẵn cho tất cả bài viết
                </div>
              </div>
              <span className="badge badge-scheduled">dòng cuối</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
